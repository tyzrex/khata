import { restoreBackup } from "../src/db/backup";
import { getPool } from "../src/db/client";
import { backupSchema } from "../src/lib/backup-schema";

const [userId, path, confirm] = process.argv.slice(2);
if (!process.env.DATABASE_URL || !path || !userId || confirm !== "--restore") {
  throw new Error("Set DATABASE_URL and run bun scripts/restore-backup.ts <empty-user-id> <backup.json> --restore");
}
const backup = backupSchema.safeParse(await Bun.file(path).json());
if (!backup.success || !backup.data.preferences) throw new Error("Choose a Khata backup with currency and region settings.");
try {
  const result = await restoreBackup(userId, backup.data);
  console.log("Restored book. Joined groups archived only", result.joinedBooksArchived);
} catch {
  console.error("Restore failed. Check the target is empty, the user exists and the backup is valid.");
  process.exitCode = 1;
} finally {
  await getPool().end();
}
