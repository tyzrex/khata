import { z } from "zod";
import { getGroceryWorkspace, upsertGroceryAliases } from "@/db/groceries";
import { loadReceiptReaderSecrets } from "@/db/receipt-settings";
import { createSharedRateLimiter } from "@/server/request-guard";
import { defineRoute } from "@/server/route";
import { classifyGroceryItemsWithAi, withReceiptProviderFallback } from "@/server/services/receipt-reader";

export const maxDuration = 60;

const classifyLimiter = createSharedRateLimiter("classifyLimiter", { limit: 20, windowMs: 60 * 60 * 1000 });

const classifyRequestSchema = z.object({
  items: z
    .array(
      z.object({
        sourceKey: z.string().trim().min(1).max(160),
        name: z.string().trim().min(1).max(160),
      }),
    )
    .min(1)
    .max(60),
});

export const { POST } = defineRoute()({
  POST: {
    body: classifyRequestSchema,
    maxBodyBytes: 25_000,
    snapshot: false,
    limit: {
      limiter: classifyLimiter,
      key: ({ userId }) => userId,
      message: (retryAfter) => `Too many classification requests right now. Try again in ${Math.ceil(retryAfter / 60)} min.`,
    },
    handle: async ({ userId, body }) => {
      const accounts = await loadReceiptReaderSecrets(userId);
      const classified = await withReceiptProviderFallback(accounts, (account) =>
        classifyGroceryItemsWithAi({
          ...account,
          items: body.items,
        }),
      );
      await upsertGroceryAliases(userId, classified);
      return Response.json({
        classifiedCount: classified.length,
        workspace: await getGroceryWorkspace(userId),
      });
    },
  },
});
