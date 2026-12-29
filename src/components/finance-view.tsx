"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDownLeft,
  Briefcase,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  GraduationCap,
  Pencil,
  PiggyBank,
  Plus,
  Receipt,
  Scale,
  ScrollText,
  Trash2,
} from "lucide-react";
import { StatCard } from "@/components/dashboard-parts";
import { DatePicker } from "@/components/date-picker";
import { IDEMPOTENCY_HEADER, submitOnce } from "@/lib/submit-once";
import { JobTrackerTab } from "@/components/finance/job-tracker-tab";
import { StudentPlannerTab } from "@/components/finance/student-planner-tab";
import { useKhata } from "@/components/khata-provider";
import { PageHeader } from "@/components/page-header";
import { useDateFormat, useDateStyle } from "@/components/use-date-style";
import { useMoneyFormat } from "@/components/use-money-format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { requestJson } from "@/lib/api-client";
import { addDays, accountBalances } from "@/lib/dashboard";
import {
  addMonthsToKey,
  billMonthlyEquivalent,
  budgetCoversMonth,
  budgetMonthKey,
  budgetMonthlyLimit,
  budgetMonthlySpent,
  duplicateCandidates,
  groupRecurringBills,
  linkedDifference,
  personalSpending,
  spentForBudgetWindow,
  scheduledExpenses,
  spendingInputs,
  type BillCadence,
} from "@/lib/finance";
import { formatMonthYear } from "@/lib/format";
import { roundMoney } from "@/lib/money";
import { DEFAULT_STUDENT_PROFILE, nextPayoutDateFrom } from "@/lib/student-planner";
import type { FinanceData } from "@/db/finance";
import type { FinanceAction } from "@/lib/finance-schemas";
import { cn } from "cn";
import { useLanguage } from "@/components/use-language";

type Cadence = BillCadence;
type Direction = "income" | "expense";

const CADENCES: { id: Cadence; label: string }[] = [
  { id: "weekly", label: "Weekly" },
  { id: "monthly", label: "Monthly" },
  { id: "quarterly", label: "Quarterly (3 mo)" },
  { id: "semiannual", label: "Semester (6 mo)" },
  { id: "yearly", label: "Yearly" },
];

const BUDGET_SPAN_OPTIONS = [
  { value: "1", label: "Monthly (1 month)" },
  { value: "2", label: "2 months" },
  { value: "3", label: "Quarterly (3 months)" },
  { value: "6", label: "Half-year (6 months)" },
  { value: "12", label: "Yearly (12 months)" },
];

const TABS = [
  { id: "budgets", label: "Budgets", icon: PiggyBank },
  { id: "bills", label: "Recurring", icon: Receipt },
  { id: "student", label: "Sperrkonto & funds", icon: GraduationCap },
  { id: "job", label: "Job tracker", icon: Briefcase },
  { id: "reconcile", label: "Reconcile", icon: Scale },
  { id: "journal", label: "Journal", icon: ScrollText },
] as const;

function shiftMonth(month: string, by: number) {
  const [year, m] = month.split("-").map(Number) as [number, number];
  const date = new Date(Date.UTC(year, m - 1 + by, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn("min-w-0 rounded-3xl bg-card p-5 shadow-card", className)}>{children}</section>;
}

function PanelHead({ title, hint, children }: { title: string; hint?: ReactNode; children?: ReactNode }) {
  const { t } = useLanguage();
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[15px] leading-6 font-semibold tracking-[-0.015em] text-display">{t(title)}</h2>
        {hint ? <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">{typeof hint === "string" ? t(hint) : hint}</p> : null}
      </div>
      {children ? <div className="flex shrink-0 items-center gap-2">{children}</div> : null}
    </div>
  );
}

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("grid gap-1.5", className)}>
      <span className="text-[12px] font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function Empty({ icon: Icon, title, hint }: { icon: typeof Receipt; title: string; hint: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-6 py-10 text-center">
      <span className="flex size-10 items-center justify-center rounded-xl bg-accent text-accent-foreground">
        <Icon className="size-4" />
      </span>
      <p className="text-sm font-medium text-display">{title}</p>
      <p className="max-w-xs text-[13px] text-muted-foreground">{hint}</p>
    </div>
  );
}

