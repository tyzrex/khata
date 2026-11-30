import { readFinance, writeFinance } from "@/db/finance";
import { financeActionSchema } from "@/lib/finance-schemas";
import { defineRoute } from "@/server/route";
export const { GET, POST } = defineRoute()({
  GET: { handle: async ({ userId }) => Response.json(await readFinance(userId)) },
  POST: {
    body: financeActionSchema,
    handle: async ({ userId, body }) => {
      await writeFinance(userId, body);
      return Response.json({ ok: true });
    },
  },
});
