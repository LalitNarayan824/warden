// src/guardrails/output/retry.ts
import { ChatMessage, CompletionResult } from "../../adapters/base-adapter.js";
import { buildValidator } from "./validate.js";

export interface RetryOutcome {
  status: "valid" | "fallback";
  content: string;
  result?: CompletionResult;
  attempts: number;
  errors: string[];
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
}

export async function runWithRetry(
  call: (messages: ChatMessage[]) => Promise<CompletionResult>,
  messages: ChatMessage[],
  schema: unknown,
  maxRetries: number,
  fallbackMessage: string
): Promise<RetryOutcome> {
  const validate = buildValidator(schema);
  const errors: string[] = [];
  const usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const result = await call(messages);
    if (result.usage) {
      usage.promptTokens += result.usage.promptTokens ?? 0;
      usage.completionTokens += result.usage.completionTokens ?? 0;
      usage.totalTokens += result.usage.totalTokens ?? 0;
    }

    const check = validate(result.content);
    if (check.valid) {
      return { status: "valid", content: result.content, result, attempts: attempt + 1, errors, usage };
    }
    errors.push(check.error ?? "validation failed");

    if (attempt < maxRetries) {
      const correction: ChatMessage = {
        role: "system",
        content: `Your previous response was invalid. Violation: ${errors[errors.length - 1]}\nRespond with ONLY valid JSON matching this schema:\n${JSON.stringify(schema)}`,
      };
      messages = [...messages, correction];
    }
  }

  return { status: "fallback", content: fallbackMessage, attempts: maxRetries + 1, errors, usage };
}


/* 
How it works:

Loop runs maxRetries + 1 total calls (initial + retries), matching max_retry_attempts semantics
On each failure it appends a system correction message containing the exact violation + the schema, then retries
Early-exits with status: "valid" as soon as output matches
Exhausted → status: "fallback" with the tenant's fallback message
errors array accumulates every violation — this is what satisfies the "log every retry attempt" requirement in Phase 5
*/