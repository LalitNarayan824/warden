import { FastifyInstance } from "fastify";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { users } from "../db/schema.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { generateApiKey, generateTenantId } from "../auth/api-key.js";
import { admins } from "../db/schema.js";

const RegisterSchema = z.object({
    email: z.string().email(),
    password: z.string().min(8),
});

const LoginSchema = z.object({
    email: z.string().email(),
    password: z.string(),
});

export default async function authRoutes(app: FastifyInstance) {
    app.post("/auth/register", async (req, reply) => {
        const parsed = RegisterSchema.safeParse(req.body);
        if (!parsed.success) {
            return reply.code(400).send({
                error: {
                    message: "Invalid registration payload",
                    type: "validation_error",
                    details: parsed.error.flatten(),
                },
            });
        }

        const { email, password } = parsed.data;

        const existing = await db
            .select()
            .from(users)
            .where(eq(users.email, email))
            .limit(1);
        if (existing.length > 0) {
            return reply.code(409).send({
                error: { message: "An account with this email already exists", type: "email_taken" },
            });
        }

        const passwordHash = await hashPassword(password);
        const tenantId = generateTenantId();
        const apiKey = generateApiKey();

        await db.insert(users).values({ email, passwordHash, tenantId, apiKey });

        const token = app.jwt.sign({ sub: email, tenantId, role: "tenant" });

        return reply.code(201).send({
            apiKey,
            token,
            tenant: { tenantId, email },
        });
    });

    app.post("/auth/login", async (req, reply) => {
        const parsed = LoginSchema.safeParse(req.body);
        if (!parsed.success) {
            return reply.code(400).send({
                error: {
                    message: "Invalid login payload",
                    type: "validation_error",
                    details: parsed.error.flatten(),
                },
            });
        }

        const { email, password } = parsed.data;

        const userRows = await db
            .select()
            .from(users)
            .where(eq(users.email, email))
            .limit(1);
        const user = userRows[0];

        if (user) {
            if (!(await verifyPassword(password, user.passwordHash))) {
                return reply.code(401).send({
                    error: { message: "Invalid email or password", type: "auth_error" },
                });
            }
            const token = app.jwt.sign({
                sub: user.email,
                tenantId: user.tenantId,
                role: "tenant",
            });
            return reply.send({ token, tenant: { tenantId: user.tenantId, email: user.email } });
        }

        const adminRows = await db
            .select()
            .from(admins)
            .where(eq(admins.email, email))
            .limit(1);
        const admin = adminRows[0];

        if (admin && (await verifyPassword(password, admin.passwordHash))) {
            const token = app.jwt.sign({ sub: admin.email, role: "admin" });
            return reply.send({ token, admin: { email: admin.email } });
        }

        return reply.code(401).send({
            error: { message: "Invalid email or password", type: "auth_error" },
        });
    });

    app.get(
        "/auth/me",
        {
            preHandler: async (req, reply) => {
                try {
                    await req.jwtVerify();
                } catch {
                    return reply.code(401).send({
                        error: { message: "Invalid or missing token", type: "auth_error" },
                    });
                }
            },
        },
        async (req, reply) => {
            const rows = await db
                .select()
                .from(users)
                .where(eq(users.email, req.user.sub))
                .limit(1);
            const user = rows[0];

            if (!user) {
                return reply.code(401).send({
                    error: { message: "User no longer exists", type: "auth_error" },
                });
            }

            return {
                email: user.email,
                tenantId: user.tenantId,
                role: "tenant",
            };
        }
    );

}


