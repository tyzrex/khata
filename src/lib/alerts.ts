import type { FinanceData } from "@/db/finance";
import type { ShareBook } from "@/db/shares";
import { addDays } from "@/lib/dashboard";
import { activeBudgetsForMonth, classifyRecurringBill, personalSpending, spentForBudgetWindow } from "@/lib/finance";
import { roundMoney } from "@/lib/money";
import { computeJobSummary, computeSperrkontoRunway, DEFAULT_STUDENT_PROFILE, type StudentProfileDto } from "@/lib/student-planner";
import type { TransactionDto } from "@/lib/types";

export type AlertSeverity = "critical" | "warning" | "info";
export type AlertKind = "budget" | "bill" | "job" | "sperrkonto";

export type SmartAlert = {
  id: string;
  severity: AlertSeverity;
  kind: AlertKind;
  title: string;
  detail: string;
  href: string;
  actionLabel: string;
};

export type WeeklyDigest = {
  thisWeekTotal: number;
  avgWeeklyTotal: number;
  totalDelta: number;
  totalDeltaPct: number | null;
  thisWeekGroceries: number;
  avgWeeklyGroceries: number;
  groceryDelta: number;
  groceryDeltaPct: number | null;
  hasBaseline: boolean;
  txCountThisWeek: number;
};

const GROCERY_STORE_RE = /\b(netto|kaufland|aldi|lidl|rewe|edeka|penny|norma|alnatura|tegut|globus|go asia|dookan|asia markt|supermarkt)\b/i;

function isGroceryTx(tx: TransactionDto): boolean {
  if (tx.type !== "expense") return false;
  return /grocer|lebensmittel/i.test(tx.category) || GROCERY_STORE_RE.test(tx.merchant);
}

const SEVERITY_RANK: Record<AlertSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

