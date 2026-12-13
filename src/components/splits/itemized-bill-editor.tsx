"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { ReceiptScanPanel } from "@/components/splits/receipt-scan-panel";
import type { ParsedReceipt } from "@/lib/receipt-parser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ShareBook } from "@/db/shares";
import { useMoneyFormat } from "@/components/use-money-format";
import { cleanDecimalInput } from "@/lib/format";
import { buildTaxTipItem, summarizeExpenseItems, type ExpenseItem } from "@/lib/itemized-split";
import { buildSplits, fromPaisa, ShareInputError, toPaisa } from "@/lib/split";
import type { TransactionReceiptData } from "@/lib/receipt-parser";
import type { TransactionDto } from "@/lib/types";

export type DraftItemRow = {
  id: string;
  description: string;
  amount: string;
  quantity: string;
  unit: string;
  share: boolean;
  splitMode: "equal" | "exact" | "shares" | "percent" | "quantity";
  participants: { personId: string; included: boolean; amount: string; weight: string }[];
};

const ITEM_MODES: { id: DraftItemRow["splitMode"]; label: string }[] = [
  { id: "equal", label: "Equal" },
  { id: "exact", label: "Exact" },
  { id: "shares", label: "Shares" },
  { id: "percent", label: "Percent" },
  { id: "quantity", label: "By quantity" },
];

const ITEM_MODE_LABELS = Object.fromEntries(ITEM_MODES.map((m) => [m.id, m.label]));
const TAX_TIP_MODE_LABELS = { proportional: "Proportional", equal: "Equal" };

function parseQuantityInput(value: string): number {
  const raw = value.trim().replace(/\s/g, "");
  const lastComma = raw.lastIndexOf(",");
  const lastDot = raw.lastIndexOf(".");
  const normalized = lastComma >= 0 && lastDot >= 0
    ? lastComma > lastDot
      ? raw.replace(/\./g, "").replace(",", ".")
      : raw.replace(/,/g, "")
    : raw.replace(",", ".");
  return Number(normalized);
}

export function emptyItemRow(people: ShareBook["people"], defaultMemberIds?: string[]): DraftItemRow {
  return {
    id: crypto.randomUUID(),
    description: "",
    amount: "",
    quantity: "1",
    unit: "",
    share: true,
    splitMode: "equal",
    participants: people.map((person) => ({
      personId: person.id,
      included: defaultMemberIds ? defaultMemberIds.includes(person.id) : person.isSelf,
      amount: "",
      weight: "1",
    })),
  };
}

export function itemRowsFromExisting(items: ExpenseItem[], people: ShareBook["people"]): { rows: DraftItemRow[]; taxTipAmount: string; taxTipMode: "proportional" | "equal" } {
  const taxTip = items.find((item) => item.description.toLowerCase() === "tax & tip");
  const mainItems = taxTip && items.length > 1 ? items.filter((item) => item !== taxTip) : items;
  return {
    rows: mainItems.map((item) => ({
      id: crypto.randomUUID(),
      description: item.description,
      amount: String(item.amount),
      quantity: String(item.quantity ?? 1),
      unit: item.unit ?? "",
      share: true,
      splitMode: item.splitMode === "adjust" ? "exact" : item.splitMode,
      participants: people.map((person) => {
        const split = item.splits.find((share) => share.personId === person.id);
        return {
          personId: person.id,
          included: Boolean(split),
          amount: split ? String(split.amount) : "",
          weight: split?.weight != null ? String(split.weight) : "1",
        };
      }),
    })),
    taxTipAmount: taxTip ? String(taxTip.amount) : "",
    taxTipMode: taxTip?.splitMode === "equal" ? "equal" : "proportional",
  };
}

export function itemRowsFromReceiptData(
  data: TransactionReceiptData,
  people: ShareBook["people"],
  defaultMemberIds?: string[],
): DraftItemRow[] {
  return data.items.map((item) => ({
    id: crypto.randomUUID(),
    description: item.description,
    amount: String(item.amount),
    quantity: String(item.quantity ?? 1),
    unit: item.unit ?? "",
    share: true,
    splitMode: "equal",
    participants: people.map((person) => ({
      personId: person.id,
      included: defaultMemberIds ? defaultMemberIds.includes(person.id) : person.isSelf,
      amount: "",
      weight: "1",
    })),
  }));
}

