"use client";

import { useId, useMemo, useState } from "react";
import { cn } from "cn";
import { addMonthsToKey, budgetMonthKey } from "@/lib/finance";
import { formatMonthYear } from "@/lib/format";
import { roundMoney } from "@/lib/money";
import type { DateStyle } from "@/lib/nepali-date";
import type { Money } from "@/lib/dashboard";

export type MonthlyPoint = {
  monthKey: string;
  label: string;
  income: number;
  spent: number;
  net: number;
};

/** Build last N calendar months of income vs spending from report rows. */
export function buildMonthlyTrend(rows: readonly Money[], today: string, months = 6, style: DateStyle): MonthlyPoint[] {
  const endKey = budgetMonthKey(today);
  const keys = Array.from({ length: months }, (_, i) => addMonthsToKey(endKey, i - (months - 1)));
  const bucket = new Map<string, { income: number; spent: number }>();
  for (const key of keys) bucket.set(key, { income: 0, spent: 0 });
  for (const row of rows) {
    const key = budgetMonthKey(row.date);
    const entry = bucket.get(key);
    if (!entry) continue;
    if (row.type === "income") entry.income = roundMoney(entry.income + row.amount);
    else if (row.type === "expense") entry.spent = roundMoney(entry.spent + row.amount);
  }
  return keys.map((monthKey) => {
    const { income, spent } = bucket.get(monthKey)!;
    const short = formatMonthYear(`${monthKey}-01`, style).split(" ")[0]?.slice(0, 3) ?? monthKey.slice(5);
    return {
      monthKey,
      label: short,
      income,
      spent,
      net: roundMoney(income - spent),
    };
  });
}

