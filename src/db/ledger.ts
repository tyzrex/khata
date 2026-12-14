import { and, desc, eq, gte, ilike, lte, or, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { ensureAccounts, holdNamedAccount } from "@/db/accounts";
import { getBookPreferences } from "@/db/book-preferences";
import { categories, recurringBills, transactions, settlements, workShifts, type TransactionRow } from "@/db/schema";
import { ensureCategories, holdNamedCategory } from "@/db/categories";
import { type TxType } from "@/lib/constants";
import { previousOccurrence, type BillCadence } from "@/lib/finance";
import { roundMoney } from "@/lib/money";
import { transactionReceiptDataSchema } from "@/lib/receipt-parser";
import { summarize, todayInTimezone, type LedgerAmount } from "@/lib/period";
import { parseImportPayload, type ImportTransaction, type ManualTransaction } from "@/lib/schemas";
import type { ImportResult, SummaryResponse, TransactionDto } from "@/lib/types";

export function toTransaction(row: TransactionRow): TransactionDto {
  return {
    id: row.id,
    externalId: row.externalId,
    date: row.date,
    type: row.type as TxType,
    amount: row.amount,
    currency: row.currency,
    foreignAmount: row.foreignAmount,
    fxRate: row.fxRate,
    category: row.categoryName,
    merchant: row.merchant,
    account: row.account,
    accountId: row.accountId,
    destinationAccount: row.destinationAccount,
    destinationAccountId: row.destinationAccountId,
    transferDirection: row.transferDirection as "in" | "out",
    reconciledAt: row.reconciledAt?.toISOString() ?? null,
    note: row.note,
    receiptData: row.receiptData ? transactionReceiptDataSchema.parse(row.receiptData) : null,
    budgetMonths: row.budgetMonths ?? 1,
    source: row.source,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type TransactionFilters = {
  q?: string;
  from?: string;
  to?: string;
  type?: TxType;
  category?: string;
  account?: string;
};

export async function listTransactions(userId: string, filters: TransactionFilters = {}) {
  await ensureCategories(userId);
  const clauses = [eq(transactions.userId, userId)];
  if (filters.from) clauses.push(gte(transactions.date, filters.from));
  if (filters.to) clauses.push(lte(transactions.date, filters.to));
  if (filters.type) clauses.push(eq(transactions.type, filters.type));
  if (filters.category) clauses.push(eq(transactions.categoryName, filters.category));
  if (filters.account) clauses.push(or(eq(transactions.account, filters.account), eq(transactions.destinationAccount, filters.account))!);
  if (filters.q) {
    const pattern = `%${filters.q.replace(/[%_\\]/g, "")}%`;
    const search = or(
      ilike(transactions.merchant, pattern),
      ilike(transactions.note, pattern),
      ilike(transactions.account, pattern),
      ilike(transactions.destinationAccount, pattern),
      ilike(transactions.categoryName, pattern),
      ilike(transactions.externalId, pattern),
    );
    if (search) clauses.push(search);
  }
  const rows = await getDb()
    .select()
    .from(transactions)
    .where(clauses.length ? and(...clauses) : undefined)
    // `id` last: rows imported in one batch share a timestamp, and without a tiebreaker their order may change between calls.
    .orderBy(desc(transactions.date), desc(transactions.createdAt), desc(transactions.id));
  return rows.map(toTransaction);
}

function transactionValues(userId: string, input: ManualTransaction | ImportTransaction, externalId: string, source: string) {
  const now = new Date();
  return {
    userId,
    externalId,
    date: input.date,
    type: input.type,
    amount: input.amount,
    currency: input.currency,
    foreignAmount: input.foreignAmount,
    fxRate: input.fxRate,
    categoryName: input.category,
    merchant: input.merchant,
    account: input.account,
    destinationAccount: input.destinationAccount ?? null,
    transferDirection: input.transferDirection ?? "in",
    note: input.note,
    receiptData: "receiptData" in input ? input.receiptData ?? null : null,
    budgetMonths: "budgetMonths" in input ? (input.budgetMonths ?? 1) : 1,
    source,
    updatedAt: now,
  };
}

/**
 * `idempotencyKey` is one per form submission. The entry's external id is derived from
 * it, and `(user, external id)` is unique, so a double-click or a retry after a dropped
 * response finds the entry the first request wrote instead of adding another.
 */
export async function createTransaction(userId: string, input: ManualTransaction, idempotencyKey?: string) {
  await ensureCategories(userId);
  const externalId = `manual-${idempotencyKey ?? crypto.randomUUID()}`;
  return getDb().transaction(async (tx) => {
    // The account and category are held until this entry is written, so deleting one of
    // them cannot slip in between and leave the entry pointing at nothing.
    await holdNamedCategory(userId, input.category, input.type, tx);
    await holdNamedAccount(userId, input.account, tx);
    if (input.destinationAccount) await holdNamedAccount(userId, input.destinationAccount, tx);
    const [row] = await tx
      .insert(transactions)
      .values({ id: crypto.randomUUID(), ...transactionValues(userId, input, externalId, "manual") })
      .onConflictDoNothing({ target: [transactions.userId, transactions.externalId] })
      .returning();
    if (row) return toTransaction(row);
    const [existing] = await tx
      .select()
      .from(transactions)
      .where(and(eq(transactions.userId, userId), eq(transactions.externalId, externalId)))
      .limit(1);
    return toTransaction(existing!);
  });
}

export async function updateTransaction(userId: string, id: string, input: ManualTransaction) {
  await ensureCategories(userId);
  const row = await getDb().transaction(async (tx) => {
    await holdNamedCategory(userId, input.category, input.type, tx);
    await holdNamedAccount(userId, input.account, tx);
    if (input.destinationAccount) await holdNamedAccount(userId, input.destinationAccount, tx);
    const [updated] = await tx
      .update(transactions)
      .set({
        date: input.date,
        type: input.type,
        amount: input.amount,
        currency: input.currency,
        foreignAmount: input.foreignAmount,
        fxRate: input.fxRate,
        categoryName: input.category,
        merchant: input.merchant,
        account: input.account,
        destinationAccount: input.destinationAccount ?? null,
        transferDirection: input.transferDirection ?? "in",
        note: input.note,
        receiptData: input.receiptData,
        updatedAt: new Date(),
      })
      .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
      .returning();
    return updated;
  });
  if (!row) return null;
  return toTransaction(row);
}

export async function deleteTransaction(userId: string, id: string, db = getDb()) {
  return db.transaction(async (tx) => {
    const [deleted] = await tx
      .delete(transactions)
      .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
      .returning({
        id: transactions.id,
        source: transactions.source,
        externalId: transactions.externalId,
      });
    if (!deleted) return false;

    // If this deleted line was the latest payment of a recurring bill, roll the bill back one cycle
    // so it returns to unpaid/due instead of staying marked Paid for the next month.
    if (deleted.source === "recurring" && deleted.externalId?.startsWith("bill-")) {
      const match = deleted.externalId.match(/^bill-(.+)-(\d+)$/);
      if (match) {
        const [, billId, paidVersionRaw] = match;
        const paidVersion = Number(paidVersionRaw);
        const [bill] = await tx
          .select()
          .from(recurringBills)
          .where(and(eq(recurringBills.id, billId!), eq(recurringBills.userId, userId)))
          .limit(1)
          .for("update");
        if (bill && bill.version === paidVersion + 1) {
          await tx
            .update(recurringBills)
            .set({
              nextDate: previousOccurrence(bill.nextDate, bill.cadence as BillCadence, bill.anchorDay),
              version: paidVersion,
            })
            .where(eq(recurringBills.id, bill.id));
        }
      }
    }

    // If this deleted line came from a logged student job shift, unlink the shift so it can be re-logged.
    if (deleted.source === "shift") {
      await tx
        .update(workShifts)
        .set({ loggedTransactionId: null })
        .where(and(eq(workShifts.userId, userId), eq(workShifts.loggedTransactionId, deleted.id)));
    }

    return true;
  });
}

export type RefundInput = {
  amount?: number;
  date?: string;
  account?: string;
  note?: string;
};

/**
 * Fintech-style full or partial refund: keeps the original purchase in history and appends
 * a balanced refund credit (`source: "refund"`) back to the account, automatically posting
 * an immutable double-entry journal entry and offsetting that category's budget spend.
 */
export async function refundTransaction(
  userId: string,
  id: string,
  input: RefundInput = {},
  db = getDb(),
): Promise<TransactionDto | "not_found" | "not_expense" | "exceeds_original"> {
  return db.transaction(async (tx) => {
    const [original] = await tx
      .select()
      .from(transactions)
      .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
      .limit(1);
    if (!original) return "not_found";
    if (original.type !== "expense") return "not_expense";

    const prefs = await getBookPreferences(userId, tx);
    const refundDate = input.date ?? todayInTimezone(prefs.timezone);
    const targetAccount = input.account?.trim() || original.account;
    const isForeign = original.foreignAmount != null && original.fxRate != null && original.currency.toUpperCase() !== prefs.currency.toUpperCase();
    const originalEntered = isForeign ? original.foreignAmount! : original.amount;
    const enteredRefund = roundMoney(input.amount ?? originalEntered);
    if (enteredRefund <= 0 || enteredRefund > originalEntered + 0.005) {
      return "exceeds_original";
    }

    const baseAmount = isForeign ? roundMoney(enteredRefund * original.fxRate!) : enteredRefund;
    const foreignAmount = isForeign ? enteredRefund : null;
    const fxRate = isForeign ? original.fxRate : null;

    const accountId = await holdNamedAccount(userId, targetAccount, tx);
    await holdNamedCategory(userId, original.categoryName, "income", tx);

    const merchantLabel = original.merchant.toLowerCase().startsWith("refund")
      ? original.merchant
      : `Refund · ${original.merchant}`.slice(0, 160);
    const noteText = input.note?.trim()
      ? input.note.trim()
      : `Refund for ${original.merchant} (${original.date})`;

    const [created] = await tx
      .insert(transactions)
      .values({
        id: crypto.randomUUID(),
        userId,
        externalId: `refund-${original.id}-${crypto.randomUUID().slice(0, 8)}`,
        date: refundDate,
        type: "income",
        amount: baseAmount,
        currency: original.currency,
        foreignAmount,
        fxRate,
        categoryName: original.categoryName,
        merchant: merchantLabel,
        account: targetAccount,
        accountId,
        note: noteText.slice(0, 500),
        source: "refund",
      })
      .returning();

    return toTransaction(created!);
  });
}

export async function importTransactions(userId: string, payload: unknown): Promise<ImportResult> {
  const prefs = await getBookPreferences(userId);
  const { rows, invalid } = parseImportPayload(payload, prefs.currency);
  await ensureCategories(userId);
  await ensureAccounts(userId);
  let created = 0;
  let updated = 0;
  const db = getDb();

  await db.transaction(async (tx) => {
    for (const row of rows) {
      await holdNamedAccount(userId, row.account, tx);
      if (row.destinationAccount) await holdNamedAccount(userId, row.destinationAccount, tx);
      await holdNamedCategory(userId, row.category, row.type, tx);

      // One statement, so two imports of the same external id (a bot retrying) cannot both
      // pass a "does it exist?" check and then collide on the unique index. In Postgres a
      // row that was just inserted has xmax = 0; one that was updated through the conflict does not.
      const values = transactionValues(userId, row, row.externalId, row.source);
      const [written] = await tx
        .insert(transactions)
        .values({ id: crypto.randomUUID(), ...values })
        .onConflictDoUpdate({ target: [transactions.userId, transactions.externalId], set: values })
        .returning({ inserted: sql<boolean>`(xmax = 0)` });
      if (written?.inserted) created += 1;
      else updated += 1;
    }
  });

  return { created, updated, invalid };
}

export async function exportTransactions(userId: string) {
  const rows = await listTransactions(userId);
  return {
    transactions: rows.map((row) => ({
      externalId: row.externalId,
      date: row.date,
      type: row.type,
      amount: row.amount,
      currency: row.currency,
      foreignAmount: row.foreignAmount,
      fxRate: row.fxRate,
      category: row.category,
      merchant: row.merchant,
      account: row.account,
      destinationAccount: row.destinationAccount,
      transferDirection: row.transferDirection,
      note: row.note,
      budgetMonths: row.budgetMonths ?? 1,
      source: row.source,
    })),
  };
}

export async function summarizeLedger(userId: string): Promise<SummaryResponse> {
  await ensureCategories(userId);
  const prefs = await getBookPreferences(userId);
  const rows = await getDb().select().from(transactions).where(eq(transactions.userId, userId));
  const categoryRows = await getDb().select().from(categories).where(eq(categories.userId, userId));
  const colors = new Map(categoryRows.map((category) => [category.name, category.color]));
  const payments = await getDb().select({ transactionId: settlements.transactionId }).from(settlements).where(eq(settlements.userId, userId));
  const paymentIds = new Set(payments.map((p) => p.transactionId));
  const amounts: LedgerAmount[] = rows
    .filter((row) => !paymentIds.has(row.id))
    .map((row) => ({
      date: row.date,
      type: row.type as TxType,
      amount: row.amount,
      category: row.categoryName,
    }));
  const summary = summarize(amounts, todayInTimezone(prefs.timezone));
  const paint = (period: (typeof summary)["week"]) => ({
    ...period,
    byCategory: period.byCategory.map((slice) => ({
      ...slice,
      color: colors.get(slice.category) ?? "#7c828a",
    })),
  });
  return {
    ...summary,
    week: paint(summary.week),
    month: paint(summary.month),
  };
}
