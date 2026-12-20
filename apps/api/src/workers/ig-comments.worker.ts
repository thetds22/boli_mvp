import {
  type IgCommentJobData,
  igCommentJobSchema,
  QUEUE_NAMES,
} from "@boli/shared";
import { Worker } from "bullmq";
import type {
  HandleCommentOutcome,
  OrderCoordinator,
  OrderCoordinatorLogger,
} from "../services/order-coordinator";
import { parseBullMqConnection } from "../services/redis";

export interface IgCommentsWorkerOptions {
  redisUrl: string;
  coordinator: OrderCoordinator;
  logger?: OrderCoordinatorLogger;
}

export function createIgCommentsWorker(
  options: IgCommentsWorkerOptions,
): Worker<IgCommentJobData, HandleCommentOutcome> {
  const connection = parseBullMqConnection(options.redisUrl);

  const worker = new Worker<IgCommentJobData, HandleCommentOutcome>(
    QUEUE_NAMES.IG_COMMENTS,
    async (job) => {
      const parsed = igCommentJobSchema.parse(job.data);
      const result = await options.coordinator.handleLiveComment(parsed);

      options.logger?.info(
        {
          jobId: job.id,
          commentId: parsed.commentId,
          igUserId: parsed.igUserId,
          outcome: result.outcome,
        },
        "Processed ig-comments job",
      );

      return result;
    },
    {
      connection,
      concurrency: 5,
      limiter: {
        max: 10,
        duration: 60_000,
      },
    },
  );

  worker.on("failed", (job, err) => {
    const exhausted = job && job.attemptsMade >= (job.opts.attempts ?? 1);
    options.logger?.error(
      { jobId: job?.id, attemptsMade: job?.attemptsMade, exhausted, err },
      exhausted
        ? "DLQ: ig-comments worker job exhausted all retries"
        : "ig-comments worker job failed",
    );
  });

  worker.on("error", (err) => {
    options.logger?.error({ err }, "ig-comments worker Redis error");
  });

  return worker;
}