import { z } from "zod";
import {
  deleteReceiptReaderConfig,
  getReceiptReaderConfig,
  RECEIPT_PROVIDERS,
  saveReceiptReaderConfig,
} from "@/db/receipt-settings";
import { noContent } from "@/server/http";
import { defineRoute } from "@/server/route";

const receiptConfigSchema = z.object({
  provider: z.enum(RECEIPT_PROVIDERS),
  apiKey: z.string().trim().min(8, "Paste your API key").max(400).optional(),
  model: z.string().trim().max(80).nullable().optional(),
});

export const { GET, PATCH, DELETE } = defineRoute()({
  GET: {
    handle: async ({ userId }) => Response.json({ config: await getReceiptReaderConfig(userId) }),
  },
  PATCH: {
    body: receiptConfigSchema,
    snapshot: false,
    handle: async ({ userId, body }) =>
      Response.json({
        config: await saveReceiptReaderConfig(userId, {
          provider: body.provider,
          apiKey: body.apiKey,
          model: body.model,
        }),
      }),
  },
  DELETE: {
    snapshot: false,
    handle: async ({ userId }) => {
      await deleteReceiptReaderConfig(userId);
      return noContent();
    },
  },
});