/** Interactive 6-month Income vs Spending grouped bar chart with hover inspection. */
export function MonthlyTrendChart({
  data,
  formatMoney,
  hidden = false,
}: {
  data: MonthlyPoint[];
  formatMoney: (n: number, style?: "plain" | "in" | "out") => string;
  hidden?: boolean;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const peak = Math.max(1, ...data.flatMap((d) => [d.income, d.spent]));
  const active = hovered !== null ? data[hovered] : null;
  const height = 176;
  const padTop = 14;
  const padBottom = 26;
  const chartH = height - padTop - padBottom;
  const width = 480;
  const slotW = width / Math.max(1, data.length);
  const barW = Math.min(20, slotW * 0.26);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-3 text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-credit" />
            Income
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-brand" />
            Spending
          </span>
        </div>
        <div className="min-h-4 text-right tabular-nums">
          {active ? (
            <span className="text-muted-foreground">
              <span className="font-semibold text-display">{active.label}</span>
              {" · In "}
              <span className="font-medium text-credit">{formatMoney(active.income)}</span>
              {" · Out "}
              <span className="font-medium text-display">{formatMoney(active.spent)}</span>
              {" · Net "}
              <span className={cn("font-semibold", active.net >= 0 ? "text-credit" : "text-negative")}>
                {formatMoney(active.net, active.net >= 0 ? "in" : "plain")}
              </span>
            </span>
          ) : (
            <span className="text-muted-foreground">Hover a month to inspect</span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-44 w-full select-none"
        role="img"
        aria-label="Six-month income versus spending chart"
        onMouseLeave={() => setHovered(null)}
      >
        {[0, 0.5, 1].map((step) => {
          const y = padTop + chartH * (1 - step);
          return (
            <line
              key={step}
              x1={0}
              x2={width}
              y1={y}
              y2={y}
              stroke="var(--border)"
              strokeDasharray={step === 0 ? undefined : "3 4"}
              strokeWidth={1}
            />
          );
        })}

        {data.map((d, i) => {
          const xCenter = i * slotW + slotW / 2;
          const incH = d.income > 0 ? Math.max(4, (d.income / peak) * chartH) : 0;
          const spH = d.spent > 0 ? Math.max(4, (d.spent / peak) * chartH) : 0;
          const isHot = hovered === i;
          return (
            <g
              key={d.monthKey}
              onMouseEnter={() => setHovered(i)}
              className="cursor-pointer"
            >
              <rect
                x={i * slotW + 4}
                y={padTop - 4}
                width={slotW - 8}
                height={chartH + 8}
                rx={10}
                fill={isHot ? "var(--secondary)" : "transparent"}
                opacity={isHot ? 0.7 : 0}
              />
              {incH > 0 ? (
                <rect
                  x={xCenter - barW - 2}
                  y={padTop + chartH - incH}
                  width={barW}
                  height={incH}
                  rx={5}
                  fill="var(--credit)"
                  opacity={hovered === null || isHot ? 0.92 : 0.45}
                />
              ) : null}
              {spH > 0 ? (
                <rect
                  x={xCenter + 2}
                  y={padTop + chartH - spH}
                  width={barW}
                  height={spH}
                  rx={5}
                  fill={d.spent > d.income && d.income > 0 ? "var(--negative)" : "var(--brand)"}
                  opacity={hovered === null || isHot ? 0.95 : 0.45}
                />
              ) : null}
              <text
                x={xCenter}
                y={height - 6}
                textAnchor="middle"
                className="fill-muted-foreground text-[11px] font-medium"
              >
                {d.label}
              </text>
              {!hidden && isHot && d.income > 0 ? (
                <text
                  x={xCenter}
                  y={padTop + 2}
                  textAnchor="middle"
                  className="fill-display font-mono text-[10px] font-semibold"
                >
                  {Math.round(((d.income - d.spent) / d.income) * 100)}% saved
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Interactive smooth area chart of running balance trajectory with hover crosshair. */
export function BalanceTrajectoryChart({
  points,
  formatMoney,
  formatDate,
}: {
  points: { key: string; balance: number }[];
  formatMoney: (n: number, style?: "plain" | "in" | "out") => string;
  formatDate: (iso: string) => string;
}) {
  const gradId = `balGrad${useId().replace(/[^\w-]/g, "")}`;
  const [hovered, setHovered] = useState<number | null>(null);

  const width = 480;
  const height = 168;
  const padTop = 14;
  const padBottom = 22;
  const chartH = height - padTop - padBottom;

  const geometry = useMemo(() => {
    if (points.length === 0) return null;
    const values = points.map((p) => p.balance);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const coords = points.map((p, i) => {
      const x = points.length === 1 ? width / 2 : (i / (points.length - 1)) * width;
      const y = padTop + chartH - ((p.balance - min) / span) * (chartH - 10) - 5;
      return { x, y, ...p };
    });
    let line = `M ${coords[0]!.x} ${coords[0]!.y}`;
    for (let i = 1; i < coords.length; i++) {
      const prev = coords[i - 1]!;
      const curr = coords[i]!;
      const mx = (prev.x + curr.x) / 2;
      line += ` C ${mx} ${prev.y}, ${mx} ${curr.y}, ${curr.x} ${curr.y}`;
    }
    const area = `${line} L ${coords.at(-1)!.x} ${padTop + chartH} L ${coords[0]!.x} ${padTop + chartH} Z`;
    const delta = roundMoney(values.at(-1)! - values[0]!);
    return { coords, line, area, min, max, delta };
  }, [points, chartH]);

  if (!geometry) {
    return <p className="py-10 text-center text-sm text-muted-foreground">Not enough history for a balance curve yet.</p>;
  }

  const active = hovered !== null ? geometry.coords[hovered] : geometry.coords.at(-1)!;
  const positive = geometry.delta >= 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs tabular-nums">
        <div>
          <span className="font-semibold text-display">{formatMoney(active.balance)}</span>
          <span className="ml-2 text-muted-foreground">{formatDate(active.key)}</span>
        </div>
        <span className={cn("font-medium", positive ? "text-credit" : "text-negative")}>
          {positive ? "+" : "−"}
          {formatMoney(Math.abs(geometry.delta))} across period
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-40 w-full select-none"
        role="img"
        aria-label="Running balance trajectory"
        onMouseLeave={() => setHovered(null)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={positive ? "var(--credit)" : "var(--brand)"} stopOpacity="0.26" />
            <stop offset="100%" stopColor={positive ? "var(--credit)" : "var(--brand)"} stopOpacity="0" />
          </linearGradient>
        </defs>

        <line x1={0} x2={width} y1={padTop + chartH} y2={padTop + chartH} stroke="var(--border)" strokeWidth={1} />
        <path d={geometry.area} fill={`url(#${gradId})`} />
        <path
          d={geometry.line}
          fill="none"
          stroke={positive ? "var(--credit)" : "var(--brand)"}
          strokeWidth={2}
          strokeLinecap="round"
        />

        {hovered !== null ? (
          <line
            x1={active.x}
            x2={active.x}
            y1={padTop}
            y2={padTop + chartH}
            stroke="var(--muted-foreground)"
            strokeDasharray="3 3"
            strokeOpacity={0.5}
          />
        ) : null}
        <circle
          cx={active.x}
          cy={active.y}
          r={4.5}
          fill="var(--card)"
          stroke={positive ? "var(--credit)" : "var(--brand)"}
          strokeWidth={2.5}
        />

        {geometry.coords.map((pt, idx) => {
          const sliceW = width / Math.max(1, geometry.coords.length);
          return (
            <rect
              key={pt.key}
              x={Math.max(0, pt.x - sliceW / 2)}
              y={0}
              width={sliceW}
              height={height}
              fill="transparent"
              className="cursor-crosshair"
              onMouseEnter={() => setHovered(idx)}
            />
          );
        })}

        <text x={0} y={height - 4} className="fill-muted-foreground text-[10px]">
          {formatDate(geometry.coords[0]!.key)}
        </text>
        <text x={width} y={height - 4} textAnchor="end" className="fill-muted-foreground text-[10px]">
          {formatDate(geometry.coords.at(-1)!.key)}
        </text>
      </svg>
    </div>
  );
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Compact day-of-week spending rhythm chart showing which days cost the most. */
export function WeekdaySpendChart({
  rows,
  formatMoney,
}: {
  rows: readonly Money[];
  formatMoney: (n: number) => string;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const totals = useMemo(() => {
    const sum = [0, 0, 0, 0, 0, 0, 0];
    const counts = [0, 0, 0, 0, 0, 0, 0];
    for (const r of rows) {
      if (r.type !== "expense") continue;
      const [y, m, d] = r.date.slice(0, 10).split("-").map(Number);
      const day = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1)).getUTCDay();
      const idx = (day + 6) % 7; // Mon=0 .. Sun=6
      sum[idx] = roundMoney(sum[idx]! + r.amount);
      counts[idx] = counts[idx]! + 1;
    }
    return sum.map((amount, i) => ({
      day: WEEKDAYS[i]!,
      amount,
      count: counts[i]!,
    }));
  }, [rows]);

  const peak = Math.max(1, ...totals.map((t) => t.amount));
  const active = hovered !== null ? totals[hovered] : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
        <span>Spending by weekday</span>
        {active ? (
          <span>
            <span className="font-semibold text-display">{active.day}</span> · {formatMoney(active.amount)} ({active.count}×)
          </span>
        ) : (
          <span>Hover a day</span>
        )}
      </div>
      <div className="grid h-28 grid-cols-7 items-end gap-2" onMouseLeave={() => setHovered(null)}>
        {totals.map((item, idx) => {
          const pct = item.amount > 0 ? Math.max(12, Math.round((item.amount / peak) * 100)) : 4;
          const isHot = hovered === idx;
          return (
            <button
              key={item.day}
              type="button"
              onMouseEnter={() => setHovered(idx)}
              className="flex h-full flex-col items-center justify-end gap-1.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex w-full flex-1 items-end">
                <span
                  className={cn(
                    "w-full rounded-t-lg transition-all duration-300",
                    item.amount === 0
                      ? "bg-secondary"
                      : isHot
                        ? "bg-brand"
                        : item.amount === peak
                          ? "bg-brand/85"
                          : "bg-brand/45",
                  )}
                  style={{ height: `${pct}%` }}
                />
              </span>
              <span className={cn("text-[11px] font-medium", isHot ? "text-display" : "text-muted-foreground")}>
                {item.day}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
