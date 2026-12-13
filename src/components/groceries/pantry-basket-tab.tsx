"use client";

import { Camera, Check, Loader2, Plus, RefreshCw, ShoppingCart, Sparkles, Store, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useMoneyFormat } from "@/components/use-money-format";
import { requestJson } from "@/lib/api-client";
import {
  estimateBasketByStore,
  GROCERY_CATEGORIES,
  GROCERY_CATEGORY_LABELS,
  PANTRY_STATUSES,
  type GroceryCategory,
  type GroceryProduct,
  type PantryItem,
  type PantryStatus,
  type ShoppingBasketItem,
} from "@/lib/grocery";
import { extractAttachmentFiles, resizeReceiptImage } from "@/lib/image-resize";
import { toast } from "@/lib/status";
import type { TransactionDto } from "@/lib/types";
import { cn } from "cn";

type WorkspaceResponse = {
  pantry: PantryItem[];
  basket: ShoppingBasketItem[];
};

const STATUS_STYLE: Record<PantryStatus, string> = {
  stocked: "border-credit/25 bg-credit/10 text-credit",
  low: "border-warning/30 bg-warning/10 text-warning",
  out: "border-destructive/30 bg-destructive/10 text-destructive",
};

const PANTRY_STATUS_LABELS: Record<PantryStatus, string> = {
  stocked: "Stocked",
  low: "Running low",
  out: "Out of stock",
};

const NEXT_STATUS: Record<PantryStatus, PantryStatus> = {
  stocked: "low",
  low: "out",
  out: "stocked",
};

