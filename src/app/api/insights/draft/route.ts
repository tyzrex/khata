import { z } from "zod";
import { listAccounts } from "@/db/accounts";
import { getBookPreferences } from "@/db/book-preferences";
import { listCategories } from "@/db/categories";
import { loadReceiptReaderSecrets } from "@/db/receipt-settings";
import { CURRENCIES } from "@/lib/constants";
import { todayInTimezone } from "@/lib/period";
import { createSharedRateLimiter } from "@/server/request-guard";
import { defineRoute } from "@/server/route";
import { draftEntryWithAi, withReceiptProviderFallback } from "@/server/services/receipt-reader";

export const maxDuration = 40;

const limit = createSharedRateLimiter("entry-ai-draft", { limit: 30, windowMs: 60 * 60 * 1000 });
const input = z.object({ text: z.string().trim().min(3).max(500), accountId: z.string().min(1).max(200) });

export const { POST } = defineRoute()({
  POST: {
    body: input,
    maxBodyBytes: 4_000,
    snapshot: false,
    limit: { limiter: limit, key: ({ userId }) => userId },
    handle: async ({ userId, body }) => {
      const [prefs, categories, accounts, ledgerAccounts] = await Promise.all([
        getBookPreferences(userId),
        listCategories(userId),
        loadReceiptReaderSecrets(userId, undefined, body.accountId),
        listAccounts(userId),
      ]);
      const allowed = categories.slice(0, 100).map(({ name, kind }) => ({ name, kind }));
      const draft = await withReceiptProviderFallback(accounts, (account) => draftEntryWithAi(account, {
        text: body.text, today: todayInTimezone(prefs.timezone), currency: prefs.currency, categories: allowed,
        accounts: ledgerAccounts.slice(0, 60).map(({ name, currency }) => ({ name, currency: currency ?? prefs.currency })),
      }));
      return Response.json({
        draft: {
          ...draft,
          account: ledgerAccounts.some(({ name }) => name === draft.account) ? draft.account : null,
          category: allowed.some(({ name, kind }) => name === draft.category && (kind === draft.type || kind === "any")) ? draft.category : null,
          currency: CURRENCIES.some(({ code }) => code === draft.currency) ? draft.currency : null,
        },
      }, { headers: { "cache-control": "no-store" } });
    },
  },
});
