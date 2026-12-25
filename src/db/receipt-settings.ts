import { and, asc, count, eq, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { receiptReaderConfigs } from "@/db/schema";
import { NotFoundError, ValidationError } from "@/server/errors";
import { decryptSecret, encryptSecret, maskApiKey } from "@/server/receipt-crypto";

export const RECEIPT_PROVIDERS = ["gemini", "openai", "anthropic"] as const;
export type ReceiptProvider = (typeof RECEIPT_PROVIDERS)[number];

export type ReceiptReaderAccountDto = {
  id: string;
  name: string;
  provider: ReceiptProvider;
  model: string | null;
  keyHint: string;
  enabled: boolean;
  sortOrder: number;
};

export type ReceiptReaderPublicConfig = {
  configured: boolean;
  provider: ReceiptProvider | null;
  model: string | null;
  keyHint: string | null;
};

export type ReceiptReaderSettings = ReceiptReaderPublicConfig & { accounts: ReceiptReaderAccountDto[] };

export type ReceiptReaderSecret = ReceiptReaderAccountDto & { apiKey: string };

function fromPublicRow(row: typeof receiptReaderConfigs.$inferSelect): ReceiptReaderAccountDto {
  return {
    id: row.id,
    name: row.name,
    provider: row.provider as ReceiptProvider,
    model: row.model ?? null,
    keyHint: row.keyHint,
    enabled: row.enabled,
    sortOrder: row.sortOrder,
  };
}

function configFromRows(rows: (typeof receiptReaderConfigs.$inferSelect)[]): ReceiptReaderSettings {
  const accounts = rows.map(fromPublicRow);
  const active = accounts.find((account) => account.enabled) ?? null;
  return {
    configured: active !== null,
    provider: active?.provider ?? null,
    model: active?.model ?? null,
    keyHint: active?.keyHint ?? null,
    accounts,
  };
}

async function userRows(userId: string, db = getDb()) {
  return db.select().from(receiptReaderConfigs)
    .where(eq(receiptReaderConfigs.userId, userId))
    .orderBy(asc(receiptReaderConfigs.sortOrder), asc(receiptReaderConfigs.createdAt), asc(receiptReaderConfigs.id));
}

export async function getReceiptReaderConfig(userId: string, db = getDb()): Promise<ReceiptReaderPublicConfig> {
  const config = configFromRows(await userRows(userId, db));
  return { configured: config.configured, provider: config.provider, model: config.model, keyHint: config.keyHint };
}

export async function getReceiptReaderSettings(userId: string, db = getDb()): Promise<ReceiptReaderSettings> {
  return configFromRows(await userRows(userId, db));
}

export async function addReceiptReaderAccount(
  userId: string,
  input: { name: string; provider: ReceiptProvider; apiKey: string; model?: string | null },
  db = getDb(),
): Promise<ReceiptReaderSettings> {
  const [{ value: existingCount }] = await db.select({ value: count() }).from(receiptReaderConfigs).where(eq(receiptReaderConfigs.userId, userId));
  if (existingCount >= 10) throw new ValidationError("You can save up to 10 receipt reader accounts.");

  const now = new Date();
  await db.insert(receiptReaderConfigs).values({
    id: crypto.randomUUID(),
    userId,
    name: input.name.trim().slice(0, 60),
    provider: input.provider,
    model: input.model?.trim() || null,
    encryptedKey: encryptSecret(input.apiKey.trim()),
    keyHint: maskApiKey(input.apiKey),
    enabled: true,
    sortOrder: existingCount,
    lastUsedAt: null,
    createdAt: now,
    updatedAt: now,
  });
  return getReceiptReaderSettings(userId, db);
}

export async function updateReceiptReaderAccount(
  userId: string,
  id: string,
  input: { name?: string; model?: string | null; enabled?: boolean; provider?: ReceiptProvider; apiKey?: string },
  db = getDb(),
): Promise<ReceiptReaderSettings> {
  const [existing] = await db.select().from(receiptReaderConfigs)
    .where(and(eq(receiptReaderConfigs.userId, userId), eq(receiptReaderConfigs.id, id))).limit(1);
  if (!existing) throw new NotFoundError("That receipt reader account was not found.");

  await db.update(receiptReaderConfigs).set({
    ...(input.name !== undefined ? { name: input.name.trim().slice(0, 60) } : {}),
    ...(input.model !== undefined ? { model: input.model?.trim() || null } : {}),
    ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    ...(input.provider !== undefined && input.apiKey?.trim() ? { provider: input.provider } : {}),
    ...(input.apiKey?.trim() ? { encryptedKey: encryptSecret(input.apiKey.trim()), keyHint: maskApiKey(input.apiKey) } : {}),
    updatedAt: new Date(),
  }).where(and(eq(receiptReaderConfigs.userId, userId), eq(receiptReaderConfigs.id, id)));
  return getReceiptReaderSettings(userId, db);
}

export async function deleteReceiptReaderAccount(userId: string, id: string, db = getDb()): Promise<void> {
  const deleted = await db.delete(receiptReaderConfigs)
    .where(and(eq(receiptReaderConfigs.userId, userId), eq(receiptReaderConfigs.id, id)))
    .returning({ id: receiptReaderConfigs.id });
  if (deleted.length === 0) throw new NotFoundError("That receipt reader account was not found.");
}

/** Compatibility helper used by one-time key entry in the receipt scanner. */
export async function saveReceiptReaderConfig(
  userId: string,
  input: { provider: ReceiptProvider; apiKey?: string; model?: string | null },
  db = getDb(),
): Promise<ReceiptReaderPublicConfig> {
  const rows = await userRows(userId, db);
  const existing = rows.find((row) => row.enabled) ?? rows[0];
  if (!existing) {
    if (!input.apiKey?.trim()) throw new ValidationError("Paste your API key first.");
    const name = `${input.provider[0]!.toUpperCase()}${input.provider.slice(1)} account`;
    await addReceiptReaderAccount(userId, { name, provider: input.provider, apiKey: input.apiKey, model: input.model }, db);
    return getReceiptReaderConfig(userId, db);
  }
  if (!input.apiKey?.trim() && existing.provider !== input.provider) {
    throw new ValidationError("Paste a new API key when switching providers.");
  }
  return updateReceiptReaderAccount(userId, existing.id, {
    ...(input.apiKey && existing.provider !== input.provider ? { provider: input.provider } : {}),
    ...(input.apiKey ? { apiKey: input.apiKey } : {}),
    model: input.model,
    ...(input.apiKey && existing.provider !== input.provider ? { name: `${input.provider[0]!.toUpperCase()}${input.provider.slice(1)} account` } : {}),
  }, db);
}

export async function deleteReceiptReaderConfig(userId: string, db = getDb()): Promise<void> {
  await db.delete(receiptReaderConfigs).where(eq(receiptReaderConfigs.userId, userId));
}

/** Rotate across enabled credentials by selecting the least-recently-used key first. */
export async function loadReceiptReaderSecrets(userId: string, db = getDb(), accountId?: string): Promise<ReceiptReaderSecret[]> {
  return db.transaction(async (tx) => {
    const rows = await tx.select().from(receiptReaderConfigs)
      .where(and(eq(receiptReaderConfigs.userId, userId), eq(receiptReaderConfigs.enabled, true),
        accountId ? eq(receiptReaderConfigs.id, accountId) : undefined))
      .orderBy(sql`${receiptReaderConfigs.lastUsedAt} asc nulls first`, asc(receiptReaderConfigs.sortOrder), asc(receiptReaderConfigs.createdAt))
      .for("update");
    const first = rows[0];
    if (!first) return [];

    await tx.update(receiptReaderConfigs).set({ lastUsedAt: new Date() })
      .where(and(eq(receiptReaderConfigs.userId, userId), eq(receiptReaderConfigs.id, first.id)));
    return rows.map((row) => ({ ...fromPublicRow(row), apiKey: decryptSecret(row.encryptedKey) }));
  });
}

/** Kept for older internal callers; new AI operations should use the rotating pool. */
export async function loadReceiptReaderSecret(userId: string, db = getDb()): Promise<Pick<ReceiptReaderSecret, "provider" | "model" | "apiKey"> | null> {
  const secret = (await loadReceiptReaderSecrets(userId, db))[0];
  return secret ? { provider: secret.provider, model: secret.model, apiKey: secret.apiKey } : null;
}
