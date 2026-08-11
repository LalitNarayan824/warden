import { FastifyRequest, FastifyReply } from "fastify";

export async function adminAuthHook(req: FastifyRequest, reply: FastifyReply) {
  try {
    await req.jwtVerify();
  } catch {
    return reply.code(401).send({
      error: { message: "Invalid or missing token", type: "auth_error" },
    });
  }
  if (req.user.role !== "admin") {
    return reply.code(403).send({
      error: { message: "Admin access required", type: "forbidden" },
    });
  }
}
