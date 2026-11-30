"use client";

import { cn } from "cn";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const SORTS = { balance: "By balance", recent: "Recent", name: "A–Z" };

export type DirectoryFilter = "all" | "open" | "settled";
export type DirectorySort = "balance" | "name" | "recent";

export function DirectoryControls({
  query,
  onQuery,
  filter,
  onFilter,
  sort,
  onSort,
  noun,
  counts,
}: {
  query: string;
  onQuery: (value: string) => void;
  filter: DirectoryFilter;
  onFilter: (value: DirectoryFilter) => void;
  sort: DirectorySort;
  onSort: (value: DirectorySort) => void;
  noun: "friends" | "groups";
  counts: Record<DirectoryFilter, number>;
}) {
  return (
    <div className="mt-4 space-y-2.5">
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder={`Search ${noun}`}
          aria-label={`Search ${noun}`}
          className="h-10 md:h-9 pr-11 pl-9 [&::-webkit-search-cancel-button]:appearance-none"
        />
        {query ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => onQuery("")}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-lg text-muted-foreground outline-none hover:text-display focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-0.5" role="group" aria-label={`Filter ${noun} by balance`}>
          {(
            [
              ["all", "All"],
              ["open", "To settle"],
              ["settled", "Settled"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => onFilter(value)}
              className={cn(
                "flex h-7 items-center gap-1 rounded-md px-1.5 text-xs font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                filter === value ? "bg-secondary text-display" : "text-muted-foreground hover:text-display",
              )}
            >
              {label}
              <span className="text-[11px] text-muted-foreground tabular-nums">{counts[value]}</span>
            </button>
          ))}
        </div>
        <Select value={sort} items={SORTS} onValueChange={(value) => value && onSort(value as DirectorySort)}>
          <SelectTrigger size="sm" className="h-7 w-auto shrink-0 gap-1 border-transparent px-2 text-xs text-muted-foreground hover:border-border" aria-label={`Sort ${noun}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {Object.entries(SORTS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}

export function DirectoryEmpty({
  noun,
  onReset,
}: {
  noun: "friends" | "groups";
  onReset: () => void;
}) {
  return (
    <div className="px-2 py-10 text-center">
      <p className="text-sm font-medium text-display">No {noun} found</p>
      <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
        Try another name or clear your filters.
      </p>
      <button
        type="button"
        onClick={onReset}
        className="mt-3 min-h-9 rounded-lg px-3 text-sm font-medium text-interactive underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        Clear filters
      </button>
    </div>
  );
}
