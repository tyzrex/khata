"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Mark } from "@/components/mark";
import { ThemeToggle } from "@/components/theme-toggle";

const POINTS = [
  "Every account, cash line and bank import in one ledger",
  "Split rent, groceries and trips, then see who owes what",
  "Settle with an IBAN or PayPal when someone pays you back",
];

/** Split sign-in frame: a quiet product panel, then the form. */
export function AuthFrame({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,1.05fr)_minmax(22rem,34rem)]">
      <section className="hero-ink relative hidden flex-col justify-between overflow-hidden p-10 lg:flex xl:p-14">
        <div className="flex items-center gap-3">
          <Mark className="size-9" />
          <span className="text-[16px] font-semibold tracking-tight">Khata</span>
        </div>
        <div className="max-w-md">
          <h2 className="text-[34px] leading-[1.12] font-semibold tracking-[-0.035em]">One book for your money and the people you share it with.</h2>
          <ul className="mt-8 flex flex-col gap-3">
            {POINTS.map((point) => (
              <li key={point} className="flex items-start gap-3 text-[14px] leading-5 text-white/75">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-white/70" aria-hidden />
                {point}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-[12px] text-white/45">Private by default. Your ledger stays visible only to you.</p>
      </section>

      <section className="flex min-h-dvh flex-col bg-background px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between gap-3 lg:justify-end">
          <Link href="/login" className="flex items-center gap-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden">
            <Mark className="size-8" />
            <span className="text-[15px] font-semibold tracking-tight text-display">Khata</span>
          </Link>
          <ThemeToggle className="bg-transparent text-muted-foreground hover:bg-secondary hover:text-display" />
        </div>
        <div className="mx-auto flex w-full max-w-[22rem] flex-1 flex-col justify-center py-8">{children}</div>
        {footer ? <div className="pb-2 text-center text-[13px] text-muted-foreground">{footer}</div> : null}
      </section>
    </main>
  );
}
