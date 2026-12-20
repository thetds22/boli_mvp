import {
  createItemSchema,
  createLiveSessionSchema,
  sessionIdParamSchema,
  setActiveItemSchema,
} from "@boli/shared";
import type { FastifyPluginAsync } from "fastify";
import type { SellerAuthenticator } from "../services/seller-auth";
import {
  SellerSessionError,
  type SellerSessionRepository,
} from "../services/seller-sessions";

export interface SellerSessionRoutesOptions {
  repo: SellerSessionRepository;
  authenticateSeller: SellerAuthenticator;
}

export const sellerSessionRoutes: FastifyPluginAsync<
  SellerSessionRoutesOptions
> = async (app, options) => {
  app.addHook("preHandler", async (request, reply) => {
    const seller = await options.authenticateSeller(
      request.headers.authorization,
    );
    if (!seller) {
      return reply.code(401).send({
        error: "UNAUTHORIZED",
        message: "Valid Bearer token required",
      });
    }
    request.seller = seller;
  });

  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof SellerSessionError) {
      return reply.code(err.statusCode).send({
        error: err.code,
        message: err.message,
      });
    }
    throw err;
  });

  app.post("/api/v1/sessions", async (request, reply) => {
    const parsed = createLiveSessionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        issues: parsed.error.issues,
      });
    }

    const seller = request.seller!;
    const session = await options.repo.createSession(
      seller.sellerId,
      parsed.data,
    );
    return reply.code(201).send({ session });
  });

  app.get("/api/v1/sessions", async (request, reply) => {
    const seller = request.seller!;
    const sessions = await options.repo.listSessions(seller.sellerId);
    return reply.code(200).send({
      seller: {
        id: seller.sellerId,
        businessName: seller.businessName,
      },
      sessions,
    });
  });

  app.get("/api/v1/sessions/:sessionId", async (request, reply) => {
    const params = sessionIdParamSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        issues: params.error.issues,
      });
    }

    const seller = request.seller!;
    const detail = await options.repo.getSessionDetail(
      seller.sellerId,
      params.data.sessionId,
    );

    if (!detail) {
      return reply.code(404).send({
        error: "SESSION_NOT_FOUND",
        message: "Live session not found",
      });
    }

    return reply.code(200).send(detail);
  });

  app.post("/api/v1/sessions/:sessionId/items", async (request, reply) => {
    const params = sessionIdParamSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        issues: params.error.issues,
      });
    }

    const body = createItemSchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        issues: body.error.issues,
      });
    }

    const seller = request.seller!;
    const item = await options.repo.addItem(
      seller.sellerId,
      params.data.sessionId,
      body.data,
    );
    return reply.code(201).send({ item });
  });

  app.patch(
    "/api/v1/sessions/:sessionId/active-item",
    async (request, reply) => {
      const params = sessionIdParamSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({
          error: "VALIDATION_ERROR",
          issues: params.error.issues,
        });
      }

      const body = setActiveItemSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({
          error: "VALIDATION_ERROR",
          issues: body.error.issues,
        });
      }

      const seller = request.seller!;
      const session = await options.repo.setActiveItem(
        seller.sellerId,
        params.data.sessionId,
        body.data.itemId,
      );
      return reply.code(200).send({ session });
    },
  );

  app.patch("/api/v1/sessions/:sessionId/end", async (request, reply) => {
    const params = sessionIdParamSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({
        error: "VALIDATION_ERROR",
        issues: params.error.issues,
      });
    }

    const seller = request.seller!;
    const session = await options.repo.endSession(
      seller.sellerId,
      params.data.sessionId,
    );
    return reply.code(200).send({ session });
  });
};