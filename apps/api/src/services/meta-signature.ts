import crypto from "node:crypto";

const SIGNATURE_PREFIX = "sha256=";

export function computeMetaSignature(
  rawBody: Buffer | string,
  appSecret: string,
): string {
  const digest = crypto
    .createHmac("sha256", appSecret)
    .update(rawBody)
    .digest("hex");

  return `${SIGNATURE_PREFIX}${digest}`;
}

export function verifyMetaSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith(SIGNATURE_PREFIX)) {
    return false;
  }

  const expected = computeMetaSignature(rawBody, appSecret);
  const actualBuf = Buffer.from(signatureHeader, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");

  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");

  if (bufA.length !== bufB.length) {
    return false;
  }

  return crypto.timingSafeEqual(bufA, bufB);
}