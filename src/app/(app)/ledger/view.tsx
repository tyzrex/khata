"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useKhata } from "@/components/khata-provider";
import { Ledger } from "@/components/ledger";
import { BulkReceiptDialog } from "@/components/splits/bulk-receipt-dialog";
import { filterTransactions, ledgerQuery, readLedgerFilters } from "@/lib/url-state";

/** Filters come from the URL, so a filtered view can be bookmarked or shared and survives a reload. */
export function LedgerPage() {
  const khata = useKhata();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = readLedgerFilters(params);
  const [bulkOpen, setBulkOpen] = useState(false);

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
