"use client";

import { useQuery } from "@tanstack/react-query";
import { requestJson } from "@/lib/api-client";
import type { FxRatesPayload } from "@/lib/fx";

const FX_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const FX_CACHE_PREFIX = "khata.fx.v1:";

type CachedFxEntry = {
  savedAt: number;
  payload: FxRatesPayload;
};

function readCachedFx(base: string): CachedFxEntry | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${FX_CACHE_PREFIX}${base}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedFxEntry;
    if (!parsed || typeof parsed.savedAt !== "number" || !parsed.payload?.rates) return null;
    if (Date.now() - parsed.savedAt >= FX_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedFx(base: string, payload: FxRatesPayload) {
  if (typeof window === "undefined" || payload.unavailable || Object.keys(payload.rates).length <= 1) return;
  try {
    const entry: CachedFxEntry = { savedAt: Date.now(), payload };
    window.localStorage.setItem(`${FX_CACHE_PREFIX}${base}`, JSON.stringify(entry));
  } catch {
    // Ignore storage quota / privacy mode restrictions.
  }
}

export function useLiveFxRates(baseCurrency: string, enabled = true) {
  const base = baseCurrency.trim().toUpperCase();
  const cached = base ? readCachedFx(base) : null;

  return useQuery({
    queryKey: ["fx", base],
    queryFn: async () => {
      const freshCached = readCachedFx(base);
      if (freshCached) return freshCached.payload;
      const payload = await requestJson<FxRatesPayload>(`/api/fx?base=${encodeURIComponent(base)}`);
      writeCachedFx(base, payload);
      return payload;
    },
    initialData: cached?.payload,
    initialDataUpdatedAt: cached?.savedAt,
    staleTime: FX_TTL_MS,
    gcTime: 24 * 60 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
    enabled: Boolean(base) && enabled,
  });
}
