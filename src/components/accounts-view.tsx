"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus, Trash2, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "@/lib/status";
import { accountFormSchema, type AccountFormValues } from "@/lib/schemas";
import type { AccountDto } from "@/lib/types";
import { PageHeader } from "@/components/page-header";
import { useMoneyFormat } from "@/components/use-money-format";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { cn } from "cn";

/** What each account currently holds, so the list is a summary and not just names. */
type Usage = { count: number; balance?: number };

export function AccountsView({
  accounts,
  usage,
  onSave,
  onDelete,
}: {
  accounts: AccountDto[];
  /** Entry count per account name, keyed by name. */
  usage: Record<string, Usage>;
  onSave: (name: string, id?: string, openingBalance?: number) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const fmt = useMoneyFormat();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<AccountDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const sessionKey = `${open}:${editing?.id ?? "new"}`;
  const [session, setSession] = useState(sessionKey);
  const [defaults, setDefaults] = useState<AccountFormValues>({ name: "", openingBalance: "0" });

  if (session !== sessionKey) {
    setSession(sessionKey);
    if (open) {
      setDefaults({ name: editing?.name ?? "", openingBalance: String(editing?.openingBalance ?? 0) });
      setError(null);
      setConfirming(null);
    }
  }

  const form = useForm<AccountFormValues>({
    resolver: zodResolver(accountFormSchema),
    defaultValues: defaults,
  });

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
      await onSave(values.name, editing?.id, Number(values.openingBalance));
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
  const total = accounts.reduce((sum, account) => sum + (usage[account.name]?.balance ?? account.openingBalance ?? 0), 0);

  return (
    <div className="rise flex flex-col gap-6">
      <PageHeader
        eyebrow="Your money"
        title="Accounts"
        description="Balances include your opening amount and recorded money movements. Use the opening balance for money held before your first entry."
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
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-3xl bg-card p-5 shadow-card">
            <div>
              <div className="text-[13px] font-medium text-muted-foreground">Total across accounts</div>
              <div className="mt-1.5 text-[22px] leading-none font-semibold tracking-[-0.03em] tabular-nums text-display">{fmt.money(total)}</div>
            </div>
            <span className="rounded-md bg-secondary px-2 py-1 text-[12px] font-medium text-muted-foreground tabular-nums">
              {used} of {accounts.length} in use
            </span>
          </div>

          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {accounts.map((account) => {
              const count = usage[account.name]?.count ?? 0;
              const balance = usage[account.name]?.balance ?? account.openingBalance ?? 0;
              const busy = confirming === account.id;
              return (
                <li key={account.id} className="flex flex-col rounded-3xl bg-card p-5 shadow-card">
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground" aria-hidden>
                        <Wallet className="size-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[14px] font-semibold text-display">{account.name}</span>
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
                  <div className={cn("mt-5 text-[22px] leading-none font-semibold tracking-[-0.03em] tabular-nums", balance < 0 ? "text-negative" : "text-display")}>{fmt.money(balance)}</div>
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
            <DialogDescription>Set the amount held before the first recorded entry. It can be negative for an overdraft.</DialogDescription>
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
                      <Input autoFocus autoComplete="off" placeholder="Girokonto, Tagesgeld, PayPal…" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField control={form.control} name="openingBalance" render={({ field }) => (
                <FormItem><FormLabel>Opening balance ({fmt.currency})</FormLabel><FormControl><Input inputMode="decimal" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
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