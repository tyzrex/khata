import { rankBankMatches, merchantKey } from "@/lib/bank-matching";
import { addDays, computeAccountSummaries } from "@/lib/dashboard";
import { duplicateCandidates, scheduledExpenses } from "@/lib/finance";
import { roundMoney } from "@/lib/money";
import { computeSafeToSpend, computeSinkingFundPace, nextPayoutDateFrom } from "@/lib/student-planner";
import type { AccountDto, TransactionDto } from "@/lib/types";
import type { FinanceData } from "@/db/finance";

type DailyBill = Pick<FinanceData["bills"][number], "id" | "description" | "amount" | "direction" | "nextDate" | "cadence" | "anchorDay">;

export function dailyAvailability(input: {
  rows: TransactionDto[];
  accounts: AccountDto[];
  bills: DailyBill[];
  funds: FinanceData["sinkingFunds"];
  profile: FinanceData["studentProfile"];
  openDebts: number;
  today: string;
  currency: string;
  rates: Record<string, number>;
}) {
  const { rows, accounts, bills, funds, profile, today, currency, rates } = input;
  const balances = computeAccountSummaries(rows.filter((row) => row.date <= today), accounts, currency, rates)
    .filter(({ account }) => !/sperrkonto|blocked/i.test(account));
  const missingRates = balances.filter((item) => item.isForeign && item.rateToBase == null && item.nativeBalance !== 0);
  const calculatedBalances = balances.filter((item) => !missingRates.includes(item));
  const liquidBalance = roundMoney(calculatedBalances.reduce((sum, item) => sum + item.expectedBaseBalance, 0));
  const income = bills.filter((bill) => bill.direction === "income" && bill.nextDate >= today)
    .sort((a, b) => a.nextDate.localeCompare(b.nextDate))[0];
  const blockedPayout = profile.sperrkontoBalance > 0 && profile.sperrkontoMonthlyPayout > 0
    ? nextPayoutDateFrom(today, profile.sperrkontoPayoutDay)
    : null;
  const payday = blockedPayout && (!income || blockedPayout < income.nextDate)
    ? { date: blockedPayout, name: "Blocked account payout" }
    : income ? { date: income.nextDate, name: income.description } : null;
  const through = payday?.date ?? addDays(today, 30);
  const due = scheduledExpenses(bills, through);
  const monthlySinkingReserve = roundMoney(funds.reduce((sum, fund) => sum + computeSinkingFundPace(fund, today).monthlySetAside, 0));
  const lastBankDates = new Map<string, string>();
  const knownActivity = new Set<string>();
  for (const row of rows) {
    if (row.date > today) continue;
    knownActivity.add(row.account);
    if (!row.bankBookedDate && row.source !== "csv" && !row.reconciledAt) continue;
    const date = row.bankBookedDate ?? row.date;
    const previous = lastBankDates.get(row.account);
    if (!previous || date > previous) lastBankDates.set(row.account, date);
  }
  const thirtyDaysAgo = addDays(today, -30);
  const stale = accounts.filter(({ name }) => knownActivity.has(name) && !/^(?:cash|bargeld)$|sperrkonto|blocked/i.test(name))
    .filter(({ name }) => (lastBankDates.get(name) ?? "") < thirtyDaysAgo)
    .map(({ name }) => ({ name, lastDate: lastBankDates.get(name) ?? null }));

  return {
    ...computeSafeToSpend({
      liquidBalance, billsDueBeforePayout: due.total, monthlySinkingReserve, openDebtsYouOwe: input.openDebts,
    }),
    payday, through, due, monthlySinkingReserve, stale,
    missingRates: missingRates.map(({ account }) => account),
  };
}

export function reviewLedger(rows: TransactionDto[], bills: DailyBill[], today: string) {
  const posted = rows.filter((row) => row.date <= today);
  const recent = addDays(today, -90);
  const freshRows = posted.filter((row) => row.date >= recent);
  const duplicates = duplicateCandidates(freshRows);
  const bank = freshRows.filter((row) => row.source === "csv" && !row.reconciledAt)
    .map((row) => ({ row, candidate: rankBankMatches({ ...row, amount: row.foreignAmount ?? row.amount }, freshRows)[0] }));

  const histories = new Map<string, TransactionDto[]>();
  for (const row of posted) {
    const name = merchantKey(row.merchant);
    if (!name || row.type !== "expense" || row.date < addDays(today, -150)) continue;
    const key = JSON.stringify([name, row.currency, row.account]);
    const history = histories.get(key) ?? [];
    history.push(row);
    histories.set(key, history);
  }
  const recurringChanges: { row: TransactionDto; previous: number; current: number }[] = [];
  for (const history of histories.values()) {
    const [row, last, before] = history.sort((a, b) => b.date.localeCompare(a.date));
    if (!row || !last || !before || row.date < addDays(today, -30)) continue;
    const periodic = (later: string, earlier: string) => later >= addDays(earlier, 23) && later <= addDays(earlier, 38);
    if (!periodic(row.date, last.date) || !periodic(last.date, before.date)) continue;
    const previous = last.foreignAmount ?? last.amount;
    const baseline = before.foreignAmount ?? before.amount;
    const current = row.foreignAmount ?? row.amount;
    if (Math.abs(previous - baseline) <= previous * 0.05 && Math.abs(current - previous) >= previous * 0.1) {
      recurringChanges.push({ row, previous, current });
    }
  }

  return {
    bank,
    duplicates: freshRows.filter((row) => duplicates.has(row.id)),
    recurringChanges,
    upcoming: bills.filter((bill) => bill.direction !== "income" && bill.nextDate <= addDays(today, 7))
      .sort((a, b) => a.nextDate.localeCompare(b.nextDate)),
  };
}
