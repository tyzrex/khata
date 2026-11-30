import assert from "node:assert/strict";
import test from "node:test";
import { epcPayload, formatIban, isValidIban, normalizePaypal, paymentDetailsSchema, paypalLink } from "./girocode";

test("a real German IBAN passes the mod-97 check and a one-digit typo fails", () => {
  assert.equal(isValidIban("DE89 3704 0044 0532 0130 00"), true);
  assert.equal(isValidIban("DE89370400440532013001"), false);
  assert.equal(isValidIban("not an iban"), false);
});

test("IBANs print in groups of four", () => {
  assert.equal(formatIban("de89370400440532013000"), "DE89 3704 0044 0532 0130 00");
});

test("the EPC payload follows version 002 line by line", () => {
  const payload = epcPayload({ name: "Lena Müller", iban: "DE89 3704 0044 0532 0130 00", amount: 21.5, reference: "Khata: WG Kreuzberg" });
  assert.deepEqual(payload.split("\n"), ["BCD", "002", "1", "SCT", "", "Lena Müller", "DE89370400440532013000", "EUR21.50", "", "", "Khata: WG Kreuzberg"]);
});

test("PayPal handles are accepted in every common shape", () => {
  for (const input of ["lenamueller", "@lenamueller", "paypal.me/lenamueller", "https://www.paypal.me/lenamueller/10"]) {
    assert.equal(normalizePaypal(input), "lenamueller");
  }
  assert.equal(paypalLink("lenamueller", 21.5), "https://paypal.me/lenamueller/21.50EUR");
});

test("payment details clear to null and reject a bad IBAN", () => {
  assert.deepEqual(paymentDetailsSchema.parse({ iban: "", paypal: " " }), { iban: null, paypal: null });
  assert.equal(paymentDetailsSchema.safeParse({ iban: "DE00 1234", paypal: null }).success, false);
});
