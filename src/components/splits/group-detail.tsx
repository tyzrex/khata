"use client";

import { cn } from "cn";
import { useKhata } from "@/components/khata-provider";
import { useDateStyle } from "@/components/use-date-style";
import { useLanguage } from "@/components/use-language";
import { MonthlyCostsDialog } from "@/components/splits/monthly-costs-dialog";
import { Archive, ArchiveRestore, ArrowLeft, CalendarClock, Download, HandCoins, LogOut, Pencil, Plus, Send } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { ExpenseFeed } from "@/components/splits/expense-feed";
import { DetailTabs } from "@/components/splits/detail-tabs";
import { GroupFeedFilterBar, useGroupFeedFilters } from "@/components/splits/group-feed-filters";
import { feedOf, memberLines, SETTLED, totalsFor, type Expense, type Person, type Settlement } from "@/components/splits/ledger-math";
import { toast } from "@/lib/status";
import { PaymentCard } from "@/components/splits/pay-card";
import { RemindButton } from "@/components/splits/remind-button";
import { EmptyNote, GroupTile, PersonAvatar, SplitCard, SplitCardHead } from "@/components/splits-ui";
import { useMoneyFormat } from "@/components/use-money-format";
import { Button, buttonVariants } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ActiveInviteDto, BalanceScope, JoinedGroup, ShareBook } from "@/db/shares";
import { formatMonthYear } from "@/lib/format";
import { applyGroupFilters, describeGroupFeedFilters, hasGroupFeedFilters } from "@/lib/group-filters";
import { computeGroupTotals, expenseMonths, previousMonthKey } from "@/lib/group-totals";

type Debt = BalanceScope["youOwe"][number];

export type GroupEntry = { kind: "owned"; group: ShareBook["groups"][number] } | { kind: "joined"; group: JoinedGroup };

/** Everything the list and the detail need about one group, worked out once. */
export type GroupView = {
  entry: GroupEntry;
  id: string;
  name: string;
  simplifyDebts: boolean;
  archivedAt: string | null;
  selfId: string;
  members: Person[];
  balances: BalanceScope;
  /** Positive: the group owes you. */
  net: number;
  expenses: Expense[];
  settlements: Settlement[];
};

const sum = (debts: Debt[]) => debts.reduce((total, debt) => total + debt.amount, 0);

export function groupViewOf(book: ShareBook, entry: GroupEntry): GroupView {
  const { group } = entry;
  const owned = entry.kind === "owned";
  return {
    entry,
    id: group.id,
    name: group.name,
    simplifyDebts: group.simplifyDebts,
    archivedAt: group.archivedAt,
    selfId: owned ? book.self.id : entry.group.self.id,
    members: group.members,
    balances: group.balances,
    net: sum(group.balances.youAreOwed) - sum(group.balances.youOwe),
    expenses: owned ? book.expenses.filter((expense) => expense.groupId === group.id) : entry.group.expenses,
    settlements: owned ? book.settlements.filter((settlement) => settlement.groupId === group.id) : entry.group.settlements,
  };
}

const TABS = [
  { id: "expenses", label: "Expenses" },
  { id: "balances", label: "Balances" },
  { id: "totals", label: "Totals" },
] as const;

type TabId = (typeof TABS)[number]["id"];

/** The tab lives in `?tab=` so Back and a shared link land on the same view. The default is left out of the URL. */
function useTab(): [TabId, (next: TabId) => void] {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const raw = params.get("tab");
  const tab = TABS.some((item) => item.id === raw) ? (raw as TabId) : "expenses";
  function set(next: TabId) {
    const query = new URLSearchParams(params);
    if (next === "expenses") query.delete("tab");
    else query.set("tab", next);
    const text = query.toString();
    router.replace(text ? `${pathname}?${text}` : pathname, { scroll: false });
  }
  return [tab, set];
}

