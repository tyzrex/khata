import { and, eq, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { getBookPreferences } from "@/db/book-preferences";
import { listCategories } from "@/db/categories";
import { getDb } from "@/db/client";
import { getTransaction } from "@/db/agent";
import { loadReceiptReaderSecrets } from "@/db/receipt-settings";
import { transactions } from "@/db/schema";
import type { TxType } from "@/lib/constants";
import { computeStats, addDays } from "@/lib/dashboard";
import { transactionContext } from "@/lib/ledger-insights";
import { todayInTimezone } from "@/lib/period";
import { dateSchema } from "@/lib/schemas";
import { NotFoundError, ValidationError } from "@/server/errors";
import { createSharedRateLimiter } from "@/server/request-guard";
import { defineRoute } from "@/server/route";
import { reviewLedgerWithAi, withReceiptProviderFallback } from "@/server/services/receipt-reader";

export const maxDuration = 40;

const accountId = z.string().min(1).max(200);
const requestSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("entry"), accountId, id: z.string().min(1).max(200) }),
  z.object({ kind: z.literal("period"), accountId, start: dateSchema, end: dateSchema }),
]);
const insightsLimit = createSharedRateLimiter("ledger-insights", { limit: 20, windowMs: 60 * 60 * 1000 });

async function readFacts(userId: string, start: string, end: string) {
  return getDb().select({
    id: transactions.id,
    date: transactions.date,
    type: transactions.type,
    source: transactions.source,
    amount: transactions.amount,
    category: transactions.categoryName,
    merchant: transactions.merchant,
  }).from(transactions).where(and(eq(transactions.userId, userId), gte(transactions.date, start), lte(transactions.date, end)));
}

export const { POST } = defineRoute()({
  POST: {
    body: requestSchema,
    maxBodyBytes: 2_000,
    snapshot: false,
    limit: { limiter: insightsLimit, key: ({ userId }) => userId },
    handle: async ({ userId, body }) => {
      const prefs = await getBookPreferences(userId);
      const today = todayInTimezone(prefs.timezone);
      let facts: unknown;
      let allowedCategories: string[] = [];
      if (body.kind === "entry") {
        const entry = await getTransaction(userId, body.id);
        if (!entry) throw new NotFoundError("Entry no longer exists.");
        const [history, categories] = await Promise.all([
          readFacts(userId, addDays(entry.date, -365), entry.date),
          listCategories(userId),
        ]);
        if (!entry.refundOfId && entry.source !== "refund") {
          allowedCategories = categories.filter((row) => row.kind === entry.type || row.kind === "any").slice(0, 80).map((row) => row.name);
        }
        facts = {
          baseCurrency: prefs.currency,
          entry: { date: entry.date, merchant: entry.merchant, amount: entry.amount, category: entry.category, type: entry.type, refund: entry.source === "refund" },
          context: transactionContext(entry, history),
          allowedCategories,
        };
      } else {
        const { start } = body;
        const end = body.end < today ? body.end : today;
        if (start > end || start < addDays(end, -3660)) throw new ValidationError("Choose a period ending today or earlier, within ten years.");
        const rows = await readFacts(userId, start, end);
        if (!rows.length) throw new ValidationError("No posted entries in this period.");
        const stats = computeStats(rows.map((row) => ({ ...row, account: "", type: row.type as TxType })), { start, end }, today);
        facts = {
          baseCurrency: prefs.currency, start, end,
          spending: stats.spent, income: stats.income, refunds: stats.refunds, netCash: stats.net,
          expenseCount: stats.expenseCount, topCategories: stats.byCategory.slice(0, 8),
        };
      }
      const accounts = await loadReceiptReaderSecrets(userId, undefined, body.accountId);
      const review = await withReceiptProviderFallback(accounts, (account) => reviewLedgerWithAi(account, facts));
      return Response.json({
        review: { ...review, category: review.category && allowedCategories.includes(review.category) ? review.category : null },
      }, { headers: { "cache-control": "no-store" } });
    },
  },
});