export function computeSmartAlerts(input: {
  transactions: readonly TransactionDto[];
  budgets: FinanceData["budgets"];
  bills: FinanceData["bills"];
  studentProfile?: StudentProfileDto | null;
  shifts?: FinanceData["workShifts"];
  book?: ShareBook | null;
  today: string;
  formatAmount?: (amount: number) => string;
}): { alerts: SmartAlert[]; weeklyDigest: WeeklyDigest } {
  const { transactions, budgets, bills, today } = input;
  const studentProfile = input.studentProfile ?? DEFAULT_STUDENT_PROFILE;
  const shifts = input.shifts ?? [];
  const formatAmount = input.formatAmount ?? ((n: number) => `${roundMoney(n).toFixed(2)} €`);
  const alerts: SmartAlert[] = [];

  // 1. Budgets (>= 80% warning, >= 100% critical)
  const monthPrefix = today.slice(0, 7);
  const monthKey = `${monthPrefix}-01`;
  const personal = input.book ? personalSpending([...transactions], input.book) : [...transactions];
  const { budgets: activeBudgets } = activeBudgetsForMonth(budgets, monthKey);

  for (const budget of activeBudgets) {
    const limit = budget.amount;
    if (limit <= 0) continue;
    const spent = spentForBudgetWindow(personal, budget);
    const pct = Math.round((spent / limit) * 100);
    const periodWord = (budget.spanMonths ?? 1) > 1 ? `this ${budget.spanMonths}-month period` : "this month";
    if (spent >= limit) {
      alerts.push({
        id: `budget-over:${budget.id}`,
        severity: "critical",
        kind: "budget",
        title: `${budget.category} budget reached (${pct}%)`,
        detail: `${formatAmount(spent)} spent of ${formatAmount(limit)} ${periodWord}.`,
        href: "/finance",
        actionLabel: "Review budgets",
      });
    } else if (spent >= limit * 0.8) {
      alerts.push({
        id: `budget-near:${budget.id}`,
        severity: "warning",
        kind: "budget",
        title: `${budget.category} budget at ${pct}%`,
        detail: `${formatAmount(roundMoney(limit - spent))} left of ${formatAmount(limit)} ${periodWord}.`,
        href: "/finance",
        actionLabel: "Open budgets",
      });
    }
  }

  // 2. Recurring bills (overdue or due in <= 2 days)
  for (const bill of bills) {
    if (bill.direction === "income") continue;
    const state = classifyRecurringBill(bill, today);
    if (state.status === "overdue") {
      alerts.push({
        id: `bill-overdue:${bill.id}`,
        severity: "critical",
        kind: "bill",
        title: `${bill.description} is overdue`,
        detail: `${formatAmount(bill.amount)} was due ${Math.abs(state.daysUntil)} ${Math.abs(state.daysUntil) === 1 ? "day" : "days"} ago (${bill.nextDate}).`,
        href: "/finance",
        actionLabel: "Pay bill",
      });
    } else if (state.daysUntil >= 0 && state.daysUntil <= 2) {
      const when = state.daysUntil === 0 ? "today" : state.daysUntil === 1 ? "tomorrow" : "in 2 days";
      alerts.push({
        id: `bill-soon:${bill.id}`,
        severity: "warning",
        kind: "bill",
        title: `${bill.description} due ${when}`,
        detail: `${formatAmount(bill.amount)} scheduled on ${bill.nextDate}.`,
        href: "/finance",
        actionLabel: "View bills",
      });
    }
  }

  // 3. Minijob / student job monthly cap & annual 140-day cap
  if (shifts.length > 0 && studentProfile.jobMonthlyCap > 0) {
    const job = computeJobSummary({
      shifts,
      year: today.slice(0, 4),
      monthKey: monthPrefix,
      monthlyCap: studentProfile.jobMonthlyCap,
      annualDayLimit: studentProfile.jobAnnualDayLimit,
    });
    if (job.overMonthlyCap) {
      alerts.push({
        id: `job-over:${monthPrefix}`,
        severity: "critical",
        kind: "job",
        title: "Over monthly Minijob cap",
        detail: `${formatAmount(job.monthGross)} logged vs ${formatAmount(job.monthlyCap)} cap (${job.monthHours} h).`,
        href: "/finance",
        actionLabel: "Job tracker",
      });
    } else if (job.nearMonthlyCap) {
      const pct = Math.round((job.monthGross / job.monthlyCap) * 100);
      alerts.push({
        id: `job-near:${monthPrefix}`,
        severity: "warning",
        kind: "job",
        title: `Minijob cap at ${pct}%`,
        detail: `${formatAmount(Math.max(0, job.remainingMonthlyCap))} room left this month (${job.monthHours} h logged).`,
        href: "/finance",
        actionLabel: "Job tracker",
      });
    }
    if (job.remainingFullDays <= 14) {
      alerts.push({
        id: `job-days:${today.slice(0, 4)}`,
        severity: job.remainingFullDays <= 5 ? "critical" : "warning",
        kind: "job",
        title: `${job.remainingFullDays} student work days left this year`,
        detail: `${job.fullDaysUsed} of ${job.annualLimit} full days used in ${today.slice(0, 4)}.`,
        href: "/finance",
        actionLabel: "Job tracker",
      });
    }
  }

  // 4. Sperrkonto low runway or imminent payout
  if (studentProfile.sperrkontoBalance > 0 && studentProfile.sperrkontoMonthlyPayout > 0) {
    const runway = computeSperrkontoRunway({
      balance: studentProfile.sperrkontoBalance,
      monthlyPayout: studentProfile.sperrkontoMonthlyPayout,
      payoutDay: studentProfile.sperrkontoPayoutDay,
      today,
    });
    if (runway.exactMonths <= 2) {
      alerts.push({
        id: `sperrkonto-low:${monthPrefix}`,
        severity: "critical",
        kind: "sperrkonto",
        title: `Sperrkonto runway low (${runway.exactMonths.toFixed(1)} mo)`,
        detail: `${formatAmount(runway.balance)} left at ${formatAmount(runway.monthlyPayout)}/mo.`,
        href: "/finance",
        actionLabel: "Student planner",
      });
    } else if (runway.daysUntilNextPayout <= 3) {
      const when =
        runway.daysUntilNextPayout === 0
          ? "today"
          : runway.daysUntilNextPayout === 1
            ? "tomorrow"
            : `in ${runway.daysUntilNextPayout} days`;
      alerts.push({
        id: `sperrkonto-payout:${runway.nextPayoutDate}`,
        severity: "info",
        kind: "sperrkonto",
        title: `Sperrkonto payout expected ${when}`,
        detail: `${formatAmount(runway.monthlyPayout)} from ${studentProfile.sperrkontoProvider} on ${runway.nextPayoutDate}.`,
        href: "/finance",
        actionLabel: "Record payout",
      });
    }
  }

  alerts.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);

  // 5. Weekly digest: last 7 days vs prior 4 weeks average
  const thisWeekStart = addDays(today, -6);
  const baselineStart = addDays(today, -34);
  const baselineEnd = addDays(today, -7);

  let thisWeekTotal = 0;
  let thisWeekGroceries = 0;
  let txCountThisWeek = 0;
  let baselineTotal = 0;
  let baselineGroceries = 0;

  for (const tx of transactions) {
    if (tx.type !== "expense") continue;
    if (tx.date >= thisWeekStart && tx.date <= today) {
      thisWeekTotal = roundMoney(thisWeekTotal + tx.amount);
      txCountThisWeek += 1;
      if (isGroceryTx(tx)) {
        thisWeekGroceries = roundMoney(thisWeekGroceries + tx.amount);
      }
    } else if (tx.date >= baselineStart && tx.date <= baselineEnd) {
      baselineTotal = roundMoney(baselineTotal + tx.amount);
      if (isGroceryTx(tx)) {
        baselineGroceries = roundMoney(baselineGroceries + tx.amount);
      }
    }
  }

  const avgWeeklyTotal = roundMoney(baselineTotal / 4);
  const avgWeeklyGroceries = roundMoney(baselineGroceries / 4);
  const totalDelta = roundMoney(thisWeekTotal - avgWeeklyTotal);
  const groceryDelta = roundMoney(thisWeekGroceries - avgWeeklyGroceries);

  return {
    alerts,
    weeklyDigest: {
      thisWeekTotal,
      avgWeeklyTotal,
      totalDelta,
      totalDeltaPct: avgWeeklyTotal > 0 ? Math.round((totalDelta / avgWeeklyTotal) * 100) : null,
      thisWeekGroceries,
      avgWeeklyGroceries,
      groceryDelta,
      groceryDeltaPct: avgWeeklyGroceries > 0 ? Math.round((groceryDelta / avgWeeklyGroceries) * 100) : null,
      hasBaseline: baselineTotal > 0,
      txCountThisWeek,
    },
  };
}
