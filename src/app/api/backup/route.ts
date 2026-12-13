import { exportBackup, restoreBackup } from "@/db/backup";
import { limits } from "@/server/request-guard";
import { defineRoute } from "@/server/route";

export const { GET, POST } = defineRoute()({
  GET: {
    limit: {
      limiter: limits.exports,
      key: ({ userId }) => userId,
      message: (retryAfter) => `Too many backup downloads. Try again in ${retryAfter} seconds.`,
    },
    handle: async ({ userId }) =>
      Response.json(await exportBackup(userId), {
        headers: { "content-disposition": 'attachment; filename="khata-backup.json"', "cache-control": "no-store" },
      }),
  },
  POST: {
    rawBody: true,
    maxBodyBytes: 4_000_000,
    limit: {
      limiter: limits.destructive,
      key: ({ userId }) => userId,
      message: (retryAfter) => `Too many backup restores. Try again in ${retryAfter} seconds.`,
    },
    handle: async ({ userId, body }) => Response.json(await restoreBackup(userId, body)),
  },
});
