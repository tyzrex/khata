import { and, eq, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { transactions } from "@/db/schema";
import { ConflictError } from "@/server/errors";
import { defineRoute } from "@/server/route";

export const { DELETE } = defineRoute<{ id: string }>()({
  DELETE: {
    body: z.object({ updatedAt: z.iso.datetime() }),
    handle: async ({ userId, params, body }) => {
      const [updated] = await getDb().update(transactions).set({
        bankLineKey: null, bankLegacyKey: null, bankBookedDate: null, reconciledAt: null, updatedAt: new Date(),
      }).where(and(
        eq(transactions.userId, userId), eq(transactions.id, params.id), eq(transactions.source, "manual"),
        isNotNull(transactions.bankLineKey),
        sql`date_trunc('milliseconds', ${transactions.updatedAt}) = ${new Date(body.updatedAt)}`,
      )).returning({ id: transactions.id });
      if (!updated) throw new ConflictError("This match changed elsewhere. Refresh your ledger.");
      return Response.json({ ok: true });
    },
  },
});
