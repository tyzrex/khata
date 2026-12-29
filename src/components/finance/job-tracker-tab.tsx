"use client";

import { useState, type FormEvent } from "react";
import { AlertTriangle, Briefcase, CheckCircle2, Clock, Plus, Trash2, Wallet } from "lucide-react";
import { DatePicker } from "@/components/date-picker";
import { useDateFormat, useDateStyle } from "@/components/use-date-style";
import { useMoneyFormat } from "@/components/use-money-format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatMonthYear } from "@/lib/format";
import { roundMoney } from "@/lib/money";
import { computeJobSummary, suggestWorkDayType, type StudentProfileDto, type WorkDayType } from "@/lib/student-planner";
import type { FinanceData } from "@/db/finance";
import type { FinanceAction } from "@/lib/finance-schemas";
import { cn } from "cn";

const DAY_TYPE_OPTIONS: { value: WorkDayType; label: string; hint: string }[] = [
  { value: "half", label: "Half day (≤4h · 0.5d)", hint: "Counts as 0.5 day toward the 140-day visa cap" },
  { value: "full", label: "Full day (>4h · 1.0d)", hint: "Counts as 1.0 day toward the 140-day visa cap" },
  { value: "exempt", label: "TU HiWi / Exempt (0d)", hint: "Studentische Nebentätigkeit at university — exempt from 140-day cap" },
];

