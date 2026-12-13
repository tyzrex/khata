"use client";

import { computeAccountSummaries, type AccountSummary } from "@/lib/dashboard";
import { AccountsView } from "@/components/accounts-view";
import { useKhata } from "@/components/khata-provider";
import { useLiveFxRates } from "@/components/use-fx";
import { useMoneyFormat } from "@/components/use-money-format";

export function AccountsPage() {
  const { ledger } = useKhata();
  const fmt = useMoneyFormat();
  const hasForeign = ledger.accounts.some((account) => Boolean(account.currency && account.currency.toUpperCase() !== fmt.currency));
  const fxQuery = useLiveFxRates(fmt.currency, hasForeign);

  const usage: Record<string, { count: number; summary?: AccountSummary }> = {};
  for (const transaction of ledger.transactions) {
    const entry = (usage[transaction.account] ??= { count: 0 });
    entry.count += 1;
    if (transaction.destinationAccount) (usage[transaction.destinationAccount] ??= { count: 0 }).count += 1;
  }

  for (const summary of computeAccountSummaries(
    ledger.transactions.filter((t) => t.date <= ledger.summary.today),
    ledger.accounts,
    fmt.currency,
    fxQuery.data?.rates ?? {},
  )) {
    (usage[summary.account] ??= { count: 0 }).summary = summary;
  }

  return (
    <AccountsView
      accounts={ledger.accounts}
      usage={usage}
      fxLoading={hasForeign && fxQuery.isPending}
      onSave={ledger.saveAccount}
      onDelete={ledger.removeAccount}
    />
  );
}
