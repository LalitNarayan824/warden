import { FastifyInstance } from "fastify";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { users } from "../db/schema.js";
import { hashPassword } from "../auth/password.js";
import { generateApiKey, generateTenantId } from "../auth/api-key.js";

const RegisterSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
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
}
