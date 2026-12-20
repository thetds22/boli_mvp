import {
  QUEUE_NAMES,
  type WhatsappOutboundJobData,
  whatsappOutboundJobSchema,
} from "@boli/shared";
import { Worker } from "bullmq";
import type { OrderCoordinatorLogger } from "../services/order-coordinator";
import { parseBullMqConnection } from "../services/redis";
import {
  WhatsAppCloudError,
  type WhatsAppCloudService,
} from "../services/whatsapp-cloud";

export interface WhatsAppOutboundWorkerOptions {
  redisUrl: string;
  whatsappCloud: Pick<
    WhatsAppCloudService,
    "sendAddressFlow" | "sendOrderDetails" | "sendOrderStatus"
  >;
  logger?: OrderCoordinatorLogger;
}

export function createWhatsAppOutboundWorker(
  options: WhatsAppOutboundWorkerOptions,
): Worker<WhatsappOutboundJobData, { messageId: string }> {
  const connection = parseBullMqConnection(options.redisUrl);

  const worker = new Worker<WhatsappOutboundJobData, { messageId: string }>(
    QUEUE_NAMES.WHATSAPP_OUTBOUND,
    async (job) => {
      const parsed = whatsappOutboundJobSchema.parse(job.data);

      try {
        let result: { messageId: string };
        if (parsed.kind === "ADDRESS_FLOW") {
          result = await options.whatsappCloud.sendAddressFlow(parsed.payload);
        } else if (parsed.kind === "ORDER_DETAILS") {
          result = await options.whatsappCloud.sendOrderDetails(parsed.payload);
        } else {
          result = await options.whatsappCloud.sendOrderStatus(parsed.payload);
        }

        options.logger?.info(
          {
            jobId: job.id,
            kind: parsed.kind,
            referenceId: parsed.payload.referenceId,
            messageId: result.messageId,
          },
          "Sent WhatsApp outbound message",
        );

        return result;
      } catch (err) {
        if (err instanceof WhatsAppCloudError && !err.isRetryable) {
          options.logger?.warn(
            {
              jobId: job.id,
              kind: parsed.kind,
              statusCode: err.statusCode,
              referenceId: parsed.payload.referenceId,
            },
            "Non-retryable WhatsApp Cloud API error; dropping job",
          );
          return { messageId: "dropped-non-retryable" };
        }
        throw err;
      }
    },
    {
      connection,
      concurrency: 10,
    },
  );

  worker.on("failed", (job, err) => {
    const exhausted = job && job.attemptsMade >= (job.opts.attempts ?? 1);
    options.logger?.error(
      { jobId: job?.id, attemptsMade: job?.attemptsMade, exhausted, err },
      exhausted
        ? "DLQ: whatsapp-outbound worker job exhausted all retries"
        : "whatsapp-outbound worker job failed",
    );
  });

  worker.on("error", (err) => {
    options.logger?.error({ err }, "whatsapp-outbound worker Redis error");
  });

  return worker;
}