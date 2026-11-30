"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { setDateStyle } from "@/components/use-date-style";
import { translate, type Lang } from "@/lib/i18n";

const KEY = "khata.language";
const listeners = new Set<() => void>();

function read(): Lang {
  try {
    return window.localStorage.getItem(KEY) === "de" ? "de" : "en";
  } catch {
    return "en";
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Saved in this browser. Switching also switches month and weekday names to match. */
export function setLanguage(lang: Lang) {
  try {
    window.localStorage.setItem(KEY, lang);
  } catch {
    // Blocked storage: the choice lasts until reload.
  }
  document.documentElement.lang = lang;
  // Nepali digits stay as chosen. Language only changes the Gregorian month names.
  try {
    const raw = window.localStorage.getItem("khata.date-style");
    const value = raw ? (JSON.parse(raw) as { script?: string }) : {};
    if (value.script !== "np") setDateStyle({ script: lang === "de" ? "de" : "en" });
  } catch {
    setDateStyle({ script: lang === "de" ? "de" : "en" });
  }
  for (const listener of listeners) listener();
}

export function useLanguage() {
  const lang = useSyncExternalStore(subscribe, read, () => "en" as Lang);
  const t = useCallback((text: string) => translate(lang, text), [lang]);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return { lang, t };
}
