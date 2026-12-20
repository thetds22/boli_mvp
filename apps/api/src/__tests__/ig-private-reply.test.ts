import { describe, expect, it, vi } from "vitest";
import {
  buildCheckoutPrivateReplyText,
  IgPrivateReplyError,
  IgPrivateReplyService,
} from "../services/ig-private-reply";

describe("IgPrivateReplyService", () => {
  it("sends POST /{ig-user-id}/messages with Bearer auth and comment_id recipient", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          recipient_id: "buyer_ig_42",
          message_id: "m_mid_12345",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const service = new IgPrivateReplyService({ fetchImpl: mockFetch });
    const result = await service.sendPrivateReply({
      igUserId: "178414000001",
      accessToken: "secret_ig_token",
      commentId: "179000111222",
      messageText: "Locked #101 for you!",
    });

    expect(result).toEqual({
      messageId: "m_mid_12345",
      recipientId: "buyer_ig_42",
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = mockFetch.mock.calls[0] ?? [];
    expect(calledUrl).toBe(
      "https://graph.instagram.com/v22.0/178414000001/messages",
    );
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer secret_ig_token",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      recipient: { comment_id: "179000111222" },
      message: { text: "Locked #101 for you!" },
    });
  });

  it("classifies expired live broadcast errors as non-retryable LIVE_WINDOW_EXPIRED", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            message: "Cannot send private reply because broadcast has ended",
            code: 100,
            error_subcode: 2534037,
          },
        }),
        { status: 400, headers: { "content-type": "application/json" } },
      ),
    );

    const service = new IgPrivateReplyService({ fetchImpl: mockFetch });

    await expect(
      service.sendPrivateReply({
        igUserId: "178414000001",
        accessToken: "secret_ig_token",
        commentId: "179000111222",
        messageText: "Test",
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof IgPrivateReplyError &&
        err.code === "LIVE_WINDOW_EXPIRED" &&
        !err.isRetryable
      );
    });
  });

  it("classifies HTTP 429 as retryable RATE_LIMITED", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            message: "Application request limit reached",
            code: 4,
          },
        }),
        { status: 429, headers: { "content-type": "application/json" } },
      ),
    );

    const service = new IgPrivateReplyService({ fetchImpl: mockFetch });

    await expect(
      service.sendPrivateReply({
        igUserId: "178414000001",
        accessToken: "secret_ig_token",
        commentId: "179000111222",
        messageText: "Test",
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof IgPrivateReplyError &&
        err.code === "RATE_LIMITED" &&
        err.isRetryable
      );
    });
  });

  it("formats checkout Private Reply text from integer paise with wa.me deep link", () => {
    const text = buildCheckoutPrivateReplyText({
      itemCode: "101",
      itemTitle: "Vintage Denim Jacket",
      pricePaise: 99900,
      whatsappNumber: "+91 98765 43210",
      orderReferenceId: "BOLI_9X82K",
    });

    expect(text).toContain("#101");
    expect(text).toContain("₹999");
    expect(text).toContain("https://wa.me/919876543210?text=PAY_BOLI_9X82K");
  });
});