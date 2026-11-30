import type { ShareBook } from "@/db/shares";
import type { Money } from "@/lib/dashboard";
import { roundMoney, toPaisa } from "@/lib/money";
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

/** Personal consumption: replace linked bank charges with your share once.
 * Unlinked bank expenses remain visible; unmatched records need reconciliation.
 * Repayments linked to settlements never become income or new spending.
 */
export function personalSpending(rows: TransactionDto[], book: ShareBook): Money[] {
  const linked = new Set(book.expenses.flatMap((e) => e.transactionIds));
  for (const payment of book.settlements) if (payment.transaction) linked.add(payment.transaction.id);
  const result: Money[] = rows.filter((r) => !linked.has(r.id));
  const scopes = [{ self: book.self, expenses: book.expenses }, ...book.joinedGroups];
  for (const scope of scopes) {
    for (const expense of scope.expenses) {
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
  return result;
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
