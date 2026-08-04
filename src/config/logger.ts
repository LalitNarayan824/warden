import { env } from './env.js';

export const loggerOptions = {
  level: env.LOG_LEVEL,
  transport:
    env.NODE_ENV === 'development'
      ? { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss Z', ignore: 'pid,hostname' } }
      : undefined,
};

// Export an options object (not a logger instance) that you'll hand to Fastify's logger option when creating the app.
// Set level from env.LOG_LEVEL.
// In development, use a transport pointing at pino-pretty (readable, colored output). In production, leave transport undefined — you want raw structured JSON there, since that's what feeds the audit logging in MVP Phase 5 and any log aggregator later.