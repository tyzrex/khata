import { z } from "zod";
import type { ReceiptProvider } from "@/db/receipt-settings";
import type { ReceiptReaderSecret } from "@/db/receipt-settings";
import { normalizeParsedReceipt, type ParsedReceipt } from "@/lib/receipt-parser";
import { AppError, ValidationError } from "@/server/errors";

const DEFAULT_MODELS: Record<ReceiptProvider, string> = {
  gemini: "gemini-2.5-flash",
  openai: "gpt-4.1-mini",
  anthropic: "claude-haiku-4-5",
};

const rawModelReceiptSchema = z.object({
  merchant: z.string().nullable().optional(),
  date: z.string().nullable().optional(),
  currency: z.string().nullable().optional(),
  category: z.string().nullable().optional(),
  items: z
    .array(
      z.object({
        description: z.string().trim().min(1),
        englishDescription: z.string().trim().min(1).max(160).nullable().optional().default(null),
        amount: z.coerce.number().finite(),
        quantity: z.coerce.number().finite().positive().max(1_000_000).optional().default(1),
        unit: z.string().trim().max(20).nullable().optional().default(null),
      }),
    )
    .default([]),
  taxTip: z.coerce.number().finite().nullable().optional(),
  total: z.coerce.number().finite().nullable().optional(),
});

const SYSTEM_PROMPT = `Extract receipt details into strict JSON. No markdown fences, no commentary.
Return an object with exactly these keys:
- "merchant": string (store or restaurant name, e.g. "REWE Markt")
- "date": string | null (ISO YYYY-MM-DD if visible, else null)
- "currency": string | null (3-letter code like "EUR", "USD", "CHF", "GBP", "NPR", or null)
- "category": string | null (one of: "Food", "Transport", "Stay", "Shopping", "Bills", "Entertainment", "Other")
- "items": array of { "description": string, "englishDescription": string | null, "amount": number, "quantity": number, "unit": string | null } for each purchased line item. Keep "description" exactly as read in the receipt's language. Set "englishDescription" to null unless the user asks for English translations. Quantity is 1 when none is printed. Preserve fractional weights and volumes (for example, 1.364 kg of tomatoes is quantity 1.364 and unit "kg"). Amount is the line total charged (not the unit price). Read multipliers such as "2 x 0.79 1.58" as quantity 2 and amount 1.58.
- German supermarket layout guidance: On Netto receipts, a quantity/unit-price line such as "2 x 1,39" can appear immediately before the product name and its line total; attach that quantity to the next product. On Kaufland receipts, the product name can be on one line and its next line can contain "3 * 1,79 5,37 B"; combine those lines into one item with quantity 3 and amount 5.37. Preserve weighted items such as "Tomate,Rispen 1,364 kg 3,81" as quantity 1.364 kg and amount 3.81.
- Keep Pfand/Leergut deposits as their own positive items and deposit returns as negative amounts. Treat Kaufland Card discounts and other coupon reductions as negative discount lines, not purchased products. Ignore VAT/tax breakdown rows such as "A 19,00% ..." or "B 7% ...", totals, subtotals, change, and payment lines. Do not invent a product name if the description is unreadable; omit that line.
- "taxTip": number (extra tip or unincluded tax added on top of items, else 0)
- "total": number | null (receipt grand total)`;

const ENGLISH_NAMES_INSTRUCTION = `For each item, also translate the product description into concise, natural English in "englishDescription". Keep brands recognizable, translate ordinary product words, and preserve meaningful variants and sizes. If already English or uncertain, return the original description.`;

function extractJsonObject(rawText: string): unknown {
  const cleaned = rawText.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new ValidationError("The AI provider returned an unreadable response for this receipt.");
  }
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    throw new ValidationError("The AI provider returned malformed JSON for this receipt. Try again or check the selected model.");
  }
}

export class ReceiptProviderFailure extends AppError {}

function providerFailure(provider: ReceiptProvider, status: number): AppError {
  const label = provider === "gemini" ? "Gemini" : provider === "openai" ? "OpenAI" : "Anthropic";
  if (status === 401 || status === 403) {
    return new ReceiptProviderFailure(`${label} rejected your API key. Check it in Settings → API & automation.`, 400);
  }
  if (status === 404) {
    return new ReceiptProviderFailure(`${label} could not find that model. Check the model name in Settings → API & automation.`, 400);
  }
  if (status === 429) {
    return new ReceiptProviderFailure(`${label} rate-limited or quota-exhausted your API key. Try again shortly.`, 429);
  }
  return new ReceiptProviderFailure(`${label} could not read this receipt right now (HTTP ${status}).`, 502);
}

/** Use the next least-recently-used saved key only for upstream provider failures. */
export async function withReceiptProviderFallback<T>(accounts: ReceiptReaderSecret[], run: (account: ReceiptReaderSecret) => Promise<T>): Promise<T> {
  if (accounts.length === 0) {
    throw new AppError("Add or enable a receipt reader API account in Settings → API & automation.", 400);
  }
  let lastFailure: ReceiptProviderFailure | null = null;
  // Two sequential upstream timeouts fit within the route's serverless execution budget.
  // The persisted least-recently-used cursor continues with the remaining keys next time.
  for (const account of accounts.slice(0, 2)) {
    try {
      return await run(account);
    } catch (error) {
      if (!(error instanceof ReceiptProviderFailure)) throw error;
      lastFailure = error;
    }
  }
  throw lastFailure ?? new AppError("No receipt reader account could handle that request.", 502);
}

