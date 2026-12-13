import { addMonthsToKey, budgetMonthKey } from "@/lib/finance";
import { roundMoney } from "@/lib/money";

export type WorkDayType = "half" | "full" | "exempt";

export type StudentProfileDto = {
  sperrkontoProvider: string;
  sperrkontoBalance: number;
  sperrkontoMonthlyPayout: number;
  sperrkontoPayoutDay: number;
  visaRenewalDate: string | null;
  jobEmployer: string;
  jobHourlyRate: number;
  jobMonthlyCap: number;
  jobAnnualDayLimit: number;
};

export const DEFAULT_STUDENT_PROFILE: StudentProfileDto = {
  sperrkontoProvider: "Expatrio",
  sperrkontoBalance: 0,
  sperrkontoMonthlyPayout: 992,
  sperrkontoPayoutDay: 1,
  visaRenewalDate: null,
  jobEmployer: "",
  jobHourlyRate: 13.9,
  jobMonthlyCap: 556,
  jobAnnualDayLimit: 140,
};

export type SinkingFundPreset = {
  id: string;
  name: string;
  targetAmount: number;
  cadenceMonths: number;
  note: string;
};

export const SINKING_FUND_PRESETS: SinkingFundPreset[] = [
  {
    id: "semesterbeitrag",
    name: "TU Ilmenau Semesterbeitrag",
    targetAmount: 165,
    cadenceMonths: 6,
    note: "Winter & Summer semester re-registration fee",
  },
  {
    id: "gez",
    name: "Rundfunkbeitrag / GEZ",
    targetAmount: 55.08,
    cadenceMonths: 3,
    note: "Quarterly ARD/ZDF fee (adjust if split with WG)",
  },
  {
    id: "nebenkosten",
    name: "Nebenkosten Nachzahlung",
    targetAmount: 240,
    cadenceMonths: 12,
    note: "Annual heating & water settlement buffer",
  },
  {
    id: "visa",
    name: "Visa / Aufenthaltstitel",
    targetAmount: 100,
    cadenceMonths: 12,
    note: "Ausländerbehörde renewal & biometric photo",
  },
  {
    id: "flight",
    name: "Flight home",
    targetAmount: 850,
    cadenceMonths: 12,
    note: "Annual trip home savings",
  },
];

function parseUtcDay(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const ms = parseUtcDay(toIso).getTime() - parseUtcDay(fromIso).getTime();
  return Math.round(ms / 86_400_000);
}

/** Next calendar payout date on `payoutDay` that is on or after `today`. */
export function nextPayoutDateFrom(today: string, payoutDay: number): string {
  const safeDay = Math.max(1, Math.min(31, Math.round(payoutDay || 1)));
  const [year, month, day] = today.slice(0, 10).split("-").map(Number);
  const clamp = (y: number, m: number) => {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return `${y}-${String(m).padStart(2, "0")}-${String(Math.min(safeDay, last)).padStart(2, "0")}`;
  };
  const thisMonthDate = clamp(year, month);
  if (day <= Number(thisMonthDate.slice(8))) return thisMonthDate;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  return clamp(nextYear, nextMonth);
}

export function computeSperrkontoRunway(input: {
  balance: number;
  monthlyPayout: number;
  payoutDay: number;
  today: string;
}) {
  const balance = Math.max(0, roundMoney(input.balance));
  const monthlyPayout = Math.max(0, roundMoney(input.monthlyPayout));
  const exactMonths = monthlyPayout > 0 ? roundMoney(balance / monthlyPayout) : 0;
  const fullMonths = monthlyPayout > 0 ? Math.floor(balance / monthlyPayout) : 0;
  const nextPayoutDate = nextPayoutDateFrom(input.today, input.payoutDay);
  const daysUntilNextPayout = Math.max(0, diffDaysIso(input.today, nextPayoutDate));
  const exhaustionMonth =
    balance > 0 && monthlyPayout > 0
      ? addMonthsToKey(budgetMonthKey(nextPayoutDate), Math.max(0, Math.ceil(balance / monthlyPayout) - 1))
      : null;
  return {
    balance,
    monthlyPayout,
    exactMonths,
    fullMonths,
    nextPayoutDate,
    daysUntilNextPayout,
    exhaustionMonth,
  };
}

