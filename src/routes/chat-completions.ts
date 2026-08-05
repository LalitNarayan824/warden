// src/routes/chat-completions.ts
import { FastifyInstance } from "fastify";
import { z } from "zod";
import { authHook } from "../plugins/auth.js";
import { loadPolicy } from "../config/policy.js";
import { getAdapter } from "../adapters/index.js";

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
});

export default async function chatCompletionsRoute(app: FastifyInstance) {
  app.post("/v1/chat/completions", { preHandler: authHook }, async (req, reply) => {
    const parseResult = RequestSchema.safeParse(req.body);
    if (!parseResult.success) {
      return reply.code(400).send({
        error: {
          message: "Invalid request body",
          type: "validation_error",
          details: parseResult.error.flatten(),
        },
      });
    }
    const body = parseResult.data;
    const policy = loadPolicy(req.tenant!.policyFile);

    const provider = body.provider ?? policy.providers.default;
    if (!policy.providers.allowed.includes(provider)) {
      return reply.code(400).send({
        error: {
          message: `Provider '${provider}' not permitted for this tenant`,
          type: "provider_not_allowed",
        },
      });
    }

    const adapter = getAdapter(provider);
    const result = await adapter.complete({
      model: body.model,
      messages: body.messages,
      temperature: body.temperature,
    });

    return reply.send({
      id: result.id,
      model: result.model,
      choices: [{ message: { role: "assistant", content: result.content } }],
      guardrails_meta: {
        input_checks: {},   // stub — filled in Phase 2/3
        output_checks: {},  // stub — filled in Phase 4 (post-MVP schema work)
        retries: 0,
        decision: "allowed",
      },
    });
  });
}