import crypto from "node:crypto";

export function timingSafeStringEqual(expected: string, received: string): boolean {
  const expectedBuf = Buffer.from(expected, "utf8");
  const receivedBuf = Buffer.from(received, "utf8");
  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

export function computeMetaHmacSignature(
  rawBody: Buffer | string,
  appSecret: string,
): string {
  const digest = crypto
    .createHmac("sha256", appSecret)
    .update(rawBody)
    .digest("hex");
  return `sha256=${digest}`;
}

export function verifyMetaHmacSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false;
  }
  const expected = computeMetaHmacSignature(rawBody, appSecret);
  return timingSafeStringEqual(expected, signatureHeader.trim());
}

export function computeRazorpayHmacSignature(
  rawBody: Buffer | string,
  webhookSecret: string,
): string {
  return crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");
}

export function verifyRazorpayHmacSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  webhookSecret: string,
): boolean {
  if (!signatureHeader || signatureHeader.trim().length === 0) {
    return false;
  }
  const expected = computeRazorpayHmacSignature(rawBody, webhookSecret);
  return timingSafeStringEqual(expected, signatureHeader.trim());
}