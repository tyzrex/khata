import { defineRoute } from "@/server/route";
import { renewQuickSplit, revokeQuickSplit } from "@/db/quick-splits";
import { limits } from "@/server/request-guard";

export const { DELETE, PATCH } = defineRoute<{ id: string }>()({
  DELETE: { handle: async ({ userId, params }) => { await revokeQuickSplit(userId, params.id); return new Response(null, { status: 204 }); } },
  PATCH: { limit: { limiter: limits.quickSplitWrites, key: ({ userId }) => userId }, handle: async ({ userId, params }) => Response.json(await renewQuickSplit(userId, params.id), { headers: { "Cache-Control": "no-store" } }) },
});
