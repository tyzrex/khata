"use client";

import { useSyncExternalStore } from "react";
import type { TransactionDraft, TransactionEntry } from "@/lib/schemas";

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
  try {
    sessionStorage.removeItem(keyFor(owner));
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(`khata.new-entry.${owner}.`)) sessionStorage.removeItem(key);
    }
  } catch {}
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

const formKey = (owner: string, currency: string) => `khata.new-entry.${owner}.${currency}`;

export function readEntryFormDraft(owner: string, currency: string): Partial<TransactionDraft> | null {
  try {
    const raw = sessionStorage.getItem(formKey(owner, currency));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function storeEntryFormDraft(owner: string, currency: string, fields: TransactionDraft) {
  try {
    const key = formKey(owner, currency);
    if (!fields.amount && !fields.merchant && !fields.note && !fields.receiptData) {
      sessionStorage.removeItem(key);
      return;
    }
    const value = JSON.stringify(fields);
    if (new Blob([value]).size <= 200_000) sessionStorage.setItem(key, value);
  } catch {}
}

export function clearEntryFormDraft(owner: string, currency: string) {
  try { sessionStorage.removeItem(formKey(owner, currency)); } catch {}
}
