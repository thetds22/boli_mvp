import "fastify";

export interface AuthenticatedSeller {
  sellerId: string;
  authUserId: string;
  businessName: string;
}

declare module "fastify" {
  interface FastifyRequest {
    rawBody?: Buffer;
    seller?: AuthenticatedSeller;
  }
}