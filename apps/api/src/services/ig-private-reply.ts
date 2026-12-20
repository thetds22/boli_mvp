import { z } from "zod";

const DEFAULT_IG_GRAPH_BASE_URL = "https://graph.instagram.com/v22.0";

const igSuccessResponseSchema = z.object({
  recipient_id: z.string().optional(),
  message_id: z.string().min(1),
});

const igErrorResponseSchema = z.object({
  error: z.object({
    message: z.string(),
    type: z.string().optional(),
    code: z.number().optional(),
    error_subcode: z.number().optional(),
    fbtrace_id: z.string().optional(),
  }),
});

export type IgPrivateReplyErrorCode =
  | "LIVE_WINDOW_EXPIRED"
  | "ALREADY_REPLIED"
  | "RATE_LIMITED"
  | "AUTH_ERROR"
  | "NETWORK_ERROR"
  | "UNKNOWN";

export class IgPrivateReplyError extends Error {
  constructor(
    message: string,
    public readonly code: IgPrivateReplyErrorCode,
    public readonly httpStatus?: number,
    public readonly metaErrorCode?: number,
    public readonly metaSubcode?: number,
  ) {
    super(message);
    this.name = "IgPrivateReplyError";
  }

  get isRetryable(): boolean {
    return this.code === "RATE_LIMITED" || this.code === "NETWORK_ERROR";
  }
}

export interface SendPrivateReplyInput {
  igUserId: string;
  accessToken: string;
  commentId: string;
  messageText: string;
}

export interface SendPrivateReplyResult {
  messageId: string;
  recipientId?: string;
}

export interface IgPrivateReplyClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function classifyMetaError(
  httpStatus: number,
  metaCode?: number,
  metaSubcode?: number,
  message = "",
): IgPrivateReplyErrorCode {
  const lower = message.toLowerCase();

  if (httpStatus === 429 || metaCode === 4 || metaCode === 17 || metaCode === 32 || metaCode === 613) {
    return "RATE_LIMITED";
  }

  if (httpStatus === 401 || metaCode === 190) {
    return "AUTH_ERROR";
  }

  if (
    metaSubcode === 2534022 ||
    lower.includes("already replied") ||
    lower.includes("private reply has already been sent")
  ) {
    return "ALREADY_REPLIED";
  }

  if (
    metaSubcode === 2534037 ||
    lower.includes("broadcast has ended") ||
    lower.includes("outside of allowed window") ||
    lower.includes("live video")
  ) {
    return "LIVE_WINDOW_EXPIRED";
  }

  return "UNKNOWN";
}

export class IgPrivateReplyService {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: IgPrivateReplyClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_IG_GRAPH_BASE_URL).replace(
      /\/+$/,
      "",
    );
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 8_000;
  }

  /**
   * Sends a single Instagram Private Reply to a live comment via Instagram Login Graph API:
   * POST /{ig-user-id}/messages
   */
  async sendPrivateReply(
    input: SendPrivateReplyInput,
  ): Promise<SendPrivateReplyResult> {
    const url = `${this.baseUrl}/${encodeURIComponent(input.igUserId)}/messages`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          // Always pass token in Authorization header, never in URL query params
          Authorization: `Bearer ${input.accessToken}`,
        },
        body: JSON.stringify({
          recipient: {
            comment_id: input.commentId,
          },
          message: {
            text: input.messageText,
          },
        }),
        signal: controller.signal,
      });
    } catch (err) {
      const reason =
        err instanceof Error ? err.message : "Network request failed";
      throw new IgPrivateReplyError(
        `Failed to call Instagram Private Reply API: ${reason}`,
        "NETWORK_ERROR",
      );
    } finally {
      clearTimeout(timer);
    }

    let rawJson: unknown;
    try {
      rawJson = await response.json();
    } catch {
      rawJson = null;
    }

    if (!response.ok) {
      const parsedError = igErrorResponseSchema.safeParse(rawJson);
      const metaErr = parsedError.success ? parsedError.data.error : undefined;
      const code = classifyMetaError(
        response.status,
        metaErr?.code,
        metaErr?.error_subcode,
        metaErr?.message,
      );

      throw new IgPrivateReplyError(
        metaErr?.message ??
          `Instagram API returned HTTP ${response.status}`,
        code,
        response.status,
        metaErr?.code,
        metaErr?.error_subcode,
      );
    }

    const parsedSuccess = igSuccessResponseSchema.safeParse(rawJson);
    if (!parsedSuccess.success) {
      throw new IgPrivateReplyError(
        "Unexpected Instagram Private Reply response payload",
        "UNKNOWN",
        response.status,
      );
    }

    return {
      messageId: parsedSuccess.data.message_id,
      recipientId: parsedSuccess.data.recipient_id,
    };
  }
}

export function buildCheckoutPrivateReplyText(params: {
  itemCode: string;
  itemTitle: string;
  pricePaise: number;
  whatsappNumber: string;
  orderReferenceId: string;
}): string {
  const rupees = (params.pricePaise / 100).toLocaleString("en-IN", {
    maximumFractionDigits: params.pricePaise % 100 === 0 ? 0 : 2,
  });
  const digitsOnly = params.whatsappNumber.replace(/\D/g, "");
  const encodedText = encodeURIComponent(`PAY_${params.orderReferenceId}`);
  const waLink = `https://wa.me/${digitsOnly}?text=${encodedText}`;

  return (
    `Locked #${params.itemCode} (${params.itemTitle} — ₹${rupees}) for you for 5 mins!\n` +
    `Tap to pay via UPI on WhatsApp:\n${waLink}`
  );
}

export function buildWaitlistPrivateReplyText(params: {
  itemCode: string;
  position: number;
}): string {
  return `Someone is checking out #${params.itemCode} right now. You're #${params.position} on the waitlist—we'll DM you immediately if they don't pay within 5 mins.`;
}