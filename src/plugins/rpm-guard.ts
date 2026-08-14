// src/plugins/rpm-guard.ts
// Fastify plugin that registers a global onRequest hook for RPM rate-limiting.
// Skips unauthenticated routes (health, auth endpoints) and tenants without
// a resolved identity. Requires the auth hook to have already populated req.tenant.

import fp from "fastify-plugin";
import { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { checkRpm } from "../rate-limit/rpm-service.js";

// Routes that are NOT subject to RPM (public / unauthenticated)
const SKIP_PREFIXES = ["/health", "/auth/register", "/auth/login"];

function shouldSkip(url: string): boolean {
    return SKIP_PREFIXES.some((p) => url.startsWith(p));
}

async function rpmGuardPlugin(app: FastifyInstance) {
    // This runs AFTER preHandler (where auth hooks resolve req.tenant / req.user)
    // We use onRequest so it fires first, but tenant is only available after auth.
    // Instead, use a preHandler hook with a low-priority approach:
    // Fastify guarantees preHandler hooks run in registration order.
    // Since this plugin is registered in app.ts AFTER the route plugins,
    // individual route preHandlers (auth) run first, then this global one.
    //
    // Actually — Fastify's `addHook('onRequest')` fires before route-level
    // preHandler, so tenant won't be available yet. We need to use
    // `addHook('preHandler')` at the application level so it fires AFTER
    // route-level preHandler hooks.

    app.addHook("preHandler", async (req: FastifyRequest, reply: FastifyReply) => {
        // Skip public routes
        if (shouldSkip(req.url)) return;

        // Skip if no tenant identity (unauthenticated request — the auth hook
        // will have already sent a 401, so we don't need to do anything)
        const tenantId = req.tenant?.tenantId ?? (req as any).user?.tenantId;
        if (!tenantId) return;

        // Resolve the tenant policy
        let rpm: number;
        try {
            const policy = await req.server.policyStore.get(tenantId);
            rpm = policy.rate_limits.rpm;
        } catch {
            // No policy found — use a sensible default
            rpm = 60;
        }

        const result = await checkRpm(tenantId, rpm);

        // Always set rate-limit headers
        reply.header("X-RateLimit-Limit-Requests", String(rpm));
        if (!result.skipped) {
            reply.header("X-RateLimit-Remaining-Requests", String(Math.max(0, rpm - result.current)));
        }

        if (!result.allowed) {
            reply.header("Retry-After", String(result.retryAfter));
            return reply.code(429).send({
                error: {
                    message: "Request rate limit exceeded",
                    type: "request_rate_limit_exceeded",
                    retryAfter: result.retryAfter,
                },
            });
        }
    });
}

export default fp(rpmGuardPlugin, { name: "rpm-guard" });
