"use client";

import { cn } from "cn";
import { useLanguage } from "@/components/use-language";
import type { ReactNode } from "react";

/**
 * Masthead for a page: small context line, the title, an optional standfirst,
 * and actions that sit on the title's baseline. A hairline closes it off from the content.
 * `aside` stays beside the title at every width; `wide` keeps actions below the title until xl.
 *
 * On a phone the actions take the full width instead of sitting under a title they used to
 * out-weigh: one 44px-tall button across the screen is a far better thumb target than a
 * short one floating in the left margin, and the row of chrome above the fold gets shorter.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  aside,
  wide = false,
  className,
}: {
  eyebrow: ReactNode;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  aside?: ReactNode;
  wide?: boolean;
  className?: string;
}) {
  const { t } = useLanguage();
  const tr = (value: ReactNode) => (typeof value === "string" ? t(value) : value);
  return (
    <header
      className={cn(
        "flex flex-col gap-3 sm:gap-4",
        wide ? "xl:flex-row xl:items-end xl:justify-between" : "sm:flex-row sm:items-end sm:justify-between",
        className,
      )}
    >
      <div className="flex min-w-0 items-start justify-between gap-4">
        <div className="min-w-0">
          {eyebrow ? <p className="deva text-[13px] leading-5 text-muted-foreground">{tr(eyebrow)}</p> : null}
          <h1 className={cn("display text-[22px] sm:text-[26px]", eyebrow && "mt-1")}>{t(title)}</h1>
          {description ? <p className="mt-1.5 max-w-xl text-[13px] leading-5 text-pretty text-muted-foreground">{tr(description)}</p> : null}
        </div>
        {aside ? <div className="flex shrink-0 items-center gap-2">{aside}</div> : null}
      </div>
      {actions ? <div className="flex w-full min-w-0 shrink-0 flex-wrap items-center gap-2 sm:w-auto [&>button]:min-h-11 [&>button]:flex-1 [&>button]:px-3 sm:[&>button]:min-h-8 sm:[&>button]:flex-none">{actions}</div> : null}
    </header>
  );
}
