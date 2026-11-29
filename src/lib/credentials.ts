import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

type EncryptedCredential = {
  encryptedKey: string;
  iv: string;
  authTag: string;
  keyHint: string;
};

function encryptionKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET must contain at least 32 characters");
  }
  return createHash("sha256").update(secret).digest();
}

export function encryptionAvailable() {
  return typeof process.env.AUTH_SECRET === "string" && process.env.AUTH_SECRET.length >= 32;
}

export function encryptApiKey(apiKey: string): EncryptedCredential {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
  return {
    encryptedKey: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    keyHint: apiKey.length > 4 ? apiKey.slice(-4) : "••••",
  };
}

export function decryptApiKey(credential: { encrypted_key: string; iv: string; auth_tag: string }) {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(credential.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(credential.auth_tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(credential.encrypted_key, "base64")),
    decipher.final(),
  ]).toString("utf8");
}
