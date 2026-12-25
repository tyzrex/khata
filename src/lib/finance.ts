import type { ShareBook } from "@/db/shares";
import { accountBalances, type Money } from "@/lib/dashboard";
import { roundMoney, toPaisa } from "@/lib/money";
import { fromPaisa } from "@/lib/split";
import type { AccountDto, TransactionDto } from "@/lib/types";

export type BillCadence = "weekly" | "monthly" | "quarterly" | "semiannual" | "yearly";

/** Advance from the scheduled day, clamping month ends rather than overflowing. */
export function nextOccurrence(date: string, cadence: BillCadence, anchorDay?: number) {
  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day));
  if (cadence === "weekly") next.setUTCDate(day + 7);
  else {
    next.setUTCDate(1);
    const deltaMonths = cadence === "monthly" ? 1 : cadence === "quarterly" ? 3 : cadence === "semiannual" ? 6 : 12;
    next.setUTCMonth(month - 1 + deltaMonths);
    const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
    next.setUTCDate(Math.min(anchorDay ?? day, last));
  }
  return next.toISOString().slice(0, 10);
}

/** Step backwards by one cadence, preserving the original anchor day (used when reverting a deleted bill payment). */
export function previousOccurrence(date: string, cadence: BillCadence, anchorDay?: number) {
  const [year, month, day] = date.split("-").map(Number);
  const prev = new Date(Date.UTC(year, month - 1, day));
  if (cadence === "weekly") prev.setUTCDate(day - 7);
  else {
    prev.setUTCDate(1);
    const deltaMonths = cadence === "monthly" ? 1 : cadence === "quarterly" ? 3 : cadence === "semiannual" ? 6 : 12;
    prev.setUTCMonth(month - 1 - deltaMonths);
    const last = new Date(Date.UTC(prev.getUTCFullYear(), prev.getUTCMonth() + 1, 0)).getUTCDate();
    prev.setUTCDate(Math.min(anchorDay ?? day, last));
  }
  return prev.toISOString().slice(0, 10);
}

type ScheduledBill = { nextDate: string; cadence: string; amount: number; direction: string; anchorDay: number };

/** Include unpaid past dues and every scheduled payment through the cutoff. */
export function scheduledExpenses(bills: ScheduledBill[], through: string) {
  let total = 0;
  let count = 0;
  for (const bill of bills) {
    if (bill.direction === "income" || bill.nextDate > through) continue;
    if (bill.cadence === "weekly") {
      const occurrences = 1 + Math.floor((Date.parse(through) - Date.parse(bill.nextDate)) / 604_800_000);
      count += occurrences;
      total += occurrences * toPaisa(bill.amount);
      continue;
    }
    for (let date = bill.nextDate; date <= through;) {
      total += toPaisa(bill.amount);
      count++;
      const next = nextOccurrence(date, bill.cadence as BillCadence, bill.anchorDay);
      if (next <= date) break;
      date = next;
    }
  }
  return { count, total: fromPaisa(total) };
}

export function spendingInputs(rows: TransactionDto[], accounts: AccountDto[], bills: ScheduledBill[], today: string, payout: string) {
  const liquid = accountBalances(rows.filter((row) => row.date <= today), accounts)
    .filter((entry) => !/sperrkonto|blocked/i.test(entry.account));
  return {
    liquidBalance: roundMoney(liquid.reduce((sum, entry) => sum + entry.balance, 0)),
    billsDueBeforePayout: scheduledExpenses(bills, payout).total,
  };
}

/** Normalize any recurring bill cadence to its monthly equivalent amount. */
export function billMonthlyEquivalent(amount: number, cadence: string): number {
  if (cadence === "weekly") return (amount * 52) / 12;
  if (cadence === "quarterly") return amount / 3;
  if (cadence === "semiannual") return amount / 6;
  if (cadence === "yearly") return amount / 12;
  return amount;
}

/** Personal consumption: replace linked bank charges with your share and keep any unshared remainder.
 * Unlinked bank expenses remain visible; unmatched records need reconciliation.
 * Repayments linked to settlements never become income or new spending.
 */
