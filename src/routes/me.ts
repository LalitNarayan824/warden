import { FastifyInstance } from "fastify";
import { tenantAuthHook } from "../plugins/tenant-auth.js";
import { PolicySchema } from "../config/policy.js";
import { and, eq, gte, lte, desc, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { auditLogs } from "../db/schema.js";


export default async function meRoutes(app: FastifyInstance) {
    app.get("/me/policy", { preHandler: tenantAuthHook }, async (req, reply) => {
        const tenantId = req.user.tenantId!;

        try {
            const policy = await req.server.policyStore.get(tenantId);
            return reply.send({ tenantId, policy });
        } catch (err) {
            if (err instanceof Error && err.message.includes("No policy found")) {
                return reply.code(404).send({
                    error: { message: "You have not created a policy yet", type: "not_found" },
                });
            }
            throw err;
        }
    });

    app.put("/me/policy", { preHandler: tenantAuthHook }, async (req, reply) => {
        const tenantId = req.user.tenantId!;

        const parsed = PolicySchema.safeParse(req.body);
        if (!parsed.success) {
            return reply.code(400).send({
                error: {
                    message: "Invalid policy",
                    type: "validation_error",
                    details: parsed.error.flatten(),
                },
            });
        }

        const policy = await req.server.policyStore.set(tenantId, parsed.data);
        return reply.send({ tenantId, policy });
    });

    app.get("/me/logs", { preHandler: tenantAuthHook }, async (req, reply) => {
        const tenantId = req.user.tenantId!;
        // @ts-ignore
        const { from, to, decision, limit = "50", offset = "0" } = req.query;

        const conditions = [eq(auditLogs.tenantId, tenantId)];
        if (from) conditions.push(gte(auditLogs.createdAt, new Date(from)));
        if (to) conditions.push(lte(auditLogs.createdAt, new Date(to)));
        if (decision) conditions.push(eq(auditLogs.decision, decision));

        const pageSize = Math.min(parseInt(limit, 10) || 50, 100);
        const pageOffset = Math.max(parseInt(offset, 10) || 0, 0);

        const [rows, total] = await Promise.all([
            db
                .select()
                .from(auditLogs)
                .where(and(...conditions))
                .orderBy(desc(auditLogs.createdAt))
                .limit(pageSize)
                .offset(pageOffset),
            db
                .select({ count: sql`count(*)` })
                .from(auditLogs)
                .where(and(...conditions)),
        ]);

        return reply.send({
            tenantId,
            total: Number(total[0]?.count ?? 0),
            limit: pageSize,
            offset: pageOffset,
            logs: rows,
        });
    });

}
