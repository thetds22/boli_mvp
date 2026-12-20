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
      const result = await options.dispatchService.dispatchOrder(parsed);

      options.logger?.info(
        {
          jobId: job.id,
          outcome: result.outcome,
        },
        "Processed logistics-dispatch job",
      );

      return result;
    },
    {
      connection,
      concurrency: 5,
    },
  );

  worker.on("failed", (job, err) => {
    options.logger?.error(
      { jobId: job?.id, err },
      "logistics-dispatch worker job failed",
    );
  });

  return worker;
}