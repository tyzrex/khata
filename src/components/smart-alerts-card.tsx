"use client";

import { useFrame } from "@/components/app-frame";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { AlertTriangle, BellRing, Info, TrendingDown, TrendingUp, X } from "lucide-react";
import { useMoneyFormat } from "@/components/use-money-format";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type { SmartAlert, WeeklyDigest } from "@/lib/alerts";
import { cn } from "cn";

const DISMISSED_KEY = "khata.dismissed-alerts.v1";
const DISMISSED_EVENT = "khata:dismissed-alerts";
const EMPTY_DISMISSED: string[] = [];

let cachedDismissedRaw: string | null = null;
let cachedDismissedList: string[] = EMPTY_DISMISSED;

function subscribeDismissed(listener: () => void) {
  if (typeof window === "undefined") return () => {};
  const onChange = () => listener();
  window.addEventListener(DISMISSED_EVENT, onChange);
  return () => window.removeEventListener(DISMISSED_EVENT, onChange);
}

function getDismissedSnapshot(key: string): string[] {
  if (typeof window === "undefined") return EMPTY_DISMISSED;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (raw === cachedDismissedRaw) return cachedDismissedList;
    cachedDismissedRaw = raw;
    if (!raw) {
      cachedDismissedList = EMPTY_DISMISSED;
      return cachedDismissedList;
    }
    const parsed = JSON.parse(raw);
    cachedDismissedList = Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string")
      : EMPTY_DISMISSED;
    return cachedDismissedList;
  } catch {
    return EMPTY_DISMISSED;
  }
}

function getDismissedServerSnapshot(): string[] {
  return EMPTY_DISMISSED;
}

function writeDismissedToStorage(key: string, next: string[]) {
  try {
    const serialized = JSON.stringify(next);
    window.sessionStorage.setItem(key, serialized);
    cachedDismissedRaw = serialized;
    cachedDismissedList = next;
    window.dispatchEvent(new Event(DISMISSED_EVENT));
  } catch {}
}

export function SmartAlertsCard({
  alerts,
  digest,
}: {
  alerts: SmartAlert[];
  digest: WeeklyDigest;
}) {
  const fmt = useMoneyFormat();
  const key = DISMISSED_KEY + ":" + useFrame().user.id;
  const dismissed = useSyncExternalStore(subscribeDismissed, () => getDismissedSnapshot(key), getDismissedServerSnapshot);

  const visibleAlerts = alerts.filter((a) => !dismissed.includes(a.id)).slice(0, 4);
  if (visibleAlerts.length === 0 && digest.thisWeekTotal === 0 && !digest.hasBaseline) {
    return null;
  }

  function dismiss(id: string) {
    writeDismissedToStorage(key, [...dismissed, id]);
  }

  return (
    <Card className="gap-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-lg bg-brand/12 text-brand-tint">
            <BellRing className="size-3.5" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-display">Weekly digest &amp; alerts</h2>
            <p className="text-[11px] text-muted-foreground">
              Last 7 days vs your 4-week average
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5 rounded-lg border border-border/80 bg-secondary/40 px-2.5 py-1">
            <span className="text-muted-foreground">7d spend</span>
            <strong className="figure font-semibold text-display">{fmt.money(digest.thisWeekTotal)}</strong>
            {digest.hasBaseline && digest.totalDeltaPct !== null ? (
              <Badge
                variant="outline"
                className={cn(
                  "h-4 gap-0.5 px-1 text-[10px]",
                  digest.totalDelta <= 0
                    ? "border-credit/30 bg-credit/10 text-credit"
                    : "border-warning/30 bg-warning/10 text-warning",
                )}
              >
                {digest.totalDelta <= 0 ? <TrendingDown className="size-2.5" /> : <TrendingUp className="size-2.5" />}
                {digest.totalDeltaPct > 0 ? `+${digest.totalDeltaPct}%` : `${digest.totalDeltaPct}%`}
              </Badge>
            ) : null}
          </div>

          {digest.thisWeekGroceries > 0 || digest.avgWeeklyGroceries > 0 ? (
            <div className="flex items-center gap-1.5 rounded-lg border border-border/80 bg-secondary/40 px-2.5 py-1">
              <span className="text-muted-foreground">Groceries</span>
              <strong className="figure font-semibold text-display">{fmt.money(digest.thisWeekGroceries)}</strong>
              {digest.avgWeeklyGroceries > 0 && digest.groceryDeltaPct !== null ? (
                <span
                  className={cn(
                    "figure text-[10px] font-medium",
                    digest.groceryDelta <= 0 ? "text-credit" : "text-warning",
                  )}
                >
                  vs {fmt.money(digest.avgWeeklyGroceries)}/wk
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {visibleAlerts.length > 0 ? (
        <div className="grid gap-2 md:grid-cols-2">
          {visibleAlerts.map((alert) => {
            const tone =
              alert.severity === "critical"
                ? "border-destructive/30 bg-destructive/5"
                : alert.severity === "warning"
                  ? "border-warning/30 bg-warning/5"
                  : "border-brand/25 bg-brand/5";
            const iconColor =
              alert.severity === "critical"
                ? "text-destructive"
                : alert.severity === "warning"
                  ? "text-warning"
                  : "text-brand-tint";
            const Icon = alert.severity === "info" ? Info : AlertTriangle;

            return (
              <div
                key={alert.id}
                className={cn("flex items-start gap-2.5 rounded-xl border px-3 py-2.5 transition-colors", tone)}
              >
                <Icon className={cn("mt-0.5 size-4 shrink-0", iconColor)} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-display">{alert.title}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{alert.detail}</p>
                  <Link
                    href={alert.href}
                    className="mt-1 inline-block text-[11px] font-medium text-interactive hover:underline"
                  >
                    {alert.actionLabel} →
                  </Link>
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(alert.id)}
                  aria-label={`Dismiss alert ${alert.title}`}
                  className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-display"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      ) : null}
    </Card>
  );
}
