import assert from "node:assert/strict";
import test from "node:test";
import { parseAmount, parseBankCsv, parseGermanDate } from "./bank-csv";

const categories = ["Rent", "Groceries", "Food", "Transport", "Bills", "Subscriptions", "Income", "Other"];

test("German and English amounts and dates both read", () => {
  assert.equal(parseAmount("-1.234,56"), -1234.56);
  assert.equal(parseAmount("12,30 €"), 12.3);
  assert.equal(parseAmount("-42.90"), -42.9);
  assert.equal(parseGermanDate("03.11.26"), "2026-11-03");
  assert.equal(parseGermanDate("3.11.2026"), "2026-11-03");
  assert.equal(parseGermanDate("2026-11-03"), "2026-11-03");
});

test("a Sparkasse CSV-CAMT export becomes categorised rows", () => {
  const csv = [
    '"Auftragskonto";"Buchungstag";"Valutadatum";"Buchungstext";"Verwendungszweck";"Beguenstigter/Zahlungspflichtiger";"Kontonummer/IBAN";"Betrag";"Waehrung"',
    '"DE123";"03.11.26";"03.11.26";"DAUERAUFTRAG";"Miete November";"Hausverwaltung Kiez";"DE456";"-950,00";"EUR"',
    '"DE123";"05.11.26";"05.11.26";"KARTENZAHLUNG";"REWE SAGT DANKE 1234";"REWE Markt GmbH";"";"-42,30";"EUR"',
    '"DE123";"28.11.26";"28.11.26";"GUTSCHRIFT";"Gehalt November";"Acme GmbH";"DE789";"2.850,00";"EUR"',
  ].join("\n");
  const statement = parseBankCsv(csv, categories);
  assert.equal(statement.bank, "Sparkasse");
  assert.deepEqual(
    statement.rows.map((row) => [row.date, row.type, row.amount, row.merchant, row.category]),
    [
      ["2026-11-03", "expense", 950, "Hausverwaltung Kiez", "Rent"],
      ["2026-11-05", "expense", 42.3, "REWE Markt", "Groceries"],
      ["2026-11-28", "income", 2850, "Acme", "Income"],
    ],
  );
});

test("a DKB export with a preamble picks payee or payer by direction", () => {
  const csv = [
    '"Girokonto";"DE00 1234"',
    '"Kontostand vom 29.11.2026:";"1.234,00 €"',
    "",
    '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)"',
    '"20.11.26";"20.11.26";"Gebucht";"Max Mustermann";"Spotify AB";"Spotify Premium";"Ausgang";"SE00";"-10,99"',
    '"21.11.26";"21.11.26";"Gebucht";"Lena Müller";"Max Mustermann";"Strom Oktober";"Eingang";"DE11";"24,00"',
  ].join("\n");
  const statement = parseBankCsv(csv, categories);
  assert.equal(statement.bank, "DKB");
  assert.deepEqual(
    statement.rows.map((row) => [row.merchant, row.type, row.category]),
    [
      ["Spotify AB", "expense", "Subscriptions"],
      ["Lena Müller", "income", "Income"],
    ],
  );
});

test("an N26 comma CSV with English headers imports, and identical lines stay distinct", () => {
  const csv = [
    '"Booking Date","Value Date","Partner Name","Partner Iban","Type","Payment Reference","Account Name","Amount (EUR)","Original Amount","Original Currency","Exchange Rate"',
    '"2026-11-10","2026-11-10","BVG","","Presentment","","Main","-3.50","","",""',
    '"2026-11-10","2026-11-10","BVG","","Presentment","","Main","-3.50","","",""',
  ].join("\n");
  const statement = parseBankCsv(csv, categories);
  assert.equal(statement.bank, "N26");
  assert.equal(statement.rows.length, 2);
  assert.notEqual(statement.rows[0]!.externalId, statement.rows[1]!.externalId);
  assert.equal(statement.rows[0]!.category, "Transport");
});

test("a file without the needed columns explains itself", () => {
  assert.throws(() => parseBankCsv("foo;bar\n1;2", categories), /No date and amount columns/);
});

test("a book keeps its own currency and leaves other currencies out", () => {
  assert.equal(parseAmount("-1'234.56"), -1234.56);
  const csv = ["Buchungstag;Betrag;Waehrung;Verwendungszweck", "01.11.2026;-20.00;CHF;Coop", "02.11.2026;-5,00;EUR;REWE"].join("\n");
  const statement = parseBankCsv(csv, categories, "CHF");
  assert.equal(statement.currency, "CHF");
  assert.equal(statement.skipped, 1);
  assert.deepEqual(
    statement.rows.map((row) => [row.amount, row.merchant]),
    [[20, "Coop"]],
  );
});

test("student merchants, USD account CSVs, and internal transfers are detected cleanly", () => {
  const csv = [
    "Date,Amount,Currency,Payee,Payment Reference",
    "2026-12-01,992.00,EUR,Expatrio Global,Sperrkonto monthly payout",
    "2026-12-02,-4.60,EUR,Studierendenwerk Thueringen,Mensa thoska top-up",
    "2026-12-03,-120.00,EUR,Revolut,Umbuchung savings",
  ].join("\n");
  const studentCats = [...categories, "Block Account Monthly", "Transfer"];
  const statement = parseBankCsv(csv, studentCats, "EUR", {
    accountNames: ["Sparkasse", "Revolut"],
    currentAccount: "Sparkasse",
  });
  assert.deepEqual(
    statement.rows.map((r) => [r.type, r.category, r.destinationAccount ?? null]),
    [
      ["income", "Block Account Monthly", null],
      ["expense", "Food", null],
      ["transfer", "Transfer", "Revolut"],
    ],
  );
});

test("an account name inside a card payment is insufficient evidence of an internal transfer", () => {
  const csv = "Date,Amount,Currency,Payee,Payment Reference\n2026-12-15,-9.99,EUR,PayPal,Spotify";
  const statement = parseBankCsv(csv, categories, "EUR", { accountNames: ["Bank", "PayPal"], currentAccount: "Bank" });
  assert.equal(statement.rows[0]?.type, "expense");
  assert.equal(statement.rows[0]?.destinationAccount, undefined);
});

test("explicit bank transaction IDs survive a reordered export and a cleaned-up description", () => {
  const csv = "Date,Amount,Currency,Payee,Transaction ID\n2026-12-15,-9.99,EUR,Cafe,T1\n2026-12-15,-9.99,EUR,Cafe,T2";
  const rows = parseBankCsv(csv, categories, "EUR").rows;
  assert.notEqual(rows[0]?.externalId, rows[1]?.externalId);
  assert.equal(parseBankCsv(csv.replace("Cafe", "Cafe GmbH"), categories, "EUR").rows[0]?.externalId, rows[0]?.externalId);
  assert.ok(rows[0]?.legacyExternalId);
});
