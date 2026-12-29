import { defineRoute } from "@/server/route";
import { createQuickSplit, listQuickSplits } from "@/db/quick-splits";
import { quickSplitInput } from "@/lib/quick-split";
import { limits } from "@/server/request-guard";
import { idempotencyKeyOf, once } from "@/server/idempotency";

export const { GET, POST } = defineRoute()({
  GET: { handle: async ({ userId }) => Response.json({ splits: await listQuickSplits(userId) }, { headers: { "Cache-Control": "no-store" } }) },
  POST: { body: quickSplitInput, limit: { limiter: limits.quickSplitWrites, key: ({ userId }) => userId }, handle: async ({ userId, body, request }) => {
    const { result } = await once(userId, "quick-split", idempotencyKeyOf(request), body, () => createQuickSplit(userId, body));
    return Response.json(result, { status: 201, headers: { "Cache-Control": "no-store" } });
  } },
});
