import { getBookPreferences } from "@/db/book-preferences";
import { defineRoute } from "@/server/route";
import { createTransaction, listTransactions } from "@/server/services/ledger";
import { manualTransactionSchemaFor, transactionFiltersSchema } from "@/lib/schemas";
import { ConflictError, ForbiddenError } from "@/server/errors";
import { idempotencyKeyOf } from "@/server/idempotency";

export const { GET, POST } = defineRoute()({
  GET: {
    query: transactionFiltersSchema,
    handle: async ({ userId, query }) => Response.json({ transactions: await listTransactions(userId, query) }),
  },
  POST: {
    body: async ({ userId, request }) => {
      const draftOwner = request.headers.get("x-khata-draft-owner");
      if (draftOwner !== null && draftOwner !== userId) throw new ForbiddenError("Sign in to the account that saved this draft.");
      const { currency } = await getBookPreferences(userId);
      if (draftOwner !== null && request.headers.get("x-khata-draft-currency") !== currency) {
        throw new ConflictError("The book currency changed. Re-enter this draft in the current currency.");
      }
      return manualTransactionSchemaFor(currency);
    },
    handle: async ({ request, userId, body }) => Response.json({ transaction: await createTransaction(userId, body, idempotencyKeyOf(request) ?? undefined) }, { status: 201 }),
  },
});
