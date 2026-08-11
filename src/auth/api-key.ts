import { randomBytes } from "node:crypto";

const PREFIX = "sk-";

export function generateApiKey(): string {
  return `${PREFIX}${randomBytes(24).toString("base64url")}`;
}

export function generateTenantId(): string {
  return `t_${randomBytes(12).toString("base64url")}`;
}
