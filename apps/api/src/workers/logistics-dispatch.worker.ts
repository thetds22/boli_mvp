import {
  LOGISTICS_DISPATCH_QUEUE_NAME,
  type LogisticsDispatchJobData,
  logisticsDispatchJobSchema,
} from "@boli/shared";
import { Worker } from "bullmq";
import type {
  DispatchOutcome,
  LogisticsDispatchLogger,
  LogisticsDispatchService,
} from "../services/logistics-dispatch";
import { parseBullMqConnection } from "../services/redis";
import { ShiprocketApiError } from "../services/shiprocket";

export interface LogisticsDispatchWorkerOptions {
  redisUrl: string;
  dispatchService: LogisticsDispatchService;
  logger?: LogisticsDispatchLogger;
}

export function createLogisticsDispatchWorker(
  options: LogisticsDispatchWorkerOptions,
): Worker<LogisticsDispatchJobData, DispatchOutcome> {
  const connection = parseBullMqConnection(options.redisUrl);

  const worker = new Worker<LogisticsDispatchJobData, DispatchOutcome>(
    LOGISTICS_DISPATCH_QUEUE_NAME,
    async (job) => {
      const parsed = logisticsDispatchJobSchema.parse(job.data);

      try {
        const result = await options.dispatchService.dispatchOrder(parsed);

        options.logger?.info(
          {
            jobId: job.id,
            outcome: result.outcome,
          },
          "Processed logistics-dispatch job",
        );

        return result;
      } catch (err) {
        if (
          err instanceof ShiprocketApiError &&
          err.statusCode >= 400 &&
          err.statusCode < 500 &&
          err.statusCode !== 429
        ) {
          options.logger?.warn(
            { jobId: job.id, statusCode: err.statusCode, message: err.message },
            "Non-retryable Shiprocket 4xx error; leaving order PAID for manual fallback",
          );
          return {
            outcome: "UNSERVICEABLE_FALLBACK",
            orderId: parsed.orderId ?? parsed.referenceId ?? "unknown",
            reason: err.message,
          };
        }
        throw err;
      }
    },
    {
      connection,
      concurrency: 5,
      drainDelay: 5,
    },
  );

  worker.on("failed", (job, err) => {
    const exhausted = job && job.attemptsMade >= (job.opts.attempts ?? 1);
    options.logger?.error(
      { jobId: job?.id, attemptsMade: job?.attemptsMade, exhausted, err },
      exhausted
        ? "DLQ: logistics-dispatch worker job exhausted all retries"
        : "logistics-dispatch worker job failed",
    );
  });

  worker.on("error", (err) => {
    options.logger?.error({ err }, "logistics-dispatch worker Redis error");
  });

  return worker;
}