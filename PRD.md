# PRD: LLM Guardrails Gateway

**Version:** 2.0
**Owner:** [Your Name]
**Status:** Draft
**Last Updated:** August 2, 2026

---

## 1. Overview

### 1.1 Problem Statement
Teams building products on top of LLMs (OpenAI, Anthropic, etc.) repeatedly re-implement the same defensive layer: stopping prompt injection, catching PII leaks, and forcing structured/valid output. Today this logic is scattered — duplicated per-project, inconsistently applied, and hard for non-engineers (compliance, product, support teams) to audit or change without a code deploy.

### 1.2 Solution
A standalone **middleware gateway** that sits between any client application and any LLM provider. It intercepts every request and response, applies configurable guardrail rules, and either passes traffic through, auto-corrects it, or blocks it — governed by a human-readable policy file rather than code.

### 1.3 Deployment Model
This is a **hosted network service**, not a library. Client apps call it over HTTP instead of calling the LLM provider directly. This is a deliberate choice: it's the only model that keeps the policy engine and audit log centralized and language-agnostic across multiple client apps/teams. (An in-process SDK was considered and rejected — it would abandon the "compliance can govern this independently of engineering" story, which is the project's main differentiator.)

For a demo/portfolio deployment: a single Fastify process + Postgres + Redis, deployable to Fly.io or Railway, or run locally via `docker-compose`.

### 1.4 Goals
- Provide a **drop-in, OpenAI-API-compatible endpoint** so existing clients require zero code changes to adopt it.
- Enforce **input guardrails** (PII, prompt injection/jailbreaks) before a prompt ever reaches the LLM. These are the project's **flagship features** — the primary demonstration of engineering depth.
- Enforce **output guardrails** (schema validity) before a response reaches the client.
- Auto-recover from failures via **retry-with-correction**, falling back to a safe canned response if retries are exhausted.
- Produce an **audit trail** of every decision made, for compliance and debugging.
- Let policy (PII handling, allowed providers) be tenant-configurable via YAML rather than hardcoded.

### 1.5 Non-Goals (v1)
- **Off-topic / topic-adherence detection — explicitly dropped for now.** This would require embedding-similarity or LLM-as-judge detection, which is meaningfully harder to tune correctly than PII/injection detection and was judged too high-risk for the initial build timeline. May be revisited post-MVP.
- **Citation enforcement — dropped.** Weak signal-to-effort ratio compared to PII/injection work; cut to focus effort on flagship features.
- Not building a custom-trained jailbreak/toxicity ML model (rule-based detection only for v1).
- Not building a full LLM observability/analytics platform.
- Not supporting streaming responses in the MVP.
- Not a fine-tuning or prompt-management platform.
- Admin API, policy hot-reload, and multi-provider support are real v1 features but are **out of scope for the initial two-week build** (see `phases.md`).

---

## 2. Target Users

| User | Need |
|---|---|
| **Backend engineer** integrating an LLM into a product | Wants safety/compliance handled without writing custom middleware per project |
| **Compliance / Trust & Safety team** | Wants to define and change rules without engineering involvement |
| **Platform/Infra team** | Wants a single audited chokepoint for all LLM traffic across multiple internal apps |
| **Startup founder** prototyping fast | Wants guardrails without building safety infra from scratch |

---

## 3. Core User Stories

1. As a developer, I can point my existing OpenAI-client code at the gateway's URL instead of OpenAI's, and it works identically — except now it's protected.
2. As a developer, if a user pastes a credit card number into a prompt, the gateway redacts or blocks it before it reaches the LLM.
3. As a developer, if a user attempts a known jailbreak/injection pattern, the gateway blocks it before it reaches the LLM.
4. As a developer, if the LLM's output doesn't match my required JSON schema, the gateway automatically retries with a corrected prompt rather than returning garbage to my app.
5. As a developer, I can specify which LLM provider a request should use, within the bounds my tenant is permitted to use.
6. As a compliance admin, I can review a log of every blocked/allowed/retried request to prove the system is working as intended.

---

## 4. Functional Requirements

### 4.1 Gateway / API Layer
- `POST /v1/chat/completions` — OpenAI-compatible request/response shape.
- API key-based authentication per tenant.
- Every response includes a `guardrails_meta` block describing what checks ran and what they found — the gateway's decisions are visible, not a black box.

**Example request:**
```json
POST /v1/chat/completions
Authorization: Bearer <tenant-api-key>

{
  "model": "gpt-4o-mini",
  "provider": "openai",
  "messages": [
    { "role": "user", "content": "What's the refund policy for damaged items?" }
  ],
  "temperature": 0.7,
  "guardrails": {
    "output_schema": {
      "type": "object",
      "properties": {
        "answer": { "type": "string" },
        "confidence": { "type": "number" }
      },
      "required": ["answer", "confidence"]
    }
  }
}
```

**Example response:**
```json
{
  "id": "chatcmpl-abc123",
  "model": "gpt-4o-mini",
  "choices": [
    { "message": { "role": "assistant", "content": "{\"answer\": \"...\", \"confidence\": 0.92}" } }
  ],
  "guardrails_meta": {
    "input_checks": { "pii": "none_found", "injection": "none_detected" },
    "output_checks": { "schema": "valid" },
    "retries": 0,
    "decision": "allowed"
  }
}
```

