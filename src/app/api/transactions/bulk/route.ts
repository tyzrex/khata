import { z } from "zod";
import { changeEntries } from "@/db/ledger";
import { limits } from "@/server/request-guard";
import { defineRoute } from "@/server/route";

export const { POST } = defineRoute()({
  POST: {
    limit: { limiter: limits.bulkWrites, key: ({ userId }) => userId },
    body: z.object({
      entries: z.array(z.object({ id: z.string().min(1).max(128), updatedAt: z.iso.datetime() }))
        .min(1).max(500).refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length, "Duplicate entry."),
      change: z.discriminatedUnion("action", [
        z.object({ action: z.literal("delete") }),
        z.object({ action: z.literal("category"), category: z.string().trim().min(1).max(80) }),
        z.object({ action: z.literal("spread"), budgetMonths: z.number().int().min(1).max(24) }),
      ]),
    }),
    handle: async ({ userId, body }) => Response.json(await changeEntries(userId, body.entries, body.change)),
  },
});
