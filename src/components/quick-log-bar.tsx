"use client";

import { useFrame } from "@/components/app-frame";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Check, LoaderCircle, Plus, RotateCcw, Trash2, Zap } from "lucide-react";
import { useMoneyFormat } from "@/components/use-money-format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/lib/status";
import type { AccountDto, CategoryDto } from "@/lib/types";
import { cn } from "cn";

export type QuickLogPreset = {
  id: string;
  label: string;
  amount: number;
  merchant: string;
  category: string;
  account?: string;
  note?: string;
};

const STORAGE_KEY = "khata.quick-presets.v1";

const DEFAULT_PRESETS: QuickLogPreset[] = [
  { id: "coffee", label: "Coffee", amount: 2.5, merchant: "Coffee", category: "Food" },
  { id: "lunch", label: "Lunch", amount: 8, merchant: "Lunch", category: "Food" },
];

const PRESET_EVENT = "khata:quick-presets";

function subscribePresets(listener: () => void) {
  if (typeof window === "undefined") return () => {};
  const onChange = () => listener();
  window.addEventListener("storage", onChange);
  window.addEventListener(PRESET_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(PRESET_EVENT, onChange);
  };
}

function readPresets(key: string) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

function parsePresets(raw: string | null): QuickLogPreset[] {
  if (!raw) return DEFAULT_PRESETS;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_PRESETS;
    return parsed.filter(
      (item): item is QuickLogPreset =>
        Boolean(item) &&
        typeof item.id === "string" &&
        typeof item.label === "string" &&
        typeof item.amount === "number" &&
        item.amount > 0 &&
        typeof item.merchant === "string" &&
        typeof item.category === "string",
    );

  } catch {
    return DEFAULT_PRESETS;
  }
}

function nextPresetId(label: string): string {
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 16) || "item";
  const rand = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID().slice(0, 8)
    : String(Math.floor(Math.random() * 1e8));
  return `custom-${slug}-${rand}`;
}

