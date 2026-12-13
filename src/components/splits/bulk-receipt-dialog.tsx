"use client";

import { useQuery } from "@tanstack/react-query";
import { Camera, CheckCircle2, FileText, Loader2, ReceiptText, Sparkles, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { receiptConfigKey, type ReceiptConfigDto } from "@/components/receipt-reader-card";
import { ResponsiveOverlay } from "@/components/responsive-overlay";
import { useDateFormat } from "@/components/use-date-style";
import { useMoneyFormat } from "@/components/use-money-format";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { requestJson } from "@/lib/api-client";
import { currencySymbol } from "@/lib/constants";
import { classifyGroceryCategory, GROCERY_CATEGORY_LABELS } from "@/lib/grocery-categories";
import { extractAttachmentFiles, prepareReceiptAttachment } from "@/lib/image-resize";
import { roundMoney } from "@/lib/money";
import type { ParsedReceipt, TransactionReceiptDataInput } from "@/lib/receipt-parser";
import { toast } from "@/lib/status";
import type { AccountDto, CategoryDto, TransactionDto } from "@/lib/types";

type QueuedReceipt = {
  id: string;
  label: string;
  status: "parsing" | "ready" | "error" | "saving" | "saved";
  error?: string;
  merchant: string;
  date: string;
  dateDetected: boolean;
  amount: string;
  currency: string;
  fxRate: string;
  category: string;
  account: string;
  targetTransactionId: string;
  receiptData: TransactionReceiptDataInput | null;
};

function dayDifference(a: string, b: string): number {
  const t1 = Date.parse(`${a}T00:00:00Z`);
  const t2 = Date.parse(`${b}T00:00:00Z`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 999;
  return Math.abs(Math.round((t1 - t2) / 86_400_000));
}

function findMatchingTransaction(
  receipt: ParsedReceipt,
  candidates: TransactionDto[],
): string {
  const total = receipt.total ?? roundMoney(receipt.items.reduce((sum, item) => sum + item.amount, 0) + receipt.taxTip);
  const merchantLower = receipt.merchant.trim().toLowerCase();
  let bestId = "";
  let bestScore = 0;

  for (const tx of candidates) {
    const txAmount = tx.foreignAmount ?? tx.amount;
    const amountDiff = Math.abs(txAmount - total);
    const days = receipt.date ? dayDifference(receipt.date, tx.date) : 7;
    if (amountDiff > 0.15 || days > 5) continue;
    let score = 0;
    if (amountDiff < 0.02) score += 5;
    else if (amountDiff <= 0.15) score += 2;
    if (days === 0) score += 4;
    else if (days <= 2) score += 2;
    const txMerchant = tx.merchant.trim().toLowerCase();
    if (merchantLower && txMerchant && (txMerchant.includes(merchantLower) || merchantLower.includes(txMerchant))) {
      score += 4;
    }
    if (score > bestScore) {
      bestScore = score;
      bestId = tx.id;
    }
  }
  return bestScore >= 5 ? bestId : "";
}

function defaultGroceryCategory(categories: CategoryDto[], hint: string | null): string {
  const expenseCats = categories.filter((c) => c.kind === "expense" || c.kind === "any");
  const preferred = ["Groceries", hint ?? "", "Shopping", "Food"].filter(Boolean);
  for (const name of preferred) {
    const hit = expenseCats.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (hit) return hit.name;
  }
  return expenseCats[0]?.name ?? "Groceries";
}

export function BulkReceiptDialog({
  open,
  onOpenChange,
  today,
  accounts,
  categories,
  transactions,
  onSaveTransaction,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  today: string;
  accounts: AccountDto[];
  categories: CategoryDto[];
  transactions: TransactionDto[];
  onSaveTransaction: (input: unknown, id?: string) => Promise<void>;
}) {
  const fmt = useMoneyFormat();
  const dates = useDateFormat();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const { data: config } = useQuery({
    queryKey: receiptConfigKey,
    queryFn: async () => (await requestJson<{ config: ReceiptConfigDto }>("/api/receipts/config")).config,
  });

  const [queue, setQueue] = useState<QueuedReceipt[]>([]);
  const [batchText, setBatchText] = useState("");
  const [translateEnglish, setTranslateEnglish] = useState(true);
  const [useAiForText, setUseAiForText] = useState(false);
  const [busyParsing, setBusyParsing] = useState(false);
  const [busySaving, setBusySaving] = useState(false);
  const [dragging, setDragging] = useState(false);

  const hasKey = Boolean(config?.configured);
  const defaultAccount = accounts[0]?.name ?? "";
  const existingReceiptBillsCount = transactions.filter((tx) => tx.type === "expense" && Boolean(tx.receiptData?.items.length)).length;
  const attachCandidates = transactions
    .filter((tx) => tx.type === "expense" && !tx.receiptData)
    .sort((a, b) => b.date.localeCompare(a.date));
  const expenseCategories = categories.filter((c) => c.kind === "expense" || c.kind === "any");

  function latestFxRateFor(code: string): string {
    if (code === fmt.currency) return "";
    const match = transactions.find((tx) => tx.currency === code && tx.fxRate != null);
    return match?.fxRate != null ? String(match.fxRate) : "";
  }

  function buildQueueEntry(id: string, label: string, receipt: ParsedReceipt): QueuedReceipt {
    const computedTotal = receipt.total ?? roundMoney(receipt.items.reduce((sum, item) => sum + item.amount, 0) + receipt.taxTip);
    const matchId = findMatchingTransaction(receipt, attachCandidates);
    const code = receipt.currency ?? fmt.currency;
    return {
      id,
      label,
      status: "ready",
      merchant: receipt.merchant || "Receipt",
      date: receipt.date ?? today,
      dateDetected: Boolean(receipt.date),
      amount: computedTotal > 0 ? String(computedTotal) : "",
      currency: code,
      fxRate: latestFxRateFor(code),
      category: defaultGroceryCategory(categories, receipt.category),
      account: defaultAccount,
      targetTransactionId: matchId,
      receiptData: receipt.items.length
        ? {
            items: receipt.items,
            taxTip: receipt.taxTip,
            discountTotal: receipt.discountTotal,
            detectedTotal: receipt.total,
          }
        : null,
    };
  }

  async function handleFiles(fileList: FileList | File[] | null) {
    const files = Array.isArray(fileList)
      ? fileList.slice(0, 50)
      : fileList
        ? Array.from(fileList).slice(0, 50)
        : [];
    if (files.length === 0) return;
    if (!hasKey) {
      toast.error("Add an AI key in Settings → API & automation to scan receipt photos.");
      return;
    }
    const placeholders: QueuedReceipt[] = files.map((file) => ({
      id: crypto.randomUUID(),
      label: file.name,
      status: "parsing",
      merchant: file.name,
      date: today,
      dateDetected: false,
      amount: "",
      currency: fmt.currency,
      fxRate: "",
      category: defaultGroceryCategory(categories, null),
      account: defaultAccount,
      targetTransactionId: "",
      receiptData: null,
    }));
    setQueue((current) => [...current, ...placeholders]);
    setBusyParsing(true);

    for (let index = 0; index < files.length; index += 1) {
      const file = files[index]!;
      const itemId = placeholders[index]!.id;
      try {
        const { base64, mimeType } = await prepareReceiptAttachment(file);
        const body = await requestJson<{ receipt: ParsedReceipt }>("/api/receipts/parse", {
          method: "POST",
          json: {
            mode: "image",
            imageBase64: base64,
            mimeType,
            translateEnglish: translateEnglish && hasKey,
          },
        });
        setQueue((current) =>
          current.map((entry) => (entry.id === itemId ? buildQueueEntry(itemId, file.name, body.receipt) : entry)),
        );
      } catch (caught) {
        setQueue((current) =>
          current.map((entry) =>
            entry.id === itemId
              ? {
                  ...entry,
                  status: "error",
                  error: caught instanceof Error ? caught.message : "Could not read this photo.",
                }
              : entry,
          ),
        );
      }
    }
    setBusyParsing(false);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function handleBatchText() {
    const chunks = batchText
      .split(/\n\s*---+\s*\n/)
      .map((chunk) => chunk.trim())
      .filter(Boolean)
      .slice(0, 50);
    if (chunks.length === 0) return;

    const placeholders: QueuedReceipt[] = chunks.map((_, index) => ({
      id: crypto.randomUUID(),
      label: `Text receipt #${index + 1}`,
      status: "parsing",
      merchant: `Receipt #${index + 1}`,
      date: today,
      dateDetected: false,
      amount: "",
      currency: fmt.currency,
      fxRate: "",
      category: defaultGroceryCategory(categories, null),
      account: defaultAccount,
      targetTransactionId: "",
      receiptData: null,
    }));
    setQueue((current) => [...current, ...placeholders]);
    setBatchText("");
    setBusyParsing(true);

    for (let index = 0; index < chunks.length; index += 1) {
      const text = chunks[index]!;
      const itemId = placeholders[index]!.id;
      try {
        const body = await requestJson<{ receipt: ParsedReceipt }>("/api/receipts/parse", {
          method: "POST",
          json: {
            mode: "text",
            text,
            useAi: useAiForText && hasKey,
            translateEnglish: translateEnglish && hasKey,
          },
        });
        setQueue((current) =>
          current.map((entry) =>
            entry.id === itemId ? buildQueueEntry(itemId, `Text receipt #${index + 1}`, body.receipt) : entry,
          ),
        );
      } catch (caught) {
        setQueue((current) =>
          current.map((entry) =>
            entry.id === itemId
              ? {
                  ...entry,
                  status: "error",
                  error: caught instanceof Error ? caught.message : "Could not parse this text.",
                }
              : entry,
          ),
        );
      }
    }
    setBusyParsing(false);
  }

  function updateEntry(id: string, patch: Partial<QueuedReceipt>) {
    setQueue((current) => current.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)));
  }

  const handleFilesRef = useRef(handleFiles);
  useEffect(() => {
    handleFilesRef.current = handleFiles;
  });

  useEffect(() => {
    if (!open) return;
    const onPaste = (event: ClipboardEvent) => {
      if (event.defaultPrevented || busySaving) return;
      const files = extractAttachmentFiles(event.clipboardData, { allowPdf: true, maxFiles: 50 });
      if (files.length === 0) return;
      event.preventDefault();
      void handleFilesRef.current(files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [open, busySaving]);

  const readyRows = queue.filter((entry) => entry.status === "ready" && entry.receiptData?.items.length);

  async function saveAllReady() {
    if (readyRows.length === 0) return;
    setBusySaving(true);
    let attachedCount = 0;
    let createdCount = 0;
    let failedCount = 0;

    for (const entry of readyRows) {
      updateEntry(entry.id, { status: "saving", error: undefined });
      try {
        const target = entry.targetTransactionId
          ? transactions.find((tx) => tx.id === entry.targetTransactionId)
          : undefined;
        if (target) {
          const isForeign = target.currency !== fmt.currency;
          const typedAmount = isForeign ? (target.foreignAmount ?? target.amount) : target.amount;
          await onSaveTransaction(
            {
              date: target.date,
              type: target.type,
              currency: target.currency,
              ...(isForeign
                ? { foreignAmount: typedAmount, fxRate: target.fxRate ?? undefined }
                : { amount: typedAmount }),
              category: target.category,
              merchant: target.merchant,
              account: target.account,
              destinationAccount: target.destinationAccount ?? undefined,
              transferDirection: target.transferDirection,
              note: target.note,
              receiptData: entry.receiptData,
            },
            target.id,
          );
          attachedCount += 1;
        } else {
          const numericAmount = Number(entry.amount);
          if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
            throw new Error("Enter a valid total amount.");
          }
          if (!entry.account) {
            throw new Error("Pick an account.");
          }
          const isForeign = entry.currency !== fmt.currency;
          const numericRate = Number(entry.fxRate);
          if (isForeign && (!Number.isFinite(numericRate) || numericRate <= 0)) {
            throw new Error(`Enter the ${fmt.currency} exchange rate for ${entry.currency}.`);
          }
          await onSaveTransaction({
            date: entry.date || today,
            type: "expense",
            currency: entry.currency || fmt.currency,
            ...(isForeign
              ? { foreignAmount: numericAmount, fxRate: numericRate }
              : { amount: numericAmount }),
            category: entry.category || "Groceries",
            merchant: entry.merchant.trim() || "Receipt",
            account: entry.account,
            note: "",
            receiptData: entry.receiptData,
          });
          createdCount += 1;
        }
        updateEntry(entry.id, { status: "saved" });
      } catch (caught) {
        failedCount += 1;
        updateEntry(entry.id, {
          status: "ready",
          error: caught instanceof Error ? caught.message : "Could not save this receipt.",
        });
      }
    }

    setBusySaving(false);
    if (attachedCount + createdCount > 0) {
      const parts = [
        attachedCount > 0 ? `attached ${attachedCount} to existing` : "",
        createdCount > 0 ? `created ${createdCount} new` : "",
      ].filter(Boolean);
      toast.success(`Saved receipts: ${parts.join(", ")}.`);
    }
    if (failedCount === 0) {
      setQueue([]);
      onOpenChange(false);
    }
  }

  return (
    <ResponsiveOverlay
      open={open}
      onOpenChange={onOpenChange}
      className="max-h-[88dvh] overflow-y-auto sm:max-w-2xl"
      title={<span className="text-lg">Bulk import receipts</span>}
      description="Drop or paste (⌘V) up to 50 receipt screenshots or PDF eBons at once, or paste multiple eBons separated by ---. Every saved bill feeds your average prices & AI Tutor."
      footer={
        <DialogFooter className="mt-2 gap-2 sm:justify-between">
          <span className="text-xs text-muted-foreground">
            {queue.length > 0
              ? `${readyRows.length} ready · ${queue.filter((q) => q.status === "parsing").length} parsing · ${queue.length} total`
              : `${existingReceiptBillsCount} bills in history · up to 50 per batch`}
          </span>
          <div className="flex gap-2">
            {queue.length > 0 ? (
              <Button type="button" variant="outline" disabled={busyParsing || busySaving} onClick={() => setQueue([])}>
                Clear queue
              </Button>
            ) : null}
            <Button type="button" disabled={busyParsing || busySaving || readyRows.length === 0} onClick={() => void saveAllReady()}>
              {busySaving ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
              {busySaving ? "Saving…" : `Save all (${readyRows.length})`}
            </Button>
          </div>
        </DialogFooter>
      }
    >
      <div className="grid gap-4">
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setDragging(false);
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            const files = extractAttachmentFiles(event.dataTransfer, { allowPdf: true, maxFiles: 50 });
            if (files.length > 0) {
              void handleFiles(files);
            } else if (event.dataTransfer.files.length > 0) {
              toast.error("Drop receipt images or PDF files.");
            }
          }}
          className={`flex flex-col gap-3 rounded-xl border border-dashed p-3 transition-colors ${
            dragging ? "border-brand bg-brand/5" : "border-border bg-secondary/40"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-medium text-display">
                {dragging ? "Drop screenshots or PDFs to scan" : "1. Drop, paste (⌘V) screenshots / PDFs, or paste eBons"}
              </span>
              <span className="block text-[10px] text-muted-foreground">
                Works with desktop screenshots (Netto, REWE, Lidl, Aldi) and PDF eBons
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/*,application/pdf"
                multiple
                className="sr-only"
                onChange={(event) => void handleFiles(event.target.files)}
              />
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={busyParsing || busySaving || !hasKey}
                onClick={() => fileRef.current?.click()}
              >
                <Camera className="size-3.5" />
                Choose photos / PDFs
              </Button>
            </div>
          </div>

          {!hasKey ? (
            <p className="text-[11px] text-muted-foreground">
              Photo scanning &amp; English translation require an API key in{" "}
              <Link href="/settings" className="font-medium text-interactive underline underline-offset-2">
                Settings
              </Link>
              . Instant eBon text parsing works without a key.
            </p>
          ) : null}

          <label className={`flex items-center gap-2 text-xs text-muted-foreground ${hasKey ? "cursor-pointer" : "cursor-not-allowed opacity-50"}`}>
            <input
              type="checkbox"
              className="size-4"
              checked={translateEnglish && hasKey}
              disabled={!hasKey || busyParsing || busySaving}
              onChange={(event) => setTranslateEnglish(event.target.checked)}
            />
            Also translate German item names to English
          </label>

          <Textarea
            rows={4}
            value={batchText}
            onChange={(event) => setBatchText(event.target.value)}
            placeholder={"REWE Markt\n29.11.2026\nHafermilch  1,99\nSUMME EUR  1,99\n---\nLidl\n30.11.2026\nBananen  1,49\nSUMME EUR  1,49"}
            className="bg-background text-xs"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            {hasKey ? (
              <label className="flex cursor-pointer items-center gap-2 text-muted-foreground">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={useAiForText}
                  disabled={busyParsing || busySaving}
                  onChange={(event) => setUseAiForText(event.target.checked)}
                />
                <Sparkles className="size-3" aria-hidden />
                Use AI parser for pasted text
              </label>
            ) : (
              <span className="text-muted-foreground">Separate multiple pasted receipts with ---</span>
            )}
            <Button type="button" size="xs" disabled={!batchText.trim() || busyParsing || busySaving} onClick={() => void handleBatchText()}>
              <FileText className="size-3.5" />
              Parse text batch
            </Button>
          </div>
        </div>

        {queue.length > 0 ? (
          <div className="grid gap-2.5">
            <p className="text-xs font-medium text-display">2. Review &amp; match to existing or new expenses</p>
            {queue.map((entry) => {
              const target = entry.targetTransactionId
                ? attachCandidates.find((tx) => tx.id === entry.targetTransactionId)
                : undefined;
              const itemsCount = entry.receiptData?.items.length ?? 0;
              const candidateRows = attachCandidates.slice(0, 40);
              const targetOptionLabel = (tx: TransactionDto) =>
                `Attach to: ${tx.merchant} · ${dates.entry(tx.date)} · ${currencySymbol(tx.currency)}${(tx.foreignAmount ?? tx.amount).toFixed(2)}`;
              const targetItems: Record<string, string> = {
                __new__: "Create new expense",
                ...Object.fromEntries(candidateRows.map((tx) => [tx.id, targetOptionLabel(tx)])),
                ...(target && !candidateRows.some((tx) => tx.id === target.id) ? { [target.id]: targetOptionLabel(target) } : {}),
              };
              const accountItems = Object.fromEntries(accounts.map((acc) => [acc.name, acc.name]));
              const categoryItems = Object.fromEntries(expenseCategories.map((cat) => [cat.name, cat.name]));
              return (
                <div key={entry.id} className="rounded-xl border border-border bg-card p-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <ReceiptText className="size-3.5 shrink-0 text-brand-tint" />
                        <span className="truncate font-semibold text-display">{entry.merchant || entry.label}</span>
                        {entry.status === "parsing" ? (
                          <span className="inline-flex items-center gap-1 text-muted-foreground">
                            <Loader2 className="size-3 animate-spin" /> Parsing…
                          </span>
                        ) : entry.status === "saving" ? (
                          <span className="inline-flex items-center gap-1 text-muted-foreground">
                            <Loader2 className="size-3 animate-spin" /> Saving…
                          </span>
                        ) : entry.status === "saved" ? (
                          <span className="text-credit font-medium">Saved</span>
                        ) : entry.status === "error" ? (
                          <span className="text-destructive font-medium">Failed</span>
                        ) : (
                          <span className="text-muted-foreground">
                            · {itemsCount} {itemsCount === 1 ? "item" : "items"} ·{" "}
                            {entry.dateDetected ? `Date: ${entry.date}` : "No date found (using today)"}
                          </span>
                        )}
                      </div>
                      {entry.error ? <p className="mt-1 text-destructive">{entry.error}</p> : null}
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Remove ${entry.label}`}
                      disabled={entry.status === "saving" || busySaving}
                      onClick={() => setQueue((current) => current.filter((item) => item.id !== entry.id))}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>

                  {entry.status === "ready" ? (
                    <div className="mt-2.5 grid gap-2">
                      <div className="grid gap-1.5 sm:grid-cols-[minmax(0,1fr)_auto]">
                        <Select
                          items={targetItems}
                          value={entry.targetTransactionId || "__new__"}
                          onValueChange={(value) => updateEntry(entry.id, { targetTransactionId: !value || value === "__new__" ? "" : value })}
                        >
                          <SelectTrigger size="sm" className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__new__">Create new expense</SelectItem>
                            {candidateRows.map((tx) => (
                              <SelectItem key={tx.id} value={tx.id}>
                                {targetOptionLabel(tx)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {target ? (
                          <span className="inline-flex items-center rounded-md bg-accent px-2 py-1 text-[11px] font-medium text-accent-foreground">
                            Hooks into {target.source === "agent" ? "bot" : "existing"} entry
                          </span>
                        ) : null}
                      </div>

                      {!target ? (
                        <div className="grid gap-2 sm:grid-cols-4">
                          <Input
                            aria-label="Merchant"
                            value={entry.merchant}
                            onChange={(event) => updateEntry(entry.id, { merchant: event.target.value })}
                            placeholder="Merchant"
                            className="h-8 text-xs"
                          />
                          <Input
                            aria-label="Date"
                            type="date"
                            value={entry.date}
                            onChange={(event) => updateEntry(entry.id, { date: event.target.value })}
                            className="h-8 text-xs"
                          />
                          <Input
                            aria-label="Amount"
                            inputMode="decimal"
                            value={entry.amount}
                            onChange={(event) => updateEntry(entry.id, { amount: event.target.value })}
                            placeholder="0.00"
                            className="figure h-8 text-right text-xs"
                          />
                          <div className="grid grid-cols-2 gap-1.5">
                            <Select items={accountItems} value={entry.account} onValueChange={(value) => value && updateEntry(entry.id, { account: value })}>
                              <SelectTrigger size="sm" className="h-8 text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {accounts.map((acc) => (
                                  <SelectItem key={acc.id} value={acc.name}>
                                    {acc.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <Select items={categoryItems} value={entry.category} onValueChange={(value) => value && updateEntry(entry.id, { category: value })}>
                              <SelectTrigger size="sm" className="h-8 text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {expenseCategories.map((cat) => (
                                  <SelectItem key={cat.id} value={cat.name}>
                                    {cat.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          {entry.currency !== fmt.currency ? (
                            <Input
                              aria-label="Exchange rate"
                              inputMode="decimal"
                              value={entry.fxRate}
                              onChange={(event) => updateEntry(entry.id, { fxRate: event.target.value })}
                              placeholder={`${fmt.currency} per 1 ${entry.currency}`}
                              className="figure h-8 text-xs sm:col-span-4"
                            />
                          ) : null}
                        </div>
                      ) : null}
                      {entry.receiptData?.items.length ? (
                        <details className="text-[11px] text-muted-foreground">
                          <summary className="w-fit cursor-pointer font-medium text-interactive">
                            Preview {entry.receiptData.items.length} items &amp; food categories
                          </summary>
                          <ul className="mt-1.5 grid gap-1 rounded-lg border border-border bg-secondary/30 p-2">
                            {entry.receiptData.items.map((item, idx) => {
                              const cat = item.category ?? classifyGroceryCategory(`${item.description} ${item.englishDescription ?? ""}`);
                              return (
                                <li key={idx} className="flex items-center justify-between gap-2">
                                  <span className="truncate text-display">
                                    {item.englishDescription ?? item.description}
                                    <span className="ml-1.5 text-[10px] text-muted-foreground">({GROCERY_CATEGORY_LABELS[cat]})</span>
                                  </span>
                                  <span className="figure shrink-0 text-display">{currencySymbol(entry.currency)}{item.amount.toFixed(2)}</span>
                                </li>
                              );
                            })}
                          </ul>
                        </details>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </ResponsiveOverlay>
  );
}
