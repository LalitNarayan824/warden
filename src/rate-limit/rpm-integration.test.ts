// src/rate-limit/rpm-integration.test.ts
// Integration tests that run against a real Redis instance (auto-skipped if Redis is not configured).
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { redis } from "../cache/redis.js";
import { checkRpm } from "./rpm-service.js";

const RPM = 5; // intentionally small so we can exhaust it quickly
const TENANT = `rpm-it-${Date.now()}`;
const rpmKey = `rate_limit:rpm:${TENANT}`;

const describeIf = redis ? describe : describe.skip;

describeIf("RPM rate limiter against real Redis", () => {
    beforeEach(async () => {
        await redis?.del(rpmKey);
    });

    afterAll(async () => {
        await redis?.del(rpmKey);
    });

    it("allows requests under the limit", async () => {
        const r1 = await checkRpm(TENANT, RPM);
        expect(r1.allowed).toBe(true);
        expect(r1.current).toBe(1);
        expect(r1.skipped).toBe(false);

        const r2 = await checkRpm(TENANT, RPM);
        expect(r2.allowed).toBe(true);
        expect(r2.current).toBe(2);
    });

    it("blocks when the RPM limit is exhausted", async () => {
        // Burn through all RPM slots
        for (let i = 0; i < RPM; i++) {
            const r = await checkRpm(TENANT, RPM);
            expect(r.allowed).toBe(true);
        }

        // Next request should be blocked
        const over = await checkRpm(TENANT, RPM);
        expect(over.allowed).toBe(false);
        expect(over.retryAfter).toBeGreaterThan(0);
        expect(over.current).toBeGreaterThanOrEqual(RPM);
    });

    it("different tenants have independent counters", async () => {
        const tenantA = `${TENANT}-a`;
        const tenantB = `${TENANT}-b`;

        // Exhaust tenant A
        for (let i = 0; i < RPM; i++) {
            await checkRpm(tenantA, RPM);
        }
        const overA = await checkRpm(tenantA, RPM);
        expect(overA.allowed).toBe(false);

        // Tenant B should still be fine
        const resB = await checkRpm(tenantB, RPM);
        expect(resB.allowed).toBe(true);

        // Cleanup
        await redis?.del(`rate_limit:rpm:${tenantA}`);
        await redis?.del(`rate_limit:rpm:${tenantB}`);
    });

    it("returns monotonically increasing current count", async () => {
        const counts: number[] = [];
        for (let i = 0; i < 3; i++) {
            const r = await checkRpm(TENANT, RPM);
            counts.push(r.current);
        }

        for (let i = 1; i < counts.length; i++) {
            expect(counts[i]).toBeGreaterThan(counts[i - 1]!);
        }
    });
});
