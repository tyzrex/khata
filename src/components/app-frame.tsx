"use client";

import { toast } from "@/lib/status";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { NotificationsProvider } from "@/components/notifications-provider";
import { clearEntryDrafts, useEntryDrafts } from "@/lib/entry-drafts";
import { authClient } from "@/lib/auth-client";
import { detachPushBeforeSignOut } from "@/lib/push-client";

export type LaunchAction = "add" | "receipt" | "split";

type FrameActions = {
  user: { id: string; name: string; email: string };
  /** An action asked for from the shell before (or after) the data is ready. The data layer opens it. */
  pending: LaunchAction | null;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  request: (action: LaunchAction) => void;
  clear: () => void;
  signOut: () => void;
};

const FrameContext = createContext<FrameActions | null>(null);

export function useFrame() {
  const value = useContext(FrameContext);
  if (!value) throw new Error("useFrame must be used inside AppFrame");
  return value;
}

/**
 * The part of the signed-in screen that needs no ledger data: navigation, the user
 * card, and the Add and Split buttons. It paints at once; the pages stream in under it.
 */
export function AppFrame({ user, today, children }: { user: { id: string; name: string; email: string }; today: string; children: ReactNode }) {

  const drafts = useEntryDrafts(user.id);
  const [pending, setPending] = useState<LaunchAction | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === "khata.sign-out") {
        clearEntryDrafts(user.id);
        window.location.replace("/login");
      }
    };
    window.addEventListener("storage", onStorage);
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen((current) => !current);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [user.id]);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    let restHeight = viewport.height;
    const sync = () => {
      const editable = document.activeElement?.matches("input:not([type=checkbox],[type=radio]), textarea, [contenteditable=true]");
      if (!editable && viewport.scale === 1) restHeight = viewport.height;
      const covered = viewport.scale === 1 ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
      root.style.setProperty("--visual-height", `${viewport.height}px`);
      root.style.setProperty("--keyboard-inset", `${covered}px`);
      root.toggleAttribute("data-keyboard-open", Boolean(editable && viewport.scale === 1 && (covered > 100 || restHeight - viewport.height > 100)));
    };
    sync();
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    return () => {
      viewport.removeEventListener("resize", sync);
      viewport.removeEventListener("scroll", sync);
      root.style.removeProperty("--visual-height");
      root.style.removeProperty("--keyboard-inset");
      root.removeAttribute("data-keyboard-open");
    };
  }, []);

  function signOut() {
    if (drafts.length && !window.confirm("Sign out and discard the unsent entries in this tab?")) return;
    // The service worker drops its caches so nothing from this session outlives it on a shared device.
    navigator.serviceWorker?.controller?.postMessage({ type: "khata:sign-out" });
    // Detach this browser's push subscription while the account can still authenticate to
    // release it — otherwise the next person to sign in on this device inherits notifications
    // for the previous one's shared book. Every step inside is time-boxed and swallows its
    // own errors, so signing out is never blocked by a slow or missing push service.
    void detachPushBeforeSignOut().finally(() => {
      void authClient.signOut().then(({ error }) => {
        if (error) throw new Error();
        clearEntryDrafts(user.id);
        try { localStorage.setItem("khata.sign-out", String(Date.now())); } catch {}
        window.location.replace("/login");
      }).catch(() => toast.error("Sign-out failed. Check your connection and try again."));
    });
  }

  const actions: FrameActions = { user, pending, searchOpen, setSearchOpen, request: setPending, clear: () => setPending(null), signOut };

  return (
    <NotificationsProvider>
      <FrameContext value={actions}>
        <AppShell user={user} today={today} onAdd={() => setPending("add")} onScan={() => setPending("receipt")} onSplit={() => setPending("split")} onSearch={() => setSearchOpen(true)} onSignOut={signOut}>
          {children}
        </AppShell>
      </FrameContext>
    </NotificationsProvider>
  );
}
