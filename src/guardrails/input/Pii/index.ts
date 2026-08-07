import { checkPii } from "./checkPii.js";
import { redactPii } from "./redactPii.js";
import { ChatMessage } from "../../../adapters/base-adapter.js";

// Pure function returning decision + transformed messages + metadata
export function processPiiGuardrail(messages: ChatMessage[], piiAction: "allow" | "redact" | "block") {
  if (piiAction === "allow") {
    return { status: "pass", messages, meta: { pii: { detected: false, action: "allow" } } };
  }

  const detected = checkPii(messages);
  if (!detected) {
    return { status: "pass", messages, meta: { pii: { detected: false, action: piiAction } } };
  }

  if (piiAction === "block") {
    return { status: "block", messages, meta: { pii: { detected: true, action: "block" } } };
  }

  const redactedMessages = redactPii(messages);
  return { status: "pass", messages: redactedMessages, meta: { pii: { detected: true, action: "redact" } } };
}
