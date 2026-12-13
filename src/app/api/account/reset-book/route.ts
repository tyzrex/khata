import { resetUserBook } from "@/db/reset-book";
import { defineRoute } from "@/server/route";

export const { POST } = defineRoute()({
  POST: {
    handle: async ({ userId }) => {
      await resetUserBook(userId);
      return Response.json({ ok: true });
    },
  },
});
