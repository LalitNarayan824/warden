import { FastifyInstance } from "fastify";
import { z } from "zod";
import { adminAuthHook } from "../plugins/admin-auth.js";
import { PolicySchema } from "../config/policy.js";
import { db } from "../db/index.js";

import { users } from "../db/schema.js";
import { and, eq, gte, lte, desc, sql } from "drizzle-orm";

import { auditLogs } from "../db/schema.js";


export default async function adminRoutes(app: FastifyInstance) {
    // admin/policies/:tenant
    app.get<{ Params: { tenant: string } }>(
        "/admin/policies/:tenant",
        { preHandler: adminAuthHook },
        async (req, reply) => {
            const tenantId = req.params.tenant;

            try {
                const policy = await req.server.policyStore.get(tenantId);
                return reply.send({ tenantId, policy });
            } catch (err) {
                if (err instanceof Error && err.message.includes("No policy found")) {
                    return reply.code(404).send({
                        error: { message: `No policy found for tenant ${tenantId}`, type: "not_found" },
                    });
                }
                throw err;
            }
        }
    );
    // admin/policies/:tenant
    app.put<{ Params: { tenant: string } }>(
        "/admin/policies/:tenant",
        { preHandler: adminAuthHook },
        async (req, reply) => {
            const tenantId = req.params.tenant;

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

            //check if tenant exists
            const tenant = await db.select().from(users).where(eq(users.tenantId, tenantId)).limit(1);
            if (tenant.length === 0) {
                return reply.code(404).send({
                    error: { message: `No tenant found with ID ${tenantId}`, type: "not_found" },
                });
            }

            const policy = await req.server.policyStore.set(tenantId, parsed.data);
            return reply.send({ tenantId, policy });
        }
    );

    app.get<{ Params: { tenant: string } }>(
        "/admin/logs/:tenant",
        { preHandler: adminAuthHook },
        async (req, reply) => {
            const tenantId = req.params.tenant;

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
        }
    );

    app.get(
        "/admin/tenants",
        { preHandler: adminAuthHook },
        async (_req, reply) => {
            const rows = await db
                .select({ tenantId: users.tenantId, email: users.email })
                .from(users);
            return reply.send(rows);
        }
    );

}
