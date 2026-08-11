import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { users, admins, policies } from "../db/schema.js";
import { hashPassword } from "../auth/password.js";
import { loadPolicy } from "./policy.js";
import { PolicyStore } from "./policy-store.js";

const DEMO_USER = {
  email: "demo@warden.dev",
  password: "demo-password-123",
  apiKey: "sk-tenant-demo-123",
  tenantId: "demo",
};

const DEMO_ADMIN = {
  email: "admin@warden.dev",
  password: "admin-password-123",
};

export async function seedPolicies(store: PolicyStore): Promise<void> {
  // demo tenant user (keeps existing tests working — they use sk-tenant-demo-123)
  const existingUser = await db
    .select()
    .from(users)
    .where(eq(users.apiKey, DEMO_USER.apiKey))
    .limit(1);
  if (existingUser.length === 0) {
    await db.insert(users).values({
      email: DEMO_USER.email,
      passwordHash: await hashPassword(DEMO_USER.password),
      tenantId: DEMO_USER.tenantId,
      apiKey: DEMO_USER.apiKey,
    });
    console.log(`Seeded demo user ${DEMO_USER.email}`);
  }

  // admin (Phase 9 needs one)
  const existingAdmin = await db
    .select()
    .from(admins)
    .where(eq(admins.email, DEMO_ADMIN.email))
    .limit(1);
  if (existingAdmin.length === 0) {
    await db.insert(admins).values({
      email: DEMO_ADMIN.email,
      passwordHash: await hashPassword(DEMO_ADMIN.password),
    });
    console.log(`Seeded admin ${DEMO_ADMIN.email}`);
  }

  // demo policy — via the store so L1/L2 caches stay warm
  try {
    await store.get(DEMO_USER.tenantId);
  } catch {
    await store.set(DEMO_USER.tenantId, loadPolicy("demo.yaml"));
    console.log(`Seeded policy for tenant ${DEMO_USER.tenantId}`);
  }
}
