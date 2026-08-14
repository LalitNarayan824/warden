// src/rate-limit/service.ts
import { redis } from "../cache/redis.js";
import { TOKEN_BUCKET_SCRIPT, RECONCILE_SCRIPT } from "./scripts.js";

const KEY_PREFIX = "rate_limit:tpm";
const KEY_TTL_SECONDS = 120;

export interface Reservation {
  allowed: boolean;
  tokensRemaining: number;
  retryAfter: number;
  capacity: number;
  skipped: boolean;
}

export async function checkAndReserve(
  tenantId: string,
  tpm: number,
  estimatedTotal: number
): Promise<Reservation> {
  // Fail-open: no Redis configured -> let it through, log why
  if (!redis) {
    console.warn("RateLimiter: Redis not configured, skipping TPM check (fail-open)");
    return { allowed: true, tokensRemaining: 0, retryAfter: 0, capacity: tpm, skipped: true };
  }

  try {
    const result = await redis.eval(TOKEN_BUCKET_SCRIPT, [`${KEY_PREFIX}:${tenantId}`], [
      String(tpm),
      String(tpm / 60),
      String(estimatedTotal),
      String(Date.now()),
      String(KEY_TTL_SECONDS),
    ]);

    const [allowed, tokensRemaining, retryAfter] = result as [number, string, number];

    return {
      allowed: Number(allowed) === 1,
      tokensRemaining: parseFloat(tokensRemaining),
      retryAfter: Number(retryAfter),
      capacity: tpm,
      skipped: false,
    };
  } catch (err) {
    // Fail-open: Redis unreachable -> let it through, log why
    console.warn("RateLimiter: Redis eval failed, skipping TPM check (fail-open)", err);
    return { allowed: true, tokensRemaining: 0, retryAfter: 0, capacity: tpm, skipped: true };
  }
}

export async function reconcile(
  tenantId: string,
  tpm: number,
  reservedTokens: number,
  actualTokens: number
): Promise<void> {
  if (!redis) return;

  try {
    await redis.eval(RECONCILE_SCRIPT, [`${KEY_PREFIX}:${tenantId}`], [
      String(tpm),
      String(reservedTokens),
      String(actualTokens),
    ]);
  } catch (err) {
    // Best-effort: never let a reconcile failure break the response
    console.warn("RateLimiter: reconcile failed (best-effort)", err);
  }
}
