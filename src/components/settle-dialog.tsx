"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeftRight } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "@/lib/status";
import { useFrame } from "@/components/app-frame";
import { DatePicker } from "@/components/date-picker";
import { PayPanel } from "@/components/payment-details";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import type { ShareBook } from "@/db/shares";
import { useDateFormat } from "@/components/use-date-style";
import { useMoneyFormat } from "@/components/use-money-format";
import { CURRENCIES, currencySymbol } from "@/lib/constants";
import { cleanDecimalInput } from "@/lib/format";
import { roundMoney } from "@/lib/money";
import { settleSchemaFor, type SettleValues } from "@/lib/schemas";
import type { TransactionDto } from "@/lib/types";

const CURRENCY_OPTIONS = Object.fromEntries(CURRENCIES.map((item) => [item.code, `${item.code} · ${item.name}`]));

type Settlement = ShareBook["settlements"][number];

export type SettleDraft = {
  fromId: string;
  toId: string;
  amount: string;
  groupId: string;
};

function formatAuditDate(value: string, locale: string, timeZone: string) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(new Date(value));
}

type SettleFormValues = {
  fromPersonId: string;
  toPersonId: string;
  currency: string;
  /** Held as text so the input can filter digits; the schema parses it on the way out. */
  amount: string;
  fxRate: string;
  date: string;
  groupId: string;
  note: string;
  transactionId: string;
};

function defaultsFor(today: string, baseCurrency: string, draft: SettleDraft, settlement?: Settlement): SettleFormValues {
  const hasForeign = Boolean(settlement && settlement.foreignAmount != null && settlement.fxRate != null && settlement.currency && settlement.currency !== baseCurrency);
  return {
    fromPersonId: settlement?.fromPersonId ?? draft.fromId,
    toPersonId: settlement?.toPersonId ?? draft.toId,
    currency: hasForeign ? settlement!.currency! : baseCurrency,
    amount: settlement ? String(hasForeign ? settlement.foreignAmount : settlement.amount) : draft.amount,
    fxRate: hasForeign ? String(settlement!.fxRate) : "",
    date: settlement?.date ?? today,
    groupId: settlement?.groupId ?? (draft.groupId || "none"),
    note: settlement?.note ?? "",
    transactionId: settlement?.transaction?.id ?? "none",
  };
}

