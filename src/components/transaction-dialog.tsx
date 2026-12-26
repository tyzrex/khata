"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, RotateCcw, Split, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { EntryAiDraft } from "@/components/entry-ai-draft";
import { merchantKey } from "@/lib/bank-matching";
import { clearEntryFormDraft, readEntryFormDraft, storeEntryFormDraft, useConnection } from "@/lib/entry-drafts";
import { toast } from "@/lib/status";
import { DatePicker } from "@/components/date-picker";
import { ReceiptScanPanel } from "@/components/splits/receipt-scan-panel";
import { TransactionInsights } from "@/components/transaction-insights";
import { transactionContext } from "@/lib/ledger-insights";
import { ResponsiveOverlay } from "@/components/responsive-overlay";
import { useLiveFxRates } from "@/components/use-fx";
import { useMoneyFormat } from "@/components/use-money-format";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { SEGMENT, SEGMENT_OFF, SEGMENT_ON } from "@/components/segmented";
import { CURRENCIES, currencySymbol, type TxType } from "@/lib/constants";
import { cleanDecimalInput, formatMoney, formatMonthYear } from "@/lib/format";
import { addMonthsToKey, budgetMonthKey } from "@/lib/finance";
import { effectiveAccountCurrency, rateToBase } from "@/lib/fx";
import { classifyGroceryCategory, GROCERY_CATEGORIES, GROCERY_CATEGORY_LABELS, type GroceryCategory } from "@/lib/grocery-categories";
import { roundMoney } from "@/lib/money";
import { transactionDraftSchemaFor, type TransactionDraft, type TransactionEntry } from "@/lib/schemas";
import type { ParsedReceipt, TransactionReceiptDataInput } from "@/lib/receipt-parser";
import type { AccountDto, CategoryDto, TransactionDto } from "@/lib/types";

const TYPES: { id: TxType; label: string }[] = [
  { id: "expense", label: "Expense" },
  { id: "income", label: "Income" },
  { id: "transfer", label: "Transfer" },
];

const MERCHANT_LABEL: Record<TxType, string> = { expense: "Merchant", income: "From", transfer: "Description" };
const MERCHANT_PLACEHOLDER: Record<TxType, string> = { expense: "REWE", income: "Employer", transfer: "Moving to savings" };

function categoryFor(type: TxType, current: string) {
  if (type === "income") return "Income";
  if (type === "transfer") return "Transfer";
  if (current === "Income" || current === "Transfer") return "Food";
  return current || "Food";
}

/** The amount box holds what was typed, so a foreign entry opens in its typed currency. */
function fromTransaction(transaction: TransactionDto): TransactionDraft {
  return {
    date: transaction.date,
    type: transaction.type,
    currency: transaction.currency,
    amount: String(transaction.foreignAmount ?? transaction.amount),
    fxRate: transaction.fxRate == null ? "" : String(transaction.fxRate),
    category: transaction.category,
    merchant: transaction.merchant,
    account: transaction.account,
    destinationAccount: transaction.destinationAccount ?? "",
    transferDirection: transaction.transferDirection ?? "in",
    note: transaction.note,
    receiptData: transaction.receiptData,
    budgetMonths: transaction.budgetMonths ?? 1,
  };
}

function blank(today: string, account: string, baseCurrency: string): TransactionDraft {
  return {
    date: today,
    type: "expense",
    currency: baseCurrency,
    amount: "",
    fxRate: "",
    category: "Food",
    merchant: "",
    account,
    destinationAccount: "",
    transferDirection: "in",
    note: "",
    receiptData: null,
    budgetMonths: 1,
  };
}

const CURRENCY_OPTIONS: Record<string, string> = Object.fromEntries(CURRENCIES.map((currency) => [currency.code, `${currency.code} — ${currency.name}`]));
const SPREAD_MONTH_OPTIONS: Record<string, string> = {
  "1": "This month only (1 mo)",
  "2": "2 months",
  "3": "3 months",
  "4": "4 months",
  "6": "6 months",
  "12": "12 months",
};

