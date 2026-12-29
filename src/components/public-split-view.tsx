"use client";
import { useQuery } from "@tanstack/react-query";
import { Mark } from "@/components/mark";
import { requestJson } from "@/lib/api-client";
import type { QuickSplitResult } from "@/lib/quick-split";

export function PublicSplitView({ token }: { token: string }) {
  const { data, isPending, isError } = useQuery({ queryKey: ["public-split", token], queryFn: () => requestJson<{ bill: QuickSplitResult }>(`/api/public-splits/${encodeURIComponent(token)}`), retry: false });
  const bill = data?.bill;
  const money = (amount: number) => `${amount.toFixed(2)} ${bill?.currency ?? ""}`;
  return <main className="mx-auto min-h-dvh max-w-2xl space-y-5 px-4 py-8"><div className="flex items-center gap-2"><Mark className="size-9" /><span className="font-semibold">Khata · Shared bill</span></div>{isPending ? <p>Loading bill…</p> : isError || !bill ? <p>This bill is unavailable or its link has been revoked.</p> : <><header><h1 className="break-words text-2xl font-semibold">{bill.title}</h1><p className="mt-1 text-sm text-muted-foreground">Paid by {bill.paidBy} · {money(bill.total)}</p></header><section className="rounded-3xl bg-card p-5 shadow-card"><h2 className="font-semibold">Each person’s share</h2><ul className="mt-3 divide-y divide-border">{bill.shares.map((share) => <li key={share.name} className="flex items-center justify-between gap-3 py-3"><span className="min-w-0 break-words">{share.name}<span className="block text-xs text-muted-foreground">{share.name === bill.paidBy ? "Paid the bill · own share" : `Owes ${bill.paidBy}`}</span></span><strong className="shrink-0 tabular-nums">{money(share.amount)}</strong></li>)}</ul></section><section className="rounded-3xl bg-card p-5 shadow-card"><h2 className="font-semibold">Items</h2><ul className="mt-3 divide-y divide-border">{bill.items.map((item, index) => <li key={index} className="py-3"><div className="flex justify-between gap-3"><span className="min-w-0 break-words">{item.description}</span><span className="shrink-0 tabular-nums">{money(item.amount)}</span></div><p className="mt-1 break-words text-xs text-muted-foreground">{item.splits.map((split) => `${split.name}: ${money(split.amount)}`).join(" · ")}</p></li>)}</ul></section><p className="text-xs text-muted-foreground">This is a read-only bill summary. It does not record or transfer payments.</p></>}</main>;
}
