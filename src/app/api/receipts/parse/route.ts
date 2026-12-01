import { z } from "zod";
import { loadReceiptReaderSecrets, RECEIPT_PROVIDERS } from "@/db/receipt-settings";
import { parseReceiptText } from "@/lib/receipt-parser";
import { RateLimitError, ValidationError } from "@/server/errors";
import { createRateLimiter } from "@/server/request-guard";
import { defineRoute } from "@/server/route";
import { parseReceiptWithAi, withReceiptProviderFallback } from "@/server/services/receipt-reader";

// Provider calls can take a few seconds on a cold start. Leave headroom for
// the 25s upstream timeout plus image/body parsing.
export const maxDuration = 60;

// A broad per-user cap is checked before the body is read. The stricter AI
// budget is spent inside the handler so the free text parser is not metered
// at the same rate as paid provider calls.
const receiptRequestLimiter = createRateLimiter({ limit: 120, windowMs: 60 * 60 * 1000 });
const receiptAiLimiter = createRateLimiter({ limit: 30, windowMs: 60 * 60 * 1000 });

const byokOverride = {
  provider: z.enum(RECEIPT_PROVIDERS).optional(),
  apiKey: z.string().trim().min(8).max(400).optional(),
  model: z.string().trim().max(80).nullable().optional(),
};

const receiptParseSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("text"),
    text: z.string().trim().min(1, "Paste receipt text first").max(20_000),
    useAi: z.boolean().optional().default(false),
    ...byokOverride,
  }),
  z.object({
    mode: z.literal("image"),
    imageBase64: z.string().min(16).max(3_200_000, "Receipt image is too large"),
    mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    ...byokOverride,
  }),
]);

export const { POST } = defineRoute()({
  POST: {
    body: receiptParseSchema,
    maxBodyBytes: 3_500_000,
    snapshot: false,
    limit: {
      limiter: receiptRequestLimiter,
      key: ({ userId }) => userId,
      message: (retryAfter) => `Too many receipt requests right now. Try again in ${Math.ceil(retryAfter / 60)} min.`,
    },
    handle: async ({ userId, body }) => {
      if (body.mode === "text" && !body.useAi) {
        const receipt = parseReceiptText(body.text);
        if (receipt.items.length === 0) {
          throw new ValidationError("Could not detect line items in that text. Check formatting or enable AI extraction with your BYOK key.");
        }
        return Response.json({ receipt, engine: "text" });
      }

      // Only paid provider calls hit the tighter budget; the deterministic
      // eBon parser is covered by the broad request cap above.
      const taken = receiptAiLimiter.take(userId);
      if (!taken.ok) {
        throw new RateLimitError(
          `Too many AI receipt scans right now. Try again in ${Math.ceil(taken.retryAfter / 60)} min.`,
          taken.retryAfter,
        );
      }

      let accounts = body.apiKey ? [] : await loadReceiptReaderSecrets(userId);
      if (body.apiKey) {
        if (!body.provider) throw new ValidationError("Pick which provider your API key belongs to.");
        accounts = [{
          id: "inline",
          name: "One-time key",
          provider: body.provider,
          model: body.model ?? null,
          apiKey: body.apiKey,
          keyHint: "",
          enabled: true,
          sortOrder: 0,
        }];
      }

      const receipt = await withReceiptProviderFallback(accounts, (account) =>
        parseReceiptWithAi({
          provider: account.provider,
          apiKey: account.apiKey,
          model: body.model ?? account.model,
          ...(body.mode === "image"
            ? { imageBase64: body.imageBase64, mimeType: body.mimeType }
            : { text: body.text }),
        }),
      );

      return Response.json({ receipt, engine: "ai" });
    },
  },
});
