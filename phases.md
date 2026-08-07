# Build Phases: LLM Guardrails Gateway

This is structured in two parts: a **two-week MVP plan** (what to actually build first, to have something demoable), followed by the **full post-MVP phase list** for everything deferred. Build the MVP phases in order — they're sequenced so each one ends with something runnable, and later MVP phases depend on earlier ones being solid.

---

## Part A — Two-Week MVP

**Demo goal:** send a request with a prompt and an output schema; the gateway catches a PII leak, catches a jailbreak attempt, and auto-corrects a malformed JSON response — all visible in the response's `guardrails_meta` block, with an audit log proving it happened.

**Explicitly cut from this window:** off-topic detection, citation enforcement, policy hot-reload, Admin API, multi-provider support, rate limiting, metrics, LLM-as-judge detection. These are real features but they don't earn their place in a two-week timeline — see Part B.

### MVP Phase 0 — Scaffolding (Days 1–2)
**Goal:** A running Fastify server with the skeleton and dev environment in place.

- [+] Init TypeScript + Fastify project
- [+] Folder structure (routes, plugins, modules, config)
- [+] Zod-based env var validation
- [+] Docker Compose (Postgres + app; Redis can wait — not needed until rate limiting, which is post-MVP)
- [+] `GET /health` route
- [+] Pino structured logging configured

**Done when:** `docker-compose up` boots the app and `GET /health` returns 200.
DONE

### MVP Phase 1 — Pass-Through Proxy (Days 1–2, same window)
**Goal:** Prove the core plumbing before any guardrail logic.

- [+] `POST /v1/chat/completions` route, OpenAI-compatible request shape
- [+] `BaseAdapter` interface + `OpenAIAdapter` implementation (real API call)
- [+] API key auth (`preHandler` hook) — static key-to-tenant mapping is fine for now
- [+] Basic policy file loaded once on boot (no hot-reload) — just enough to hold `pii_action`, `max_retry_attempts`, `fallback_message`, `providers.allowed`/`providers.default`
- [+] Request-level `provider` field, validated against the tenant's `providers.allowed` list

**Done when:** An existing OpenAI client SDK pointed at your gateway URL gets a real completion back, with auth enforced and provider selection working.

### MVP Phase 2 — PII Detection (Days 3–6) — Flagship Feature
**Goal:** This is one of the two features the whole project's credibility rests on. Spend real time here.