async function callGemini(input: {
  apiKey: string;
  model: string;
  imageBase64?: string;
  mimeType?: string;
  text?: string;
  prompt: string;
}): Promise<string> {
  const parts: Record<string, unknown>[] = [{ text: input.text ? `${input.prompt}\n\nReceipt text:\n${input.text}` : input.prompt }];
  if (input.imageBase64 && input.mimeType) {
    parts.push({ inline_data: { mime_type: input.mimeType, data: input.imageBase64 } });
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(input.model)}:generateContent`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": input.apiKey,
    },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
      },
    }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw providerFailure("gemini", response.status);
  const data = (await response.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
}

async function callOpenAi(input: {
  apiKey: string;
  model: string;
  imageBase64?: string;
  mimeType?: string;
  text?: string;
  prompt: string;
}): Promise<string> {
  const content: Record<string, unknown>[] = [
    { type: "text", text: input.text ? `Parse this receipt:\n\n${input.text}` : "Parse this receipt image." },
  ];
  if (input.imageBase64 && input.mimeType) {
    content.push({
      type: "image_url",
      image_url: { url: `data:${input.mimeType};base64,${input.imageBase64}`, detail: "high" },
    });
  }
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${input.apiKey}`,
    },
    body: JSON.stringify({
      model: input.model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: input.prompt },
        { role: "user", content },
      ],
    }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw providerFailure("openai", response.status);
  const data = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  return data.choices?.[0]?.message?.content ?? "";
}

async function callAnthropic(input: {
  apiKey: string;
  model: string;
  imageBase64?: string;
  mimeType?: string;
  text?: string;
  prompt: string;
}): Promise<string> {
  const content: Record<string, unknown>[] = [];
  if (input.imageBase64 && input.mimeType) {
    content.push({
      type: "image",
      source: {
        type: "base64",
        media_type: input.mimeType,
        data: input.imageBase64,
      },
    });
  }
  content.push({
    type: "text",
    text: input.text ? `${input.prompt}\n\nReceipt text:\n${input.text}` : input.prompt,
  });
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": input.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: input.model,
      max_tokens: 2048,
      temperature: 0,
      messages: [{ role: "user", content }],
    }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw providerFailure("anthropic", response.status);
  const data = (await response.json()) as {
    content?: { type?: string; text?: string }[];
  };
  return data.content?.find((block) => block.type === "text")?.text ?? "";
}

export async function parseReceiptWithAi(input: {
  provider: ReceiptProvider;
  apiKey: string;
  model?: string | null;
  imageBase64?: string;
  mimeType?: string;
  text?: string;
  translateEnglish?: boolean;
}): Promise<ParsedReceipt> {
  const model = input.model?.trim() || DEFAULT_MODELS[input.provider];
  const prompt = input.translateEnglish ? `${SYSTEM_PROMPT}\n\n${ENGLISH_NAMES_INSTRUCTION}` : SYSTEM_PROMPT;
  const raw =
    input.provider === "gemini"
      ? await callGemini({ apiKey: input.apiKey, model, imageBase64: input.imageBase64, mimeType: input.mimeType, text: input.text, prompt })
      : input.provider === "openai"
        ? await callOpenAi({ apiKey: input.apiKey, model, imageBase64: input.imageBase64, mimeType: input.mimeType, text: input.text, prompt })
        : await callAnthropic({ apiKey: input.apiKey, model, imageBase64: input.imageBase64, mimeType: input.mimeType, text: input.text, prompt });

  const parsed = rawModelReceiptSchema.safeParse(extractJsonObject(raw));
  if (!parsed.success) {
    throw new ValidationError("Could not extract structured receipt items from that response.");
  }
  const receipt = normalizeParsedReceipt(parsed.data);
  if (receipt.items.length === 0) {
    throw new ValidationError("No line items were detected on that receipt.");
  }
  return receipt;
}

const translatedItemNamesSchema = z.object({
  translations: z.array(z.string().trim().min(1).max(160)),
});

/** Translate only product labels; no receipt prices or transaction details are sent. */
export async function translateGroceryItemNames(input: {
  provider: ReceiptProvider;
  apiKey: string;
  model?: string | null;
  items: string[];
}): Promise<string[]> {
  const model = input.model?.trim() || DEFAULT_MODELS[input.provider];
  const prompt = `Translate each grocery product description into concise, natural English. The descriptions are usually German supermarket receipt labels.
Keep brand and product names recognizable. Translate ordinary food/product words, preserve quantities, weights, sizes, and meaningful variants. If a name is already English or cannot be translated confidently, return it unchanged. Return strict JSON with exactly one key: {"translations":[...]}.
There must be exactly ${input.items.length} strings, in the same order as the input. Do not add notes or explanations.

Product descriptions:
${JSON.stringify(input.items)}`;

  let raw = "";
  if (input.provider === "gemini") {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": input.apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0, responseMimeType: "application/json" },
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) throw providerFailure("gemini", response.status);
    const data = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    raw = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  } else if (input.provider === "openai") {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${input.apiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: prompt }],
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) throw providerFailure("openai", response.status);
    const data = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    raw = data.choices?.[0]?.message?.content ?? "";
  } else {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": input.apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        temperature: 0,
        messages: [{ role: "user", content: prompt }],
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) throw providerFailure("anthropic", response.status);
    const data = (await response.json()) as { content?: { type?: string; text?: string }[] };
    raw = data.content?.find((block) => block.type === "text")?.text ?? "";
  }

  const parsed = translatedItemNamesSchema.safeParse(extractJsonObject(raw));
  if (!parsed.success || parsed.data.translations.length !== input.items.length) {
    throw new ValidationError("Could not translate those grocery item names. Try again.");
  }
  return parsed.data.translations;
}
