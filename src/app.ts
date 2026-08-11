import Fastify from 'fastify';
import { loggerOptions } from './config/logger.js';
import { healthRoute } from './routes/health.js';
import fastifyJwt from "@fastify/jwt";

import { authHook } from "./plugins/auth.js";
import { getAdapter } from "./adapters/index.js";
import chatCompletionsRoute from "./routes/chat-completions.js";
import { warmupTier2 } from "./guardrails/input/Injection/tier2.js";
import { seedPolicies } from "./config/seed.js";
import { PolicyStore } from "./config/policy-store.js";
import { env } from "./config/env.js";
import authRoutes from "./routes/auth.js";
import adminRoutes from "./routes/admin.js";
import meRoutes from "./routes/me.js";






export function buildApp() {
  const app = Fastify({ logger: loggerOptions });
  app.register(fastifyJwt, { secret: env.JWT_SECRET });


  app.register(healthRoute); //               /health
  app.register(chatCompletionsRoute); //     /v1/chat/completions
  app.register(authRoutes);//               /auth/register
  app.register(adminRoutes); //             /admin/*
  app.register(meRoutes); //                /me/*


  app.get("/whoami", { preHandler: authHook }, async (req) => {
    const policy = await req.server.policyStore.get(req.tenant!.tenantId);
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
  const store = new PolicyStore();
  app.decorate("policyStore", store);

  seedPolicies(store).catch((err) =>
    app.log.warn({ err }, "Policy seeding failed — store may be empty")
  );


  // Later phases hang more registrations off this same instance:
  //   app.register(authPlugin)          -> Phase 1
  //   app.register(chatCompletionsRoute) -> Phase 1
  //   app.register(piiGuardrail)         -> Phase 2
  //   app.register(injectionGuardrail)   -> Phase 3

  return app;
}