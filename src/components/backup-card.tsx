"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { DatabaseBackup, Download, Upload } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import { requestJson } from "@/lib/api-client";
import { useBookPreferences } from "@/components/khata-provider";
import { CURRENCIES } from "@/lib/constants";
import { toast } from "@/lib/status";
import { BACKUP_JSON_LIMIT, BACKUP_UPLOAD_LIMIT, backupSchema, type Backup } from "@/lib/backup-schema";
async function uploadBody(backup: Backup) {
  const blob = new Blob([JSON.stringify(backup)], { type: "application/json" });
  if (blob.size > BACKUP_JSON_LIMIT) throw new Error("Over 32 MB. Use the administrative restore command.");
  if (blob.size <= BACKUP_UPLOAD_LIMIT) return blob;
  if (typeof CompressionStream === "undefined") throw new Error("Use a browser with gzip support for this backup.");
  const compressed = await new Response(blob.stream().pipeThrough(new CompressionStream("gzip"))).blob();
  if (compressed.size > BACKUP_UPLOAD_LIMIT) throw new Error("Over 4 MB compressed. Use the administrative restore command.");
  return new Blob([compressed], { type: "application/gzip" });
}

export function BackupCard() {
  const prefs = useBookPreferences();
  const [legacyCurrency, setLegacyCurrency] = useState("");
  const router = useRouter();
  const client = useQueryClient();
  const [backup, setBackup] = useState<Backup | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  async function download() {
    setPending(true);
    setError("");
    try {
      const data = await requestJson<Backup>("/api/backup", { timeoutMs: 120_000 });
      const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `khata-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (!backupSchema.safeParse(data).success) throw new Error("Downloaded archive exceeds the supported backup format. Keep a database snapshot and contact the administrator.");
      await uploadBody(data);
      toast.success("Backup downloaded. It fits the web restore limit.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Backup failed.");
    } finally {
      setPending(false);
    }
  }
  async function read(file?: File) {
    setBackup(null);
    setLegacyCurrency("");
    setError("");
    if (!file) return;
    try {
      if (file.size > BACKUP_JSON_LIMIT) throw new Error("Over 32 MB. Use the administrative restore command.");
      const parsed = backupSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) throw new Error("This file is not a supported Khata backup.");
      setBackup(parsed.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read backup.");
    }
  }
  async function restore() {
    if (!backup) return;
    setPending(true);
    setError("");
    try {
      const body = await uploadBody({ ...backup, preferences: backup.preferences ?? { ...prefs, currency: legacyCurrency } });
      await requestJson("/api/backup", { method: "POST", body, timeoutMs: 120_000 });
      toast.success("Book restored");
      setBackup(null);
      await client.invalidateQueries();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Restore failed.");
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="rounded-3xl bg-card p-5 shadow-card">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground" aria-hidden>
          <DatabaseBackup className="size-4" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[15px] leading-6 font-semibold tracking-[-0.015em] text-display">Full book backup</h2>
          <p className="mt-0.5 max-w-3xl text-[13px] leading-5 text-muted-foreground">
            Region, accounts, entries, owned groups, comments, splits, journal, budgets, bills, shifts, savings goals and groceries. Joined groups come as a readable archive.
            Keep this file private. It contains financial and payment details in plain text. Logins, keys and group access are excluded.
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button type="button" disabled={pending} onClick={() => void download()}>
          <Download className="size-4" />
          Download backup
        </Button>
        <label className={cn(buttonVariants({ variant: "outline" }), "cursor-pointer", pending && "pointer-events-none opacity-40")}>
          <Upload className="size-4" />
          Restore from file
          <input className="sr-only" type="file" accept="application/json,.json" disabled={pending} onChange={(e) => void read(e.target.files?.[0])} />
        </label>
      </div>
      {backup ? (
        <div className="mt-4 rounded-xl border border-border bg-secondary/50 p-4">
          <p className="text-sm font-semibold text-display">Restore preview</p>
          <p className="mt-1 text-sm">
            {backup.data.transactions.length} transactions · {backup.data.accounts.length} accounts · {backup.data.sharedExpenses.length} shared expenses ·{" "}
            {backup.data.settlements.length} settlements · {backup.data.workShifts.length} shifts · {backup.data.pantryItems.length} pantry items
          </p>
          {backup.preferences ? <p className="text-sm">{backup.preferences.currency} · {backup.preferences.timezone} · {backup.preferences.locale}</p> : (
            <label className="my-3 grid gap-1 text-sm">
              Older backup • choose its original base currency
              <select className="rounded-lg border bg-background p-2" value={legacyCurrency} onChange={(event) => setLegacyCurrency(event.target.value)}>
                <option value="">Select original currency</option>
                {CURRENCIES.map(({ code }) => <option key={code} value={code}>{code}</option>)}
              </select>
            </label>
          )}
          <p className="text-sm">
            Restoring replaces the destination region settings. Older backups keep the current locale and timezone.
          </p>
          <p className="my-3 text-sm text-muted-foreground">
            Restore requires an empty book and replaces its default accounts and categories. It creates private copies of your owned groups. Friends must be
            invited again. Joined group memberships are not restored.
          </p>
          <Button type="button" disabled={pending || (!backup.preferences && !legacyCurrency)} onClick={() => void restore()}>
            {pending ? "Restoring…" : "Restore into this empty book"}
          </Button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
