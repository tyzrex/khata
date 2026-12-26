"use client";

import { FileSpreadsheet, Landmark, Upload } from "lucide-react";
import { useMemo, useState } from "react";
import { useKhata } from "@/components/khata-provider";
import { useDateFormat } from "@/components/use-date-style";
import { useLiveFxRates } from "@/components/use-fx";
import { useMoneyFormat } from "@/components/use-money-format";
import { Button, buttonVariants } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { bankMatchKey, rankBankMatches } from "@/lib/bank-matching";
import { parseBankCsv, type BankStatement } from "@/lib/bank-csv";
import { formatMoney } from "@/lib/format";
import { rateToBase } from "@/lib/fx";
import { toast } from "@/lib/status";
import type { ImportResult } from "@/lib/types";
import { cn } from "cn";

const PREVIEW = 8;

/** Turns a German bank's CSV export into ledger entries, with a preview to fix categories first. */
export function BankImportCard({ onImport }: { onImport: (payload: unknown) => Promise<ImportResult> }) {
  const { ledger } = useKhata();
  const fmt = useMoneyFormat();
  const dates = useDateFormat();
  const [account, setAccount] = useState(ledger.accounts[0]?.name ?? "Girokonto");
  const [statement, setStatement] = useState<BankStatement | null>(null);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const selectedAccountObj = ledger.accounts.find((a) => a.name === account);
  const accountCurrency = (selectedAccountObj?.currency || fmt.currency).toUpperCase();
  const isForeignAccount = accountCurrency !== fmt.currency;
  const fxQuery = useLiveFxRates(fmt.currency, isForeignAccount);
  const fxRate = isForeignAccount ? rateToBase(accountCurrency, fmt.currency, fxQuery.data?.rates ?? {}) : null;
  const categoryNames = ledger.categories.map((c) => c.name);
  const colorOf = new Map(ledger.categories.map((c) => [c.name, c.color]));

  async function read(file: File | undefined) {
    setError(null);
    setStatement(null);
    setChoices({});
    setShowAll(false);
    if (!file) return;
    setFileName(file.name);
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error("That file is over 5 MB. Export a shorter date range.");
      const buffer = await file.arrayBuffer();
      // Older Sparkasse and Commerzbank exports are Windows-1252, not UTF-8.
      let text = new TextDecoder("utf-8").decode(buffer);
      if (text.includes("\uFFFD")) text = new TextDecoder("windows-1252").decode(buffer);
      const parsed = parseBankCsv(text, categoryNames, accountCurrency, {
        accountNames: ledger.accounts.map((a) => a.name),
        currentAccount: account,
      });
      if (parsed.rows.length === 0) throw new Error(`No booked ${accountCurrency} entries found in that file.`);
      if (parsed.rows.length > 500) throw new Error("Choose a shorter statement with up to 500 booked entries.");
      // Each bank statement contributes only its own side, even when both accounts are known.
      setStatement({ ...parsed, rows: parsed.rows.map((row) => row.type !== "transfer" ? row : {
        ...row, destinationAccount: undefined, transferDirection: row.transferDirection ?? "out",
      }) });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not read that file.");
    }
  }

  function setCategory(index: number, category: string) {
    setStatement((current) => (current ? { ...current, rows: current.rows.map((row, i) => (i === index ? { ...row, category } : row)) } : current));
  }

  function toggleTransfer(index: number) {
    if (!statement) return;
    const rows = [...statement.rows];
    const row = rows[index];
    const incoming = row.type === "income" || row.transferDirection === "in";
    const type = row.type === "transfer" ? (incoming ? "income" : "expense") : "transfer";
    const category = ledger.categories.find((entry) => entry.kind === type)?.name ?? (type === "transfer" ? "Transfer" : "Other");
    setChoices(({ [row.externalId]: _, ...remaining }) => {
      void _;
      return remaining;
    });
    rows[index] = { ...row, category, type, transferDirection: type === "transfer" ? (incoming ? "in" : "out") : undefined };
    setStatement({ ...statement, rows });
  }

  const imported = useMemo(() => new Set(
    ledger.transactions.filter((entry) => entry.account === account)
      .flatMap((entry) => [entry.externalId, entry.bankLineKey, entry.bankLegacyKey]),
  ), [ledger.transactions, account]);
  const accountId = selectedAccountObj?.id ?? "";
  const preview = useMemo(() => (statement?.rows ?? []).map((row, index) => {
    const seen = bankMatchKey(row, accountId).some((key) => imported.has(key));
    const candidates = seen ? [] : rankBankMatches({ ...row, account, currency: accountCurrency }, ledger.transactions);
    return { row, index, seen, candidates };
  }).sort((a, b) => Number(b.candidates.length > 0) - Number(a.candidates.length > 0)), [
    account, accountCurrency, accountId, imported, ledger.transactions, statement,
  ]);
  const duplicates = preview.filter(({ seen }) => seen).length;
  const undecided = preview.filter(({ row, candidates }) => candidates.length > 0 && !choices[row.externalId]).length;
  const selectedIds = new Set(Object.values(choices).filter((choice) => choice !== "new"));
  const chosenMatches = preview.filter(({ row, candidates }) => candidates.some((entry) => entry.id === choices[row.externalId])).length;

  async function submit() {
    if (!statement || pending || undecided) return;
    if (isForeignAccount && !fxRate) {
      setError(`Live ${accountCurrency} → ${fmt.currency} exchange rate is not loaded yet. Try again in a moment.`);
      return;
    }
    setPending(true);
    try {
      const payload = {
        transactions: preview.map(({ row, candidates }) => {
          const chosen = candidates.find((candidate) => candidate.id === choices[row.externalId]);
          if (!chosen && choices[row.externalId] && choices[row.externalId] !== "new") {
            throw new Error("An entry changed while you were reviewing. Choose the match again.");
          }
          return {
            ...row,
            currency: accountCurrency,
            ...(isForeignAccount && fxRate ? { foreignAmount: row.amount, fxRate } : {}),
            account,
            source: "csv",
            ...(chosen && { match: { entryId: chosen.id, updatedAt: chosen.updatedAt } }),
          };
        }),
      };
      if (new Blob([JSON.stringify(payload)]).size > 1_000_000) throw new Error("Choose a shorter statement. This import exceeds 1 MB.");
      const result = await onImport(payload);
      toast.success(`${result.created} new, ${result.matched ?? 0} matched, ${result.unchanged ?? 0} already imported${result.invalid?.length ? `, ${result.invalid.length} skipped` : ""}`);
      setStatement(null);
      setFileName("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Import failed.");
    } finally {
      setPending(false);
    }
  }

  const out = statement?.rows.filter((row) => row.type === "expense") ?? [];
  const into = statement?.rows.filter((row) => row.type === "income") ?? [];
  const transfers = statement?.rows.filter((row) => row.type === "transfer") ?? [];
  const visible = showAll ? preview : preview.slice(0, PREVIEW);
  const showRowMoney = (amount: number, style: "plain" | "in" | "out" = "plain") =>
    fmt.hidden ? "XXXX.XX" : formatMoney(amount, { currency: accountCurrency, locale: fmt.locale, style });

  return (
    <section className="rounded-3xl bg-card p-5 shadow-card">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground" aria-hidden>
          <Landmark className="size-4" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[15px] leading-6 font-semibold tracking-[-0.015em] text-display">Import a bank statement</h2>
          <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">
            A CSV export from your bank. Sparkasse, DKB, ING, N26, USD cards, and other statements are detected from their columns. Reads amounts in {accountCurrency} (matching the chosen account), detects internal transfers, and skips previously imported lines to preserve your edits.
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-[14rem_minmax(0,1fr)]">
        <label className="grid gap-1.5">
          <span className="text-[12px] font-medium text-muted-foreground">Into account</span>
          <Select value={account} items={Object.fromEntries(ledger.accounts.map((a) => [a.name, a.name]))} onValueChange={(value) => { if (value && value !== account) { setAccount(value); setStatement(null); setChoices({}); setFileName(""); } }}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ledger.accounts.map((a) => (
                <SelectItem key={a.id} value={a.name}>
                  {a.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <div className="grid gap-1.5">
          <span className="text-[12px] font-medium text-muted-foreground">Statement file</span>
          <label className={cn(buttonVariants({ variant: "outline" }), "cursor-pointer justify-start", pending && "pointer-events-none opacity-40")}>
            <Upload className="size-4" />
            <span className="truncate">{fileName || "Choose a CSV file"}</span>
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void read(e.target.files?.[0])} />
          </label>
        </div>
      </div>

      {error ? <p role="alert" className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-[13px] font-medium text-destructive">{error}</p> : null}

      {statement ? (
        <div className="mt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-secondary/70 px-3.5 py-2.5 text-[13px]">
            <span className="flex items-center gap-2 text-display">
              <FileSpreadsheet className="size-4 text-muted-foreground" />
              <span className="font-medium">{statement.bank}</span>
              <span className="text-muted-foreground">
                · {out.length} out ({showRowMoney(out.reduce((s, r) => s + r.amount, 0))}) · {into.length} in ({showRowMoney(into.reduce((s, r) => s + r.amount, 0))})
                {transfers.length ? ` · ${transfers.length} transfer${transfers.length === 1 ? "" : "s"}` : ""}
                {statement.skipped ? ` · ${statement.skipped} left out` : ""}
              </span>
            </span>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{duplicates} previously imported. Choose which entries match your ledger. Transfers affect only {account}.</p>
          {undecided > 0 && <p className="mt-2 text-sm text-display" role="status">{undecided} possible {undecided === 1 ? "match" : "matches"} to review.</p>}
          <ul className="mt-2 flex flex-col divide-y divide-border">
            {visible.map(({ row, index, candidates, seen }) => (
              <li key={row.externalId} className="flex flex-wrap items-center gap-2 py-2">
                <span className="w-28 shrink-0 text-[12px] whitespace-nowrap text-muted-foreground">{dates.entry(row.date)}</span>
                <span className="min-w-28 flex-1 overflow-hidden">
                  <span className="block truncate text-[13px] font-medium text-display">{row.merchant}</span>
                  {row.note ? <span className="block truncate text-[11px] text-muted-foreground">{row.note}</span> : null}
                </span>
                <Button type="button" size="xs" variant="outline" disabled={pending || seen || (Boolean(choices[row.externalId]) && choices[row.externalId] !== "new")} onClick={() => toggleTransfer(index)}>
                  {seen ? "Already imported" : row.type === "transfer" ? `Transfer ${row.transferDirection}` : row.type}
                </Button>
                <Select disabled={pending || seen || (Boolean(choices[row.externalId]) && choices[row.externalId] !== "new")} value={row.category} items={Object.fromEntries(categoryNames.map((name) => [name, name]))} onValueChange={(value) => typeof value === "string" && setCategory(index, value)}>
                  <SelectTrigger aria-label={`Category for ${row.merchant}`} size="sm" className="w-36 shrink-0">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: colorOf.get(row.category) ?? "var(--input)" }} />
                      <SelectValue />
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    {categoryNames.map((name) => (
                      <SelectItem key={name} value={name}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className={cn("w-24 shrink-0 text-right text-[13px] font-semibold tabular-nums", row.type === "income" ? "text-credit" : "text-display")}>
                  {showRowMoney(row.amount, row.type === "income" ? "in" : row.type === "expense" ? "out" : "plain")}
                </span>
                {candidates.length > 0 && (
                  <label className="grid w-full min-w-0 gap-1 text-xs text-muted-foreground">
                    Existing entry for {row.merchant}
                    <select className="min-h-11 w-full rounded-lg border border-border bg-background px-2 text-sm text-display"
                      disabled={pending} value={choices[row.externalId] ?? ""}
                      onChange={(event) => {
                        const value = event.target.value;
                        setChoices((current) => ({ ...current, [row.externalId]: value }));
                      }}>
                      <option value="">Review possible match</option>
                      <option value="new">Import as a new entry</option>
                      {candidates.map((candidate) => (
                        <option key={candidate.id} value={candidate.id}
                          disabled={selectedIds.has(candidate.id) && choices[row.externalId] !== candidate.id}>
                          {candidate.merchant} · {dates.entry(candidate.date)} · {candidate.category}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            {statement.rows.length > PREVIEW ? (
              <Button type="button" variant="ghost" size="sm" className="px-1 text-interactive" onClick={() => setShowAll((value) => !value)}>
                {showAll ? "Show fewer" : `Review all ${statement.rows.length} lines`}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setStatement(null)}>
                Cancel
              </Button>
              <Button type="button" disabled={pending || undecided > 0} onClick={() => void submit()}>
                {pending ? "Importing" : chosenMatches ? `Import and match ${chosenMatches}` : `Import ${statement.rows.length} ${statement.rows.length === 1 ? "line" : "lines"}`}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
