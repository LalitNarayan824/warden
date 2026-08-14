// src/rate-limit/token-counter.ts
import { ChatMessage } from "../adapters/base-adapter.js";

const INPUT_OVERESTIMATE_MULTIPLIER = 1.25;

export interface RequestCost {
  inputTokens: number;
  maxOutputTokens: number;
  estimatedTotal: number;
}

export function countInputTokens(messages: ChatMessage[]): number {
  return messages.reduce(
    (sum, m) => sum + Math.ceil((m.content?.length ?? 0) / 4 * INPUT_OVERESTIMATE_MULTIPLIER),
    0
  );
}

export function estimateRequestCost(
  messages: ChatMessage[],
  maxOutputTokens = 1024
): RequestCost {
  const inputTokens = countInputTokens(messages);
  return { inputTokens, maxOutputTokens, estimatedTotal: inputTokens + maxOutputTokens };
}
