// src/guardrails/input/Pii/checkPii.ts
import { detectPII } from "@coffeeandfun/remove-pii";
import { ChatMessage } from "../../../adapters/base-adapter.js";

export function checkPii(messages: ChatMessage[]): boolean {
    for (const message of messages) {
        if (message.content) {
            const result = detectPII(message.content);
            if (result.hasPII) {
                return true;
            }
        }
    }
    return false;
}
