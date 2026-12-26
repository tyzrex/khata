"use client";

import { useSyncExternalStore } from "react";
import type { TransactionEntry } from "@/lib/schemas";

export type EntryDraft = { id: string; baseCurrency: string; entry: TransactionEntry };

const draftEvent = "khata:entry-drafts";
const keyFor = (owner: string) => "khata.entry-drafts." + owner;

function subscribe(listener: () => void) {
  window.addEventListener(draftEvent, listener);
  return () => window.removeEventListener(draftEvent, listener);
}

function read(owner: string) {
  try {
    return sessionStorage.getItem(keyFor(owner)) ?? "[]";
  } catch {
    return "[]";
  }
}

function parse(raw: string): EntryDraft[] {
  try {
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function write(owner: string, drafts: EntryDraft[]) {
  sessionStorage.setItem(keyFor(owner), JSON.stringify(drafts));
  window.dispatchEvent(new Event(draftEvent));
}

export function useEntryDrafts(owner: string) {
  return parse(useSyncExternalStore(subscribe, () => read(owner), () => "[]"));
}

export function keepEntryDraft(owner: string, baseCurrency: string, entry: TransactionEntry) {
  const drafts = parse(read(owner));
  if (drafts.length >= 20) throw new Error("Save or discard a draft before adding another.");
  const draft = { id: crypto.randomUUID(), baseCurrency, entry };
  if (new Blob([JSON.stringify(draft)]).size > 200_000) throw new Error("This entry is too large to keep in this tab.");
  write(owner, [...drafts, draft]);
}

export function removeEntryDraft(owner: string, id: string) {
  write(owner, parse(read(owner)).filter((draft) => draft.id !== id));
}

export function clearEntryDrafts(owner: string) {
  try { sessionStorage.removeItem(keyFor(owner)); } catch {}
}

function subscribeConnection(listener: () => void) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

export function useConnection() {
  return useSyncExternalStore(subscribeConnection, () => navigator.onLine, () => true);
}
