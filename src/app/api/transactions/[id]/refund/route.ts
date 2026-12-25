import { idempotencyKeyOf } from "@/server/idempotency";
import { z } from "zod";
import { refundTransaction } from "@/db/ledger";
import { accountNameSchema, dateSchema, moneySchema } from "@/lib/schemas";
import { NotFoundError, ValidationError } from "@/server/errors";
import { defineRoute } from "@/server/route";

type Context = { id: string };

const refundSchema = z.object({
  amount: moneySchema.optional(),
  date: dateSchema.optional(),
  account: accountNameSchema.optional(),
  note: z.string().trim().max(500).optional(),
});

export const { POST } = defineRoute<Context>()({
  POST: {
    body: refundSchema,
    optionalBody: true,
    handle: async ({ request, userId, params, body }) => {
      const result = await refundTransaction(userId, params.id, { ...body, requestId: idempotencyKeyOf(request) ?? undefined });
      if (result === "not_found") throw new NotFoundError("That entry is no longer in the ledger.");
      if (result === "not_expense") throw new ValidationError("Only expenses can be refunded.");
      if (result === "exceeds_original") throw new ValidationError("Refund amount cannot exceed the remaining refundable amount.");
      return Response.json({ refund: result }, { status: 201 });
    },
  },
});
