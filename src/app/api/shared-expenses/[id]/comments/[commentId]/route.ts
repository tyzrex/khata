import { deleteExpenseComment } from "@/db/shares";
import { noContent } from "@/server/http";
import { defineRoute } from "@/server/route";

type Context = { id: string; commentId: string };

export const { DELETE } = defineRoute<Context>()({
  DELETE: {
    handle: async ({ userId, params }) => {
      await deleteExpenseComment(userId, params.id, params.commentId);
      return noContent();
    },
  },
});
