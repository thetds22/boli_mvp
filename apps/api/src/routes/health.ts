import type { FastifyInstance } from "fastify";

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get("/health", { config: { rateLimit: false } }, async () => {
    return { status: "ok" as const };
  });
}