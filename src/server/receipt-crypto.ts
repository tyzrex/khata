import crypto from "node:crypto";

const PLACEHOLDER = "replace-with-openssl-rand-base64-32";
const DEV_FALLBACK = "khata-local-dev-receipt-key-only";

function encryptionKey(env: Record<string, string | undefined> = process.env): Buffer {
  const configured = env.KHATA_ENCRYPTION_KEY?.trim() || env.BETTER_AUTH_SECRET?.trim() || "";
  if (env.NODE_ENV === "production" && (!configured || configured === PLACEHOLDER || configured.length < 32)) {
    throw new Error("BETTER_AUTH_SECRET or KHATA_ENCRYPTION_KEY must be set to at least 32 characters in production.");
  }
  const secret = configured && configured !== PLACEHOLDER ? configured : DEV_FALLBACK;
  return crypto.createHash("sha256").update("khata-receipt-byok-v1:").update(secret).digest();
}

export function maskApiKey(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length < 10) return "••••";
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
}

export function encryptSecret(plaintext: string, env: Record<string, string | undefined> = process.env): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(env), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function decryptSecret(payload: string, env: Record<string, string | undefined> = process.env): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") throw new Error("Unsupported encrypted key format.");
  const iv = Buffer.from(parts[1]!, "base64url");
  const tag = Buffer.from(parts[2]!, "base64url");
  const ciphertext = Buffer.from(parts[3]!, "base64url");
  if (iv.length !== 12 || tag.length !== 16) throw new Error("Corrupted encrypted key payload.");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(env), iv, { authTagLength: 16 });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
