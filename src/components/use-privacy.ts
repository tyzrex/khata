"use client";

import { useEffect, useSyncExternalStore } from "react";

const HIDE_BALANCES_KEY = "khata.overview.hide-balances.v1";
const HIDE_BALANCES_EVENT = "khata:privacy";

export const MONEY_MASK = "XXXX.XX";
export const PERCENT_MASK = "XX%";

function subscribePrivacy(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(HIDE_BALANCES_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(HIDE_BALANCES_EVENT, callback);
  };
}

function readPrivacySnapshot(): boolean {
  try {
    return window.localStorage.getItem(HIDE_BALANCES_KEY) === "1";
  } catch {
    return false;
  }
}

export function setBalancesHidden(next: boolean) {
  try {
    window.localStorage.setItem(HIDE_BALANCES_KEY, next ? "1" : "0");
    window.dispatchEvent(new Event(HIDE_BALANCES_EVENT));
  } catch {
    // Ignore storage restrictions.
  }
}

export function toggleBalancesHidden() {
  setBalancesHidden(!readPrivacySnapshot());
}

/** Global privacy mode for hiding balances and amounts across every page. */
export function usePrivacy() {
  const hidden = useSyncExternalStore(subscribePrivacy, readPrivacySnapshot, () => false);
  return {
    hidden,
    toggleHidden: toggleBalancesHidden,
    setHidden: setBalancesHidden,
    mask: MONEY_MASK,
    maskPercent: PERCENT_MASK,
  };
}

/** Bind Shift+H (outside inputs) to toggle global balance masking cleanly. */
export function usePrivacyShortcut() {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key.toLowerCase() !== "h") return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      toggleBalancesHidden();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
