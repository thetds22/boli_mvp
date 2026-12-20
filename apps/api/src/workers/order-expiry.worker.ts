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
    },
  );

  worker.on("failed", (job, err) => {
    options.logger?.error(
      { jobId: job?.id, err },
      "order-expiry worker job failed",
    );
  });

  return worker;
}