export function computeSafeToSpend(input: {
  liquidBalance: number;
  billsDueBeforePayout: number;
  monthlySinkingReserve: number;
  openDebtsYouOwe: number;
}) {
  const reserved = roundMoney(
    Math.max(0, input.billsDueBeforePayout) +
      Math.max(0, input.monthlySinkingReserve) +
      Math.max(0, input.openDebtsYouOwe),
  );
  const safeToSpend = roundMoney(input.liquidBalance - reserved);
  return {
    liquidBalance: roundMoney(input.liquidBalance),
    reserved,
    safeToSpend,
  };
}

export function computeSinkingFundPace(
  fund: { targetAmount: number; savedAmount: number; dueDate: string },
  today: string,
) {
  const target = Math.max(0, roundMoney(fund.targetAmount));
  const saved = Math.max(0, roundMoney(fund.savedAmount));
  const remaining = Math.max(0, roundMoney(target - saved));
  const daysUntilDue = diffDaysIso(today, fund.dueDate);
  const [y1, m1] = budgetMonthKey(today).split("-").map(Number);
  const [y2, m2] = budgetMonthKey(fund.dueDate).split("-").map(Number);
  const rawMonths = (y2 - y1) * 12 + (m2 - m1);
  const monthsUntilDue = Math.max(1, rawMonths + (daysUntilDue > 0 && rawMonths === 0 ? 1 : 0));
  const monthlySetAside = remaining > 0 ? roundMoney(remaining / monthsUntilDue) : 0;
  const progress = target > 0 ? Math.min(1, saved / target) : 0;
  return {
    remaining,
    daysUntilDue,
    monthsUntilDue,
    monthlySetAside,
    progress,
    funded: remaining <= 0.005,
  };
}

/** Suggest §16b AufenthG day weight from shift hours (<= 4h -> half day, > 4h -> full day). */
export function suggestWorkDayType(hours: number): "half" | "full" {
  return hours <= 4 ? "half" : "full";
}

export function workDayWeight(dayType: string): number {
  if (dayType === "full") return 1;
  if (dayType === "half") return 0.5;
  return 0;
}

export function computeJobSummary(input: {
  shifts: readonly {
    date: string;
    hours: number;
    grossAmount: number;
    dayType: string;
    loggedTransactionId?: string | null;
  }[];
  year: string;
  monthKey: string;
  monthlyCap: number;
  annualDayLimit: number;
}) {
  let yearHours = 0;
  let yearGross = 0;
  let fullDaysUsed = 0;
  let fullShiftCount = 0;
  let halfShiftCount = 0;
  let exemptShiftCount = 0;
  let exemptHours = 0;

  let monthHours = 0;
  let monthGross = 0;
  let monthUnloggedGross = 0;
  let monthShiftCount = 0;

  for (const shift of input.shifts) {
    if (shift.date.startsWith(input.year)) {
      yearHours = roundMoney(yearHours + shift.hours);
      yearGross = roundMoney(yearGross + shift.grossAmount);
      const w = workDayWeight(shift.dayType);
      fullDaysUsed = roundMoney(fullDaysUsed + w);
      if (shift.dayType === "full") fullShiftCount += 1;
      else if (shift.dayType === "half") halfShiftCount += 1;
      else {
        exemptShiftCount += 1;
        exemptHours = roundMoney(exemptHours + shift.hours);
      }
    }
    if (shift.date.startsWith(input.monthKey)) {
      monthHours = roundMoney(monthHours + shift.hours);
      monthGross = roundMoney(monthGross + shift.grossAmount);
      monthShiftCount += 1;
      if (!shift.loggedTransactionId) {
        monthUnloggedGross = roundMoney(monthUnloggedGross + shift.grossAmount);
      }
    }
  }

  const annualLimit = Math.max(1, Math.round(input.annualDayLimit || 140));
  const halfDaysUsed = Math.round(fullDaysUsed * 2);
  const remainingFullDays = Math.max(0, roundMoney(annualLimit - fullDaysUsed));
  const remainingHalfDays = Math.max(0, Math.round(remainingFullDays * 2));
  const cap = Math.max(0, roundMoney(input.monthlyCap));
  const remainingMonthlyCap = cap > 0 ? roundMoney(cap - monthGross) : 0;

  return {
    yearHours,
    yearGross,
    fullDaysUsed,
    halfDaysUsed,
    annualLimit,
    remainingFullDays,
    remainingHalfDays,
    fullShiftCount,
    halfShiftCount,
    exemptShiftCount,
    exemptHours,
    monthHours,
    monthGross,
    monthUnloggedGross,
    monthShiftCount,
    monthlyCap: cap,
    remainingMonthlyCap,
    overMonthlyCap: cap > 0 && monthGross > cap,
    nearMonthlyCap: cap > 0 && monthGross >= cap * 0.85,
  };
}
