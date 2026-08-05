// src/plugins/auth.ts
import { FastifyRequest, FastifyReply } from "fastify";
import { TENANTS } from "../config/tenants.js";

export async function authHook(req: FastifyRequest, reply: FastifyReply) {
  const key = req.headers.authorization?.replace("Bearer ", "");

  if (!key || !(key in TENANTS)) {
    return reply.code(401).send({
      error: { message: "Invalid or missing API key", type: "auth_error" },
    });
  }

  req.tenant = TENANTS[key as keyof typeof TENANTS];
}