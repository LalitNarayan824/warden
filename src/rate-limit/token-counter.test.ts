// src/rate-limit/token-counter.test.ts
import { describe, it, expect } from "vitest";
import { countInputTokens, estimateRequestCost } from "./token-counter.js";

const msg = (content: string) => ({ role: "user" as const, content });

describe("countInputTokens", () => {
  it("counts roughly 4 chars per token", () => {
    expect(countInputTokens([msg("abcd")])).toBe(1);
    expect(countInputTokens([msg("abcdefghij")])).toBe(3); // ceil(10/4)
  });

  it("returns 0 for empty content", () => {
    expect(countInputTokens([msg("")])).toBe(0);
  });

  it("sums across multiple messages", () => {
    expect(countInputTokens([msg("abcd"), msg("efgh")])).toBe(2);
  });
});

describe("estimateRequestCost", () => {
  it("adds input and max output tokens", () => {
    const cost = estimateRequestCost([msg("abcdefgh")], 512);
    expect(cost.inputTokens).toBe(2);
    expect(cost.maxOutputTokens).toBe(512);
    expect(cost.estimatedTotal).toBe(514);
  });

  it("defaults max output to 1024", () => {
    const cost = estimateRequestCost([msg("hi")]);
    expect(cost.maxOutputTokens).toBe(1024);
    expect(cost.estimatedTotal).toBe(1024 + 1);
  });
});