export function QuickLogBar({
  today,
  categories,
  accounts,
  onQuickSave,
  onUndo,
}: {
  today: string;
  categories: CategoryDto[];
  accounts: AccountDto[];
  onQuickSave: (input: {
    date: string;
    type: "expense";
    amount: number;
    currency: string;
    category: string;
    merchant: string;
    account: string;
    note: string;
    source: "manual";
  }) => Promise<string>;
  onUndo?: (id: string) => Promise<void>;
}) {
  const fmt = useMoneyFormat();
  const key = `${STORAGE_KEY}:${useFrame().user.id}:${fmt.currency}`;
  const raw = useSyncExternalStore(subscribePresets, () => readPresets(key), () => null);
  const presets = useMemo(() => parsePresets(raw), [raw]);
  const [latest, setLatest] = useState<{ id: string; label: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [justLoggedId, setJustLoggedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const expenseCategories = categories.filter((c) => c.kind === "expense");
  const defaultAccount = accounts[0]?.name ?? "Girokonto";

  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [merchant, setMerchant] = useState("");
  const [category, setCategory] = useState(expenseCategories[0]?.name ?? "Food");
  const [account, setAccount] = useState(defaultAccount);

  function persist(next: QuickLogPreset[]) {
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
      window.dispatchEvent(new Event(PRESET_EVENT));
      return true;
    } catch {
      toast.error("Browser storage is unavailable. Preset changes could not be saved.");
      return false;
    }
  }

  function resolveAccount(preferred?: string) {
    return accounts.find((item) => item.name === (preferred ?? defaultAccount))?.name;
  }

  async function undo() {
    if (!latest || !onUndo || busyId) return;
    setBusyId("undo");
    try {
      await onUndo(latest.id);
      setLatest(null);
      setJustLoggedId(null);
      toast.success("Entry removed");
    } catch {
      toast.error("Could not undo this entry. Check the ledger.");
    } finally { setBusyId(null); }
  }

  async function logPreset(preset: QuickLogPreset) {
    if (busyId) return;
    const target = resolveAccount(preset.account);
    if (!target || !expenseCategories.some((c) => c.name === preset.category)) {
      setEditing(true);
      toast.error("This choice is unavailable. Replace the preset with a current category and account.");
      return;
    }
    setBusyId(preset.id);
    try {
      const id = await onQuickSave({
        date: today,
        type: "expense",
        amount: preset.amount,
        currency: fmt.currency,
        category: preset.category,
        merchant: preset.merchant,
        account: target,
        note: preset.note ?? preset.label,
        source: "manual",
      });
      setLatest({ id, label: preset.label });
      setJustLoggedId(preset.id);
      toast.success(`Logged ${preset.label} (${fmt.money(preset.amount)})`);
      window.setTimeout(() => setJustLoggedId((curr) => (curr === preset.id ? null : curr)), 1400);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not log quick entry");
    } finally {
      setBusyId(null);
    }
  }

  function addPreset(e: React.FormEvent) {
    e.preventDefault();
    const numeric = Number(amount.replace(",", "."));
    const cleanLabel = label.trim();
    if (!cleanLabel || !Number.isFinite(numeric) || numeric <= 0) {
      toast.error("Enter a preset label and positive amount.");
      return;
    }
    const next: QuickLogPreset = {
      id: nextPresetId(cleanLabel),
      label: cleanLabel,
      amount: Math.round(numeric * 100) / 100,
      merchant: merchant.trim() || cleanLabel,
      category: category || "Food",
      account: account || defaultAccount,
      note: cleanLabel,
    };
    if (!persist([...presets, next])) return;
    setLabel("");
    setAmount("");
    setMerchant("");
    toast.success(`Added "${cleanLabel}" quick preset`);
  }

  return (
    <div className="rounded-2xl border border-border/90 bg-card/85 px-3.5 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 pr-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
          <Zap className="size-3.5 text-brand-tint" />
          Quick log
        </span>

        {presets.map((preset) => {
          const isBusy = busyId === preset.id;
          const isDone = justLoggedId === preset.id;
          return (
            <div key={preset.id} className="inline-flex items-center">
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={() => void logPreset(preset)}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-2.5 text-xs font-medium text-display transition-colors hover:border-brand/40 hover:bg-secondary disabled:opacity-60",
                  editing && "rounded-r-none border-r-0",
                  isDone && "border-credit/40 bg-credit/15 text-credit",
                )}
                title={`1-tap log ${preset.merchant} (${preset.category} · ${resolveAccount(preset.account)})`}
              >
                {isBusy ? (
                  <LoaderCircle className="size-3 animate-spin" />
                ) : isDone ? (
                  <Check className="size-3" />
                ) : null}
                <span>{preset.label} · {resolveAccount(preset.account) ?? "Choose account"}</span>
                <span className="figure text-[11px] text-muted-foreground">{fmt.money(preset.amount)}</span>
              </button>
              {editing ? (
                <button
                  type="button"
                  onClick={() => persist(presets.filter((p) => p.id !== preset.id))}
                  aria-label={`Remove preset ${preset.label}`}
                  className="inline-flex h-7 items-center rounded-r-full border border-border bg-destructive/10 px-1.5 text-destructive transition-colors hover:bg-destructive/20"
                >
                  <Trash2 className="size-3" />
                </button>
              ) : null}
            </div>
          );
        })}

        {latest && onUndo && <Button size="xs" variant="outline" disabled={Boolean(busyId)} onClick={() => void undo()}>Undo {latest.label}</Button>}
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="ml-auto h-7 gap-1 px-2 text-[11px] text-muted-foreground"
          onClick={() => setEditing((v) => !v)}
        >
          <Plus className="size-3" />
          {editing ? "Done" : "Customize"}
        </Button>
      </div>

      {editing ? (
        <form onSubmit={addPreset} className="mt-3 grid gap-2 border-t border-border/70 pt-3 sm:grid-cols-2 lg:grid-cols-6">
          <Input
            aria-label="Preset label" placeholder="Label (e.g. Lunch)"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="h-8 text-xs"
          />
          <Input
            type="number"
            step="0.01"
            min="0.01"
            aria-label="Amount" placeholder={`Amount (${fmt.currency})`}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="h-8 text-xs"
          />
          <Input
            aria-label="Merchant" placeholder="Merchant"
            value={merchant}
            onChange={(e) => setMerchant(e.target.value)}
            className="h-8 text-xs"
          />
          <Select value={category} onValueChange={(v) => { if (v) setCategory(v); }}>
            <SelectTrigger aria-label="Preset category" className="h-8 text-xs">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              {(expenseCategories.length > 0 ? expenseCategories.map((c) => c.name) : ["Food", "Groceries"]).map((name) => (
                <SelectItem key={name} value={name}>{name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={account} onValueChange={(v) => { if (v) setAccount(v); }}>
            <SelectTrigger aria-label="Preset account" className="h-8 text-xs">
              <SelectValue placeholder="Account" />
            </SelectTrigger>
            <SelectContent>
              {(accounts.length > 0 ? accounts.map((a) => a.name) : [defaultAccount]).map((name) => (
                <SelectItem key={name} value={name}>{name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex items-center gap-1.5">
            <Button type="submit" size="xs" className="h-8 flex-1 text-xs">
              Add
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="h-8 px-2"
              title="Reset quick presets"
              onClick={() => {
                if (!persist(DEFAULT_PRESETS)) return;
                toast.success("Reset quick presets to defaults");
              }}
            >
              <RotateCcw className="size-3" />
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
