import {
  type IgCommentJobData,
  LOCK_EXPIRY_DELAY_MS,
  type OrderExpiryJobData,
  QUEUE_NAMES,
  type WhatsappOutboundJobData,
} from "@boli/shared";
import { Queue } from "bullmq";
import { parseBullMqConnection } from "../services/redis";

export interface BoliQueues {
  igComments: Queue<IgCommentJobData>;
  orderExpiry: Queue<OrderExpiryJobData>;
  whatsappOutbound: Queue<WhatsappOutboundJobData>;
  close: () => Promise<void>;
}

export function createBoliQueues(redisUrl: string): BoliQueues {
  const connection = parseBullMqConnection(redisUrl);

  const igComments = new Queue<IgCommentJobData>(QUEUE_NAMES.IG_COMMENTS, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 2_000 },
      removeOnComplete: { count: 1_000 },
      removeOnFail: { count: 5_000 },
    },
  });

  const orderExpiry = new Queue<OrderExpiryJobData>(QUEUE_NAMES.ORDER_EXPIRY, {
    connection,
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: "exponential", delay: 3_000 },
      removeOnComplete: { count: 1_000 },
      removeOnFail: { count: 5_000 },
    },
  });

  const whatsappOutbound = new Queue<WhatsappOutboundJobData>(
    QUEUE_NAMES.WHATSAPP_OUTBOUND,
    {
      connection,
      defaultJobOptions: {
        attempts: 4,
        backoff: { type: "exponential", delay: 2_000 },
        removeOnComplete: { count: 1_000 },
        removeOnFail: { count: 5_000 },
      },
    },
  );

  return {
    igComments,
    orderExpiry,
    whatsappOutbound,
    close: async () => {
      await Promise.all([
        igComments.close(),
        orderExpiry.close(),
        whatsappOutbound.close(),
      ]);
    },
  };
}

export async function enqueueIgComment(
  queue: Queue<IgCommentJobData>,
  comment: IgCommentJobData,
): Promise<void> {
  await queue.add("process-ig-comment", comment, {
    jobId: `ig-comment-${comment.commentId}`,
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

export async function enqueueWhatsAppOutbound(
  queue: Queue<WhatsappOutboundJobData>,
  data: WhatsappOutboundJobData,
): Promise<void> {
  await queue.add(`wa-${data.kind.toLowerCase()}`, data);
}