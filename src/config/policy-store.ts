// src/config/policy-store.ts
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { policies } from "../db/schema.js";
import { redis } from "../cache/redis.js";
import { PolicySchema, type Policy } from "./policy.js";

const cacheKey = (tenantId: string) => `policy:${tenantId}`;

export class PolicyStore {
  private l1 = new Map<string, Policy>();

  constructor(
    private deps: { db: typeof db; redis: typeof redis } = { db, redis }
  ) {}

  async get(tenantId: string): Promise<Policy> {
    // L1 — in-process map, ~0µs
    const l1Hit = this.l1.get(tenantId);
    if (l1Hit) return l1Hit;

    // L2 — Upstash Redis (optional; if down, fall through to PG)
    if (this.deps.redis) {
      try {
        const raw = await this.deps.redis.get<string>(cacheKey(tenantId));
        if (raw) {
          const policy = PolicySchema.parse(JSON.parse(raw));
          this.l1.set(tenantId, policy);
          return policy;
        }
      } catch (err) {
        console.warn("PolicyStore: Redis read failed, falling back to PG", err);
      }
    }

    // L3 — Postgres (source of truth)
    try {
      const rows = await this.deps.db
        .select()
        .from(policies)
        .where(eq(policies.tenantId, tenantId))
        .limit(1);

      const row = rows[0];
      if (!row) throw new Error(`No policy found for tenant: ${tenantId}`);

      const policy = PolicySchema.parse(row.policy);
      this.l1.set(tenantId, policy); // warm L1
      if (this.deps.redis) {
        await this.deps.redis.set(cacheKey(tenantId), JSON.stringify(policy)); // warm L2
      }
      return policy;
    } catch (err) {
      // Serve stale from L1 if the DB is down too — then fail loudly
      const stale = this.l1.get(tenantId);
      if (stale) {
        console.warn("PolicyStore: PG read failed, serving stale policy", err);
        return stale;
      }
      throw err;
    }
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
      await this.deps.redis.set(cacheKey(tenantId), JSON.stringify(parsed));
    }
    this.l1.set(tenantId, parsed);

    return parsed;
  }

  async invalidate(tenantId: string): Promise<void> {
    this.l1.delete(tenantId);
    if (this.deps.redis) {
      await this.deps.redis.del(cacheKey(tenantId));
    }
  }
}
