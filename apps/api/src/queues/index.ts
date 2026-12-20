import {
  type IgCommentJobData,
  LOCK_EXPIRY_DELAY_MS,
  type OrderExpiryJobData,
  QUEUE_NAMES,
} from "@boli/shared";
import { Queue } from "bullmq";
import { parseBullMqConnection } from "../services/redis";

export interface BoliQueues {
  igComments: Queue<IgCommentJobData>;
  orderExpiry: Queue<OrderExpiryJobData>;
  close: () => Promise<void>;
}

export function createBoliQueues(redisUrl: string): BoliQueues {
  const connection = parseBullMqConnection(redisUrl);

  const igComments = new Queue<IgCommentJobData>(QUEUE_NAMES.IG_COMMENTS, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: {
        type: "exponential",
        delay: 2_000,
      },
      removeOnComplete: { count: 1_000 },
      removeOnFail: { count: 5_000 },
    },
  });

  const orderExpiry = new Queue<OrderExpiryJobData>(QUEUE_NAMES.ORDER_EXPIRY, {
    connection,
    defaultJobOptions: {
      attempts: 5,
      backoff: {
        type: "exponential",
        delay: 3_000,
      },
      removeOnComplete: { count: 1_000 },
      removeOnFail: { count: 5_000 },
    },
  });

  return {
    igComments,
    orderExpiry,
    close: async () => {
      await Promise.all([igComments.close(), orderExpiry.close()]);
    },
  };
}

export async function enqueueIgComment(
  queue: Queue<IgCommentJobData>,
  comment: IgCommentJobData,
): Promise<void> {
  const safeJobId = `ig-comment-${comment.commentId}`;
  await queue.add("process-ig-comment", comment, {
    jobId: safeJobId,
  });
}

export async function scheduleOrderExpiryJob(
  queue: Queue<OrderExpiryJobData>,
  data: OrderExpiryJobData,
  delayMs: number = LOCK_EXPIRY_DELAY_MS,
): Promise<void> {
  await queue.add("expire-locked-order", data, {
    delay: delayMs,
    jobId: `order-expiry-${data.orderId}`,
  });
}