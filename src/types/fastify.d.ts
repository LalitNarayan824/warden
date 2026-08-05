// src/types/fastify.d.ts
import "fastify";

declare module "fastify" {
  interface FastifyRequest {
    tenant?: { tenantId: string; policyFile: string };
  }
}