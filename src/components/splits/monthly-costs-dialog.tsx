"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { DatePicker } from "@/components/date-picker";
import { useKhata } from "@/components/khata-provider";
import { useDateStyle } from "@/components/use-date-style";
import { useMoneyFormat } from "@/components/use-money-format";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { PersonDto } from "@/db/shares/types";
import { COST_TEMPLATES, costTemplateFor, linesFor, type CostLine, type CostTemplateId } from "@/lib/cost-templates";
import { currencySymbol } from "@/lib/constants";
import { formatMonthYear } from "@/lib/format";
import { roundMoney } from "@/lib/money";
import { toast } from "@/lib/status";
import { cn } from "cn";

type Cost = CostLine;

type Saved = { costs: Cost[]; paidById: string };

const storageKey = (groupId: string, selfId: string) => `khata.monthly-costs.${selfId}.${groupId}`;

function load(groupId: string, groupName: string, fallbackPayer: string): Saved {
  try {
    const raw = window.localStorage.getItem(storageKey(groupId, fallbackPayer));
    if (raw) {
      const saved = JSON.parse(raw) as Saved;
      if (Array.isArray(saved.costs) && saved.costs.length > 0) return saved;
    }
  } catch {
    // Unreadable storage falls back to the list chosen for this group.
  }
  return { costs: linesFor(costTemplateFor(fallbackPayer, groupName) ?? "blank"), paidById: fallbackPayer };
}

/**
 * Adds a month of fixed shared-flat costs in one go, each split equally between every member.
 * The amounts are remembered per group in this browser, so next month is one click.
 */
export function MonthlyCostsDialog({
  open,
  onOpenChange,
  groupId,
  groupName,
  members,
  selfId,
  today,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId: string;
  groupName: string;
  members: PersonDto[];
  selfId: string;
  today: string;
}) {
  const { shares } = useKhata();
  const fmt = useMoneyFormat();
  const { style } = useDateStyle();
  const [costs, setCosts] = useState<Cost[]>(() => linesFor("blank"));
  const [template, setTemplate] = useState<CostTemplateId>("blank");
  const [paidById, setPaidById] = useState(selfId);
  const [date, setDate] = useState(today);
  const [pending, setPending] = useState(false);
  const [session, setSession] = useState(false);

  if (open !== session) {
    setSession(open);
    if (open) {
      const saved = load(groupId, groupName, selfId);
      setTemplate(costTemplateFor(selfId, groupName) ?? "blank");
      setCosts(saved.costs);
      setPaidById(members.some((member) => member.id === saved.paidById) ? saved.paidById : selfId);
      setDate(today);
    }
  }

  const chosen = costs.filter((cost) => cost.on && Number(cost.amount) > 0 && cost.name.trim());
  const total = roundMoney(chosen.reduce((sum, cost) => sum + Number(cost.amount), 0));
  const perPerson = members.length ? roundMoney(total / members.length) : 0;
  const symbol = currencySymbol(fmt.currency).trim();
  const month = formatMonthYear(date, style);

  function update(index: number, patch: Partial<Cost>) {
    setCosts((current) => current.map((cost, i) => (i === index ? { ...cost, ...patch } : cost)));
  }

  async function submit() {
    setPending(true);
    try {
      for (const cost of chosen) {
        await shares.saveExpense({
          description: `${cost.name.trim()} ${month}`,
          date,
          amount: Number(cost.amount),
          paidById,
          groupId,
          splitMode: "equal",
          category: cost.category,
          note: "",
          participants: members.map((member) => ({ personId: member.id })),
        });
      }
      try {
        window.localStorage.setItem(storageKey(groupId, selfId), JSON.stringify({ costs, paidById } satisfies Saved));
      } catch {
        // Not remembering is fine; the expenses are saved.
      }
      toast.success(`${chosen.length} monthly ${chosen.length === 1 ? "cost" : "costs"} added to ${groupName}`);
      onOpenChange(false);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not add the monthly costs.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Monthly costs</DialogTitle>
          <DialogDescription>
            Shared costs for {groupName}, split equally between all {members.length} members. Rename, remove or add lines. Amounts are remembered for next month.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Cost list">
          {COST_TEMPLATES.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={template === item.id}
              onClick={() => {
                setTemplate(item.id);
                setCosts(linesFor(item.id));
              }}
              className={cn(
                "rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition-colors",
                template === item.id ? "border-brand bg-accent text-accent-foreground" : "border-border text-display hover:bg-secondary",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p className="text-[12px] text-muted-foreground">{COST_TEMPLATES.find((item) => item.id === template)?.hint}</p>

        <ul className="grid gap-2">
          {costs.map((cost, index) => (
            <li key={index} className={cn("flex items-center gap-2 rounded-xl border border-border p-2", !cost.on && "opacity-60")}>
              <input type="checkbox" className="ml-1 size-4" checked={cost.on} aria-label={`Include ${cost.name}`} onChange={(e) => update(index, { on: e.target.checked })} />
              <Input value={cost.name} onChange={(e) => update(index, { name: e.target.value })} className="h-9 min-w-0 flex-1 border-transparent px-2 shadow-none hover:border-input md:h-8" aria-label="Cost name" />
              <div className="relative w-28 shrink-0">
                <Input
                  inputMode="decimal"
                  type="number"
                  min="0"
                  step="0.01"
                  value={cost.amount}
                  onChange={(e) => update(index, { amount: e.target.value, on: e.target.value ? true : cost.on })}
                  placeholder="0,00"
                  className={cn("h-9 text-right tabular-nums md:h-8", symbol.length > 1 ? "pr-10" : "pr-7")}
                  aria-label={`${cost.name} amount`}
                />
                <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[11px] text-muted-foreground">{symbol}</span>
              </div>
              <Button type="button" variant="ghost" size="icon-xs" className="shrink-0 rounded-lg px-0 hover:bg-destructive/10 hover:text-destructive" aria-label={`Remove ${cost.name}`} onClick={() => setCosts((current) => current.filter((_, i) => i !== index))}>
                <Trash2 className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
        <Button type="button" variant="ghost" size="sm" className="w-fit px-1 text-interactive" onClick={() => setCosts((current) => [...current, { name: "", amount: "", category: "Bills", on: true }])}>
          <Plus className="size-3.5" />
          Add a cost
        </Button>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1.5">
            <span className="text-[12px] font-medium text-muted-foreground">Paid by</span>
            <Select value={paidById} items={Object.fromEntries(members.map((member) => [member.id, member.id === selfId ? "You" : member.name]))} onValueChange={(value) => typeof value === "string" && setPaidById(value)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {members.map((member) => (
                  <SelectItem key={member.id} value={member.id}>
                    {member.id === selfId ? "You" : member.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1.5">
            <span className="text-[12px] font-medium text-muted-foreground">Date</span>
            <DatePicker value={date} onChange={(next) => next && setDate(next)} />
          </label>
        </div>

        <div className="flex items-center justify-between rounded-xl bg-secondary/70 px-3.5 py-2.5 text-[13px]">
          <span className="text-muted-foreground">
            {chosen.length} {chosen.length === 1 ? "cost" : "costs"} · {fmt.money(perPerson)} each
          </span>
          <span className="font-semibold tabular-nums text-display">{fmt.money(total)}</span>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={pending || chosen.length === 0} onClick={() => void submit()}>
            {pending ? "Adding" : `Add ${chosen.length || ""} for ${month}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
