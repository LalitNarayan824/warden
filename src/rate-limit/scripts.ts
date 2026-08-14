// src/rate-limit/scripts.ts
// KEYS[1] = "rate_limit:tpm:{tenantId}"
// ARGV[1] = capacity (max tokens in bucket)
// ARGV[2] = refillRatePerSec
// ARGV[3] = requestedTokens (estimated cost to reserve)
// ARGV[4] = now (ms epoch)
// ARGV[5] = ttlSeconds (key expiry for idle cleanup)

export const TOKEN_BUCKET_SCRIPT = `
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local refillRate = tonumber(ARGV[2])
local requested = tonumber(ARGV[3])
local now = tonumber(ARGV[4])
local ttl = tonumber(ARGV[5])

local data = redis.call('HMGET', key, 'tokens', 'last_refill')
local tokens = tonumber(data[1])
local lastRefill = tonumber(data[2])

if tokens == nil then
  tokens = capacity
  lastRefill = now
end

local elapsedSec = math.max(0, (now - lastRefill) / 1000)
tokens = math.min(capacity, tokens + elapsedSec * refillRate)

local allowed = 0
if tokens >= requested then
  tokens = tokens - requested
  allowed = 1
end

redis.call('HSET', key, 'tokens', tokens, 'last_refill', now)
redis.call('EXPIRE', key, ttl)

local retryAfter = 0
if allowed == 0 then
  local deficit = requested - tokens
  retryAfter = math.ceil(deficit / refillRate)
end

return { allowed, tostring(tokens), retryAfter }
`;

// KEYS[1] = rate limit key
// ARGV[1] = capacity
// ARGV[2] = reservedTokens (what was deducted at request time)
// ARGV[3] = actualTokens (real usage from provider response)

export const RECONCILE_SCRIPT = `
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local reserved = tonumber(ARGV[2])
local actual = tonumber(ARGV[3])

local tokens = tonumber(redis.call('HGET', key, 'tokens')) or capacity

local diff = reserved - actual
if diff > 0 then
  tokens = math.min(capacity, tokens + diff)
  redis.call('HSET', key, 'tokens', tokens)
elseif diff < 0 then
  tokens = math.max(0, tokens + diff)
  redis.call('HSET', key, 'tokens', tokens)
end

return tostring(tokens)
`;
