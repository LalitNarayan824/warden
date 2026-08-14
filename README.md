# Warden — LLM Guardrails Gateway

**A reverse-proxy gateway that sits between your application and LLM providers, enforcing security guardrails, output validation, rate limiting, and full audit logging — without changing a single line of your client code.**

Warden is OpenAI-compatible: point any OpenAI SDK at `http://your-warden-host/v1/chat/completions` and every request is automatically scanned, validated, rate-limited, and logged.

---

##  Features

###  Input Guardrails

| Guardrail | How it works |
|---|---|
| **PII Detection & Redaction** | Detects emails, phone numbers, and credit cards in user messages. Policy-driven action: `redact` (mask in-place), `block` (reject the request), or `allow`. |
| **Prompt Injection Detection** | Two-tier pipeline — **Tier 1:** fast regex pattern matching (instruction override, role manipulation, delimiter injection, system prompt leaks, encoding tricks) via `@andersmyrmel/vard`. **Tier 2:** local ONNX MiniLM semantic classifier (`@stackone/defender`) that catches obfuscated attacks regex misses. Per-tenant toggle for each tier. |

###  Output Guardrails

| Guardrail | How it works |
|---|---|
| **JSON Schema Validation + Auto-Retry** | Pass an `output_schema` in your request — Warden validates the LLM response against it using Zod. On failure, it builds a corrective re-prompt explaining the violation and retries (up to `max_retry_attempts`). If exhausted, returns a tenant-configured `fallback_message`. |

###  Dual-Layer Rate Limiting

| Limit | Algorithm | Backend |
|---|---|---|
| **TPM (Tokens Per Minute)** | Token-bucket with atomic Lua reserve/reconcile. Estimates input tokens pre-call, reserves `max_tokens`, settles with real `usage` post-call. | Upstash Redis |
| **RPM (Requests Per Minute)** | Fixed-window counter. Global `preHandler` hook applied to every authenticated route. | Upstash Redis |

Both limits return `429` with `Retry-After` and `X-RateLimit-*` headers. Both **fail-open** when Redis is unavailable.

###  Audit Logging & Transparency

- Every request produces a structured audit log entry in Postgres — tenant, model, provider, input/output check results, retries, decision, reason, latency.
- Every API response includes a `guardrails_meta` block showing exactly what happened (PII actions, injection results, schema validation, retry count, rate limit status).
- PII values are **never** logged — only the fact that PII was detected.

###  Multi-Provider Support

| Provider | Adapter |
|---|---|
| OpenAI | `OpenAIAdapter` |
| Anthropic | `AnthropicAdapter` |
| Groq | `GroqAdapter` |

Provider-agnostic `BaseAdapter` interface — all adapters normalize to the same `CompletionResult`. Tenants configure `providers.allowed` and `providers.default` in their policy.

###  Multi-Tenant Architecture

- **Tenant auth** — register/login with email + password, auto-generated `sk-*` API keys
- **Per-tenant policies** — PII action, injection detection toggles, allowed providers, rate limits, retry config, fallback messages
- **Policy hot-reload** — write-through `PolicyStore` with 3-layer cache (in-memory → Redis → Postgres). No restart needed — changes take effect on the next request.
- **Admin API** — manage any tenant's policy and view their audit logs
- **Tenant self-service** — tenants can read/edit their own policy and browse their own logs

---

##  Architecture

```
Client (OpenAI SDK)
    │
    ▼
┌──────────────────────────────────────────────────────┐
│                    WARDEN GATEWAY                     │
│                                                      │
│  ┌─────────┐   ┌──────────────────────────────────┐  │
│  │  Auth    │──▶│         RPM Rate Limiter         │  │
│  │ (API Key)│   │      (global preHandler)         │  │
│  └─────────┘   └──────────────┬───────────────────┘  │
│                               ▼                      │
│  ┌──────────────────────────────────────────────────┐│
│  │              INPUT GUARDRAILS                    ││
│  │  ┌─────────────┐  ┌──────────────────────────┐  ││
│  │  │ PII Scanner  │  │ Injection Detector       │  ││
│  │  │ redact/block │  │ Tier 1 (regex) + Tier 2  │  ││
│  │  │    /allow    │  │ (ONNX semantic)          │  ││
│  │  └─────────────┘  └──────────────────────────┘  ││
│  └──────────────────────────┬───────────────────────┘│
│                             ▼                        │
│  ┌────────────────────────────────┐                  │
│  │     TPM Rate Limiter          │                  │
│  │  (token bucket + reconcile)   │                  │
│  └──────────────┬─────────────────┘                  │
│                 ▼                                    │
│  ┌────────────────────────────┐                      │
│  │   Provider Adapter Layer   │                      │
│  │  OpenAI / Anthropic / Groq │                      │
│  └──────────────┬─────────────┘                      │
│                 ▼                                    │
│  ┌──────────────────────────────────────────────────┐│
│  │            OUTPUT GUARDRAILS                     ││
│  │  ┌──────────────────────────────────────┐        ││
│  │  │ Schema Validation + Auto-Retry       │        ││
│  │  │ (Zod + corrective re-prompting)      │        ││
│  │  └──────────────────────────────────────┘        ││
│  └──────────────────────────┬───────────────────────┘│
│                             ▼                        │
│  ┌─────────────┐   ┌──────────────┐                  │
│  │ Audit Log   │   │ guardrails_  │                  │
│  │ (Postgres)  │   │ meta block   │                  │
│  └─────────────┘   └──────────────┘                  │
└──────────────────────────────────────────────────────┘
    │
    ▼
  Response
```

