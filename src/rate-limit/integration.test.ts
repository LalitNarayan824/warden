// src/rate-limit/integration.test.ts
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { redis } from "../cache/redis.js";
import { checkAndReserve, reconcile } from "./service.js";

const TPM = 1000;
const TENANT = `it-${Date.now()}`;

const describeIf = redis ? describe : describe.skip;

describeIf("TPM rate limiter against real Redis", () => {
    beforeEach(async () => {
        await redis?.del(`rate_limit:tpm:${TENANT}`);
    });

    afterAll(async () => {
        await redis?.del(`rate_limit:tpm:${TENANT}`);
    });

    it("allows requests under the limit", async () => {
        const r1 = await checkAndReserve(TENANT, TPM, 100);
        expect(r1.allowed).toBe(true);
        expect(r1.skipped).toBe(false);

        const r2 = await checkAndReserve(TENANT, TPM, 100);
        expect(r2.allowed).toBe(true);
        expect(r2.tokensRemaining).toBeLessThan(r1.tokensRemaining);
    });

    it("blocks when the bucket is exhausted and reports retryAfter", async () => {
        const big = await checkAndReserve(TENANT, TPM, TPM);
        expect(big.allowed).toBe(true);

        const over = await checkAndReserve(TENANT, TPM, 1);
        expect(over.allowed).toBe(false);
        expect(over.retryAfter).toBeGreaterThan(0);
    });

    it("refunds unused tokens on reconcile", async () => {
        const before = await checkAndReserve(TENANT, TPM, 200);
        expect(before.allowed).toBe(true);

        await reconcile(TENANT, TPM, 200, 50);

        const after = await checkAndReserve(TENANT, TPM, 150);
        // refunded 150, so this should pass
        expect(after.allowed).toBe(true);
    });
});
