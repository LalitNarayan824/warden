// src/audit/audit.test.ts
import { describe, it, expect, vi, afterEach } from "vitest";
import { auditLogs } from "../db/schema.js";

const { dbInsert } = vi.hoisted(() => ({ dbInsert: vi.fn() }));

vi.mock("../db/index.js", () => ({
  db: { insert: dbInsert },
}));

import { logAuditEntry } from "./audit.js";

const entry = {
  tenantId: "demo",
  model: "m",
  provider: "openai",
  inputChecks: { pii: { detected: false, action: "redact" } },
  outputChecks: {},
  retries: 0,
  decision: "allowed",
  reason: undefined,
  latencyMs: 12,
};

afterEach(() => {
  vi.clearAllMocks();
});

describe("logAuditEntry", () => {
  it("inserts the audit row", async () => {
    const values = vi.fn().mockResolvedValue(undefined);
    dbInsert.mockReturnValue({ values });

    await logAuditEntry(entry);

    expect(dbInsert).toHaveBeenCalledWith(auditLogs);
    expect(values).toHaveBeenCalledWith(entry);
  });

  it("does not throw when the db write fails", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    dbInsert.mockReturnValue({
      values: vi.fn().mockRejectedValue(new Error("connection refused")),
    });

    await expect(logAuditEntry(entry)).resolves.toBeUndefined();

    errSpy.mockRestore();
  });
});
