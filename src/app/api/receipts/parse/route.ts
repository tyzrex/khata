import { z } from "zod";
import { loadReceiptReaderSecret, RECEIPT_PROVIDERS } from "@/db/receipt-settings";
import { parseReceiptText } from "@/lib/receipt-parser";
import { AppError, RateLimitError, ValidationError } from "@/server/errors";
import { createRateLimiter } from "@/server/request-guard";
import { defineRoute } from "@/server/route";
import { parseReceiptWithAi } from "@/server/services/receipt-reader";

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

      let provider = body.provider;
      let apiKey = body.apiKey;
      let model = body.model ?? null;

      if (apiKey) {
        if (!provider) throw new ValidationError("Pick which provider your API key belongs to.");
      } else {
        const saved = await loadReceiptReaderSecret(userId);
        if (!saved) {
          throw new AppError(
            "Add your Gemini, OpenAI, or Anthropic API key in Settings → API & automation (or enter a key below) to scan receipts.",
            400,
          );
        }
        provider = saved.provider;
        apiKey = saved.apiKey;
        model = model ?? saved.model;
      }

      const receipt =
        body.mode === "image"
          ? await parseReceiptWithAi({
              provider,
              apiKey,
              model,
              imageBase64: body.imageBase64,
              mimeType: body.mimeType,
            })
          : await parseReceiptWithAi({
              provider,
              apiKey,
              model,
              text: body.text,
            });

      return Response.json({ receipt, engine: "ai", provider });
    },
  },
});
