"use client";

import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

export function Retry() {
  const running = useRef(false);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");

  const retry = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setChecking(true);
    setMessage("");
    try {
      const response = await fetch("/offline", { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(5_000) });
      if (!response.ok) throw new Error();
      // The service worker fallback normally preserves the page URL and its filters.
      if (window.location.pathname === "/offline") window.location.replace("/");
      else window.location.reload();
    } catch {
      setMessage("Khata is still unreachable. Try again when your connection returns.");
    } finally {
      running.current = false;
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    const onOnline = () => void retry();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [retry]);

  return (
    <div className="mt-5 grid gap-2">
      <button type="button" disabled={checking} onClick={() => void retry()}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">
        <RefreshCw className={checking ? "size-4 animate-spin" : "size-4"} aria-hidden />
        {checking ? "Checking connection…" : "Try again"}
      </button>
      {message && <p className="text-sm text-muted-foreground" role="status">{message}</p>}
    </div>
  );
}