export function GroupDetail({
  group,
  invites,
  backHref,
  onSettle,
  onAddExpense,
  onEditExpense,
  onEditSettlement,
  onInvite,
  onInviteMember,
  onEdit,
  onToggleSimplify,
  onToggleArchive,
  onLeaveGroup,
}: {
  group: GroupView;
  invites?: ActiveInviteDto[];
  backHref: string;
  onSettle: (debt: Debt, groupId: string) => void;
  onAddExpense: () => void;
  onEditExpense: (expense: Expense) => void;
  onEditSettlement: (settlement: Settlement) => void;
  /** Only for groups you own. */
  onInvite?: () => void;
  onInviteMember?: (person: Person) => void;
  onEdit?: () => void;
  onToggleSimplify?: (simplifyDebts: boolean) => Promise<void>;
  onToggleArchive?: (archived: boolean) => Promise<void>;
  /** Only for groups you joined. */
  onLeaveGroup?: () => Promise<void>;
}) {
  const [tab, setTab] = useTab();
  const { today } = useKhata();
  const { t } = useLanguage();
  const [monthlyOpen, setMonthlyOpen] = useState(false);
  const fmt = useMoneyFormat();
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const { youOwe, youAreOwed } = group.balances;
  const yourDebts = [...youOwe, ...youAreOwed].filter((debt) => debt.amount >= SETTLED);
  const owner = group.entry.kind === "owned" ? "You manage this group" : `Owned by ${group.entry.group.ownerName}`;
  const settled = yourDebts.length === 0;
  const offsetting = !settled && Math.abs(group.net) < SETTLED;
  const totals = totalsFor(group.expenses, group.selfId);

  function settleUp() {
    // One open balance: go straight to paying it. Several: show who, so the person picks.
    if (yourDebts.length === 1) onSettle(yourDebts[0]!, group.id);
    else setTab("balances");
  }

  async function leaveGroup() {
    if (!onLeaveGroup) return;
    setLeaving(true);
    setLeaveError(null);
    try {
      await onLeaveGroup();
      toast.success(`Left ${group.name}`);
    } catch (caught) {
      setLeaveError(caught instanceof Error ? caught.message : "Could not leave that group.");
    } finally {
      setLeaving(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <SplitCard className="@container overflow-hidden p-0 sm:p-0 2xl:p-0">
        <div className="p-5">
          <Link
            href={backHref}
            className="-ml-2 mb-3 flex h-9 w-fit items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-muted-foreground transition-colors outline-none hover:bg-secondary hover:text-display focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
          >
            <ArrowLeft className="size-4" aria-hidden />
            All groups
          </Link>
          <div className="flex flex-col gap-4 @min-[560px]:flex-row @min-[560px]:items-center @min-[560px]:justify-between">
            <div className="flex min-w-0 items-center gap-3.5">
              <GroupTile name={group.name} size="lg" />
              <div className="min-w-0">
                <h2 className="break-words text-[16px] leading-tight font-semibold tracking-[-0.02em] text-display">{group.name}</h2>
                <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
                  {group.members.length} {group.members.length === 1 ? "person" : "people"} · {owner}
                </p>
              </div>
            </div>
            <div className="min-w-0 @min-[560px]:text-right">
              <p className={cn("text-[12px] font-medium", settled ? "text-muted-foreground" : group.net > 0 ? "text-credit" : "text-warning")}>
                {settled ? "Settled up" : offsetting ? "Payments still to settle" : group.net > 0 ? "You are owed" : "You owe"}
              </p>
              {settled ? (
                <p className="mt-1 text-[18px] leading-none font-semibold tracking-[-0.03em] text-display">All square</p>
              ) : offsetting ? (
                <p className="mt-1 text-[18px] leading-none font-semibold tracking-[-0.03em] text-display">{yourDebts.length} open</p>
              ) : (
                <p className={cn("mt-1 text-[20px] leading-none font-semibold tracking-[-0.03em] tabular-nums", group.net > 0 ? "text-credit" : "text-warning")}>{fmt.money(Math.abs(group.net))}</p>
              )}
              {!settled && yourDebts.length > 1 ? <p className="mt-1 text-[12px] text-muted-foreground">Across {yourDebts.length} people</p> : null}
            </div>
          </div>

          <ul className="mt-4 flex flex-wrap gap-1.5" aria-label="Members">
            {group.members.map((member) => (
              <li key={member.id} className="flex items-center gap-1.5 rounded-full border border-border py-0.5 pr-2.5 pl-0.5 text-[12px] font-medium text-foreground">
                <PersonAvatar name={member.name} size="sm" tone={member.id === group.selfId ? "brand" : "neutral"} linked={member.linkedUserId != null && member.id !== group.selfId} className="size-6 text-[10px]" />
                <span className="max-w-40 truncate" title={member.name}>{member.id === group.selfId ? "You" : member.name}</span>
              </li>
            ))}
          </ul>

          {confirmingLeave && onLeaveGroup ? (
            <div id="leave-group-confirmation" className="mt-4 rounded-xl border border-border bg-secondary/50 px-3.5 py-3">
              <p className="text-[14px] font-semibold text-display">Leave {group.name}?</p>
              <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
                {yourDebts.length
                  ? "Settle every open balance first. This keeps money owed to you or by you from becoming inaccessible."
                  : "The group keeps its expense and payment history. You will lose access to the group and its future updates."}
              </p>
              {leaveError ? <p role="alert" className="mt-2 text-[13px] font-medium text-destructive">{leaveError}</p> : null}
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" size="sm" disabled={leaving} onClick={() => setConfirmingLeave(false)}>
                  Keep access
                </Button>
                <Button type="button" variant="destructive" size="sm" disabled={leaving || yourDebts.length > 0} onClick={() => void leaveGroup()}>
                  {leaving ? "Leaving" : yourDebts.length ? "Balance still open" : "Leave group"}
                </Button>
              </div>
            </div>
          ) : null}
        </div>

        <dl className="grid grid-cols-3 border-t border-border">
          {[
            ["Group spend", fmt.money(totals.spend)],
            ["Your share", fmt.money(totals.yourShare)],
            ["Expenses", String(group.expenses.length)],
          ].map(([label, value], index) => (
            <div key={label} className={cn("min-w-0 px-2.5 py-3 sm:px-5", index > 0 && "border-l border-border")}>
              <dt className="text-[11px] text-muted-foreground">{label}</dt>
              <dd className="mt-0.5 break-words text-[14px] font-semibold tabular-nums text-display">{value}</dd>
            </div>
          ))}
        </dl>

        <div className="flex flex-wrap items-center gap-2 border-t border-border bg-secondary/40 px-5 py-3">
          <Button type="button" size="sm" className="h-8 rounded-lg px-3" onClick={onAddExpense}>
            <Plus className="size-3.5" />
            {t("Add expense")}
          </Button>
          {group.entry.kind === "owned" ? (
            <Button type="button" variant="outline" size="sm" className="h-8 rounded-lg px-3" onClick={() => setMonthlyOpen(true)}>
              <CalendarClock className="size-3.5" />
              {t("Monthly costs")}
            </Button>
          ) : null}
          <Button type="button" variant="outline" size="sm" className="h-8 rounded-lg px-3" disabled={yourDebts.length === 0} onClick={settleUp}>
            <HandCoins className="size-3.5" />
            {t("Settle up")}
          </Button>
          {onInvite ? (
            <Button type="button" variant="outline" size="sm" className="h-8 rounded-lg px-3" onClick={onInvite}>
              <Send className="size-3.5" />
              Invite
            </Button>
          ) : null}
          <a
            href={`/api/groups/${encodeURIComponent(group.id)}/export`}
            download
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "h-8 rounded-lg px-3")}
          >
            <Download className="size-3.5" />
            Export CSV
          </a>
          <div className="ml-auto flex items-center gap-1">
            {onToggleArchive ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 rounded-lg px-2.5 text-muted-foreground hover:bg-card"
                onClick={() => void onToggleArchive(!group.archivedAt)}
              >
                {group.archivedAt ? <ArchiveRestore className="size-3.5" /> : <Archive className="size-3.5" />}
                {group.archivedAt ? "Unarchive" : "Archive"}
              </Button>
            ) : null}
            {onEdit ? (
              <Button type="button" variant="ghost" size="icon-sm" className="size-8 rounded-lg px-0 hover:bg-card" aria-label={`Edit ${group.name}`} title="Edit group" onClick={onEdit}>
                <Pencil className="size-3.5" />
              </Button>
            ) : onLeaveGroup ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 rounded-lg px-2.5 text-muted-foreground hover:bg-card"
                aria-expanded={confirmingLeave}
                aria-controls="leave-group-confirmation"
                onClick={() => {
                  setConfirmingLeave((current) => !current);
                  setLeaveError(null);
                }}
              >
                <LogOut className="size-3.5" />
                Leave group
              </Button>
            ) : null}
          </div>
        </div>
      </SplitCard>

      <SplitCard className="overflow-hidden p-0 sm:p-0 2xl:p-0">
        <DetailTabs label={`${group.name} views`} value={tab} onChange={setTab} tabs={TABS.map((item) => ({ ...item, count: item.id === "expenses" ? group.expenses.length + group.settlements.length : item.id === "balances" ? yourDebts.length : undefined }))}>
        {tab === "expenses" ? <ExpensesPanel group={group} onEditExpense={onEditExpense} onEditSettlement={onEditSettlement} onAddExpense={onAddExpense} /> : null}
        {tab === "balances" ? <BalancesPanel group={group} invites={invites} onSettle={onSettle} onInviteMember={onInviteMember} onToggleSimplify={onToggleSimplify} /> : null}
        {tab === "totals" ? <TotalsPanel group={group} today={today} /> : null}
        </DetailTabs>
      </SplitCard>
      {group.entry.kind === "owned" ? (
        <MonthlyCostsDialog
          open={monthlyOpen}
          onOpenChange={setMonthlyOpen}
          groupId={group.id}
          groupName={group.name}
          members={group.members}
          selfId={group.selfId}
          today={today}
        />
      ) : null}
    </div>
  );
}

