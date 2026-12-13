"use client";

import { useQuery } from "@tanstack/react-query";
import { requestJson } from "@/lib/api-client";
import type { FxRatesPayload } from "@/lib/fx";

export function useLiveFxRates(baseCurrency: string, enabled = true) {
  const base = baseCurrency.trim().toUpperCase();
  return useQuery({
    queryKey: ["fx", base],
    queryFn: () => requestJson<FxRatesPayload>(`/api/fx?base=${encodeURIComponent(base)}`),
    staleTime: 30 * 60 * 1000,
    retry: 1,
    enabled: Boolean(base) && enabled,
  });
}
