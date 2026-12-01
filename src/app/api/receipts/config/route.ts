import { z } from "zod";
import {
  addReceiptReaderAccount,
  deleteReceiptReaderConfig,
  getReceiptReaderSettings,
  RECEIPT_PROVIDERS,
} from "@/db/receipt-settings";
import { noContent } from "@/server/http";
import { defineRoute } from "@/server/route";

const addAccountSchema = z.object({
  provider: z.enum(RECEIPT_PROVIDERS),
  name: z.string().trim().min(1).max(60),
  apiKey: z.string().trim().min(8, "Paste your API key").max(400),
  model: z.string().trim().max(80).nullable().optional(),
});

export const { GET, POST, DELETE } = defineRoute()({
  GET: {
    handle: async ({ userId }) => Response.json({ config: await getReceiptReaderSettings(userId) }),
  },
  POST: {
    body: addAccountSchema,
    snapshot: false,
    handle: async ({ userId, body }) =>
      Response.json({
        config: await addReceiptReaderAccount(userId, {
          provider: body.provider,
          name: body.name,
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
