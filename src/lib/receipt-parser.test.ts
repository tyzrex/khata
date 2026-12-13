import assert from "node:assert/strict";
import test from "node:test";
import { extractAttachmentFiles, isSupportedReceiptFile } from "@/lib/image-resize";
import { applyReceiptDiscounts, normalizeParsedReceipt, parseReceiptText } from "@/lib/receipt-parser";
import { decryptSecret, encryptSecret, maskApiKey } from "@/server/receipt-crypto";

test("encryptSecret and decryptSecret round-trip and mask API keys safely", () => {
  const env = { NODE_ENV: "production", BETTER_AUTH_SECRET: "a-very-long-random-secret-value-over-32-chars" };
  const token = "AIzaSyExampleKey1234567890ABCD";
  const encrypted = encryptSecret(token, env);
  assert.ok(encrypted.startsWith("v1:"));
  assert.equal(encrypted.includes(token), false);
  assert.equal(decryptSecret(encrypted, env), token);
  assert.equal(maskApiKey(token), "AIza…ABCD");
  assert.equal(maskApiKey("short"), "••••");
  assert.throws(() => encryptSecret(token, { NODE_ENV: "production" }), /BETTER_AUTH_SECRET/);
});

test("parseReceiptText parses German supermarket eBons with Pfand and discounts", () => {
  const receipt = parseReceiptText(`
    REWE Markt GmbH
    29.11.2026  14:22
    Bio Hafermilch          1,99 B
    Bananen                 1,49 B
    Wasser + Pfand          0,25 A
    Leergut Pfand          -0,25 A
    REWE Bonus Rabatt      -1,00 B
    SUMME EUR               2,48
    EC-KARTE                2,48
    MWST 7%                 0,16
  `);
  assert.equal(receipt.merchant, "REWE Markt GmbH");
  assert.equal(receipt.date, "2026-11-29");
  assert.equal(receipt.currency, "EUR");
  assert.equal(receipt.category, "Shopping");
  assert.equal(receipt.discountTotal, 1.25);
  assert.equal(receipt.total, 2.48);
  const itemsSum = Math.round(receipt.items.reduce((sum, item) => sum + item.amount, 0) * 100) / 100;
  assert.equal(itemsSum, 2.48);
  assert.ok(receipt.items.every((item) => item.amount > 0));
});

test("parseReceiptText extracts tip and normalizeParsedReceipt clamps invalid fields", () => {
  const bill = parseReceiptText(`
    Burger Kitchen
    2026-11-28
    Smash Burger     14.50
    Fries             4.50
    Tip               3.00
    Total USD        22.00
  `);
  assert.equal(bill.merchant, "Burger Kitchen");
  assert.equal(bill.date, "2026-11-28");
  assert.equal(bill.currency, "USD");
  assert.equal(bill.category, "Food");
  assert.equal(bill.taxTip, 3);
  assert.equal(bill.total, 22);

  const normalized = normalizeParsedReceipt({
    merchant: "DM Drogerie",
    date: "bad-date",
    currency: "eur",
    items: [
      { description: "Shampoo", amount: 4 },
      { description: "Soap", amount: 2 },
      { description: "Coupon", amount: -1.5 },
    ],
  });
  assert.equal(normalized.date, null);
  assert.equal(normalized.currency, "EUR");
  assert.equal(normalized.discountTotal, 1.5);
  assert.equal(applyReceiptDiscounts(normalized.items).items.reduce((s, i) => s + i.amount, 0), 4.5);
});

test("parseReceiptText and normalizeParsedReceipt detect varied receipt dates and classify butter/fish at parse time", () => {
  const rewe = parseReceiptText(`
    REWE Markt
    Datum: 13. 12. 2026
    Deutsche Markenbutter 250g   2,29 B
    Wildlachsfilet               4,99 B
    Milka Schokolade             1,49 B
    SUMME EUR                    8,77
  `);
  assert.equal(rewe.date, "2026-12-13");
  assert.equal(rewe.items[0]?.category, "dairy");
  assert.equal(rewe.items[1]?.category, "meat_seafood");
  assert.equal(rewe.items[2]?.category, "chocolates_desserts");

  const slashed = normalizeParsedReceipt({
    merchant: "Lidl",
    date: "05/12/26",
    items: [{ description: "Backfisch", amount: 3.49 }],
  });
  assert.equal(slashed.date, "2026-12-05");
  assert.equal(slashed.items[0]?.category, "meat_seafood");
});

test("extractAttachmentFiles reads dropped files and clipboard item screenshots cleanly", () => {
  const png = new File(["png"], "netto-receipt.png", { type: "image/png" });
  const pdf = new File(["pdf"], "ebon.pdf", { type: "application/pdf" });
  const txt = new File(["txt"], "notes.txt", { type: "text/plain" });

  assert.equal(isSupportedReceiptFile(png, true), true);
  assert.equal(isSupportedReceiptFile(pdf, true), true);
  assert.equal(isSupportedReceiptFile(pdf, false), false);
  assert.equal(isSupportedReceiptFile(txt, true), false);

  const fromFiles = extractAttachmentFiles({
    files: [png, txt, pdf] as unknown as FileList,
    items: [] as unknown as DataTransferItemList,
  });
  assert.equal(fromFiles.length, 2);
  assert.equal(fromFiles[0]?.name, "netto-receipt.png");
  assert.equal(fromFiles[1]?.name, "ebon.pdf");

  const fromClipboardItems = extractAttachmentFiles(
    {
      files: [] as unknown as FileList,
      items: [
        { kind: "string", getAsFile: () => null },
        { kind: "file", getAsFile: () => png },
      ] as unknown as DataTransferItemList,
    },
    { allowPdf: false },
  );
  assert.equal(fromClipboardItems.length, 1);
  assert.equal(fromClipboardItems[0]?.name, "netto-receipt.png");
});