export function compileDraftItems(
  rows: DraftItemRow[],
  taxTipAmount: string,
  taxTipMode: "proportional" | "equal",
  fxRate: number | null,
  allowedPersonIds?: ReadonlySet<string>,
): { items: ExpenseItem[]; totalTyped: number; totalBase: number; splits: { personId: string; amount: number }[]; error: string | null } {
  const items: ExpenseItem[] = [];
  let totalTypedPaisa = 0;
  const selectedRows = rows.filter((row) => row.share);
  if (selectedRows.length === 0) {
    return { items: [], totalTyped: 0, totalBase: 0, splits: [], error: "Choose at least one item to split." };
  }
  const allSubtotalPaisa = rows.reduce((sum, row) => {
    const amount = Number(row.amount);
    return sum + (Number.isFinite(amount) && amount > 0 ? toPaisa(amount) : 0);
  }, 0);
  const selectedSubtotalPaisa = selectedRows.reduce((sum, row) => {
    const amount = Number(row.amount);
    return sum + (Number.isFinite(amount) && amount > 0 ? toPaisa(amount) : 0);
  }, 0);

  for (const row of selectedRows) {
    const desc = row.description.trim();
    const typedAmt = Number(row.amount);
    const quantity = parseQuantityInput(row.quantity);
    if (!desc) return { items: [], totalTyped: 0, totalBase: 0, splits: [], error: "Name every receipt item." };
    if (!Number.isFinite(typedAmt) || typedAmt <= 0) {
      return { items: [], totalTyped: 0, totalBase: 0, splits: [], error: `Enter an amount for "${desc}".` };
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return { items: [], totalTyped: 0, totalBase: 0, splits: [], error: `Enter a quantity for "${desc}".` };
    }
    const baseAmt = fxRate != null ? fromPaisa(Math.round(typedAmt * fxRate * 100)) : fromPaisa(toPaisa(typedAmt));
    const included = row.participants.filter(
      (participant) => participant.included && (!allowedPersonIds || allowedPersonIds.has(participant.personId)),
    );
    if (included.length === 0) {
      return { items: [], totalTyped: 0, totalBase: 0, splits: [], error: `Pick at least one person for "${desc}".` };
    }
    try {
      if (row.splitMode === "quantity") {
        const assignedValues = included.map((participant) => parseQuantityInput(participant.weight));
        const assignedQuantity = assignedValues.reduce((sum, value) => sum + value, 0);
        if (included.some((participant, index) => participant.weight.trim() === "" || !Number.isFinite(assignedValues[index]) || assignedValues[index]! < 0)) {
          return { items: [], totalTyped: 0, totalBase: 0, splits: [], error: `Enter a valid assigned quantity for everyone splitting "${desc}".` };
        }
        if (Math.abs(assignedQuantity - quantity) > Math.max(0.000001, quantity * 0.000001)) {
          return { items: [], totalTyped: 0, totalBase: 0, splits: [], error: `Assigned quantities for "${desc}" must add up to ${quantity}${row.unit.trim() ? ` ${row.unit.trim()}` : ""}.` };
        }
      }
      let built;
      if (row.splitMode === "exact" && fxRate != null) {
        // Validate exact amounts in the receipt currency first, then distribute into base currency
        // without +/-1 paisa rounding drift failing server validation.
        const typedShares = buildSplits({
          mode: "exact",
          total: fromPaisa(toPaisa(typedAmt)),
          paidById: included[0]!.personId,
          participants: included.map((participant) => ({
            personId: participant.personId,
            amount: participant.amount === "" ? undefined : Number(participant.amount),
          })),
        });
        const scaled = buildSplits({
          mode: "shares",
          total: baseAmt,
          paidById: included[0]!.personId,
          participants: typedShares.map((share) => ({ personId: share.personId, weight: share.amount })),
        });
        built = scaled.map((share) => ({ ...share, weight: null }));
      } else {
        built = buildSplits({
          mode: row.splitMode,
          total: baseAmt,
          paidById: included[0]!.personId,
          participants: included.map((participant) => ({
            personId: participant.personId,
            amount: participant.amount === "" ? undefined : Number(participant.amount),
            weight: participant.weight === "" ? undefined : row.splitMode === "quantity" ? parseQuantityInput(participant.weight) : Number(participant.weight),
          })),
        });
      }
      items.push({ description: desc, amount: baseAmt, quantity, unit: row.unit.trim() || null, splitMode: row.splitMode, splits: built });
      totalTypedPaisa += toPaisa(typedAmt);
    } catch (caught) {
      return {
        items: [],
        totalTyped: 0,
        totalBase: 0,
        splits: [],
        error: caught instanceof ShareInputError ? `${desc}: ${caught.message}` : `Check shares for "${desc}".`,
      };
    }
  }

  const taxTyped = Number(taxTipAmount);
  if (taxTipAmount.trim() && Number.isFinite(taxTyped) && taxTyped > 0) {
    const baseSummary = summarizeExpenseItems(items);
    const taxPaisa = toPaisa(taxTyped);
    const sharedTaxPaisa = allSubtotalPaisa > 0
      ? Math.round((taxPaisa * selectedSubtotalPaisa) / allSubtotalPaisa)
      : taxPaisa;
    const taxBase = fxRate != null ? fromPaisa(Math.round(sharedTaxPaisa * fxRate)) : fromPaisa(sharedTaxPaisa);
    const taxItem = buildTaxTipItem("Tax & tip", taxBase, baseSummary.splits, taxTipMode);
    if (taxItem) {
      items.push(taxItem);
      totalTypedPaisa += sharedTaxPaisa;
    }
  }

  const summary = summarizeExpenseItems(items);
  return {
    items,
    totalTyped: fromPaisa(totalTypedPaisa),
    totalBase: summary.total,
    splits: summary.splits,
    error: null,
  };
}