---

##  Project Structure

```
src/
├── adapters/               # Provider adapters (OpenAI, Anthropic, Groq)
│   ├── base-adapter.ts     # BaseAdapter interface + shared types
│   ├── openai-adapter.ts
│   ├── anthropic-adapter.ts
│   ├── groq-adapter.ts
│   └── index.ts            # getAdapter() factory
├── auth/                   # Password hashing + API key generation
├── audit/                  # Structured audit log writer
├── cache/                  # Upstash Redis client
├── config/
│   ├── env.ts              # Zod-validated environment variables
│   ├── policy.ts           # PolicySchema (Zod) + YAML loader
│   ├── policy-store.ts     # 3-layer cache (Map → Redis → Postgres)
│   └── seed.ts             # Seeds demo policies on first boot
├── db/
│   ├── index.ts            # Neon Postgres (Drizzle)
│   └── schema.ts           # audit_logs, policies, users, admins tables
├── guardrails/
│   ├── input/
│   │   ├── Pii/            # PII detection + redaction
│   │   └── Injection/      # Two-tier injection detection
│   └── output/
│       ├── retry.ts        # Schema validation + auto-retry loop
│       └── validate.ts     # JSON schema → Zod validator
├── plugins/
│   ├── auth.ts             # API key auth hook
│   ├── admin-auth.ts       # Admin JWT auth hook
│   ├── tenant-auth.ts      # Tenant JWT auth hook  
│   └── rpm-guard.ts        # Global RPM rate limiter plugin
├── rate-limit/
│   ├── service.ts          # TPM token-bucket (Lua + Redis)
│   ├── rpm-service.ts      # RPM fixed-window counter (Lua + Redis)
│   ├── token-counter.ts    # Pre-call token estimation
│   └── scripts.ts          # Lua scripts for Redis
├── routes/
│   ├── health.ts           # GET /health
│   ├── chat-completions.ts # POST /v1/chat/completions (core route)
│   ├── auth.ts             # Register, login, key rotation, password change
│   ├── admin.ts            # Admin policy + log management
│   └── me.ts               # Tenant self-service (policy, logs)
├── app.ts                  # Fastify app builder
└── server.ts               # Entry point
```

---

##  Getting Started

### Prerequisites

