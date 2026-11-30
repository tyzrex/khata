import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { receiptReaderConfigs } from "@/db/schema";
import { ValidationError } from "@/server/errors";
import { decryptSecret, encryptSecret, maskApiKey } from "@/server/receipt-crypto";

export const RECEIPT_PROVIDERS = ["gemini", "openai", "anthropic"] as const;
export type ReceiptProvider = (typeof RECEIPT_PROVIDERS)[number];

export type ReceiptReaderPublicConfig = {
  configured: boolean;
  provider: ReceiptProvider | null;
  model: string | null;
  keyHint: string | null;
};

export async function getReceiptReaderConfig(
  userId: string,
  db = getDb(),
): Promise<ReceiptReaderPublicConfig> {
  const [row] = await db
    .select({
      provider: receiptReaderConfigs.provider,
      model: receiptReaderConfigs.model,
      keyHint: receiptReaderConfigs.keyHint,
    })
    .from(receiptReaderConfigs)
    .where(eq(receiptReaderConfigs.userId, userId))
    .limit(1);
  if (!row) return { configured: false, provider: null, model: null, keyHint: null };
  return {
    configured: true,
    provider: row.provider as ReceiptProvider,
    model: row.model ?? null,
    keyHint: row.keyHint,
  };
}

export async function saveReceiptReaderConfig(
  userId: string,
  input: { provider: ReceiptProvider; apiKey?: string; model?: string | null },
  db = getDb(),
): Promise<ReceiptReaderPublicConfig> {
  const trimmedKey = input.apiKey?.trim();
  const model = input.model?.trim() || null;
  const now = new Date();

  // A model-only update keeps the saved secret. Switching providers still
  // requires a new key because the old one belongs to the old provider.
  if (!trimmedKey) {
    const [existing] = await db
      .select({ provider: receiptReaderConfigs.provider, keyHint: receiptReaderConfigs.keyHint })
      .from(receiptReaderConfigs)
      .where(eq(receiptReaderConfigs.userId, userId))
      .limit(1);
    if (!existing) throw new ValidationError("Paste your API key first.");
    if (existing.provider !== input.provider) {
      throw new ValidationError("Paste a new API key when switching providers.");
    }
    await db
      .update(receiptReaderConfigs)
      .set({ model, updatedAt: now })
      .where(eq(receiptReaderConfigs.userId, userId));
    return { configured: true, provider: input.provider, model, keyHint: existing.keyHint };
  }

  const encryptedKey = encryptSecret(trimmedKey);
  const keyHint = maskApiKey(trimmedKey);
  await db
    .insert(receiptReaderConfigs)
    .values({
      userId,
      provider: input.provider,
      model,
      encryptedKey,
      keyHint,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: receiptReaderConfigs.userId,
      set: {
        provider: input.provider,
        model,
        encryptedKey,
        keyHint,
        updatedAt: now,
      },
    });
  return { configured: true, provider: input.provider, model, keyHint };
}

export async function deleteReceiptReaderConfig(
  userId: string,
  db = getDb(),
): Promise<void> {
  await db.delete(receiptReaderConfigs).where(eq(receiptReaderConfigs.userId, userId));
}

export async function loadReceiptReaderSecret(
  userId: string,
  db = getDb(),
): Promise<{ provider: ReceiptProvider; model: string | null; apiKey: string } | null> {
  const [row] = await db
    .select()
    .from(receiptReaderConfigs)
    .where(eq(receiptReaderConfigs.userId, userId))
    .limit(1);
  if (!row) return null;
  return {
    provider: row.provider as ReceiptProvider,
    model: row.model ?? null,
    apiKey: decryptSecret(row.encryptedKey),
  };
}
