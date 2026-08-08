// src/guardrails/output/retry.test.ts
import { describe, it, expect } from "vitest";
import { runWithRetry } from "./retry.js";
import { ScriptedAdapter } from "../../adapters/scripted-adapter.js";

const schema = {
  type: "object",
  properties: { answer: { type: "string" }, confidence: { type: "number" } },
  required: ["answer", "confidence"],
};

describe("runWithRetry", () => {
  it("returns valid output on first try when it matches the schema", async () => {
    const adapter = new ScriptedAdapter([JSON.stringify({ answer: "ok", confidence: 0.9 })]);
    const outcome = await runWithRetry(
      (m) => adapter.complete({ model: "x", messages: m }),
      [],
      schema,
      2,
      "fallback"
    );
    expect(outcome.status).toBe("valid");
    expect(outcome.attempts).toBe(1);
  });

  it("corrects malformed output with a retry", async () => {
    const adapter = new ScriptedAdapter([
      "not valid json",
      JSON.stringify({ answer: "fixed", confidence: 0.5 }),
    ]);
    const outcome = await runWithRetry(
      (m) => adapter.complete({ model: "x", messages: m }),
      [],
      schema,
      2,
      "fallback"
    );
    expect(outcome.status).toBe("valid");
    expect(outcome.attempts).toBe(2);
  });

  it("returns fallback when retries are exhausted", async () => {
    const adapter = new ScriptedAdapter(["always broken"]);
    const outcome = await runWithRetry(
      (m) => adapter.complete({ model: "x", messages: m }),
      [],
      schema,
      2,
      "sorry, fallback"
    );
    expect(outcome.status).toBe("fallback");
    expect(outcome.content).toBe("sorry, fallback");
    expect(outcome.attempts).toBe(3);
  });

  it("honors max_retry_attempts=0 (no retry, immediate fallback)", async () => {
    const adapter = new ScriptedAdapter(["broken"]);
    const outcome = await runWithRetry(
      (m) => adapter.complete({ model: "x", messages: m }),
      [],
      schema,
      0,
      "fb"
    );
    expect(outcome.status).toBe("fallback");
    expect(outcome.attempts).toBe(1);
  });
});
