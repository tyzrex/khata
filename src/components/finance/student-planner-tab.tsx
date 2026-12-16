"use client";

import { useState, type FormEvent } from "react";
import { ArrowDownLeft, CalendarClock, Landmark, Pencil, PiggyBank, Plus, RotateCw, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { DatePicker } from "@/components/date-picker";
import { useDateFormat, useDateStyle } from "@/components/use-date-style";
import { useMoneyFormat } from "@/components/use-money-format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatMonthYear } from "@/lib/format";
import { roundMoney } from "@/lib/money";
import {
  computeSafeToSpend,
  computeSinkingFundPace,
  computeSperrkontoRunway,
  SINKING_FUND_PRESETS,
  type StudentProfileDto,
} from "@/lib/student-planner";
import type { FinanceData } from "@/db/finance";
import type { FinanceAction } from "@/lib/finance-schemas";
import { cn } from "cn";

const PROVIDERS = ["Expatrio", "Coracle", "Fintiba", "Sparkasse", "Other"];
const CADENCE_OPTIONS = [
  { value: "0", label: "One-time goal" },
  { value: "3", label: "Quarterly (every 3 mo)" },
  { value: "6", label: "Semester (every 6 mo)" },
  { value: "12", label: "Yearly (every 12 mo)" },
];

export function StudentPlannerTab({
  profile,
  funds,
  today,
  accounts,
  incomeCategories,
  liquidBalance,
  billsDueBeforePayout,
  openDebtsYouOwe,
  pending,
  onWrite,
}: {
  profile: StudentProfileDto;
  funds: FinanceData["sinkingFunds"];
  today: string;
  accounts: string[];
  incomeCategories: string[];
  liquidBalance: number;
  billsDueBeforePayout: number;
  openDebtsYouOwe: number;
  pending: boolean;
  onWrite: (action: FinanceAction) => Promise<boolean>;
}) {
  const fmt = useMoneyFormat();
  const dates = useDateFormat();
  const { style } = useDateStyle();

  const [payoutAccount, setPayoutAccount] = useState(accounts[0] ?? "Girokonto");
  const defaultPayoutCategory =
    incomeCategories.find((c) => /block|sperr|stipend|income/i.test(c)) ?? incomeCategories[0] ?? "Block Account Monthly";

  const [provider, setProvider] = useState(profile.sperrkontoProvider);
  const [balance, setBalance] = useState(String(profile.sperrkontoBalance || ""));
  const [monthlyPayout, setMonthlyPayout] = useState(String(profile.sperrkontoMonthlyPayout || 992));
  const [payoutDay, setPayoutDay] = useState(String(profile.sperrkontoPayoutDay || 1));
  const [visaDate, setVisaDate] = useState(profile.visaRenewalDate ?? "");

  const [editingFundId, setEditingFundId] = useState<string | null>(null);
  const [fundName, setFundName] = useState("");
  const [fundTarget, setFundTarget] = useState("");
  const [fundSaved, setFundSaved] = useState("0");
  const [fundDue, setFundDue] = useState(() => {
    const [y, m] = today.split("-").map(Number);
    const d = new Date(Date.UTC(y || 2026, (m || 1) - 1 + 4, 1));
    return d.toISOString().slice(0, 10);
  });
  const [fundCadence, setFundCadence] = useState("6");
  const [fundNote, setFundNote] = useState("");

  const runway = computeSperrkontoRunway({
    balance: profile.sperrkontoBalance,
    monthlyPayout: profile.sperrkontoMonthlyPayout,
    payoutDay: profile.sperrkontoPayoutDay,
    today,
  });

  const fundRows = funds.map((fund) => ({
    fund,
    pace: computeSinkingFundPace(fund, today),
  }));
  const monthlySinkingReserve = roundMoney(fundRows.reduce((s, r) => s + r.pace.monthlySetAside, 0));
  const totalSinkingSaved = roundMoney(funds.reduce((s, f) => s + f.savedAmount, 0));
  const totalSinkingTarget = roundMoney(funds.reduce((s, f) => s + f.targetAmount, 0));

  const safe = computeSafeToSpend({
    liquidBalance,
    billsDueBeforePayout,
    monthlySinkingReserve,
    openDebtsYouOwe,
  });

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onWrite({
      action: "saveStudentProfile",
      sperrkontoProvider: provider || "Expatrio",
      sperrkontoBalance: Math.max(0, Number(balance) || 0),
      sperrkontoMonthlyPayout: Math.max(0, Number(monthlyPayout) || 0),
      sperrkontoPayoutDay: Math.max(1, Math.min(31, Number(payoutDay) || 1)),
      visaRenewalDate: visaDate || null,
      jobEmployer: profile.jobEmployer,
      jobHourlyRate: profile.jobHourlyRate,
      jobMonthlyCap: profile.jobMonthlyCap,
      jobAnnualDayLimit: profile.jobAnnualDayLimit,
    });
  }

  function applyPreset(preset: (typeof SINKING_FUND_PRESETS)[number]) {
    setEditingFundId(null);
    setFundName(preset.name);
    setFundTarget(String(preset.targetAmount));
    setFundSaved("0");
    setFundCadence(String(preset.cadenceMonths));
    setFundNote(preset.note);
    const [y, m] = today.split("-").map(Number);
    const monthsAhead = preset.cadenceMonths > 0 ? preset.cadenceMonths : 6;
    const d = new Date(Date.UTC(y || 2026, (m || 1) - 1 + monthsAhead, 1));
    setFundDue(d.toISOString().slice(0, 10));
  }

  function startEditFund(fund: FinanceData["sinkingFunds"][number]) {
    setEditingFundId(fund.id);
    setFundName(fund.name);
    setFundTarget(String(fund.targetAmount));
    setFundSaved(String(fund.savedAmount));
    setFundDue(fund.dueDate);
    setFundCadence(String(fund.cadenceMonths));
    setFundNote(fund.note);
  }

  function resetFundForm() {
    setEditingFundId(null);
    setFundName("");
    setFundTarget("");
    setFundSaved("0");
    setFundCadence("6");
    setFundNote("");
  }

  async function submitFund(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ok = await onWrite({
      action: "saveSinkingFund",
      ...(editingFundId ? { id: editingFundId } : {}),
      name: fundName,
      targetAmount: Number(fundTarget),
      savedAmount: Math.max(0, Number(fundSaved) || 0),
      dueDate: fundDue,
      cadenceMonths: Number(fundCadence) || 0,
      note: fundNote,
    });
    if (ok) resetFundForm();
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="rounded-3xl bg-card p-5 shadow-card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] leading-6 font-semibold tracking-[-0.015em] text-display">
                Safe to spend &amp; Sperrkonto runway
              </h2>
              <p className="mt-0.5 text-[13px] text-muted-foreground">
                How much of your liquid balance is genuinely free after upcoming bills, semester reserves, and open splits.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand/10 px-2.5 py-1 text-[11px] font-semibold text-brand-tint">
              <Landmark className="size-3.5" />
              {profile.sperrkontoProvider}
            </span>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-border bg-secondary/40 p-4">
              <div className="flex items-center justify-between text-[12px] font-medium text-muted-foreground">
                <span>Safe to spend now</span>
                <ShieldCheck className={cn("size-4", safe.safeToSpend >= 0 ? "text-credit" : "text-negative")} />
              </div>
              <div
                className={cn(
                  "mt-1.5 text-[22px] font-semibold tracking-[-0.03em] tabular-nums",
                  safe.safeToSpend >= 0 ? "text-display" : "text-negative",
                )}
              >
                {fmt.money(safe.safeToSpend)}
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                {fmt.money(safe.liquidBalance)} liquid − {fmt.money(safe.reserved)} reserved
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-secondary/40 p-4">
              <div className="flex items-center justify-between text-[12px] font-medium text-muted-foreground">
                <span>Sperrkonto runway</span>
                <CalendarClock className="size-4 text-brand-tint" />
              </div>
              <div className="mt-1.5 text-[22px] font-semibold tracking-[-0.03em] tabular-nums text-display">
                {runway.balance > 0 ? `${runway.exactMonths} mo` : "Not set"}
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                {runway.balance > 0
                  ? `${fmt.money(runway.balance)} left · ${fmt.money(runway.monthlyPayout)}/mo`
                  : "Enter your blocked balance on the right"}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-secondary/40 p-4">
              <div className="flex items-center justify-between text-[12px] font-medium text-muted-foreground">
                <span>Next payout</span>
                <PiggyBank className="size-4 text-credit" />
              </div>
              <div className="mt-1.5 text-[22px] font-semibold tracking-[-0.03em] tabular-nums text-display">
                {runway.daysUntilNextPayout === 0 ? "Today" : `In ${runway.daysUntilNextPayout}d`}
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                {dates.entry(runway.nextPayoutDate)}
                {runway.exhaustionMonth ? ` · runs through ${formatMonthYear(`${runway.exhaustionMonth}-01`, style)}` : ""}
              </p>
            </div>
          </div>

          <div className="mt-4 grid gap-2 rounded-2xl border border-border/80 bg-background/60 p-3.5 text-[12px] sm:grid-cols-3">
            <div className="flex items-center justify-between sm:block">
              <span className="text-muted-foreground">Bills before payout</span>
              <span className="font-semibold tabular-nums text-display sm:mt-0.5 sm:block">{fmt.money(billsDueBeforePayout)}</span>
            </div>
            <div className="flex items-center justify-between sm:block">
              <span className="text-muted-foreground">Monthly sinking set-aside</span>
              <span className="font-semibold tabular-nums text-display sm:mt-0.5 sm:block">{fmt.money(monthlySinkingReserve)}</span>
            </div>
            <div className="flex items-center justify-between sm:block">
              <span className="text-muted-foreground">Open splits you owe</span>
              <span className="font-semibold tabular-nums text-display sm:mt-0.5 sm:block">{fmt.money(openDebtsYouOwe)}</span>
            </div>
          </div>
          {profile.visaRenewalDate ? (
            <p className="mt-3 text-[12px] text-muted-foreground">
              Visa / Aufenthaltstitel target date: <span className="font-medium text-display">{dates.entry(profile.visaRenewalDate)}</span>.
            </p>
          ) : null}

          {runway.monthlyPayout > 0 && accounts.length > 0 ? (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-credit/25 bg-credit/8 px-3.5 py-2.5">
              <div className="min-w-0 text-[12px]">
                <div className="font-semibold text-display">1-click monthly payout</div>
                <p className="text-[11px] text-muted-foreground">
                  Logs +{fmt.money(runway.monthlyPayout)} income into your bank and deducts it from your Sperrkonto balance.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={payoutAccount}
                  items={Object.fromEntries(accounts.map((a) => [a, a]))}
                  onValueChange={(value) => typeof value === "string" && setPayoutAccount(value)}
                >
                  <SelectTrigger size="sm" className="w-36 bg-card">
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
                <Button
                  type="button"
                  size="sm"
                  disabled={pending || !payoutAccount}
                  onClick={async () => {
                    const ok = await onWrite({
                      action: "recordSperrkontoPayout",
                      account: payoutAccount,
                      category: defaultPayoutCategory,
                      date: today,
                      amount: runway.monthlyPayout,
                    });
                    if (ok && profile.sperrkontoBalance > 0) {
                      setBalance(String(Math.max(0, roundMoney(profile.sperrkontoBalance - runway.monthlyPayout))));
                    }
                  }}
                >
                  <ArrowDownLeft className="size-3.5" />
                  Record {fmt.money(runway.monthlyPayout)} payout
                </Button>
              </div>
            </div>
          ) : null}
        </section>

        <section className="rounded-3xl bg-card p-5 shadow-card">
          <h2 className="text-[15px] leading-6 font-semibold tracking-[-0.015em] text-display">Sperrkonto settings</h2>
          <p className="mt-0.5 text-[12px] text-muted-foreground">Update remaining blocked balance after payouts or top-ups.</p>
          <form onSubmit={(e) => void saveProfile(e)} className="mt-4 grid gap-3">
            <div className="grid gap-1.5">
              <span className="text-[12px] font-medium text-muted-foreground">Provider</span>
              <Select
                value={provider}
                items={Object.fromEntries(PROVIDERS.map((p) => [p, p]))}
                onValueChange={(value) => typeof value === "string" && setProvider(value)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROVIDERS.map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="grid gap-1.5">
                <span className="text-[12px] font-medium text-muted-foreground">Blocked balance ({fmt.currency})</span>
                <Input inputMode="decimal" type="number" min="0" step="0.01" value={balance} onChange={(e) => setBalance(e.target.value)} placeholder="11904" />
              </label>
              <label className="grid gap-1.5">
                <span className="text-[12px] font-medium text-muted-foreground">Monthly payout ({fmt.currency})</span>
                <Input inputMode="decimal" type="number" min="0" step="0.01" value={monthlyPayout} onChange={(e) => setMonthlyPayout(e.target.value)} placeholder="992" />
              </label>
            </div>
            <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2.5">
              <label className="grid gap-1.5">
                <span className="text-[12px] font-medium text-muted-foreground">Payout day</span>
                <Input inputMode="numeric" type="number" min="1" max="31" value={payoutDay} onChange={(e) => setPayoutDay(e.target.value)} />
              </label>
              <div className="grid gap-1.5">
                <span className="text-[12px] font-medium text-muted-foreground">Visa renewal (optional)</span>
                <DatePicker value={visaDate} onChange={setVisaDate} />
              </div>
            </div>
            <Button type="submit" disabled={pending}>
              Save Sperrkonto
            </Button>
          </form>
        </section>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="rounded-3xl bg-card p-5 shadow-card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] leading-6 font-semibold tracking-[-0.015em] text-display">
                Semester &amp; sinking funds
              </h2>
              <p className="mt-0.5 text-[13px] text-muted-foreground">
                Set aside a small amount each month so Semesterbeitrag, GEZ, flights, or visa fees never blindside your budget.
              </p>
            </div>
            {funds.length > 0 ? (
              <span className="rounded-lg bg-secondary px-2.5 py-1 text-[12px] font-medium tabular-nums text-display">
                {fmt.money(totalSinkingSaved)} / {fmt.money(totalSinkingTarget)} saved
              </span>
            ) : null}
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {SINKING_FUND_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset)}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary/50 px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-brand/40 hover:bg-brand/10 hover:text-display"
              >
                <Sparkles className="size-3 text-brand-tint" />
                {preset.name}
              </button>
            ))}
          </div>

          {fundRows.length === 0 ? (
            <div className="mt-5 rounded-2xl border border-dashed border-border p-6 text-center">
              <p className="text-[14px] font-medium text-display">No semester or sinking funds yet</p>
              <p className="mt-1 text-[12px] text-muted-foreground">
                Tap a preset above (like TU Ilmenau Semesterbeitrag or Rundfunkbeitrag) or create your own on the right.
              </p>
            </div>
          ) : (
            <ul className="mt-4 flex flex-col divide-y divide-border">
              {fundRows.map(({ fund, pace }) => (
                <li key={fund.id} className="-mx-2 flex flex-col gap-2 rounded-xl px-2 py-3.5 transition-colors hover:bg-secondary/50">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[14px] font-semibold text-display">{fund.name}</span>
                        {fund.cadenceMonths > 0 ? (
                          <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            Every {fund.cadenceMonths} mo
                          </span>
                        ) : null}
                        <span className="rounded bg-brand/10 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-brand-tint">
                          {pace.funded ? "Funded" : `${fmt.money(pace.monthlySetAside)}/mo`}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[12px] text-muted-foreground">
                        Due {dates.entry(fund.dueDate)}
                        {pace.daysUntilDue >= 0 ? ` (${pace.daysUntilDue}d left)` : " (past due)"}
                        {fund.note ? ` · ${fund.note}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={pending || pace.funded}
                        onClick={() =>
                          void onWrite({
                            action: "contributeSinkingFund",
                            id: fund.id,
                            delta: pace.monthlySetAside > 0 ? pace.monthlySetAside : Math.min(25, pace.remaining),
                          })
                        }
                      >
                        + {pace.monthlySetAside > 0 ? fmt.money(pace.monthlySetAside) : "Add"}
                      </Button>
                      {fund.cadenceMonths > 0 && pace.funded ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={pending}
                          title="Mark paid and roll to next cycle"
                          onClick={() => void onWrite({ action: "advanceSinkingFund", id: fund.id })}
                        >
                          <RotateCw className="size-3" />
                          Next cycle
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="size-8 rounded-lg px-0"
                        aria-label={`Edit ${fund.name}`}
                        onClick={() => startEditFund(fund)}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="size-8 rounded-lg px-0 hover:bg-destructive/10 hover:text-destructive"
                        aria-label={`Remove ${fund.name}`}
                        disabled={pending}
                        onClick={() => void onWrite({ action: "removeSinkingFund", id: fund.id })}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-secondary" role="presentation">
                    <div
                      className={cn("h-full rounded-full transition-[width] duration-500", pace.funded ? "bg-credit" : "bg-brand")}
                      style={{ width: `${Math.min(100, Math.max(2, pace.progress * 100))}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[12px] tabular-nums text-muted-foreground">
                    <span>
                      <span className="font-semibold text-display">{fmt.money(fund.savedAmount)}</span> of {fmt.money(fund.targetAmount)}
                    </span>
                    <span>{pace.funded ? "Ready for due date" : `${fmt.money(pace.remaining)} left`}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-3xl bg-card p-5 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15px] leading-6 font-semibold tracking-[-0.015em] text-display">
              {editingFundId ? "Edit sinking fund" : "Add a sinking fund"}
            </h2>
            {editingFundId ? (
              <Button type="button" variant="ghost" size="xs" onClick={resetFundForm}>
                Cancel
              </Button>
            ) : null}
          </div>
          <form onSubmit={(e) => void submitFund(e)} className="mt-4 grid gap-3">
            <label className="grid gap-1.5">
              <span className="text-[12px] font-medium text-muted-foreground">Name</span>
              <Input value={fundName} onChange={(e) => setFundName(e.target.value)} placeholder="TU Ilmenau Semesterbeitrag" required />
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="grid gap-1.5">
                <span className="text-[12px] font-medium text-muted-foreground">Target ({fmt.currency})</span>
                <Input inputMode="decimal" type="number" min="0.01" step="0.01" value={fundTarget} onChange={(e) => setFundTarget(e.target.value)} placeholder="165" required />
              </label>
              <label className="grid gap-1.5">
                <span className="text-[12px] font-medium text-muted-foreground">Saved so far ({fmt.currency})</span>
                <Input inputMode="decimal" type="number" min="0" step="0.01" value={fundSaved} onChange={(e) => setFundSaved(e.target.value)} placeholder="0" />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="grid gap-1.5">
                <span className="text-[12px] font-medium text-muted-foreground">Due date</span>
                <DatePicker value={fundDue} onChange={setFundDue} />
              </div>
              <div className="grid gap-1.5">
                <span className="text-[12px] font-medium text-muted-foreground">Repeat cycle</span>
                <Select
                  value={fundCadence}
                  items={Object.fromEntries(CADENCE_OPTIONS.map((c) => [c.value, c.label]))}
                  onValueChange={(value) => typeof value === "string" && setFundCadence(value)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CADENCE_OPTIONS.map((c) => (
                      <SelectItem key={c.value} value={c.value}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <label className="grid gap-1.5">
              <span className="text-[12px] font-medium text-muted-foreground">Note (optional)</span>
              <Input value={fundNote} onChange={(e) => setFundNote(e.target.value)} placeholder="Re-registration deadline" />
            </label>
            <Button type="submit" disabled={pending || !fundName.trim() || !fundTarget}>
              <Plus className="size-4" />
              {editingFundId ? "Save fund" : "Add fund"}
            </Button>
          </form>
        </section>
      </div>
    </div>
  );
}
