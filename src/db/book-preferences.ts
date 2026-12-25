import { and, eq, ne } from "drizzle-orm";
import { getDb } from "@/db/client";
import { accounts, bookPreferences, user, journalTransactions, budgets, recurringBills, sinkingFunds, studentProfiles,
  workShifts, groupUserAccess, sharedExpenses, settlements, transactions } from "@/db/schema";
import { ConflictError } from "@/server/errors";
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
  return getDb().transaction(async (tx) => {
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    const current = await getBookPreferences(userId, tx);
    if (next.currency !== current.currency) {
      const [funded] = await tx.select({ id: accounts.id }).from(accounts)
        .where(and(eq(accounts.userId, userId), ne(accounts.openingBalance, 0))).limit(1);
      if (funded) throw new ConflictError("Clear the opening balances before changing your base currency.");
      for (const table of [transactions, journalTransactions, sharedExpenses, settlements, budgets, recurringBills,
        sinkingFunds, studentProfiles, workShifts, groupUserAccess]) {
        const [record] = await tx.select({ owner: table.userId }).from(table).where(eq(table.userId, userId)).limit(1);
        if (record) throw new ConflictError("Base currency is locked once you record money or share a book. You can still change the number format.");
      }
    }
    const now = new Date();
    const [row] = await tx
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
  });
}