function ExpensesPanel({
  group,
  onEditExpense,
  onEditSettlement,
  onAddExpense,
}: {
  group: GroupView;
  onEditExpense: (expense: Expense) => void;
  onEditSettlement: (settlement: Settlement) => void;
  onAddExpense: () => void;
}) {
  // Only this group's rows exist here, so filtering cannot reach another book.
  const all = feedOf(group.expenses, group.settlements);
  const filters = useGroupFeedFilters();
  const feed = applyGroupFilters(all, filters.value, { members: group.members });
  const filtering = hasGroupFeedFilters(filters.value);
  const summary = describeGroupFeedFilters(filters.value);

  return (
    <div className="p-5">
      {all.length ? (
        <GroupFeedFilterBar group={group} filters={filters.value} counts={all.length} />
      ) : null}
      {all.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <p className="max-w-xs text-sm leading-6 text-muted-foreground">No shared expenses yet. Add the first one and everyone in the group sees it.</p>
          <Button type="button" variant="outline" size="sm" onClick={onAddExpense}>
            <Plus />
            Add expense
          </Button>
        </div>
      ) : feed.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <p className="max-w-xs text-sm leading-6 text-muted-foreground">
            Nothing in {group.name} matches {summary.length ? summary.join(", ") : "these filters"}.
          </p>
          {filtering ? (
            <Button type="button" variant="outline" size="sm" onClick={filters.reset}>
              Reset filters
            </Button>
          ) : null}
        </div>
      ) : (
        <ExpenseFeed items={feed} selfId={group.selfId} hideGroup={group.name} onEditExpense={onEditExpense} onEditSettlement={onEditSettlement} />
      )}
    </div>
  );
}

