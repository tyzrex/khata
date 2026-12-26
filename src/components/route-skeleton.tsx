"use client";

import { Suspense } from "react";
import { cn } from "cn";
import { usePathname } from "next/navigation";
import { viewForPath } from "@/components/app-shell";

/** One placeholder block. Pulses only when the person has not asked for reduced motion. */
function Bone({ className }: { className?: string }) {
  return <span aria-hidden className={cn("block rounded-lg bg-secondary motion-safe:animate-pulse", className)} />;
}

function Card({ className, children }: { className?: string; children?: React.ReactNode }) {
  return <div className={cn("rounded-3xl bg-card p-5 shadow-card", className)}>{children}</div>;
}

function Header() {
  return (
    <div className="flex flex-col gap-2.5">
      <Bone className="h-3 w-24" />
      <Bone className="h-7 w-48" />
      <Bone className="h-3.5 w-full max-w-sm" />
    </div>
  );
}

/** Varied line lengths so the placeholder reads as a list, not a barcode. */
const ROW_WIDTHS = ["w-2/3", "w-1/2", "w-3/4", "w-2/5"];

function Rows({ count = 6 }: { count?: number }) {
  return (
    <ul className="mt-2 flex flex-col">
      {Array.from({ length: count }, (_, index) => (
        <li key={index} className="flex items-center gap-3 py-3">
          <Bone className="size-9 shrink-0 rounded-full" />
          <span className="flex min-w-0 flex-1 flex-col gap-2">
            <Bone className={cn("h-3.5", ROW_WIDTHS[index % ROW_WIDTHS.length])} />
            <Bone className="h-3 w-1/3" />
          </span>
          <Bone className="h-4 w-16" />
        </li>
      ))}
    </ul>
  );
}

/**
 * The dashboard's real shape, section for section, so nothing jumps when the numbers
 * arrive: greeting, tab row, ink hero beside three stats, then the main column beside the rail.
 */
function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-2">
          <Bone className="h-3 w-28" />
          <Bone className="h-7 w-52" />
        </div>
        <div className="flex items-center gap-2">
          <Bone className="h-8 w-28 rounded-full" />
          <Bone className="h-8 w-24 rounded-full" />
        </div>
      </div>
      <div className="flex min-h-12 items-end justify-between gap-3 border-b border-border pb-3">
        <div className="flex gap-5">
          <Bone className="h-4 w-20" />
          <Bone className="h-4 w-20" />
          <Bone className="hidden h-4 w-28 sm:block" />
        </div>
        <Bone className="hidden h-8 w-64 rounded-lg lg:block" />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 2xl:gap-5">
        <div className="hero-ink flex min-h-60 flex-col rounded-3xl p-5 sm:p-6 xl:col-span-4">
          <span className="block h-3 w-24 rounded-md bg-white/10" />
          <span className="mt-3 block h-9 w-44 rounded-lg bg-white/10" />
          <span className="mt-3 block h-3 w-32 rounded-md bg-white/10" />
          <span className="mt-auto flex gap-2 pt-6">
            <span className="block h-9 w-28 rounded-full bg-white/10" />
            <span className="block h-9 w-32 rounded-full bg-white/10" />
          </span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 xl:col-span-8 2xl:gap-5">
          {Array.from({ length: 3 }, (_, index) => (
            <Card key={index} className="flex flex-col">
              <span className="flex items-start justify-between">
                <Bone className="h-3 w-20" />
                <Bone className="size-8 rounded-lg" />
              </span>
              <Bone className="mt-2 h-7 w-28" />
              <Bone className="mt-2 h-2.5 w-24" />
              <Bone className="mt-auto h-8 w-full pt-4" />
            </Card>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12 2xl:gap-5">
        <div className="flex flex-col gap-4 xl:col-span-8">
          <Card>
            <Bone className="h-4 w-24" />
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 2xl:grid-cols-4">
              {Array.from({ length: 4 }, (_, index) => (
                <Bone key={index} className="h-16 w-full" />
              ))}
            </div>
          </Card>
          <Card>
            <Bone className="h-4 w-40" />
            <Rows count={5} />
          </Card>
        </div>
        <div className="flex flex-col gap-4 xl:col-span-4">
          <Card>
            <Bone className="h-4 w-32" />
            <Rows count={3} />
          </Card>
          <Card>
            <Bone className="h-4 w-28" />
            <Rows count={3} />
          </Card>
        </div>
      </div>
    </div>
  );
}

/** Three stat cards, the shape every summary row now takes. */
function Strip() {
  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-4">
      {Array.from({ length: 3 }, (_, index) => (
        <Card key={index} className="flex flex-col">
          <span className="flex items-start justify-between">
            <Bone className="h-3 w-20" />
            <Bone className="size-7 rounded-lg" />
          </span>
          <Bone className="mt-3 h-6 w-28" />
          <Bone className="mt-2 h-2.5 w-24" />
        </Card>
      ))}
    </div>
  );
}

function LedgerSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <Header />
      <div className="flex flex-col gap-3">
        <Strip />
        <Card>
          <Bone className="h-10 w-full" />
        </Card>
        <Card>
          <Rows count={8} />
        </Card>
      </div>
    </div>
  );
}

function SplitsSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <Header />
      {/* Friends, Groups and Balances all open with the owed/owe strip. Leaving it out
          pushed the whole list down by a card when the data arrived. */}
      <Strip />
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(17rem,22rem)_minmax(0,1fr)] 2xl:gap-4">
        <Card>
          <Bone className="h-4 w-28" />
          <Rows count={5} />
        </Card>
        <Card className="hidden flex-col gap-4 lg:flex">
          <div className="flex items-center gap-4">
            <Bone className="size-14 rounded-xl" />
            <span className="flex flex-col gap-2">
              <Bone className="h-5 w-40" />
              <Bone className="h-3 w-24" />
            </span>
          </div>
          <Bone className="h-24 w-full rounded-xl" />
          <Rows count={4} />
        </Card>
      </div>
    </div>
  );
}

function PlainSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <Header />
      <Card>
        <Rows count={5} />
      </Card>
    </div>
  );
}

/**
 * The shell's own chrome — sidebar, top bar, bottom nav — drawn while the session is
 * read, with the page's skeleton inside. The real shell replaces this wholesale, so it
 * has to match the shell's grid or the whole page jumps on arrival.
 */
export function ShellSkeleton() {
  return (
    <div className="flex min-h-dvh w-full">
      <aside className="sticky top-0 hidden h-screen-ui w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex" aria-hidden>
        <div className="flex items-center gap-2.5 px-4 pt-4">
          <Bone className="size-7 shrink-0 rounded-full" />
          <span className="flex min-w-0 flex-col gap-1.5">
            <Bone className="h-3 w-16" />
            <Bone className="h-2.5 w-24" />
          </span>
        </div>
        <div className="px-3 pt-4">
          <Bone className="h-9 w-full rounded-lg" />
        </div>
        <nav className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-3 py-4">
          {["Money", "Splits", "Workspace"].map((group) => (
            <div key={group}>
              <Bone className="mb-2 ml-2 h-2.5 w-14" />
              <ul className="grid gap-0.5">
                {Array.from({ length: 3 }, (_, index) => (
                  <li key={index} className="flex h-8 items-center gap-2.5 px-2">
                    <Bone className="size-4 shrink-0 rounded-md" />
                    <Bone className="h-3 w-24" />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="flex items-center gap-2.5 border-t border-sidebar-border p-3">
          <Bone className="size-8 shrink-0 rounded-full" />
          <span className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Bone className="h-3 w-20" />
            <Bone className="h-2.5 w-28" />
          </span>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 h-[calc(3.5rem+env(safe-area-inset-top))] shrink-0 border-b border-border bg-background md:h-14">
          <div className="gutter-safe mx-auto grid h-full w-full max-w-[2200px] grid-cols-[minmax(0,1fr)_auto] items-center gap-3 [--gutter:0.875rem] sm:[--gutter:1rem] md:px-4 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,26rem)_minmax(0,1fr)] 2xl:px-5">
            <span className="flex items-center gap-2.5">
              <Bone className="size-10 rounded-lg md:size-8" />
              <Bone className="size-8 rounded-full md:hidden" />
              <Bone className="h-3 w-24" />
            </span>
            <Bone className="hidden h-9 w-full rounded-lg lg:block" />
            <span className="flex items-center justify-end gap-1.5">
              <Bone className="size-8 rounded-lg" />
              <Bone className="size-8 rounded-lg" />
              <Bone className="hidden h-8 w-24 rounded-lg sm:block" />
            </span>
          </div>
        </header>
        <main className="gutter-safe mx-auto w-full max-w-[2200px] flex-1 pt-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] [--gutter:0.875rem] sm:[--gutter:1rem] md:px-4 md:pt-6 md:pb-10 2xl:px-5">
          <RouteSkeleton />
        </main>
      </div>

      <nav
        className="mobile-dock fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur-md md:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        aria-hidden
      >
        <ul className="gutter-safe grid grid-cols-5 [--gutter:0.25rem]">
          {Array.from({ length: 5 }, (_, index) => (
            <li key={index} className="flex h-[3.55rem] flex-col items-center justify-center gap-1.5">
              <Bone className="size-5 rounded-lg" />
              <Bone className="h-2.5 w-8" />
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

/**
 * What the page will look like, drawn while its data streams in. Picked by path so it
 * matches what comes next.
 *
 * This is rendered as a Suspense *fallback* (see `(app)/layout.tsx`), and a fallback
 * has no boundary above it to catch a suspension. Under Cache Components,
 * `usePathname` suspends on routes whose dynamic params are not known at build time —
 * `/friends/[id]` and `/groups/[id]`, neither of which has `generateStaticParams` — so
 * reading it here aborted the prerender of those routes.
 *
 * The fix is the one the Next.js docs prescribe for URL hooks: put the runtime read
 * behind its own boundary and let the fallback be prerendered. The fallback is
 * `SplitsSkeleton`, because those are the only routes that can reach it — both
 * dynamic routes belong to the splits family, so the placeholder is already the right
 * shape and there is nothing to correct once the pathname resolves on the client.
 */
export function RouteSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <Suspense fallback={<SplitsSkeleton />}>
        <RouteSkeletonBody />
      </Suspense>
    </div>
  );
}

function RouteSkeletonBody() {
  const view = viewForPath(usePathname());
  const body =
    view === "overview" ? <DashboardSkeleton /> : view === "ledger" ? <LedgerSkeleton /> : view === "friends" || view === "groups" || view === "balances" ? <SplitsSkeleton /> : <PlainSkeleton />;
  return body;
}