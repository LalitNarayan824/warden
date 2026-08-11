import { z } from 'zod';
import 'dotenv/config';

/**
 * Every env var the app depends on is declared here, once.
 * If something is missing or malformed, we want to crash on boot —
 * not three requests into a demo.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  DATABASE_URL: z.string().url().describe('Postgres connection string'),
  UPSTASH_REDIS_REST_URL: z.string().optional(),
UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
JWT_SECRET: z.string().min(32).describe("JWT signing secret — use a long random string"),



  // Optional at Phase 0 — nothing calls an LLM yet.
  // Becomes required once MVP Phase 1 (pass-through proxy) lands.
  OPENAI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  GROQ_API_KEY: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    console.error('Invalid environment variables:');
    console.error(parsed.error.flatten().fieldErrors);
    process.exit(1);
  }

  return parsed.data;
}
// the validation runs once, at import time, the moment anything does import { env } from './config/env.js'.
export const env = loadEnv();