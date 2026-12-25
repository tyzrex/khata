import "server-only";
import { listAccounts } from "@/db/accounts";
import { getBookPreferences } from "@/db/book-preferences";
import { listTransactions, summarizeLedger } from "@/db/ledger";
import { listCategories } from "@/db/categories";
import { getShareBook, type ShareBook } from "@/db/shares";
import type { BookPreferences } from "@/lib/localization";
import type { AccountDto, CategoryDto, SummaryResponse, TransactionDto } from "@/lib/types";

export type KhataSnapshot = {
  summary: SummaryResponse;
  accounts: AccountDto[];
  categories: CategoryDto[];
  transactions: TransactionDto[];
  book: ShareBook;
  preferences: BookPreferences;
};

export type InitialData = { ok: true; data: KhataSnapshot } | { ok: false; error: string };

/**
 * Read the signed-in user's live ledger & share book snapshot from Postgres.
 *
 * Intentionally uncached: across serverless instances an in-memory `use cache`
 * entry cannot be invalidated by writes or bot calls that hit a different
 * instance, which causes browser refreshes to show stale data.
 */
async function readSnapshot(userId: string): Promise<KhataSnapshot> {
  const [accounts, categories, transactions, book, preferences] = await Promise.all([
    listAccounts(userId),
    listCategories(userId),
    listTransactions(userId),
    getShareBook(userId),
    getBookPreferences(userId),
  ]);
  const summary = await summarizeLedger(userId, { transactions, categories, preferences });
  // Round-trip through JSON so the client sees exactly what the API routes send (dates as strings).
  return JSON.parse(JSON.stringify({ summary, accounts, categories, transactions, book, preferences })) as KhataSnapshot;
}

/**
 * Everything the signed-in screens need, read on the server while the shell
 * streams. The client used to fetch these four after hydration, which put a
 * spinner between the first paint and the numbers.
 *
 * The try/catch is deliberately outside the cached scope. A database that is
 * briefly unreachable must produce a page that offers a retry, not a cached
 * "Postgres is unreachable" that every later load would keep replaying until the
 * entry expired.
 */
export async function loadInitialData(userId: string): Promise<InitialData> {
  try {
    return { ok: true, data: await readSnapshot(userId) };
  } catch (error) {
    console.error(error);
    return { ok: false, error: process.env.NODE_ENV === "production" ? "Khata is unavailable right now. Try again shortly." : "Postgres is unreachable, or the Khata tables are missing. Check DATABASE_URL and run bun run db:migrate." };
  }
}