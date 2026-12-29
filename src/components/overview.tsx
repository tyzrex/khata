"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  EyeOff,
  HandCoins,
  LayoutGrid,
  PiggyBank,
  Plus,
  Scale,
  Sparkles,
  Users,
} from "lucide-react";
import { DailyHome } from "@/components/daily-home";
import { DashboardInsights } from "@/components/dashboard-insights";
import { useFrame } from "@/components/app-frame";
import { useLanguage } from "@/components/use-language";
import { CardHead } from "@/components/card-head";
import { BalanceTrajectoryChart, buildMonthlyTrend, MonthlyTrendChart, WeekdaySpendChart } from "@/components/analytics-charts";
import { CashFlowChart } from "@/components/cash-flow-chart";
import { BalanceWave, CategoryBars, EntryTile, Panel, ProgressRing, SetupChecklist, StatCard, StatMeta, type SetupStep } from "@/components/dashboard-parts";
import { dashboardDebts } from "@/components/dashboard-shares";
import { DateRangeBar } from "@/components/date-range-bar";
import { Donut } from "@/components/donut";
import { accountsQuery, summaryQuery, transactionsQuery } from "@/components/ledger-query";
import { NotificationFeedCard } from "@/components/notification-feed-card";
import { QuickLogBar } from "@/components/quick-log-bar";
import { SegmentBar } from "@/components/segment-bar";
import { SmartAlertsCard } from "@/components/smart-alerts-card";
import { AvatarStack, GroupTile, PersonAvatar } from "@/components/splits-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDateFormat } from "@/components/use-date-style";
import { useLiveFxRates } from "@/components/use-fx";
import { useMoneyFormat } from "@/components/use-money-format";
import { usePrivacy } from "@/components/use-privacy";
import type { FinanceData } from "@/db/finance";
import type { ShareBook } from "@/db/shares";
import { requestJson } from "@/lib/api-client";
import { computeSmartAlerts } from "@/lib/alerts";
import {
  addDays,
  balanceTrail,
  change,
  comparisonRanges,
  computeAccountSummaries,
  computeStats,
  dataBounds,
  describeRange,
  rangeFor,
  shiftAnchor,
  type Money,
  type RangeKind,
} from "@/lib/dashboard";
import { activeBudgetsForMonth, budgetMonthlyLimit, classifyRecurringBill, personalSpending, spentForBudgetWindow } from "@/lib/finance";
import { SWATCHES } from "@/lib/constants";
import { formatMoney, formatMonthYear } from "@/lib/format";
import { convertToBase, effectiveAccountCurrency } from "@/lib/fx";
import { roundMoney } from "@/lib/money";
import { computeJobSummary, computeSinkingFundPace, computeSperrkontoRunway, DEFAULT_STUDENT_PROFILE } from "@/lib/student-planner";
import { toast } from "@/lib/status";
import type { AccountDto, CategoryDto, TransactionDto } from "@/lib/types";
import { ledgerQuery, type DashboardState } from "@/lib/url-state";
import { cn } from "cn";

type DashboardTab = "board" | "analytics" | "accounts";
type SpendingBasis = "cash" | "personal";

const ACCOUNT_COLORS = ["#7461ff", "#14a058", "#f59e0b", "#0ea5e9", "#ec4899", "#a1a1ad"];
const FALLBACK_COLORS = SWATCHES;

function deltaText(fraction: number | null) {
  if (fraction === null || !Number.isFinite(fraction)) return null;
  const pct = Math.round(fraction * 100);
  if (pct === 0) return { label: "0%", positive: true, neutral: true };
  return {
    label: `${pct > 0 ? "+" : "−"}${Math.abs(pct)}%`,
    positive: pct > 0,
    neutral: false,
  };
}

function compareText(kind: RangeKind) {
  if (kind === "week") return "last week";
  if (kind === "month") return "last month";
  if (kind === "year") return "last year";
  return "previous period";
}

function StatusBadge({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "good" | "warning" | "over" | "brand" | "neutral";
}) {
  const styles = {
    good: "bg-credit/15 text-credit border-credit/20",
    warning: "bg-warning/15 text-warning border-warning/20",
    over: "bg-negative/15 text-negative border-negative/20",
    brand: "bg-brand/15 text-brand border-brand/20",
    neutral: "bg-secondary text-muted-foreground border-border",
  }[tone];

  return (
    <Badge variant="outline" className={cn("h-5 rounded-md border px-1.5 text-[11px] font-medium", styles)}>
      {label}
    </Badge>
  );
}