function BalancesPanel({
  group,
  invites,
  onSettle,
  onInviteMember,
  onToggleSimplify,
}: {
  group: GroupView;
  invites?: ActiveInviteDto[];
  onSettle: (debt: Debt, groupId: string) => void;
  onInviteMember?: (person: Person) => void;
  onToggleSimplify?: (simplifyDebts: boolean) => Promise<void>;
}) {
  const fmt = useMoneyFormat();
  const [toggling, setToggling] = useState(false);
  const lines = memberLines(group.members, group.expenses, group.settlements).sort((a, b) => b.net - a.net);
  const debtWith = (id: string) => group.balances.youOwe.find((debt) => debt.toId === id) ?? group.balances.youAreOwed.find((debt) => debt.fromId === id);
  const directDebts = [...group.balances.youOwe, ...group.balances.youAreOwed, ...group.balances.others];
  const paymentPlan = group.simplifyDebts ? group.balances.simplified : directDebts;

  async function toggleSimplify() {
    if (!onToggleSimplify) return;
    setToggling(true);
    try {
      await onToggleSimplify(!group.simplifyDebts);
      toast.success(group.simplifyDebts ? "Debt simplification turned off" : "Debt simplification turned on");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not update group setting.");
    } finally {
      setToggling(false);
    }
  }

  return (
    <div className="grid grid-cols-1 divide-y divide-border 2xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] 2xl:divide-x 2xl:divide-y-0">
      <section className="min-w-0 p-5">
        <SplitCardHead title="Everyone in the group" hint="What each person paid against their share" />
        <ul className="mt-2 divide-y divide-border">
          {lines.map((line) => {
            const you = line.id === group.selfId;
            const member = group.members.find((m) => m.id === line.id);
            const unlinked = Boolean(member && !member.isSelf && !member.linkedUserId);
            const invited = Boolean(unlinked && invites?.some((inv) => inv.groupId === group.id && inv.personId === line.id));
            const debt = you ? undefined : debtWith(line.id);
            const owesYou = Boolean(debt && debt.toId === group.selfId);
            const open = Math.abs(line.net) >= SETTLED;
            return (
              <li key={line.id} className="flex items-center gap-3 py-3">
                <PersonAvatar name={line.name} size="md" tone={you ? "brand" : "neutral"} linked={Boolean(member && member.linkedUserId && !you)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium text-display">{you ? "You" : line.name}</span>
                  <span className={cn("block truncate text-[13px]", !open ? "text-muted-foreground" : line.net > 0 ? "text-credit" : "text-warning")}>
                    {!open ? "settled up" : line.net > 0 ? `${you ? "get" : "gets"} back ${fmt.money(line.net)}` : `${you ? "owe" : "owes"} ${fmt.money(-line.net)}`}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {owesYou && debt ? <RemindButton personId={debt.fromId} groupId={group.id} /> : null}
                  {unlinked && member && onInviteMember ? (
                    <Button type="button" variant="outline" size="xs" onClick={() => onInviteMember(member)}>
                      <Send className="size-3" />
                      {invited ? "Invited" : "Invite"}
                    </Button>
                  ) : null}
                  {debt ? (
                    <Button type="button" variant="outline" size="xs" onClick={() => onSettle(debt, group.id)}>
                      Settle up
                    </Button>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="min-w-0 p-5">
        <SplitCardHead
          title={group.simplifyDebts ? "Simplest way to settle" : "Direct balances"}
          hint={group.simplifyDebts ? "The fewest payments that square the group" : "Bilateral balances without cross-member routing"}
        >
          {onToggleSimplify ? (
            <Button type="button" variant="outline" size="xs" disabled={toggling} onClick={() => void toggleSimplify()}>
              {group.simplifyDebts ? "Simplify: On" : "Simplify: Off"}
            </Button>
          ) : null}
        </SplitCardHead>
        {paymentPlan.length === 0 ? (
          <EmptyNote>Nobody owes anybody here.</EmptyNote>
        ) : (
          <ul className="mt-3 grid gap-2">
            {paymentPlan.map((debt) => (
              <PaymentCard key={`${debt.fromId}-${debt.toId}`} debt={debt} selfId={group.selfId} onSettle={() => onSettle(debt, group.id)} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function TotalsPanel({ group, today }: { group: GroupView; today: string }) {
  const fmt = useMoneyFormat();
  const { style } = useDateStyle();
  const thisMonth = today.slice(0, 7);
  const lastMonth = previousMonthKey(today);
  const availableMonths = [...new Set([thisMonth, lastMonth, ...expenseMonths(group.expenses)])].sort((a, b) => b.localeCompare(a));
  const [period, setPeriod] = useState<string>("all");

  const summary = computeGroupTotals({
    members: group.members,
    expenses: group.expenses,
    settlements: group.settlements,
    selfId: group.selfId,
    month: period,
  });
  const lines = summary.memberLines;
  const scale = Math.max(1, ...lines.flatMap((line) => [line.paid, line.share]));
  const catScale = Math.max(1, ...summary.categories.map((item) => item.spend));

  const periodOptions: Record<string, string> = {
    all: "All time",
    ...Object.fromEntries(
      availableMonths.map((month) => [
        month,
        `${formatMonthYear(`${month}-01`, style)}${month === thisMonth ? " (this month)" : month === lastMonth ? " (last month)" : ""}`,
      ]),
    ),
  };

  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
        <span className="text-[12px] font-medium text-muted-foreground">
          {summary.expenseCount} {summary.expenseCount === 1 ? "expense" : "expenses"} in period
        </span>
        <Select value={period} items={periodOptions} onValueChange={(value) => value && setPeriod(value)}>
          <SelectTrigger size="sm" className="h-8 w-auto min-w-44 text-xs" aria-label="Totals period">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {Object.entries(periodOptions).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <section className="grid grid-cols-3 border-b border-border" aria-label="Group totals">
        <Stat label="Group spend" value={fmt.money(summary.spend)} className="border-r border-border" />
        <Stat label="Your share" value={fmt.money(summary.yourShare)} className="border-r border-border" />
        <Stat label="You paid" value={fmt.money(summary.youPaid)} />
      </section>
      <div className="grid grid-cols-1 divide-y divide-border 2xl:grid-cols-2 2xl:divide-x 2xl:divide-y-0">
        <section className="p-5">
          <SplitCardHead title="Who spent what" hint="Paid for the group, and their own share of it" />
          {lines.length === 0 ? (
            <EmptyNote>Totals appear once the group has expenses in this period.</EmptyNote>
          ) : (
            <>
              <p className="mt-3 flex gap-4 text-[12px] font-medium text-muted-foreground" aria-hidden>
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-primary" /> Paid
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-chart-soft" /> Share
                </span>
              </p>
              <ul className="mt-3 flex flex-col gap-4">
                {lines.map((line) => (
                  <li key={line.id} className="grid grid-cols-1 items-center gap-1 sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)] sm:gap-x-3">
                    <span className="truncate sm:row-span-2 text-[14px] font-medium text-display">{line.id === group.selfId ? "You" : line.name}</span>
                    <Bar value={line.paid} scale={scale} tone="bg-primary" label={`paid ${fmt.money(line.paid)}`} />
                    <Bar value={line.share} scale={scale} tone="bg-chart-soft" label={`share ${fmt.money(line.share)}`} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
        <section className="p-5">
          <SplitCardHead title="By category" hint="Which category ate the money" />
          {summary.categories.length === 0 ? (
            <EmptyNote>No expenses in this period.</EmptyNote>
          ) : (
            <ul className="mt-3 flex flex-col gap-3.5">
              {summary.categories.map((cat) => (
                <li key={cat.category} className="flex flex-col gap-1">
                  <div className="flex items-baseline justify-between gap-2 text-[13px]">
                    <span className="truncate font-medium text-display">
                      {cat.category} <span className="font-normal text-muted-foreground">· {cat.count}</span>
                    </span>
                    <span className="figure shrink-0 text-display">
                      {fmt.money(cat.spend)} <span className="text-xs text-muted-foreground">({cat.pct}%)</span>
                    </span>
                  </div>
                  <span className="h-2 overflow-hidden rounded-full bg-secondary">
                    <span
                      className="block h-full rounded-full bg-primary/80"
                      style={{ width: `${Math.max(cat.spend > 0 ? 3 : 0, (cat.spend / catScale) * 100)}%` }}
                    />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function Bar({ value, scale, tone, label }: { value: number; scale: number; tone: string; label: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-secondary">
        <span className={cn("block h-full rounded-full", tone)} style={{ width: `${Math.max(value > 0 ? 2 : 0, (value / scale) * 100)}%` }} />
      </span>
      <span className="figure w-28 shrink-0 text-right text-[12px] text-muted-foreground">{label}</span>
    </span>
  );
}

function Stat({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={cn("min-w-0 px-2.5 py-3 sm:px-5", className)}>
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="mt-0.5 break-words text-[15px] font-semibold tabular-nums text-display">{value}</p>
    </div>
  );
}
