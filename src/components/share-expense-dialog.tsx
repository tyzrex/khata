"use client";
import Link from "next/link";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { toast } from "@/lib/status";
import { DatePicker } from "@/components/date-picker";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { ResponsiveOverlay } from "@/components/responsive-overlay";
import { FieldError, FieldGroup } from "@/components/ui/field";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ExpenseComments } from "@/components/splits/expense-comments";
import {
  compileDraftItems,
  emptyItemRow,
  ItemizedBillEditor,
  itemRowsFromExisting,
  itemRowsFromReceiptData,
  type DraftItemRow,
} from "@/components/splits/itemized-bill-editor";
import type { ShareBook } from "@/db/shares";
import { PersonMark } from "@/components/balances-card";
import { useDateFormat } from "@/components/use-date-style";
import { useLanguage } from "@/components/use-language";
import { useMoneyFormat } from "@/components/use-money-format";
import { CURRENCIES, currencySymbol, SHARED_CATEGORIES } from "@/lib/constants";
import { cleanDecimalInput } from "@/lib/format";
import { roundMoney } from "@/lib/money";
import type { ParsedReceipt } from "@/lib/receipt-parser";
import { shareExpenseSchemaFor, splitParticipantSchema, type ShareExpenseValues } from "@/lib/schemas";
import { buildSplits, fromPaisa, primaryPayerId, ShareInputError, toPaisa, validateExpensePayers, type ExpensePayer, type SplitMode } from "@/lib/split";
import type { TransactionReceiptData } from "@/lib/receipt-parser";
import type { TransactionDto } from "@/lib/types";

type Expense = ShareBook["expenses"][number];

export type ExpensePrefill = {
  description?: string;
  amount?: string;
  currency?: string;
  fxRate?: string;
  date?: string;
  note?: string;
  transactionIds?: string[];
  receiptData?: TransactionReceiptData | null;
};

const CURRENCY_OPTIONS: Record<string, string> = Object.fromEntries(CURRENCIES.map((item) => [item.code, `${item.code} · ${item.name}`]));

function SharedCategoryField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useLanguage();
  const known = (SHARED_CATEGORIES as readonly string[]).includes(value);
  const [other, setOther] = useState(() => Boolean(value) && !known);
  const categoryItems = {
    none: t("No category"),
    ...Object.fromEntries(SHARED_CATEGORIES.map((name) => [name, t(name)])),
    other: t("A name for this group"),
  };
  return (
    <div className="grid gap-2">
      <Select
        items={categoryItems}
        value={other ? "other" : value || "none"}
        onValueChange={(next) => {
          if (next === "other") {
            setOther(true);
            if (known) onChange("");
            return;
          }
          setOther(false);
          onChange(!next || next === "none" ? "" : next);
        }}
      >
        <SelectTrigger>
          <SelectValue placeholder={t("No category")} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">{t("No category")}</SelectItem>
          {SHARED_CATEGORIES.map((name) => (
            <SelectItem key={name} value={name}>
              {t(name)}
            </SelectItem>
          ))}
          <SelectItem value="other">{t("A name for this group")}</SelectItem>
        </SelectContent>
      </Select>
      {other ? <Input value={known ? "" : value} maxLength={40} placeholder={t("Miete, Deutschlandticket…")} onChange={(event) => onChange(event.target.value)} /> : null}
    </div>
  );
}

type Row = { personId: string; included: boolean; amount: string; weight: string };

type ShareExpenseDraft = Omit<z.input<ReturnType<typeof shareExpenseSchemaFor>>, "participants"> & { participants: Row[] };

const rowSchema = z.object({ personId: z.string().min(1), included: z.boolean(), amount: z.string(), weight: z.string() });

const participantsField = z
  .array(rowSchema)
  .transform((rows) =>
    rows
      .filter((row) => row.included)
      .map((row): z.input<typeof splitParticipantSchema> => ({
        personId: row.personId,
        amount: row.amount === "" ? undefined : Number(row.amount),
        weight: row.weight === "" ? undefined : Number(row.weight),
      })),
  )
  .pipe(z.array(splitParticipantSchema).min(1, "Pick at least one person"));

function draftSchemaFor(baseCurrency: string) {
  return shareExpenseSchemaFor(baseCurrency, participantsField);
}

const modes: { id: SplitMode; label: string }[] = [
  { id: "equal", label: "Equal" },
  { id: "exact", label: "Exact" },
  { id: "shares", label: "Shares" },
  { id: "percent", label: "Percent" },
  { id: "adjust", label: "Adjust" },
];

const splitModeLabel: Record<string, string> = Object.fromEntries(modes.map((mode) => [mode.id, mode.label]));

function formatAuditDate(value: string, locale: string, timeZone: string) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(new Date(value));
}

function rowsFor(people: ShareBook["people"], expense?: Expense, memberIds?: string[]): Row[] {
  return people.map((person) => {
    const split = expense?.splits.find((item) => item.personId === person.id);
    const included = expense ? Boolean(split) : memberIds ? memberIds.includes(person.id) : person.isSelf;
    return {
      personId: person.id,
      included,
      amount: split ? String(split.amount) : "",
      weight: split?.weight != null ? String(split.weight) : expense?.splitMode === "adjust" ? "0" : "1",
    };
  });
}

function initialPayerAmounts(people: ShareBook["people"], expense?: Expense): Record<string, string> {
  const map: Record<string, string> = {};
  if (expense?.payers?.length) {
    for (const payer of expense.payers) map[payer.personId] = String(payer.amount);
  } else if (expense) {
    map[expense.paidById] = String(expense.amount);
  } else {
    const self = people.find((person) => person.isSelf);
    if (self) map[self.id] = "";
  }
  return map;
}

/**
 * `duplicate` seeds the same fields as editing but as a *new* expense: today's date,
 * no linked bank lines. Authorship, version and revision history are not copied
 * because they are never on the draft — they come from the caller.
 */
