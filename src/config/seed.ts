// src/config/seed.ts
import { loadPolicy } from "./policy.js";
import { PolicyStore } from "./policy-store.js";
import { TENANTS } from "./tenants.js";

export async function seedPolicies(store: PolicyStore): Promise<void> {
  for (const [key, tenant] of Object.entries(TENANTS)) {
    try {
      await store.get(tenant.tenantId);
      // Already seeded — skip
    } catch {
      // No policy in the store yet → seed from YAML
      const parsed = loadPolicy(tenant.policyFile);
      await store.set(tenant.tenantId, parsed);
      console.log(`Seeded policy for tenant ${tenant.tenantId} from ${tenant.policyFile}`);
    }
  }
}
