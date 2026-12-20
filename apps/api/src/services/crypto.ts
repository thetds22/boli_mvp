import crypto from "node:crypto";

const AES_GCM_FORMAT = /^([0-9a-fA-F]{24}):([0-9a-fA-F]{32}):([0-9a-fA-F]+)$/;

export function encryptSecret(plaintext: string, keyHex: string): string {
  const key = Buffer.from(keyHex, "hex");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSecret(stored: string, keyHex: string): string {
  const match = AES_GCM_FORMAT.exec(stored.trim());
  if (!match) {
    return stored;
  }
  const key = Buffer.from(keyHex, "hex");
  const iv = Buffer.from(match[1]!, "hex");
  const tag = Buffer.from(match[2]!, "hex");
  const ciphertext = Buffer.from(match[3]!, "hex");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]).toString("utf8");
}