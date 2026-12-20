import {
  type WhatsAppAddressFlowInput,
  whatsappAddressFlowInputSchema,
  type WhatsAppOrderDetailsInput,
  whatsappOrderDetailsInputSchema,
  type WhatsAppOrderStatusInput,
  whatsappOrderStatusInputSchema,
} from "@boli/shared";

const GRAPH_API_VERSION = "v22.0";

export function formatPaiseToInrDisplay(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const remPaise = paise % 100;
  return remPaise === 0
    ? `₹${rupees.toLocaleString("en-IN")}`
    : `₹${rupees.toLocaleString("en-IN")}.${String(remPaise).padStart(2, "0")}`;
}

export function buildWhatsAppAddressFlowPayload(
  input: WhatsAppAddressFlowInput,
): Record<string, unknown> {
  const data = whatsappAddressFlowInputSchema.parse(input);
  const priceText = formatPaiseToInrDisplay(data.amountPaise);

  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: data.toPhone.replace(/^\+/, ""),
    type: "interactive",
    interactive: {
      type: "flow",
      header: {
        type: "text",
        text: "Delivery Address Required",
      },
      body: {
        text: `Your item "${data.itemTitle}" (${priceText}) is locked for 5 minutes. Share your delivery address to unlock instant UPI checkout.`,
      },
      footer: {
        text: `Order Ref: ${data.referenceId}`,
      },
      action: {
        name: "flow",
        parameters: {
          flow_message_version: "3",
          flow_token: data.referenceId,
          flow_id: data.flowId,
          flow_cta: "Enter Address",
          flow_action: "navigate",
          flow_action_payload: {
            screen: "ADDRESS_SCREEN",
            data: {
              reference_id: data.referenceId,
            },
          },
        },
      },
    },
  };
}

export function buildWhatsAppOrderDetailsPayload(
  input: WhatsAppOrderDetailsInput,
): Record<string, unknown> {
  const data = whatsappOrderDetailsInputSchema.parse(input);

  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: data.toPhone.replace(/^\+/, ""),
    type: "interactive",
    interactive: {
      type: "order_details",
      body: {
        text: `Complete UPI payment for #${data.itemCode} — ${data.itemTitle}. Your lock expires in 5 minutes.`,
      },
      footer: {
        text: "Secured via Boli UPI Checkout",
      },
      action: {
        name: "review_and_pay",
        parameters: {
          reference_id: data.referenceId,
          type: "physical-goods",
          payment_type: "upi",
          payment_configuration: data.paymentConfigName,
          currency: "INR",
          total_amount: {
            value: data.amountPaise,
            offset: 100,
          },
          order: {
            status: "pending",
            ...(data.expiresAtUnixSec
              ? {
                  expiration: {
                    timestamp: String(data.expiresAtUnixSec),
                    description: "Item lock expires after 5 minutes",
                  },
                }
              : {}),
            items: [
              {
                retailer_id: data.itemCode,
                name: data.itemTitle,
                amount: {
                  value: data.amountPaise,
                  offset: 100,
                },
                quantity: 1,
              },
            ],
            subtotal: {
              value: data.amountPaise,
              offset: 100,
            },
          },
        },
      },
    },
  };
}

export function buildWhatsAppOrderStatusPayload(
  input: WhatsAppOrderStatusInput,
): Record<string, unknown> {
  const data = whatsappOrderStatusInputSchema.parse(input);

  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: data.toPhone.replace(/^\+/, ""),
    type: "interactive",
    interactive: {
      type: "order_status",
      body: {
        text: data.description,
      },
      action: {
        name: "review_order",
        parameters: {
          reference_id: data.referenceId,
          order: {
            status: data.status,
            description: data.description,
          },
        },
      },
    },
  };
}

export class WhatsAppCloudError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly isRetryable: boolean,
  ) {
    super(message);
    this.name = "WhatsAppCloudError";
  }
}

export interface WhatsAppCloudServiceOptions {
  phoneNumberId: string;
  accessToken: string;
  fetchFn?: typeof fetch;
}

export class WhatsAppCloudService {
  private readonly fetchFn: typeof fetch;

  constructor(private readonly options: WhatsAppCloudServiceOptions) {
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async sendAddressFlow(input: WhatsAppAddressFlowInput): Promise<{ messageId: string }> {
    return this.postMessage(buildWhatsAppAddressFlowPayload(input));
  }

  async sendOrderDetails(input: WhatsAppOrderDetailsInput): Promise<{ messageId: string }> {
    return this.postMessage(buildWhatsAppOrderDetailsPayload(input));
  }

  async sendOrderStatus(input: WhatsAppOrderStatusInput): Promise<{ messageId: string }> {
    return this.postMessage(buildWhatsAppOrderStatusPayload(input));
  }

  private async postMessage(payload: Record<string, unknown>): Promise<{ messageId: string }> {
    const url = `https://graph.facebook.com/${GRAPH_API_VERSION}/${this.options.phoneNumberId}/messages`;

    const res = await this.fetchFn(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.options.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const isRetryable = res.status === 429 || res.status >= 500;
      throw new WhatsAppCloudError(
        `WhatsApp Cloud API error (${res.status})`,
        res.status,
        isRetryable,
      );
    }

    const json = (await res.json()) as { messages?: Array<{ id?: string }> };
    const messageId = json.messages?.[0]?.id ?? "unknown";
    return { messageId };
  }
}