export function SettleDialog({
  open,
  today,
  book,
  transactions,
  draft,
  settlement,
  groupLocked = false,
  onOpenChange,
  onSave,
  onDelete,
}: {
  open: boolean;
  today: string;
  book: ShareBook;
  transactions: TransactionDto[];
  draft: SettleDraft;
  settlement?: Settlement;
  groupLocked?: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (input: unknown, id?: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const dates = useDateFormat();
  const fmt = useMoneyFormat();
  const baseCurrency = fmt.currency;
  const sessionKey = `${open ? "open" : "closed"}:${settlement?.id ?? "new"}:${settlement?.version ?? ""}:${draft.fromId}:${draft.toId}:${draft.amount}:${draft.groupId}:${baseCurrency}`;
  const [session, setSession] = useState(sessionKey);
  const [defaults, setDefaults] = useState<SettleFormValues>(() => defaultsFor(today, baseCurrency, draft, settlement));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (session !== sessionKey) {
    setSession(sessionKey);
    if (open) {
      setDefaults(defaultsFor(today, baseCurrency, draft, settlement));
      setError(null);
      setPending(false);
      setConfirmDelete(false);
    }
  }

  const form = useForm<SettleFormValues, unknown, SettleValues>({
    resolver: zodResolver(settleSchemaFor(baseCurrency)),
    defaultValues: defaults,
  });

  useEffect(() => {
    if (!open) return;
    form.reset(defaults);
  }, [open, defaults, form]);

  const fromId = useWatch({ control: form.control, name: "fromPersonId" });
  const toId = useWatch({ control: form.control, name: "toPersonId" });
  const currency = (useWatch({ control: form.control, name: "currency" }) ?? baseCurrency).toUpperCase();
  const amount = useWatch({ control: form.control, name: "amount" });
  const fxRateValue = useWatch({ control: form.control, name: "fxRate" }) ?? "";
  const transactionId = useWatch({ control: form.control, name: "transactionId" });

  const foreign = currency !== baseCurrency;
  const parsedRate = Number(fxRateValue);
  const validRate = foreign && Number.isFinite(parsedRate) && parsedRate > 0 ? Math.round(parsedRate * 1e6) / 1e6 : null;
  const typedValue = Number(amount) || 0;
  const value = foreign ? (validRate ? roundMoney(typedValue * validRate) : 0) : typedValue;

  const bank = transactions.find((transaction) => transaction.id === transactionId);
  const gap = bank && value > 0 && bank.amount !== value;
  const groupId = useWatch({ control: form.control, name: "groupId" });
  const scope = groupId === "none" ? book.overall : book.groups.find((group) => group.id === groupId)?.balances;
  const openDebt = scope ? [...scope.youOwe, ...scope.youAreOwed, ...scope.others].find((debt) => debt.fromId === fromId && debt.toId === toId) : undefined;
  const reverse = scope ? [...scope.youOwe, ...scope.youAreOwed, ...scope.others].find((debt) => debt.fromId === toId && debt.toId === fromId) : undefined;
  const nameOf = (id: string) => book.people.find((person) => person.id === id)?.name ?? "Someone";
  const { user } = useFrame();
  const payee = toId === book.self.id ? book.self : book.people.find((person) => person.id === toId);
  const groupName = groupId !== "none" ? book.groups.find((group) => group.id === groupId)?.name : undefined;

  function swap() {
    form.setValue("fromPersonId", toId);
    form.setValue("toPersonId", fromId);
  }

  async function submit(values: SettleValues) {
    setPending(true);
    setError(null);
    try {
      await onSave({
        fromPersonId: values.fromPersonId,
        toPersonId: values.toPersonId,
        amount: values.amount,
        currency: values.currency,
        foreignAmount: values.foreignAmount,
        fxRate: values.fxRate,
        date: values.date,
        groupId: values.groupId === "none" ? null : values.groupId,
        note: values.note,
        transactionId: values.transactionId === "none" ? null : values.transactionId,
        ...(settlement ? { version: settlement.version } : {}),
      }, settlement?.id);
      toast.success(settlement ? "Settlement updated" : "Settlement recorded");
      onOpenChange(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not record that settlement.");
    } finally {
      setPending(false);
    }
  }

  const lines = [...transactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
  const peopleItems = Object.fromEntries(book.people.map((person) => [person.id, person.name]));
  const groupItems = { ...(groupLocked ? {} : { none: "Outside a group" }), ...Object.fromEntries(book.groups.map((group) => [group.id, group.kind === "direct" ? `${group.name} (direct)` : group.name])) };
  const bankItems = {
    none: "None",
    ...Object.fromEntries(lines.map((transaction) => [transaction.id, `${transaction.merchant} · ${fmt.money(transaction.amount)} · ${dates.entry(transaction.date)}`])),
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{settlement ? "Edit settlement" : "Settle up"}</DialogTitle>
          <DialogDescription>{settlement ? "Update the payment details. A linked bank line stays in your personal ledger." : "Record money that changed hands. A linked bank line stays in your personal ledger."}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form className="grid gap-5" noValidate onSubmit={form.handleSubmit(submit)}>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
              <FormField
                control={form.control}
                name="fromPersonId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Who paid</FormLabel>
                    <Select items={peopleItems} value={field.value} onValueChange={(value) => value && field.onChange(value)}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {book.people.map((person) => (
                          <SelectItem key={person.id} value={person.id}>
                            {person.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormItem>
                )}
              />
              <Button type="button" variant="outline" size="icon" className="mb-0.5" aria-label="Swap who paid and who received" title="Swap" onClick={swap}>
                <ArrowLeftRight className="size-4" />
              </Button>
              <FormField
                control={form.control}
                name="toPersonId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Who received</FormLabel>
                    <Select items={peopleItems} value={field.value} onValueChange={(value) => value && field.onChange(value)}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {book.people.map((person) => (
                          <SelectItem key={person.id} value={person.id}>
                            {person.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
              <FormField
                control={form.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Amount</FormLabel>
                    <div className="relative">
                      <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-[13px] font-semibold text-muted-foreground">{currencySymbol(currency).trim()}</span>
                      <FormControl>
                        <Input
                          inputMode="decimal"
                          autoComplete="off"
                          className="figure pl-13 text-base"
                          {...field}
                          onChange={(event) => field.onChange(cleanDecimalInput(event.target.value, fmt.locale))}
                        />
                      </FormControl>
                    </div>
                    {foreign && validRate && typedValue > 0 ? (
                      <p className="text-xs text-muted-foreground">= {fmt.money(value)} at {fmt.rate(validRate)} per {currency}</p>
                    ) : null}
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="date"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Date</FormLabel>
                    <FormControl>
                      <DatePicker value={field.value} onChange={field.onChange} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className={foreign ? "grid grid-cols-2 gap-4" : "grid gap-4"}>
              <FormField
                control={form.control}
                name="currency"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Currency</FormLabel>
                    <Select
                      items={{ ...CURRENCY_OPTIONS, ...(CURRENCY_OPTIONS[field.value] ? {} : { [field.value]: field.value }) }}
                      value={field.value}
                      onValueChange={(value) => value && field.onChange(value)}
                    >
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {[...CURRENCIES.map((item) => item.code), ...(CURRENCY_OPTIONS[field.value] ? [] : [field.value])].map((code) => (
                          <SelectItem key={code} value={code}>
                            {CURRENCY_OPTIONS[code] ?? code}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {foreign ? (
                <FormField
                  control={form.control}
                  name="fxRate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Rate to {baseCurrency}</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          inputMode="decimal"
                          autoComplete="off"
                          placeholder={baseCurrency === "EUR" ? "0.007" : "134.25"}
                          onChange={(event) => field.onChange(cleanDecimalInput(event.target.value, fmt.locale))}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ) : null}
            </div>

            {openDebt || reverse ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-secondary px-3 py-2.5 text-[13px]">
                <span className="text-muted-foreground">
                  {openDebt ? (
                    <>
                      {nameOf(fromId)} {fromId === book.self.id ? "owe" : "owes"} {nameOf(toId)} <span className="figure text-display">{fmt.money(openDebt.amount)}</span>
                    </>
                  ) : (
                    <>
                      {nameOf(toId)} owes {nameOf(fromId)}, not the other way. Swap?
                    </>
                  )}
                </span>
                {openDebt ? (
                  value === openDebt.amount ? (
                    <span className="font-semibold text-credit">Settles it in full</span>
                  ) : (
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={() => {
                        form.setValue("currency", baseCurrency);
                        form.setValue("fxRate", "");
                        form.setValue("amount", String(openDebt.amount), { shouldValidate: true });
                      }}
                    >
                      Use full amount
                    </Button>
                  )
                ) : (
                  <Button type="button" variant="secondary" size="xs" onClick={swap}>
                    Swap
                  </Button>
                )}
              </div>
            ) : null}

            {!settlement && payee && value > 0 && (fromId === book.self.id || toId === book.self.id) ? (
              <PayPanel
                payee={payee}
                recipientName={payee.isSelf ? user.name : payee.name}
                payerName={nameOf(fromId)}
                amount={value}
                youPay={fromId === book.self.id}
                reference={`Khata ${groupName ?? "settle up"}`}
              />
            ) : null}

            <FormField
              control={form.control}
              name="groupId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Group</FormLabel>
                  <Select items={groupItems} value={field.value} onValueChange={(value) => value && field.onChange(value)}>
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {groupLocked ? null : <SelectItem value="none">Outside a group</SelectItem>}
                      {book.groups.map((group) => (
                        <SelectItem key={group.id} value={group.id}>
                          {group.kind === "direct" ? `${group.name} (direct)` : group.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>Inside a group, this changes that group. Outside, only the overall book.</FormDescription>
                </FormItem>
              )}
            />

            {groupLocked ? null : (
              <FormField
                control={form.control}
                name="transactionId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Bank line</FormLabel>
                    <Select items={bankItems} value={field.value} onValueChange={(value) => value && field.onChange(value)}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="None" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="none">None</SelectItem>
                        {lines.map((transaction) => (
                          <SelectItem key={transaction.id} value={transaction.id}>
                            <span className="flex w-full min-w-0 items-center justify-between gap-3">
                              <span className="min-w-0 truncate">
                                {transaction.merchant} <span className="deva text-[13px] text-muted-foreground">· {dates.entry(transaction.date)}</span>
                              </span>
                              <span className="figure shrink-0 text-[13px]">{fmt.money(transaction.amount)}</span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {gap && bank ? (
                      <FormDescription>
                        The bank line is {fmt.money(bank.amount)}. This settlement is {fmt.money(value)}. The difference stays on the bank line.
                      </FormDescription>
                    ) : null}
                  </FormItem>
                )}
              />
            )}

            <FormField
              control={form.control}
              name="note"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Note</FormLabel>
                  <FormControl>
                    <Textarea rows={2} placeholder="Optional" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {settlement ? (
              <section aria-label="Settlement history" className="rounded-xl bg-secondary/70 px-3 py-2.5 text-[13px] text-muted-foreground">
                <p>Added by {settlement.createdByName ?? "Someone"} · {formatAuditDate(settlement.createdAt, fmt.locale, fmt.timezone)}</p>
                {settlement.version > 1 ? <p className="mt-0.5">Last edited by {settlement.updatedByName ?? "Someone"} · {formatAuditDate(settlement.updatedAt, fmt.locale, fmt.timezone)}</p> : null}
              </section>
            ) : null}

            {error ? (
              <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
                {error}
              </p>
            ) : null}

            <DialogFooter className="gap-2 max-sm:flex-col-reverse sm:justify-between">
              {settlement ? (
                confirmDelete ? (
                  <span className="flex gap-2 max-sm:w-full">
                    <Button
                      type="button"
                      variant="destructive"
                      className="max-sm:flex-1"
                      disabled={pending}
                      onClick={() => {
                        setPending(true);
                        setError(null);
                        void onDelete(settlement.id)
                          .then(() => {
                            toast.success("Settlement removed");
                            onOpenChange(false);
                          })
                          .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Could not remove that settlement."))
                          .finally(() => setPending(false));
                      }}
                    >
                      {pending ? "Deleting" : "Yes, delete"}
                    </Button>
                    <Button type="button" variant="ghost" className="max-sm:flex-1" disabled={pending} onClick={() => setConfirmDelete(false)}>
                      Keep
                    </Button>
                  </span>
                ) : (
                  <Button type="button" variant="ghost" className="max-sm:w-full hover:text-destructive" disabled={pending} onClick={() => setConfirmDelete(true)}>
                    Delete settlement
                  </Button>
                )
              ) : (
                <span className="max-sm:hidden" />
              )}
              <span className="flex gap-2 max-sm:w-full">
                <Button type="button" variant="outline" className="max-sm:flex-1" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button type="submit" className="max-sm:flex-1" disabled={pending}>
                  {pending ? "Saving" : settlement ? "Save settlement" : value > 0 ? `Record ${fmt.money(value)}` : "Record payment"}
                </Button>
              </span>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}