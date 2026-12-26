import type { Metadata } from "next";
import { CloudOff } from "lucide-react";
import { Mark } from "@/components/mark";
import { Retry } from "./retry";

export const metadata: Metadata = { title: "Offline" };

/** Precached by the service worker. This page contains no account data. */
export default function OfflinePage() {
  return (
    <main className="gutter-safe mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center py-10" style={{ paddingBottom: "max(2.5rem, env(safe-area-inset-bottom))" }}>
      <div className="flex items-center gap-3">
        <Mark className="size-9" />
        <span className="text-lg font-semibold text-display">Khata</span>
      </div>
      <section className="mt-6 rounded-3xl bg-card p-5 shadow-card">
        <CloudOff className="size-6 text-muted-foreground" aria-hidden />
        <h1 className="display mt-4 text-2xl">You’re offline</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">Reconnect to open your ledger. Drafts you kept in this tab will be available to review when you return.</p>
        <Retry />
      </section>
    </main>
  );
}