export function PantryBasketTab({
  pantry,
  basket,
  products,
  transactions,
  budgetRemaining,
  hasAiKey,
  onWorkspaceAction,
  onWorkspaceReplaced,
}: {
  pantry: PantryItem[];
  basket: ShoppingBasketItem[];
  products: GroceryProduct[];
  transactions: TransactionDto[];
  budgetRemaining: number | null;
  hasAiKey: boolean;
  onWorkspaceAction: (payload: unknown) => Promise<void>;
  onWorkspaceReplaced: (workspace: WorkspaceResponse) => void;
}) {
  const fmt = useMoneyFormat();
  const photoRef = useRef<HTMLInputElement | null>(null);

  const [basketName, setBasketName] = useState("");
  const [basketQty, setBasketQty] = useState("1");
  const [basketUnit, setBasketUnit] = useState("");

  const [pantryName, setPantryName] = useState("");
  const [pantryQty, setPantryQty] = useState("1");
  const [pantryStatus, setPantryStatus] = useState<PantryStatus>("stocked");
  const [pantryCategory, setPantryCategory] = useState<GroceryCategory>("daily_foods");

  const [aiNote, setAiNote] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [pantryDragging, setPantryDragging] = useState(false);
  const [busy, setBusy] = useState(false);

  const estimate = estimateBasketByStore(basket, products, fmt.currency);
  const uncheckedBasket = basket.filter((item) => !item.checked);
  const checkedBasket = basket.filter((item) => item.checked);
  const lowOrOutPantry = pantry.filter((item) => item.status === "low" || item.status === "out");
  const latestReceiptTx = [...transactions]
    .filter((tx) => tx.type === "expense" && Boolean(tx.receiptData?.items.length))
    .sort((a, b) => b.date.localeCompare(a.date))[0];

  async function addManualBasket(event: React.FormEvent) {
    event.preventDefault();
    if (!basketName.trim()) return;
    setBusy(true);
    try {
      const qty = Number(basketQty);
      const tempEstimate = estimateBasketByStore(
        [
          {
            id: "new",
            name: basketName.trim(),
            normalizedName: basketName.trim().toLowerCase(),
            quantity: Number.isFinite(qty) && qty > 0 ? qty : 1,
            unit: basketUnit.trim() || null,
            estimatedPrice: null,
            preferredStore: null,
            checked: false,
            source: "manual",
            note: "",
            updatedAt: "",
          },
        ],
        products,
        fmt.currency,
      );
      const match = tempEstimate.itemMatches.new;
      await onWorkspaceAction({
        action: "addBasket",
        items: [
          {
            name: basketName.trim(),
            quantity: Number.isFinite(qty) && qty > 0 ? qty : 1,
            unit: basketUnit.trim() || null,
            estimatedPrice: match?.estimatedUnitPrice ?? null,
            preferredStore: match?.cheapestStore ?? null,
            source: "manual",
          },
        ],
      });
      setBasketName("");
      setBasketQty("1");
      setBasketUnit("");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not add item to basket.");
    } finally {
      setBusy(false);
    }
  }

  async function addManualPantry(event: React.FormEvent) {
    event.preventDefault();
    if (!pantryName.trim()) return;
    setBusy(true);
    try {
      const qty = Number(pantryQty);
      await onWorkspaceAction({
        action: "upsertPantry",
        items: [
          {
            name: pantryName.trim(),
            quantity: Number.isFinite(qty) && qty > 0 ? qty : 1,
            status: pantryStatus,
            category: pantryCategory,
            source: "manual",
          },
        ],
      });
      setPantryName("");
      setPantryQty("1");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not update pantry.");
    } finally {
      setBusy(false);
    }
  }

  async function pullLowFromPantry() {
    if (lowOrOutPantry.length === 0) return;
    setBusy(true);
    try {
      const tempEstimate = estimateBasketByStore(
        lowOrOutPantry.map((item) => ({
          id: item.id,
          name: item.name,
          normalizedName: item.normalizedName,
          quantity: 1,
          unit: item.unit,
          estimatedPrice: null,
          preferredStore: null,
          checked: false,
          source: "pantry",
          note: "",
          updatedAt: "",
        })),
        products,
        fmt.currency,
      );
      await onWorkspaceAction({
        action: "addBasket",
        items: lowOrOutPantry.map((item) => ({
          name: item.name,
          quantity: 1,
          unit: item.unit,
          estimatedPrice: tempEstimate.itemMatches[item.id]?.estimatedUnitPrice ?? null,
          preferredStore: tempEstimate.itemMatches[item.id]?.cheapestStore ?? null,
          source: "pantry",
          note: item.status === "out" ? "Out in pantry" : "Running low",
        })),
      });
      toast.success(`Added ${lowOrOutPantry.length} low/out pantry items to your basket.`);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not add pantry items to basket.");
    } finally {
      setBusy(false);
    }
  }

  async function syncLatestReceiptToPantry() {
    if (!latestReceiptTx?.receiptData?.items.length) return;
    setBusy(true);
    try {
      await onWorkspaceAction({
        action: "upsertPantry",
        items: latestReceiptTx.receiptData.items
          .filter((item) => !/pfand|leergut/i.test(item.description))
          .map((item) => ({
            name: item.englishDescription ?? item.description,
            quantity: item.quantity ?? 1,
            unit: item.unit ?? null,
            status: "stocked" as const,
            source: "receipt" as const,
          })),
      });
      toast.success(`Stocked pantry from ${latestReceiptTx.merchant}.`);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not sync receipt to pantry.");
    } finally {
      setBusy(false);
    }
  }

  async function runAiPantry(file?: File) {
    if (!hasAiKey) {
      toast.error("Add an AI key in Settings → API & automation first.");
      return;
    }
    if (!file && !aiNote.trim()) return;
    setAiBusy(true);
    try {
      let imagePayload: { imageBase64: string; mimeType: "image/jpeg" | "image/png" | "image/webp" } | undefined;
      if (file) {
        const resized = await resizeReceiptImage(file);
        imagePayload = { imageBase64: resized.base64, mimeType: resized.mimeType };
      }
      const res = await requestJson<{
        interpreted: { pantryItems: unknown[]; basketSuggestions: unknown[] };
        workspace: WorkspaceResponse;
      }>("/api/groceries/pantry/interpret", {
        method: "POST",
        json: {
          ...(aiNote.trim() ? { text: aiNote.trim() } : {}),
          ...(imagePayload ?? {}),
          saveToWorkspace: true,
          addRestockToBasket: true,
        },
      });
      onWorkspaceReplaced(res.workspace);
      setAiNote("");
      toast.success(
        `Updated ${res.interpreted.pantryItems.length} pantry items${res.interpreted.basketSuggestions.length ? ` and added ${res.interpreted.basketSuggestions.length} restocks to basket` : ""}.`,
      );
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not interpret pantry.");
    } finally {
      setAiBusy(false);
      if (photoRef.current) photoRef.current.value = "";
    }
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card className="gap-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-display">
              <ShoppingCart className="size-4 text-brand-tint" />
              Pre-trip shopping basket
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Estimated from your past receipt prices before you head to the store.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {lowOrOutPantry.length > 0 ? (
              <Button type="button" variant="outline" size="xs" disabled={busy} onClick={() => void pullLowFromPantry()}>
                Pull {lowOrOutPantry.length} low/out
              </Button>
            ) : null}
            {checkedBasket.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={busy}
                onClick={() => void onWorkspaceAction({ action: "clearCheckedBasket" })}
              >
                Clear checked ({checkedBasket.length})
              </Button>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-secondary/40 p-3 text-xs sm:grid-cols-3">
          <div>
            <p className="text-[11px] text-muted-foreground">Estimated basket</p>
            <p className="figure mt-0.5 text-base font-semibold text-display">{fmt.money(estimate.estimatedTotal)}</p>
          </div>
          <div>
            <p className="text-[11px] text-muted-foreground">Best single store</p>
            <p className="mt-0.5 truncate font-semibold text-display">
              {estimate.bestSingleStore
                ? `${estimate.bestSingleStore.store} · ${fmt.money(estimate.bestSingleStore.total)}`
                : "Need price history"}
            </p>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <p className="text-[11px] text-muted-foreground">Potential savings</p>
            <p className="figure mt-0.5 font-semibold text-credit">
              {estimate.potentialSavings > 0.05 ? `Save ${fmt.money(estimate.potentialSavings)}` : "Optimal"}
            </p>
          </div>
        </div>

        {budgetRemaining != null && uncheckedBasket.length > 0 ? (
          <p className={cn("text-xs", budgetRemaining - estimate.estimatedTotal < 0 ? "text-negative font-medium" : "text-muted-foreground")}>
            {budgetRemaining - estimate.estimatedTotal >= 0
              ? `After this trip: ${fmt.money(budgetRemaining - estimate.estimatedTotal)} left in your monthly grocery budget.`
              : `This basket exceeds your remaining monthly budget by ${fmt.money(estimate.estimatedTotal - budgetRemaining)}.`}
          </p>
        ) : null}

        <form onSubmit={(e) => void addManualBasket(e)} className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_auto] gap-1.5">
          <Input
            value={basketName}
            onChange={(e) => setBasketName(e.target.value)}
            placeholder="Add item to buy (e.g. Oat milk)"
            className="h-9 text-xs"
          />
          <Input
            inputMode="decimal"
            value={basketQty}
            onChange={(e) => setBasketQty(e.target.value)}
            placeholder="Qty"
            aria-label="Basket quantity"
            className="figure h-9 text-right text-xs"
          />
          <Input
            value={basketUnit}
            onChange={(e) => setBasketUnit(e.target.value)}
            placeholder="unit"
            aria-label="Basket unit"
            className="h-9 text-xs"
          />
          <Button type="submit" size="sm" className="h-9" disabled={busy || !basketName.trim()}>
            <Plus className="size-3.5" />
          </Button>
        </form>

        {basket.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            Your shopping basket is empty. Add items above, pull low items from your pantry, or tap + Basket on any tracked grocery item.
          </p>
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border">
            {[...uncheckedBasket, ...checkedBasket].map((item) => {
              const match = estimate.itemMatches[item.id];
              const estLine = match?.estimatedLineTotal ?? (item.estimatedPrice != null ? item.estimatedPrice * item.quantity : null);
              const storeHint = match?.cheapestStore ?? item.preferredStore;
              return (
                <div key={item.id} className={cn("flex items-center gap-2.5 px-3 py-2 text-xs", item.checked && "opacity-55")}>
                  <button
                    type="button"
                    aria-label={item.checked ? `Uncheck ${item.name}` : `Check ${item.name}`}
                    onClick={() => void onWorkspaceAction({ action: "updateBasket", id: item.id, checked: !item.checked })}
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded border transition-colors",
                      item.checked ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background hover:border-muted-foreground",
                    )}
                  >
                    {item.checked ? <Check className="size-3.5" /> : null}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className={cn("truncate font-medium text-display", item.checked && "line-through")}>
                      {item.name}
                      {item.quantity !== 1 || item.unit ? (
                        <span className="ml-1.5 font-normal text-muted-foreground">
                          ({item.quantity}{item.unit ? ` ${item.unit}` : ""})
                        </span>
                      ) : null}
                    </p>
                    {storeHint || item.note ? (
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        {storeHint ? (
                          <span className="inline-flex items-center gap-1">
                            <Store className="size-3" /> Best: {storeHint}
                          </span>
                        ) : null}
                        {item.note ? <span>· {item.note}</span> : null}
                      </p>
                    ) : null}
                  </div>
                  {estLine != null ? (
                    <span className="figure shrink-0 font-medium text-display">~{fmt.money(estLine)}</span>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Remove ${item.name}`}
                    onClick={() => void onWorkspaceAction({ action: "deleteBasket", id: item.id })}
                  >
                    <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card className="gap-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-display">Home pantry &amp; fridge</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Track what you have at home. Tap a status badge to cycle Stocked → Low → Out.
            </p>
          </div>
          {latestReceiptTx ? (
            <Button type="button" variant="outline" size="xs" disabled={busy} onClick={() => void syncLatestReceiptToPantry()}>
              <RefreshCw className="size-3" />
              Stock from {latestReceiptTx.merchant}
            </Button>
          ) : null}
        </div>

        <div
          onDragOver={(event) => {
            if (!hasAiKey || aiBusy) return;
            event.preventDefault();
            setPantryDragging(true);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setPantryDragging(false);
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            setPantryDragging(false);
            if (!hasAiKey || aiBusy) return;
            const files = extractAttachmentFiles(event.dataTransfer, { allowPdf: false, maxFiles: 1 });
            if (files[0]) void runAiPantry(files[0]);
          }}
          onPaste={(event) => {
            if (!hasAiKey || aiBusy) return;
            const files = extractAttachmentFiles(event.clipboardData, { allowPdf: false, maxFiles: 1 });
            if (files.length === 0) return;
            event.preventDefault();
            void runAiPantry(files[0]);
          }}
          className={cn(
            "rounded-xl border border-dashed p-3 transition-colors",
            pantryDragging ? "border-brand bg-brand/5" : "border-border bg-secondary/40",
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-display">
              <Sparkles className="size-3.5 text-brand-tint" />
              {pantryDragging ? "Drop photo to scan pantry" : "AI pantry interpreter (type, drop or paste photo)"}
            </span>
            <input
              ref={photoRef}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void runAiPantry(file);
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={!hasAiKey || aiBusy}
              onClick={() => photoRef.current?.click()}
            >
              <Camera className="size-3.5" />
              Scan fridge / shelf
            </Button>
          </div>
          <Textarea
            rows={2}
            value={aiNote}
            onChange={(e) => setAiNote(e.target.value)}
            placeholder='e.g. "2 oat milk, half loaf bread, almost out of eggs, no coffee left"'
            className="mt-2 bg-background text-xs"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            {!hasAiKey ? (
              <span className="text-[11px] text-muted-foreground">
                Needs an AI key in{" "}
                <Link href="/settings" className="font-medium text-interactive underline underline-offset-2">
                  Settings
                </Link>
                .
              </span>
            ) : (
              <span className="text-[11px] text-muted-foreground">Auto-adds low/out items to your basket.</span>
            )}
            <Button type="button" size="xs" disabled={!hasAiKey || aiBusy || !aiNote.trim()} onClick={() => void runAiPantry()}>
              {aiBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
              {aiBusy ? "Updating…" : "Interpret & sync"}
            </Button>
          </div>
        </div>

        <form onSubmit={(e) => void addManualPantry(e)} className="grid grid-cols-2 gap-1.5 sm:grid-cols-[minmax(0,1fr)_4rem_6.5rem_7rem_auto]">
          <Input
            value={pantryName}
            onChange={(e) => setPantryName(e.target.value)}
            placeholder="Add pantry item"
            className="col-span-2 h-9 text-xs sm:col-span-1"
          />
          <Input
            inputMode="decimal"
            value={pantryQty}
            onChange={(e) => setPantryQty(e.target.value)}
            aria-label="Pantry quantity"
            className="figure h-9 text-right text-xs"
          />
          <Select items={PANTRY_STATUS_LABELS} value={pantryStatus} onValueChange={(v) => v && setPantryStatus(v as PantryStatus)}>
            <SelectTrigger size="sm" className="h-9 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PANTRY_STATUSES.map((st) => (
                <SelectItem key={st} value={st}>
                  {PANTRY_STATUS_LABELS[st]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select items={GROCERY_CATEGORY_LABELS} value={pantryCategory} onValueChange={(v) => v && setPantryCategory(v as GroceryCategory)}>
            <SelectTrigger size="sm" className="h-9 text-xs">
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
          <Button type="submit" size="sm" className="h-9" disabled={busy || !pantryName.trim()}>
            <Plus className="size-3.5" />
          </Button>
        </form>

        {pantry.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            No pantry items recorded yet. Type what you have at home, scan your fridge, or sync from your latest receipt.
          </p>
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border">
            {pantry.map((item) => (
              <div key={item.id} className="flex items-center gap-2.5 px-3 py-2 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    void onWorkspaceAction({
                      action: "updatePantry",
                      id: item.id,
                      status: NEXT_STATUS[item.status],
                    })
                  }
                  title="Click to cycle status"
                >
                  <Badge variant="outline" className={cn("h-5 px-2 text-[10px]", STATUS_STYLE[item.status])}>
                    {PANTRY_STATUS_LABELS[item.status]}
                  </Badge>
                </button>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-display">
                    {item.name}
                    {item.quantity !== 1 || item.unit ? (
                      <span className="ml-1.5 font-normal text-muted-foreground">
                        · {item.quantity}{item.unit ? ` ${item.unit}` : ""}
                      </span>
                    ) : null}
                  </p>
                  <p className="text-[10px] text-muted-foreground">{GROCERY_CATEGORY_LABELS[item.category]}</p>
                </div>
                {item.status !== "stocked" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() =>
                      void onWorkspaceAction({
                        action: "addBasket",
                        items: [{ name: item.name, quantity: 1, unit: item.unit, source: "pantry" }],
                      })
                    }
                  >
                    + Basket
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove ${item.name}`}
                  onClick={() => void onWorkspaceAction({ action: "deletePantry", id: item.id })}
                >
                  <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
