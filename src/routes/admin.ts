import { FastifyInstance } from "fastify";
import { z } from "zod";
import { adminAuthHook } from "../plugins/admin-auth.js";
import { PolicySchema } from "../config/policy.js";
import { db } from "../db/index.js";
import { eq } from "drizzle-orm";
import { users } from "../db/schema.js";

export default async function adminRoutes(app: FastifyInstance) {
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
}
