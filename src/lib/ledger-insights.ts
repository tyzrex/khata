import { addDays } from "@/lib/dashboard";
import { roundMoney } from "@/lib/money";
import type { TransactionDto } from "@/lib/types";

export function transactionContext(
  entry: TransactionDto,
  history: (Pick<TransactionDto, "id" | "merchant" | "date" | "source" | "amount" | "category"> & { type: string })[],
) {
  const purchase = entry.type === "expense";
  const cutoff = addDays(entry.date, -365);
  const earlier = history.filter((row) =>
    row.id !== entry.id && row.type === entry.type && row.source !== "refund" && row.date >= cutoff && row.date < entry.date);
  const merchant = entry.merchant.trim().toLowerCase();
  const matches = merchant ? earlier.filter((row) => row.merchant.trim().toLowerCase() === merchant) : [];
  const recent = matches.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const orderedAmounts = recent.map((row) => row.amount).sort((a, b) => a - b);
  const middle = Math.floor(orderedAmounts.length / 2);
  const typical = orderedAmounts.length
    ? roundMoney(orderedAmounts.length % 2 ? orderedAmounts[middle] : (orderedAmounts[middle - 1] + orderedAmounts[middle]) / 2)
    : null;
  const monthExpenses = purchase ? history.filter((row) =>
    row.type === "expense" && row.category === entry.category &&
    row.date.startsWith(entry.date.slice(0, 7)) && row.date <= entry.date && row.id !== entry.id) : [];
  const categoryTotal = purchase ? roundMoney(entry.amount + monthExpenses.reduce((sum, row) => sum + row.amount, 0)) : null;
  return {
    median: typical,
    merchantSample: recent.length,
    previousVisit: recent[0]?.date ?? null,
    categoryThroughDate: categoryTotal,
    categoryShare: categoryTotal ? entry.amount / categoryTotal : null,
  };
}
