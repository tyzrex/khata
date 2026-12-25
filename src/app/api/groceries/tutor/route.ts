import { z } from "zod";
import { getBookPreferences } from "@/db/book-preferences";
import { readFinance } from "@/db/finance";
import { getGroceryWorkspace } from "@/db/groceries";
import { listTransactions } from "@/db/ledger";
import { loadReceiptReaderSecrets } from "@/db/receipt-settings";
import { getShareBook } from "@/db/shares";
import {
  buildGroceryTutorContext,
  collectGroceryProducts,
  computeGrocerySpendSummary,
} from "@/lib/grocery";
import { monthBounds, todayInTimezone } from "@/lib/period";
import { createSharedRateLimiter } from "@/server/request-guard";
import { defineRoute } from "@/server/route";
import { askGroceryFinanceTutor, withReceiptProviderFallback } from "@/server/services/receipt-reader";

export const maxDuration = 60;

const tutorLimiter = createSharedRateLimiter("tutorLimiter", { limit: 30, windowMs: 60 * 60 * 1000 });

const tutorRequestSchema = z.object({
  accountId: z.string().min(1).max(200).optional(),
  question: z.string().trim().min(2).max(1000),
});

export const { POST } = defineRoute()({
  POST: {
    body: tutorRequestSchema,
    maxBodyBytes: 10_000,
    snapshot: false,
    limit: {
      limiter: tutorLimiter,
      key: ({ userId }) => userId,
      message: (retryAfter) => `Too many AI tutor questions right now. Try again in ${Math.ceil(retryAfter / 60)} min.`,
    },
    handle: async ({ userId, body }) => {
      const [accounts, prefs, transactions, shares, finance, workspace] = await Promise.all([
        loadReceiptReaderSecrets(userId, undefined, body.accountId),
        getBookPreferences(userId),
        listTransactions(userId),
        getShareBook(userId),
        readFinance(userId),
        getGroceryWorkspace(userId),
      ]);

      const today = todayInTimezone(prefs.timezone);
      const monthStart = monthBounds(today).start;
      const groceryBudget = finance.budgets.find(
        (b) => b.month === monthStart && /grocer|lebensmittel/i.test(b.category),
      )?.amount ?? null;

      const products = collectGroceryProducts(transactions, {
        aliases: workspace.aliases,
        sharedExpenses: shares.expenses,
        selfPersonId: shares.self.id,
        today,
      });
      const summary = computeGrocerySpendSummary(transactions, products, today, groceryBudget);
      const context = buildGroceryTutorContext({
        currency: prefs.currency,
        today,
        summary,
        products,
        pantry: workspace.pantry,
        basket: workspace.basket,
      });

      const tutor = await withReceiptProviderFallback(accounts, (account) =>
        askGroceryFinanceTutor({
          ...account,
          question: body.question,
          context,
        }),
      );

      return Response.json({ tutor });
    },
  },
});
