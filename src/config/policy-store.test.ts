// src/config/policy-store.test.ts
import { describe, it, expect } from "vitest";
import { PolicyStore } from "./policy-store.js";

function makeFakeDb() {
  const rows = new Map<string, any>();
  return {
    rows,
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => [rows.get("demo")].filter(Boolean),
        }),
      }),
    }),
    insert: () => {
      let v: any;
      const self = {
        values: (data: any) => { v = data; return self; },
        onConflictDoUpdate: () => ({
          then: (resolve: (x: any) => void) => {
            rows.set(v.tenantId, { policy: v.policy });
            resolve(undefined);
          },
        }),
      };
      return self;
    },
  };
}

function makeFakeRedis(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    store,
    get: async (k: string) => store.get(k) ?? null,
    set: async (k: string, v: string) => store.set(k, v),
    del: async (k: string) => store.delete(k),
  };
}

const VALID_POLICY = {
  pii_action: "redact",
  injection_detection: { enabled: true, tier2: true },
  max_retry_attempts: 2,
  fallback_message: "fallback",
  providers: { allowed: ["openai"], default: "openai" },
};

describe("PolicyStore.get", () => {
  it("reads through L3 (PG) on a cold cache and warms L1 + L2", async () => {
    const db = makeFakeDb();
    const redis = makeFakeRedis();
    db.rows.set("demo", { policy: VALID_POLICY });
    const store = new PolicyStore({ db: db as any, redis: redis as any });

    const p1 = await store.get("demo");
    expect(p1.pii_action).toBe("redact");
    expect(redis.store.has("policy:demo")).toBe(true);
  });

  it("serves L1 on repeat calls without touching PG", async () => {
    const db = makeFakeDb();
    db.rows.set("demo", { policy: VALID_POLICY });
    const store = new PolicyStore({ db: db as any, redis: null as any });

    await store.get("demo");
    db.rows.delete("demo");
    const p2 = await store.get("demo");
    expect(p2.max_retry_attempts).toBe(2);
  });

  it("falls back to PG when Redis is down", async () => {
    const db = makeFakeDb();
    db.rows.set("demo", { policy: VALID_POLICY });
    const store = new PolicyStore({
      db: db as any,
      redis: {
        get: async () => { throw new Error("redis down"); },
        set: async () => {},
      } as any,
    });

    const p = await store.get("demo");
    expect(p.pii_action).toBe("redact");
  });

  it("throws for an unknown tenant", async () => {
    const store = new PolicyStore({ db: makeFakeDb() as any, redis: null as any });
    await expect(store.get("nobody")).rejects.toThrow(/No policy found/);
  });
});

describe("PolicyStore.set", () => {
  it("writes through to PG, Redis, and L1", async () => {
    const db = makeFakeDb();
    const redis = makeFakeRedis();
    const store = new PolicyStore({ db: db as any, redis: redis as any });

    const saved = await store.set("demo", VALID_POLICY);
    expect(saved.max_retry_attempts).toBe(2);
    expect(redis.store.get("policy:demo")).toBeTruthy();
    expect(db.rows.has("demo")).toBe(true);
  });

  it("rejects malformed policy (throws → caller 400)", async () => {
    const store = new PolicyStore({ db: makeFakeDb() as any, redis: null as any });
    await expect(store.set("demo", { nope: true })).rejects.toThrow();
  });

  it("get returns the newly set policy (hot-reload works)", async () => {
    const db = makeFakeDb();
    const redis = makeFakeRedis();
    const store = new PolicyStore({ db: db as any, redis: redis as any });

    await store.set("demo", VALID_POLICY);
    const updated = await store.get("demo");
    expect(updated.providers.default).toBe("openai");
  });
});