export function TransactionDialog({
  open,
  owner,
  today,
  accounts,
  categories,
  transaction,
  refunded = 0,
  autoOpenReceipt = false,
  onOpenChange,
  onSave,
  onKeepDraft,
  history,
  onDelete,
  onUnmatch,
  onRefund,
  onSplit,
}: {
  open: boolean;
  owner: string;
  today: string;
  accounts: AccountDto[];
  categories: CategoryDto[];
  transaction?: TransactionDto;
  refunded?: number;
  autoOpenReceipt?: boolean;
  onOpenChange: (open: boolean) => void;
  history: TransactionDto[];
  onKeepDraft?: (entry: TransactionEntry) => void;
  onSave: (input: unknown, id?: string) => Promise<void>;
  onUnmatch?: (entry: TransactionDto) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onRefund?: (id: string, input: { amount: number; date: string; account: string; note: string }) => Promise<void>;
  onSplit?: (transaction: TransactionDto) => void;
}) {
  const fmt = useMoneyFormat();
  const refundable = transaction ? Math.max(0, roundMoney((transaction.foreignAmount ?? transaction.amount) - refunded)) : 0;
  const baseCurrency = fmt.currency;
  const baseCurrencyName = CURRENCIES.find((item) => item.code === baseCurrency)?.name ?? baseCurrency;
  const sessionKey = `${open ? "open" : "closed"}:${transaction?.id ?? "new"}:${today}:${baseCurrency}`;
  const [session, setSession] = useState(sessionKey);
  // A brand-new book has no accounts until the snapshot seeds them, so fall back to a
  // placeholder the schema accepts rather than hardcoding a bank that may not exist.
  const firstAccount = accounts[0]?.name ?? "";
  const firstAccountCurrency = effectiveAccountCurrency(accounts[0], baseCurrency);
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [defaults, setDefaults] = useState<TransactionDraft>(() =>
    transaction ? fromTransaction(transaction) : blank(today, firstAccount, firstAccountCurrency),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundDate, setRefundDate] = useState(today);
  const [refundAccount, setRefundAccount] = useState(firstAccount);
  const [refundNote, setRefundNote] = useState("");
  const [showReceipt, setShowReceipt] = useState(autoOpenReceipt);
  const [detectedReceiptDate, setDetectedReceiptDate] = useState<string | null>(null);

  if (session !== sessionKey) {
    setSession(sessionKey);
    if (open) {
      const saved = !transaction && !autoOpenReceipt ? readEntryFormDraft(owner, baseCurrency) : null;
      const defaultValues = blank(today, firstAccount, firstAccountCurrency);
      const restored = saved ? { ...defaultValues, ...saved } : defaultValues;
      if (saved && !accounts.some((account) => account.name === restored.account)) restored.account = firstAccount;
      if (saved && !categories.some((category) => category.name === restored.category)) {
        restored.category = categoryFor(restored.type, "");
      }
      setDefaults(transaction ? fromTransaction(transaction) : restored);
      setRestoredDraft(Boolean(saved));
      setError(null);
      setConfirmingDelete(false);
      setRefundOpen(false);
      setRefundAmount(transaction ? String(refundable) : "");
      setRefundDate(today);
      setRefundAccount(transaction?.account ?? firstAccount);
      setRefundNote("");
      setDetectedReceiptDate(null);
      setShowReceipt(autoOpenReceipt);
    }
  }

  const draftSchema = useMemo(() => transactionDraftSchemaFor(baseCurrency), [baseCurrency]);

  const form = useForm<TransactionDraft, unknown, TransactionEntry>({
    resolver: zodResolver(draftSchema),
    defaultValues: defaults,
  });

  useEffect(() => {
    if (!open) return;
    form.reset(defaults);
  }, [open, defaults, form]);

  const insights = useMemo(() => open && transaction ? transactionContext(transaction, history) : null, [open, transaction, history]);
  const type = useWatch({ control: form.control, name: "type" });
  const merchant = useWatch({ control: form.control, name: "merchant" });
  const category = useWatch({ control: form.control, name: "category" });
  const accountValue = useWatch({ control: form.control, name: "account" });
  const destinationAccount = useWatch({ control: form.control, name: "destinationAccount" });
  const currency = useWatch({ control: form.control, name: "currency" });
  const entryDate = useWatch({ control: form.control, name: "date" });
  const amountText = useWatch({ control: form.control, name: "amount" });
  const rateText = useWatch({ control: form.control, name: "fxRate" });
  const receiptData = useWatch({ control: form.control, name: "receiptData" });
  const budgetMonthsValue = useWatch({ control: form.control, name: "budgetMonths" }) ?? 1;
  const budgetMonthsCount = Math.max(1, Math.min(24, Number(budgetMonthsValue) || 1));

  const foreign = currency.trim().toUpperCase() !== baseCurrency;
  const fxQuery = useLiveFxRates(baseCurrency, open);
  const liveRateForSelected = useMemo(
    () => (foreign ? rateToBase(currency, baseCurrency, fxQuery.data?.rates) : 1),
    [foreign, currency, baseCurrency, fxQuery.data?.rates],
  );
  const rate = Number(rateText);
  const receiptItemsTotal = receiptData
    ? roundMoney(receiptData.items.reduce((sum, item) => sum + item.amount, 0) + receiptData.taxTip)
    : null;
  // Shown live so the converted figure is never a surprise on save.
  const preview = foreign && Number(amountText) > 0 && rate > 0 ? Math.round(Number(amountText) * rate * 100) / 100 : null;

  useEffect(() => {
    if (!open || transaction || !foreign || rateText.trim() || liveRateForSelected == null) return;
    form.setValue("fxRate", String(liveRateForSelected), { shouldValidate: false });
  }, [open, transaction, foreign, rateText, liveRateForSelected, form]);

  const online = useConnection();

  useEffect(() => {
    if (!open || transaction || autoOpenReceipt) return;
    return form.subscribe({
      formState: { values: true, isDirty: true },
      callback: ({ isDirty }) => {
        if (isDirty) storeEntryFormDraft(owner, baseCurrency, form.getValues());
      },
    });
  }, [autoOpenReceipt, baseCurrency, form, open, owner, transaction]);

  const habit = useMemo(() => {
    if (transaction || !open || type === "transfer") return null;
    const name = merchantKey(merchant);
    if (name.length < 2) return null;
    const previous = history.find((entry) => entry.type === type && entry.date <= today && entry.source !== "refund" &&
      merchantKey(entry.merchant) === name && accounts.some((account) => account.name === entry.account) &&
      categories.some((option) => option.name === entry.category && (option.kind === type || option.kind === "any")));
    return previous ?? null;
  }, [accounts, categories, history, merchant, open, today, transaction, type]);

  function chooseAccount(value: string) {
    form.setValue("account", value, { shouldDirty: true, shouldValidate: true });
    if (transaction) return;
    const nextCurrency = effectiveAccountCurrency(accounts.find((item) => item.name === value), baseCurrency);
    if (nextCurrency === currency) return;
    form.setValue("currency", nextCurrency, { shouldDirty: true, shouldValidate: true });
    const rate = rateToBase(nextCurrency, baseCurrency, fxQuery.data?.rates);
    form.setValue("fxRate", rate != null && nextCurrency !== baseCurrency ? String(rate) : "", { shouldDirty: true, shouldValidate: true });
  }

  async function submit(values: TransactionEntry) {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      if (!navigator.onLine && !transaction && onKeepDraft) {
        onKeepDraft(values);
        if (!autoOpenReceipt) clearEntryFormDraft(owner, baseCurrency);
        toast.info("Draft kept in this tab. Post it when you reconnect.");
        onOpenChange(false);
        return;
      }
      await onSave({ ...values, expectedUpdatedAt: transaction?.updatedAt }, transaction?.id);
      if (!transaction && !autoOpenReceipt) clearEntryFormDraft(owner, baseCurrency);
      toast.success(transaction ? "Entry updated" : "Entry added");
      onOpenChange(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save that entry.");
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    if (!transaction) return;
    setPending(true);
    try {
      await onDelete(transaction.id);
      toast.success("Entry removed");
      onOpenChange(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not remove that entry.");
    } finally {
      setPending(false);
    }
  }

  const names = categories.some((item) => item.name === category)
    ? categories
    : [...categories, { id: "draft", name: category, kind: "any" as const, color: "#7c828a", sortOrder: 999 }];

  // An entry can name an account that was deleted or predates the table, so keep its
  // value in the list rather than opening on an empty select.
  const accountNames = accounts.some((account) => account.name === accountValue)
    ? accounts.map((account) => account.name)
    : [...accounts.map((account) => account.name), accountValue].filter(Boolean);

  function applyScannedReceipt(receipt: ParsedReceipt) {
    const editingExisting = Boolean(transaction);
    form.setValue("type", "expense", { shouldDirty: true, shouldValidate: true });
    if (receipt.total !== null && (!editingExisting || !form.getValues("amount").trim())) {
      form.setValue("amount", String(receipt.total), { shouldDirty: true, shouldValidate: true });
    }
    if (receipt.merchant && (!editingExisting || !form.getValues("merchant").trim())) {
      form.setValue("merchant", receipt.merchant, { shouldDirty: true, shouldValidate: true });
    }
    if (receipt.date && !editingExisting) {
      form.setValue("date", receipt.date, { shouldDirty: true, shouldValidate: true });
    }
    setDetectedReceiptDate(receipt.date);
    if (receipt.category && (!editingExisting || !form.getValues("category").trim())) {
      const categoryName = categories.find((item) => item.name.toLowerCase() === receipt.category?.toLowerCase())?.name;
      form.setValue("category", categoryName ?? receipt.category, { shouldDirty: true, shouldValidate: true });
    }
    if (receipt.currency && !editingExisting) {
      form.setValue("currency", receipt.currency, { shouldDirty: true, shouldValidate: true });
      form.setValue("fxRate", "", { shouldDirty: true, shouldValidate: true });
    }
    form.setValue(
      "receiptData",
      {
        items: receipt.items,
        taxTip: receipt.taxTip,
        discountTotal: receipt.discountTotal,
        detectedTotal: receipt.total,
      },
      { shouldDirty: true, shouldValidate: true },
    );
  }

  function updateReceiptData(next: TransactionReceiptDataInput | null) {
    form.setValue("receiptData", next, { shouldDirty: true, shouldValidate: true });
  }

  function splitPayload(source: TransactionDto): TransactionDto {
    const draft = form.getValues();
    const draftCurrency = draft.currency.trim().toUpperCase() || source.currency;
    const isForeign = draftCurrency !== baseCurrency;
    const draftAmount = Number(draft.amount);
    const draftRate = Number(draft.fxRate);
    const validAmount = Number.isFinite(draftAmount) && draftAmount > 0 ? draftAmount : null;
    const validRate = isForeign && Number.isFinite(draftRate) && draftRate > 0 ? draftRate : null;
    const draftReceipt = draft.receiptData?.items.length
      ? {
          items: draft.receiptData.items.map((item) => ({
            description: item.description,
            englishDescription: item.englishDescription ?? null,
            amount: item.amount,
            quantity: item.quantity ?? 1,
            unit: item.unit ?? null,
            category: item.category ?? null,
          })),
          taxTip: draft.receiptData.taxTip ?? 0,
          discountTotal: draft.receiptData.discountTotal ?? 0,
          detectedTotal: draft.receiptData.detectedTotal ?? null,
        }
      : null;
    return {
      ...source,
      merchant: draft.merchant.trim() || source.merchant,
      date: draft.date || source.date,
      currency: draftCurrency,
      foreignAmount: isForeign && validAmount != null ? validAmount : null,
      amount:
        validAmount != null
          ? isForeign && validRate != null
            ? roundMoney(validAmount * validRate)
            : validAmount
          : source.amount,
      fxRate: validRate,
      note: draft.note,
      receiptData: draftReceipt,
    };
  }

  return (
    <ResponsiveOverlay
      open={open}
      onOpenChange={(next) => {
        if (!next && !transaction && !autoOpenReceipt && form.formState.isDirty) {
          storeEntryFormDraft(owner, baseCurrency, form.getValues());
        }
        onOpenChange(next);
      }}
      className="sm:max-w-md"
      title={<span className="text-lg">{transaction ? "Edit entry" : "New entry"}</span>}
      description={
        <>
          {foreign ? `Saved as ${baseCurrency}, kept as ${currency.trim().toUpperCase()}.` : `Amounts are in ${baseCurrencyName}.`}
          {!online && <span className="block"> {transaction ? "Reconnect to edit this entry." : "Drafts stay in this tab until you post them."}</span>}
          <span className="max-sm:hidden"> Press Ctrl or ⌘ + Enter to save.</span>
        </>
      }
      footer={
        <DialogFooter className="mt-1 gap-2 max-sm:flex-col-reverse sm:justify-between">
          {transaction ? (
            confirmingDelete ? (
              <span className="flex gap-2 max-sm:w-full">
                <Button type="button" variant="outline" className="max-sm:flex-1" disabled={pending} onClick={() => setConfirmingDelete(false)}>
                  Keep
                </Button>
                <Button type="button" variant="destructive" className="max-sm:flex-1" disabled={pending} onClick={() => void remove()}>
                  <Trash2 />
                  Confirm delete
                </Button>
              </span>
            ) : (
              <div className="flex flex-wrap gap-2 max-sm:w-full">
                <Button
                  type="button"
                  variant="outline"
                  className="hover:bg-destructive/10 hover:text-destructive max-sm:flex-1"
                  disabled={pending}
                  onClick={() => {
                    setRefundOpen(false);
                    setConfirmingDelete(true);
                  }}
                >
                  <Trash2 />
                  Delete
                </Button>
                {transaction.type === "expense" && onRefund ? (
                  <Button
                    type="button"
                    variant={refundOpen ? "secondary" : "outline"}
                    className="max-sm:flex-1"
                    disabled={pending}
                    onClick={() => {
                      setConfirmingDelete(false);
                      setRefundOpen((v) => !v);
                    }}
                  >
                    <RotateCcw />
                    Refund
                  </Button>
                ) : null}
                {transaction.type === "expense" && onSplit ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="max-sm:flex-1"
                    disabled={pending}
                    onClick={() => onSplit(splitPayload(transaction))}
                  >
                    <Split />
                    Split
                  </Button>
                ) : null}
              </div>
            )
          ) : (
            <span className="max-sm:hidden" />
          )}
          <Button type="submit" form="tx-entry-form" disabled={pending || (!online && Boolean(transaction))} className="max-sm:min-h-11 max-sm:w-full">
            {pending ? "Saving…" : transaction ? "Save changes" : !online ? "Keep as draft" : "Add entry"}
          </Button>
        </DialogFooter>
      }
    >
      <Form {...form}>
        <form
          id="tx-entry-form"
          className="grid gap-3.5"
          noValidate
          onSubmit={form.handleSubmit(submit)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              event.currentTarget.requestSubmit();
            }
          }}
        >
          <FormField
            control={form.control}
            name="type"
            render={({ field }) => (
              <div className={SEGMENT} role="radiogroup" aria-label="Type">
                {TYPES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={field.value === item.id}
                    className={field.value === item.id ? SEGMENT_ON : SEGMENT_OFF}
                    onClick={() => {
                      field.onChange(item.id);
                      if (item.id !== "expense") form.setValue("receiptData", null, { shouldDirty: true, shouldValidate: true });
                      if (item.id !== "transfer") form.setValue("destinationAccount", "");
                      else if (type !== "transfer") form.setValue("destinationAccount", accounts.find((a) => a.name !== accountValue)?.name ?? "");
                      form.setValue("category", categoryFor(item.id, form.getValues("category")));
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          />

          {!transaction && restoredDraft && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-secondary px-3 py-1 text-sm">
              <span>Unfinished entry restored</span>
              <Button type="button" variant="ghost" onClick={() => {
                form.reset(blank(today, firstAccount, firstAccountCurrency));
                clearEntryFormDraft(owner, baseCurrency);
                setRestoredDraft(false);
              }}>Discard draft</Button>
            </div>
          )}
          {!transaction && !autoOpenReceipt && online && <EntryAiDraft onApply={(draft) => {
            if (draft.type && draft.type !== type) {
              if (receiptData && draft.type !== "expense") {
                setError("Remove the attached receipt before changing the entry type.");
                return;
              }
              form.setValue("type", draft.type, { shouldDirty: true });
              form.setValue("category", categoryFor(draft.type, category), { shouldDirty: true });
              form.setValue("destinationAccount", "", { shouldDirty: true });
            }
            if (draft.amount !== null) form.setValue("amount", String(draft.amount), { shouldDirty: true });
            if (draft.merchant) form.setValue("merchant", draft.merchant, { shouldDirty: true });
            if (draft.date) form.setValue("date", draft.date, { shouldDirty: true });
            if (draft.category) form.setValue("category", draft.category, { shouldDirty: true });
            if (draft.account && accounts.some((account) => account.name === draft.account)) chooseAccount(draft.account);
            if (draft.currency && draft.currency !== form.getValues("currency")) {
              form.setValue("currency", draft.currency, { shouldDirty: true });
              form.setValue("fxRate", "", { shouldDirty: true });
            }
            setError(null);
          }} />}

          <FormField
            control={form.control}
            name="amount"
            render={({ field }) => (
              <FormItem>
                <label className="flex items-baseline gap-2 rounded-xl border border-input bg-card px-4 py-3 transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20">
                  <span className="text-sm font-semibold text-muted-foreground">
                    {type === "income" ? "+" : "−"}
                    {currencySymbol(currency)}
                  </span>
                  <span className="sr-only">Amount</span>
                  <FormControl>
                    <input
                      {...field}
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="0"
                      onChange={(event) => field.onChange(cleanDecimalInput(event.target.value, fmt.locale))}
                      className={`figure w-full min-w-0 bg-transparent text-3xl outline-none placeholder:text-disabled ${type === "income" ? "text-credit" : "text-display"}`}
                    />
                  </FormControl>
                </label>
                {preview === null ? null : (
                  <p className="mt-1.5 text-[13px] leading-5 text-muted-foreground">
                    = {fmt.money(preview)} at {fmt.rate(rate)} per {currency.trim().toUpperCase()}
                  </p>
                )}
                <FormMessage />
              </FormItem>
            )}
          />

          {type === "expense" && online && !showReceipt && !receiptData && (
            <Button type="button" className="min-h-11 justify-self-start" variant="outline" onClick={() => setShowReceipt(true)}>
              Add receipt
            </Button>
          )}
          {type === "expense" && (showReceipt || receiptData) ? (
            <div className="grid gap-1.5">
              {online && <ReceiptScanPanel
                key={`${transaction?.id ?? "new"}:${autoOpenReceipt ? "rcpt" : "std"}`}
                defaultMode={autoOpenReceipt && !receiptData ? "photo" : "closed"}
                onParsed={applyScannedReceipt}
              />}
              {receiptData ? (
                <section className="grid gap-2 rounded-lg border border-border bg-card p-2.5" aria-label="Receipt items">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-medium text-display">Receipt items · {receiptData.items.length}</p>
                      <p className="text-[11px] text-muted-foreground">Review or edit these, or add a missing line. You can choose which items to share later.</p>
                    </div>
                    <Button type="button" variant="outline" size="xs" onClick={() => updateReceiptData({ ...receiptData, items: [...receiptData.items, { description: "", amount: 0, quantity: 1, unit: null, category: null }] })}>
                      <Plus className="size-3.5" />
                      Add item
                    </Button>
                  </div>
                  <div className="grid gap-1.5">
                    {receiptData.items.map((item, index) => {
                      const itemCategory = item.category ?? classifyGroceryCategory(`${item.description} ${item.englishDescription ?? ""}`);
                      return (
                      <div key={index} className="grid gap-1 rounded-md border border-border/60 bg-secondary/20 p-1.5">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <Input
                            aria-label={`Receipt item ${index + 1} quantity`}
                            type="number"
                            min="0.001"
                            step="any"
                            value={item.quantity || ""}
                            onChange={(event) => updateReceiptData({
                              ...receiptData,
                              items: receiptData.items.map((entry, itemIndex) => itemIndex === index ? { ...entry, quantity: Number(event.target.value) } : entry),
                            })}
                            className="figure h-8 w-14 shrink-0 text-right text-xs"
                          />
                          <Input
                            aria-label={`Receipt item ${index + 1} unit`}
                            value={item.unit ?? ""}
                            maxLength={20}
                            placeholder="unit"
                            onChange={(event) => updateReceiptData({
                              ...receiptData,
                              items: receiptData.items.map((entry, itemIndex) => itemIndex === index ? { ...entry, unit: event.target.value || null } : entry),
                            })}
                            className="h-8 w-14 shrink-0 text-xs"
                          />
                          <Input
                            aria-label={`Receipt item ${index + 1} name`}
                            value={item.description}
                            maxLength={160}
                            placeholder={`Item ${index + 1}`}
                            onChange={(event) => {
                              const nextDesc = event.target.value;
                              updateReceiptData({
                                ...receiptData,
                                items: receiptData.items.map((entry, itemIndex) =>
                                  itemIndex === index
                                    ? { ...entry, description: nextDesc, englishDescription: null, category: classifyGroceryCategory(nextDesc) }
                                    : entry,
                                ),
                              });
                            }}
                            className="h-8 min-w-0 flex-1 text-xs"
                          />
                          <Input
                            aria-label={`Receipt item ${index + 1} amount`}
                            type="number"
                            min="0.01"
                            step="0.01"
                            value={item.amount || ""}
                            onChange={(event) => updateReceiptData({
                              ...receiptData,
                              items: receiptData.items.map((entry, itemIndex) => itemIndex === index ? { ...entry, amount: Number(event.target.value) } : entry),
                            })}
                            className="figure h-8 w-20 shrink-0 text-right text-xs"
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Remove receipt item ${index + 1}`}
                            className="size-8 shrink-0 text-muted-foreground hover:text-destructive"
                            onClick={() => {
                              const items = receiptData.items.filter((_, itemIndex) => itemIndex !== index);
                              updateReceiptData(items.length ? { ...receiptData, items } : null);
                            }}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                        <div className="flex items-center justify-between gap-2 pl-1">
                          <span className="truncate text-[10px] text-muted-foreground">
                            {item.englishDescription && item.englishDescription !== item.description ? item.englishDescription : "Food category"}
                          </span>
                          <Select
                            items={GROCERY_CATEGORY_LABELS}
                            value={itemCategory}
                            onValueChange={(value) => value && updateReceiptData({
                              ...receiptData,
                              items: receiptData.items.map((entry, itemIndex) =>
                                itemIndex === index ? { ...entry, category: value as GroceryCategory } : entry,
                              ),
                            })}
                          >
                            <SelectTrigger size="sm" className="h-6 w-40 text-[11px]">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {GROCERY_CATEGORIES.map((cat) => (
                                <SelectItem key={cat} value={cat}>
                                  {GROCERY_CATEGORY_LABELS[cat]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                  {receiptData.items.some((item) => !item.description.trim() || item.amount <= 0 || (item.quantity ?? 1) <= 0) ? (
                    <p role="alert" className="text-xs text-destructive">Each receipt item needs a name, quantity, and amount greater than zero.</p>
                  ) : null}
                  {receiptData.taxTip > 0 ? (
                    <p className="text-[11px] text-muted-foreground">Tax and tip: {currencySymbol(currency)}{receiptData.taxTip.toFixed(2)} · discounts are applied to item prices.</p>
                  ) : null}
                  {receiptData.detectedTotal !== null &&
                  receiptItemsTotal !== null && Math.abs(receiptItemsTotal - receiptData.detectedTotal) > 0.01 ? (
                    <p className="text-xs text-warning">
                      Itemized lines total {currencySymbol(currency)}{receiptItemsTotal.toFixed(2)}, while the detected receipt total is {currencySymbol(currency)}{receiptData.detectedTotal.toFixed(2)}. Check for missing lines.
                    </p>
                  ) : null}
                  {transaction && detectedReceiptDate && detectedReceiptDate !== entryDate ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-secondary/40 px-2.5 py-1.5 text-[11px]">
                      <span className="text-muted-foreground">
                        Entry date is {entryDate}; receipt shows {detectedReceiptDate}.
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => form.setValue("date", detectedReceiptDate, { shouldDirty: true, shouldValidate: true })}
                      >
                        Use receipt date
                      </Button>
                    </div>
                  ) : null}
                  {transaction && Number(amountText) > 0 && (receiptData.detectedTotal ?? receiptItemsTotal) !== null && Math.abs(Number(amountText) - (receiptData.detectedTotal ?? receiptItemsTotal)!) > 0.01 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-secondary/40 px-2.5 py-1.5 text-[11px]">
                      <span className="text-muted-foreground">
                        Entry amount is {currencySymbol(currency)}{Number(amountText).toFixed(2)}; receipt is {currencySymbol(currency)}{(receiptData.detectedTotal ?? receiptItemsTotal)!.toFixed(2)}.
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => form.setValue("amount", String(receiptData.detectedTotal ?? receiptItemsTotal), { shouldDirty: true, shouldValidate: true })}
                      >
                        Use receipt total
                      </Button>
                    </div>
                  ) : null}
                </section>
              ) : null}
            </div>
          ) : null}

          <div className={foreign ? "grid grid-cols-2 gap-3" : "grid gap-3"}>
            <FormField
              control={form.control}
              name="currency"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Currency</FormLabel>
                  <Select
                    items={{ ...CURRENCY_OPTIONS, ...(CURRENCY_OPTIONS[field.value] ? {} : { [field.value]: field.value }) }}
                    value={field.value}
                    onValueChange={(value) => {
                      if (!value) return;
                      field.onChange(value);
                      if (value.trim().toUpperCase() === baseCurrency) {
                        form.setValue("fxRate", "", { shouldDirty: true, shouldValidate: false });
                      } else {
                        const live = rateToBase(value, baseCurrency, fxQuery.data?.rates);
                        if (live != null) {
                          form.setValue("fxRate", String(live), { shouldDirty: true, shouldValidate: true });
                        }
                      }
                    }}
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
                    <div className="flex items-center justify-between gap-2">
                      <FormLabel>Rate to {baseCurrency}</FormLabel>
                      {liveRateForSelected != null && String(liveRateForSelected) !== field.value ? (
                        <button
                          type="button"
                          onClick={() => field.onChange(String(liveRateForSelected))}
                          className="text-[11px] font-medium text-interactive hover:underline"
                        >
                          Use live (~{liveRateForSelected})
                        </button>
                      ) : liveRateForSelected != null ? (
                        <span className="text-[10px] text-muted-foreground">Live ~{liveRateForSelected}</span>
                      ) : null}
                    </div>
                    <FormControl>
                      <Input
                        {...field}
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder={baseCurrency === "EUR" ? "0.95" : "135.20"}
                        onChange={(event) => field.onChange(cleanDecimalInput(event.target.value, fmt.locale))}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : null}
          </div>

          <FormField
            control={form.control}
            name="merchant"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{MERCHANT_LABEL[type]}</FormLabel>
                <FormControl>
                  <Input autoComplete="off" placeholder={MERCHANT_PLACEHOLDER[type]} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          {habit && (habit.category !== category || habit.account !== accountValue) && (
            <Button type="button" variant="outline" className="min-h-11 justify-self-start whitespace-normal" onClick={() => {
              // Selecting a usual account never reinterprets an amount entered in a different currency.
              if (!amountText || effectiveAccountCurrency(accounts.find((item) => item.name === habit.account), baseCurrency) === currency) {
                chooseAccount(habit.account);
              }
              form.setValue("category", habit.category, { shouldDirty: true, shouldValidate: true });
            }}>
              {!amountText || effectiveAccountCurrency(accounts.find((item) => item.name === habit.account), baseCurrency) === currency
                ? `Use usual ${habit.account} · ${habit.category}`
                : `Use usual category ${habit.category}`}
            </Button>
          )}

          <FormField
            control={form.control}
            name="date"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Date</FormLabel>
                <FormControl>
                  <DatePicker value={field.value} onChange={field.onChange} className="h-10 md:h-9" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="grid grid-cols-2 gap-3">
            <FormField
              control={form.control}
              name="account"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{type === "transfer" ? "Source / single account" : "Account"}</FormLabel>
                  <Select
                    items={Object.fromEntries(
                      accountNames.map((account) => {
                        const acctCurrency = accounts.find((item) => item.name === account)?.currency;
                        return [account, acctCurrency && acctCurrency !== baseCurrency ? `${account} (${acctCurrency})` : account];
                      }),
                    )}
                    value={field.value}
                    onValueChange={(value) => { if (value) chooseAccount(value); }}
                  >
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {accountNames.map((account) => {
                        const acctCurrency = accounts.find((item) => item.name === account)?.currency;
                        return (
                          <SelectItem key={account} value={account}>
                            {acctCurrency && acctCurrency !== baseCurrency ? `${account} (${acctCurrency})` : account}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="category"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Category</FormLabel>
                  <Select
                    items={Object.fromEntries(names.map((item) => [item.name, item.name]))}
                    value={field.value}
                    onValueChange={(value) => value && field.onChange(value)}
                  >
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className="size-2.5 shrink-0 rounded-full"
                            style={{ background: names.find((item) => item.name === field.value)?.color ?? "#7c828a" }}
                            aria-hidden
                          />
                          <SelectValue />
                        </span>
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {names.map((item) => (
                        <SelectItem key={item.id} value={item.name}>
                          {item.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          {type === "transfer" ? (
            <>
              <FormField
                control={form.control}
                name="destinationAccount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Destination account</FormLabel>
                    <Select
                      items={{ __external: "External / unclassified transfer", ...Object.fromEntries(accounts.filter((a) => a.name !== accountValue).map((a) => [a.name, a.name])) }}
                      value={field.value || "__external"}
                      onValueChange={(value) => field.onChange(!value || value === "__external" ? "" : value)}
                    >
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="__external">External / unclassified transfer</SelectItem>
                        {accounts
                          .filter((a) => a.name !== accountValue)
                          .map((a) => (
                            <SelectItem key={a.id} value={a.name}>
                              {a.name}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {!destinationAccount ? (
                <FormField
                  control={form.control}
                  name="transferDirection"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Direction for external transfers</FormLabel>
                      <div className="grid h-10 grid-cols-2 rounded-lg border border-border bg-secondary/70 p-0.5" role="radiogroup" aria-label="Direction">
                        {(
                          [
                            ["in", "Money received"],
                            ["out", "Money sent"],
                          ] as const
                        ).map(([id, text]) => (
                          <button
                            key={id}
                            type="button"
                            role="radio"
                            aria-checked={(field.value ?? "in") === id}
                            onClick={() => field.onChange(id)}
                            className={(field.value ?? "in") === id ? "rounded-md bg-card text-[13px] font-medium text-display ring-1 ring-border" : "rounded-md text-[13px] font-medium text-muted-foreground hover:text-display"}
                          >
                            {text}
                          </button>
                        ))}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        External transfers change the selected account balance and are excluded from income.
                      </p>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ) : (
                <p className="text-xs text-muted-foreground">
                  Money moves from the source account to the destination. It is excluded from income and spending.
                </p>
              )}
            </>
          ) : null}

          {type === "expense" ? (
            <FormField
              control={form.control}
              name="budgetMonths"
              render={({ field }) => {
                const selectedVal = String(field.value ?? 1);
                const baseTotal = preview ?? (Number(amountText) > 0 && !foreign ? Number(amountText) : 0);
                const perMonth = baseTotal > 0 ? roundMoney(baseTotal / budgetMonthsCount) : 0;
                const startMonth = budgetMonthKey(entryDate || today);
                const endMonth = addMonthsToKey(startMonth, budgetMonthsCount - 1);
                const spreadItems = {
                  ...SPREAD_MONTH_OPTIONS,
                  ...(SPREAD_MONTH_OPTIONS[selectedVal] ? {} : { [selectedVal]: `${selectedVal} months` }),
                };
                return (
                  <FormItem>
                    <FormLabel>
                      Spread budget over <span className="font-normal text-muted-foreground">(for bulk pantry orders)</span>
                    </FormLabel>
                    <Select items={spreadItems} value={selectedVal} onValueChange={(value) => value && field.onChange(Number(value))}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {Object.entries(spreadItems).map(([value, label]) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {budgetMonthsCount > 1 ? (
                      <p className="text-[11px] text-muted-foreground">
                        {perMonth > 0
                          ? `Counts ~${formatMoney(perMonth, { currency: baseCurrency, locale: fmt.locale })}/mo across ${formatMonthYear(`${startMonth}-01`)} – ${formatMonthYear(`${endMonth}-01`)} in Budgets.`
                          : `Spreads across ${formatMonthYear(`${startMonth}-01`)} – ${formatMonthYear(`${endMonth}-01`)} in Budgets.`}{" "}
                        Your account balance still deducts the full payment on {entryDate || today}.
                      </p>
                    ) : null}
                    <FormMessage />
                  </FormItem>
                );
              }}
            />
          ) : null}

          <FormField
            control={form.control}
            name="note"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  Note <span className="font-normal text-muted-foreground">(optional)</span>
                </FormLabel>
                <FormControl>
                  <Textarea rows={2} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          {transaction?.bankLineKey && transaction.source === "manual" && onUnmatch && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm">
              <span>Matched to statement · {transaction.bankBookedDate ?? transaction.date}</span>
              <Button type="button" variant="outline" disabled={pending || !online} onClick={async () => {
                if (!window.confirm("Unlink this statement line and close the editor? Unsaved edits in this form will be discarded.")) return;
                setPending(true);
                try {
                  await onUnmatch(transaction);
                  toast.success("Statement line unlinked. Reopen the entry to edit it.");
                  onOpenChange(false);
                } catch (error) {
                  setError(error instanceof Error ? error.message : "Could not unlink the statement.");
                } finally { setPending(false); }
              }}>Unlink statement</Button>
            </div>
          )}
          {insights && transaction && (
            <TransactionInsights
              key={transaction.id}
              entry={transaction}
              context={insights}
              onCategory={!refunded && !transaction.refundOfId && transaction.source !== "refund" ? (category) => {
                form.setValue("category", category, { shouldDirty: true, shouldValidate: true });
              } : undefined}
            />
          )}

          {transaction && transaction.type === "expense" && refundOpen && onRefund ? (
            <div className="rounded-2xl border border-credit/30 bg-credit/8 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-display">Issue full or partial refund</span>
                <span className="text-[11px] text-muted-foreground">
                  Remaining {fmt.hidden ? "XXXX.XX" : formatMoney(refundable, { currency: transaction.currency, locale: fmt.locale })}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Keeps the original purchase in history, returns funds to your account via double-entry credit, and offsets this category&apos;s budget.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <label className="grid gap-1">
                  <span className="text-[11px] font-medium text-muted-foreground">Refund amount ({transaction.currency})</span>
                  <Input
                    inputMode="decimal"
                    type="number"
                    min="0.01"
                    max={refundable}
                    step="0.01"
                    value={refundAmount}
                    onChange={(e) => setRefundAmount(e.target.value)}
                  />
                </label>
                <div className="grid gap-1">
                  <span className="text-[11px] font-medium text-muted-foreground">Refund date</span>
                  <DatePicker value={refundDate} onChange={setRefundDate} />
                </div>
              </div>
              <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                <div className="grid gap-1">
                  <span className="text-[11px] font-medium text-muted-foreground">Return to account</span>
                  <Select
                    value={refundAccount}
                    items={Object.fromEntries(accounts.map((a) => [a.name, a.name]))}
                    onValueChange={(value) => typeof value === "string" && setRefundAccount(value)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {accounts.map((a) => (
                        <SelectItem key={a.id} value={a.name}>
                          {a.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <label className="grid gap-1">
                  <span className="text-[11px] font-medium text-muted-foreground">Note (optional)</span>
                  <Input value={refundNote} onChange={(e) => setRefundNote(e.target.value)} placeholder="Returned item" />
                </label>
              </div>
              <div className="mt-3 flex justify-end gap-2">
                <Button type="button" variant="outline" size="xs" disabled={pending} onClick={() => setRefundOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="xs"
                  disabled={pending || !(Number(refundAmount) > 0) || Number(refundAmount) > refundable}
                  onClick={async () => {
                    setPending(true);
                    setError(null);
                    try {
                      await onRefund(transaction.id, {
                        amount: Number(refundAmount),
                        date: refundDate || today,
                        account: refundAccount || transaction.account,
                        note: refundNote,
                      });
                      toast.success("Refund recorded and balance returned");
                      onOpenChange(false);
                    } catch (caught) {
                      setError(caught instanceof Error ? caught.message : "Could not issue refund.");
                    } finally {
                      setPending(false);
                    }
                  }}
                >
                  <RotateCcw className="size-3.5" />
                  Issue refund
                </Button>
              </div>
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}
        </form>
      </Form>
    </ResponsiveOverlay>
  );
}
