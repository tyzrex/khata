import type { ShareBook } from "@/db/shares";
import type { Money } from "@/lib/dashboard";
import { roundMoney, toPaisa } from "@/lib/money";
import { fromPaisa } from "@/lib/split";
import type { TransactionDto } from "@/lib/types";

/** Advance from the scheduled day, clamping month ends rather than overflowing. */
export function nextOccurrence(date: string, cadence: "weekly" | "monthly" | "yearly", anchorDay?: number) {
  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day));
  if (cadence === "weekly") next.setUTCDate(day + 7);
  else {
    next.setUTCDate(1);
    if (cadence === "monthly") next.setUTCMonth(month);
    else next.setUTCFullYear(year + 1);
    const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
    next.setUTCDate(Math.min(anchorDay ?? day, last));
  }
  return next.toISOString().slice(0, 10);
}

/** Personal consumption: replace linked bank charges with your share and keep any unshared remainder.
 * Unlinked bank expenses remain visible; unmatched records need reconciliation.
 * Repayments linked to settlements never become income or new spending.
 */
export function personalSpending(rows: TransactionDto[], book: ShareBook): Money[] {
  const settlementTransactions = new Set(book.settlements.flatMap((payment) => payment.transaction ? [payment.transaction.id] : []));
  const linkedToExpenses = new Set<string>();
  const result: Money[] = [];
  const scopes = [{ self: book.self, expenses: book.expenses }, ...book.joinedGroups];
  for (const scope of scopes) {
    for (const expense of scope.expenses) {
      const linkedTransactions = rows.filter((row) => expense.transactionIds.includes(row.id));
      for (const transaction of linkedTransactions) linkedToExpenses.add(transaction.id);
      const bankTotalPaisa = linkedTransactions.reduce((sum, row) => sum + toPaisa(row.amount), 0);
      const remainderPaisa = Math.max(0, bankTotalPaisa - toPaisa(expense.amount));
      if (remainderPaisa > 0 && bankTotalPaisa > 0) {
        let allocatedPaisa = 0;
        linkedTransactions.forEach((transaction, index) => {
          const amountPaisa = index === linkedTransactions.length - 1
            ? remainderPaisa - allocatedPaisa
            : Math.round((remainderPaisa * toPaisa(transaction.amount)) / bankTotalPaisa);
          allocatedPaisa += amountPaisa;
          if (amountPaisa > 0) {
            result.push({
              date: transaction.date,
              type: "expense",
              amount: fromPaisa(amountPaisa),
              category: transaction.category,
              merchant: transaction.merchant,
              account: transaction.account,
            });
          }
        });
      }
      const own = expense.splits.find((s) => s.personId === scope.self.id)?.amount ?? 0;
      if (own > 0)
        result.push({
          date: expense.date,
          type: "expense",
          amount: own,
          category: expense.category ?? "Other",
          merchant: expense.description,
          account: "Shared expenses",
        });
    }
  }
  return [...rows.filter((row) => !linkedToExpenses.has(row.id) && !settlementTransactions.has(row.id)), ...result];
}

export function duplicateCandidates(rows: TransactionDto[]) {
  const buckets = new Map<string, string[]>();
  for (const r of rows) {
    const key = JSON.stringify([
      r.date,
      r.account,
      r.type,
      toPaisa(r.amount),
      r.destinationAccount ?? null,
      r.transferDirection ?? "in",
      r.merchant.trim().toLowerCase(),
    ]);
    const group = buckets.get(key) ?? [];
    group.push(r.id);
    buckets.set(key, group);
  }
  return new Set([...buckets.values()].filter((g) => g.length > 1).flat());
}

export function linkedDifference(bankAmounts: number[], sharedAmount: number) {
  return roundMoney(bankAmounts.reduce((sum, a) => sum + a, 0) - sharedAmount);
}

/** Normalize a budget month (`"2026-12-01"`) or ISO date to `"YYYY-MM"`. */
export function budgetMonthKey(monthOrDate: string): string {
  return monthOrDate.trim().slice(0, 7);
}

/** Pick budgets matching `activeMonth` (`YYYY-MM`), or fall back to the latest configured month. */
export function activeBudgetsForMonth<T extends { month: string }>(
  budgets: readonly T[],
  activeMonth: string,
): { monthKey: string; budgets: T[] } {
  const targetKey = budgetMonthKey(activeMonth);
  const exact = budgets.filter((item) => budgetMonthKey(item.month) === targetKey);
  if (exact.length > 0) return { monthKey: targetKey, budgets: exact };
  const latestKey = budgets.map((item) => budgetMonthKey(item.month)).sort().at(-1);
  if (!latestKey) return { monthKey: targetKey, budgets: [] };
  return { monthKey: latestKey, budgets: budgets.filter((item) => budgetMonthKey(item.month) === latestKey) };
}

/** Sum expense spending per lowercase category name across all dates inside `monthKey` (`YYYY-MM`). */
export function spentByCategoryForMonth(
  rows: readonly { type: string; category: string; date: string; amount: number }[],
  monthKey: string,
): Map<string, number> {
  const prefix = budgetMonthKey(monthKey);
  const totals = new Map<string, number>();
  for (const row of rows) {
    if (row.type === "expense" && row.date.startsWith(prefix)) {
      const key = row.category.trim().toLowerCase();
      totals.set(key, roundMoney((totals.get(key) ?? 0) + row.amount));
    }
  }
  return totals;
}
