import { z } from "zod";
import { getBookPreferences } from "@/db/book-preferences";
import { limits } from "@/server/request-guard";
import { defineRoute } from "@/server/route";
import type { FxRatesPayload } from "@/lib/fx";

const CACHE_TTL_SECONDS = 6 * 60 * 60; // 6 hours
const CACHE_TTL_MS = CACHE_TTL_SECONDS * 1000;
const MAX_CACHE_ENTRIES = 50;
const fxCache = new Map<string, FxRatesPayload & { expiresAt: number }>();

const fxQuerySchema = z.object({
  base: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/)
    .optional(),
});

function normalizeRates(raw: Record<string, unknown>, base: string): Record<string, number> {
  const out: Record<string, number> = { [base]: 1 };
  for (const [key, value] of Object.entries(raw)) {
    const code = key.trim().toUpperCase();
    if (/^[A-Z]{3}$/.test(code) && typeof value === "number" && Number.isFinite(value) && value > 0) {
      out[code] = value;
    }
  }
  return out;
}

async function fetchOpenErRates(base: string): Promise<FxRatesPayload | null> {
  const res = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`, {
    signal: AbortSignal.timeout(4500),
    next: { revalidate: CACHE_TTL_SECONDS },
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { result?: string; time_last_update_utc?: string; rates?: Record<string, unknown> };
  if (body.result !== "success" || !body.rates) return null;
  return {
    base,
    rates: normalizeRates(body.rates, base),
    updatedAt: body.time_last_update_utc ?? new Date().toISOString(),
    source: "open.er-api.com",
  };
}

async function fetchFawazRates(base: string): Promise<FxRatesPayload | null> {
  const lower = base.toLowerCase();
  const res = await fetch(`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${encodeURIComponent(lower)}.json`, {
    signal: AbortSignal.timeout(4500),
    next: { revalidate: CACHE_TTL_SECONDS },
  });
  if (!res.ok) return null;
  const body = (await res.json()) as Record<string, unknown>;
  const map = body[lower];
  if (!map || typeof map !== "object") return null;
  return {
    base,
    rates: normalizeRates(map as Record<string, unknown>, base),
    updatedAt: typeof body.date === "string" ? body.date : new Date().toISOString(),
    source: "currency-api",
  };
}

async function loadFxRates(base: string): Promise<FxRatesPayload> {
  const cached = fxCache.get(base);
  const now = Date.now();
  if (cached && cached.expiresAt > now) {
    return { base: cached.base, rates: cached.rates, updatedAt: cached.updatedAt, source: cached.source };
  }

  try {
    const fresh = (await fetchOpenErRates(base)) ?? (await fetchFawazRates(base));
    if (fresh && Object.keys(fresh.rates).length > 1) {
      if (fxCache.size >= MAX_CACHE_ENTRIES) {
        for (const [key, entry] of fxCache) {
          if (entry.expiresAt <= now) fxCache.delete(key);
        }
        if (fxCache.size >= MAX_CACHE_ENTRIES) {
          const oldest = fxCache.keys().next().value;
          if (oldest) fxCache.delete(oldest);
        }
      }
      fxCache.set(base, { ...fresh, expiresAt: now + CACHE_TTL_MS });
      return fresh;
    }
  } catch {
    // Fall back to stale cache or unavailable payload cleanly.
  }

  if (cached) {
    return { base: cached.base, rates: cached.rates, updatedAt: cached.updatedAt, source: cached.source };
  }
  return { base, rates: { [base]: 1 }, updatedAt: null, unavailable: true };
}

export const { GET } = defineRoute()({
  GET: {
    query: fxQuerySchema,
    snapshot: false,
    limit: {
      limiter: limits.fxLookups,
      key: ({ userId }) => userId,
      message: (retryAfter) => `Too many FX lookups. Try again in ${retryAfter} seconds.`,
    },
    handle: async ({ userId, query }) => {
      const base = query.base ?? (await getBookPreferences(userId)).currency;
      const payload = await loadFxRates(base);
      return Response.json(payload, {
        headers: payload.unavailable
          ? { "cache-control": "no-store" }
          : { "cache-control": `private, max-age=${CACHE_TTL_SECONDS}, stale-while-revalidate=86400` },
      });
    },
  },
});