function draftFor(
  book: ShareBook,
  today: string,
  baseCurrency: string,
  expense?: Expense,
  groupId?: string | null,
  duplicate = false,
  prefill?: ExpensePrefill,
): ShareExpenseDraft {
  const members = groupId ? book.groups.find((group) => group.id === groupId)?.members.map((member) => member.id) : undefined;
  const hasForeign = Boolean(expense && expense.foreignAmount != null && expense.fxRate != null && expense.currency && expense.currency !== baseCurrency);
  const prefillForeign = Boolean(prefill?.currency && prefill.currency !== baseCurrency);
  return {
    description: expense?.description ?? prefill?.description ?? "",
    currency: hasForeign ? expense!.currency! : prefill?.currency ? prefill.currency.toUpperCase() : baseCurrency,
    amount: expense ? String(hasForeign ? expense.foreignAmount : expense.amount) : (prefill?.amount ?? ""),
    fxRate: hasForeign ? String(expense!.fxRate) : prefillForeign ? (prefill?.fxRate ?? "") : "",
    date: expense?.date && !duplicate ? expense.date : (prefill?.date ?? today),
    paidById: expense?.paidById ?? book.self.id,
    groupId: expense?.groupId ?? groupId ?? "none",
    splitMode: expense?.splitMode ?? "equal",
    category: (expense?.category ?? "") as ShareExpenseDraft["category"],
    note: expense?.note ?? prefill?.note ?? "",
    participants: rowsFor(book.people, expense, members),
    transactionIds: duplicate ? [] : (expense?.transactionIds ?? prefill?.transactionIds ?? []),
  };
}

function cleanSignedDecimalInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.-]/g, "");
  const negative = cleaned.startsWith("-");
  const unsigned = cleaned.replace(/-/g, "");
  const parts = unsigned.split(".");
  const body = parts.length > 1 ? `${parts[0]}.${parts.slice(1).join("").slice(0, 2)}` : parts[0] ?? "";
  return `${negative ? "-" : ""}${body}`;
}

function sharedCategoryFromTransaction(rawCategory: string): string | null {
  const trimmed = rawCategory.trim();
  if (!trimmed) return null;
  if (/grocer|supermarket/i.test(trimmed)) return "Shopping";
  return SHARED_CATEGORIES.find((cat) => cat.toLowerCase() === trimmed.toLowerCase()) ?? null;
}

