// src/rate-limit/token-counter.test.ts
import { describe, it, expect } from "vitest";
import { countInputTokens, estimateRequestCost } from "./token-counter.js";

const msg = (content: string) => ({ role: "user" as const, content });

describe("countInputTokens", () => {
  it("counts roughly 4 chars per token with 1.25x buffer", () => {
    // 4 chars: 1 * 1.25 -> ceil(1.25) = 2
    expect(countInputTokens([msg("abcd")])).toBe(2);
  });

  it("returns 0 for empty content", () => {
    expect(countInputTokens([msg("")])).toBe(0);
  });

  it("sums across multiple messages", () => {
    expect(countInputTokens([msg("abcd"), msg("efgh")])).toBe(4); // 2 + 2
  });
});

describe("estimateRequestCost", () => {
  it("adds input and max output tokens", () => {
    const cost = estimateRequestCost([msg("abcdefgh")], 512);
    // 8 chars: ceil(2 * 1.25) = ceil(2.5) = 3
    expect(cost.inputTokens).toBe(3);
    expect(cost.maxOutputTokens).toBe(512);
    expect(cost.estimatedTotal).toBe(515);
  });

  it("defaults max output to 1024", () => {
    const cost = estimateRequestCost([msg("hi")]);
    // 2 chars: ceil(0.5 * 1.25) = ceil(0.625) = 1
    expect(cost.maxOutputTokens).toBe(1024);
    expect(cost.estimatedTotal).toBe(1025);
  });
});
