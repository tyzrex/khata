"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useKhata } from "@/components/khata-provider";
import { Ledger } from "@/components/ledger";
import { BulkReceiptDialog } from "@/components/splits/bulk-receipt-dialog";
import { requestJson } from "@/lib/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/status";
import type { TransactionDto } from "@/lib/types";
import { filterTransactions, ledgerQuery, readLedgerFilters } from "@/lib/url-state";

/** Filters come from the URL, so a filtered view can be bookmarked or shared and survives a reload. */
export function LedgerPage() {
  const khata = useKhata();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = readLedgerFilters(params);
  const [bulkOpen, setBulkOpen] = useState(false);

  const client = useQueryClient();
  async function apply(items: TransactionDto[], change: { action: string; category?: string; budgetMonths?: number }) {
    if (items.length > 500) throw new Error("Select at most 500 entries per batch.");
    const entries = items.map(({ id, updatedAt }) => ({ id, updatedAt }));
    const result = await requestJson<{ changed: number }>("/api/transactions/bulk", {
      method: "POST", json: { entries, change }, timeoutMs: 120_000,
    });
    await client.invalidateQueries();
    toast.success(`${change.action === "delete" ? "Deleted" : "Updated"} ${result.changed} ${result.changed === 1 ? "entry" : "entries"}`);
  }

  return (
    <>
      <Ledger
        transactions={filterTransactions(khata.ledger.transactions, filters)}
        categories={khata.ledger.categories}
        accounts={khata.ledger.accounts}
        filters={filters}
        links={khata.shares.book.links}
        onFilter={(next) => router.replace(`${pathname}${ledgerQuery(next)}`, { scroll: false })}
        onEdit={khata.openEdit}
        onAddReceipt={(transaction) => khata.openEdit(transaction, { openReceipt: true })}
        onAdd={khata.openAdd}
        onBulkReceipts={() => setBulkOpen(true)}
        onBulkUpdate={(items, patch) => apply(items, { action: patch.category ? "category" : "spread", ...patch })}
        onBulkDelete={(items) => apply(items, { action: "delete" })}
      />
      <BulkReceiptDialog
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        today={khata.today}
        accounts={khata.ledger.accounts}
        categories={khata.ledger.categories}
        transactions={khata.ledger.transactions}
        onSaveTransaction={khata.ledger.saveTransaction}
      />
    </>
  );
}
