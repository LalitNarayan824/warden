import { pgTable, serial, text, jsonb, integer, timestamp } from "drizzle-orm/pg-core";

export const auditLogs = pgTable("audit_logs", {
  id: serial("id").primaryKey(),
  tenantId: text("tenant_id").notNull(),
  model: text("model").notNull(),
  provider: text("provider").notNull(),
  inputChecks: jsonb("input_checks").notNull(),
  outputChecks: jsonb("output_checks").notNull(),
  retries: integer("retries").notNull().default(0),
  decision: text("decision").notNull(),
  reason: text("reason"),
  latencyMs: integer("latency_ms").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});


export const policies = pgTable("policies", {
  tenantId: text("tenant_id").primaryKey(),
  policy: jsonb("policy").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