- [+] Email regex detector
- [+] Phone number regex detector
- [X] Credit card detector with Luhn-algorithm validation (not just digit-count matching — this is what separates a real implementation from a naive one)
- [+] Policy-driven action: `redact` / `block` / `allow`
- [+] Redaction formatting (e.g. `4111-****-****-1111`, not just blanket removal)
- [X] Wired into a `preHandler` hook, short-circuits on `block`
- [+] Structured 400 response with machine-readable `reason` on block
- [X] **Test suite**: a curated set of PII samples (varied formats, edge cases, near-misses that shouldn't trigger false positives) — this test suite is as important as the detector itself for demo credibility

we achieved the pii redaction using a package ->@coffeeandfun/remove-pii

**Done when:** The test suite passes reliably, including edge cases, and a manual demo request with a pasted card number is correctly redacted or blocked.

### MVP Phase 3 — Prompt Injection Detection (Days 7–10) — Flagship Feature
**Goal:** The second flagship feature. Equal priority to PII detection.

- [ ] Curated pattern list: instruction-override phrasing ("ignore previous instructions"), fake system-delimiter injection, role-override attempts ("you are now in developer mode"), and a few obfuscated/nested variants
- [ ] Detector module wired into the same input-guardrail `preHandler` pipeline, after PII
- [ ] Policy-driven enable/disable (in case a tenant wants this off — unlikely, but keeps it consistent with the PII pattern)
- [ ] **Test suite**: known-bad prompts (should block) alongside legitimate prompts that superficially resemble attacks but aren't (should pass) — the false-positive side of this test suite matters as much as catching real attacks

**Done when:** The test suite reliably distinguishes real injection attempts from legitimate-but-similar-sounding prompts.

### MVP Phase 4 — Output Schema Validation + Retry/Fallback (Days 11–12)
**Goal:** The feature that makes the gateway feel "smart," not just a strict gate.

- [ ] Request accepts an inline JSON schema under `guardrails.output_schema`
- [ ] Validate LLM response against it (Zod or `ajv`)
- [ ] On failure: retry orchestrator builds a corrective re-prompt explaining the violation, re-calls the LLM, re-validates
- [ ] Enforce `max_retry_attempts` from policy (default 2)
- [ ] On exhausted retries: return the tenant's `fallback_message`
- [ ] Log every retry attempt individually

**Done when:** A deliberately malformed test case (e.g., prompting the model to skip proper JSON formatting) is caught, corrected within the retry limit, and falls back gracefully if it can't be fixed.

### MVP Phase 5 — Audit Logging + Response Transparency (Day 13)
**Goal:** Proof, not just claims, that the system works.

- [ ] Every request writes a log entry (Postgres table, or structured JSON logs if time is tight) — tenant, timestamp, input check results, output check results, retries, final decision, latency
- [ ] Default redaction in logs: log *that* PII was found, not the value
- [ ] `guardrails_meta` block included in every API response (input checks, output checks, retry count, final decision) — this is what makes the demo visually convincing in real time, not just in logs afterward

**Done when:** Every request made through the gateway has a corresponding log entry, and the API response itself clearly shows what the gateway did.

### MVP Phase 6 — Demo Polish (Day 14)
**Goal:** Make the two weeks of work legible to someone watching for the first time.

- [ ] A short demo script or minimal front-end firing 4–5 requests in sequence: clean request (baseline) → PII leak (redacted/blocked) → injection attempt (blocked) → malformed-output case (retried and corrected) → exhausted-retry case (fallback message)
- [ ] README covering setup + what each demo case shows
- [ ] Confirm added-latency overhead is reasonable (rough manual check is fine — formal load testing is post-MVP)

**Done when:** You can run through the demo script live, in under two minutes, and each guardrail's behavior is visible and clearly explained.

---

## Part B — Post-MVP Phases

Everything below is real, planned work — just deliberately sequenced after the two-week demo, not before it.

### Phase 7 — Policy Hot-Reload
- [ ] File-watcher (`chokidar`) on policy YAML files
- [ ] In-memory policy swap on change, without restart
- [ ] Reject malformed policy changes loudly rather than silently ignoring them

### Phase 8 — Multi-Provider Support
- [ ] `AnthropicAdapter` implementation matching `BaseAdapter`
- [ ] Confirm the guardrail pipeline behaves identically regardless of provider
- [ ] Extend `providers.allowed` policy testing across both providers

### Phase 9 — Admin API
- [ ] `GET/PUT /admin/policies/:tenant`
- [ ] `GET /admin/logs/:tenant` with date range and decision-type filters
- [ ] Admin-only auth, separate from tenant API keys
- [ ] Named schema references (`schema_ref`) registered via this API, reducing repeated inline schemas in requests

### Phase 10 — Hardening
- [ ] Rate limiting per API key (Redis + `@fastify/rate-limit`)
- [ ] Fail-closed review: confirm unexpected internal errors block rather than pass through
- [ ] Load testing against the <150ms p95 overhead target
- [ ] `/metrics` endpoint (Prometheus format): request counts, block rates, retry rates, latency histograms

### Phase 11 — Reconsidered Features (Not Committed)
- [ ] **Off-topic detection**, if revisited: build the embedding-similarity version first (cheaper, more of a systems-engineering story) before considering LLM-as-judge
- [ ] LLM-as-judge as an optional pluggable strategy for injection detection, for tenants willing to accept the added latency/cost for higher accuracy
- [ ] Streaming response support (SSE passthrough, guardrails applied to accumulated output)

---

## Sequencing Notes

- **PII and injection detection (MVP Phases 2–3) are the load-bearing weeks of this plan.** If something has to slip, it should not be these — the schema/retry work in Phase 4 is more mechanical and easier to compress if needed.
- **Audit logging (MVP Phase 5) should ideally be threaded through Phases 2–4 incrementally** rather than bolted on at the end, if time allows — it's easier to log a decision at the point it's made than retrofit it. But if time is genuinely tight, doing it as a single dedicated phase at the end (as scheduled) is an acceptable compromise for the two-week window.
- **Off-topic detection is intentionally absent from the MVP.** If you find yourself with spare time in the two weeks, put it into deeper PII/injection test coverage before considering adding this back in — it was cut specifically because it was the highest-risk, least-proven feature relative to the timeline.
