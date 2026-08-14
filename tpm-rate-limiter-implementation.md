# TPM Rate Limiter — Implementation

Token-bucket based Token-Per-Minute (TPM) rate limiter for an LLM gateway, using Node.js + Redis + Lua for atomic distributed rate limiting.

## Project structure

```text
src/
├── middleware/
│   └── rateLimiter.js
├── services/
│   ├── tokenCounter.js
│   └── rateLimitService.js
├── redis/
│   ├── client.js
│   └── scripts/
│       ├── tokenBucket.lua
│       └── reconcile.lua
└── routes/
    └── chat.js
```

## 1. Redis client

```javascript
// src/redis/client.js
const { createClient } = require('redis');
const fs = require('fs');
const path = require('path');

const redis = createClient({
  url: process.env.REDIS_URL || 'redis://localhost:6379',
});

redis.on('error', (err) => console.error('Redis Client Error', err));

let tokenBucketSha = null;
let reconcileSha = null;

async function init() {
  if (!redis.isOpen) await redis.connect();

  const tokenBucketScript = fs.readFileSync(
    path.join(__dirname, 'scripts/tokenBucket.lua'),
    'utf8'
  );
  const reconcileScript = fs.readFileSync(
    path.join(__dirname, 'scripts/reconcile.lua'),
    'utf8'
  );

  tokenBucketSha = await redis.scriptLoad(tokenBucketScript);
  reconcileSha = await redis.scriptLoad(reconcileScript);
}

module.exports = {
  redis,
  init,
  getTokenBucketSha: () => tokenBucketSha,
  getReconcileSha: () => reconcileSha,
};
```

## 2. Lua script — atomic check + reserve

```lua
-- src/redis/scripts/tokenBucket.lua
-- KEYS[1] = rate limit key, e.g. "rate_limit:tpm:{apiKey}"
-- ARGV[1] = capacity (max tokens in bucket)
-- ARGV[2] = refillRatePerSec
-- ARGV[3] = requestedTokens (estimated cost to reserve)
-- ARGV[4] = now (ms epoch)
-- ARGV[5] = ttlSeconds (key expiry, cleanup for idle keys)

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

-- refill based on elapsed time
local elapsedSec = math.max(0, (now - lastRefill) / 1000)
tokens = math.min(capacity, tokens + elapsedSec * refillRate)

local allowed = 0
if tokens >= requested then
  tokens = tokens - requested
  allowed = 1
else
  -- still persist the refill even on rejection, so state stays accurate
end

redis.call('HSET', key, 'tokens', tokens, 'last_refill', now)
redis.call('EXPIRE', key, ttl)

-- retryAfter: seconds until enough tokens will be available
local retryAfter = 0
if allowed == 0 then
  local deficit = requested - tokens
  retryAfter = math.ceil(deficit / refillRate)
end

return { allowed, tostring(tokens), retryAfter }
```

## 3. Lua script — reconcile after actual usage is known

```lua
-- src/redis/scripts/reconcile.lua
-- KEYS[1] = rate limit key
-- ARGV[1] = capacity
-- ARGV[2] = reservedTokens  (what was deducted at request time)
-- ARGV[3] = actualTokens    (real usage from provider response)

local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local reserved = tonumber(ARGV[2])
local actual = tonumber(ARGV[3])

local tokens = tonumber(redis.call('HGET', key, 'tokens')) or capacity

local diff = reserved - actual  -- positive => refund unused tokens
if diff > 0 then
  tokens = math.min(capacity, tokens + diff)
  redis.call('HSET', key, 'tokens', tokens)
elseif diff < 0 then
  -- actual usage exceeded estimate (e.g. max_output underestimated) — charge the extra
  tokens = math.max(0, tokens + diff)
  redis.call('HSET', key, 'tokens', tokens)
end

return tostring(tokens)
```

## 4. Token counter service

```javascript
// src/services/tokenCounter.js
// Use the tokenizer matching your model family (e.g. tiktoken for OpenAI,
// or Anthropic's token counting endpoint for Claude).
const { encoding_for_model } = require('tiktoken');

function countInputTokens(messages, model = 'gpt-4') {
  const enc = encoding_for_model(model);
  let total = 0;
  for (const msg of messages) {
    total += enc.encode(msg.content || '').length;
    total += 4; // per-message overhead (role, formatting tokens)
  }
  enc.free();
  return total;
}

function estimateRequestCost(req) {
  const { messages, max_tokens = 1024, model } = req.body;
  const inputTokens = countInputTokens(messages, model);
  return {
    inputTokens,
    maxOutputTokens: max_tokens,
    estimatedTotal: inputTokens + max_tokens,
  };
}

module.exports = { countInputTokens, estimateRequestCost };
```

## 5. Rate limit service

