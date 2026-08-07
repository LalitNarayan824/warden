// src/guardrails/input/Pii/redactPii.ts
import { removePII } from "@coffeeandfun/remove-pii";
import { ChatMessage } from "../../../adapters/base-adapter.js";

// as of now , the redaction policy is strict , in future we can make it configurable
const options = {
  email:          { remove: true , replacement: "[EMAIL_ADDRESS]"},
  phone:          { remove: true , replacement: "[PHONE_NUMBER]"},
  ssn:            { remove: true , replacement: "[SSN]"},
  creditCard:     { remove: true , replacement: "[CREDIT_CARD]"},
  address:        { remove: true , replacement: "[ADDRESS]"},
  passport:       { remove: true , replacement: "[PASSPORT]"},
  driversLicense: { remove: true , replacement: "[DRIVERS_LICENSE]"},
  ipAddress:      { remove: true , replacement: "[IP_ADDRESS]"},
  zipCode:        { remove: true , replacement: "[ZIP_CODE]"},
  bankAccount:    { remove: true , replacement: "[BANK_ACCOUNT]"},
  url:            { remove: true , replacement: "[URL]"},
  dateOfBirth:    { remove: true , replacement: "[DATE_OF_BIRTH]"}
};

export function redactPii(messages: ChatMessage[]): ChatMessage[] {
    return messages.map((message) => {
        if (!message.content) return message;
        return {
            ...message,
            content: removePII(message.content, options),
        };
    });
}
