import { SHARED_CATEGORIES, type SharedCategory } from "@/lib/constants";

/** A suggested shared label, stored in English so every member sees the same value. */
export function suggestedCategory(value: string): SharedCategory | null {
  const trimmed = value.trim();
  return SHARED_CATEGORIES.find((name) => name.toLowerCase() === trimmed.toLowerCase()) ?? null;
}

/**
 * Empty becomes null. A known label is stored in its canonical English form (`food` → `Food`).
 * Anything else is kept as the group typed it, so a flat can say "Miete" without using a private ledger category.
 */
export function normalizeSharedCategory(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim().slice(0, 40);
  if (!trimmed) return null;
  return suggestedCategory(trimmed) ?? trimmed;
}
