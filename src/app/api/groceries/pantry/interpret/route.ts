import { z } from "zod";
import { addBasketItems, getGroceryWorkspace, upsertPantryItems } from "@/db/groceries";
import { listTransactions } from "@/db/ledger";
import { loadReceiptReaderSecrets } from "@/db/receipt-settings";
import { collectGroceryProducts, estimateBasketByStore } from "@/lib/grocery";
import { createSharedRateLimiter } from "@/server/request-guard";
import { defineRoute } from "@/server/route";
import { interpretPantryWithAi, withReceiptProviderFallback } from "@/server/services/receipt-reader";

export const maxDuration = 60;

const pantryAiLimiter = createSharedRateLimiter("pantryAiLimiter", { limit: 30, windowMs: 60 * 60 * 1000 });

const pantryInterpretRequestSchema = z
  .object({
    text: z.string().trim().max(6000).optional(),
    imageBase64: z.string().min(16).max(3_200_000).optional(),
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]).optional(),
    saveToWorkspace: z.boolean().optional().default(true),
    addRestockToBasket: z.boolean().optional().default(true),
  })
  .refine((v) => Boolean(v.text?.trim()) || Boolean(v.imageBase64 && v.mimeType), {
    message: "Type what is in your pantry or upload a fridge/pantry photo.",
  });

export const { POST } = defineRoute()({
  POST: {
    body: pantryInterpretRequestSchema,
    maxBodyBytes: 3_500_000,
    snapshot: false,
    limit: {
      limiter: pantryAiLimiter,
      key: ({ userId }) => userId,
      message: (retryAfter) => `Too many AI pantry requests right now. Try again in ${Math.ceil(retryAfter / 60)} min.`,
    },
    handle: async ({ userId, body }) => {
      const [accounts, transactions, workspace] = await Promise.all([
        loadReceiptReaderSecrets(userId),
        listTransactions(userId),
        getGroceryWorkspace(userId),
      ]);
      const products = collectGroceryProducts(transactions, { aliases: workspace.aliases });
      const recentStaples = [...products]
        .sort((a, b) => b.purchaseCount - a.purchaseCount)
        .slice(0, 35)
        .map((p) => p.englishDescription ?? p.description);

      const interpreted = await withReceiptProviderFallback(accounts, (account) =>
        interpretPantryWithAi({
          ...account,
          text: body.text,
          imageBase64: body.imageBase64,
          mimeType: body.mimeType,
          recentStaples,
        }),
      );

      if (body.saveToWorkspace && interpreted.pantryItems.length > 0) {
        await upsertPantryItems(
          userId,
          interpreted.pantryItems.map((item) => ({ ...item, source: "ai" })),
        );
      }
      if (body.saveToWorkspace && body.addRestockToBasket && interpreted.basketSuggestions.length > 0) {
        const tempBasket = interpreted.basketSuggestions.map((item, index) => ({
          id: `tmp-${index}`,
          name: item.name,
          normalizedName: item.name.toLowerCase(),
          quantity: item.quantity,
          unit: item.unit,
          estimatedPrice: null,
          preferredStore: null,
          checked: false,
          source: "ai",
          note: item.reason,
          updatedAt: "",
        }));
        const estimate = estimateBasketByStore(tempBasket, products);
        await addBasketItems(
          userId,
          interpreted.basketSuggestions.map((item, index) => {
            const match = estimate.itemMatches[`tmp-${index}`];
            return {
              name: item.name,
              quantity: item.quantity,
              unit: item.unit,
              estimatedPrice: match?.estimatedUnitPrice ?? null,
              preferredStore: match?.cheapestStore ?? null,
              source: "ai",
              note: item.reason,
            };
          }),
        );
      }

      return Response.json({
        interpreted,
        workspace: await getGroceryWorkspace(userId),
      });
    },
  },
});
