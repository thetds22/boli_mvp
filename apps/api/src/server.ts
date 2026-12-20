import path from "node:path";
import { createDbClient } from "@boli/db";
import { parseApiEnv } from "@boli/shared";
import { config as loadEnv } from "dotenv";
import { buildApp } from "./app";
import { parseLiveComment } from "./services/comment-parser";
import { PostgresIdempotencyStore } from "./services/idempotency";

// Load root monorepo .env cleanly on both Windows PowerShell and Linux
loadEnv({ path: path.resolve(process.cwd(), "../../.env") });
loadEnv();

async function main(): Promise<void> {
  const env = parseApiEnv();

  const metaAppSecret = env.META_APP_SECRET;
  const metaWebhookVerifyToken = env.META_WEBHOOK_VERIFY_TOKEN;

  if (!metaAppSecret || !metaWebhookVerifyToken) {
    throw new Error(
      "META_APP_SECRET and META_WEBHOOK_VERIFY_TOKEN are required to start @boli/api.",
    );
  }

  const { db, client } = createDbClient(env.DATABASE_URL);
  const idempotencyStore = new PostgresIdempotencyStore(db);

  const app = buildApp({
    metaAppSecret,
    metaWebhookVerifyToken,
    idempotencyStore,
    onLiveComment: async (comment) => {
      // Session 3 replaces this with BullMQ `ig-comments` enqueue + Redis SETNX lock
      const parsed = parseLiveComment(comment.text);
      app.log.info(
        {
          commentId: comment.commentId,
          igUserId: comment.igUserId,
          parsedType: parsed.type,
        },
        "Ingested unique IG live_comment",
      );
    },
  });

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, "Shutting down @boli/api");
    await app.close();
    await client.end({ timeout: 5 });
    process.exit(0);
  };

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  await app.listen({
    host: "0.0.0.0",
    port: env.API_PORT,
  });
}

main().catch((err: unknown) => {
  console.error("Fatal error starting @boli/api:", err);
  process.exit(1);
});