import Fastify from 'fastify';
import { loggerOptions } from './config/logger.js';
import { healthRoute } from './routes/health.js';
import { loadPolicy } from "./config/policy.js";
import { authHook } from "./plugins/auth.js";
import { getAdapter } from "./adapters/index.js";
import chatCompletionsRoute from "./routes/chat-completions.js";
import { warmupTier2 } from "./guardrails/input/Injection/tier2.js";





export function buildApp() {
    const app = Fastify({ logger: loggerOptions });
    
    app.register(healthRoute); //               /health
    app.register(chatCompletionsRoute); //     /v1/chat/completions


    app.get("/whoami", { preHandler: authHook }, async (req) => {
    const policy = loadPolicy(req.tenant!.policyFile);
    return { tenant: req.tenant, policy };
    });


    app.get("/test-adapter", async () => {
    const adapter = getAdapter("openai");
    const result = await adapter.complete({
        model: "gpt-4o-mini",
        messages: [{ role: "user", content: "Say the word 'pong' and nothing else." }],
    });
    return result;
    });

    warmupTier2().catch((err) => app.log.warn({ err }, "Tier 2 warmup failed, will lazy-load on first use"));



  // Later phases hang more registrations off this same instance:
  //   app.register(authPlugin)          -> Phase 1
  //   app.register(chatCompletionsRoute) -> Phase 1
  //   app.register(piiGuardrail)         -> Phase 2
  //   app.register(injectionGuardrail)   -> Phase 3

  return app;
}