- **Node.js** ≥ 22
- **PostgreSQL** — [Neon](https://neon.tech) (serverless) recommended, or local via Docker
- **Redis** (optional) — [Upstash](https://upstash.com) recommended for rate limiting + policy caching
- At least one LLM provider API key (OpenAI, Anthropic, or Groq)

### 1. Clone & Install

```bash
git clone https://github.com/LalitNarayan824/warden.git
cd warden
npm install
```

### 2. Configure Environment

```bash
cp .env.example .env
```

Edit `.env` with your values:

```env
NODE_ENV=development
PORT=3000
HOST=0.0.0.0
LOG_LEVEL=info

# Required
DATABASE_URL=postgresql://user:pass@host:5432/warden
JWT_SECRET=your-32-char-minimum-random-secret

# LLM Providers (at least one)
OPENAI_API_KEY=sk-...
ANTHROPIC_API_KEY=sk-ant-...
GROQ_API_KEY=gsk_...

# Optional — enables rate limiting + policy caching
UPSTASH_REDIS_REST_URL=https://...
UPSTASH_REDIS_REST_TOKEN=...
```

### 3. Run Database Migrations

```bash
npx drizzle-kit push
```

### 4. Create an Admin User

```bash
npx tsx scripts/create-admin.ts
```

### 5. Start the Server

```bash
# Development (hot reload)
npm run dev

# Production
npm run build
npm start
```

### 6. Docker

```bash
docker-compose up
```

---

##  API Reference

### Core

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| `GET` | `/health` | None | Health check |
| `POST` | `/v1/chat/completions` | API Key (`sk-*`) | OpenAI-compatible chat completions with guardrails |

### Auth

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| `POST` | `/auth/register` | None | Register a new tenant |
| `POST` | `/auth/login` | None | Login (returns JWT) |
| `GET` | `/auth/me` | JWT | Get current user info |
| `POST` | `/auth/api-key/rotate` | JWT | Rotate API key |
| `POST` | `/auth/change-password` | JWT | Change password |

### Tenant Self-Service

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| `GET` | `/me/policy` | JWT | View your policy |
| `PUT` | `/me/policy` | JWT | Update your policy |
| `GET` | `/me/logs` | JWT | View your audit logs |

### Admin

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| `GET` | `/admin/tenants` | Admin JWT | List all tenants |
| `GET` | `/admin/policies/:tenant` | Admin JWT | View tenant policy |
| `PUT` | `/admin/policies/:tenant` | Admin JWT | Update tenant policy |
| `GET` | `/admin/logs/:tenant` | Admin JWT | View tenant audit logs (filterable) |

---

##  Usage Example

### Using the OpenAI SDK

```typescript
import OpenAI from "openai";

const client = new OpenAI({
  apiKey: "sk-your-warden-api-key",
  baseURL: "http://localhost:3000/v1",
});

const response = await client.chat.completions.create({
  model: "gpt-4o-mini",
  messages: [{ role: "user", content: "What is the refund policy?" }],
});

console.log(response.choices[0].message.content);
// guardrails_meta is included in the response
```

### With Output Schema Validation

```bash
curl -X POST http://localhost:3000/v1/chat/completions \
  -H "Authorization: Bearer sk-your-api-key" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-4o-mini",
    "messages": [{"role": "user", "content": "Summarize quantum computing"}],
    "guardrails": {
      "output_schema": {
        "type": "object",
        "properties": {
          "summary": {"type": "string"},
          "confidence": {"type": "number"}
        },
        "required": ["summary", "confidence"]
      }
    }
  }'
```

### Example Response with `guardrails_meta`

```json
{
  "id": "warden-1723456789",
  "model": "gpt-4o-mini",
  "choices": [{
    "message": {
      "role": "assistant",
      "content": "{\"summary\": \"Quantum computing uses...\", \"confidence\": 0.92}"
    }
  }],
  "guardrails_meta": {
    "input_checks": {
      "pii": { "detected": false, "action": "redact" },
      "injection": { "detected": false, "action": "pass" }
    },
    "output_checks": {
      "schema": "valid"
    },
    "retries": 0,
    "decision": "allowed",
    "rate_limit": {
      "tpm": 2000,
      "remaining": 1850,
      "retryAfter": 0
    }
  }
}
```

---

##  Tenant Policy Schema

Each tenant has a policy that controls all guardrail behavior:

```yaml
pii_action: "redact"            # "redact" | "block" | "allow"

injection_detection:
  enabled: true                  # Enable/disable injection detection
  tier2: true                    # Enable ONNX semantic classifier (Tier 2)

max_retry_attempts: 2            # Output schema retry budget
fallback_message: "Unable to generate a valid response."

providers:
  allowed: ["openai", "groq"]    # Permitted LLM providers
  default: "openai"              # Default when request omits provider

rate_limits:
  tpm: 2000                      # Tokens per minute
  rpm: 60                        # Requests per minute
```

---

##  Testing

```bash
# Run all tests
npm test

# Run specific test suite
npx vitest run src/rate-limit/rpm-service.test.ts

# Run with coverage
npx vitest run --coverage
```

Test suites cover:
- PII detection edge cases (varied formats, near-miss false positives)
- Injection detection (known attacks + legitimate-but-similar prompts)
- Output schema validation + retry/fallback logic
- TPM rate limiting (allow, block, fail-open, reconcile)
- RPM rate limiting (allow, block, concurrent overshoot, tenant isolation)
- Audit logging on every terminal path
- Policy store cache layers

---

##  Tech Stack

| Layer | Technology |
|-------|-----------|
| **Runtime** | Node.js 22, TypeScript 7 |
| **Framework** | Fastify 5 |
| **Database** | PostgreSQL (Neon serverless) via Drizzle ORM |
| **Cache** | Upstash Redis |
| **Validation** | Zod 4 |
| **Auth** | JWT (`@fastify/jwt`) + bcrypt |
| **PII Detection** | `@coffeeandfun/remove-pii` |
| **Injection Detection** | `@andersmyrmel/vard` (Tier 1) + `@stackone/defender` with ONNX Runtime (Tier 2) |
| **LLM Providers** | OpenAI, Anthropic, Groq SDKs |
| **Testing** | Vitest |
| **Containerization** | Docker (multi-stage: dev / build / runtime) |
| **Logging** | Pino (structured JSON) |

---
