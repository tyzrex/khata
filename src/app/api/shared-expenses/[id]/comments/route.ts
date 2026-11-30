import { addExpenseComment, listExpenseComments } from "@/db/shares";
import { commentWriteSchema } from "@/lib/share-schemas";
import { defineRoute } from "@/server/route";

type Context = { id: string };

export const { GET, POST } = defineRoute<Context>()({
  GET: {
    handle: async ({ userId, params }) => Response.json({ comments: await listExpenseComments(userId, params.id) }),
  },
  POST: {
    body: commentWriteSchema,
    handle: async ({ userId, params, body }) =>
      Response.json({ comment: await addExpenseComment(userId, params.id, body.body) }, { status: 201 }),
  },
});
