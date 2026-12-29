"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { ReceiptScanPanel } from "@/components/splits/receipt-scan-panel";
import { useMoneyFormat } from "@/components/use-money-format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requestJson } from "@/lib/api-client";
import { calculateQuickSplit, quickSplitInput, type QuickSplitResult } from "@/lib/quick-split";
import { IDEMPOTENCY_HEADER, submitOnce } from "@/lib/submit-once";

type Item = { id: string; description: string; amount: string; people: string[] };
type Saved = { id: string; bill: QuickSplitResult; createdAt: string };
const newItem = (people: string[]): Item => ({ id: crypto.randomUUID(), description: "", amount: "", people });
const money = (amount: number, currency: string) => `${amount.toFixed(2)} ${currency}`;

export function QuickSplitView() {
  const fmt = useMoneyFormat();
  const client = useQueryClient();
  const [title, setTitle] = useState("");
  const [currency, setCurrency] = useState(fmt.currency);
  const [names, setNames] = useState("");
  const [payer, setPayer] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [link, setLink] = useState("");
  const [linkId, setLinkId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const people = names.split(",").map((name) => name.trim()).filter(Boolean);
  const query = useQuery({ queryKey: ["quick-splits"], queryFn: () => requestJson<{ splits: Saved[] }>("/api/quick-splits") });
  const draft = { title, currency, people, paidBy: payer, items: items.map((item) => ({ description: item.description, amount: Number(item.amount), people: item.people.filter((name) => people.includes(name)) })) };
  const parsed = quickSplitInput.safeParse(draft);
  const preview = parsed.success ? calculateQuickSplit(parsed.data) : null;

  function updateItem(id: string, patch: Partial<Item>) { setItems((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item)); }
  async function create() {
    setError(""); setNotice("");
    const result = quickSplitInput.safeParse(draft);
    if (!result.success) { setError(result.error.issues[0]?.message ?? "Check the bill details."); return; }
    setPending(true);
    try {
      const created = await submitOnce("quick-split", result.data, (key) => requestJson<{ id: string; path: string }>("/api/quick-splits", { method: "POST", headers: { [IDEMPOTENCY_HEADER]: key }, json: result.data }));
      setLink(new URL(created.path, window.location.origin).href);
      setLinkId(created.id);
      setNotice("Link created. Anyone with it can view this bill. Copy it now; creating another link later revokes this one.");
      await client.invalidateQueries({ queryKey: ["quick-splits"] });
    } catch (e) { setError(e instanceof Error ? e.message : "Could not create link."); }
    finally { setPending(false); }
  }
  async function changeLink(id: string, action: "renew" | "revoke") {
    if (!window.confirm(action === "revoke" ? "Revoke this link? Anyone with it will lose access." : "Create a new link? The previous link will stop working.")) return;
    setError(""); setNotice(""); setPending(true);
    try {
      if (action === "revoke") { await requestJson(`/api/quick-splits/${encodeURIComponent(id)}`, { method: "DELETE" }); if (linkId === id) { setLink(""); setLinkId(""); } setNotice("Link revoked."); }
      else { const result = await requestJson<{ path: string }>(`/api/quick-splits/${encodeURIComponent(id)}`, { method: "PATCH" }); setLink(new URL(result.path, window.location.origin).href); setLinkId(id); setNotice("New link created. The previous link no longer works."); }
      await client.invalidateQueries({ queryKey: ["quick-splits"] });
    } catch (e) { setError(e instanceof Error ? e.message : "Could not update link."); }
    finally { setPending(false); }
  }
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Splits" title="Quick split" description="Split a one-off bill by item and share a read-only link. No invitations or accounts needed for the people on the bill." />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section className="min-w-0 space-y-4 rounded-3xl bg-card p-4 shadow-card sm:p-5">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
            <label className="grid gap-1 text-sm">Bill name<Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Dinner at…" maxLength={160} /></label>
            <label className="grid gap-1 text-sm">Currency<Input value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} maxLength={3} /></label>
          </div>
          <label className="grid gap-1 text-sm">People <span className="text-xs text-muted-foreground">Separate names with commas, including the person who paid.</span><Input value={names} onChange={(e) => setNames(e.target.value)} placeholder="Alex, Sam, Priya" /></label>
          <label className="grid gap-1 text-sm">Paid by<select value={payer} onChange={(e) => setPayer(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"><option value="">Choose a person</option>{people.map((name, i) => <option key={`${name}-${i}`} value={name}>{name}</option>)}</select></label>
          <div className="border-t border-border pt-4"><h2 className="text-sm font-semibold">Bill items</h2><p className="mt-1 text-xs text-muted-foreground">Each item is divided equally between the people selected for it. Add tax or tip as another item.</p></div>
          <ReceiptScanPanel onParsed={(receipt) => {
            if (receipt.merchant) setTitle(receipt.merchant);
            if (receipt.currency) setCurrency(receipt.currency);
            const parsedItems = receipt.items.map((item) => ({ id: crypto.randomUUID(), description: item.description, amount: String(item.amount), people: [...people] }));
            if (receipt.taxTip > 0) parsedItems.push({ id: crypto.randomUUID(), description: "Tax and tip", amount: String(receipt.taxTip), people: [...people] });
            setItems(parsedItems);
            const total = parsedItems.reduce((sum, item) => sum + Number(item.amount), 0);
            setNotice(receipt.total != null && Math.abs(total - receipt.total) > 0.01 ? `The extracted items total ${total.toFixed(2)}, but the receipt total is ${receipt.total.toFixed(2)}. Check the items and discounts before sharing.` : "Check the extracted items and select who shared each one.");
          }} />
          <div className="space-y-3">{items.map((item, index) => <div key={item.id} className="space-y-2 rounded-xl border border-border p-3">
            <div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">{index + 1}</span><Input aria-label={`Item ${index + 1} description`} value={item.description} onChange={(e) => updateItem(item.id, { description: e.target.value })} placeholder="Item" maxLength={160} /><Input aria-label={`Item ${index + 1} amount`} className="w-24 shrink-0" type="number" min="0.01" step="0.01" inputMode="decimal" value={item.amount} onChange={(e) => updateItem(item.id, { amount: e.target.value })} placeholder="0.00" /><Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove item ${index + 1}`} onClick={() => setItems((current) => current.filter((row) => row.id !== item.id))}><Trash2 className="size-4" /></Button></div>
            <div className="flex flex-wrap gap-2" role="group" aria-label={`People sharing item ${index + 1}`}>{people.map((name, i) => <label key={`${name}-${i}`} className="flex items-center gap-1.5 rounded-lg bg-secondary px-2 py-1 text-xs"><input type="checkbox" checked={item.people.includes(name)} onChange={(e) => updateItem(item.id, { people: e.target.checked ? [...item.people, name] : item.people.filter((value) => value !== name) })} />{name}</label>)}{people.length ? <button type="button" className="px-2 text-xs text-interactive underline" onClick={() => updateItem(item.id, { people: [...people] })}>Select all</button> : <span className="text-xs text-muted-foreground">Add people above first.</span>}</div>
          </div>)}</div>
          <Button type="button" variant="outline" onClick={() => setItems((current) => [...current, newItem(people)])}><Plus className="size-4" /> Add item</Button>
          {preview && <div className="rounded-xl bg-secondary p-3"><h2 className="text-sm font-semibold">Preview · {money(preview.total, preview.currency)}</h2><ul className="mt-2 space-y-1 text-sm">{preview.shares.map((share) => <li key={share.name} className="flex justify-between gap-2"><span>{share.name}{share.name === payer ? " (paid)" : " owes " + payer}</span><span className="font-semibold tabular-nums">{money(share.amount, preview.currency)}</span></li>)}</ul></div>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
          <Button type="button" disabled={pending} onClick={() => void create()}>Create public link</Button>
          {link && <div className="grid gap-2 rounded-xl border border-border p-3"><label className="grid gap-1 text-sm">Share this link<Input readOnly value={link} onFocus={(e) => e.currentTarget.select()} /></label><Button type="button" variant="outline" onClick={() => { if (!navigator.clipboard) { setNotice("Select and copy the link above."); return; } void navigator.clipboard.writeText(link).then(() => setNotice("Link copied."), () => setNotice("Select and copy the link above.")); }}>Copy link</Button></div>}
        </section>
        <section className="space-y-3 rounded-3xl bg-card p-4 shadow-card sm:p-5"><h2 className="text-sm font-semibold">Your shared bills</h2><p className="text-xs text-muted-foreground">Links are read-only. Creating a replacement invalidates the old link.</p>{query.isPending ? <p className="text-sm text-muted-foreground">Loading…</p> : query.isError ? <p className="text-sm text-destructive">Could not load shared bills.</p> : !query.data?.splits.length ? <p className="text-sm text-muted-foreground">No shared bills yet.</p> : <ul className="space-y-3">{query.data.splits.map((split) => <li key={split.id} className="rounded-xl border border-border p-3"><p className="break-words text-sm font-medium">{split.bill.title}</p><p className="text-xs text-muted-foreground">{money(split.bill.total, split.bill.currency)}</p><div className="mt-2 flex flex-wrap gap-2"><Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => void changeLink(split.id, "renew")}>New link</Button><Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => void changeLink(split.id, "revoke")}>Revoke</Button></div></li>)}</ul>}</section>
      </div>
    </div>
  );
}
