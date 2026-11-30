"use client";

import { useLanguage } from "@/components/use-language";

/** A card's title line, with an optional hint beneath and an optional action on the right. */
export function CardHead({ title, hint, action, onAction }: { title: string; hint?: string; action?: string; onAction?: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[15px] leading-6 font-semibold tracking-[-0.015em] text-display">{t(title)}</h2>
        {hint ? <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">{t(hint)}</p> : null}
      </div>
      {action && onAction ? (
        <button
          type="button"
          className="-mt-0.5 -mr-1.5 flex h-8 shrink-0 items-center rounded-lg px-2.5 text-[13px] font-medium text-interactive transition-colors duration-200 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          onClick={onAction}
        >
          {t(action)} <span aria-hidden className="ml-1">→</span>
        </button>
      ) : null}
    </div>
  );
}