### 4.2 Provider Selection (Hybrid Model)
- The **policy file** defines which providers a tenant is allowed to use, and a default:
  ```yaml
  providers:
    allowed: ["openai", "anthropic"]
    default: "openai"
  ```
- The **request** may specify a `provider` field to override the default — but only if that provider is in the tenant's `allowed` list. Requests specifying a disallowed provider are rejected.
- This preserves per-request flexibility while keeping the governance angle (a tenant can be restricted to specific providers for data-residency/compliance reasons) intact.

### 4.3 Input Guardrails (Flagship Features)
- **PII detection**: emails, phone numbers, credit card numbers (Luhn-validated), configurable regex patterns.
- **PII action**: `redact` (mask and continue), `block` (reject request), or `allow` (log only) — configurable per tenant via policy.
- **Prompt injection / jailbreak detection**: rule-based pattern matching against a curated list of known attack phrasings (instruction-override attempts, fake system-delimiter injection, role-override attempts), backed by a test suite of known-bad prompts.
- These two features receive the majority of engineering effort and polish — they are what differentiate this project, not breadth of feature count.

### 4.4 Output Guardrails
- **Schema validation**: the request specifies an inline JSON schema (see example above); the LLM's response is validated against it (Zod/ajv).
- Schema lives on the **request**, not the tenant policy file — a schema is scoped to a specific use case/call type, while policy is scoped to the tenant as a whole. Bundling schemas into policy would force one YAML file to hold every possible use case's schema.
- **Future (post-MVP)**: named schema references (`schema_ref`) registered once via an Admin API and reused across calls, to avoid repeating large schemas on every request.

### 4.5 Retry & Fallback Orchestration
- On output schema validation failure, the gateway re-prompts the LLM with an explanation of the violation, up to `max_retry_attempts` (policy-configured, default low).
- If retries are exhausted, return the tenant's configured `fallback_message` instead of an error or raw invalid output.
- Every individual retry attempt is logged, not just the final outcome.

### 4.6 Policy Engine
- YAML-based rule file per tenant, validated against a Zod schema on load.
- MVP scope: `pii_action`, `max_retry_attempts`, `fallback_message`, `providers.allowed` / `providers.default`.
- **Hot-reload is deferred post-MVP** — policies load once on boot for the initial build; live-reload (via `chokidar`) is a fast-follow once the core detection features are solid.

### 4.7 Audit Logging
- Every request logs: tenant, timestamp, input guardrail results, output guardrail results, retry attempts, final decision, latency.
- MVP: structured JSON logs or a simple Postgres table — enough to prove decisions are being made correctly. A queryable admin-facing log API is a post-MVP feature.
- No raw PII stored in logs by default — log the *fact* of a PII match, not the matched value.

### 4.8 Deferred to Post-MVP
- Admin API (CRUD for policies, log querying via HTTP)
- Policy hot-reload
- Multi-provider adapters beyond the first (OpenAI first; Anthropic adapter is a near-copy-paste addition once the pipeline is proven)
- Rate limiting, metrics endpoint (`/metrics`), production hardening
- Off-topic/topic-adherence detection
- Citation enforcement

---

## 5. Non-Functional Requirements

| Requirement | Target |
|---|---|
| Added latency (guardrail overhead, excluding LLM call itself) | < 150ms p95 |
| Fail-closed behavior | Unexpected internal errors should block the request rather than pass it through unchecked |
| Auditability | Every decision traceable after the fact |

*(Load testing, formal availability targets, and horizontal scaling are post-MVP concerns — not required for the two-week demo build.)*

---

## 6. Tech Stack Summary

- **Framework:** Fastify + TypeScript
- **Validation:** Zod (policy schema + output JSON schema validation)
- **Policy format:** YAML (`js-yaml`) — hot-reload deferred, loaded on boot for MVP
- **Cache / rate limiting:** Redis — deferred to post-MVP (not required for demo)
- **Audit store:** Postgres (or structured JSON logs for the fastest MVP path) + Drizzle ORM
- **Logging:** Pino (built into Fastify)
- **Containerization:** Docker + docker-compose

---

## 7. Success Metrics

- % of curated injection/jailbreak test prompts correctly blocked (target: >90% on your own test set).
- % of known PII patterns correctly redacted/blocked (target: >95%).
- % of malformed LLM outputs successfully auto-corrected via retry (target: >70%).
- Added latency overhead (target: <150ms p95, excluding the LLM call itself).
- A live demo can walk through: PII catch → injection catch → schema failure + auto-retry → audit log proof, in under two minutes.

---

## 8. Risks

| Risk | Mitigation |
|---|---|
| Rule-based injection detection has high false-negative rate on novel attacks | Explicitly scoped as v1 limitation; LLM-as-judge classifier considered as a future pluggable strategy, not required for MVP |
| Retry loop increases latency and LLM cost | Cap `max_retry_attempts` low (default 2) |
| Two-week timeline pressure leads to shallow implementation of flagship features | Off-topic detection and citation enforcement were cut specifically to protect time for PII/injection depth and testing |
| Storing raw prompts/outputs in audit logs creates its own PII/compliance liability | Default to redacted logging (log the fact of a match, not the value) |
