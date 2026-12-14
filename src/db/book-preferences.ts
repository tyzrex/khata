import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { bookPreferences } from "@/db/schema";
import { DEFAULT_BOOK_PREFERENCES, type BookPreferences } from "@/lib/localization";

function toPreferences(row?: typeof bookPreferences.$inferSelect): BookPreferences {
  if (!row) return DEFAULT_BOOK_PREFERENCES;
  return {
    currency: row.currency,
    locale: row.locale,
    timezone: row.timezone,
  };
}

type Executor = Pick<ReturnType<typeof getDb>, "select">;

export async function getBookPreferences(userId: string, executor: Executor = getDb()): Promise<BookPreferences> {
  const [row] = await executor.select().from(bookPreferences).where(eq(bookPreferences.userId, userId)).limit(1);
  return toPreferences(row);
}

export async function updateBookPreferences(userId: string, next: BookPreferences): Promise<BookPreferences> {
  const now = new Date();
  const [row] = await getDb()
    .insert(bookPreferences)
    .values({
      userId,
      currency: next.currency,
      locale: next.locale,
      timezone: next.timezone,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: bookPreferences.userId,
      set: {
        currency: next.currency,
        locale: next.locale,
        timezone: next.timezone,
        updatedAt: now,
      },
    })
    .returning();
  return toPreferences(row);
}
