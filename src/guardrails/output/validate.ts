// src/guardrails/output/validate.ts
import { z } from "zod";

export interface ValidationResult {
  valid: boolean;
  parsed?: unknown;
  error?: string;
}

export function buildValidator(schema: unknown) {
  const zodType = z.fromJSONSchema(schema as never);

  return (rawContent: string): ValidationResult => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawContent);
    } catch {
      return { valid: false, error: "response is not valid JSON" };
    }
    const result = zodType.safeParse(parsed);
    return result.success
      ? { valid: true, parsed: result.data }
      : { valid: false, error: result.error.message };
  };
}
