// src/routes/chat-completions.ts
import { FastifyInstance } from "fastify";
import { z } from "zod";
import { authHook } from "../plugins/auth.js";

import { getAdapter } from "../adapters/index.js";
import { processPiiGuardrail } from "../guardrails/input/Pii/index.js";
import { processInjectionGuardrail } from "../guardrails/input/Injection/index.js";
import { runWithRetry } from "../guardrails/output/retry.js";
import { ChatMessage } from "../adapters/base-adapter.js";
import { logAuditEntry } from "../audit/audit.js";
import { estimateRequestCost } from "../rate-limit/token-counter.js";
import { checkAndReserve, reconcile } from "../rate-limit/service.js";



function audit(
  req: any,
  body: any,
  provider: string,
  decision: string,
  reason: string | undefined,
  startTime: number,
  inputChecks: unknown = {},
  outputChecks: unknown = {},
  retries = 0
) {
  return logAuditEntry({
    tenantId: req.tenant!.tenantId,
    model: body?.model ?? "unknown",
    provider: provider ?? "unknown",
    inputChecks,
    outputChecks,
    retries,
    decision,
    reason,
    latencyMs: Math.round(performance.now() - startTime),
  });
}



const RequestSchema = z.object({
  model: z.string(),
  provider: z.string().optional(),
  messages: z.array(
    z.object({
      role: z.enum(["system", "user", "assistant"]),
      content: z.string(),
    })
  ),
  temperature: z.number().optional(),
  max_tokens: z.number().int().positive().optional(),
  guardrails: z
    .object({
      output_schema: z.record(z.string(), z.unknown()).optional(),

    })
    .optional(),
});


export default async function chatCompletionsRoute(app: FastifyInstance) {
  app.post("/v1/chat/completions", { preHandler: authHook }, async (req, reply) => {
    const parseResult = RequestSchema.safeParse(req.body);
    const startTime = performance.now();

    // check for req to pass the schema
    if (!parseResult.success) {
      await audit(req, req.body, "unknown", "validation_error", "invalid_request_body", startTime);
      return reply.code(400).send({
        error: {
          message: "Invalid request body",
          type: "validation_error",
          details: parseResult.error.flatten(),
        },
      });
    }
    // get the body from the parsed result
    const body = parseResult.data;

    // loading the policy
    const policy = await req.server.policyStore.get(req.tenant!.tenantId);


    // processing the pii guardrail
    const piiResult = processPiiGuardrail(body.messages, policy.pii_action);

    if (piiResult.status === "block") {
      await audit(req, body, policy.providers.default, "blocked", "pii", startTime, piiResult.meta);
      return reply.code(400).send({
        error: {
          message: "PII detected in request",
          type: "pii_detected",
        },
      });
    }

    body.messages = piiResult.messages;

    const injectionResult = await processInjectionGuardrail(
      body.messages,
      policy.injection_detection
    );

    if (injectionResult.status === "block") {
      await audit(req, body, policy.providers.default, "blocked", "injection", startTime, {
        ...piiResult.meta,
        ...injectionResult.meta,
      });
      return reply.code(400).send({
        error: {
          message: "Prompt injection detected in request",
          type: "injection_detected",
        },
      });
    }

    body.messages = injectionResult.messages;



    // check for the provider , if its allowed or not
    const provider = body.provider ?? policy.providers.default;
    if (!policy.providers.allowed.includes(provider)) {
      await audit(req, body, provider, "blocked", "provider_not_allowed", startTime);
      return reply.code(400).send({
        error: {
          message: `Provider '${provider}' not permitted for this tenant`,
          type: "provider_not_allowed",
        },
      });
    }




    // calling the adapter (with output-schema retry when requested)
    const schema = body.guardrails?.output_schema;
    const maxRetries = policy.max_retry_attempts;

    // TPM rate limit — reserve worst-case token cost before calling the provider
    const { estimatedTotal } = estimateRequestCost(body.messages, body.max_tokens);
    const reservedTokens = estimatedTotal * (maxRetries + 1);

    const reservation = await checkAndReserve(
      req.tenant!.tenantId,
      policy.rate_limits.tpm,
      reservedTokens
    );

    reply.header("X-RateLimit-Limit-Tokens", String(policy.rate_limits.tpm));
    if (!reservation.skipped) {
      reply.header("X-RateLimit-Remaining-Tokens", String(Math.floor(reservation.tokensRemaining)));
    }

    if (!reservation.allowed) {
      reply.header("Retry-After", String(reservation.retryAfter));
      await audit(req, body, provider, "rate_limited", "tpm_limit", startTime);
      return reply.code(429).send({
        error: {
          message: "Token rate limit exceeded",
          type: "token_rate_limit_exceeded",
          retryAfter: reservation.retryAfter,
        },
      });
    }




    let outcome: Awaited<ReturnType<typeof runWithRetry>>;
    try {
      const adapter = getAdapter(provider);
      const call = (msgs: ChatMessage[]) =>
        adapter.complete({ model: body.model, messages: msgs, temperature: body.temperature });

      if (schema) {
        outcome = await runWithRetry(call, body.messages, schema, maxRetries, policy.fallback_message);
      } else {
        const result = await call(body.messages);
        outcome = {
          status: "valid",
          content: result.content,
          attempts: 1,
          errors: [],
          usage: result.usage ?? { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        };
      }

    } catch (err: any) {
      req.log.error(err, "Failed to complete request with adapter");
      // Refund the full reservation — nothing was consumed upstream
      reconcile(req.tenant!.tenantId, policy.rate_limits.tpm, reservedTokens, 0).catch(() => { });
      await audit(req, body, provider, "error", "adapter_error", startTime);
      return reply.code(500).send({
        error: { message: err.message || "Adapter completion failed", type: "adapter_error" },
      });
    }

    // Settle actual usage against the reservation (refund the unused, charge the overage)
    reconcile(
      req.tenant!.tenantId,
      policy.rate_limits.tpm,
      reservedTokens,
      outcome.usage.totalTokens
    ).catch(() => { });


    await audit(req, body, provider, outcome.status === "fallback" ? "fallback" : "allowed",
      outcome.status === "fallback" ? "schema_fallback" : undefined, startTime,
      { ...piiResult.meta, ...(injectionResult?.meta ?? {}) },
      schema ? { schema: outcome.status === "valid" ? "valid" : "fallback_used" } : {},
      Math.max(0, outcome.attempts - 1));


    return reply.send({
      id: `warden-${Date.now()}`,
      model: body.model,
      choices: [{ message: { role: "assistant", content: outcome.content } }],
      guardrails_meta: {
        input_checks: {
          ...piiResult.meta,
          ...(injectionResult?.meta ?? {}),
        },
        output_checks: schema
          ? { schema: outcome.status === "valid" ? "valid" : "fallback_used" }
          : {},
        retries: Math.max(0, outcome.attempts - 1),
        decision: outcome.status === "fallback" ? "fallback" : "allowed",
        rate_limit: reservation.skipped
          ? { skipped: true }
          : {
              tpm: policy.rate_limits.tpm,
              remaining: Math.floor(reservation.tokensRemaining),
              retryAfter: reservation.retryAfter,
            },
      },
    });

  });
}

// When the request has guardrails.output_schema, the adapter call goes through runWithRetry instead of a bare call
// No schema → plain single call, wrapped in the same outcome shape
// output_checks now reports schema: "valid" or schema: "fallback_used" (the Phase 4 stub in guardrails_meta is finally filled)
// retries = attempts - 1, decision reflects fallback vs allowed
// injectionResult?.meta ?? {} — safe if the injection block didn't define it