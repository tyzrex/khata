import assert from "node:assert/strict";
import test from "node:test";
import { computeAccountSummaries } from "@/lib/dashboard";
import { convertFromBase, convertToBase, effectiveAccountCurrency, rateToBase } from "@/lib/fx";

test("effectiveAccountCurrency, rateToBase, convertToBase and convertFromBase", () => {
  assert.equal(effectiveAccountCurrency({ currency: null }, "EUR"), "EUR");
  assert.equal(effectiveAccountCurrency({ currency: "usd" }, "EUR"), "USD");

  // 1 EUR = 1.052632 USD  =>  1 USD ≈ 0.95 EUR
  const rates = { EUR: 1, USD: 1.052632 };
  const usdToEur = rateToBase("USD", "EUR", rates);
  assert.equal(usdToEur, 0.95);
  assert.equal(rateToBase("EUR", "EUR", rates), 1);
  assert.equal(rateToBase("XYZ", "EUR", rates), null);
  assert.equal(convertToBase(100, "USD", "EUR", rates), 95);
  assert.equal(convertFromBase(95, "USD", "EUR", rates), 100);
});

test("computeAccountSummaries keeps USD card in native USD and converts expected balance with live FX", () => {
  const rates = { EUR: 1, USD: 1.052632 }; // 1 USD = 0.95 EUR
  const accounts = [
    { name: "DKB", sortOrder: 0, openingBalance: 1000, currency: null },
    { name: "Dollar Card", sortOrder: 1, openingBalance: 500, currency: "USD" },
  ];
  const rows = [
    {
      date: "2026-12-10",
      type: "transfer" as const,
      amount: 95,
      currency: "USD",
      foreignAmount: 100,
      category: "Transfer",
      merchant: "Top up USD card",
      account: "DKB",
      destinationAccount: "Dollar Card",
    },
    {
      date: "2026-12-11",
      type: "expense" as const,
      amount: 19,
      currency: "USD",
      foreignAmount: 20,
      category: "Shopping",
      merchant: "App Store",
      account: "Dollar Card",
    },
  ];

  const summaries = computeAccountSummaries(rows, accounts, "EUR", rates);
  const dkb = summaries.find((a) => a.account === "DKB")!;
  const usd = summaries.find((a) => a.account === "Dollar Card")!;

  assert.equal(dkb.currency, "EUR");
  assert.equal(dkb.isForeign, false);
  assert.equal(dkb.nativeBalance, 905);
  assert.equal(dkb.expectedBaseBalance, 905);

  assert.equal(usd.currency, "USD");
  assert.equal(usd.isForeign, true);
  assert.equal(usd.nativeCredits, 100);
  assert.equal(usd.nativeSpent, 20);
  assert.equal(usd.nativeBalance, 580);
  assert.equal(usd.rateToBase, 0.95);
  assert.equal(usd.expectedBaseBalance, 551);
  assert.equal(usd.estimatedWithLiveFx, true);
});
