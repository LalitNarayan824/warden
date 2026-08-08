// src/guardrails/input/Injection/tier1.ts
import vard from "@andersmyrmel/vard";

const detector = vard
  .moderate()
  .block("instructionOverride")
  .block("roleManipulation")
  .block("delimiterInjection")
  .block("systemPromptLeak")
  .block("encoding");

export function scanTier1(content: string) {
  return detector.safeParse(content);
}
