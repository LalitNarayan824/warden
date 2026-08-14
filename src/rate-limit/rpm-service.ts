// src/rate-limit/rpm-service.ts
// Simple fixed-window RPM (Requests Per Minute) rate limiter using Redis.
// Each tenant gets a counter key that expires after 60 seconds.

import { redis } from "../cache/redis.js";

const KEY_PREFIX = "rate_limit:rpm";

export interface RpmCheckResult {
    allowed: boolean;
    current: number;
    limit: number;
    retryAfter: number;
    skipped: boolean;
}

// Lua script: atomic increment-and-check in a single round-trip
// KEYS[1] = "rate_limit:rpm:{tenantId}"
// ARGV[1] = rpm limit
// Returns [allowed (0|1), current count, retryAfter (seconds)]
const RPM_SCRIPT = `
local key = KEYS[1]
local limit = tonumber(ARGV[1])

local current = tonumber(redis.call('GET', key) or "0")

if current >= limit then
  local ttl = redis.call('TTL', key)
  if ttl < 0 then ttl = 60 end
  return { 0, current, ttl }
end

current = redis.call('INCR', key)
-- Set expiry only on the first request (when counter transitions from 0→1)
if current == 1 then
  redis.call('EXPIRE', key, 60)
end

-- Edge case: concurrent requests might push us over the limit
if current > limit then
  local ttl = redis.call('TTL', key)
  if ttl < 0 then ttl = 60 end
  return { 0, current, ttl }
end

return { 1, current, 0 }
`;

export async function checkRpm(
    tenantId: string,
    rpm: number
): Promise<RpmCheckResult> {
    if (!redis) {
        console.warn("RateLimiter: Redis not configured, skipping RPM check (fail-open)");
        return { allowed: true, current: 0, limit: rpm, retryAfter: 0, skipped: true };
    }

    try {
        const result = await redis.eval(RPM_SCRIPT, [`${KEY_PREFIX}:${tenantId}`], [
            String(rpm),
        ]);

        const [allowed, current, retryAfter] = result as [number, number, number];

        return {
            allowed: Number(allowed) === 1,
            current: Number(current),
            limit: rpm,
            retryAfter: Number(retryAfter),
            skipped: false,
        };
    } catch (err) {
        console.warn("RateLimiter: Redis eval failed, skipping RPM check (fail-open)", err);
        return { allowed: true, current: 0, limit: rpm, retryAfter: 0, skipped: true };
    }
}
