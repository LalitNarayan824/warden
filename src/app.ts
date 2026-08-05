import Fastify from 'fastify';
import { loggerOptions } from './config/logger.js';
import { healthRoute } from './routes/health.js';
import { loadPolicy } from "./config/policy.js";
import { authHook } from "./plugins/auth.js";


export function buildApp() {
  const app = Fastify({ logger: loggerOptions });

  app.register(healthRoute);


app.get("/whoami", { preHandler: authHook }, async (req) => {
  const policy = loadPolicy(req.tenant!.policyFile);
  return { tenant: req.tenant, policy };
});


  // Later phases hang more registrations off this same instance:
  //   app.register(authPlugin)          -> Phase 1
  //   app.register(chatCompletionsRoute) -> Phase 1
  //   app.register(piiGuardrail)         -> Phase 2
  //   app.register(injectionGuardrail)   -> Phase 3

  return app;
}