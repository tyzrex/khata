import { defineRoute } from "@/server/route";
import { readQuickSplit } from "@/db/quick-splits";
import { NotFoundError } from "@/server/errors";
import { clientIp, limits } from "@/server/request-guard";

export const { GET } = defineRoute<{ token: string }>()({
  GET: { auth: "public", limit: { limiter: limits.quickSplitLookups, key: ({ request }) => clientIp(request.headers) }, handle: async ({ params }) => {
    const bill = await readQuickSplit(params.token);
    if (!bill) throw new NotFoundError("This split is unavailable or has been revoked.");
    return Response.json({ bill }, { headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" } });
  } },
});
