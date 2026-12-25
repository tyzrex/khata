import { readFinance, writeFinance } from "@/db/finance";
import { financeActionSchema } from "@/lib/finance-schemas";
import { idempotencyKeyOf, once } from "@/server/idempotency";
import { defineRoute } from "@/server/route";
export const { GET, POST } = defineRoute()({
  GET: { handle: async ({ userId }) => Response.json(await readFinance(userId)) },
  POST: {
    body: financeActionSchema,
    handle: async ({ userId, body, request }) => {
      await once(userId, "finance", idempotencyKeyOf(request), body, async () => {
        await writeFinance(userId, body);
        return { ok: true };
      });
      return Response.json({ ok: true });
    },
  },
});
