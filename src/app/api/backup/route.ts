import { exportBackup, restoreBackup } from "@/db/backup";
import { BACKUP_JSON_LIMIT, BACKUP_UPLOAD_LIMIT } from "@/lib/backup-schema";
import { readJson, RequestError } from "@/server/http";
import { limits } from "@/server/request-guard";
import { defineRoute } from "@/server/route";

export const { GET, POST } = defineRoute()({
  GET: {
    sensitive: true,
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
    sensitive: true,
    limit: {
      limiter: limits.destructive,
      key: ({ userId }) => userId,
      message: (retryAfter) => `Too many backup restores. Try again in ${retryAfter} seconds.`,
    },
    handle: async ({ userId, request }) => {
      if (request.headers.get("content-type") !== "application/gzip" || !request.body) {
        return Response.json(await restoreBackup(userId, await readJson(request, BACKUP_UPLOAD_LIMIT)));
      }
      let bytes = 0;
      const bounded = request.body.pipeThrough(new TransformStream<Uint8Array, BufferSource>({
        transform(chunk, controller) {
          bytes += chunk.length;
          if (bytes > BACKUP_UPLOAD_LIMIT) throw new RequestError("The compressed backup exceeds 4 MB.", 413);
          controller.enqueue(new Uint8Array(chunk));
        },
      }));
      let payload: unknown;
      try {
        const stream = bounded.pipeThrough(new DecompressionStream("gzip"));
        payload = await readJson(new Request(request.url, { method: "POST", body: stream, duplex: "half" } as RequestInit), BACKUP_JSON_LIMIT);
      } catch (error) {
        if (error instanceof RequestError) throw error;
        throw new RequestError("Unable to decompress the backup.", 400);
      }
      return Response.json(await restoreBackup(userId, payload));
    },
  },
});
