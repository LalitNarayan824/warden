// src/guardrails/input/Injection/index.ts
import { ChatMessage } from "../../../adapters/base-adapter.js";
import { scanTier1 } from "./tier1.js";
import { scanTier2 } from "./tier2.js";

export interface InjectionConfig {
  enabled: boolean;
  tier2: boolean;
}

export async function processInjectionGuardrail(
  messages: ChatMessage[],
  config: InjectionConfig
) {
  if (!config.enabled) {
    return { status: "pass", messages, meta: { injection: { detected: false, action: "disabled" } } };
  }

  const userMessages = messages.filter((m) => m.role === "user");

  // TIER 1 — pattern matcher, fast fail
  for (const message of userMessages) {
    const tier1 = scanTier1(message.content);
    if (!tier1.safe) {
      return {
        status: "block",
        messages,
        meta: {
          injection: {
            detected: true,
            tier: 1,
            action: "block",
            threats: tier1.threats.map((t) => t.type),
          },
        },
      };
    }
  }

  // TIER 2 — semantic classifier (only if policy enables it)
  if (config.tier2) {
    for (const message of userMessages) {
      const tier2 = await scanTier2(message.content);
      if (!tier2.allowed) {
        return {
          status: "block",
          messages,
          meta: {
            injection: {
              detected: true,
              tier: 2,
              action: "block",
              riskLevel: tier2.riskLevel,
              score: tier2.tier2Score,
              detections: tier2.detections,
            },
          },
        };
      }
    }
  }

  return { status: "pass", messages, meta: { injection: { detected: false, action: "pass" } } };
}
