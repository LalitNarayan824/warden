import { FastifyRequest, FastifyReply } from "fastify";

export async function tenantAuthHook(req: FastifyRequest, reply: FastifyReply) {
  try {
    await req.jwtVerify();
  } catch {
    return reply.code(401).send({
      error: { message: "Invalid or missing token", type: "auth_error" },
    });
  }
  if (req.user.role !== "tenant") {
    return reply.code(403).send({
      error: { message: "Tenant access required", type: "forbidden" },
    });
  }
}