export function JobTrackerTab({
  profile,
  shifts,
  month,
  today,
  accounts,
  incomeCategories,
  pending,
  onWrite,
}: {
  profile: StudentProfileDto;
  shifts: FinanceData["workShifts"];
  month: string;
  today: string;
  accounts: string[];
  incomeCategories: string[];
  pending: boolean;
  onWrite: (action: FinanceAction) => Promise<boolean>;
}) {
  const fmt = useMoneyFormat();
  const dates = useDateFormat();
  const { style } = useDateStyle();

  const year = month.slice(0, 4);
  const defaultAccount = accounts[0] ?? "Girokonto";
  const defaultIncomeCat = incomeCategories.find((c) => /salary|income|job|lohn|gehalt/i.test(c)) ?? incomeCategories[0] ?? "Salary";

  const [date, setDate] = useState(today);
  const [employer, setEmployer] = useState(profile.jobEmployer || "");
  const [hours, setHours] = useState("4");
  const [hourlyRate, setHourlyRate] = useState(String(profile.jobHourlyRate || 13.9));
  const [dayType, setDayType] = useState<WorkDayType>("half");
  const [note, setNote] = useState("");
  const [logToLedger, setLogToLedger] = useState(false);
  const [payoutAccount, setPayoutAccount] = useState(defaultAccount);

  const [cfgEmployer, setCfgEmployer] = useState(profile.jobEmployer);
  const [cfgRate, setCfgRate] = useState(String(profile.jobHourlyRate || 13.9));
  const [cfgCap, setCfgCap] = useState(String(profile.jobMonthlyCap ?? 603));
  const [cfgLimit, setCfgLimit] = useState(String(profile.jobAnnualDayLimit || 140));

  const summary = computeJobSummary({
    shifts,
    year,
    monthKey: month,
    monthlyCap: profile.jobMonthlyCap,
    annualDayLimit: profile.jobAnnualDayLimit,
  });

  const shiftGrossPreview = roundMoney((Number(hours) || 0) * (Number(hourlyRate) || 0));
  const visaRatio = summary.annualLimit > 0 ? summary.fullDaysUsed / summary.annualLimit : 0;
  const capRatio = summary.monthlyCap > 0 ? summary.monthGross / summary.monthlyCap : 0;

  function onHoursChange(next: string) {
    setHours(next);
    const parsed = Number(next);
    if (dayType !== "exempt" && Number.isFinite(parsed) && parsed > 0) {
      setDayType(suggestWorkDayType(parsed));
    }
  }

  async function submitShift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ok = await onWrite({
      action: "addWorkShift",
      date,
      employer: employer.trim() || "Student job",
      hours: Number(hours),
      hourlyRate: Number(hourlyRate) || 0,
      dayType,
      note,
      logToLedger,
      ...(logToLedger ? { account: payoutAccount, category: defaultIncomeCat } : {}),
    });
    if (ok) {
      setNote("");
      setLogToLedger(false);
    }
  }

  async function saveJobDefaults(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onWrite({
      action: "saveStudentProfile",
      sperrkontoProvider: profile.sperrkontoProvider,
      sperrkontoBalance: profile.sperrkontoBalance,
      sperrkontoMonthlyPayout: profile.sperrkontoMonthlyPayout,
      sperrkontoPayoutDay: profile.sperrkontoPayoutDay,
      visaRenewalDate: profile.visaRenewalDate,
      jobEmployer: cfgEmployer.trim(),
      jobHourlyRate: Math.max(0, Number(cfgRate) || 0),
      jobMonthlyCap: Math.max(0, Number(cfgCap) || 0),
      jobAnnualDayLimit: Math.max(1, Math.min(365, Number(cfgLimit) || 140)),
    });
    if (!employer && cfgEmployer.trim()) setEmployer(cfgEmployer.trim());
    if (Number(cfgRate) > 0) setHourlyRate(String(Number(cfgRate)));
  }

  const visibleShifts = shifts.filter((s) => s.date.startsWith(year));

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <section className="rounded-3xl bg-card p-5 shadow-card">
          <div className="flex items-center justify-between text-[12px] font-medium text-muted-foreground">
            <span>{formatMonthYear(`${month}-01`, style)} earnings</span>
            <Wallet className={cn("size-4", summary.overMonthlyCap ? "text-negative" : "text-credit")} />
          </div>
          <div className="mt-1.5 text-[22px] font-semibold tracking-[-0.03em] tabular-nums text-display">
            {fmt.money(summary.monthGross)}
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary" role="presentation">
            <div
              className={cn(
                "h-full rounded-full transition-[width] duration-500",
                summary.overMonthlyCap ? "bg-negative" : summary.nearMonthlyCap ? "bg-warning" : "bg-credit",
              )}
              style={{ width: `${Math.min(100, Math.max(2, capRatio * 100))}%` }}
            />
          </div>
          <p className={cn("mt-1.5 text-[11px] tabular-nums", summary.overMonthlyCap ? "text-negative" : "text-muted-foreground")}>
            {summary.monthlyCap > 0
              ? summary.overMonthlyCap
                ? `${fmt.money(-summary.remainingMonthlyCap)} over ${fmt.money(summary.monthlyCap)} monthly cap`
                : `${fmt.money(summary.remainingMonthlyCap)} left under ${fmt.money(summary.monthlyCap)} cap`
              : `${summary.monthHours}h logged across ${summary.monthShiftCount} shifts`}
          </p>
        </section>

        <section className="rounded-3xl bg-card p-5 shadow-card">
          <div className="flex items-center justify-between text-[12px] font-medium text-muted-foreground">
            <span>{year} visa work days</span>
            <Briefcase className={cn("size-4", visaRatio >= 0.85 ? "text-warning" : "text-brand-tint")} />
          </div>
          <div className="mt-1.5 text-[22px] font-semibold tracking-[-0.03em] tabular-nums text-display">
            {summary.fullDaysUsed} / {summary.annualLimit}d
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary" role="presentation">
            <div
              className={cn(
                "h-full rounded-full transition-[width] duration-500",
                visaRatio > 1 ? "bg-negative" : visaRatio >= 0.85 ? "bg-warning" : "bg-brand",
              )}
              style={{ width: `${Math.min(100, Math.max(2, visaRatio * 100))}%` }}
            />
          </div>
          <p className="mt-1.5 text-[11px] text-muted-foreground tabular-nums">
            {summary.halfDaysUsed} / {summary.annualLimit * 2} half-days used · {summary.remainingFullDays} full days left
          </p>
        </section>

        <section className="rounded-3xl bg-card p-5 shadow-card">
          <div className="flex items-center justify-between text-[12px] font-medium text-muted-foreground">
            <span>Unpaid / pending to ledger</span>
            <Clock className="size-4 text-warning" />
          </div>
          <div className="mt-1.5 text-[22px] font-semibold tracking-[-0.03em] tabular-nums text-display">
            {fmt.money(summary.monthUnloggedGross)}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground tabular-nums">
            {summary.monthHours}h this month · {summary.yearHours}h total in {year}
            {summary.exemptShiftCount > 0 ? ` (${summary.exemptHours}h TU HiWi exempt)` : ""}
          </p>
        </section>
      </div>

      {summary.overMonthlyCap ? (
        <p role="status" className="flex items-center gap-2 rounded-2xl bg-warning/12 px-4 py-2.5 text-[13px] font-medium text-warning">
          <AlertTriangle className="size-4 shrink-0" />
          You passed your {fmt.money(summary.monthlyCap)} monthly job cap in {formatMonthYear(`${month}-01`, style)}. This is a personal planning target. Check the rules that apply to your job separately.
        </p>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="rounded-3xl bg-card p-5 shadow-card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] leading-6 font-semibold tracking-[-0.015em] text-display">
                Logged shifts ({year})
              </h2>
              <p className="mt-0.5 text-[13px] text-muted-foreground">
                Log work hours here to track earnings and your German §16b 140 full / 280 half day allowance. Push shifts into your income ledger when paid.
              </p>
            </div>
            <span className="rounded-lg bg-secondary px-2.5 py-1 text-[12px] font-medium tabular-nums text-display">
              {fmt.money(summary.yearGross)} in {year}
            </span>
          </div>

          {visibleShifts.length === 0 ? (
            <div className="mt-5 rounded-2xl border border-dashed border-border p-6 text-center">
              <p className="text-[14px] font-medium text-display">No shifts logged in {year}</p>
              <p className="mt-1 text-[12px] text-muted-foreground">
                Log a shift on the right — hours ≤4h auto-count as a half day (0.5d), &gt;4h as a full day (1d), and TU Ilmenau HiWi shifts can be marked exempt.
              </p>
            </div>
          ) : (
            <ul className="scroll-quiet mt-4 flex max-h-[30rem] flex-col divide-y divide-border overflow-y-auto pr-1">
              {visibleShifts.map((shift) => {
                const badgeText =
                  shift.dayType === "full" ? "1.0 day" : shift.dayType === "half" ? "0.5 day" : "TU HiWi · 0d";
                return (
                  <li key={shift.id} className="-mx-2 flex flex-wrap items-center gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-secondary/50 sm:flex-nowrap">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[14px] font-medium text-display">{shift.employer}</span>
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5 text-[10px] font-semibold",
                            shift.dayType === "exempt"
                              ? "bg-credit/12 text-credit"
                              : shift.dayType === "full"
                                ? "bg-brand/12 text-brand-tint"
                                : "bg-secondary text-muted-foreground",
                          )}
                        >
                          {badgeText}
                        </span>
                        {shift.loggedTransactionId ? (
                          <span className="inline-flex items-center gap-1 rounded bg-credit/10 px-1.5 py-0.5 text-[10px] font-medium text-credit">
                            <CheckCircle2 className="size-3" />
                            In ledger
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-[12px] text-muted-foreground tabular-nums">
                        {dates.entry(shift.date)} · {shift.hours}h @ {fmt.money(shift.hourlyRate)}/h
                        {shift.note ? ` · ${shift.note}` : ""}
                      </p>
                    </div>
                    <span className="text-[14px] font-semibold tabular-nums text-credit">+{fmt.money(shift.grossAmount)}</span>
                    <div className="flex items-center gap-1">
                      {!shift.loggedTransactionId && shift.grossAmount > 0 ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={pending}
                          onClick={() =>
                            void onWrite({
                              action: "logShiftToLedger",
                              id: shift.id,
                              account: payoutAccount,
                              category: defaultIncomeCat,
                            })
                          }
                        >
                          Add to ledger
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="size-8 rounded-lg px-0 hover:bg-destructive/10 hover:text-destructive"
                        aria-label={`Remove shift on ${shift.date}`}
                        disabled={pending}
                        onClick={() => void onWrite({ action: "removeWorkShift", id: shift.id })}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <div className="flex flex-col gap-4">
          <section className="rounded-3xl bg-card p-5 shadow-card">
            <h2 className="text-[15px] leading-6 font-semibold tracking-[-0.015em] text-display">Log a shift</h2>
            <form onSubmit={(e) => void submitShift(e)} className="mt-4 grid gap-3">
              <label className="grid gap-1.5">
                <span className="text-[12px] font-medium text-muted-foreground">Employer / job</span>
                <Input value={employer} onChange={(e) => setEmployer(e.target.value)} placeholder="TU Ilmenau HiWi, Café, Warehouse…" required />
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="grid gap-1.5">
                  <span className="text-[12px] font-medium text-muted-foreground">Date</span>
                  <DatePicker value={date} onChange={setDate} />
                </div>
                <label className="grid gap-1.5">
                  <span className="text-[12px] font-medium text-muted-foreground">Hours worked</span>
                  <Input inputMode="decimal" type="number" min="0.25" max="24" step="0.25" value={hours} onChange={(e) => onHoursChange(e.target.value)} required />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="grid gap-1.5">
                  <span className="text-[12px] font-medium text-muted-foreground">Hourly rate ({fmt.currency})</span>
                  <Input inputMode="decimal" type="number" min="0" step="0.01" value={hourlyRate} onChange={(e) => setHourlyRate(e.target.value)} required />
                </label>
                <div className="grid gap-1.5">
                  <span className="text-[12px] font-medium text-muted-foreground">Visa day count</span>
                  <Select
                    value={dayType}
                    items={Object.fromEntries(DAY_TYPE_OPTIONS.map((o) => [o.value, o.label]))}
                    onValueChange={(value) => typeof value === "string" && setDayType(value as WorkDayType)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DAY_TYPE_OPTIONS.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <label className="grid gap-1.5">
                <span className="text-[12px] font-medium text-muted-foreground">Note (optional)</span>
                <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Lab grading, evening shift…" />
              </label>
              <div className="rounded-xl bg-secondary/60 px-3 py-2 text-[12px] tabular-nums text-muted-foreground">
                Estimated gross: <span className="font-semibold text-display">{fmt.money(shiftGrossPreview)}</span>
              </div>
              <label className="flex items-center gap-2 text-[12px] text-display">
                <input
                  type="checkbox"
                  checked={logToLedger}
                  onChange={(e) => setLogToLedger(e.target.checked)}
                  className="size-4 rounded border-border accent-brand"
                />
                Also record as income in ledger now
              </label>
              {logToLedger ? (
                <div className="grid gap-1.5">
                  <span className="text-[12px] font-medium text-muted-foreground">Deposit account</span>
                  <Select
                    value={payoutAccount}
                    items={Object.fromEntries(accounts.map((a) => [a, a]))}
                    onValueChange={(value) => typeof value === "string" && setPayoutAccount(value)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {accounts.map((a) => (
                        <SelectItem key={a} value={a}>
                          {a}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
              <Button type="submit" disabled={pending || !employer.trim() || !hours}>
                <Plus className="size-4" />
                Log shift
              </Button>
            </form>
          </section>

          <section className="rounded-3xl bg-card p-5 shadow-card">
            <h2 className="text-[14px] font-semibold text-display">Job defaults &amp; limits</h2>
            <form onSubmit={(e) => void saveJobDefaults(e)} className="mt-3 grid gap-2.5">
              <label className="grid gap-1">
                <span className="text-[12px] font-medium text-muted-foreground">Default employer</span>
                <Input value={cfgEmployer} onChange={(e) => setCfgEmployer(e.target.value)} placeholder="TU Ilmenau" />
              </label>
              <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2 sm:grid-cols-3">
                <label className="grid gap-1">
                  <span className="text-[11px] font-medium text-muted-foreground">Rate/h</span>
                  <Input inputMode="decimal" type="number" min="0" step="0.01" value={cfgRate} onChange={(e) => setCfgRate(e.target.value)} />
                </label>
                <label className="grid gap-1">
                  <span className="text-[11px] font-medium text-muted-foreground">Personal monthly target</span>
                  <Input inputMode="decimal" type="number" min="0" step="1" value={cfgCap} onChange={(e) => setCfgCap(e.target.value)} />
                </label>
                <label className="grid gap-1">
                  <span className="text-[11px] font-medium text-muted-foreground">Visa days/yr</span>
                  <Input inputMode="numeric" type="number" min="1" max="365" value={cfgLimit} onChange={(e) => setCfgLimit(e.target.value)} />
                </label>
              </div>
              <Button type="submit" variant="outline" size="sm" disabled={pending}>
                Save job defaults
              </Button>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
