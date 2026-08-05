import Fastify from 'fastify';
import { loggerOptions } from './config/logger.js';
import { healthRoute } from './routes/health.js';


export function buildApp() {
  const app = Fastify({ logger: loggerOptions });

  app.register(healthRoute);


  // Later phases hang more registrations off this same instance:
  //   app.register(authPlugin)          -> Phase 1
  //   app.register(chatCompletionsRoute) -> Phase 1
  //   app.register(piiGuardrail)         -> Phase 2
  //   app.register(injectionGuardrail)   -> Phase 3

  return app;
}