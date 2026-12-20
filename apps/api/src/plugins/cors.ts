import type { FastifyInstance } from "fastify";

export interface CorsPluginOptions {
  allowedOrigin: string;
}

export function registerCorsHooks(
  app: FastifyInstance,
  options: CorsPluginOptions,
): void {
  const normalizedAllowed = options.allowedOrigin.replace(/\/+$/, "");

  app.addHook("onRequest", async (request, reply) => {
    const originHeader = request.headers.origin;
    const isAllowed =
      typeof originHeader === "string" &&
      originHeader.replace(/\/+$/, "") === normalizedAllowed;

    if (isAllowed) {
      reply.header("Access-Control-Allow-Origin", originHeader);
      reply.header("Vary", "Origin");
      reply.header("Access-Control-Allow-Credentials", "true");
      reply.header(
        "Access-Control-Allow-Methods",
        "GET,POST,PATCH,PUT,DELETE,OPTIONS",
      );
      reply.header(
        "Access-Control-Allow-Headers",
        "Content-Type,Authorization",
      );
    }

    if (request.method === "OPTIONS") {
      return reply.code(204).send();
    }
  });
}