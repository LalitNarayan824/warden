import "fastify";
import type { PolicyStore } from "../config/policy-store.js";

declare module "fastify" {
  interface FastifyInstance {
    policyStore: PolicyStore;
  }
  interface FastifyRequest {
    tenant?: { tenantId: string; email: string };
  }
}



declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: { sub: string; tenantId?: string; role: "tenant" | "admin" };
    user: { sub: string; tenantId?: string; role: "tenant" | "admin" };
  }
}

