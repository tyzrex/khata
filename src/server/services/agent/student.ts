import { listAccounts } from "@/db/accounts";
import { getBookPreferences } from "@/db/book-preferences";
import { readFinance, writeFinance } from "@/db/finance";
import { listTransactions, refundTransaction } from "@/db/ledger";
import { getShareBook } from "@/db/shares";
import { accountBalances } from "@/lib/dashboard";
import { formatMoney } from "@/lib/format";
import { roundMoney } from "@/lib/money";
import { todayInTimezone } from "@/lib/period";
import {
  computeJobSummary,
  computeSafeToSpend,
  computeSinkingFundPace,
  computeSperrkontoRunway,
  suggestWorkDayType,
  type WorkDayType,
} from "@/lib/student-planner";
import { resolveDate } from "@/server/agent/match";
import { NotFoundError, ValidationError } from "@/server/errors";

export async function refundEntry(
  userId: string,
  id: string,
  input: { amount?: number; date?: string; account?: string; note?: string },
) {
  const prefs = await getBookPreferences(userId);
  const today = todayInTimezone(prefs.timezone);
  const rawResolved = input.date ? resolveDate(input.date, today) : today;
  const resolvedDate = typeof rawResolved === "string" ? rawResolved : today;
  const result = await refundTransaction(userId, id, {
    amount: input.amount,
    date: resolvedDate,
    account: input.account,
    note: input.note,
  });
  if (result === "not_found") throw new NotFoundError("No transaction with that ID.");
  if (result === "not_expense") throw new ValidationError("Only expense transactions can be refunded.");
  if (result === "exceeds_original") throw new ValidationError("Refund amount cannot exceed the original expense.");

  const formatted = formatMoney(result.foreignAmount ?? result.amount, {
    currency: result.currency,
    locale: prefs.locale,
  });
  return {
    data: { refund: result },
    message: `Recorded a refund of ${formatted} to ${result.account} (${result.merchant}) on ${result.date}.`,
  };
}

export async function studentStatusView(userId: string) {
  const [prefs, finance, accounts, transactions, book] = await Promise.all([
    getBookPreferences(userId),
    readFinance(userId),
    listAccounts(userId),
    listTransactions(userId),
    getShareBook(userId),
  ]);
  const today = todayInTimezone(prefs.timezone);
  const profile = finance.studentProfile;
  const runway = computeSperrkontoRunway({
    balance: profile.sperrkontoBalance,
    monthlyPayout: profile.sperrkontoMonthlyPayout,
    payoutDay: profile.sperrkontoPayoutDay,
    today,
  });
  const fundDetails = finance.sinkingFunds.map((fund) => ({
    ...fund,
    ...computeSinkingFundPace(fund, today),
  }));
  const monthlySinkingReserve = roundMoney(fundDetails.reduce((s, f) => s + f.monthlySetAside, 0));
  const balances = accountBalances(transactions, accounts);
  const liquidBalance = roundMoney(
    balances.filter((a) => !/sperrkonto|blocked/i.test(a.account)).reduce((s, a) => s + a.balance, 0),
  );
  const billsDueBeforePayout = roundMoney(
    finance.bills
      .filter((b) => b.direction !== "income" && b.nextDate <= runway.nextPayoutDate)
      .reduce((s, b) => s + b.amount, 0),
  );
  const openDebtsYouOwe = roundMoney(
    book.overall.youOwe.reduce((s, d) => s + d.amount, 0) +
      book.joinedGroups.reduce((s, g) => s + g.balances.youOwe.reduce((gs, d) => gs + d.amount, 0), 0),
  );
  const safe = computeSafeToSpend({
    liquidBalance,
    billsDueBeforePayout,
    monthlySinkingReserve,
    openDebtsYouOwe,
  });
  const job = computeJobSummary({
    shifts: finance.workShifts,
    year: today.slice(0, 4),
    monthKey: today.slice(0, 7),
    monthlyCap: profile.jobMonthlyCap,
    annualDayLimit: profile.jobAnnualDayLimit,
  });

  const money = (n: number) => formatMoney(n, { currency: prefs.currency, locale: prefs.locale });
  const parts = [
    `Safe to spend now: ${money(safe.safeToSpend)} (${money(safe.liquidBalance)} liquid minus ${money(safe.reserved)} reserved).`,
    runway.balance > 0
      ? `Sperrkonto (${profile.sperrkontoProvider}): ${money(runway.balance)} left (${runway.exactMonths} months at ${money(runway.monthlyPayout)}/mo, next payout ${runway.nextPayoutDate}).`
      : "Sperrkonto balance is not configured yet.",
    `Student job (${today.slice(0, 4)}): ${job.fullDaysUsed}/${job.annualLimit} full days used, ${money(job.monthGross)} earned this month (${job.monthHours}h).`,
  ];

  return {
    data: {
      today,
      currency: prefs.currency,
      sperrkonto: { provider: profile.sperrkontoProvider, visaRenewalDate: profile.visaRenewalDate, ...runway },
      safeToSpend: { ...safe, billsDueBeforePayout, monthlySinkingReserve, openDebtsYouOwe },
      sinkingFunds: fundDetails,
      job,
    },
    message: parts.join(" "),
  };
}

export async function logWorkShiftEntry(
  userId: string,
  input: {
    date?: string;
    employer?: string;
    hours: number;
    hourlyRate?: number;
    dayType?: WorkDayType;
    note?: string;
    logToLedger?: boolean;
    account?: string;
    category?: string;
  },
) {
  const [prefs, finance, accounts] = await Promise.all([
    getBookPreferences(userId),
    readFinance(userId),
    listAccounts(userId),
  ]);
  const today = todayInTimezone(prefs.timezone);
  const rawShiftDate = input.date ? resolveDate(input.date, today) : today;
  const shiftDate = typeof rawShiftDate === "string" ? rawShiftDate : today;
  const employer = input.employer?.trim() || finance.studentProfile.jobEmployer || "Student job";
  const hourlyRate = input.hourlyRate ?? finance.studentProfile.jobHourlyRate ?? 13.9;
  const dayType: WorkDayType = input.dayType ?? suggestWorkDayType(input.hours);
  const targetAccount = input.logToLedger
    ? (accounts.find((a) => a.name.toLowerCase() === (input.account ?? "").trim().toLowerCase())?.name ?? accounts[0]?.name)
    : undefined;

  await writeFinance(userId, {
    action: "addWorkShift",
    date: shiftDate,
    employer,
    hours: input.hours,
    hourlyRate,
    dayType,
    note: input.note?.trim() ?? "",
    logToLedger: Boolean(input.logToLedger && targetAccount),
    ...(targetAccount ? { account: targetAccount, category: input.category?.trim() || "Salary" } : {}),
  });

  const updated = await readFinance(userId);
  const shift = updated.workShifts[0];
  const job = computeJobSummary({
    shifts: updated.workShifts,
    year: shiftDate.slice(0, 4),
    monthKey: shiftDate.slice(0, 7),
    monthlyCap: updated.studentProfile.jobMonthlyCap,
    annualDayLimit: updated.studentProfile.jobAnnualDayLimit,
  });
  const money = (n: number) => formatMoney(n, { currency: prefs.currency, locale: prefs.locale });

  return {
    data: { shift, job },
    message: `Logged ${input.hours}h at ${employer} (${money(roundMoney(input.hours * hourlyRate))}, ${dayType}) on ${shiftDate}. Visa work days in ${shiftDate.slice(0, 4)}: ${job.fullDaysUsed}/${job.annualLimit}.`,
  };
}
