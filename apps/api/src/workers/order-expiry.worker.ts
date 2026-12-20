import {
  type OrderExpiryJobData,
  orderExpiryJobSchema,
  QUEUE_NAMES,
} from "@boli/shared";
import { Worker } from "bullmq";
import type {
  HandleExpiryOutcome,
  OrderCoordinator,
  OrderCoordinatorLogger,
} from "../services/order-coordinator";
import { parseBullMqConnection } from "../services/redis";

export interface OrderExpiryWorkerOptions {
  redisUrl: string;
  coordinator: OrderCoordinator;
  logger?: OrderCoordinatorLogger;
}

export function createOrderExpiryWorker(
  options: OrderExpiryWorkerOptions,
): Worker<OrderExpiryJobData, HandleExpiryOutcome> {
  const connection = parseBullMqConnection(options.redisUrl);

  const worker = new Worker<OrderExpiryJobData, HandleExpiryOutcome>(
    QUEUE_NAMES.ORDER_EXPIRY,
    async (job) => {
      const parsed = orderExpiryJobSchema.parse(job.data);
      const result = await options.coordinator.handleOrderExpiry(parsed);

      options.logger?.info(
        {
          jobId: job.id,
          orderId: parsed.orderId,
          itemId: parsed.itemId,
          outcome: result.outcome,
        },
        "Processed order-expiry job",
      );

      return result;
    },
    {
      connection,
      concurrency: 10,
      drainDelay: 5,
    },
  );

  worker.on("failed", (job, err) => {
    const exhausted = job && job.attemptsMade >= (job.opts.attempts ?? 1);
    options.logger?.error(
      { jobId: job?.id, attemptsMade: job?.attemptsMade, exhausted, err },
      exhausted
        ? "DLQ: order-expiry worker job exhausted all retries"
        : "order-expiry worker job failed",
    );
  });

  worker.on("error", (err) => {
    options.logger?.error({ err }, "order-expiry worker Redis error");
  });

  return worker;
}