export function Overview({
  transactions,
  categories,
  accounts: ledgerAccounts,
  today,
  book,
  period,
  onPeriod,
  onLedger,
  onAdd,
  onQuickSave,
  onUndo,
  onEdit,
  onSplit,
  onSample,
  onBalances,
  onFriends,
  onGroups,
}: {
  transactions: TransactionDto[];
  categories: CategoryDto[];
  accounts: AccountDto[];
  today: string;
  book: ShareBook | null;
  period: DashboardState;
  onPeriod: (next: DashboardState) => void;
  onLedger: (href?: string) => void;
  onAdd: () => void;
  onQuickSave?: (input: unknown) => Promise<string>;
  onUndo?: (id: string) => Promise<void>;
  onEdit: (tx: TransactionDto) => void;
  onSplit: () => void;
  onSample: () => void;
  onBalances: () => void;
  onFriends: () => void;
  onGroups: () => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const dates = useDateFormat();
  const fmt = useMoneyFormat();
  const style = dates.style;

  const [activeTab, setActiveTab] = useState<DashboardTab>("board");
  const [spendingView, setSpendingView] = useState<SpendingBasis>("cash");
  const [activeSlice, setActiveSlice] = useState<string | null>(null);
  const { hidden, toggleHidden } = usePrivacy();

  const showMoney = (amount: number, moneyStyle: "plain" | "in" | "out" = "plain") =>
    hidden ? "XXXX.XX" : fmt.money(amount, moneyStyle);
  const showShortMoney = (amount: number, moneyStyle: "plain" | "in" | "out" = "plain") =>
    hidden ? "XXXX.XX" : fmt.money(amount, moneyStyle);
  const showFormatted = (text: string) => (hidden ? "XXXX.XX" : text);
  const { user } = useFrame();
  const { t } = useLanguage();

  const finance = useQuery({
    queryKey: ["finance"],
    queryFn: () => requestJson<FinanceData>("/api/finance"),
  });

  const payBill = useMutation({
    mutationFn: (bill: { id: string; version: number; direction?: string }) =>
      requestJson("/api/finance", { method: "POST", json: { action: "payBill", id: bill.id, version: bill.version } }),
    onSuccess: async (_data, bill) => {
      toast.success(bill.direction === "income" ? "Income recorded" : "Bill marked as paid");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["finance"] }),
        queryClient.invalidateQueries({ queryKey: accountsQuery.queryKey }),
        queryClient.invalidateQueries({ queryKey: summaryQuery.queryKey }),
        queryClient.invalidateQueries({ queryKey: transactionsQuery.queryKey }),
      ]);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not record this entry");
    },
  });

  const bounds = useMemo(() => dataBounds(transactions, today), [transactions, today]);
  const range = useMemo(
    () => rangeFor(period.kind, period.anchor, { custom: period.custom, all: bounds }, style.calendar),
    [period.kind, period.anchor, period.custom, bounds, style.calendar],
  );
  const reportRows = useMemo<Money[]>(
    () => (spendingView === "personal" && book ? personalSpending(transactions, book) : transactions),
    [spendingView, book, transactions],
  );
  const stats = useMemo(() => computeStats(reportRows, range, today, style), [reportRows, range, today, style]);
  const comparison = useMemo(
    () => comparisonRanges(period.kind, range, today, style.calendar),
    [period.kind, range, today, style.calendar],
  );
  const currentComparison = useMemo(
    () => (comparison ? computeStats(reportRows, comparison.current, today, style) : null),
    [reportRows, comparison, today, style],
  );
  const previous = useMemo(
    () => (comparison ? computeStats(reportRows, comparison.previous, today, style) : null),
    [reportRows, comparison, today, style],
  );
  const chartPrevious = useMemo(
    () =>
      previous
        ? period.kind === "week" || period.kind === "month" || period.kind === "year"
          ? computeStats(reportRows, rangeFor(period.kind, shiftAnchor(period.kind, period.anchor, -1, style.calendar), {}, style.calendar), today, style).series
          : previous.series
        : undefined,
    [previous, period.kind, period.anchor, reportRows, today, style],
  );

  const hasForeignAccounts = ledgerAccounts.some((item) => Boolean(item.currency && item.currency.toUpperCase() !== fmt.currency));
  const fxQuery = useLiveFxRates(fmt.currency, hasForeignAccounts);
  const fxRates = useMemo(() => fxQuery.data?.rates ?? {}, [fxQuery.data?.rates]);

  const accounts = useMemo(
    () => computeAccountSummaries(transactions, ledgerAccounts, fmt.currency, fxRates),
    [transactions, ledgerAccounts, fmt.currency, fxRates],
  );
  const totalBalance = useMemo(() => roundMoney(accounts.reduce((sum, item) => sum + item.expectedBaseBalance, 0)), [accounts]);
  const anyLiveFxAccounts = useMemo(() => accounts.some((item) => item.estimatedWithLiveFx), [accounts]);
  const openingTotal = useMemo(
    () =>
      roundMoney(
        ledgerAccounts.reduce((sum, item) => {
          const cur = effectiveAccountCurrency(item, fmt.currency);
          const opening = item.openingBalance ?? 0;
          if (cur === fmt.currency) return sum + opening;
          return sum + (convertToBase(opening, cur, fmt.currency, fxRates) ?? opening);
        }, 0),
      ),
    [ledgerAccounts, fmt.currency, fxRates],
  );
  const trail = useMemo(
    () => balanceTrail(transactions, stats.series, range.end, today, openingTotal),
    [transactions, stats.series, range.end, today, openingTotal],
  );

  const colors = useMemo(() => new Map(categories.map((cat) => [cat.name, cat.color])), [categories]);
  const label = describeRange(period.kind, range, style);
  const stepping = period.kind === "week" || period.kind === "month" || period.kind === "year";
  const canNext = stepping && range.end < today;
  const compare = compareText(period.kind);

  const debts = useMemo(() => (book ? dashboardDebts(book) : []), [book]);
  const linkedTxIds = useMemo(() => new Set(book?.links.map((link) => link.transactionId) ?? []), [book]);

  const inPeriod = useMemo(
    () =>
      transactions
        .filter((tx) => tx.date >= range.start && tx.date <= range.end)
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
    [transactions, range.start, range.end],
  );

  const sortedBills = useMemo(
    () => [...(finance.data?.bills ?? [])].sort((a, b) => a.nextDate.localeCompare(b.nextDate) || b.amount - a.amount),
    [finance.data?.bills],
  );

  const activeMonth = range.end.slice(0, 7);
  const { monthKey: budgetMonth, budgets: activeBudgets } = useMemo(
    () => activeBudgetsForMonth(finance.data?.budgets ?? [], activeMonth),
    [finance.data?.budgets, activeMonth],
  );

  const friendNames = useMemo(() => {
    if (!book) return [];
    const own = book.people.filter((p) => !p.isSelf).map((p) => p.name);
    const joined = book.joinedGroups.filter((g) => g.kind === "direct").map((g) => g.name);
    return [...new Set([...own, ...joined])];
  }, [book]);

  const youOweTotal = useMemo(
    () => roundMoney(debts.filter((d) => !d.incoming).reduce((sum, d) => sum + d.amount, 0)),
    [debts],
  );
  const youAreOwedTotal = useMemo(
    () => roundMoney(debts.filter((d) => d.incoming).reduce((sum, d) => sum + d.amount, 0)),
    [debts],
  );
  const afterSplits = roundMoney(totalBalance + youAreOwedTotal - youOweTotal);

  const trailMove =
    trail.length >= 2 && Math.abs(trail[0]!.balance) >= 0.01
      ? change(trail[trail.length - 1]!.balance, trail[0]!.balance)
      : null;
  const balanceDelta = deltaText(trailMove);

  const incomeDelta = useMemo(
    () => (currentComparison && previous ? deltaText(change(currentComparison.income, previous.income)) : null),
    [currentComparison, previous],
  );
  const spentDelta = useMemo(
    () => (currentComparison && previous ? deltaText(change(currentComparison.spent, previous.spent)) : null),
    [currentComparison, previous],
  );

  const donutSlices = useMemo(
    () =>
      stats.byCategory.slice(0, 6).map((cat, idx) => ({
        name: cat.category,
        value: cat.amount,
        color: colors.get(cat.category) ?? FALLBACK_COLORS[idx % FALLBACK_COLORS.length]!,
      })),
    [stats.byCategory, colors],
  );
  const prevCategoryMap = useMemo(
    () => new Map((previous?.byCategory ?? []).map((item) => [item.category, item.amount])),
    [previous],
  );

  const maxAccount = Math.max(1, ...accounts.map((a) => Math.max(0, a.expectedBaseBalance)));
  const maxMerchant = Math.max(1, ...stats.topMerchants.map((m) => m.amount));

  const insights = useMemo(() => {
    const list: { title: string; detail: string; tone: "good" | "warning" | "over" | "neutral" }[] = [];
    if (stats.biggest) {
      list.push({
        title: "Largest expense",
        detail: `${stats.biggest.merchant || stats.biggest.category} (${hidden ? "XXXX.XX" : fmt.money(stats.biggest.amount)}) on ${dates.entry(stats.biggest.date)}.`,
        tone: "neutral",
      });
    }
    if (stats.byCategory[0]) {
      const top = stats.byCategory[0];
      list.push({
        title: `Top category: ${top.category}`,
        detail: `${Math.round(top.share * 100)}% of spending (${hidden ? "XXXX.XX" : fmt.money(top.amount)} across ${top.count} ${top.count === 1 ? "entry" : "entries"}).`,
        tone: top.share > 0.5 ? "warning" : "neutral",
      });
    }
    if (stats.savingsRate !== null) {
      const ratePct = Math.round(stats.savingsRate * 100);
      list.push({
        title: ratePct >= 0 ? `Saved ${hidden ? "XX" : ratePct}% of income` : "Spending exceeded income",
        detail:
          ratePct >= 0
            ? `You kept ${hidden ? "XXXX.XX" : fmt.money(stats.net)} from ${hidden ? "XXXX.XX" : fmt.money(stats.income)} earned in ${label}.`
            : `Outflows were ${hidden ? "XXXX.XX" : fmt.money(Math.abs(stats.net))} higher than income in ${label}.`,
        tone: ratePct >= 20 ? "good" : ratePct >= 0 ? "warning" : "over",
      });
    }
    if (youAreOwedTotal > 0 || youOweTotal > 0) {
      list.push({
        title: "Open split balances",
        detail: `${hidden ? "XXXX.XX" : fmt.money(youAreOwedTotal)} owed to you · ${hidden ? "XXXX.XX" : fmt.money(youOweTotal)} you owe.`,
        tone: youAreOwedTotal >= youOweTotal ? "good" : "warning",
      });
    }
    return list;
  }, [stats, fmt, dates, label, youAreOwedTotal, youOweTotal, hidden]);

  const smartSummary = useMemo(
    () =>
      computeSmartAlerts({
        transactions,
        budgets: finance.data?.budgets ?? [],
        bills: finance.data?.bills ?? [],
        studentProfile: finance.data?.studentProfile ?? null,
        shifts: finance.data?.workShifts ?? [],
        book,
        today,
        formatAmount: (n) => (hidden ? "XXXX.XX" : fmt.money(n)),
      }),
    [transactions, finance.data, book, today, hidden, fmt],
  );

  function updatePeriod(patch: Partial<DashboardState>) {
    onPeriod({ ...period, ...patch });
  }

  function ledgerHref(filters: { category?: string; account?: string; merchant?: string; type?: "expense" | "income" | "transfer" }) {
    return `/ledger${ledgerQuery({
      q: "",
      from: period.kind === "all" ? "" : range.start,
      to: period.kind === "all" ? "" : range.end,
      type: filters.type ?? "",
      category: filters.category ?? "",
      account: filters.account ?? "",
      merchant: filters.merchant ?? "",
    })}`;
  }

  const hasAnyData =
    transactions.length > 0 ||
    (book ? book.expenses.length > 0 || book.joinedGroups.some((g) => g.expenses.length > 0) : false) ||
    sortedBills.length > 0 ||
    activeBudgets.length > 0;

  if (!hasAnyData) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-display">Financial overview</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Your personal ledger, recurring bills, monthly budgets, and shared splits.
            </p>
          </div>
          <DateRangeBar
            kind={period.kind}
            label={label}
            today={today}
            anchor={period.anchor}
            custom={period.custom}
            canNext={canNext}
            onKind={(kind) => updatePeriod({ kind })}
            onShift={(dir) => updatePeriod({ anchor: shiftAnchor(period.kind, period.anchor, dir, style.calendar) })}
            onAnchor={(anchor) => updatePeriod({ anchor })}
            onCustom={(custom) => updatePeriod({ kind: "custom", custom })}
          />
        </div>

        <Card className="relative overflow-hidden rounded-3xl border border-border bg-card p-6 shadow-card sm:p-10">
          <div className="hero-bloom hero-bloom-a" aria-hidden />
          <div className="hero-bloom hero-bloom-b" aria-hidden />
          <CardContent className="relative mx-auto max-w-xl p-0 text-center">
            <div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-brand/15 text-brand">
              <Sparkles className="size-6" />
            </div>
            <h2 className="mt-4 text-xl font-semibold text-display">Start your {fmt.currency} ledger</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              First, <Link className="text-interactive underline" href="/settings">check your currency and time zone</Link> and <Link className="text-interactive underline" href="/accounts">set opening balances</Link>. Recording money locks your base currency. Sample entries also go into this ledger.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              <Button type="button" onClick={onAdd}>
                <Plus className="size-4" />
                Add first entry
              </Button>
              <Button type="button" variant="outline" onClick={onSplit}>
                <HandCoins className="size-4" />
                Split an expense
              </Button>
              <Button type="button" variant="ghost" onClick={onSample}>
                Load sample week
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const recent = inPeriod.slice(0, 6);
  const categoryBars = stats.byCategory.slice(0, 5).map((cat, idx) => ({
    name: cat.category,
    amount: cat.amount,
    share: cat.share,
    color: colors.get(cat.category) ?? FALLBACK_COLORS[idx % FALLBACK_COLORS.length]!,
  }));
  const firstName = user.name.trim().split(/\s+/)[0] || "there";
  const tabs = [
    { id: "board", label: "Summary", icon: LayoutGrid },
    { id: "analytics", label: "Analytics", icon: BarChart3 },
    { id: "accounts", label: "Accounts & splits", icon: Scale },
  ] as const;

  const billsDue = sortedBills.filter((bill) => bill.direction !== "income" && bill.nextDate <= addDays(today, 30));
  const billsDueTotal = roundMoney(billsDue.reduce((sum, bill) => sum + bill.amount, 0));
  const rankedAccounts = [...accounts].sort((a, b) => b.expectedBaseBalance - a.expectedBaseBalance);
  const positiveTotal = rankedAccounts.reduce((sum, item) => sum + Math.max(0, item.expectedBaseBalance), 0);
  const savedPct = stats.savingsRate === null ? null : Math.round(stats.savingsRate * 100);
  const setupSteps: SetupStep[] = [
    { label: "Add your accounts", hint: "Banks, wallets and cash", done: ledgerAccounts.length > 0, href: "/accounts" },
    { label: "Record your income", hint: "Salary or any money coming in", done: transactions.some((tx) => tx.type === "income" && tx.source !== "refund"), onClick: onAdd },
    { label: "Set a monthly budget", hint: "A spending limit per category", done: (finance.data?.budgets.length ?? 0) > 0, href: "/finance" },
    { label: "Add a recurring bill", hint: "Rent, utilities, subscriptions", done: (finance.data?.bills.length ?? 0) > 0, href: "/finance" },
    { label: "Split with a friend", hint: "Share costs and settle up later", done: friendNames.length > 0, onClick: onSplit },
  ];
  const showSetup = finance.isSuccess && setupSteps.some((step) => !step.done);
  const insightCard = (
    <section className="relative overflow-hidden rounded-3xl bg-card p-5 shadow-card">
      <div className="hero-bloom hero-bloom-a" aria-hidden />
      <div className="relative">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-lg bg-brand/12 text-brand-tint">
            <Sparkles className="size-4" />
          </span>
          <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-display">{label}, summarized</h2>
        </div>
        {insights.length === 0 ? (
          <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">Add a few entries to surface highlights here.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {insights.slice(0, 3).map((item) => (
              <li key={item.title} className="flex gap-2.5 text-[13px] leading-relaxed text-muted-foreground">
                <span
                  className={cn(
                    "mt-[7px] size-1.5 shrink-0 rounded-full",
                    item.tone === "good" ? "bg-credit" : item.tone === "over" ? "bg-negative" : item.tone === "warning" ? "bg-warning" : "bg-brand-tint",
                  )}
                  aria-hidden
                />
                <span>
                  <span className="font-medium text-display">{item.title}.</span> {item.detail}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex items-center gap-2">
          <Button type="button" variant="dark" size="sm" className="h-8 rounded-lg px-3" onClick={() => setActiveTab("analytics")}>
            {t("View analytics")}
          </Button>
          <Button type="button" variant="ghost" size="sm" className="h-8 min-h-8 px-2 text-[13px]" onClick={() => onLedger()}>
            {t("Open ledger")}
          </Button>
        </div>
      </div>
    </section>
  );

  return (
    <div className="min-w-0 space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] text-muted-foreground">{t("Welcome back")}, {firstName}</p>
          <h1 className="display mt-1 text-[22px] sm:text-[26px]">{t("Financial overview")}</h1>
        </div>

        <div className="hidden flex-wrap items-center gap-2 sm:flex">
          <Button
            type="button"
            variant={hidden ? "secondary" : "outline"}
            size="sm"
            className="h-8 rounded-full px-3"
            aria-pressed={hidden}
            onClick={toggleHidden}
          >
            {hidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            {hidden ? t("Show balances") : t("Hide balances")}
          </Button>
          {friendNames.length > 0 ? (
            <button
              type="button"
              onClick={onFriends}
              className="flex items-center gap-2 rounded-full border border-border bg-card py-1 pr-3 pl-1.5 shadow-xs transition-colors hover:bg-secondary"
              title="View friends and splits"
            >
              <AvatarStack names={friendNames} max={3} />
              <span className="text-xs font-medium text-muted-foreground">
                {friendNames.length} {friendNames.length === 1 ? "friend" : "friends"}
              </span>
            </button>
          ) : (
            <Button type="button" variant="outline" size="sm" className="h-8 rounded-full px-3" onClick={onFriends}>
              <Users className="size-3.5" />
              {t("Invite friends")}
            </Button>
          )}
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as DashboardTab)} className="gap-4 sm:gap-6">
        <div className="flex flex-col gap-2 border-b border-border lg:flex-row lg:items-end lg:justify-between lg:gap-4">
          <TabsList variant="line" className="min-h-12! w-full justify-start gap-5 overflow-x-auto overflow-y-hidden no-scrollbar p-0 lg:w-auto lg:overflow-visible">
            {tabs.map((tab) => (
              <TabsTrigger
                key={tab.id}
                value={tab.id}
                className="h-12 flex-none gap-1.5 px-0.5 text-[13px] text-muted-foreground after:bottom-0! after:bg-brand-tint! data-active:text-display"
              >
                <tab.icon className="size-3.5" />
                {t(tab.label)}
              </TabsTrigger>
            ))}
          </TabsList>

          <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-2 pb-3 min-[400px]:grid-cols-2 lg:flex lg:flex-nowrap">
            <div className="flex h-10 w-full min-w-0 items-center rounded-lg border border-border bg-card p-0.5 lg:h-8 lg:w-auto" role="group" aria-label="Spending basis">
              {(
                [
                  ["cash", "Cash paid"],
                  ["personal", "Your share"],
                ] as const
              ).map(([id, text]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={spendingView === id}
                  onClick={() => setSpendingView(id)}
                  className={cn(
                    "h-full min-w-0 flex-1 rounded-md px-1.5 text-[11px] font-medium whitespace-nowrap transition-colors lg:flex-none lg:px-2.5 lg:text-xs",
                    spendingView === id ? "bg-secondary text-display" : "text-muted-foreground hover:text-display",
                  )}
                >
                  {t(text)}
                </button>
              ))}
            </div>

            <DateRangeBar
              compact
              kind={period.kind}
              label={label}
              today={today}
              anchor={period.anchor}
              custom={period.custom}
              canNext={canNext}
              onKind={(kind) => updatePeriod({ kind })}
              onShift={(dir) => updatePeriod({ anchor: shiftAnchor(period.kind, period.anchor, dir, style.calendar) })}
              onAnchor={(anchor) => updatePeriod({ anchor })}
              onCustom={(custom) => updatePeriod({ kind: "custom", custom })}
            />
          </div>
        </div>

        <TabsContent value="board" className="space-y-4 2xl:space-y-5">
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-12 2xl:gap-5" aria-label="Key figures">
            <div className="hero-ink relative flex min-h-40 sm:min-h-56 flex-col overflow-hidden rounded-3xl p-5 sm:p-6 xl:col-span-4">
              <BalanceWave points={trail} />
              <div className="relative flex items-center justify-between gap-2">
                <span className="flex items-center gap-1 text-[13px] font-medium text-white/70">
                  {t("Your balance")}
                  <button
                    type="button"
                    onClick={toggleHidden}
                    aria-label={hidden ? "Show balance" : "Hide balance"}
                    className="flex size-7 items-center justify-center rounded-md text-white/60 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    {hidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                  </button>
                </span>
                <Link href="/accounts" className="hero-glass rounded-full px-2.5 py-1 text-[11px] font-medium">
                  {accounts.length} {accounts.length === 1 ? "account" : "accounts"}
                </Link>
              </div>

              <div className="relative mt-2 truncate text-[34px] leading-none font-semibold tracking-[-0.035em] tabular-nums sm:text-[40px] xl:text-[34px] 2xl:text-[40px]">
                {hidden ? "XXXX.XX" : fmt.money(totalBalance)}
              </div>
              <p className="relative mt-2.5 truncate text-[13px] text-white/60">
                {balanceDelta && !balanceDelta.neutral ? (
                  <>
                    <span className={cn("font-medium", balanceDelta.positive ? "text-[#5ee6a0]" : "text-[#ff8f94]")}>
                      {balanceDelta.positive ? "↑" : "↓"} {balanceDelta.label.replace(/^[+−]/, "")}
                    </span>{" "}
                    across {label}
                  </>
                ) : (
                  t("Across all your accounts")
                )}
              </p>

              <div className="relative mt-auto flex flex-wrap items-center gap-2 pt-3 sm:pt-6">
                <button type="button" onClick={onAdd} className="hero-glass hidden h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium md:inline-flex">
                  <Plus className="size-4" />
                  {t("Add entry")}
                </button>
                <button type="button" onClick={onSplit} className="hero-glass inline-flex h-11 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium md:h-9">
                  <HandCoins className="size-4" />
                  {t("Split expense")}
                </button>
                {youOweTotal > 0 || youAreOwedTotal > 0 ? (
                  <span className="ml-auto hidden text-[12px] text-white/55 sm:inline xl:hidden 2xl:inline">
                    {hidden ? "XXXX.XX" : fmt.money(afterSplits)} after splits
                  </span>
                ) : null}
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-2 md:hidden" aria-label="Period totals">
              {[
                { label: "Income", amount: stats.income },
                { label: spendingView === "cash" ? "Spending" : "Your share", amount: stats.spent },
                { label: "Net cash flow", amount: stats.net },
                { label: "Refunds", amount: stats.refunds },
              ].map(({ label, amount }) => (
                <div key={label} className="min-w-0 rounded-xl bg-card px-3 py-2.5 shadow-card">
                  <dt className="text-xs text-muted-foreground">{t(label)}</dt>
                  <dd className="mt-1 wrap-anywhere text-[17px] font-semibold tabular-nums text-display">{showMoney(amount)}</dd>
                </div>
              ))}
            </dl>
            <div className="hidden grid-cols-3 gap-4 md:grid xl:col-span-8 2xl:gap-5">
              <StatCard
                label="Income"
                icon={ArrowDownLeft}
                tone="credit"
                value={showMoney(stats.income)}
                foot={
                  incomeDelta && !incomeDelta.neutral ? (
                    <>
                      <span className={cn("font-medium", incomeDelta.positive ? "text-credit" : "text-negative")}>
                        {incomeDelta.positive ? "↗" : "↘"} {incomeDelta.label}
                      </span>{" "}
                      vs {compare}
                    </>
                  ) : (
                    `${stats.creditCount} ${stats.creditCount === 1 ? "deposit" : "deposits"} in ${label}`
                  )
                }
              >
                {stats.refunds > 0
                  ? <StatMeta label="Refunds received" value={showMoney(stats.refunds)} />
                  : <StatMeta label="Average deposit" value={stats.creditCount > 0 ? showMoney(roundMoney(stats.credits / stats.creditCount)) : "—"} />}
              </StatCard>

              <StatCard
                label={spendingView === "cash" ? "Spending" : "Your share"}
                icon={CreditCard}
                tone="negative"
                value={showMoney(stats.spent)}
                foot={
                  spentDelta && !spentDelta.neutral ? (
                    <>
                      <span className={cn("font-medium", spentDelta.positive ? "text-negative" : "text-credit")}>
                        {spentDelta.positive ? "↗" : "↘"} {spentDelta.label}
                      </span>{" "}
                      vs {compare}
                    </>
                  ) : (
                    `${stats.expenseCount} ${stats.expenseCount === 1 ? "expense" : "expenses"} · ${showShortMoney(stats.avgDaily)}/day`
                  )
                }
              >
                {stats.projected !== null ? (
                  <StatMeta label="Projected" value={showMoney(stats.projected)} />
                ) : (
                  <StatMeta label="Daily average" value={showMoney(stats.avgDaily)} />
                )}
              </StatCard>

              <StatCard
                label="Net saved"
                icon={PiggyBank}
                tone={stats.net >= 0 ? "brand" : "warning"}
                value={showMoney(stats.net)}
                foot={savedPct === null ? "Nothing came in this period" : savedPct >= 0 ? `Kept ${hidden ? "••" : savedPct}% of what came in` : "Spent more than came in"}
              >
                <div className="flex h-4 items-center gap-3">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary" role="presentation">
                    <div
                      className={cn("h-full rounded-full transition-[width] duration-500", savedPct === null ? "" : savedPct >= 20 ? "bg-credit" : savedPct >= 0 ? "bg-warning" : "bg-negative")}
                      style={{ width: `${savedPct === null ? 0 : Math.max(4, Math.min(100, Math.abs(savedPct)))}%` }}
                    />
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground">{savedPct === null ? "—" : hidden ? "••%" : `${savedPct}%`}</span>
                </div>
              </StatCard>
            </div>
          </section>

          {onQuickSave ? (
            <QuickLogBar
              today={today}
              categories={categories}
              accounts={ledgerAccounts}
              onQuickSave={onQuickSave}
              onUndo={onUndo}
            />
          ) : null}

          {finance.data && (
            <DailyHome today={today} rows={transactions} accounts={ledgerAccounts} book={book} finance={finance.data} rates={fxRates} />
          )}

          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12 2xl:gap-5">
            <div className="flex min-w-0 flex-col gap-4 xl:col-span-8 2xl:gap-5">
              <Panel>
                <CardHead
                  title="Cash flow"
                  hint={
                    stats.projected !== null
                      ? `${showShortMoney(stats.avgDaily)} a day on average · heading for ${showShortMoney(stats.projected)}`
                      : `${showShortMoney(stats.avgDaily)} a day on average over ${stats.days} days`
                  }
                  action="Ledger"
                  onAction={() => onLedger()}
                />
                <div className="mt-4">
                  <CashFlowChart buckets={stats.series} previous={chartPrevious} today={today} average={stats.avgDaily} compareLabel={compare} height={200} />
                </div>
              </Panel>

              <DashboardInsights
                stats={stats} comparison={currentComparison} previous={previous} today={today} personal={spendingView === "personal"}
                onCategory={(category) => onLedger(ledgerHref({ category, type: "expense" }))}
              />
              <SmartAlertsCard alerts={smartSummary.alerts} digest={smartSummary.weeklyDigest} />

              {(() => {
                const profile = finance.data?.studentProfile ?? DEFAULT_STUDENT_PROFILE;
                const funds = finance.data?.sinkingFunds ?? [];
                const shifts = finance.data?.workShifts ?? [];
                const hasStudentData = profile.sperrkontoBalance > 0 || funds.length > 0 || shifts.length > 0;
                if (!hasStudentData) return null;
                const runway = computeSperrkontoRunway({
                  balance: profile.sperrkontoBalance,
                  monthlyPayout: profile.sperrkontoMonthlyPayout,
                  payoutDay: profile.sperrkontoPayoutDay,
                  today,
                });
                const monthlyReserve = roundMoney(
                  funds.reduce((sum, f) => sum + computeSinkingFundPace(f, today).monthlySetAside, 0),
                );
                const jobSummary = computeJobSummary({
                  shifts,
                  year: today.slice(0, 4),
                  monthKey: today.slice(0, 7),
                  monthlyCap: profile.jobMonthlyCap,
                  annualDayLimit: profile.jobAnnualDayLimit,
                });
                return (
                  <Panel>
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="text-[15px] leading-6 font-semibold tracking-[-0.015em] text-display">
                        {t("Student & Sperrkonto")}
                      </h2>
                      <Link href="/finance" className="-mr-1.5 flex h-8 items-center rounded-lg px-2.5 text-[13px] font-medium text-interactive transition-colors hover:bg-accent">
                        {t("Open planner")} <span aria-hidden className="ml-1">→</span>
                      </Link>
                    </div>
                    <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <Link href="/finance" className="rounded-xl border border-border p-3 transition-colors hover:bg-secondary/50">
                        <div className="text-[11px] font-medium text-muted-foreground">Sperrkonto runway</div>
                        <div className="mt-1 text-[16px] font-semibold tabular-nums text-display">
                          {runway.balance > 0 ? `${runway.exactMonths} mo` : "—"}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] tabular-nums text-muted-foreground">
                          {runway.balance > 0 ? `${showShortMoney(runway.balance)} · next payout in ${runway.daysUntilNextPayout}d` : "Set balance in planner"}
                        </div>
                      </Link>
                      <Link href="/finance" className="rounded-xl border border-border p-3 transition-colors hover:bg-secondary/50">
                        <div className="text-[11px] font-medium text-muted-foreground">Semester &amp; sinking reserve</div>
                        <div className="mt-1 text-[16px] font-semibold tabular-nums text-display">
                          {showShortMoney(monthlyReserve)}/mo
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                          Across {funds.length} {funds.length === 1 ? "goal" : "goals"}
                        </div>
                      </Link>
                      <Link href="/finance" className="rounded-xl border border-border p-3 transition-colors hover:bg-secondary/50">
                        <div className="text-[11px] font-medium text-muted-foreground">Student job ({today.slice(0, 4)})</div>
                        <div className="mt-1 text-[16px] font-semibold tabular-nums text-display">
                          {jobSummary.fullDaysUsed} / {jobSummary.annualLimit}d
                        </div>
                        <div className="mt-0.5 truncate text-[11px] tabular-nums text-muted-foreground">
                          {showShortMoney(jobSummary.monthGross)} this month · {jobSummary.monthHours}h
                        </div>
                      </Link>
                    </div>
                  </Panel>
                );
              })()}

              {activeBudgets.length > 0 ? (
                <Panel>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <h2 className="text-[15px] leading-6 font-semibold tracking-[-0.015em] text-display">{t("Budgets")}</h2>
                      <span className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
                        {formatMonthYear(`${budgetMonth}-01`, style)}
                      </span>
                    </div>
                    <Link href="/finance" className="-mr-1.5 flex h-8 items-center rounded-lg px-2.5 text-[13px] font-medium text-interactive transition-colors hover:bg-accent">
                      {t("Manage")} <span aria-hidden className="ml-1">→</span>
                    </Link>
                  </div>
                  <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 2xl:grid-cols-4">
                    {activeBudgets.slice(0, 4).map((budget) => {
                      const spent = spentForBudgetWindow(reportRows, budget);
                      const ratio = budget.amount > 0 ? spent / budget.amount : 0;
                      const rem = roundMoney(budget.amount - spent);
                      const span = budget.spanMonths ?? 1;
                      return (
                        <Link
                          key={budget.id}
                          href="/finance"
                          className="flex min-w-0 items-center gap-3 rounded-xl border border-border p-3 transition-colors hover:bg-secondary/50"
                        >
                          <ProgressRing value={ratio} tone={ratio > 1 ? "over" : ratio >= 0.8 ? "warning" : "brand"} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[13px] font-medium text-display">{budget.category}</span>
                              {span > 1 ? (
                                <span className="shrink-0 rounded bg-secondary px-1 py-0.5 text-[9px] font-medium text-muted-foreground">
                                  {span}m · {showShortMoney(budgetMonthlyLimit(budget))}/mo
                                </span>
                              ) : null}
                            </div>
                            <div className="truncate text-[11px] tabular-nums text-muted-foreground">
                              <span className={rem < 0 ? "text-negative" : undefined}>
                                {rem >= 0 ? `${showShortMoney(rem)} left` : `${showShortMoney(-rem)} over`}
                              </span>{" "}
                              of {showShortMoney(budget.amount)}
                            </div>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </Panel>
              ) : null}

              <div className="grid grid-cols-1 gap-4 2xl:grid-cols-12 2xl:gap-5">
                <Panel className="flex flex-col 2xl:col-span-6">
                  <CardHead
                    title="Recent transactions"
                    hint={`${inPeriod.length} ${inPeriod.length === 1 ? "entry" : "entries"} in ${label}`}
                    action="See all"
                    onAction={() => onLedger(ledgerHref({}))}
                  />
                  {recent.length === 0 ? (
                    <div className="flex flex-col items-center gap-3 py-10 text-center">
                      <p className="text-sm text-muted-foreground">No entries in {label}.</p>
                      <Button type="button" size="sm" variant="outline" onClick={onAdd}>
                        <Plus className="size-3.5" />
                        Add entry
                      </Button>
                    </div>
                  ) : (
                    <ul className="scroll-quiet -mx-2 mt-3 flex max-h-[21rem] flex-col gap-0.5 overflow-y-auto px-2">
                      {recent.map((tx, idx) => {
                        const color = colors.get(tx.category) ?? FALLBACK_COLORS[idx % FALLBACK_COLORS.length]!;
                        const title = tx.merchant || tx.category;
                        return (
                          <li key={tx.id}>
                            <button
                              type="button"
                              onClick={() => onEdit(tx)}
                              className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            >
                              <EntryTile name={title} color={color} type={tx.type} />
                              <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-1.5">
                                  <span className="truncate text-[13px] font-medium text-display">{title}</span>
                                  {linkedTxIds.has(tx.id) ? <StatusBadge label="Shared" tone="brand" /> : null}
                                </span>
                                <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">
                                  {tx.type === "transfer" ? `${tx.account} → ${tx.destinationAccount ?? "—"}` : `${tx.category} · ${tx.account}`}
                                </span>
                              </span>
                              <span className="shrink-0 text-right">
                                <span className={cn("block text-[13px] font-semibold tabular-nums", tx.type === "income" ? "text-credit" : "text-display")}>
                                  {showMoney(tx.amount, tx.type === "income" ? "in" : tx.type === "expense" ? "out" : "plain")}
                                </span>
                                <span className="mt-0.5 block text-[11px] text-muted-foreground">{dates.entry(tx.date)}</span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Panel>

                <Panel className="flex flex-col 2xl:col-span-6">
                  <CardHead
                    title="Where it went"
                    hint={`${stats.byCategory.length} ${stats.byCategory.length === 1 ? "category" : "categories"} in ${label}`}
                    action="Details"
                    onAction={() => setActiveTab("analytics")}
                  />
                  {categoryBars.length === 0 ? (
                    <div className="flex flex-1 min-h-56 items-center justify-center text-sm text-muted-foreground">No expenses in {label}.</div>
                  ) : (
                    <div className="mt-5 flex flex-1 flex-col">
                      <CategoryBars
                        className="min-h-64 flex-1"
                        items={categoryBars}
                        formatValue={(n) => showMoney(n)}
                        onPick={(name) => onLedger(ledgerHref({ category: name, type: "expense" }))}
                      />
                    </div>
                  )}
                </Panel>
              </div>
              {showSetup ? insightCard : null}
            </div>

            <aside className="flex min-w-0 flex-col gap-4 xl:col-span-4 2xl:gap-5" aria-label="Accounts, bills and splits">
              {showSetup ? <SetupChecklist steps={setupSteps} /> : null}

              <Panel>
                <CardHead
                  title="Accounts"
                  hint={`${accounts.length} ${accounts.length === 1 ? "account" : "accounts"}`}
                  action="Manage"
                  onAction={() => router.push("/accounts")}
                />
                {positiveTotal > 0 ? (
                  <div className="mt-4 flex h-2 gap-0.5 overflow-hidden rounded-full" role="presentation">
                    {rankedAccounts
                      .filter((item) => item.expectedBaseBalance > 0)
                      .map((item, idx) => (
                        <span key={item.account} className="h-full" style={{ flexGrow: item.expectedBaseBalance, backgroundColor: ACCOUNT_COLORS[idx % ACCOUNT_COLORS.length] }} />
                      ))}
                  </div>
                ) : null}
                {rankedAccounts.length === 0 ? (
                  <p className="mt-3 text-[13px] text-muted-foreground">No accounts yet.</p>
                ) : (
                  <ul className="mt-3 flex flex-col">
                    {rankedAccounts.slice(0, 5).map((item, idx) => (
                      <li key={item.account}>
                        <button
                          type="button"
                          onClick={() => onLedger(ledgerHref({ account: item.account }))}
                          className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-secondary/60"
                        >
                          <span
                            className="size-2 shrink-0 rounded-full"
                            style={{ backgroundColor: item.expectedBaseBalance > 0 ? ACCOUNT_COLORS[idx % ACCOUNT_COLORS.length] : "var(--input)" }}
                            aria-hidden
                          />
                          <span className="min-w-0 flex-1 truncate text-[13px] text-display">
                            {item.account}
                            {item.isForeign ? (
                              <span className="ml-1.5 text-[10px] font-medium text-muted-foreground">({item.currency})</span>
                            ) : null}
                          </span>
                          {positiveTotal > 0 && item.expectedBaseBalance > 0 ? (
                            <span className="font-mono text-[11px] text-muted-foreground">
                              {hidden ? "XX%" : `${Math.round((item.expectedBaseBalance / positiveTotal) * 100)}%`}
                            </span>
                          ) : null}
                          <span className={cn("min-w-20 text-right text-[13px] font-medium tabular-nums", item.expectedBaseBalance < 0 ? "text-negative" : "text-display")}>
                            {hidden
                              ? "XXXX.XX"
                              : item.isForeign
                                ? `${item.estimatedWithLiveFx ? "≈ " : ""}${fmt.money(item.expectedBaseBalance)}`
                                : fmt.money(item.expectedBaseBalance)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>

              <Panel>
                <CardHead
                  title="Upcoming bills"
                  hint={sortedBills.length > 0 ? `${sortedBills.length} recurring` : "Nothing scheduled"}
                  action="Manage"
                  onAction={() => router.push("/finance")}
                />
                {sortedBills.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => router.push("/finance")}
                    className="mt-4 flex w-full items-center justify-between gap-3 rounded-xl border border-dashed border-border px-4 py-3.5 text-left text-[13px] text-muted-foreground transition-colors hover:border-brand/50 hover:text-display"
                  >
                    Track rent, utilities or subscriptions as recurring bills.
                    <Plus className="size-4 shrink-0" />
                  </button>
                ) : (
                  <>
                    <div className="mt-4 flex items-center justify-between rounded-xl bg-secondary/70 px-3 py-2 text-xs">
                      <span className="text-muted-foreground">{t("Due in the next 30 days")}</span>
                      <span className="font-semibold tabular-nums text-display">{showMoney(billsDueTotal)}</span>
                    </div>
                    <ul className="mt-2 flex flex-col">
                      {sortedBills.slice(0, 4).map((bill) => {
                        const incoming = bill.direction === "income";
                        const state = classifyRecurringBill(bill, today);
                        const overdue = state.status === "overdue";
                        const dueSoon = state.status === "due_soon";
                        const paid = state.status === "paid";
                        return (
                          <li key={bill.id} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-secondary/50">
                            <span
                              className={cn(
                                "flex size-9 shrink-0 items-center justify-center rounded-lg",
                                paid
                                  ? "bg-credit/12 text-credit"
                                  : incoming
                                    ? "bg-credit/12 text-credit"
                                    : overdue
                                      ? "bg-negative/12 text-negative"
                                      : dueSoon
                                        ? "bg-warning/12 text-warning"
                                        : "bg-secondary text-muted-foreground",
                              )}
                            >
                              {paid ? <CheckCircle2 className="size-4" /> : incoming ? <ArrowDownLeft className="size-4" /> : <CalendarClock className="size-4" />}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-[13px] font-medium text-display">{bill.description}</span>
                                {paid ? (
                                  <span className="shrink-0 rounded-full bg-credit/12 px-1.5 py-0.5 text-[9px] font-semibold text-credit">
                                    {t(incoming ? "Received" : "Paid")}
                                  </span>
                                ) : null}
                              </div>
                              <div className={cn("mt-0.5 truncate text-[11px]", overdue ? "text-negative" : "text-muted-foreground")}>
                                {paid
                                  ? `Next · ${dates.entry(bill.nextDate)}`
                                  : `${incoming ? "Expected · " : overdue ? "Overdue · " : dueSoon ? "Due soon · " : ""}${dates.entry(bill.nextDate)}`}
                              </div>
                            </div>
                            <div className="flex shrink-0 flex-col items-end gap-0.5">
                              <span className={cn("text-[13px] font-semibold tabular-nums", paid ? "text-muted-foreground" : incoming ? "text-credit" : "text-display")}>
                                {hidden ? "XXXX.XX" : `${incoming ? "+" : ""}${fmt.money(bill.amount)}`}
                              </span>
                              {state.isActionable ? (
                                <button
                                  type="button"
                                  disabled={payBill.isPending}
                                  onClick={() => payBill.mutate({ id: bill.id, version: bill.version, direction: bill.direction })}
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-interactive hover:underline disabled:opacity-50"
                                >
                                  <CheckCircle2 className="size-3" />
                                  {t(incoming ? "Record received" : "Mark paid")}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={payBill.isPending}
                                  onClick={() => payBill.mutate({ id: bill.id, version: bill.version, direction: bill.direction })}
                                  className="text-[11px] font-medium text-muted-foreground hover:text-display hover:underline disabled:opacity-50"
                                >
                                  {t(incoming ? "Record early" : "Pay early")}
                                </button>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}
              </Panel>

              <Panel>
                <CardHead
                  title="Split balances"
                  hint={friendNames.length > 0 ? `${friendNames.length} ${friendNames.length === 1 ? "friend" : "friends"}` : "Share costs with friends"}
                  action="Settle up"
                  onAction={onBalances}
                />
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-credit/8 px-3 py-2.5">
                    <div className="text-[11px] font-medium text-muted-foreground">{t("Owed to you")}</div>
                    <div className="mt-1 truncate text-[16px] font-semibold tabular-nums text-credit">{showMoney(youAreOwedTotal)}</div>
                  </div>
                  <div className="rounded-xl bg-warning/8 px-3 py-2.5">
                    <div className="text-[11px] font-medium text-muted-foreground">{t("You owe")}</div>
                    <div className="mt-1 truncate text-[16px] font-semibold tabular-nums text-warning">{showMoney(youOweTotal)}</div>
                  </div>
                </div>
                {debts.length === 0 ? (
                  <p className="mt-4 text-center text-[13px] text-muted-foreground">
                    All settled up.{" "}
                    <button type="button" onClick={onSplit} className="font-medium text-interactive hover:underline">
                      Split an expense
                    </button>
                  </p>
                ) : (
                  <ul className="mt-3 flex flex-col">
                    {debts.slice(0, 4).map((debt) => (
                      <li key={debt.key}>
                        <Link href={debt.href} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-secondary/60">
                          <PersonAvatar name={debt.name} size="sm" tone={debt.incoming ? "accent" : "neutral"} className="size-8" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[13px] font-medium text-display">{debt.name}</div>
                            <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{debt.context}</div>
                          </div>
                          <div className="shrink-0 text-right">
                            <div className={cn("text-[13px] font-semibold tabular-nums", debt.incoming ? "text-credit" : "text-warning")}>
                              {showMoney(debt.amount, debt.incoming ? "in" : "out")}
                            </div>
                            <div className="mt-0.5 text-[11px] text-muted-foreground">{debt.incoming ? "owes you" : "you owe"}</div>
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>

              {showSetup ? null : insightCard}
            </aside>
          </div>
        </TabsContent>

        {/* TAB 2: ANALYTICS */}
        <TabsContent value="analytics" className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <Card className="min-w-0 gap-0 rounded-3xl bg-card p-4 shadow-card ring-0 sm:p-5 lg:col-span-8">
              <CardHead
                title="Cash flow"
                hint={
                  stats.projected !== null
                    ? `Averaging ${showShortMoney(stats.avgDaily)}/day · Projected ${showShortMoney(stats.projected)} by period end`
                    : `Averaging ${showShortMoney(stats.avgDaily)}/day over ${stats.days} days`
                }
                action="Open ledger"
                onAction={() => onLedger()}
              />
              <div className="mt-4">
                <CashFlowChart
                  buckets={stats.series}
                  previous={chartPrevious}
                  today={today}
                  average={stats.avgDaily}
                  compareLabel={compare}
                />
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl bg-secondary/70 px-3 py-2.5">
                  <div className="text-[11px] font-medium text-muted-foreground">Daily average</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-display">{showMoney(stats.avgDaily)}</div>
                </div>
                <div className="rounded-xl bg-secondary/70 px-3 py-2.5">
                  <div className="text-[11px] font-medium text-muted-foreground">Net cash flow</div>
                  <div className={cn("mt-0.5 text-sm font-semibold tabular-nums", stats.net >= 0 ? "text-credit" : "text-negative")}>
                    {showMoney(stats.net, stats.net >= 0 ? "in" : "plain")}
                  </div>
                </div>
                <div className="rounded-xl bg-secondary/70 px-3 py-2.5">
                  <div className="text-[11px] font-medium text-muted-foreground">Transfers</div>
                  <div className="mt-0.5 text-sm font-semibold tabular-nums text-display">{showMoney(stats.transfers)}</div>
                </div>
                <div className="rounded-xl bg-secondary/70 px-3 py-2.5">
                  <div className="text-[11px] font-medium text-muted-foreground">Biggest single</div>
                  <div className="mt-0.5 truncate text-sm font-semibold tabular-nums text-display">
                    {stats.biggest ? showMoney(stats.biggest.amount) : "—"}
                  </div>
                </div>
              </div>
            </Card>

            <Card className="min-w-0 gap-0 rounded-3xl bg-card p-4 shadow-card ring-0 sm:p-5 lg:col-span-4">
              <CardHead title="Where it went" hint={`${stats.byCategory.length} categories in ${label}`} />
              {donutSlices.length === 0 ? (
                <div className="flex h-56 items-center justify-center text-sm text-muted-foreground">No expenses in this period.</div>
              ) : (
                <div className="mt-4 flex flex-col items-center gap-4">
                  <Donut slices={donutSlices} active={activeSlice} onActive={setActiveSlice}>
                    <span className="text-[11px] font-medium text-muted-foreground">
                      {activeSlice ?? "Total spent"}
                    </span>
                    <span className="mt-0.5 text-lg font-semibold tabular-nums text-display">
                      {showMoney(
                        activeSlice
                          ? (stats.byCategory.find((c) => c.category === activeSlice)?.amount ?? 0)
                          : stats.spent,
                      )}
                    </span>
                  </Donut>

                  <ul className="w-full space-y-2">
                    {stats.byCategory.slice(0, 5).map((cat, idx) => {
                      const prevAmt = prevCategoryMap.get(cat.category) ?? 0;
                      const catDelta = prevAmt > 0 ? deltaText(change(cat.amount, prevAmt)) : null;
                      const color = colors.get(cat.category) ?? FALLBACK_COLORS[idx % FALLBACK_COLORS.length]!;
                      return (
                        <li key={cat.category}>
                          <button
                            type="button"
                            onMouseEnter={() => setActiveSlice(cat.category)}
                            onMouseLeave={() => setActiveSlice(null)}
                            onClick={() => onLedger(ledgerHref({ category: cat.category, type: "expense" }))}
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-secondary/70"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                              <span className="truncate text-[13px] font-medium text-display">{cat.category}</span>
                            </span>
                            <span className="flex shrink-0 items-center gap-2 tabular-nums">
                              {catDelta && !catDelta.neutral ? (
                                <span className={cn("font-mono text-[11px]", catDelta.positive ? "text-negative" : "text-credit")}>
                                  {catDelta.label}
                                </span>
                              ) : null}
                              <span className="text-[13px] font-semibold text-display">{showMoney(cat.amount)}</span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <Card className="min-w-0 gap-0 rounded-3xl bg-card p-4 shadow-card ring-0 sm:p-5 lg:col-span-6">
              <CardHead title="6-month trend" hint="Income vs spending across the last 6 months" />
              <div className="mt-4">
                <MonthlyTrendChart
                  data={buildMonthlyTrend(reportRows, today, 6, style)}
                  formatMoney={(n, s) => showMoney(n, s)}
                  hidden={hidden}
                />
              </div>
            </Card>

            <Card className="min-w-0 gap-0 rounded-3xl bg-card p-4 shadow-card ring-0 sm:p-5 lg:col-span-6">
              <CardHead title="Balance trajectory" hint={`Running balance across ${label}`} />
              <div className="mt-4">
                <BalanceTrajectoryChart
                  points={trail}
                  formatMoney={(n, s) => showMoney(n, s)}
                  formatDate={(iso) => dates.entry(iso)}
                />
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <Card className="min-w-0 gap-0 rounded-3xl bg-card p-4 shadow-card ring-0 sm:p-5 lg:col-span-6">
              <CardHead title="Top merchants" hint="Click any merchant to filter your ledger" />
              {stats.topMerchants.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">No merchant expenses in this period.</p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {stats.topMerchants.map((merchant) => (
                    <li key={merchant.merchant}>
                      <button
                        type="button"
                        onClick={() => onLedger(ledgerHref({ merchant: merchant.merchant }))}
                        className="block w-full rounded-xl p-1.5 text-left transition-colors hover:bg-secondary/60"
                      >
                        <div className="flex items-center justify-between gap-3 text-[13px]">
                          <span className="truncate font-medium text-display">{merchant.merchant || "Unnamed"}</span>
                          <span className="shrink-0 font-semibold tabular-nums text-display">
                            {showMoney(merchant.amount)}{" "}
                            <span className="font-mono text-xs font-normal text-muted-foreground">· {merchant.count}×</span>
                          </span>
                        </div>
                        <SegmentBar value={merchant.amount / maxMerchant} size="compact" tone="neutral" className="mt-1.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="min-w-0 gap-0 rounded-3xl bg-card p-4 shadow-card ring-0 sm:p-5 lg:col-span-6">
              <CardHead title="Spending rhythm & highlights" hint={`Weekday pattern and highlights for ${label}`} />
              <div className="mt-4">
                <WeekdaySpendChart rows={inPeriod} formatMoney={(n) => showMoney(n)} />
              </div>
              {insights.length === 0 ? (
                <p className="pt-6 text-center text-sm text-muted-foreground">Add a few entries to surface insights here.</p>
              ) : (
                <ul className="mt-5 space-y-2.5 border-t border-border pt-4">
                  {insights.map((item) => (
                    <li
                      key={item.title}
                      className="flex items-start justify-between gap-3 rounded-xl border border-border/70 bg-secondary/40 p-3"
                    >
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-display">{item.title}</div>
                        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{item.detail}</p>
                      </div>
                      <StatusBadge
                        label={item.tone === "good" ? "Healthy" : item.tone === "over" ? "Alert" : item.tone === "warning" ? "Watch" : "Note"}
                        tone={item.tone}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </TabsContent>

        {/* TAB 3: ACCOUNTS & SPLITS */}
        <TabsContent value="accounts" className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <Card className="min-w-0 gap-0 rounded-3xl bg-card p-4 shadow-card ring-0 sm:p-5 lg:col-span-5">
              <CardHead
                title="Accounts"
                hint={`${accounts.length} configured · ${hidden ? "XXXX.XX" : `${anyLiveFxAccounts ? "≈ " : ""}${fmt.money(totalBalance)}`} total`}
                action="Manage"
                onAction={() => router.push("/accounts")}
              />
              <ul className="mt-4 space-y-3">
                {accounts.map((acct) => (
                  <li key={acct.account}>
                    <button
                      type="button"
                      onClick={() => onLedger(ledgerHref({ account: acct.account }))}
                      className="block w-full rounded-xl border border-border/60 bg-secondary/35 p-3 text-left transition-colors hover:border-border hover:bg-secondary/70"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-[13px] font-semibold text-display">{acct.account}</span>
                          {acct.isForeign ? (
                            <Badge variant="outline" className="h-4 shrink-0 px-1 text-[10px]">
                              {acct.currency}
                            </Badge>
                          ) : null}
                        </span>
                        <span className="shrink-0 text-right text-sm font-semibold tabular-nums text-display">
                          {showFormatted(formatMoney(acct.nativeBalance, { currency: acct.currency, locale: fmt.locale }))}
                          {!hidden && acct.isForeign && acct.estimatedWithLiveFx ? (
                            <span className="block text-[10px] font-normal text-muted-foreground">
                              ≈ {fmt.money(acct.expectedBaseBalance)}
                            </span>
                          ) : null}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px] tabular-nums text-muted-foreground">
                        <span>In {showFormatted(formatMoney(acct.nativeCredits, { currency: acct.currency, locale: fmt.locale }))}</span>
                        <span>Out {showFormatted(formatMoney(acct.nativeSpent, { currency: acct.currency, locale: fmt.locale }))}</span>
                      </div>
                      <SegmentBar
                        value={maxAccount > 0 ? Math.max(0, acct.expectedBaseBalance) / maxAccount : 0}
                        size="compact"
                        tone={acct.expectedBaseBalance >= 0 ? "good" : "over"}
                        className="mt-2"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </Card>

            <Card className="min-w-0 gap-0 rounded-3xl bg-card p-4 shadow-card ring-0 sm:p-5 lg:col-span-7">
              <CardHead
                title="Splits & balances"
                hint="Live balances with friends and groups"
                action="Settle up"
                onAction={onBalances}
              />

              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-border/70 bg-secondary/40 p-3">
                  <div className="text-[11px] font-medium text-muted-foreground">You are owed</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-credit">{showMoney(youAreOwedTotal)}</div>
                </div>
                <div className="rounded-xl border border-border/70 bg-secondary/40 p-3">
                  <div className="text-[11px] font-medium text-muted-foreground">You owe</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums text-warning">{showMoney(youOweTotal)}</div>
                </div>
              </div>

              {debts.length === 0 ? (
                <div className="mt-4 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border p-6 text-center">
                  <Clock className="size-5 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">All settled up with everyone right now.</p>
                  <Button type="button" size="sm" variant="outline" onClick={onSplit}>
                    Split an expense
                  </Button>
                </div>
              ) : (
                <ul className="mt-4 divide-y divide-border/70">
                  {debts.slice(0, 6).map((debt) => (
                    <li key={debt.key}>
                      <Link
                        href={debt.href}
                        className="flex items-center justify-between gap-3 rounded-lg px-1 py-2.5 transition-colors hover:bg-secondary/40"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-medium text-display">{debt.name}</div>
                          <div className="truncate text-xs text-muted-foreground">{debt.context}</div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className={cn("text-[13px] font-semibold tabular-nums", debt.incoming ? "text-credit" : "text-warning")}>
                            {showMoney(debt.amount, debt.incoming ? "in" : "out")}
                          </div>
                          <div className="text-[11px] text-muted-foreground">{debt.incoming ? "owes you" : "you owe"}</div>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-7">
              <NotificationFeedCard limit={6} />
            </div>

            <Card className="min-w-0 gap-0 rounded-3xl bg-card p-4 shadow-card ring-0 sm:p-5 lg:col-span-5">
              <CardHead title="Groups" hint="Shared WG, trip, and flatmate ledgers" action="All groups" onAction={onGroups} />
              {!book ||
              (book.groups.filter((g) => g.kind === "group").length === 0 &&
                book.joinedGroups.filter((g) => g.kind === "group").length === 0) ? (
                <div className="flex flex-col items-center justify-center gap-3 py-8 text-center">
                  <p className="max-w-xs text-sm text-muted-foreground">
                    Create a group for your apartment, trip, or shared grocery runs.
                  </p>
                  <Button type="button" size="sm" variant="outline" onClick={onGroups}>
                    Open groups
                  </Button>
                </div>
              ) : (
                <ul className="mt-3 divide-y divide-border/70">
                  {[
                    ...book.groups
                      .filter((g) => g.kind === "group")
                      .map((g) => ({
                        id: g.id,
                        name: g.name,
                        members: g.members.length,
                        net:
                          g.balances.youAreOwed.reduce((s, d) => s + d.amount, 0) -
                          g.balances.youOwe.reduce((s, d) => s + d.amount, 0),
                      })),
                    ...book.joinedGroups
                      .filter((g) => g.kind === "group")
                      .map((g) => ({
                        id: g.id,
                        name: g.name,
                        members: g.members.length,
                        net:
                          g.balances.youAreOwed.reduce((s, d) => s + d.amount, 0) -
                          g.balances.youOwe.reduce((s, d) => s + d.amount, 0),
                      })),
                  ].map((group) => (
                    <li key={group.id}>
                      <Link
                        href={`/groups/${encodeURIComponent(group.id)}`}
                        className="flex items-center justify-between gap-3 rounded-lg px-1 py-2.5 transition-colors hover:bg-secondary/40"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <GroupTile name={group.name} />
                          <div className="min-w-0">
                            <div className="truncate text-[13px] font-medium text-display">{group.name}</div>
                            <div className="text-xs text-muted-foreground">
                              {group.members} {group.members === 1 ? "member" : "members"}
                            </div>
                          </div>
                        </div>
                        <span
                          className={cn(
                            "shrink-0 text-[13px] font-semibold tabular-nums",
                            Math.abs(group.net) < 0.01 ? "text-muted-foreground" : group.net > 0 ? "text-credit" : "text-warning",
                          )}
                        >
                          {Math.abs(group.net) < 0.01 ? "Settled" : fmt.money(group.net, group.net > 0 ? "in" : "out")}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
