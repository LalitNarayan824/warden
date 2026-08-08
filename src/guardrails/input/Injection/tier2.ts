// src/guardrails/input/Injection/tier2.ts
import { createPromptDefense, DefenseResult } from "@stackone/defender";

let defense: ReturnType<typeof createPromptDefense> | null = null;

function getDefense() {
  if (!defense) {
    defense = createPromptDefense({ blockHighRisk: true });
  }
  return defense;
}

export async function warmupTier2() {
  await getDefense().warmupTier2();
}

export async function scanTier2(content: string): Promise<DefenseResult> {
  return getDefense().defendToolResult(content, "user_input");
}
