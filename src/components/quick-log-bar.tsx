"use client";

import { useState, useSyncExternalStore } from "react";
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
  { id: "mensa", label: "Mensa lunch", amount: 3.8, merchant: "Mensa Ehrenberg", category: "Food", note: "Mensa lunch" },
  { id: "thoska", label: "thoska top-up", amount: 20, merchant: "thoska Mensa", category: "Food", note: "thoska card top-up" },
  { id: "coffee", label: "Coffee / bakery", amount: 2.5, merchant: "Campus Bakery", category: "Food", note: "Quick coffee" },
  { id: "netto", label: "Netto quick run", amount: 8, merchant: "Netto", category: "Groceries", note: "Quick grocery run" },
];

const PRESET_EVENT = "khata:quick-presets";

let cachedRawPresets: string | null = null;
let cachedParsedPresets: QuickLogPreset[] = DEFAULT_PRESETS;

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

function getPresetsSnapshot(): QuickLogPreset[] {
  if (typeof window === "undefined") return DEFAULT_PRESETS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === cachedRawPresets) return cachedParsedPresets;
    cachedRawPresets = raw;
    if (!raw) {
      cachedParsedPresets = DEFAULT_PRESETS;
      return cachedParsedPresets;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      cachedParsedPresets = DEFAULT_PRESETS;
      return cachedParsedPresets;
    }
    cachedParsedPresets = parsed.filter(
      (item): item is QuickLogPreset =>
        Boolean(item) &&
        typeof item.id === "string" &&
        typeof item.label === "string" &&
        typeof item.amount === "number" &&
        item.amount > 0 &&
        typeof item.merchant === "string" &&
        typeof item.category === "string",
    );
    return cachedParsedPresets;
  } catch {
    return DEFAULT_PRESETS;
  }
}

function getPresetsServerSnapshot(): QuickLogPreset[] {
  return DEFAULT_PRESETS;
}

function writePresetsToStorage(next: QuickLogPreset[]) {
  try {
    const serialized = JSON.stringify(next);
    window.localStorage.setItem(STORAGE_KEY, serialized);
    cachedRawPresets = serialized;
    cachedParsedPresets = next;
    window.dispatchEvent(new Event(PRESET_EVENT));
  } catch {}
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
  }) => Promise<void>;
}) {
  const fmt = useMoneyFormat();
  const presets = useSyncExternalStore(subscribePresets, getPresetsSnapshot, getPresetsServerSnapshot);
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
    writePresetsToStorage(next);
  }

  function resolveCategory(preferred: string): string {
    const exact = expenseCategories.find((c) => c.name.toLowerCase() === preferred.toLowerCase());
    if (exact) return exact.name;
    const partial = expenseCategories.find((c) => c.name.toLowerCase().includes(preferred.toLowerCase()));
    if (partial) return partial.name;
    return expenseCategories[0]?.name ?? preferred;
  }

  function resolveAccount(preferred?: string): string {
    if (preferred && accounts.some((a) => a.name === preferred)) return preferred;
    return defaultAccount;
  }

  async function logPreset(preset: QuickLogPreset) {
    if (busyId) return;
    setBusyId(preset.id);
    try {
      await onQuickSave({
        date: today,
        type: "expense",
        amount: preset.amount,
        currency: fmt.currency,
        category: resolveCategory(preset.category),
        merchant: preset.merchant,
        account: resolveAccount(preset.account),
        note: preset.note ?? preset.label,
        source: "manual",
      });
      setJustLoggedId(preset.id);
      toast.success(`Logged ${preset.label} (${fmt.rawMoney(preset.amount)})`);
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
    persist([...presets, next]);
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
                title={`1-tap log ${preset.merchant} (${resolveCategory(preset.category)} · ${resolveAccount(preset.account)})`}
              >
                {isBusy ? (
                  <LoaderCircle className="size-3 animate-spin" />
                ) : isDone ? (
                  <Check className="size-3" />
                ) : null}
                <span>{preset.label}</span>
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
            placeholder="Label (e.g. Mensa)"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="h-8 text-xs"
          />
          <Input
            type="number"
            step="0.01"
            min="0.01"
            placeholder={`Amount (${fmt.currency})`}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="h-8 text-xs"
          />
          <Input
            placeholder="Merchant"
            value={merchant}
            onChange={(e) => setMerchant(e.target.value)}
            className="h-8 text-xs"
          />
          <Select value={category} onValueChange={(v) => { if (v) setCategory(v); }}>
            <SelectTrigger className="h-8 text-xs">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              {(expenseCategories.length > 0 ? expenseCategories.map((c) => c.name) : ["Food", "Groceries"]).map((name) => (
                <SelectItem key={name} value={name}>{name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={account} onValueChange={(v) => { if (v) setAccount(v); }}>
            <SelectTrigger className="h-8 text-xs">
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
              title="Reset to TU Ilmenau defaults"
              onClick={() => {
                persist(DEFAULT_PRESETS);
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
