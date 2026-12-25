import { z } from "zod";
import { resetUserBook } from "@/db/reset-book";
import { limits } from "@/server/request-guard";
import { defineRoute } from "@/server/route";

const resetSchema = z.object({
  confirm: z.literal("RESET"),
});

export const { POST } = defineRoute()({
  POST: {
    sensitive: true,
    body: resetSchema,
    limit: {
      limiter: limits.destructive,
      key: ({ userId }) => userId,
      message: (retryAfter) => `Too many reset requests. Try again in ${retryAfter} seconds.`,
    },
    handle: async ({ userId }) => {
      await resetUserBook(userId);
      return Response.json({ ok: true });
    },
  },
});
