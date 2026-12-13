import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { budgets, recurringBills, transactions, journalTransactions, journalPostings } from "@/db/schema";
import { holdNamedAccount } from "@/db/accounts";
import { holdNamedCategory } from "@/db/categories";
import { nextOccurrence } from "@/lib/finance";
import { ConflictError, NotFoundError } from "@/server/errors";
import type { FinanceAction } from "@/lib/finance-schemas";

export async function readFinance(userId: string) {
  const db = getDb();
  const [budgetRows, bills, journal] = await Promise.all([
    db.select().from(budgets).where(eq(budgets.userId, userId)),
    db.select().from(recurringBills).where(eq(recurringBills.userId, userId)),
    db
      .select()
      .from(journalTransactions)
      .where(eq(journalTransactions.userId, userId))
      .orderBy(desc(journalTransactions.createdAt), desc(journalTransactions.id))
      .limit(50),
  ]);
  const postings = journal.length
    ? await db
        .select()
        .from(journalPostings)
        .where(
          inArray(
            journalPostings.journalId,
            journal.map((j) => j.id),
          ),
        )
    : [];
  return { budgets: budgetRows, bills, journal: journal.map((j) => ({ ...j, postings: postings.filter((p) => p.journalId === j.id) })) };
}
export type FinanceData = Awaited<ReturnType<typeof readFinance>>;

export async function writeFinance(userId: string, action: FinanceAction, db = getDb()) {
  if (action.action === "budget") {
    await db.transaction(async (tx) => {
      await holdNamedCategory(userId, action.category, "expense", tx);
      await tx
        .insert(budgets)
        .values({
          id: crypto.randomUUID(),
          userId,
          category: action.category,
          month: action.month,
          amount: action.amount,
          spanMonths: action.spanMonths ?? 1,
        })
        .onConflictDoUpdate({
          target: [budgets.userId, budgets.category, budgets.month],
          set: { amount: action.amount, spanMonths: action.spanMonths ?? 1 },
        });
    });
  } else if (action.action === "removeBudget") {
    await db.delete(budgets).where(and(eq(budgets.userId, userId), eq(budgets.id, action.id)));
  } else if (action.action === "bill") {
    await db.transaction(async (tx) => {
      await holdNamedAccount(userId, action.account, tx);
      await holdNamedCategory(userId, action.category, action.direction, tx);
      await tx
        .insert(recurringBills)
        .values({
          id: crypto.randomUUID(),
          userId,
          description: action.description,
          account: action.account,
          category: action.category,
          amount: action.amount,
          direction: action.direction,
          cadence: action.cadence,
          nextDate: action.nextDate,
          anchorDay: Number(action.nextDate.slice(8)),
        });
    });
  } else if (action.action === "removeBill") {
    await db.delete(recurringBills).where(and(eq(recurringBills.userId, userId), eq(recurringBills.id, action.id)));
  } else if (action.action === "payBill") {
    await db.transaction(async (tx) => {
      const [bill] = await tx
        .select()
        .from(recurringBills)
        .where(and(eq(recurringBills.userId, userId), eq(recurringBills.id, action.id)))
        .for("update");
      if (!bill) throw new NotFoundError("That bill is gone.");
      const direction = bill.direction === "income" ? "income" : "expense";
      const externalId = `bill-${bill.id}-${action.version}`;
      const [existing] = await tx
        .select({ id: transactions.id })
        .from(transactions)
        .where(and(eq(transactions.userId, userId), eq(transactions.externalId, externalId)));
      if (existing) return;
      if (bill.version !== action.version) throw new ConflictError("This bill changed. Refresh and try again.");
      await holdNamedAccount(userId, bill.account, tx);
      await holdNamedCategory(userId, bill.category, direction, tx);
      await tx
        .insert(transactions)
        .values({
          id: crypto.randomUUID(),
          userId,
          externalId,
          date: bill.nextDate,
          type: direction,
          amount: bill.amount,
          categoryName: bill.category,
          merchant: bill.description,
          account: bill.account,
          source: "recurring",
        });
      await tx
        .update(recurringBills)
        .set({ nextDate: nextOccurrence(bill.nextDate, bill.cadence as "weekly" | "monthly" | "yearly", bill.anchorDay), version: bill.version + 1 })
        .where(eq(recurringBills.id, bill.id));
    });
  } else if (action.action === "reconcile") {
    const [row] = await db
      .update(transactions)
      .set({ reconciledAt: action.reviewed ? new Date() : null })
      .where(
        and(
          eq(transactions.userId, userId),
          eq(transactions.id, action.id),
          sql`date_trunc('milliseconds', ${transactions.updatedAt}) = ${new Date(action.updatedAt)}`,
        ),
      )
      .returning({ id: transactions.id });
    if (!row) throw new ConflictError("This entry changed. Refresh it before reviewing.");
  }
}
