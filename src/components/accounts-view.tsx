"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus, Trash2, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { CURRENCIES } from "@/lib/constants";
import type { AccountSummary } from "@/lib/dashboard";
import { formatMoney } from "@/lib/format";
import { toast } from "@/lib/status";
import { accountFormSchema, type AccountFormValues } from "@/lib/schemas";
import type { AccountDto } from "@/lib/types";
import { PageHeader } from "@/components/page-header";
import { useMoneyFormat } from "@/components/use-money-format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "cn";

/** What each account currently holds, so the list is a summary and not just names. */
type Usage = { count: number; summary?: AccountSummary };

export function AccountsView({
  accounts,
  usage,
  fxLoading = false,
  onSave,
  onDelete,
}: {
  accounts: AccountDto[];
  /** Entry count and computed summary per account name. */
  usage: Record<string, Usage>;
  fxLoading?: boolean;
  onSave: (name: string, id?: string, openingBalance?: number, currency?: string | null) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const fmt = useMoneyFormat();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<AccountDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const initialCurrencyValue = (account: AccountDto | null) =>
    account?.currency && account.currency.toUpperCase() !== fmt.currency ? account.currency.toUpperCase() : "__base__";

  const sessionKey = `${open}:${editing?.id ?? "new"}:${fmt.currency}`;
  const [session, setSession] = useState(sessionKey);
  const [defaults, setDefaults] = useState<AccountFormValues>({ name: "", openingBalance: "0", currency: "__base__" });

  if (session !== sessionKey) {
    setSession(sessionKey);
    if (open) {
      setDefaults({
        name: editing?.name ?? "",
        openingBalance: String(editing?.openingBalance ?? 0),
        currency: initialCurrencyValue(editing),
      });
      setError(null);
      setConfirming(null);
    }
  }

  const form = useForm<AccountFormValues>({
    resolver: zodResolver(accountFormSchema),
    defaultValues: defaults,
  });

  const selectedCurrencyField = useWatch({ control: form.control, name: "currency" });
  const effectiveFormCurrency = selectedCurrencyField && selectedCurrencyField !== "__base__" ? selectedCurrencyField : fmt.currency;

  useEffect(() => {
    if (!open) return;
    form.reset(defaults);
  }, [open, defaults, form]);

  function start(account?: AccountDto) {
    setEditing(account ?? null);
    setError(null);
    setOpen(true);
  }

  async function submit(values: AccountFormValues) {
    setPending(true);
    setError(null);
    try {
      const nextCurrency = !values.currency || values.currency === "__base__" || values.currency === fmt.currency ? null : values.currency;
      await onSave(values.name, editing?.id, Number(values.openingBalance), nextCurrency);
      toast.success(editing ? "Account updated" : "Account added");
      setOpen(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save that account.");
    } finally {
      setPending(false);
    }
  }

  async function remove(account: AccountDto) {
    setConfirming(null);
    setPending(true);
    try {
      await onDelete(account.id);
      toast.success(`${account.name} removed`);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not remove that account.");
    } finally {
      setPending(false);
    }
  }

  const max = Math.max(1, ...accounts.map((account) => usage[account.name]?.count ?? 0));
  const used = accounts.filter((account) => (usage[account.name]?.count ?? 0) > 0).length;
  const total = accounts.reduce(
    (sum, account) => sum + (usage[account.name]?.summary?.expectedBaseBalance ?? account.openingBalance ?? 0),
    0,
  );
  const totalOpening = accounts.reduce((sum, account) => {
    const summary = usage[account.name]?.summary;
    const opening = account.openingBalance ?? 0;
    if (!summary?.isForeign) return sum + opening;
    return sum + (summary.rateToBase != null ? opening * summary.rateToBase : opening);
  }, 0);
  const totalCredits = accounts.reduce((sum, account) => {
    const summary = usage[account.name]?.summary;
    const credits = summary?.nativeCredits ?? 0;
    if (!summary?.isForeign) return sum + credits;
    return sum + (summary.rateToBase != null ? credits * summary.rateToBase : credits);
  }, 0);
  const totalSpent = accounts.reduce((sum, account) => {
    const summary = usage[account.name]?.summary;
    const spent = summary?.nativeSpent ?? 0;
    if (!summary?.isForeign) return sum + spent;
    return sum + (summary.rateToBase != null ? spent * summary.rateToBase : spent);
  }, 0);
  const showNative = (amount: number, currency: string) =>
    fmt.hidden ? "XXXX.XX" : formatMoney(amount, { currency, locale: fmt.locale });
  const hasForeignAccounts = accounts.some((account) => Boolean(account.currency && account.currency.toUpperCase() !== fmt.currency));
  const anyLiveEstimate = accounts.some((account) => usage[account.name]?.summary?.estimatedWithLiveFx);

  const currencyItems: Record<string, string> = {
    __base__: `Book currency (${fmt.currency})`,
    ...Object.fromEntries(CURRENCIES.map((c) => [c.code, `${c.code} — ${c.name}`])),
    ...(editing?.currency && !CURRENCIES.some((c) => c.code === editing.currency) ? { [editing.currency]: editing.currency } : {}),
  };

  return (
    <div className="rise flex flex-col gap-6">
      <PageHeader
        eyebrow="Your money"
        title="Accounts"
        description="Balances include your opening amount and recorded money movements. Cards in another currency show their native balance plus an estimated value in your book currency using live exchange rates."
        actions={
          <Button type="button" onClick={() => start()}>
            <Plus />
            Add account
          </Button>
        }
      />

      {accounts.length === 0 ? (
        <Empty className="rounded-3xl border border-dashed border-border bg-card">
          <EmptyHeader>
            <span className="mx-auto flex size-9 items-center justify-center rounded-lg bg-accent text-accent-foreground">
              <Wallet className="size-5" aria-hidden />
            </span>
            <EmptyTitle>No accounts yet</EmptyTitle>
            <EmptyDescription>Add a bank, a wallet or cash so every entry has somewhere to go.</EmptyDescription>
          </EmptyHeader>
          <Button type="button" className="mx-auto mt-5" onClick={() => start()}>
            <Plus />
            Add account
          </Button>
        </Empty>
      ) : (
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-4 rounded-3xl bg-card p-5 shadow-card">
            <div>
              <div className="text-[13px] font-medium text-muted-foreground">Total across accounts</div>
              <div className="mt-1.5 text-[22px] leading-none font-semibold tracking-[-0.03em] tabular-nums text-display">
                {!fmt.hidden && anyLiveEstimate ? "≈ " : ""}
                {fmt.money(total)}
              </div>
              {hasForeignAccounts ? (
                <p className="mt-1.5 text-[11px] text-muted-foreground">
                  {fxLoading
                    ? "Fetching live exchange rates…"
                    : anyLiveEstimate
                      ? "Includes live FX estimate for foreign-currency cards (approximate)"
                      : "Live exchange rates unavailable right now — showing recorded ledger amounts"}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[12px] tabular-nums">
              <div>
                <div className="text-[11px] text-muted-foreground">Starting balance</div>
                <div className="mt-0.5 font-semibold text-display">{fmt.money(totalOpening)}</div>
              </div>
              <div>
                <div className="text-[11px] text-muted-foreground">Total in</div>
                <div className="mt-0.5 font-semibold text-credit">+{fmt.money(totalCredits)}</div>
              </div>
              <div>
                <div className="text-[11px] text-muted-foreground">Total spent</div>
                <div className="mt-0.5 font-semibold text-display">{fmt.money(totalSpent)}</div>
              </div>
              <span className="rounded-md bg-secondary px-2 py-1 text-[12px] font-medium text-muted-foreground">
                {used} of {accounts.length} in use
              </span>
            </div>
          </div>

          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {accounts.map((account) => {
              const count = usage[account.name]?.count ?? 0;
              const summary = usage[account.name]?.summary;
              const acctCurrency = summary?.currency ?? account.currency ?? fmt.currency;
              const isForeign = summary?.isForeign ?? Boolean(account.currency && account.currency.toUpperCase() !== fmt.currency);
              const nativeBalance = summary?.nativeBalance ?? account.openingBalance ?? 0;
              const busy = confirming === account.id;
              return (
                <li key={account.id} className="flex flex-col rounded-3xl bg-card p-5 shadow-card">
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground" aria-hidden>
                        <Wallet className="size-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-[14px] font-semibold text-display">{account.name}</span>
                          {isForeign ? (
                            <Badge variant="outline" className="h-4 shrink-0 px-1.5 text-[10px]">
                              {acctCurrency}
                            </Badge>
                          ) : null}
                        </span>
                        <span className="block text-[12px] text-muted-foreground tabular-nums">{count === 0 ? "No entries yet" : `${count} ${count === 1 ? "entry" : "entries"}`}</span>
                      </span>
                    </span>
                    {busy ? null : (
                      <span className="flex shrink-0 items-center gap-0.5">
                        <Button type="button" variant="ghost" size="icon-sm" className="size-8 rounded-lg px-0 hover:bg-secondary" aria-label={`Edit ${account.name}`} title="Edit" onClick={() => start(account)}>
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="size-8 rounded-lg px-0 hover:bg-destructive/10 hover:text-destructive"
                          aria-label={`Delete ${account.name}`}
                          title={count > 0 ? "Move or remove its entries first" : "Delete"}
                          disabled={count > 0}
                          onClick={() => setConfirming(account.id)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </span>
                    )}
                  </div>
                  <div className={cn("mt-5 text-[22px] leading-none font-semibold tracking-[-0.03em] tabular-nums", nativeBalance < 0 ? "text-negative" : "text-display")}>
                    {showNative(nativeBalance, acctCurrency)}
                  </div>
                  {isForeign ? (
                    <p className="mt-1.5 text-[11px] text-muted-foreground tabular-nums">
                      {summary?.estimatedWithLiveFx && summary.rateToBase != null
                        ? `≈ ${fmt.money(summary.expectedBaseBalance)} · 1 ${acctCurrency} ≈ ${summary.rateToBase} ${fmt.currency}`
                        : fxLoading
                          ? "Loading live FX rate…"
                          : "Expected base value unavailable offline"}
                    </p>
                  ) : null}
                  <div className="mt-3.5 grid grid-cols-3 gap-2 rounded-2xl bg-secondary/50 px-3 py-2 text-[11px] tabular-nums">
                    <div className="min-w-0">
                      <div className="text-muted-foreground">Started</div>
                      <div className="mt-0.5 break-words font-semibold text-display">
                        {showNative(account.openingBalance ?? 0, acctCurrency)}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-muted-foreground">In</div>
                      <div className={cn("mt-0.5 break-words font-semibold", (summary?.nativeCredits ?? 0) > 0 ? "text-credit" : "text-display")}>
                        {showNative(summary?.nativeCredits ?? 0, acctCurrency)}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-muted-foreground">Spent</div>
                      <div className="mt-0.5 break-words font-semibold text-display">
                        {showNative(summary?.nativeSpent ?? 0, acctCurrency)}
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary" role="presentation">
                    <div className="h-full rounded-full bg-brand" style={{ width: `${(count / max) * 100}%` }} />
                  </div>
                  {busy ? (
                    <div className="mt-4 flex items-center justify-between gap-2 rounded-xl bg-destructive/8 px-3 py-2">
                      <span className="text-[12px] font-medium text-destructive">Delete this account?</span>
                      <span className="flex gap-1.5">
                        <Button type="button" variant="outline" size="xs" onClick={() => setConfirming(null)}>
                          Keep
                        </Button>
                        <Button type="button" variant="destructive" size="xs" disabled={pending} onClick={() => void remove(account)}>
                          Delete
                        </Button>
                      </span>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>

          <p className="text-[13px] text-muted-foreground">An account can only be deleted while no entries use it. Move or remove those entries first.</p>
        </section>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit account" : "New account"}</DialogTitle>
            <DialogDescription>Set the account currency and any opening balance held before your first recorded entry.</DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form className="grid gap-4" noValidate onSubmit={form.handleSubmit(submit)}>
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Name</FormLabel>
                    <FormControl>
                      <Input autoFocus autoComplete="off" placeholder="Dollar Card, Girokonto, Cash…" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="currency"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Account currency</FormLabel>
                    <Select items={currencyItems} value={field.value} onValueChange={(value) => value && field.onChange(value)}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {Object.entries(currencyItems).map(([code, label]) => (
                          <SelectItem key={code} value={code}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="openingBalance"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Opening balance ({effectiveFormCurrency})</FormLabel>
                    <FormControl>
                      <Input inputMode="decimal" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {error ? (
                <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
                  {error}
                </p>
              ) : null}
              <DialogFooter>
                <Button type="submit" disabled={pending}>
                  {pending ? "Saving" : editing ? "Save changes" : "Add account"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
