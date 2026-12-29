import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { quickSplits } from "@/db/schema";
import { calculateQuickSplit, type QuickSplitInput } from "@/lib/quick-split";
import { NotFoundError } from "@/server/errors";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
export async function createQuickSplit(userId: string, input: QuickSplitInput, db = getDb()) {
  const token = randomBytes(32).toString("base64url");
  const id = randomUUID();
  const bill = calculateQuickSplit(input);
  await db.insert(quickSplits).values({ id, userId, tokenHash: hash(token), bill });
  return { id, path: `/split/${token}`, bill };
}
export async function listQuickSplits(userId: string, db = getDb()) {
  return db.select({ id: quickSplits.id, bill: quickSplits.bill, createdAt: quickSplits.createdAt }).from(quickSplits).where(eq(quickSplits.userId, userId)).orderBy(desc(quickSplits.createdAt));
}
export async function readQuickSplit(token: string, db?: ReturnType<typeof getDb>) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [row] = await (db ?? getDb()).select({ bill: quickSplits.bill }).from(quickSplits).where(eq(quickSplits.tokenHash, hash(token))).limit(1);
  return row?.bill ?? null;
}
export async function revokeQuickSplit(userId: string, id: string, db = getDb()) {
  const rows = await db.delete(quickSplits).where(and(eq(quickSplits.userId, userId), eq(quickSplits.id, id))).returning({ id: quickSplits.id });
  if (!rows.length) throw new NotFoundError("Quick split not found.");
}
export async function renewQuickSplit(userId: string, id: string, db = getDb()) {
  const token = randomBytes(32).toString("base64url");
  const rows = await db.update(quickSplits).set({ tokenHash: hash(token) }).where(and(eq(quickSplits.userId, userId), eq(quickSplits.id, id))).returning({ id: quickSplits.id });
  if (!rows.length) throw new NotFoundError("Quick split not found.");
  return { id, path: `/split/${token}` };
}
