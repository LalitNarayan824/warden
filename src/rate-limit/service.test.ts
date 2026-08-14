// src/rate-limit/service.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { fakeRedis } = vi.hoisted(() => ({ fakeRedis: { eval: vi.fn() } }));

vi.mock("../cache/redis.js", () => ({ redis: fakeRedis }));

import { checkAndReserve, reconcile } from "./service.js";

const TPM = 6000;
const key = (t: string) => `rate_limit:tpm:${t}`;

// Mirrors tokenBucket.lua so tests exercise the real service logic
function fakeEvalBucket(currentTokens: number, requested: number, refillPerSec: number) {
  fakeRedis.eval.mockResolvedValue(
    currentTokens >= requested
      ? [1, String(currentTokens - requested), 0]
      : [0, String(currentTokens), Math.ceil((requested - currentTokens) / refillPerSec)]
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("checkAndReserve", () => {
  it("allows when bucket has enough tokens", async () => {
    fakeEvalBucket(5000, 100, TPM / 60);
    const res = await checkAndReserve("demo", TPM, 100);

    expect(res.allowed).toBe(true);
    expect(res.tokensRemaining).toBe(4900);
    expect(res.skipped).toBe(false);
    expect(fakeRedis.eval).toHaveBeenCalledWith(
      expect.any(String),
      [key("demo")],
      expect.arrayContaining([String(TPM)])
    );
  });

  it("blocks when bucket is short and returns retryAfter", async () => {
    fakeEvalBucket(100, 500, TPM / 60);
    const res = await checkAndReserve("demo", TPM, 500);

    expect(res.allowed).toBe(false);
    expect(res.retryAfter).toBeGreaterThan(0);
    expect(res.tokensRemaining).toBe(100);
  });

  it("fails open when redis throws", async () => {
    fakeRedis.eval.mockRejectedValue(new Error("upstream down"));
    const res = await checkAndReserve("demo", TPM, 100);

    expect(res.allowed).toBe(true);
    expect(res.skipped).toBe(true);
  });
});

describe("reconcile", () => {
  it("refunds unused reservation", async () => {
    fakeRedis.eval.mockResolvedValue("5000");
    await reconcile("demo", TPM, 1000, 600);

    expect(fakeRedis.eval).toHaveBeenCalledWith(
      expect.any(String),
      [key("demo")],
      expect.arrayContaining(["1000", "600"])
    );
  });

  it("does not throw when reconcile fails", async () => {
    fakeRedis.eval.mockRejectedValue(new Error("down"));
    await expect(reconcile("demo", TPM, 1000, 600)).resolves.toBeUndefined();
  });
});