function Choose({
  value,
  onChange,
  options,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
}) {
  return (
    <Select
      value={value}
      items={Object.fromEntries(options.map((option) => [option.value, option.label]))}
      onValueChange={(next) => {
        if (typeof next === "string") onChange(next);
      }}
    >
      <SelectTrigger className="w-full">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function FinanceView() {
  const { ledger, shares, today, openEdit } = useKhata();
  const { t } = useLanguage();
  const fmt = useMoneyFormat();
  const dates = useDateFormat();
  const { style } = useDateStyle();
  const queryClient = useQueryClient();
  const router = useRouter();
  const search = useSearchParams();
  const activeTab = TABS.find((tab) => tab.id === search.get("tab"))?.id ?? "budgets";
  const finance = useQuery({ queryKey: ["finance"], queryFn: () => requestJson<FinanceData>("/api/finance") });
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [account, setAccount] = useState("");
  const [statementDate, setStatementDate] = useState(today);
  const [statementBalance, setStatementBalance] = useState("");
  const [onlyUnreviewed, setOnlyUnreviewed] = useState(true);

  const expenseCategories = ledger.categories.filter((c) => c.kind === "expense" || c.kind === "any");
  const categoryOptions = expenseCategories.map((c) => ({ value: c.name, label: c.name }));
  const accountOptions = ledger.accounts.map((a) => ({ value: a.name, label: a.name }));
  const colorOf = new Map(ledger.categories.map((c) => [c.name, c.color]));

  const [budgetCategory, setBudgetCategory] = useState(categoryOptions[0]?.value ?? "");
  const [budgetAmount, setBudgetAmount] = useState("");
  const [budgetSpanMonths, setBudgetSpanMonths] = useState("1");
  const [editingBillId, setEditingBillId] = useState<string | null>(null);
  const [bill, setBill] = useState({
    description: "",
    amount: "",
    account: accountOptions[0]?.value ?? "",
    category: categoryOptions[0]?.value ?? "",
    direction: "expense" as Direction,
    date: today,
    cadence: "monthly" as Cadence,
  });
  const billCategoryOptions = ledger.categories
    .filter((c) => c.kind === bill.direction || c.kind === "any")
    .map((c) => ({ value: c.name, label: c.name }));

  function setBillDirection(direction: Direction) {
    const options = ledger.categories.filter((c) => c.kind === direction || c.kind === "any");
    setBill((current) => ({
      ...current,
      direction,
      category: options.some((c) => c.name === current.category) ? current.category : (options[0]?.name ?? ""),
    }));
  }

  const personal = personalSpending(ledger.transactions, shares.book);
  const duplicates = duplicateCandidates(ledger.transactions);
  const bankBalance = account
    ? (accountBalances(
        ledger.transactions.filter((r) => r.date <= statementDate),
        ledger.accounts,
      ).find((a) => a.account === account)?.balance ?? 0)
    : null;

  async function write(action: FinanceAction) {
    setPending(true);
    setError("");
    try {
      await submitOnce("finance", action, (key) => requestJson("/api/finance", { method: "POST", json: action, headers: { [IDEMPOTENCY_HEADER]: key } }));
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["finance"] }), ledger.reload()]);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
      return false;
    } finally {
      setPending(false);
    }
  }

  async function saveBudget(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ok = await write({
      action: "budget",
      category: budgetCategory,
      amount: Number(budgetAmount),
      month: `${month}-01`,
      spanMonths: Number(budgetSpanMonths) || 1,
    });
    if (ok) setBudgetAmount("");
  }

  function startEditBill(item: FinanceData["bills"][number]) {
    setEditingBillId(item.id);
    setBill({
      description: item.description,
      amount: String(item.amount),
      account: item.account,
      category: item.category,
      direction: item.direction === "income" ? "income" : "expense",
      date: item.nextDate,
      cadence: (CADENCES.some((c) => c.id === item.cadence) ? item.cadence : "monthly") as Cadence,
    });
  }

  function resetBillForm() {
    setEditingBillId(null);
    setBill((current) => ({ ...current, description: "", amount: "" }));
  }

  async function saveBill(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ok = await write(
      editingBillId
        ? {
            action: "editBill",
            id: editingBillId,
            category: bill.category,
            amount: Number(bill.amount),
            description: bill.description,
            account: bill.account,
            direction: bill.direction,
            nextDate: bill.date,
            cadence: bill.cadence,
          }
        : {
            action: "bill",
            category: bill.category,
            amount: Number(bill.amount),
            description: bill.description,
            account: bill.account,
            direction: bill.direction,
            nextDate: bill.date,
            cadence: bill.cadence,
          },
    );
    if (ok) resetBillForm();
  }

  const allBudgets = finance.data?.budgets ?? [];
  const monthBudgets = allBudgets.filter((b) => budgetCoversMonth(b, month));
  const prevMonthKey = shiftMonth(month, -1);
  const prevMonthlyCount = allBudgets.filter(
    (b) => budgetMonthKey(b.month) === prevMonthKey && (b.spanMonths ?? 1) === 1,
  ).length;
  const singleMonthBudgets = monthBudgets.filter((b) => (b.spanMonths ?? 1) <= 1);
  const multiMonthBudgets = monthBudgets.filter((b) => (b.spanMonths ?? 1) > 1);
  const spentFor = (budget: (typeof monthBudgets)[number]) => spentForBudgetWindow(personal, budget);
  const budgetTotal = roundMoney(monthBudgets.reduce((s, b) => s + budgetMonthlyLimit(b), 0));
  const budgetSpent = roundMoney(monthBudgets.reduce((s, b) => s + budgetMonthlySpent(personal, b.category, month), 0));
  const bills = [...(finance.data?.bills ?? [])].sort((a, b) => a.nextDate.localeCompare(b.nextDate));
  const billGroups = groupRecurringBills(bills, today);
  const expenseBills = bills.filter((b) => b.direction !== "income");
  const incomeBills = bills.filter((b) => b.direction === "income");
  const { count: dueCount, total: dueTotal } = scheduledExpenses(expenseBills, addDays(today, 30));
  const monthlyFixed = (rows: typeof bills) =>
    roundMoney(rows.reduce((s, b) => s + billMonthlyEquivalent(b.amount, b.cadence), 0));
  const monthlyCommitted = monthlyFixed(expenseBills);
  const monthlyIncome = monthlyFixed(incomeBills);

  const studentProfile = finance.data?.studentProfile ?? DEFAULT_STUDENT_PROFILE;
  const sinkingFunds = finance.data?.sinkingFunds ?? [];
  const workShifts = finance.data?.workShifts ?? [];
  const { liquidBalance, billsDueBeforePayout } = spendingInputs(
    ledger.transactions, ledger.accounts, bills, today, nextPayoutDateFrom(today, studentProfile.sperrkontoPayoutDay),
  );
  const openDebtsYouOwe = roundMoney(
    shares.book.overall.youOwe.reduce((s, d) => s + d.amount, 0) +
      shares.book.joinedGroups.reduce((s, g) => s + g.balances.youOwe.reduce((gs, d) => gs + d.amount, 0), 0),
  );
  const incomeCategoryNames = ledger.categories
    .filter((c) => c.kind === "income" || c.kind === "any")
    .map((c) => c.name);

  const rows = ledger.transactions.filter(
    (r) => r.date <= statementDate && (!account || r.account === account || r.destinationAccount === account) && (!onlyUnreviewed || !r.reconciledAt),
  );
  const linkedExpenseDiffs = shares.book.expenses
    .filter((e) => e.transactionIds.length > 0)
    .map((e) => {
      const bank = ledger.transactions.filter((t) => e.transactionIds.includes(t.id));
      return { id: e.id, label: e.description, bank: bank.reduce((s, t) => s + t.amount, 0), shared: e.amount, difference: linkedDifference(bank.map((t) => t.amount), e.amount) };
    })
    .filter((row) => row.difference !== 0);
  const linkedSettlementDiffs = shares.book.settlements
    .filter((s) => s.transaction && s.amount !== s.transaction.amount)
    .map((s) => ({ id: s.id, label: `${s.fromName} → ${s.toName}`, bank: s.transaction!.amount, shared: s.amount, difference: s.transaction!.amount - s.amount }));
  const diffs = [...linkedExpenseDiffs, ...linkedSettlementDiffs];
  const statementDiff = bankBalance !== null && statementBalance !== "" ? roundMoney(Number(statementBalance) - bankBalance) : null;

  return (
    <div className="rise flex flex-col gap-6">
      <PageHeader
        eyebrow="Plan ahead"
        title="Planning & bills"
        description="Monthly budgets, recurring bills and income like rent, Rundfunkbeitrag or a Sperrkonto payout, and a check of your book against bank statements."
      />

      {error || finance.error ? (
        <p role="alert" className="flex items-center gap-2 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-sm font-medium text-destructive">
          <AlertTriangle className="size-4 shrink-0" />
          {error || finance.error?.message}
        </p>
      ) : null}

      <section className="grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4" aria-label="Plan summary">
        <StatCard compact label="Budgeted this month" icon={PiggyBank} tone="brand" value={fmt.money(budgetTotal)} foot={monthBudgets.length ? `${fmt.money(budgetSpent)} spent so far` : "No budgets yet"} />
        <StatCard compact label="Fixed costs per month" icon={Receipt} tone="warning" value={fmt.money(monthlyCommitted)} foot={`${expenseBills.length} recurring ${expenseBills.length === 1 ? "bill" : "bills"}`} />
        <StatCard compact label="Fixed income per month" icon={ArrowDownLeft} tone="credit" value={fmt.money(monthlyIncome)} foot={`${incomeBills.length} recurring ${incomeBills.length === 1 ? "income" : "incomes"}`} />
        <StatCard compact label="Due in the next 30 days" icon={CalendarClock} tone="negative" value={fmt.money(dueTotal)} foot={dueCount ? `${dueCount} ${dueCount === 1 ? "payment" : "payments"}` : "Nothing due"} />
      </section>

      <Tabs value={activeTab} className="gap-5" onValueChange={(value) => {
        const next = new URLSearchParams(search);
        if (value === "budgets") next.delete("tab");
        else next.set("tab", String(value));
        router.replace(next.size ? `/finance?${next}` : "/finance", { scroll: false });
      }}>
        <TabsList variant="line" className="grid h-auto! min-h-0! w-full grid-cols-3 gap-1 border-b border-border p-0 sm:flex sm:justify-start sm:gap-4">
          {TABS.map((tab) => (
            <TabsTrigger
              key={tab.id}
              value={tab.id}
              className="h-auto min-h-11 whitespace-normal px-1 text-[12px] leading-tight text-muted-foreground after:bottom-0! after:bg-brand-tint! data-active:text-display sm:flex-none sm:text-[13px]"
            >
              <tab.icon className="hidden size-3.5 sm:block" />
              {t(tab.label)}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="budgets" className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <Panel>
            <PanelHead title="Budgets" hint="Counts your share of shared expenses, so splits are not counted twice.">
              {prevMonthlyCount > 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-lg px-2.5 text-xs"
                  disabled={pending}
                  onClick={() => void write({ action: "copyBudgets", fromMonth: `${prevMonthKey}-01`, toMonth: `${month}-01` })}
                >
                  <Copy className="size-3.5" />
                  Copy {formatMonthYear(`${prevMonthKey}-01`, style)}
                </Button>
              ) : null}
              <div className="flex items-center rounded-lg border border-border">
                <Button type="button" variant="ghost" size="icon-xs" className="size-8 rounded-l-lg rounded-r-none px-0" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>
                  <ChevronLeft className="size-4" />
                </Button>
                <span className="deva min-w-32 border-x border-border px-3 text-center text-[13px] font-medium text-display">{formatMonthYear(`${month}-01`, style)}</span>
                <Button type="button" variant="ghost" size="icon-xs" className="size-8 rounded-l-none rounded-r-lg px-0" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}>
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            </PanelHead>

            {finance.isPending ? (
              <p className="mt-6 text-sm text-muted-foreground">Loading your budgets…</p>
            ) : monthBudgets.length === 0 ? (
              <div className="mt-5">
                <Empty icon={PiggyBank} title="No budgets for this month" hint="Set a limit for groceries, eating out or anything else you want to keep an eye on." />
              </div>
            ) : (
              <div className="mt-4 flex flex-col gap-5">
                {[
                  ...(singleMonthBudgets.length > 0
                    ? [{ key: "monthly", label: multiMonthBudgets.length > 0 ? "Monthly" : null, items: singleMonthBudgets }]
                    : []),
                  ...(multiMonthBudgets.length > 0
                    ? [{ key: "multi", label: "Multi-month · divided per month", items: multiMonthBudgets }]
                    : []),
                ].map((group) => (
                  <div key={group.key}>
                    {group.label ? (
                      <div className="mb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{group.label}</div>
                    ) : null}
                    <ul className="flex flex-col divide-y divide-border">
                      {group.items.map((b) => {
                        const spent = spentFor(b);
                        const ratio = b.amount > 0 ? spent / b.amount : 0;
                        const over = spent > b.amount;
                        const span = b.spanMonths ?? 1;
                        const startKey = budgetMonthKey(b.month);
                        const endKey = addMonthsToKey(startKey, span - 1);
                        const monthlyLimit = budgetMonthlyLimit(b);
                        const monthlySpent = budgetMonthlySpent(personal, b.category, month);
                        const monthlyOver = monthlySpent > monthlyLimit;
                        return (
                          <li key={b.id} className="-mx-2 flex items-center gap-4 rounded-xl px-2 py-3.5 transition-colors hover:bg-secondary/50">
                            <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: colorOf.get(b.category) ?? "var(--brand)" }} aria-hidden />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                                <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                                  <span className="truncate text-[14px] font-medium text-display">{b.category}</span>
                                  {span > 1 ? (
                                    <>
                                      <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                        {span} mo · {formatMonthYear(`${startKey}-01`, style)} – {formatMonthYear(`${endKey}-01`, style)}
                                      </span>
                                      <span className="shrink-0 rounded bg-brand/10 px-1.5 py-0.5 text-[10px] font-semibold text-brand-tint">
                                        {fmt.money(monthlyLimit)}/mo
                                      </span>
                                    </>
                                  ) : null}
                                </span>
                                <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
                                  <span className="font-semibold text-display">{fmt.money(spent)}</span> of {fmt.money(b.amount)}
                                </span>
                              </div>
                              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary" role="presentation">
                                <div
                                  className={cn("h-full rounded-full transition-[width] duration-500", over ? "bg-negative" : ratio >= 0.8 ? "bg-warning" : "bg-brand")}
                                  style={{ width: `${Math.min(100, Math.max(2, ratio * 100))}%` }}
                                />
                              </div>
                              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[12px]">
                                <span className={over ? "text-negative" : "text-muted-foreground"}>
                                  {over ? `${fmt.money(spent - b.amount)} over` : `${fmt.money(b.amount - spent)} left`} · {Math.round(ratio * 100)}% used
                                </span>
                                {span > 1 ? (
                                  <span className={cn("tabular-nums", monthlyOver ? "text-negative" : "text-muted-foreground")}>
                                    This month: {fmt.money(monthlySpent)} of {fmt.money(monthlyLimit)}/mo
                                  </span>
                                ) : null}
                              </div>
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              className="size-8 shrink-0 rounded-lg px-0 hover:bg-destructive/10 hover:text-destructive"
                              aria-label={`Remove ${b.category} budget`}
                              disabled={pending}
                              onClick={() => void write({ action: "removeBudget", id: b.id })}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel>
            <PanelHead title="Set a budget" hint={`For ${formatMonthYear(`${month}-01`, style)}. Saving an existing category updates it.`} />
            <form onSubmit={(e) => void saveBudget(e)} className="mt-4 grid gap-3">
              <Field label="Category">
                <Choose value={budgetCategory} onChange={setBudgetCategory} options={categoryOptions} placeholder="Pick a category" />
              </Field>
              <Field label="Duration">
                <Choose value={budgetSpanMonths} onChange={setBudgetSpanMonths} options={BUDGET_SPAN_OPTIONS} />
              </Field>
              <Field label={Number(budgetSpanMonths) > 1 ? `${budgetSpanMonths}-month limit (${fmt.currency})` : `Monthly limit (${fmt.currency})`}>
                <Input inputMode="decimal" type="number" min="0.01" max="9999999999.99" step="0.01" value={budgetAmount} onChange={(e) => setBudgetAmount(e.target.value)} placeholder="300" required />
              </Field>
              {Number(budgetSpanMonths) > 1 ? (
                <p className="text-[11px] text-muted-foreground">
                  Covers {formatMonthYear(`${month}-01`, style)} – {formatMonthYear(`${addMonthsToKey(month, Number(budgetSpanMonths) - 1)}-01`, style)}
                  {Number(budgetAmount) > 0
                    ? ` · ${fmt.money(roundMoney(Number(budgetAmount) / Number(budgetSpanMonths)))}/mo`
                    : ""}
                  .
                </p>
              ) : null}
              <Button type="submit" className="mt-1" disabled={pending || !budgetCategory || !budgetAmount}>
                <Plus className="size-4" />
                Save budget
              </Button>
            </form>
          </Panel>
        </TabsContent>

        <TabsContent value="bills" className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <Panel>
            <PanelHead title="Recurring entries" hint="“Record paid” adds an expense, “Record received” adds income, then moves the entry to its next cycle." />
            {finance.isPending ? (
              <p className="mt-6 text-sm text-muted-foreground">Loading your recurring entries…</p>
            ) : bills.length === 0 ? (
              <div className="mt-5">
                <Empty icon={Receipt} title="No recurring entries" hint="Add Miete, Strom, Netflix or the Deutschlandticket, or schedule a salary, stipend or Sperrkonto payout." />
              </div>
            ) : (
              <div className="mt-4 flex flex-col gap-5">
                {billGroups.map((group) => {
                  const groupTitle =
                    group.kind === "due"
                      ? "Due now & next 7 days"
                      : group.kind === "current_month"
                        ? `Later in ${formatMonthYear(`${group.monthKey}-01`, style)}`
                        : formatMonthYear(`${group.monthKey}-01`, style);
                  const summaryParts: string[] = [];
                  if (group.expenseTotal > 0) summaryParts.push(`${fmt.money(group.expenseTotal)} out`);
                  if (group.incomeTotal > 0) summaryParts.push(`+${fmt.money(group.incomeTotal)} in`);
                  return (
                    <div key={group.key}>
                      <div className="mb-1.5 flex items-baseline justify-between gap-2">
                        <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                          {groupTitle}
                        </span>
                        {summaryParts.length > 0 ? (
                          <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                            {summaryParts.join(" · ")}
                          </span>
                        ) : null}
                      </div>
                      <ul className="flex flex-col divide-y divide-border">
                        {group.items.map(({ bill: b, state }) => {
                          const incoming = b.direction === "income";
                          const overdue = state.status === "overdue";
                          const soon = state.status === "due_soon";
                          const paid = state.status === "paid";
                          const scheduled = state.status === "scheduled";
                          return (
                            <li
                              key={b.id}
                              className="-mx-2 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-2 py-3.5 transition-colors hover:bg-secondary/50 sm:flex sm:flex-nowrap"
                            >
                              <span
                                className={cn(
                                  "flex size-10 shrink-0 items-center justify-center rounded-xl",
                                  paid
                                    ? "bg-credit/12 text-credit"
                                    : incoming
                                      ? "bg-credit/12 text-credit"
                                      : overdue
                                        ? "bg-negative/12 text-negative"
                                        : soon
                                          ? "bg-warning/12 text-warning"
                                          : "bg-secondary text-muted-foreground",
                                )}
                              >
                                {paid ? (
                                  <CheckCircle2 className="size-4" />
                                ) : incoming ? (
                                  <ArrowDownLeft className="size-4" />
                                ) : (
                                  <CalendarClock className="size-4" />
                                )}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="min-w-0 break-words text-[14px] font-medium text-display">{b.description}</span>
                                  {paid ? (
                                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-credit/12 px-2 py-0.5 text-[10px] font-semibold text-credit">
                                      <CheckCircle2 className="size-3" />
                                      {t(incoming ? "Received" : "Paid")}
                                    </span>
                                  ) : overdue ? (
                                    <span className="shrink-0 rounded-full bg-negative/12 px-2 py-0.5 text-[10px] font-semibold text-negative">
                                      {t("Overdue")}
                                    </span>
                                  ) : soon ? (
                                    <span className="shrink-0 rounded-full bg-warning/15 px-2 py-0.5 text-[10px] font-semibold text-warning">
                                      {state.daysUntil === 0 ? t("Due today") : `In ${state.daysUntil}d`}
                                    </span>
                                  ) : scheduled ? (
                                    <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                                      {t("Scheduled")}
                                    </span>
                                  ) : null}
                                </div>
                                <div className={cn("mt-0.5 break-words text-[12px]", overdue ? "text-negative" : "text-muted-foreground")}>
                                  {paid ? `Next: ${dates.entry(b.nextDate)}` : dates.entry(b.nextDate)} ·{" "}
                                  {CADENCES.find((c) => c.id === b.cadence)?.label ?? b.cadence} · {b.account}
                                </div>
                              </div>
                              <span
                                className={cn(
                                  "text-[14px] font-semibold tabular-nums",
                                  paid ? "text-muted-foreground" : incoming ? "text-credit" : "text-display",
                                )}
                              >
                                {incoming ? "+" : ""}
                                {fmt.money(b.amount)}
                              </span>
                              <div className="col-span-2 col-start-2 flex items-center gap-1">
                                <Button
                                  type="button"
                                  variant={state.isActionable ? "default" : "outline"}
                                  size="sm"
                                  className="h-8 rounded-lg px-3"
                                  disabled={pending}
                                  onClick={() => void write({ action: "payBill", id: b.id, version: b.version })}
                                >
                                  <Check className="size-3.5" />
                                  {state.isActionable
                                    ? t(incoming ? "Record received" : "Record paid")
                                    : t(incoming ? "Record early" : "Pay early")}
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  className="size-8 rounded-lg px-0"
                                  aria-label={`Edit ${b.description}`}
                                  disabled={pending}
                                  onClick={() => startEditBill(b)}
                                >
                                  <Pencil className="size-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  className="size-8 rounded-lg px-0 hover:bg-destructive/10 hover:text-destructive"
                                  aria-label={`Remove ${b.description}`}
                                  disabled={pending}
                                  onClick={() => void write({ action: "removeBill", id: b.id })}
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>

          <Panel>
            <PanelHead title={editingBillId ? "Edit recurring entry" : "Add a recurring entry"}>
              {editingBillId ? (
                <Button type="button" variant="ghost" size="xs" onClick={resetBillForm}>
                  Cancel
                </Button>
              ) : null}
            </PanelHead>
            <form onSubmit={(e) => void saveBill(e)} className="mt-4 grid gap-3">
              <div className="grid gap-1.5">
                <span className="text-[12px] font-medium text-muted-foreground">{t("Direction")}</span>
                <div className="grid h-10 grid-cols-2 rounded-lg border border-border bg-secondary/70 p-0.5" role="radiogroup" aria-label={t("Direction")}>
                  {([
                    ["expense", "Money out"],
                    ["income", "Money in"],
                  ] as const).map(([direction, label]) => (
                    <button
                      key={direction}
                      type="button"
                      role="radio"
                      aria-checked={bill.direction === direction}
                      onClick={() => setBillDirection(direction)}
                      className={cn("rounded-md text-xs font-medium transition-colors", bill.direction === direction ? "bg-card text-display ring-1 ring-border" : "text-muted-foreground hover:text-display")}
                    >
                      {t(label)}
                    </button>
                  ))}
                </div>
              </div>
              <Field label={t("Description")}>
                <Input
                  maxLength={160}
                  value={bill.description}
                  onChange={(e) => setBill({ ...bill, description: e.target.value })}
                  placeholder={bill.direction === "income" ? "Salary, stipend, Sperrkonto payout…" : "Miete, Strom, Netflix…"}
                  required
                />
              </Field>
              <Field label={`${t("Amount")} (${fmt.currency})`}>
                <Input inputMode="decimal" type="number" min="0.01" max="9999999999.99" step="0.01" value={bill.amount} onChange={(e) => setBill({ ...bill, amount: e.target.value })} required />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t("Account")}>
                  <Choose value={bill.account} onChange={(value) => setBill({ ...bill, account: value })} options={accountOptions} />
                </Field>
                <Field label={t("Category")}>
                  <Choose value={bill.category} onChange={(value) => setBill({ ...bill, category: value })} options={billCategoryOptions} />
                </Field>
              </div>
              <Field label={t("Next date")}>
                <DatePicker value={bill.date} onChange={(date) => setBill({ ...bill, date })} />
              </Field>
              <Field label={t("Repeats")}>
                <Choose
                  value={bill.cadence}
                  onChange={(value) => setBill({ ...bill, cadence: value as Cadence })}
                  options={CADENCES.map((c) => ({ value: c.id, label: t(c.label) }))}
                />
              </Field>
              <Button type="submit" className="mt-1" disabled={pending || !bill.description || !bill.amount || !bill.account || !bill.category}>
                <Plus className="size-4" />
                {editingBillId ? t("Save changes") : t(bill.direction === "income" ? "Add income" : "Add bill")}
              </Button>
            </form>
          </Panel>
        </TabsContent>

        <TabsContent value="student">
          <StudentPlannerTab
            profile={studentProfile}
            funds={sinkingFunds}
            today={today}
            accounts={ledger.accounts.map((a) => a.name)}
            incomeCategories={incomeCategoryNames}
            liquidBalance={liquidBalance}
            billsDueBeforePayout={billsDueBeforePayout}
            openDebtsYouOwe={openDebtsYouOwe}
            pending={pending}
            onWrite={write}
          />
        </TabsContent>

        <TabsContent value="job">
          <JobTrackerTab
            profile={studentProfile}
            shifts={workShifts}
            month={month}
            today={today}
            accounts={ledger.accounts.map((a) => a.name)}
            incomeCategories={incomeCategoryNames}
            pending={pending}
            onWrite={write}
          />
        </TabsContent>

        <TabsContent value="reconcile" className="flex flex-col gap-4">
          <Panel>
            <PanelHead title="Check against your statement" hint="Pick an account and enter the closing balance from your Kontoauszug. Differences stay visible until explained." />
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <Field label="Account">
                <Choose value={account || "__all"} onChange={(value) => setAccount(value === "__all" ? "" : value)} options={[{ value: "__all", label: "All accounts" }, ...accountOptions]} />
              </Field>
              <Field label="Statement closing date">
                <DatePicker value={statementDate} onChange={setStatementDate} />
              </Field>
              <Field label={`Statement closing balance (${fmt.currency})`}>
                <Input inputMode="decimal" type="number" step="0.01" value={statementBalance} onChange={(e) => setStatementBalance(e.target.value)} placeholder="0,00" />
              </Field>
            </div>
            {bankBalance !== null ? (
              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div className="rounded-xl bg-secondary/70 px-3.5 py-3">
                  <div className="text-[12px] text-muted-foreground">Book balance</div>
                  <div className="mt-1 text-[16px] font-semibold tabular-nums text-display">{fmt.money(bankBalance)}</div>
                </div>
                <div className="rounded-xl bg-secondary/70 px-3.5 py-3">
                  <div className="text-[12px] text-muted-foreground">Statement</div>
                  <div className="mt-1 text-[16px] font-semibold tabular-nums text-display">{statementBalance === "" ? "—" : fmt.money(Number(statementBalance))}</div>
                </div>
                <div className={cn("rounded-xl px-3.5 py-3", statementDiff === null ? "bg-secondary/70" : statementDiff === 0 ? "bg-credit/10" : "bg-warning/10")}>
                  <div className="text-[12px] text-muted-foreground">Difference</div>
                  <div className={cn("mt-1 text-[16px] font-semibold tabular-nums", statementDiff === null ? "text-display" : statementDiff === 0 ? "text-credit" : "text-warning")}>
                    {statementDiff === null ? "—" : statementDiff === 0 ? "Matches" : fmt.money(statementDiff)}
                  </div>
                </div>
              </div>
            ) : null}
          </Panel>

          <Panel>
            <PanelHead title="Entries to review" hint={`${rows.length} ${rows.length === 1 ? "entry" : "entries"} up to ${dates.entry(statementDate)}`}>
              <div className="flex h-8 items-center rounded-lg border border-border bg-secondary/70 p-0.5" role="group" aria-label="Filter">
                {[
                  [true, "Unreviewed"],
                  [false, "All"],
                ].map(([value, text]) => (
                  <button
                    key={String(value)}
                    type="button"
                    aria-pressed={onlyUnreviewed === value}
                    onClick={() => setOnlyUnreviewed(value as boolean)}
                    className={cn("h-full rounded-md px-2.5 text-xs font-medium", onlyUnreviewed === value ? "bg-card text-display ring-1 ring-border" : "text-muted-foreground hover:text-display")}
                  >
                    {text as string}
                  </button>
                ))}
              </div>
            </PanelHead>
            {rows.length === 0 ? (
              <div className="mt-5">
                <Empty icon={Check} title="All reviewed" hint="Every entry up to this date has been checked." />
              </div>
            ) : (
              <ul className="mt-3 flex flex-col divide-y divide-border">
                {rows.slice(0, 100).map((r) => (
                  <li key={r.id} className="flex items-center gap-3 py-2.5">
                    <button className="flex min-w-0 flex-1 items-center gap-3 text-left" type="button" onClick={() => openEdit(r)}>
                      <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: colorOf.get(r.category) ?? "var(--input)" }} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-[13px] font-medium text-display">{r.merchant}</span>
                          {duplicates.has(r.id) ? <span className="shrink-0 rounded-md bg-warning/12 px-1.5 py-0.5 text-[10px] font-semibold text-warning">Possible duplicate</span> : null}
                          {r.type === "transfer" && !r.destinationAccount ? (
                            <span className="shrink-0 rounded-md bg-secondary px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">Unclassified transfer</span>
                          ) : null}
                        </span>
                        <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">
                          {dates.entry(r.date)} · {r.account}
                          {r.destinationAccount ? ` → ${r.destinationAccount}` : ""} · {r.category}
                        </span>
                      </span>
                      <span className={cn("shrink-0 text-[13px] font-semibold tabular-nums", r.type === "income" ? "text-credit" : "text-display")}>
                        {fmt.money(r.amount, r.type === "income" ? "in" : r.type === "expense" ? "out" : "plain")}
                      </span>
                    </button>
                    <Button
                      type="button"
                      variant={r.reconciledAt ? "ghost" : "outline"}
                      size="sm"
                      className="h-8 shrink-0 rounded-lg px-2.5 text-xs"
                      disabled={pending}
                      onClick={() => void write({ action: "reconcile", id: r.id, reviewed: !r.reconciledAt, updatedAt: r.updatedAt })}
                    >
                      {r.reconciledAt ? "Undo" : (
                        <>
                          <Check className="size-3.5" />
                          Reviewed
                        </>
                      )}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {rows.length > 100 ? <p className="mt-3 text-[13px] text-muted-foreground">Showing 100 of {rows.length}. Pick an account to narrow the list.</p> : null}
          </Panel>

          {diffs.length > 0 ? (
            <Panel>
              <PanelHead title="Linked payment differences" hint="For itemized receipts, the difference can be items you kept personal. Other mismatches may need review." />
              <ul className="mt-3 flex flex-col divide-y divide-border">
                {diffs.map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                    <span className="min-w-0 truncate font-medium text-display">{row.label}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      bank {fmt.money(row.bank)} · shared {fmt.money(row.shared)} · <span className="font-semibold text-warning">{fmt.money(row.difference)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </TabsContent>

        <TabsContent value="journal">
          <Panel>
            <PanelHead title="Journal history" hint="Latest 50 events. Positive postings are debits, negative are credits. Edits append reversals instead of rewriting history." />
            {(finance.data?.journal.length ?? 0) === 0 ? (
              <div className="mt-5">
                <Empty icon={ScrollText} title="No journal entries yet" hint="Every change to your book is recorded here." />
              </div>
            ) : (
              <ul className="mt-3 flex flex-col divide-y divide-border">
                {finance.data?.journal.map((j) => (
                  <li key={j.id}>
                    <details className="group">
                      <summary className="flex cursor-pointer list-none items-center gap-3 py-3 [&::-webkit-details-marker]:hidden">
                        <ChevronDown className="size-4 shrink-0 -rotate-90 text-muted-foreground transition-transform group-open:rotate-0" />
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-display">{j.description}</span>
                        <span className="shrink-0 rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{j.action}</span>
                        <span className="w-24 shrink-0 text-right text-[12px] text-muted-foreground">{j.date === "0001-01-01" ? "Opening" : dates.entry(j.date)}</span>
                      </summary>
                      <ul className="mb-3 ml-7 grid gap-1 rounded-xl bg-secondary/60 px-3.5 py-2.5 text-[12px]">
                        {j.postings.map((p) => (
                          <li key={p.id} className="flex items-center justify-between gap-3">
                            <span className="truncate text-muted-foreground">
                              {p.accountKey.startsWith("asset:") ? (ledger.accounts.find((a) => `asset:${a.id}` === p.accountKey)?.name ?? p.accountKey) : p.accountKey}
                            </span>
                            <span className={cn("shrink-0 font-mono tabular-nums", p.amount < 0 ? "text-negative" : "text-display")}>{fmt.money(p.amount)}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </TabsContent>
      </Tabs>
    </div>
  );
}