export function ItemizedBillEditor({
  people,
  rows,
  taxTipAmount,
  taxTipMode,
  fxRate,
  onChangeRows,
  onChangeTaxTipAmount,
  onChangeTaxTipMode,
  onAddRow,
  onScanParsed,
  savedReceipts,
  linkedTransactionIds,
  defaultScanMode,
  onSelectSavedReceipt,
}: {
  people: ShareBook["people"];
  rows: DraftItemRow[];
  taxTipAmount: string;
  taxTipMode: "proportional" | "equal";
  fxRate: number | null;
  onChangeRows: (next: DraftItemRow[]) => void;
  onChangeTaxTipAmount: (next: string) => void;
  onChangeTaxTipMode: (next: "proportional" | "equal") => void;
  onAddRow: () => void;
  onScanParsed?: (receipt: ParsedReceipt) => void;
  savedReceipts?: TransactionDto[];
  linkedTransactionIds?: ReadonlySet<string>;
  defaultScanMode?: "closed" | "saved";
  onSelectSavedReceipt?: (transaction: TransactionDto) => void;
}) {
  const fmt = useMoneyFormat();
  const [expandedId, setExpandedId] = useState<string | null>(rows[0]?.id ?? null);
  const visibleIds = new Set(people.map((person) => person.id));
  const compiled = compileDraftItems(rows, taxTipAmount, taxTipMode, fxRate, visibleIds);

  function updateRow(id: string, patch: Partial<DraftItemRow>) {
    onChangeRows(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-secondary/40 p-3">
      {onScanParsed ? (
        <ReceiptScanPanel
          onParsed={onScanParsed}
          savedReceipts={savedReceipts}
          linkedTransactionIds={linkedTransactionIds}
          defaultMode={defaultScanMode}
          onSelectSavedReceipt={onSelectSavedReceipt}
        />
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-display">Receipt line items</span>
        <Button type="button" variant="outline" size="xs" onClick={onAddRow}>
          <Plus className="size-3.5" />
          Add item
        </Button>
      </div>
      <p className="-mt-2 text-[11px] text-muted-foreground">Add items manually if a receipt line is missing. Choose what to split; tax and tip are apportioned to selected items.</p>

      <div className="flex flex-col gap-2">
        {rows.map((row, idx) => {
          const visibleParticipants = row.participants.filter((participant) => visibleIds.has(participant.personId));
          const pickedCount = visibleParticipants.filter((participant) => participant.included).length;
          const assignedQuantity = visibleParticipants
            .filter((participant) => participant.included)
            .reduce((sum, participant) => {
              const value = parseQuantityInput(participant.weight);
              return sum + (Number.isFinite(value) ? value : 0);
            }, 0);
          const expanded = expandedId === row.id || rows.length === 1;
          return (
            <div key={row.id} className={`rounded-lg border border-border bg-card p-2.5 ${row.share ? "" : "opacity-65"}`}>
              <div className="flex items-center gap-2">
                <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={row.share}
                    onChange={(event) => updateRow(row.id, { share: event.target.checked })}
                  />
                  Split
                </label>
                <Input
                  aria-label={`Item ${idx + 1} name`}
                  placeholder={`Item ${idx + 1} (e.g. Pasta)`}
                  value={row.description}
                  onChange={(event) => updateRow(row.id, { description: event.target.value })}
                  className="h-9 min-w-0 flex-1 text-sm"
                />
                <Input
                  aria-label={`Item ${idx + 1} amount`}
                  inputMode="decimal"
                  placeholder="0"
                  value={row.amount}
                  onChange={(event) => updateRow(row.id, { amount: cleanDecimalInput(event.target.value, fmt.locale) })}
                  className="figure h-9 w-24 shrink-0 text-right text-sm"
                />
                {rows.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Remove item"
                    className="size-8 shrink-0 text-muted-foreground hover:text-destructive"
                    onClick={() => onChangeRows(rows.filter((item) => item.id !== row.id))}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                ) : null}
              </div>

              {row.quantity !== "1" || row.unit ? (
                <p className="mt-1 pl-11 text-[10px] text-muted-foreground">
                  Quantity: {row.quantity}{row.unit ? ` ${row.unit}` : ""}
                </p>
              ) : null}

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1">
                  {visibleParticipants.map((participant) => {
                    const person = people.find((item) => item.id === participant.personId);
                    const label = person?.isSelf ? "You" : (person?.name.split(" ")[0] ?? "?");
                    return (
                      <button
                        key={participant.personId}
                        type="button"
                        aria-pressed={participant.included}
                        onClick={() =>
                          updateRow(row.id, {
                            participants: row.participants.map((item) =>
                              item.personId === participant.personId ? { ...item, included: !item.included } : item,
                            ),
                          })
                        }
                        className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                          participant.included
                            ? "border-primary/40 bg-accent text-accent-foreground"
                            : "border-border bg-secondary/60 text-muted-foreground"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">
                    {row.splitMode === "quantity" ? `${assignedQuantity} / ${row.quantity || 0} ${row.unit || "qty"}` : `${pickedCount} on item`}
                  </span>
                  <button
                    type="button"
                    className="text-[11px] font-medium text-interactive hover:underline"
                    onClick={() => setExpandedId(expanded ? null : row.id)}
                  >
                    {row.splitMode === "equal" ? (expanded ? "Hide mode" : "Custom split") : row.splitMode}
                  </button>
                </div>
              </div>

              {expanded ? (
                <div className="mt-2 border-t border-border pt-2">
                  <div className="mb-2 grid grid-cols-[1fr_1fr] gap-2">
                    <label className="flex flex-col gap-1 text-[10px] text-muted-foreground">
                      Quantity
                      <Input
                        aria-label={`Item ${idx + 1} quantity`}
                        inputMode="decimal"
                        value={row.quantity}
                        onChange={(event) => updateRow(row.id, { quantity: cleanDecimalInput(event.target.value, fmt.locale) })}
                        className="h-7 text-xs"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-[10px] text-muted-foreground">
                      Unit
                      <Input
                        aria-label={`Item ${idx + 1} unit`}
                        placeholder="pcs, kg, l"
                        value={row.unit}
                        onChange={(event) => updateRow(row.id, { unit: event.target.value.slice(0, 20) })}
                        className="h-7 text-xs"
                      />
                    </label>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-muted-foreground">Split this item</span>
                    <Select
                      items={ITEM_MODE_LABELS}
                      value={row.splitMode}
                      onValueChange={(value) => value && updateRow(row.id, { splitMode: value as DraftItemRow["splitMode"] })}
                    >
                      <SelectTrigger size="sm" className="h-7 w-28 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ITEM_MODES.map((mode) => (
                          <SelectItem key={mode.id} value={mode.id}>
                            {mode.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {row.splitMode !== "equal" ? (
                    <div className="mt-2 grid gap-1.5">
                      {row.splitMode === "quantity" ? (
                        <p className="text-[10px] text-muted-foreground">
                          Assign how much each person takes. Fractional quantities work, such as 1.5 kg each from 3 kg.
                        </p>
                      ) : null}
                      {visibleParticipants
                        .filter((participant) => participant.included)
                        .map((participant) => {
                          const person = people.find((item) => item.id === participant.personId);
                          const name = person?.isSelf ? "You" : (person?.name ?? "Someone");
                          return (
                            <div key={participant.personId} className="flex items-center justify-between gap-2 text-xs">
                              <span className="truncate text-foreground">{name}</span>
                              <Input
                                inputMode="decimal"
                                placeholder={row.splitMode === "exact" || row.splitMode === "quantity" ? "0" : "1"}
                                value={row.splitMode === "exact" ? participant.amount : participant.weight}
                                aria-label={row.splitMode === "quantity" ? `${person?.name ?? "Person"} assigned quantity of ${row.description}` : undefined}
                                onChange={(event) => {
                                  const val = cleanDecimalInput(event.target.value, fmt.locale);
                                  updateRow(row.id, {
                                    participants: row.participants.map((item) =>
                                      item.personId === participant.personId
                                        ? row.splitMode === "exact"
                                          ? { ...item, amount: val }
                                          : { ...item, weight: val }
                                        : item,
                                    ),
                                  });
                                }}
                                className="figure h-7 w-24 text-right text-xs"
                              />
                              {row.splitMode === "quantity" ? <span className="text-[10px] text-muted-foreground">{row.unit || "qty"}</span> : null}
                            </div>
                          );
                        })}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-display">Tax & tip</span>
          <Select items={TAX_TIP_MODE_LABELS} value={taxTipMode} onValueChange={(value) => value && onChangeTaxTipMode(value as "proportional" | "equal")}>
            <SelectTrigger size="sm" className="h-7 w-28 text-[11px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="proportional">Proportional</SelectItem>
              <SelectItem value="equal">Equal</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Input
          aria-label="Tax and tip"
          inputMode="decimal"
          placeholder="0"
          value={taxTipAmount}
          onChange={(event) => onChangeTaxTipAmount(cleanDecimalInput(event.target.value, fmt.locale))}
          className="figure h-8 w-24 text-right text-sm"
        />
      </div>

      {compiled.error ? (
        <p className="text-xs font-medium text-warning">{compiled.error}</p>
      ) : (
        <div className="rounded-lg bg-card px-3 py-2 text-xs">
          <div className="flex items-center justify-between font-semibold text-display">
            <span>Amount to split</span>
            <span className="figure">{fmt.money(compiled.totalBase)}</span>
          </div>
          <p className="mt-1 text-muted-foreground">
            {compiled.splits
              .filter((share) => share.amount > 0)
              .map((share) => {
                const person = people.find((item) => item.id === share.personId);
                return `${person?.isSelf ? "You" : (person?.name ?? "Someone")} ${fmt.money(share.amount)}`;
              })
              .join(" · ")}
          </p>
        </div>
      )}
    </div>
  );
}