export function personalSpending(rows: TransactionDto[], book: ShareBook): Money[] {
  const settlementTransactions = new Set(book.settlements.flatMap((payment) => payment.transaction ? [payment.transaction.id] : []));
  const byId = new Map(rows.map((row) => [row.id, row]));
  const linkedToExpenses = new Set<string>();
  const result: Money[] = [];
  const scopes = [{ self: book.self, expenses: book.expenses }, ...book.joinedGroups];
  for (const scope of scopes) {
    for (const expense of scope.expenses) {
      const linkedTransactions = expense.transactionIds.map((id) => byId.get(id)).filter((row) => row !== undefined);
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
              budgetMonths: transaction.budgetMonths ?? 1,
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

/** Shift a `"YYYY-MM"` key by `delta` calendar months. */
export function addMonthsToKey(monthKey: string, delta: number): string {
  const [y, m] = budgetMonthKey(monthKey).split("-").map(Number);
  const d = new Date(Date.UTC(y || 2026, (m || 1) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthDiff(startKey: string, targetKey: string): number {
  const [y1, m1] = budgetMonthKey(startKey).split("-").map(Number);
  const [y2, m2] = budgetMonthKey(targetKey).split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}

/** How much of an expense (or refund offset) counts toward `targetMonthKey`. */
export function expenseBudgetAllocationForMonth(
  row: { type: string; date: string; amount: number; budgetMonths?: number | null; source?: string | null },
  targetMonthKey: string,
): number {
  if (row.type === "income" && row.source === "refund") {
    return budgetMonthKey(row.date) === budgetMonthKey(targetMonthKey) ? -row.amount : 0;
  }
  if (row.type !== "expense") return 0;
  const months = Math.max(1, Math.min(24, Math.round(row.budgetMonths ?? 1)));
  const offset = monthDiff(budgetMonthKey(row.date), budgetMonthKey(targetMonthKey));
  if (offset < 0 || offset >= months) return 0;
  if (months === 1) return row.amount;
  const totalPaisa = toPaisa(row.amount);
  const base = Math.floor(totalPaisa / months);
  const remainder = totalPaisa - base * months;
  return fromPaisa(offset < remainder ? base + 1 : base);
}

/** Whether a budget starting at `budget.month` with `spanMonths` covers `targetMonthKey`. */
export function budgetCoversMonth(budget: { month: string; spanMonths?: number | null }, targetMonthKey: string): boolean {
  const span = Math.max(1, Math.min(12, Math.round(budget.spanMonths ?? 1)));
  const offset = monthDiff(budgetMonthKey(budget.month), budgetMonthKey(targetMonthKey));
  return offset >= 0 && offset < span;
}

/** Pick budgets covering `activeMonth` (`YYYY-MM`), or fall back to the latest configured month. */
export function activeBudgetsForMonth<T extends { month: string; category: string; spanMonths?: number | null }>(
  budgets: readonly T[],
  activeMonth: string,
): { monthKey: string; budgets: T[] } {
  const targetKey = budgetMonthKey(activeMonth);
  const covering = [...budgets]
    .filter((item) => budgetCoversMonth(item, targetKey))
    .sort((a, b) => budgetMonthKey(b.month).localeCompare(budgetMonthKey(a.month)));
  if (covering.length > 0) {
    const seen = new Set<string>();
    const deduped: T[] = [];
    for (const item of covering) {
      const cat = item.category.trim().toLowerCase();
      if (seen.has(cat)) continue;
      seen.add(cat);
      deduped.push(item);
    }
    return { monthKey: targetKey, budgets: deduped };
  }
  const latestKey = budgets.map((item) => budgetMonthKey(item.month)).sort().at(-1);
  if (!latestKey) return { monthKey: targetKey, budgets: [] };
  return { monthKey: latestKey, budgets: budgets.filter((item) => budgetMonthKey(item.month) === latestKey) };
}

/** Sum amortized expense spending per lowercase category across all dates inside `monthKey` (`YYYY-MM`), netting refunds. */
export function spentByCategoryForMonth(
  rows: readonly { type: string; category: string; date: string; amount: number; budgetMonths?: number | null; source?: string | null }[],
  monthKey: string,
): Map<string, number> {
  const targetKey = budgetMonthKey(monthKey);
  const totals = new Map<string, number>();
  for (const row of rows) {
    const slice = expenseBudgetAllocationForMonth(row, targetKey);
    if (slice !== 0) {
      const key = row.category.trim().toLowerCase();
      totals.set(key, roundMoney((totals.get(key) ?? 0) + slice));
    }
  }
  for (const [key, value] of totals) {
    if (value < 0) totals.set(key, 0);
  }
  return totals;
}

/** Normalized monthly limit for a budget: equal slice when spanning multiple months. */
export function budgetMonthlyLimit(budget: { amount: number; spanMonths?: number | null }): number {
  const span = Math.max(1, Math.min(12, Math.round(budget.spanMonths ?? 1)));
  return span === 1 ? budget.amount : roundMoney(budget.amount / span);
}

/** Amortized expense spend in `monthKey` (`YYYY-MM`) for a single category. */
export function budgetMonthlySpent(
  rows: readonly { type: string; category: string; date: string; amount: number; budgetMonths?: number | null }[],
  category: string,
  monthKey: string,
): number {
  return spentByCategoryForMonth(rows, monthKey).get(category.trim().toLowerCase()) ?? 0;
}

/** Total spending against a single budget (supporting multi-month spans, spread expenses, and refund offsets). */
export function spentForBudgetWindow(
  rows: readonly { type: string; category: string; date: string; amount: number; budgetMonths?: number | null; source?: string | null }[],
  budget: { category: string; month: string; spanMonths?: number | null },
): number {
  const startKey = budgetMonthKey(budget.month);
  const span = Math.max(1, Math.min(12, Math.round(budget.spanMonths ?? 1)));
  const targetCat = budget.category.trim().toLowerCase();
  let total = 0;
  for (const row of rows) {
    if (row.category.trim().toLowerCase() !== targetCat) continue;
    if (row.type !== "expense" && !(row.type === "income" && row.source === "refund")) continue;
    for (let i = 0; i < span; i += 1) {
      total = roundMoney(total + expenseBudgetAllocationForMonth(row, addMonthsToKey(startKey, i)));
    }
  }
  return Math.max(0, total);
}

export type RecurringBillStatus = "overdue" | "due_soon" | "upcoming" | "paid" | "scheduled";

export const RECURRING_NEARBY_DAYS = 7;

function utcDayDiff(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.slice(0, 10).split("-").map(Number);
  const [y2, m2, d2] = toIso.slice(0, 10).split("-").map(Number);
  const a = Date.UTC(y1 || 2026, (m1 || 1) - 1, d1 || 1);
  const b = Date.UTC(y2 || 2026, (m2 || 1) - 1, d2 || 1);
  return Math.round((b - a) / 86_400_000);
}

/**
 * Classify a recurring bill relative to `today`:
 * - Past due -> `"overdue"`
 * - Within `RECURRING_NEARBY_DAYS` (7 days) -> `"due_soon"`
 * - Paid/received (`version > 1`) and not yet nearby -> `"paid"`
 * - Later in the current month -> `"upcoming"`
 * - Future month (unpaid so far) -> `"scheduled"`
 */
export function classifyRecurringBill(
  bill: { nextDate: string; version?: number | null; direction?: string | null },
  today: string,
  nearbyDays = RECURRING_NEARBY_DAYS,
): { status: RecurringBillStatus; daysUntil: number; monthKey: string; isActionable: boolean } {
  const daysUntil = utcDayDiff(today, bill.nextDate);
  const monthKey = budgetMonthKey(bill.nextDate);
  const todayMonth = budgetMonthKey(today);
  if (daysUntil < 0) return { status: "overdue", daysUntil, monthKey, isActionable: true };
  if (daysUntil <= nearbyDays) return { status: "due_soon", daysUntil, monthKey, isActionable: true };
  if ((bill.version ?? 1) > 1) return { status: "paid", daysUntil, monthKey, isActionable: false };
  if (monthKey === todayMonth) return { status: "upcoming", daysUntil, monthKey, isActionable: false };
  return { status: "scheduled", daysUntil, monthKey, isActionable: false };
}

export type RecurringBillGroup<T> = {
  key: string;
  kind: "due" | "current_month" | "future_month";
  monthKey: string;
  items: { bill: T; state: ReturnType<typeof classifyRecurringBill> }[];
  expenseTotal: number;
  incomeTotal: number;
};

/** Group sorted recurring bills into "Due now & next 7 days", "Later this month", and per-month future buckets. */
export function groupRecurringBills<T extends { nextDate: string; amount: number; version?: number | null; direction?: string | null }>(
  bills: readonly T[],
  today: string,
  nearbyDays = RECURRING_NEARBY_DAYS,
): RecurringBillGroup<T>[] {
  const todayMonth = budgetMonthKey(today);
  const sorted = [...bills].sort((a, b) => a.nextDate.localeCompare(b.nextDate));
  const groups = new Map<string, RecurringBillGroup<T>>();

  const addTo = (key: string, kind: RecurringBillGroup<T>["kind"], monthKey: string, bill: T, state: ReturnType<typeof classifyRecurringBill>) => {
    let group = groups.get(key);
    if (!group) {
      group = { key, kind, monthKey, items: [], expenseTotal: 0, incomeTotal: 0 };
      groups.set(key, group);
    }
    group.items.push({ bill, state });
    if (bill.direction === "income") group.incomeTotal = roundMoney(group.incomeTotal + bill.amount);
    else group.expenseTotal = roundMoney(group.expenseTotal + bill.amount);
  };

  for (const bill of sorted) {
    const state = classifyRecurringBill(bill, today, nearbyDays);
    if (state.isActionable) {
      addTo("due", "due", todayMonth, bill, state);
    } else if (state.monthKey === todayMonth) {
      addTo(`current:${todayMonth}`, "current_month", todayMonth, bill, state);
    } else {
      addTo(`month:${state.monthKey}`, "future_month", state.monthKey, bill, state);
    }
  }

  return [...groups.values()];
}