export function ShareExpenseDialog({
  open,
  today,
  book,
  transactions,
  receiptTransactions,
  expense,
  prefill,
  groupId,
  groupLocked = false,
  onOpenChange,
  onSave,
  onDelete,
}: {
  open: boolean;
  today: string;
  book: ShareBook;
  transactions: TransactionDto[];
  receiptTransactions?: TransactionDto[];
  expense?: Expense;
  prefill?: ExpensePrefill;
  groupId?: string | null;
  groupLocked?: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (input: unknown, id?: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const dates = useDateFormat();
  const fmt = useMoneyFormat();
  const { t } = useLanguage();
  const baseCurrency = fmt.currency;

  const [duplicate, setDuplicate] = useState(false);
  const sessionKey = `${open ? "open" : "closed"}:${expense?.id ?? "new"}:${duplicate ? ":dup" : ""}:${groupId ?? ""}:${today}:${prefill?.transactionIds?.join(",") ?? ""}`;
  const [session, setSession] = useState(sessionKey);
  const [defaults, setDefaults] = useState<ShareExpenseDraft>(() => draftFor(book, today, baseCurrency, expense, groupId, duplicate, prefill));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [multiPayer, setMultiPayer] = useState(() => Boolean(expense?.payers && expense.payers.length > 1));
  const [payerAmounts, setPayerAmounts] = useState<Record<string, string>>(() => initialPayerAmounts(book.people, expense));

  const [itemizedMode, setItemizedMode] = useState(() => Boolean(expense?.items?.length || (!expense && prefill?.receiptData?.items.length)));
  const [openSavedOnMount, setOpenSavedOnMount] = useState(false);
  const [itemRows, setItemRows] = useState<DraftItemRow[]>(() => {
    const members = groupId ? book.groups.find((g) => g.id === groupId)?.members.map((m) => m.id) : undefined;
    return expense?.items?.length
      ? itemRowsFromExisting(expense.items, book.people).rows
      : !expense && prefill?.receiptData?.items.length
        ? itemRowsFromReceiptData(prefill.receiptData, book.people, members)
        : [emptyItemRow(book.people, members)];
  });
  const [taxTipAmount, setTaxTipAmount] = useState(() =>
    expense?.items?.length ? itemRowsFromExisting(expense.items, book.people).taxTipAmount : prefill?.receiptData?.taxTip ? String(prefill.receiptData.taxTip) : "",
  );
  const [taxTipMode, setTaxTipMode] = useState<"proportional" | "equal">(() =>
    expense?.items?.length ? itemRowsFromExisting(expense.items, book.people).taxTipMode : "proportional",
  );

  if (session !== sessionKey) {
    setSession(sessionKey);
    if (open) {
      setDefaults(draftFor(book, today, baseCurrency, expense, groupId, duplicate, prefill));
      setError(null);
      setPending(false);
      setConfirmDelete(false);
      setDuplicate(false);
      setMultiPayer(Boolean(expense?.payers && expense.payers.length > 1));
      setPayerAmounts(initialPayerAmounts(book.people, expense));
      const personalReceipt = !expense && !duplicate ? prefill?.receiptData : null;
      const hasItems = Boolean(expense?.items?.length || personalReceipt?.items.length);
      setItemizedMode(hasItems);
      setOpenSavedOnMount(false);
      if (hasItems && expense?.items) {
        const parsed = itemRowsFromExisting(expense.items, book.people);
        setItemRows(parsed.rows);
        setTaxTipAmount(parsed.taxTipAmount);
        setTaxTipMode(parsed.taxTipMode);
      } else if (personalReceipt?.items.length) {
        const members = groupId ? book.groups.find((g) => g.id === groupId)?.members.map((m) => m.id) : undefined;
        setItemRows(itemRowsFromReceiptData(personalReceipt, book.people, members));
        setTaxTipAmount(personalReceipt.taxTip > 0 ? String(personalReceipt.taxTip) : "");
        setTaxTipMode("proportional");
      } else {
        const members = groupId ? book.groups.find((g) => g.id === groupId)?.members.map((m) => m.id) : undefined;
        setItemRows([emptyItemRow(book.people, members)]);
        setTaxTipAmount("");
        setTaxTipMode("proportional");
      }
    }
  }

  const form = useForm<ShareExpenseDraft, unknown, ShareExpenseValues>({
    resolver: zodResolver(draftSchemaFor(baseCurrency)),
    defaultValues: defaults,
  });

  useEffect(() => {
    if (!open) return;
    form.reset(defaults);
  }, [open, defaults, form]);

  const description = useWatch({ control: form.control, name: "description" });
  const currency = (useWatch({ control: form.control, name: "currency" }) ?? baseCurrency).toUpperCase();
  const amount = useWatch({ control: form.control, name: "amount" });
  const fxRateValue = useWatch({ control: form.control, name: "fxRate" }) ?? "";
  const paidById = useWatch({ control: form.control, name: "paidById" });
  const selectedGroupId = useWatch({ control: form.control, name: "groupId" });
  const mode = useWatch({ control: form.control, name: "splitMode" });
  const rows = useWatch({ control: form.control, name: "participants" });
  const linked = useWatch({ control: form.control, name: "transactionIds" });

  const activeGroupMembers = selectedGroupId && selectedGroupId !== "none"
    ? book.groups.find((item) => item.id === selectedGroupId)?.members
    : undefined;
  const activeGroupIds = activeGroupMembers ? new Set(activeGroupMembers.map((member) => member.id)) : undefined;

  const foreign = currency !== baseCurrency;
  const parsedRate = Number(fxRateValue);
  const validRate = foreign && Number.isFinite(parsedRate) && parsedRate > 0 ? Math.round(parsedRate * 1e6) / 1e6 : null;

  const compiledItems = itemizedMode
    ? compileDraftItems(itemRows, taxTipAmount, taxTipMode, foreign ? validRate : null, activeGroupIds)
    : null;

  const typedTotal = itemizedMode ? (compiledItems?.totalTyped ?? 0) : Number(amount) || 0;
  const total = itemizedMode
    ? (compiledItems?.totalBase ?? 0)
    : foreign
      ? validRate
        ? roundMoney(typedTotal * validRate)
        : 0
      : typedTotal;

  const included = rows.filter((row) => row.included);
  const sumOf = (pick: (row: Row) => string) => included.reduce((sum, row) => sum + (Number(pick(row)) || 0), 0);
  const tally =
    !itemizedMode && mode === "exact"
      ? { left: Math.round((total - sumOf((row) => row.amount)) * 100) / 100, unit: "base" as const }
      : !itemizedMode && mode === "percent"
        ? { left: Math.round((100 - sumOf((row) => row.weight)) * 100) / 100, unit: "percent" as const }
        : null;

  let preview: { personId: string; amount: number }[] = [];
  let previewError: string | null = null;
  if (itemizedMode) {
    preview = compiledItems?.splits ?? [];
    previewError = compiledItems?.error ?? null;
  } else {
    try {
      preview = buildSplits({
        mode,
        total,
        paidById,
        participants: included.map((row) => ({
          personId: row.personId,
          amount: row.amount === "" ? undefined : Number(row.amount),
          weight: row.weight === "" ? (mode === "adjust" ? 0 : undefined) : Number(row.weight),
        })),
      });
    } catch (caught) {
      previewError = amount.trim() && caught instanceof ShareInputError ? caught.message : null;
    }
  }

  const payerPool = activeGroupMembers ?? book.people;
  const payerEntries: ExpensePayer[] = payerPool
    .map((person) => ({ personId: person.id, amount: Number(payerAmounts[person.id] ?? "") || 0 }))
    .filter((entry) => entry.amount > 0);
  const payerSum = fromPaisa(payerEntries.reduce((sum, entry) => sum + toPaisa(entry.amount), 0));
  const payerLeft = Math.round((total - payerSum) * 100) / 100;

  const youPaid = !multiPayer && book.people.some((person) => person.id === paidById && person.isSelf);
  const owed = preview.filter((split) => split.personId !== paidById && split.amount > 0);
  const owedName = (personId: string) => book.people.find((person) => person.id === personId)?.name ?? "Someone";
  const myPaidPaisa = multiPayer
    ? toPaisa(payerEntries.find((entry) => entry.personId === book.self.id)?.amount ?? 0)
    : paidById === book.self.id
      ? toPaisa(total)
      : 0;
  const mySharePaisa = toPaisa(preview.find((split) => split.personId === book.self.id)?.amount ?? 0);
  const myNet = fromPaisa(myPaidPaisa - mySharePaisa);
  const activePayerName = multiPayer
    ? `${payerEntries.length} people`
    : youPaid
      ? "You"
      : (book.people.find((person) => person.id === paidById)?.name ?? "Someone");
  const quickPayers = (() => {
    const candidateIds = activeGroupMembers
      ? activeGroupMembers.map((m) => m.id)
      : [book.self.id, ...rows.filter((r) => r.included && r.personId !== book.self.id).map((r) => r.personId)];
    const unique = [...new Set([book.self.id, paidById, ...candidateIds])];
    return unique
      .map((id) => book.people.find((p) => p.id === id))
      .filter((p): p is ShareBook["people"][number] => Boolean(p))
      .slice(0, 4);
  })();

  function setParticipants(next: Row[]) {
    form.setValue("participants", next, { shouldValidate: true });
  }

  /** The payer covered the people still ticked and keeps none of the bill. */
  function paidForThem() {
    const someoneElse = rows.some((row) => row.included && row.personId !== paidById);
    if (!someoneElse) return;
    setParticipants(rows.map((row) => ({ ...row, included: row.included && row.personId !== paidById })));
    if (mode !== "equal") form.setValue("splitMode", "equal");
  }

  function applyGroup(next: string) {
    form.setValue("groupId", next);
    const group = next === "none" ? undefined : book.groups.find((item) => item.id === next);
    const members = new Set(group?.members.map((member) => member.id) ?? [book.self.id]);
    setParticipants(rows.map((row) => ({ ...row, included: members.has(row.personId) })));
    setItemRows((current) => current.map((row) => ({
      ...row,
      participants: row.participants.map((participant) => ({ ...participant, included: members.has(participant.personId) })),
    })));
    if (!members.has(paidById)) {
      const self = group?.members.find((member) => member.isSelf) ?? (!group ? book.self : undefined);
      if (self) form.setValue("paidById", self.id);
    }
  }

  function switchMode(next: SplitMode) {
    if (next === mode) return;
    if (next === "adjust") {
      setParticipants(rows.map((row) => ({ ...row, weight: mode === "adjust" ? row.weight : "0" })));
    } else if (mode === "adjust") {
      setParticipants(rows.map((row) => ({ ...row, weight: "1" })));
    }
    form.setValue("splitMode", next);
  }

  const otherLinkedTransactionIds = new Set(
    book.links
      .filter((link) => !(expense && !duplicate && expense.transactionIds.includes(link.transactionId)))
      .map((link) => link.transactionId),
  );

  function applyReceiptItems(
    items: TransactionReceiptData["items"],
    taxTip: number,
    detectedTotal: number | null,
    currencyCode: string | null,
  ) {
    setOpenSavedOnMount(false);
    setItemizedMode(true);
    // Keep whoever the user already picked in the total-only form. Falling back
    // to the item rows here would silently reset a non-group scan to "just me".
    const selectedIds = rows.filter((row) => row.included).map((row) => row.personId);
    const defaultIds = activeGroupMembers
      ? activeGroupMembers.map((member) => member.id)
      : selectedIds.length > 0
        ? selectedIds
        : book.people.filter((person) => person.isSelf).map((person) => person.id);
    const mapped: DraftItemRow[] = items.map((item) => ({
      id: crypto.randomUUID(),
      description: item.description,
      amount: String(item.amount),
      quantity: String(item.quantity ?? 1),
      unit: item.unit ?? "",
      share: true,
      splitMode: "equal",
      participants: book.people.map((person) => ({
        personId: person.id,
        included: defaultIds.length > 0 ? defaultIds.includes(person.id) : person.isSelf,
        amount: "",
        weight: "1",
      })),
    }));
    if (mapped.length > 0) setItemRows(mapped);
    setTaxTipAmount(taxTip > 0 ? String(taxTip) : "");

    if (detectedTotal != null) {
      const itemizedTotal = roundMoney(items.reduce((sum, item) => sum + item.amount, 0) + taxTip);
      if (Math.abs(itemizedTotal - detectedTotal) > 0.01) {
        const prefix = currencyCode ? `${currencyCode} ` : "";
        toast.info(`Receipt total ${prefix}${detectedTotal.toFixed(2)} differs from the itemized ${prefix}${itemizedTotal.toFixed(2)} — check for missing lines.`);
      }
    }
  }

  function applyScannedReceipt(receipt: ParsedReceipt) {
    if (!form.getValues("description").trim() && receipt.merchant) {
      form.setValue("description", receipt.merchant, { shouldValidate: true });
    }
    if (receipt.date) form.setValue("date", receipt.date);
    if (receipt.currency) form.setValue("currency", receipt.currency);
    if (!form.getValues("category") && receipt.category) {
      form.setValue("category", receipt.category);
    }
    applyReceiptItems(receipt.items, receipt.taxTip, receipt.total, receipt.currency);
  }

  function applySavedTransactionReceipt(tx: TransactionDto) {
    if (!tx.receiptData?.items.length) return;
    if (!form.getValues("description").trim() && tx.merchant.trim()) {
      form.setValue("description", tx.merchant.trim(), { shouldValidate: true });
    }
    if (tx.date) form.setValue("date", tx.date);
    if (tx.currency) {
      form.setValue("currency", tx.currency.toUpperCase());
      form.setValue("fxRate", tx.fxRate != null ? String(tx.fxRate) : "");
    }
    if (!form.getValues("note").trim() && tx.note.trim()) {
      form.setValue("note", tx.note.trim());
    }
    if (!form.getValues("category")) {
      const matched = sharedCategoryFromTransaction(tx.category);
      if (matched) form.setValue("category", matched);
    }
    if (!groupLocked && !linked.includes(tx.id) && !otherLinkedTransactionIds.has(tx.id)) {
      form.setValue("transactionIds", [...linked, tx.id]);
    }
    applyReceiptItems(tx.receiptData.items, tx.receiptData.taxTip, tx.receiptData.detectedTotal, tx.currency);
    toast.success(`Imported ${tx.receiptData.items.length} ${tx.receiptData.items.length === 1 ? "item" : "items"} from ${tx.merchant}`);
  }

  async function submit(values: ShareExpenseValues) {
    setError(null);
    if (itemizedMode) {
      if (!compiledItems || compiledItems.error) {
        setError(compiledItems?.error ?? "Complete the receipt items first.");
        return;
      }
      if (foreign && !validRate) {
        setError(`Enter the ${baseCurrency} rate for ${currency}.`);
        return;
      }
    }

    const effectiveTotal = itemizedMode ? compiledItems!.totalBase : values.amount;
    let payersPayload: ExpensePayer[] | null = null;
    let effectivePaidById = values.paidById;

    if (multiPayer) {
      try {
        const validated = validateExpensePayers(payerEntries, effectiveTotal);
        effectivePaidById = primaryPayerId(validated);
        payersPayload = validated.length > 1 ? validated : null;
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Check how much each person paid.");
        return;
      }
    }

    setPending(true);
    try {
      const editing = Boolean(expense) && !duplicate;
      await onSave(
        {
          description: values.description,
          date: values.date,
          amount: effectiveTotal,
          currency,
          foreignAmount: foreign ? (itemizedMode ? compiledItems!.totalTyped : values.foreignAmount) : null,
          fxRate: foreign ? validRate : null,
          paidById: effectivePaidById,
          payers: payersPayload,
          groupId: values.groupId === "none" ? null : values.groupId,
          splitMode: itemizedMode ? "exact" : values.splitMode,
          note: values.note,
          participants: itemizedMode ? compiledItems!.splits : values.participants,
          transactionIds: values.transactionIds,
          category: values.category === "" ? null : values.category,
          items: itemizedMode ? compiledItems!.items : null,
          ...(editing ? { version: expense!.version } : {}),
        },
        editing ? expense!.id : undefined,
      );
      toast.success(editing ? "Shared expense updated" : "Shared expense added");
      onOpenChange(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save that expense.");
    } finally {
      setPending(false);
    }
  }

  async function handleFormSubmit() {
    if (itemizedMode && compiledItems && !compiledItems.error && compiledItems.totalTyped > 0) {
      form.setValue("amount", String(compiledItems.totalTyped));
      form.setValue("splitMode", "exact");
      const map = new Map(compiledItems.splits.map((share) => [share.personId, String(share.amount)]));
      form.setValue(
        "participants",
        rows.map((row) => ({
          ...row,
          included: map.has(row.personId),
          amount: map.get(row.personId) ?? "",
        })),
      );
    }
    await form.handleSubmit(submit)();
  }

  const bankLines = [...transactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
  const savedReceiptTransactions = (receiptTransactions ?? transactions)
    .filter((tx) => tx.type === "expense" && Boolean(tx.receiptData?.items.length))
    .sort((a, b) => b.date.localeCompare(a.date));
  const peopleItems = Object.fromEntries(book.people.map((person) => [person.id, person.isSelf ? "You" : person.name]));
  const groupItems = { ...(groupLocked ? {} : { none: "No group" }), ...Object.fromEntries(book.groups.map((group) => [group.id, group.kind === "direct" ? `${group.name} (direct)` : group.name])) };

  return (
    <ResponsiveOverlay
      open={open}
      onOpenChange={onOpenChange}
      className="max-h-[88dvh] overflow-y-auto sm:max-w-lg"
      title={expense && !duplicate ? "Edit shared expense" : "Shared expense"}
      description={groupLocked ? "Everyone in the group sees this expense and the updated balances." : "The bank ledger stays separate. Linking a line only marks that it paid this split."}
      footer={
        <DialogFooter className="mt-3 gap-2 max-sm:flex-col-reverse sm:justify-between">
          {expense && !duplicate ? (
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
                    void onDelete(expense.id)
                      .then(() => {
                        toast.success("Shared expense removed");
                        onOpenChange(false);
                      })
                      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Could not remove that expense."))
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
              <span className="flex gap-2 max-sm:w-full">
                <Button type="button" variant="ghost" className="max-sm:flex-1" disabled={pending} onClick={() => setConfirmDelete(true)}>
                  Delete expense
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="max-sm:flex-1"
                  disabled={pending}
                  title="Start a new expense with the same people, amounts and split"
                  onClick={() => {
                    setDefaults(draftFor(book, today, baseCurrency, expense, groupId, true));
                    setDuplicate(true);
                    setConfirmDelete(false);
                  }}
                >
                  Duplicate
                </Button>
              </span>
            )
          ) : (
            <span className="max-sm:hidden" />
          )}
          <Button
            type="button"
            disabled={pending || (!itemizedMode && preview.length === 0) || (itemizedMode && Boolean(compiledItems?.error)) || !description.trim()}
            onClick={() => void handleFormSubmit()}
            className="max-sm:w-full"
          >
            {pending ? "Saving" : total > 0 ? `Save ${fmt.money(total)}` : "Save expense"}
          </Button>
        </DialogFooter>
      }
    >
      <Form {...form}>
        <form id="share-expense-form" noValidate onSubmit={(event) => { event.preventDefault(); void handleFormSubmit(); }}>
          {!expense && !groupLocked && !prefill ? <p className="mb-4 rounded-xl bg-secondary p-3 text-sm text-muted-foreground">For a one-off bill without adding friends, <Link href="/quick-split" onClick={() => onOpenChange(false)} className="font-medium text-interactive underline">use Quick split</Link>.</p> : null}
          <FieldGroup>
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Description</FormLabel>
                  <FormControl>
                    <Input required autoComplete="off" placeholder="Dinner, rent, petrol…" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
              <FormField
                control={form.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{itemizedMode ? "Receipt total" : "Amount"}</FormLabel>
                    <div className="relative">
                      <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-[13px] font-semibold text-muted-foreground">
                        {currencySymbol(currency).trim()}
                      </span>
                      <FormControl>
                        <Input
                          inputMode="decimal"
                          autoComplete="off"
                          required
                          readOnly={itemizedMode}
                          className="figure pl-12 text-base"
                          placeholder="0"
                          {...field}
                          value={itemizedMode ? (compiledItems?.totalTyped ? String(compiledItems.totalTyped) : "0") : field.value}
                          onChange={(event) => field.onChange(cleanDecimalInput(event.target.value, fmt.locale))}
                        />
                      </FormControl>
                    </div>
                    {foreign && validRate && typedTotal > 0 ? (
                      <p className="text-xs text-muted-foreground">= {fmt.money(total)} at {fmt.rate(validRate)} per {currency}</p>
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
                render={({ field }) => {
                  const code = field.value || baseCurrency;
                  return (
                    <FormItem>
                      <FormLabel>Currency</FormLabel>
                      <Select
                        items={{ ...CURRENCY_OPTIONS, ...(CURRENCY_OPTIONS[code] ? {} : { [code]: code }) }}
                        value={code}
                        onValueChange={(value) => value && field.onChange(value)}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {[...CURRENCIES.map((item) => item.code), ...(CURRENCY_OPTIONS[code] ? [] : [code])].map((itemCode) => (
                            <SelectItem key={itemCode} value={itemCode}>
                              {CURRENCY_OPTIONS[itemCode] ?? itemCode}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  );
                }}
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

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="paidById"
                render={({ field }) => (
                  <FormItem>
                    <div className="flex items-center justify-between gap-2">
                      <FormLabel>Paid by</FormLabel>
                      <button
                        type="button"
                        className="text-[11px] font-medium text-interactive hover:underline"
                        onClick={() => {
                          const next = !multiPayer;
                          setMultiPayer(next);
                          if (next && total > 0 && payerEntries.length === 0) {
                            setPayerAmounts({ [field.value]: String(total) });
                          }
                        }}
                      >
                        {multiPayer ? "Single payer" : "Multiple payers"}
                      </button>
                    </div>
                    {!multiPayer ? (
                      <>
                        <Select items={peopleItems} value={field.value} onValueChange={(value) => value && field.onChange(value)}>
                          <FormControl>
                            <SelectTrigger className="w-full">
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {book.people.map((person) => (
                              <SelectItem key={person.id} value={person.id}>
                                {person.isSelf ? "You" : person.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {quickPayers.length > 1 ? (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {quickPayers.map((person) => {
                              const selected = field.value === person.id;
                              const label = person.isSelf ? "You paid full" : `${person.name.split(" ")[0]} paid`;
                              return (
                                <button
                                  key={person.id}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() => field.onChange(person.id)}
                                  className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                                    selected
                                      ? "border-primary/40 bg-accent text-accent-foreground"
                                      : "border-border bg-secondary/60 text-muted-foreground hover:text-display"
                                  }`}
                                >
                                  {label}
                                </button>
                              );
                            })}
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <p className="rounded-lg border border-border bg-secondary/50 px-3 py-2 text-xs text-muted-foreground">
                        {payerEntries.length > 0 ? `${payerEntries.length} payers (${fmt.money(payerSum)})` : "Enter amounts below"}
                      </p>
                    )}
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="groupId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Group</FormLabel>
                    <Select items={groupItems} value={field.value} onValueChange={(value) => value && applyGroup(value)}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {groupLocked ? null : <SelectItem value="none">No group</SelectItem>}
                        {book.groups.map((group) => (
                          <SelectItem key={group.id} value={group.id}>
                            {group.kind === "direct" ? `${group.name} (direct)` : group.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {multiPayer ? (
              <div className="flex flex-col gap-2 rounded-xl border border-border bg-secondary/50 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-display">Who paid how much ({baseCurrency})</span>
                  {total > 0 ? (
                    <span className={Math.abs(payerLeft) < 0.005 ? "text-credit font-medium" : "text-warning font-medium"}>
                      {Math.abs(payerLeft) < 0.005 ? "Matched ✓" : payerLeft > 0 ? `${fmt.money(payerLeft)} left` : `${fmt.money(-payerLeft)} over`}
                    </span>
                  ) : null}
                </div>
                <div className="divide-y divide-border rounded-lg bg-card">
                  {payerPool.map((person) => (
                    <div key={person.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-sm">
                      <span className="truncate font-medium text-display">{person.isSelf ? "You" : person.name}</span>
                      <Input
                        aria-label={`${person.name} paid`}
                        inputMode="decimal"
                        placeholder="0"
                        value={payerAmounts[person.id] ?? ""}
                        onChange={(event) =>
                          setPayerAmounts((current) => ({
                            ...current,
                            [person.id]: cleanDecimalInput(event.target.value, fmt.locale),
                          }))
                        }
                        className="figure h-8 w-24 text-right text-sm"
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-2">
              <FormLabel>Split method</FormLabel>
              <div className="inline-flex rounded-lg border border-border bg-secondary p-0.5 text-xs">
                <button
                  type="button"
                  aria-pressed={!itemizedMode}
                  onClick={() => {
                    setOpenSavedOnMount(false);
                    setItemizedMode(false);
                  }}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${!itemizedMode ? "bg-card text-display shadow-xs" : "text-muted-foreground"}`}
                >
                  By total
                </button>
                <button
                  type="button"
                  aria-pressed={itemizedMode}
                  onClick={() => {
                    setOpenSavedOnMount(false);
                    setItemizedMode(true);
                  }}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${itemizedMode ? "bg-card text-display shadow-xs" : "text-muted-foreground"}`}
                >
                  Itemized receipt
                </button>
              </div>
            </div>

            {!itemizedMode && !expense && savedReceiptTransactions.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-border bg-secondary/40 px-3 py-2 text-xs">
                <span className="text-muted-foreground">
                  {savedReceiptTransactions.length} saved itemized {savedReceiptTransactions.length === 1 ? "receipt" : "receipts"} available
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    setOpenSavedOnMount(true);
                    setItemizedMode(true);
                  }}
                >
                  Bring from expense
                </Button>
              </div>
            ) : null}

            {itemizedMode ? (
              <ItemizedBillEditor
                people={activeGroupMembers ?? book.people}
                rows={itemRows}
                taxTipAmount={taxTipAmount}
                taxTipMode={taxTipMode}
                fxRate={foreign ? validRate : null}
                onChangeRows={setItemRows}
                onChangeTaxTipAmount={setTaxTipAmount}
                onChangeTaxTipMode={setTaxTipMode}
                onScanParsed={applyScannedReceipt}
                savedReceipts={savedReceiptTransactions}
                linkedTransactionIds={otherLinkedTransactionIds}
                defaultScanMode={openSavedOnMount ? "saved" : "closed"}
                onSelectSavedReceipt={applySavedTransactionReceipt}
                onAddRow={() =>
                  setItemRows((current) => [
                    ...current,
                    emptyItemRow(book.people, activeGroupMembers?.map((m) => m.id)),
                  ])
                }
              />
            ) : (
              <>
                <FormField
                  control={form.control}
                  name="splitMode"
                  render={({ field }) => (
                    <FormItem>
                      <FormControl>
                        <ToggleGroup
                          variant="default"
                          spacing={1}
                          className="grid w-full grid-cols-3 gap-1 rounded-xl bg-secondary p-1 sm:grid-cols-5 sm:gap-0 sm:p-0.5"
                          value={[field.value]}
                          onValueChange={(value) => {
                            const next = value.find((item) => item !== field.value) as SplitMode | undefined;
                            if (next) switchMode(next);
                          }}
                        >
                          {modes.map((item) => (
                            <ToggleGroupItem key={item.id} value={item.id} className="h-9 w-full min-w-0 shrink rounded-md px-2 text-[13px]">
                              {item.label}
                            </ToggleGroupItem>
                          ))}
                        </ToggleGroup>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="participants"
                  render={({ field }) => {
                    const setAll = (on: boolean) => setParticipants(rows.map((row) => ({ ...row, included: on || row.personId === paidById })));
                    return (
                      <FormItem>
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <FormLabel className="whitespace-nowrap">
                            Split between <span className="font-normal text-muted-foreground">· {included.length} of {rows.length}</span>
                          </FormLabel>
                          <span className="grid grid-cols-3 gap-1 sm:flex sm:flex-wrap sm:justify-end">
                            <Button type="button" variant="ghost" size="xs" className="h-auto min-h-9 whitespace-normal px-1.5 py-2 text-center text-[12px] leading-tight sm:h-7 sm:whitespace-nowrap sm:px-3" onClick={() => setAll(true)}>
                              Everyone
                            </Button>
                            <Button type="button" variant="ghost" size="xs" className="h-auto min-h-9 whitespace-normal px-1.5 py-2 text-center text-[12px] leading-tight sm:h-7 sm:whitespace-nowrap sm:px-3" onClick={() => setAll(false)}>
                              Only payer
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="h-auto min-h-9 whitespace-normal px-1.5 py-2 text-center text-[12px] leading-tight sm:h-7 sm:whitespace-nowrap sm:px-3"
                              disabled={multiPayer || !rows.some((row) => row.included && row.personId !== paidById)}
                              onClick={paidForThem}
                            >
                              {t("I paid for them")}
                            </Button>
                          </span>
                        </div>
                        <div className="flex flex-col divide-y divide-border overflow-hidden rounded-xl bg-secondary/70">
                          {rows.map((row) => {
                            const person = book.people.find((item) => item.id === row.personId);
                            const share = preview.find((split) => split.personId === row.personId)?.amount;
                            const name = person?.isSelf ? "You" : (person?.name ?? "Someone");
                            return (
                              <div key={row.personId} className={`flex items-center gap-3 px-3 py-2 text-sm transition-opacity ${row.included ? "" : "opacity-55"}`}>
                                <label className="flex min-w-0 flex-1 items-center gap-3">
                                  <input
                                    type="checkbox"
                                    className="size-5"
                                    checked={row.included}
                                    onChange={(event) => field.onChange(rows.map((item) => (item.personId === row.personId ? { ...item, included: event.target.checked } : item)))}
                                  />
                                  <PersonMark name={person?.name ?? "?"} tone={person?.isSelf ? "brand" : "neutral"} className="size-7 text-[11px]" />
                                  <span className="min-w-0 truncate font-medium text-display">{name}</span>
                                  {!multiPayer && row.personId === paidById ? <span className="shrink-0 rounded-md bg-accent px-1.5 py-0.5 text-[11px] font-semibold text-accent-foreground">Paid</span> : null}
                                </label>
                                {row.included && mode === "exact" ? (
                                  <Input
                                    aria-label={`${name} amount`}
                                    inputMode="decimal"
                                    autoComplete="off"
                                    placeholder="0"
                                    value={row.amount}
                                    onChange={(event) => field.onChange(rows.map((item) => (item.personId === row.personId ? { ...item, amount: event.target.value } : item)))}
                                    className="figure h-10 w-24 rounded-lg bg-card text-right text-sm"
                                  />
                                ) : null}
                                {row.included && (mode === "shares" || mode === "percent") ? (
                                  <span className="relative">
                                    <Input
                                      aria-label={`${name} ${mode}`}
                                      inputMode="decimal"
                                      autoComplete="off"
                                      value={row.weight}
                                      onChange={(event) => field.onChange(rows.map((item) => (item.personId === row.personId ? { ...item, weight: event.target.value } : item)))}
                                      className="figure h-10 w-20 rounded-lg bg-card pr-6 text-right text-sm"
                                    />
                                    <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-[13px] text-muted-foreground">{mode === "percent" ? "%" : "×"}</span>
                                  </span>
                                ) : null}
                                {row.included && mode === "adjust" ? (
                                  <span className="relative">
                                    <Input
                                      aria-label={`${name} adjustment`}
                                      inputMode="text"
                                      autoComplete="off"
                                      placeholder="0"
                                      value={row.weight}
                                      onChange={(event) =>
                                        field.onChange(
                                          rows.map((item) =>
                                            item.personId === row.personId
                                              ? { ...item, weight: cleanSignedDecimalInput(event.target.value) }
                                              : item,
                                          ),
                                        )
                                      }
                                      className="figure h-10 w-20 rounded-lg bg-card pr-5 text-right text-sm"
                                    />
                                    <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[12px] text-muted-foreground">±</span>
                                  </span>
                                ) : null}
                                {mode !== "exact" ? <span className="figure w-20 shrink-0 text-right text-[13px] text-display">{row.included && share != null ? fmt.money(share) : "—"}</span> : null}
                              </div>
                            );
                          })}
                        </div>
                        {tally && total > 0 ? (
                          <div className={`flex items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium ${Math.abs(tally.left) < 0.005 ? "bg-credit/10 text-credit" : "bg-warning/10 text-warning"}`} role="status">
                            <span>{Math.abs(tally.left) < 0.005 ? "Everything is assigned" : tally.left > 0 ? "Left to assign" : "Assigned too much"}</span>
                            <span className="figure">{Math.abs(tally.left) < 0.005 ? "✓" : tally.unit === "percent" ? `${Math.abs(tally.left)}%` : fmt.money(Math.abs(tally.left))}</span>
                          </div>
                        ) : null}
                        {previewError && !(tally && Math.abs(tally.left) >= 0.005) ? <FieldError>{previewError}</FieldError> : null}
                        <FormMessage />
                      </FormItem>
                    );
                  }}
                />
              </>
            )}

            {total > 0 && !previewError && preview.length > 0 ? (
              <div
                role="status"
                className={`rounded-xl border px-3 py-2.5 text-xs ${
                  myNet > 0.005
                    ? "border-credit/25 bg-credit/10 text-credit"
                    : myNet < -0.005
                      ? "border-negative/25 bg-negative/10 text-negative"
                      : "border-border bg-secondary/60 text-display"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                  <span>
                    {activePayerName} paid {fmt.money(total)}
                  </span>
                  <span>
                    {myNet > 0.005
                      ? `You get back ${fmt.money(myNet)}`
                      : myNet < -0.005
                        ? youPaid
                          ? `You owe ${fmt.money(Math.abs(myNet))}`
                          : `You owe ${activePayerName} ${fmt.money(Math.abs(myNet))}`
                        : "You are square"}
                  </span>
                </div>
                <p className="mt-1 text-[11px] opacity-85">
                  Your share: {fmt.money(fromPaisa(mySharePaisa))}
                  {!multiPayer && youPaid && owed.length > 0
                    ? ` · ${owed.map((split) => `${owedName(split.personId)} owes ${fmt.money(split.amount)}`).join(", ")}`
                    : ""}
                </p>
              </div>
            ) : null}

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
            <FormField
              control={form.control}
              name="category"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Category</FormLabel>
                  <SharedCategoryField value={field.value} onChange={field.onChange} />
                  <FormMessage />
                </FormItem>
              )}
            />
            {bankLines.length ? (
              <FormField
                control={form.control}
                name="transactionIds"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Paid from your bank <span className="font-normal text-muted-foreground">· optional</span>
                    </FormLabel>
                    <div className="flex max-h-40 flex-col divide-y divide-border overflow-y-auto rounded-xl bg-secondary/70">
                      {bankLines.map((transaction) => (
                        <div key={transaction.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                          <label className="flex min-w-0 flex-1 items-center gap-3">
                            <input
                              type="checkbox"
                              className="size-5"
                              checked={linked.includes(transaction.id)}
                              onChange={(event) =>
                                field.onChange(event.target.checked ? [...linked, transaction.id] : linked.filter((id) => id !== transaction.id))
                              }
                            />
                            <span className="min-w-0 flex-1 truncate">
                              <span className="text-display">{transaction.merchant}</span>{" "}
                              <span className="deva text-[13px] text-muted-foreground">
                                · {dates.entry(transaction.date)}
                                {transaction.receiptData?.items.length ? ` · ${transaction.receiptData.items.length} ${transaction.receiptData.items.length === 1 ? "item" : "items"}` : ""}
                              </span>
                            </span>
                          </label>
                          {transaction.receiptData?.items.length ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() => applySavedTransactionReceipt(transaction)}
                            >
                              Use receipt
                            </Button>
                          ) : null}
                          <span className="figure shrink-0 text-[13px]">{fmt.money(transaction.amount)}</span>
                        </div>
                      ))}
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : null}

            {expense && !duplicate ? (
              <>
                <ExpenseComments expenseId={expense.id} comments={expense.comments ?? []} />
                <section aria-labelledby="expense-audit-title" className="rounded-xl bg-secondary/70 px-3 py-2.5 text-[13px] text-muted-foreground">
                  <h3 id="expense-audit-title" className="font-semibold text-foreground">History</h3>
                  <p className="mt-1">
                    Added by {expense.createdByName ?? "Someone"} · {formatAuditDate(expense.createdAt, fmt.locale, fmt.timezone)}
                  </p>
                  {expense.revisions.length > 0 ? (
                    <p className="mt-0.5">
                      Last edited by {expense.updatedByName ?? "Someone"} · {formatAuditDate(expense.updatedAt, fmt.locale, fmt.timezone)}
                    </p>
                  ) : null}
                  <details className="mt-2">
                    <summary className="w-fit cursor-pointer rounded-sm font-medium text-interactive outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {expense.revisions.length} {expense.revisions.length === 1 ? "revision" : "revisions"}
                    </summary>
                    {expense.revisions.length > 0 ? (
                      <ol className="mt-2 divide-y divide-border">
                        {[...expense.revisions]
                          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                          .map((revision) => (
                            <li key={`${revision.version}-${revision.createdAt}`} className="py-2 first:pt-0 last:pb-0">
                              <p className="font-medium text-foreground">
                                {revision.actorName} {revision.action} it · {formatAuditDate(revision.createdAt, fmt.locale, fmt.timezone)}
                              </p>
                              <p className="mt-1 leading-5">
                                Before: {revision.snapshot.description} · {fmt.money(revision.snapshot.amount)} · paid by {revision.snapshot.paidByName} · {splitModeLabel[revision.snapshot.splitMode] ?? revision.snapshot.splitMode}
                              </p>
                            </li>
                          ))}
                      </ol>
                    ) : (
                      <p className="mt-2">No earlier versions.</p>
                    )}
                  </details>
                </section>
              </>
            ) : null}
            {error ? <FieldError>{error}</FieldError> : null}
          </FieldGroup>
        </form>
      </Form>
    </ResponsiveOverlay>
  );
}
