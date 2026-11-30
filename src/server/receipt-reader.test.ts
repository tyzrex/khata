import assert from "node:assert/strict";
import test from "node:test";
import { parseReceiptWithAi } from "@/server/services/receipt-reader";

function stubFetch(handler: (url: string, init?: RequestInit) => Promise<Response>): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input, init) => handler(String(input), init)) as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}

test("parseReceiptWithAi normalizes an OpenAI JSON response and folds discounts", async () => {
  const captured: { body: Record<string, unknown> | null } = { body: null };
  const restore = stubFetch(async (url, init) => {
    assert.match(url, /api\.openai\.com\/v1\/chat\/completions/);
    captured.body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              merchant: "REWE Markt",
              date: "2026-11-29",
              currency: "EUR",
              category: "Shopping",
              items: [
                { description: "Hafermilch", amount: 1.99 },
                { description: "Bananen", amount: 1.49 },
                { description: "Pfand", amount: -0.25 },
                { description: "Bonus Rabatt", amount: -1.0 },
              ],
              taxTip: 0,
              total: 2.23,
            }),
          },
        },
      ],
    });
  });

  try {
    const receipt = await parseReceiptWithAi({
      provider: "openai",
      apiKey: "sk-test",
      model: "gpt-4.1-mini",
      text: "Hafermilch 1,99\nBananen 1,49",
    });
    assert.equal(receipt.merchant, "REWE Markt");
    assert.equal(receipt.date, "2026-11-29");
    assert.equal(receipt.currency, "EUR");
    assert.equal(receipt.discountTotal, 1.25);
    assert.equal(receipt.total, 2.23);
    assert.equal(receipt.items.reduce((sum, item) => sum + item.amount, 0), 2.23);
    assert.ok(receipt.items.every((item) => item.amount > 0));
    assert.equal(captured.body?.model, "gpt-4.1-mini");
  } finally {
    restore();
  }
});

test("parseReceiptWithAi turns malformed provider JSON into a validation error", async () => {
  const restore = stubFetch(async () =>
    Response.json({
      choices: [{ message: { content: '{"merchant": "REWE", oops}' } }],
    }),
  );

  try {
    await assert.rejects(
      () =>
        parseReceiptWithAi({
          provider: "openai",
          apiKey: "sk-test",
          text: "anything",
        }),
      /malformed JSON/,
    );
  } finally {
    restore();
  }
});

test("parseReceiptWithAi explains a missing model instead of a generic 404", async () => {
  const restore = stubFetch(async () => new Response("model_not_found", { status: 404 }));

  try {
    await assert.rejects(
      () =>
        parseReceiptWithAi({
          provider: "anthropic",
          apiKey: "sk-ant-test",
          model: "not-a-real-model",
          text: "anything",
        }),
      /could not find that model/,
    );
  } finally {
    restore();
  }
});
