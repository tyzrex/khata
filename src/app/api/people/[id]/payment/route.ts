import { setPaymentDetails } from "@/db/shares";
import { defineRoute } from "@/server/route";
import { paymentDetailsSchema } from "@/lib/girocode";

type Context = { id: string };

export const { PATCH } = defineRoute<Context>()({
  PATCH: {
    body: paymentDetailsSchema,
    handle: async ({ userId, params, body }) => Response.json({ person: await setPaymentDetails(userId, params.id, body) }),
  },
});
