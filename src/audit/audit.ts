// src/audit/audit.ts
import { db } from "../db/index.js";
import { auditLogs } from "../db/schema.js";

export interface AuditEntry {
  tenantId: string;
  model: string;
  provider: string;
  inputChecks: unknown;
  outputChecks: unknown;
  retries: number;
  decision: string;
  reason?: string;
  latencyMs: number;
}

export async function logAuditEntry(entry: AuditEntry): Promise<void> {
  try {
    await db.insert(auditLogs).values(entry);
  } catch (err) {
    console.error("Audit write failed", err);
  }
}
