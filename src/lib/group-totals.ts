import { memberLines, totalsFor, type Expense, type MemberLine, type Person, type Settlement } from "@/components/splits/ledger-math";
import { toPaisa } from "@/lib/money";
import { fromPaisa } from "@/lib/split";

export type CategoryTotal = {
  category: string;
  spend: number;
  yourShare: number;
  count: number;
  pct: number;
};

export type GroupTotalsSummary = {
  spend: number;
  yourShare: number;
  youPaid: number;
  expenseCount: number;
  memberLines: MemberLine[];
  categories: CategoryTotal[];
};

/** Return the distinct YYYY-MM months present in a list of expenses, newest first. */
export function expenseMonths(expenses: Pick<Expense, "date">[]): string[] {
  const months = new Set<string>();
  for (const expense of expenses) {
    if (expense.date.length >= 7) months.add(expense.date.slice(0, 7));
  }
  return [...months].sort((a, b) => b.localeCompare(a));
}

export function previousMonthKey(today: string): string {
  const [y, m] = today.slice(0, 7).split("-").map(Number);
  if (!y || !m) return today.slice(0, 7);
  if (m === 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, "0")}`;
}

export function filterExpensesByMonth(expenses: Expense[], month: string): Expense[] {
  if (month === "all") return expenses;
  return expenses.filter((expense) => expense.date.startsWith(month));
}

export function filterSettlementsByMonth(settlements: Settlement[], month: string): Settlement[] {
  if (month === "all") return settlements;
  return settlements.filter((settlement) => settlement.date.startsWith(month));
}

/**
 * Group totals for a chosen month (or all time), including member paid/share bars
 * and spending by category.
 */
export function computeGroupTotals(input: {
  members: Person[];
  expenses: Expense[];
  settlements: Settlement[];
  selfId: string;
  month: string;
}): GroupTotalsSummary {
  const scopedExpenses = filterExpensesByMonth(input.expenses, input.month);
  const scopedSettlements = filterSettlementsByMonth(input.settlements, input.month);
  const totals = totalsFor(scopedExpenses, input.selfId);
  const lines = memberLines(input.members, scopedExpenses, scopedSettlements)
    .filter((line) => line.paid > 0 || line.share > 0)
    .sort((a, b) => b.share - a.share || b.paid - a.paid);

  const byCategory = new Map<string, { spendPaisa: number; sharePaisa: number; count: number }>();
  let totalSpendPaisa = 0;
  for (const expense of scopedExpenses) {
    const label = expense.category?.trim() || "Other";
    const spendPaisa = toPaisa(expense.amount);
    const sharePaisa = toPaisa(expense.splits.find((split) => split.personId === input.selfId)?.amount ?? 0);
    totalSpendPaisa += spendPaisa;
    const entry = byCategory.get(label) ?? { spendPaisa: 0, sharePaisa: 0, count: 0 };
    entry.spendPaisa += spendPaisa;
    entry.sharePaisa += sharePaisa;
    entry.count += 1;
    byCategory.set(label, entry);
  }

  const categories: CategoryTotal[] = [...byCategory.entries()]
    .map(([category, stats]) => ({
      category,
      spend: fromPaisa(stats.spendPaisa),
      yourShare: fromPaisa(stats.sharePaisa),
      count: stats.count,
      pct: totalSpendPaisa > 0 ? Math.round((stats.spendPaisa / totalSpendPaisa) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.spend - a.spend || a.category.localeCompare(b.category));

  return {
    spend: totals.spend,
    yourShare: totals.yourShare,
    youPaid: totals.youPaid,
    expenseCount: scopedExpenses.length,
    memberLines: lines,
    categories,
  };
}
