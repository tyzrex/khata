"use client";

import type { ReactNode } from "react";
import { cn } from "cn";
import { ArrowDownLeft, ArrowUpRight, Scale } from "lucide-react";
import { StatCard } from "@/components/dashboard-parts";
import { useLanguage } from "@/components/use-language";
import { useMoneyFormat } from "@/components/use-money-format";

/** Shared pieces for the Friends and Groups books: cards, avatars and balance readouts. */

/** Below this a balance counts as settled; amounts are rounded to paisa. */
const SETTLED = 0.005;

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts[0]![0]! + (parts[1]?.[0] ?? "")).toUpperCase();
}

export function SplitCard({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn("rounded-3xl bg-card p-5 shadow-card", className)}>{children}</section>;
}

export function SplitCardHead({ title, hint, children }: { title: string; hint?: ReactNode; children?: ReactNode }) {
  const { t } = useLanguage();
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[15px] leading-5 font-semibold tracking-[-0.015em] text-display">{t(title)}</h2>
        {hint ? <p className="mt-0.5 truncate text-[13px] text-muted-foreground">{hint}</p> : null}
      </div>
      {children ? <div className="flex shrink-0 items-center gap-1.5">{children}</div> : null}
    </div>
  );
}

const AVATAR_SIZE = { sm: "size-6 text-[10px]", md: "size-8 text-[12px]", lg: "size-9 text-[13px]" } as const;

/** Initials in a circle. `linked` adds a small brand dot: that person has their own Khata account. */
export function PersonAvatar({
  name,
  size = "md",
  tone = "neutral",
  linked = false,
  className,
}: {
  name: string;
  size?: keyof typeof AVATAR_SIZE;
  tone?: "neutral" | "accent" | "brand";
  linked?: boolean;
  className?: string;
}) {
  const fill = { neutral: "bg-secondary text-foreground", accent: "bg-accent text-accent-foreground", brand: "bg-brand text-brand-foreground" }[tone];
  return (
    <span className={cn("relative flex shrink-0 items-center justify-center rounded-full font-semibold", AVATAR_SIZE[size], fill, className)} aria-hidden>
      {initials(name)}
      {linked ? <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-brand ring-2 ring-card" /> : null}
    </span>
  );
}

/** Overlapping avatars for a group, with a "+n" tail past `max`. */
export function AvatarStack({ names, max = 4 }: { names: string[]; max?: number }) {
  const shown = names.slice(0, max);
  const rest = names.length - shown.length;
  return (
    <span className="flex items-center -space-x-1.5" aria-hidden>
      {shown.map((name, index) => (
        <PersonAvatar key={`${name}-${index}`} name={name} size="sm" className="ring-2 ring-card" />
      ))}
      {rest > 0 ? <span className="flex size-7 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold text-muted-foreground ring-2 ring-card">+{rest}</span> : null}
    </span>
  );
}

/** Square tile with a group's initial: groups read as places, people as faces. */
export function GroupTile({ name, active = false, size = "md" }: { name: string; active?: boolean; size?: "md" | "lg" }) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-xl font-semibold",
        size === "lg" ? "size-9 text-[13px]" : "size-8 text-[12px]",
        active ? "bg-primary text-primary-foreground" : "bg-accent text-accent-foreground",
      )}
      aria-hidden
    >
      {name.trim().slice(0, 1).toUpperCase() || "?"}
    </span>
  );
}

/** Positive: they owe you. Negative: you owe. Words and colour say the direction, never colour alone. */
export function netWords(value: number) {
  if (Math.abs(value) < SETTLED) return { label: "Settled up", tone: "text-muted-foreground" } as const;
  return value > 0 ? ({ label: "Owes you", tone: "text-credit" } as const) : ({ label: "You owe", tone: "text-warning" } as const);
}

/** Compact two-line readout for list rows: direction above, amount below. */
export function NetStack({ value, owesLabel = "owes you", oweLabel = "you owe" }: { value: number; owesLabel?: string; oweLabel?: string }) {
  const fmt = useMoneyFormat();
  if (Math.abs(value) < SETTLED) return <span className="shrink-0 text-[13px] font-medium text-muted-foreground">Settled</span>;
  const owed = value > 0;
  return (
    <span className="flex shrink-0 flex-col items-end leading-tight">
      <span className={cn("text-[12px] font-medium", owed ? "text-credit" : "text-warning")}>{owed ? owesLabel : oweLabel}</span>
      <span className={cn("figure mt-0.5 text-sm", owed ? "text-credit" : "text-warning")}>{fmt.money(Math.abs(value))}</span>
    </span>
  );
}

/** Owed to you, you owe, and where that leaves you, as three dashboard stat cards. */
export function BalanceStrip({
  owed,
  owe,
  owedHint,
  oweHint,
  third,
}: {
  owed: number;
  owe: number;
  owedHint?: ReactNode;
  oweHint?: ReactNode;
  third: { label: string; value: ReactNode; hint?: ReactNode };
}) {
  const fmt = useMoneyFormat();
  const net = owed - owe;
  const words = netWords(net);
  return (
    <section className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-4" aria-label="Balance summary">
      <StatCard label="You are owed" icon={ArrowDownLeft} tone="credit" value={<span className={owed > SETTLED ? "text-credit" : undefined}>{fmt.money(owed)}</span>} foot={owedHint ?? "Across your books"} />
      <StatCard label="You owe" icon={ArrowUpRight} tone="warning" value={<span className={owe > SETTLED ? "text-warning" : undefined}>{fmt.money(owe)}</span>} foot={oweHint ?? "Across your books"} />
      <StatCard
        label={third.label}
        icon={Scale}
        tone="brand"
        value={third.value}
        foot={third.hint ?? <span className={words.tone}>{Math.abs(net) < SETTLED ? "Everyone is square" : `${net > 0 ? "Net owed to you" : "Net you owe"} ${fmt.money(Math.abs(net))}`}</span>}
      />
    </section>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-sm leading-6 text-pretty text-muted-foreground">{children}</p>;
}
