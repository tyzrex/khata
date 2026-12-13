"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useKhata } from "@/components/khata-provider";
import { Ledger } from "@/components/ledger";
import { BulkReceiptDialog } from "@/components/splits/bulk-receipt-dialog";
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

  async function handleBulkUpdate(items: TransactionDto[], patch: { category?: string; budgetMonths?: number }) {
    for (const item of items) {
      await khata.ledger.saveTransaction(
        {
          date: item.date,
          type: item.type,
          amount: item.foreignAmount ?? item.amount,
          currency: item.currency,
          ...(item.foreignAmount != null && item.fxRate != null ? { foreignAmount: item.foreignAmount, fxRate: item.fxRate } : {}),
          ...(item.type === "transfer"
            ? {
                destinationAccount: item.destinationAccount ?? undefined,
                transferDirection: item.transferDirection ?? "out",
              }
            : {}),
          category: patch.category ?? item.category,
          merchant: item.merchant,
          account: item.account,
          note: item.note,
          budgetMonths: item.type === "expense" ? (patch.budgetMonths ?? item.budgetMonths ?? 1) : 1,
        },
        item.id,
      );
    }
    toast.success(`Updated ${items.length} ${items.length === 1 ? "entry" : "entries"}`);
  }

  async function handleBulkDelete(ids: string[]) {
    for (const id of ids) {
      await khata.ledger.removeTransaction(id);
    }
    toast.success(`Deleted ${ids.length} ${ids.length === 1 ? "entry" : "entries"}`);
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
        onBulkUpdate={handleBulkUpdate}
        onBulkDelete={handleBulkDelete}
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
