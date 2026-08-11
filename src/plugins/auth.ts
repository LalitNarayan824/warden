import { FastifyRequest, FastifyReply } from "fastify";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { users } from "../db/schema.js";

export async function authHook(req: FastifyRequest, reply: FastifyReply) {
  const auth = req.headers.authorization;
  const key = auth?.startsWith("Bearer ") ? auth.slice("Bearer ".length) : null;

  if (!key || !key.startsWith("sk-")) {
    return reply.code(401).send({
      error: { message: "Invalid or missing API key", type: "auth_error" },
    });
  }

  const rows = await db
    .select()
    .from(users)
    .where(eq(users.apiKey, key))
    .limit(1);
  const user = rows[0];

  if (!user) {
    return reply.code(401).send({
      error: { message: "Invalid or missing API key", type: "auth_error" },
    });
  }

  req.tenant = { tenantId: user.tenantId, email: user.email };
}
