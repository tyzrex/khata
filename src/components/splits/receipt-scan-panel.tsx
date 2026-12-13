"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, FileText, Loader2, ReceiptText, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PROVIDER_META, receiptConfigKey, type ReceiptConfigDto, type ReceiptProvider } from "@/components/receipt-reader-card";
import { useDateFormat } from "@/components/use-date-style";
import { useLanguage } from "@/components/use-language";
import { useMoneyFormat } from "@/components/use-money-format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { requestJson } from "@/lib/api-client";
import { currencySymbol } from "@/lib/constants";
import { extractAttachmentFiles, prepareReceiptAttachment } from "@/lib/image-resize";
import type { ParsedReceipt } from "@/lib/receipt-parser";
import { toast } from "@/lib/status";
import type { TransactionDto } from "@/lib/types";

const PROVIDER_ITEMS: Record<string, string> = Object.fromEntries(
  Object.entries(PROVIDER_META).map(([id, meta]) => [id, meta.label]),
);

export function ReceiptScanPanel({
  onParsed,
  savedReceipts,
  linkedTransactionIds,
  defaultMode = "closed",
  onSelectSavedReceipt,
}: {
  onParsed: (receipt: ParsedReceipt) => void;
  savedReceipts?: TransactionDto[];
  linkedTransactionIds?: ReadonlySet<string>;
  defaultMode?: "closed" | "photo" | "text" | "saved";
  onSelectSavedReceipt?: (transaction: TransactionDto) => void;
}) {
  const queryClient = useQueryClient();
  const dates = useDateFormat();
  const fmt = useMoneyFormat();
  const { t } = useLanguage();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const { data: config } = useQuery({
    queryKey: receiptConfigKey,
    queryFn: async () => (await requestJson<{ config: ReceiptConfigDto }>("/api/receipts/config")).config,
  });

  const hasSavedReceipts = Boolean(savedReceipts?.length && onSelectSavedReceipt);
  const [mode, setMode] = useState<"closed" | "photo" | "text" | "saved">(() => {
    if (defaultMode === "saved") return hasSavedReceipts ? "saved" : "closed";
    if (defaultMode === "photo" || defaultMode === "text") return defaultMode;
    return "closed";
  });
  const [savedSearch, setSavedSearch] = useState("");
  const [text, setText] = useState("");
  const [useAiForText, setUseAiForText] = useState(false);
  const [translateEnglishNames, setTranslateEnglishNames] = useState(false);
  const [inlineProvider, setInlineProvider] = useState<ReceiptProvider>("gemini");
  const [inlineKey, setInlineKey] = useState("");
  const [saveInlineKey, setSaveInlineKey] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasKey = Boolean(config?.configured) || inlineKey.trim().length >= 8;

  function openImageSource(source: "camera" | "library") {
    setError(null);
    if (!hasKey) {
      setMode("photo");
      return;
    }
    (source === "camera" ? cameraRef : fileRef).current?.click();
  }

  async function maybePersistInlineKey(): Promise<boolean> {
    if (!config?.configured && saveInlineKey && inlineKey.trim().length >= 8) {
      try {
        await requestJson("/api/receipts/config", {
          method: "POST",
          json: { provider: inlineProvider, name: `${PROVIDER_META[inlineProvider].label} account`, apiKey: inlineKey.trim() },
        });
        await queryClient.invalidateQueries({ queryKey: receiptConfigKey });
        return true;
      } catch {
        // Non-fatal: the scan itself can still use the inline key.
      }
    }
    return false;
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!hasKey) {
      setMode("photo");
      setError("Add your Gemini, OpenAI, or Anthropic key first (saved in Settings or entered below).");
      return;
    }
    setBusy(true);
    try {
      const { base64, mimeType } = await prepareReceiptAttachment(file);
      const savedInlineKey = await maybePersistInlineKey();
      const body = await requestJson<{ receipt: ParsedReceipt }>("/api/receipts/parse", {
        method: "POST",
        json: {
          mode: "image",
          imageBase64: base64,
          mimeType,
          translateEnglish: translateEnglishNames,
          ...(!savedInlineKey && !config?.configured && inlineKey.trim().length >= 8
            ? { provider: inlineProvider, apiKey: inlineKey.trim() }
            : {}),
        },
      });
      onParsed(body.receipt);
      setMode("closed");
      toast.success(
        body.receipt.discountTotal > 0
          ? `Scanned ${body.receipt.items.length} items (discounts/Pfand applied)`
          : `Scanned ${body.receipt.items.length} items from receipt`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not read that receipt photo.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
      if (cameraRef.current) cameraRef.current.value = "";
    }
  }

  async function handleText() {
    if (!text.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const savedInlineKey = useAiForText || translateEnglishNames ? await maybePersistInlineKey() : false;
      const body = await requestJson<{ receipt: ParsedReceipt }>("/api/receipts/parse", {
        method: "POST",
        json: {
          mode: "text",
          text,
          useAi: useAiForText && hasKey,
          translateEnglish: translateEnglishNames,
          ...((useAiForText || translateEnglishNames) && !savedInlineKey && !config?.configured && inlineKey.trim().length >= 8
            ? { provider: inlineProvider, apiKey: inlineKey.trim() }
            : {}),
        },
      });
      onParsed(body.receipt);
      setText("");
      setMode("closed");
      toast.success(
        body.receipt.discountTotal > 0
          ? `Imported ${body.receipt.items.length} items (discounts/Pfand applied)`
          : `Imported ${body.receipt.items.length} items from receipt`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not parse that receipt text.");
    } finally {
      setBusy(false);
    }
  }

  const handleFileRef = useRef(handleFile);
  useEffect(() => {
    handleFileRef.current = handleFile;
  });

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (event.defaultPrevented || busy) return;
      const root = rootRef.current;
      if (!root || root.getClientRects().length === 0) return;
      // Don't intercept if another modal/dialog is open above our container.
      const myDialog = root.closest("[role='dialog']");
      const openDialogs = document.querySelectorAll("[role='dialog']");
      if (openDialogs.length > 0 && myDialog !== openDialogs[openDialogs.length - 1]) return;
      const files = extractAttachmentFiles(event.clipboardData, { allowPdf: true, maxFiles: 1 });
      if (files.length === 0) return;
      event.preventDefault();
      void handleFileRef.current(files[0]);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [busy]);

  return (
    <div
      ref={rootRef}
      onDragOver={(event) => {
        if (!busy && extractAttachmentFiles(event.dataTransfer, { allowPdf: true, maxFiles: 1 }).length > 0) {
          event.preventDefault();
          setDragging(true);
        } else if (!busy && event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (busy) return;
        const files = extractAttachmentFiles(event.dataTransfer, { allowPdf: true, maxFiles: 1 });
        if (files[0]) {
          void handleFile(files[0]);
        } else if (event.dataTransfer.files.length > 0) {
          setError("Drop an image or PDF receipt.");
        }
      }}
      className={`flex flex-col gap-2.5 rounded-lg border border-dashed p-2.5 transition-colors ${
        dragging ? "border-brand bg-brand/5" : "border-border bg-card"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-xs font-medium text-muted-foreground">
            {dragging ? "Drop receipt screenshot or PDF here" : "Auto-fill from receipt"}
          </span>
          <span className="block text-[10px] text-muted-foreground">
            Drag &amp; drop or paste screenshot (⌘V)
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={fileRef}
            type="file"
            accept="image/*,application/pdf"
            className="sr-only"
            onChange={(event) => void handleFile(event.target.files?.[0])}
          />
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(event) => void handleFile(event.target.files?.[0])}
          />
          <Button
            type="button"
            variant={mode === "photo" ? "secondary" : "outline"}
            size="xs"
            disabled={busy}
            onClick={() => openImageSource("camera")}
          >
            {busy && mode !== "text" && mode !== "saved" ? <Loader2 className="size-3.5 animate-spin" /> : <Camera className="size-3.5" />}
            Take photo
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={busy}
            onClick={() => openImageSource("library")}
          >
            Choose file / PDF
          </Button>
          <Button
            type="button"
            variant={mode === "text" ? "secondary" : "outline"}
            size="xs"
            disabled={busy}
            onClick={() => {
              setError(null);
              setMode((current) => (current === "text" ? "closed" : "text"));
            }}
          >
            <FileText className="size-3.5" />
            Paste eBon / text
          </Button>
          {hasSavedReceipts ? (
            <Button
              type="button"
              variant={mode === "saved" ? "secondary" : "outline"}
              size="xs"
              disabled={busy}
              onClick={() => {
                setError(null);
                setMode((current) => (current === "saved" ? "closed" : "saved"));
              }}
            >
              <ReceiptText className="size-3.5" />
              From saved expense
            </Button>
          ) : null}
        </div>
      </div>

      {mode === "saved" && savedReceipts?.length && onSelectSavedReceipt ? (
        <div className="flex flex-col gap-2 border-t border-border pt-2 text-xs">
          {savedReceipts.length > 4 ? (
            <Input
              type="search"
              value={savedSearch}
              onChange={(event) => setSavedSearch(event.target.value)}
              placeholder="Search saved receipt by merchant or item…"
              className="h-8 bg-background text-xs"
            />
          ) : null}
          <div className="max-h-48 divide-y divide-border overflow-y-auto rounded-lg border border-border bg-background">
            {(() => {
              const query = savedSearch.trim().toLowerCase();
              const visible = query
                ? savedReceipts.filter((tx) => {
                    if (tx.merchant.toLowerCase().includes(query)) return true;
                    return tx.receiptData?.items.some(
                      (item) =>
                        item.description.toLowerCase().includes(query) ||
                        (item.englishDescription?.toLowerCase().includes(query) ?? false),
                    );
                  })
                : savedReceipts;
              if (visible.length === 0) {
                return <p className="px-3 py-3 text-center text-muted-foreground">No saved receipts match that search.</p>;
              }
              return visible.map((tx) => {
                const count = tx.receiptData?.items.length ?? 0;
                const alreadyLinked = linkedTransactionIds?.has(tx.id) ?? false;
                const displayAmount =
                  tx.foreignAmount != null && tx.currency !== fmt.currency
                    ? `${currencySymbol(tx.currency)}${tx.foreignAmount.toFixed(2)}`
                    : fmt.money(tx.amount);
                return (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => {
                      onSelectSavedReceipt(tx);
                      setSavedSearch("");
                      setMode("closed");
                    }}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-secondary/60"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate font-medium text-display">{tx.merchant}</span>
                        {alreadyLinked ? (
                          <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            Already split
                          </span>
                        ) : null}
                      </span>
                      <span className="deva mt-0.5 block text-[11px] text-muted-foreground">
                        {dates.entry(tx.date)} · {count} {count === 1 ? "item" : "items"}
                      </span>
                    </span>
                    <span className="figure shrink-0 font-medium text-display">{displayAmount}</span>
                  </button>
                );
              });
            })()}
          </div>
        </div>
      ) : null}

      {mode === "photo" || mode === "text" ? (
        <label
          className={`flex items-start gap-2.5 border-t border-border pt-2 text-xs text-muted-foreground ${!hasKey || busy ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}
        >
          <input
            type="checkbox"
            className="mt-0.5 size-4"
            checked={translateEnglishNames}
            disabled={!hasKey || busy}
            onChange={(event) => setTranslateEnglishNames(event.target.checked)}
          />
          <span>
            <span className="font-medium text-display">{t("Also translate item names to English")}</span>
            <span className="mt-0.5 block">{t("Optional. Saves the English names with this receipt for your grocery list.")}</span>
          </span>
        </label>
      ) : null}

      {mode === "photo" ? (
        <div className="flex flex-col gap-2 border-t border-border pt-2 text-xs">
          {config?.configured && config.provider ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">
                {config.accounts.filter((account) => account.enabled).length > 1
                  ? `Rotating across ${config.accounts.filter((account) => account.enabled).length} API accounts`
                  : `Using ${PROVIDER_META[config.provider].label} (${config.keyHint})`}
              </span>
              <div className="flex gap-1.5">
                <Button type="button" size="xs" disabled={busy} onClick={() => openImageSource("camera")}>
                  <Camera className="size-3.5" />
                  Take photo
                </Button>
                <Button type="button" variant="outline" size="xs" disabled={busy} onClick={() => openImageSource("library")}>
                  Choose file / PDF
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid gap-2">
              <p className="text-muted-foreground">
                Enter your API key once (stored encrypted in{" "}
                <Link href="/settings" className="text-interactive underline">
                  Settings
                </Link>
                ) to scan receipt photos:
              </p>
              <div className="flex flex-wrap gap-2">
                <Select items={PROVIDER_ITEMS} value={inlineProvider} onValueChange={(value) => value && setInlineProvider(value as ReceiptProvider)}>
                  <SelectTrigger size="sm" className="h-8 w-36 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(PROVIDER_META).map(([id, item]) => (
                      <SelectItem key={id} value={id}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  type="password"
                  placeholder={PROVIDER_META[inlineProvider].placeholder}
                  value={inlineKey}
                  onChange={(event) => setInlineKey(event.target.value)}
                  className="h-8 min-w-0 flex-1 text-xs"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <label className="flex cursor-pointer items-center gap-2 text-muted-foreground">
                  <input type="checkbox" className="size-4" checked={saveInlineKey} onChange={(event) => setSaveInlineKey(event.target.checked)} />
                  Save key to my account
                </label>
                <div className="flex gap-1.5">
                  <Button type="button" size="xs" disabled={busy || inlineKey.trim().length < 8} onClick={() => openImageSource("camera")}>
                    <Camera className="size-3.5" />
                    Take photo
                  </Button>
                  <Button type="button" variant="outline" size="xs" disabled={busy || inlineKey.trim().length < 8} onClick={() => openImageSource("library")}>
                    Choose file / PDF
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {mode === "text" ? (
        <div className="flex flex-col gap-2 border-t border-border pt-2">
          <Textarea
            rows={4}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={"REWE Markt\n29.11.2026\nHafermilch  1,99\nBananen  1,49\nSUMME EUR  3,48"}
            className="bg-background text-xs"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            {hasKey ? (
              <label className="flex cursor-pointer items-center gap-2 text-muted-foreground">
                <input type="checkbox" className="size-4" checked={useAiForText} onChange={(event) => setUseAiForText(event.target.checked)} />
                <Sparkles className="size-3" aria-hidden />
                Use AI parser
              </label>
            ) : (
              <span className="text-muted-foreground">Instant parser · no API key needed</span>
            )}
            <Button type="button" size="xs" disabled={busy || !text.trim()} onClick={() => void handleText()}>
              {busy ? "Parsing…" : "Extract items"}
            </Button>
          </div>
        </div>
      ) : null}

      {error ? <p className="text-xs font-medium text-destructive">{error}</p> : null}
    </div>
  );
}
