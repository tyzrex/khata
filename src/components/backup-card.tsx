"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { DatabaseBackup, Download, Upload } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import { requestJson } from "@/lib/api-client";
import { backupSchema, type Backup } from "@/lib/backup-schema";
export function BackupCard() {
  const router = useRouter();
  const client = useQueryClient();
  const [backup, setBackup] = useState<Backup | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  async function download() {
    setPending(true);
    setError("");
    try {
      const data = await requestJson<Backup>("/api/backup");
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `khata-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Backup failed.");
    } finally {
      setPending(false);
    }
  }
  async function read(file?: File) {
    setBackup(null);
    setError("");
    if (!file) return;
    try {
      if (file.size > 4_000_000) throw new Error("Restore accepts files up to 4 MB.");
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
      await requestJson("/api/backup", { method: "POST", json: backup });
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
            Accounts, categories, entries, owned groups, friends, splits, settlements, journal, budgets and bills. Joined groups come as a readable archive.
            Logins, API keys, invitations and group access are never included.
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
            {backup.data.settlements.length} settlements
          </p>
          <p className="my-3 text-sm text-muted-foreground">
            Restore requires an empty book and replaces its default accounts and categories. It creates private copies of your owned groups; friends must be
            invited again. Joined group memberships are not restored.
          </p>
          <Button type="button" disabled={pending} onClick={() => void restore()}>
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
