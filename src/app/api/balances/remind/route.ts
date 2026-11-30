import { nudgeWriteSchema } from "@/lib/share-schemas";
import { defineRoute } from "@/server/route";
import { sendBalanceNudge } from "@/server/services/nudge";

export const { POST } = defineRoute()({
  POST: {
    body: nudgeWriteSchema,
    handle: async ({ userId, body }) => Response.json(await sendBalanceNudge(userId, body)),
  },
});
