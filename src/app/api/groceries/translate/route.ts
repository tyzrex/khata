import { z } from "zod";
import { loadReceiptReaderSecrets } from "@/db/receipt-settings";
import { createSharedRateLimiter } from "@/server/request-guard";
import { defineRoute } from "@/server/route";
import { translateGroceryItemNames, withReceiptProviderFallback } from "@/server/services/receipt-reader";

export const maxDuration = 60;

const translateLimiter = createSharedRateLimiter("translateLimiter", { limit: 20, windowMs: 60 * 60 * 1000 });
const translationRequestSchema = z.object({
  items: z.array(z.string().trim().min(1).max(160)).min(1).max(60),
});

export const { POST } = defineRoute()({
  POST: {
    body: translationRequestSchema,
    maxBodyBytes: 15_000,
    snapshot: false,
    limit: {
      limiter: translateLimiter,
      key: ({ userId }) => userId,
      message: (retryAfter) => `Too many translation requests right now. Try again in ${Math.ceil(retryAfter / 60)} min.`,
    },
    handle: async ({ userId, body }) => {
      const accounts = await loadReceiptReaderSecrets(userId);
      const translations = await withReceiptProviderFallback(accounts, (account) =>
        translateGroceryItemNames({ ...account, items: body.items }),
      );
      return Response.json({ translations });
    },
  },
});
