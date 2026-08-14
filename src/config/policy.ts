// src/config/policy.ts
import { z } from "zod";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as YAML from "js-yaml";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

// policy schema
export const PolicySchema = z.object({
    pii_action: z.enum(["redact", "block", "allow"]),
    injection_detection: z
        .object({
            enabled: z.boolean().default(true),
            tier2: z.boolean().default(true),
        })
        .default({ enabled: true, tier2: true }),
    max_retry_attempts: z.number().int().min(0).default(2),
    fallback_message: z.string(),
    providers: z.object({
        allowed: z.array(z.string()).min(1),
        default: z.string(),
    }),
    rate_limits: z
        .object({
            tpm: z.number().int().positive().default(2000),
            rpm: z.number().int().positive().default(60),
        })
        .default({ tpm: 2000, rpm: 60 }),

});

export type Policy = z.infer<typeof PolicySchema>;

// cache for policy files
const cache = new Map<string, Policy>();

// load policy file
export function loadPolicy(policyFile: string): Policy {
    if (cache.has(policyFile)) return cache.get(policyFile)!;

    const filePath = path.join(__dirname, policyFile);
    const raw = fs.readFileSync(filePath, "utf-8");
    const parsed = PolicySchema.parse(YAML.load(raw));

    cache.set(policyFile, parsed);
    return parsed;
}