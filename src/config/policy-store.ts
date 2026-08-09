// src/config/policy-store.ts
import { eq, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { policies } from "../db/schema.js";
import { redis } from "../cache/redis.js";
import { PolicySchema, type Policy } from "./policy.js";

const cacheKey = (tenantId: string) => `policy:${tenantId}`;

export class PolicyStore {
    private l1 = new Map<string, Policy>();

    constructor(
        private deps: { db: typeof db; redis: typeof redis } = { db, redis }
    ) { }

    async get(tenantId: string): Promise<Policy> {
        // L1 — in-process map, ~0µs
        const l1Hit = this.l1.get(tenantId);
        if (l1Hit) return l1Hit;

        // L2 — Upstash Redis (optional; if down, fall through to PG)
        if (this.deps.redis) {
            try {
                const raw = await this.deps.redis.get(cacheKey(tenantId));
                if (raw) {
                    const policy = PolicySchema.parse(
                        typeof raw === "string" ? JSON.parse(raw) : raw
                    );
                    this.l1.set(tenantId, policy);
                    return policy;
                }

            } catch (err) {
                console.warn("PolicyStore: Redis read failed, falling back to PG", err);
            }
        }

        // L3 — Postgres (source of truth)
        let policy: Policy;
        try {
            const rows = await this.deps.db
                .select()
                .from(policies)
                .where(eq(policies.tenantId, tenantId))
                .limit(1);

            const row = rows[0];
            if (!row) throw new Error(`No policy found for tenant: ${tenantId}`);
            policy = PolicySchema.parse(row.policy);
        } catch (err) {
            // Serve stale from L1 if the DB is down too — then fail loudly
            const stale = this.l1.get(tenantId);
            if (stale) {
                console.warn("PolicyStore: PG read failed, serving stale policy", err);
                return stale;
            }
            throw err;
        }

        // Warm caches — Redis failure here is NOT a PG failure
        this.l1.set(tenantId, policy);
        if (this.deps.redis) {
            try {
                await this.deps.redis.set(cacheKey(tenantId), JSON.stringify(policy));
            } catch (err) {
                console.warn("PolicyStore: Redis warm failed (L1 still valid)", err);
            }
        }
        return policy;
    }

    // Write-through: validate → PG → Redis → Map. This IS the hot-reload.
    async set(tenantId: string, policy: unknown): Promise<Policy> {
        const parsed = PolicySchema.parse(policy); // throws → caller returns 400

        await this.deps.db
            .insert(policies)
            .values({ tenantId, policy: parsed, updatedAt: new Date() })
            .onConflictDoUpdate({
                target: policies.tenantId,
                set: { policy: parsed, updatedAt: new Date() },
            });

        if (this.deps.redis) {
            try {
                await this.deps.redis.set(cacheKey(tenantId), JSON.stringify(parsed));
            } catch (err) {
                console.warn("PolicyStore: Redis write failed (PG is source of truth)", err);
            }
        }
        this.l1.set(tenantId, parsed);

        return parsed;
    }

    async invalidate(tenantId: string): Promise<void> {
        this.l1.delete(tenantId);
        if (this.deps.redis) {
            try {
                await this.deps.redis.del(cacheKey(tenantId));
            } catch (err) {
                console.warn("PolicyStore: Redis delete failed (will self-heal on next read)", err);
            }
        }
    }

    async status() {
        let redisOk: boolean | null = null;
        if (this.deps.redis) {
            try {
                await this.deps.redis.ping();
                redisOk = true;
            } catch {
                redisOk = false;
            }
        }
        return {
            l1Instances: this.l1.size,
            redisConfigured: this.deps.redis !== null,
            redisReachable: redisOk,
            dbReachable: await this.checkDb(), // simple SELECT 1, wrapped in try/catch → boolean
        };
    }

    private async checkDb(): Promise<boolean> {
        try {
            await this.deps.db.execute(sql`SELECT 1`);
            return true;
        } catch {
            return false;
        }
    }
}
