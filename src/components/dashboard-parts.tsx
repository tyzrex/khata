"use client";

import { ArrowDownLeft, ArrowLeftRight, Check, ChevronRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useId, useMemo, type ReactNode } from "react";
import { cn } from "cn";
import { useLanguage } from "@/components/use-language";

/** The one card surface every dashboard block sits on. */
export function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn("min-w-0 rounded-3xl bg-card p-5 shadow-card", className)}>{children}</section>;
}

/** Soft area line of the balance trail, drawn along the foot of the ink hero. */
export function BalanceWave({ points }: { points: { balance: number }[] }) {
  const id = `wave${useId().replace(/[^\w-]/g, "")}`;
  const path = useMemo(() => {
    const trail = points.map((p) => p.balance);
    const flat = trail.length < 2 || Math.max(...trail) - Math.min(...trail) < 0.005;
    const raw = flat ? [0.4, 0.52, 0.46, 0.62, 0.55, 0.7] : trail;
    const count = Math.min(raw.length, 24);
    const vals = Array.from({ length: count }, (_, i) => raw[Math.round((i / (count - 1)) * (raw.length - 1))]!);
    const min = Math.min(...vals);
    const span = Math.max(...vals) - min || 1;
    const w = 400;
    const h = 120;
    const xy = vals.map((v, i) => [(i / (vals.length - 1)) * w, h - 14 - ((v - min) / span) * (h - 40)] as const);
    let d = `M ${xy[0]![0]} ${xy[0]![1]}`;
    for (let i = 1; i < xy.length; i++) {
      const [x0, y0] = xy[i - 1]!;
      const [x1, y1] = xy[i]!;
      const mx = (x0 + x1) / 2;
      d += ` C ${mx} ${y0}, ${mx} ${y1}, ${x1} ${y1}`;
    }
    return { line: d, area: `${d} L ${w} ${h} L 0 ${h} Z` };
  }, [points]);

  return (
    <svg viewBox="0 0 400 120" preserveAspectRatio="none" className="pointer-events-none absolute top-12 right-0 h-28 w-3/4 [mask-image:linear-gradient(to_right,transparent,#000_45%)]" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="#a395ff" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#a395ff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={path.area} fill={`url(#${id})`} />
      <path d={path.line} fill="none" stroke="#c2b9ff" strokeOpacity="0.75" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const TONE_TILE = {
  credit: "bg-credit/12 text-credit",
  negative: "bg-negative/12 text-negative",
  brand: "bg-brand/12 text-brand-tint",
  warning: "bg-warning/12 text-warning",
} as const;

export type Tone = keyof typeof TONE_TILE;

/** Headline figure with a tinted icon and a one-line comparison; `children` is a divided footer. */
export function StatCard({
  label,
  icon: Icon,
  tone,
  value,
  foot,
  children,
  compact = false,
}: {
  label: string;
  icon: LucideIcon;
  tone: Tone;
  value: ReactNode;
  foot: ReactNode;
  children?: ReactNode;
  compact?: boolean;
}) {
  const { t } = useLanguage();
  label = t(label);
  if (typeof foot === "string") foot = t(foot);
  return (
    <div className="flex min-w-0 flex-col rounded-3xl bg-card shadow-card">
      <div className={cn("flex-1 p-4 sm:p-5", compact && "p-3")}>
        <div className={cn("flex items-center gap-3 sm:justify-between", compact && "gap-1.5")}>
          <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg sm:order-last sm:size-7", compact && "size-6", TONE_TILE[tone])}>
            <Icon className="size-4 sm:size-3.5" />
          </span>
          <div className="min-w-0 flex-1 sm:flex-none">
            <span className={cn("block truncate text-[13px] font-medium text-muted-foreground", compact && "max-sm:whitespace-normal max-sm:leading-tight")}>{label}</span>
            {!compact && <span className="mt-0.5 block truncate text-[11px] text-muted-foreground sm:hidden">{foot}</span>}
          </div>
          {!compact && <div className="shrink-0 text-[18px] leading-none font-semibold tracking-[-0.03em] tabular-nums text-display sm:hidden">{value}</div>}
        </div>
        <div className={cn("mt-3 hidden truncate text-[26px] leading-none font-semibold tracking-[-0.03em] tabular-nums text-display sm:block", compact && "max-sm:mt-2 max-sm:block max-sm:wrap-anywhere max-sm:whitespace-normal max-sm:text-base")}>{value}</div>
        <div className={cn("mt-2 hidden truncate text-xs text-muted-foreground sm:block", compact && "max-sm:mt-1 max-sm:block max-sm:whitespace-normal max-sm:text-[11px]")}>{foot}</div>
      </div>
      {children ? <div className="border-t border-border px-5 py-3">{children}</div> : null}
    </div>
  );
}

/** One label/value line, for card footers. */
export function StatMeta({ label, value, className }: { label: string; value: ReactNode; className?: string }) {
  const { t } = useLanguage();
  return (
    <div className="flex items-center justify-between gap-3 text-xs">
      <span className="truncate text-muted-foreground">{t(label)}</span>
      <span className={cn("shrink-0 font-medium tabular-nums text-display", className)}>{value}</span>
    </div>
  );
}

export type SetupStep = { label: string; hint: string; done: boolean; href?: string; onClick?: () => void };

/** First-run checklist; the caller hides it once every step is done. */
export function SetupChecklist({ steps }: { steps: SetupStep[] }) {
  const { t } = useLanguage();
  const done = steps.filter((step) => step.done).length;
  return (
    <Panel>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[15px] leading-6 font-semibold tracking-[-0.015em] text-display">{t("Get set up")}</h2>
        <span className="font-mono text-[11px] font-medium text-muted-foreground">
          {done} / {steps.length}
        </span>
      </div>
      <div className="mt-3 flex gap-1" role="presentation">
        {steps.map((step) => (
          <span key={step.label} className={cn("h-1.5 flex-1 rounded-full", step.done ? "bg-brand" : "bg-secondary")} />
        ))}
      </div>
      <ul className="mt-3 flex flex-col">
        {steps.map((step) => {
          const body = (
            <>
              <span
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full border",
                  step.done ? "border-brand bg-brand text-brand-foreground" : "border-input text-transparent",
                )}
                aria-hidden
              >
                <Check className="size-3" strokeWidth={3} />
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate text-[13px] font-medium", step.done ? "text-muted-foreground line-through decoration-muted-foreground/40" : "text-display")}>
                  {t(step.label)}
                </span>
                {!step.done ? <span className="block truncate text-[11px] text-muted-foreground">{t(step.hint)}</span> : null}
              </span>
              {!step.done ? <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : null}
            </>
          );
          const row = "-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-xl px-2 py-2 text-left";
          return (
            <li key={step.label}>
              {step.done ? (
                <div className={row}>{body}</div>
              ) : step.href ? (
                <Link href={step.href} className={cn(row, "transition-colors hover:bg-secondary/60")}>
                  {body}
                </Link>
              ) : (
                <button type="button" onClick={step.onClick} className={cn(row, "transition-colors hover:bg-secondary/60")}>
                  {body}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

/** Small circular gauge; `value` is a fraction and may run past 1. */
export function ProgressRing({ value, tone }: { value: number; tone: "brand" | "warning" | "over" }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, value));
  const stroke = { brand: "stroke-brand-tint", warning: "stroke-warning", over: "stroke-negative" }[tone];
  return (
    <span className="relative flex size-10 shrink-0 items-center justify-center">
      <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="18" cy="18" r={r} fill="none" strokeWidth="3" className="stroke-input/70" />
        <circle
          cx="18"
          cy="18"
          r={r}
          fill="none"
          strokeWidth="3"
          strokeLinecap="round"
          className={cn(stroke, "transition-[stroke-dashoffset] duration-500")}
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
        />
      </svg>
      <span className="font-mono text-[10px] font-semibold text-display">{Math.round(value * 100)}</span>
    </span>
  );
}

/** Vertical bars over a hatched track, one per category, tallest first. */
export function CategoryBars({
  items,
  formatValue,
  onPick,
  className,
}: {
  items: { name: string; amount: number; share: number; color: string }[];
  formatValue: (n: number) => string;
  onPick: (name: string) => void;
  className?: string;
}) {
  const peak = Math.max(1, ...items.map((item) => item.amount));
  return (
    <div className={cn("grid min-h-56 gap-3", className)} style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((item) => (
        <button
          key={item.name}
          type="button"
          onClick={() => onPick(item.name)}
          className="group flex min-w-0 flex-col gap-2 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`${item.name}: ${formatValue(item.amount)}`}
        >
          <span className="hatch relative mx-auto block w-full max-w-[5.25rem] flex-1 overflow-hidden rounded-xl">
            <span
              className="absolute inset-x-0 bottom-0 flex items-start rounded-xl p-1.5 transition-[height,filter] duration-500 group-hover:brightness-110"
              style={{ height: `${Math.max(16, (item.amount / peak) * 100)}%`, backgroundColor: item.color }}
            >
              <span className="rounded-md bg-black/25 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                {Math.round(item.share * 100)}%
              </span>
            </span>
          </span>
          <span className="mx-auto block w-full max-w-[5.25rem] min-w-0">
            <span className="flex items-center gap-1.5">
              <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
              <span className="truncate text-[12px] font-medium text-display">{item.name}</span>
            </span>
            <span className="mt-0.5 block truncate text-[11px] tabular-nums text-muted-foreground">{formatValue(item.amount)}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

/** Tinted square with the payee's initial, the way a bank app shows a merchant logo. */
export function EntryTile({ name, color, type }: { name: string; color: string; type: "expense" | "income" | "transfer" }) {
  const Icon = type === "income" ? ArrowDownLeft : type === "transfer" ? ArrowLeftRight : null;
  return (
    <span
      className="flex size-10 shrink-0 items-center justify-center rounded-xl text-[14px] font-semibold"
      style={{ backgroundColor: `color-mix(in oklab, ${color} 16%, transparent)`, color }}
      aria-hidden
    >
      {Icon ? <Icon className="size-4" /> : (name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}
