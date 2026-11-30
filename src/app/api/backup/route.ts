import { exportBackup, restoreBackup } from "@/db/backup";
import { defineRoute } from "@/server/route";
export const { GET, POST } = defineRoute()({
  GET: {
    handle: async ({ userId }) =>
      Response.json(await exportBackup(userId), {
        headers: { "content-disposition": 'attachment; filename="khata-backup.json"', "cache-control": "no-store" },
      }),
  },
  POST: { rawBody: true, maxBodyBytes: 4_000_000, handle: async ({ userId, body }) => Response.json(await restoreBackup(userId, body)) },
});
