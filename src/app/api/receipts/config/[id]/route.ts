import { z } from "zod";
import { deleteReceiptReaderAccount, updateReceiptReaderAccount } from "@/db/receipt-settings";
import { noContent } from "@/server/http";
import { defineRoute } from "@/server/route";

type Context = { id: string };

const updateSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  model: z.string().trim().max(80).nullable().optional(),
  enabled: z.boolean().optional(),
  apiKey: z.string().trim().min(8).max(400).optional(),
});

export const { PATCH, DELETE } = defineRoute<Context>()({
  PATCH: {
    body: updateSchema,
    snapshot: false,
    handle: async ({ userId, params, body }) =>
      Response.json({ config: await updateReceiptReaderAccount(userId, params.id, body) }),
  },
  DELETE: {
    snapshot: false,
    handle: async ({ userId, params }) => {
      await deleteReceiptReaderAccount(userId, params.id);
      return noContent();
    },
  },
});