```javascript
// src/services/rateLimitService.js
const { redis, getTokenBucketSha, getReconcileSha } = require('../redis/client');

const PLAN_LIMITS = {
  free: 50_000,
  pro: 500_000,
  enterprise: 5_000_000,
};

function planConfig(plan) {
  const capacity = PLAN_LIMITS[plan] || PLAN_LIMITS.free;
  return {
    capacity,
    refillRatePerSec: capacity / 60,
  };
}

async function checkAndReserve(apiKeyId, plan, estimatedTokens) {
  const { capacity, refillRatePerSec } = planConfig(plan);
  const key = `rate_limit:tpm:${apiKeyId}`;

  const result = await redis.evalSha(getTokenBucketSha(), {
    keys: [key],
    arguments: [
      String(capacity),
      String(refillRatePerSec),
      String(estimatedTokens),
      String(Date.now()),
      String(120), // TTL seconds for idle key cleanup
    ],
  });

  const [allowed, tokensRemaining, retryAfter] = result;
  return {
    allowed: allowed === 1,
    tokensRemaining: parseFloat(tokensRemaining),
    retryAfter: Number(retryAfter),
    capacity,
  };
}

async function reconcile(apiKeyId, plan, reservedTokens, actualTokens) {
  const { capacity } = planConfig(plan);
  const key = `rate_limit:tpm:${apiKeyId}`;

  await redis.evalSha(getReconcileSha(), {
    keys: [key],
    arguments: [String(capacity), String(reservedTokens), String(actualTokens)],
  });
}

module.exports = { checkAndReserve, reconcile, planConfig };
```

## 6. Middleware

```javascript
// src/middleware/rateLimiter.js
const { estimateRequestCost } = require('../services/tokenCounter');
const { checkAndReserve } = require('../services/rateLimitService');

async function tokenRateLimiter(req, res, next) {
  try {
    const { inputTokens, maxOutputTokens, estimatedTotal } = estimateRequestCost(req);

    const result = await checkAndReserve(
      req.apiKey.id,
      req.apiKey.plan,
      estimatedTotal
    );

    res.set('X-RateLimit-Limit-Tokens', String(result.capacity));
    res.set('X-RateLimit-Remaining-Tokens', String(Math.floor(result.tokensRemaining)));

    if (!result.allowed) {
      res.set('Retry-After', String(result.retryAfter));
      return res.status(429).json({
        error: 'token_rate_limit_exceeded',
        message: `Estimated request cost (${estimatedTotal} tokens) exceeds available budget.`,
        retryAfter: result.retryAfter,
      });
    }

    // stash for reconciliation after the provider call completes
    req.rateLimitReservation = {
      inputTokens,
      maxOutputTokens,
      reservedTokens: estimatedTotal,
    };

    next();
  } catch (err) {
    console.error('Rate limiter error:', err);
    // fail-open or fail-closed depending on your risk tolerance
    next(err);
  }
}

module.exports = { tokenRateLimiter };
```

## 7. Route with reconciliation

```javascript
// src/routes/chat.js
const express = require('express');
const router = express.Router();
const { tokenRateLimiter } = require('../middleware/rateLimiter');
const { reconcile } = require('../services/rateLimitService');
const { callProvider } = require('../services/providerRouter');

router.post('/v1/chat/completions', tokenRateLimiter, async (req, res) => {
  const { reservedTokens } = req.rateLimitReservation;

  try {
    const response = await callProvider(req.body);

    const actualTokens =
      response.usage.prompt_tokens + response.usage.completion_tokens;

    // return unused reservation (or charge overage) without blocking the response
    reconcile(req.apiKey.id, req.apiKey.plan, reservedTokens, actualTokens).catch(
      (err) => console.error('Reconcile failed:', err)
    );

    res.json(response);
  } catch (err) {
    // request failed before/without consuming tokens on the provider side —
    // refund the full reservation
    reconcile(req.apiKey.id, req.apiKey.plan, reservedTokens, 0).catch(() => {});
    res.status(502).json({ error: 'provider_error', message: err.message });
  }
});

module.exports = router;
```

## 8. App bootstrap

```javascript
// src/index.js
const express = require('express');
const { init } = require('./redis/client');
const chatRoutes = require('./routes/chat');

async function main() {
  await init(); // connects + loads Lua scripts

  const app = express();
  app.use(express.json());
  app.use('/', chatRoutes);

  app.listen(3000, () => console.log('LLM gateway listening on :3000'));
}

main();
```

## Notes on the design choices

- **Reservation model**: tokens are deducted using `input + max_output` *before* the request is sent, then reconciled against actual usage afterward. This prevents a burst of concurrent requests from overrunning the budget while you wait for provider responses.
- **Atomicity**: refill + check + deduct happen in a single Lua script executed by Redis, so concurrent gateway instances can't race past each other (the classic read-then-write TOCTOU bug).
- **Fail path on rejection**: the script still persists the refill calculation even when a request is rejected, so the bucket state stays accurate and `retryAfter` is meaningful.
- **TTL on keys**: idle API keys expire out of Redis after 120s of inactivity — adjust based on your traffic patterns, just make sure it's longer than your refill window.
- **Failure mode**: the middleware currently fails closed (`next(err)`) if Redis is unreachable. Decide deliberately whether your gateway should fail open (allow the request) or closed (reject) during a Redis outage — this is a real production trade-off, not just an implementation detail.

## Suggested next steps (V2/V3 from the original design)

1. Add an RPM (requests-per-minute) bucket alongside TPM, requiring both to pass.
2. Add per-user and per-organization buckets, checked in sequence (`apiKey → user → org → global`).
3. Swap the plan-limits map for a database/config lookup.
4. Add a `/status` endpoint exposing current bucket levels for observability.
5. Add unit tests for the Lua scripts using `redis-server --test` or `ioredis-mock`.
