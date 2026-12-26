"use client";

import { Download, Share, Smartphone } from "lucide-react";
import { useState } from "react";
import { Card } from "@/components/balances-card";
import { Button } from "@/components/ui/button";
import { toast } from "@/lib/status";
import { useInstallPrompt, useInstallState } from "@/lib/pwa-install";

/**
 * Installing Khata. Chrome and Android offer an install prompt the app has to hold onto before
 * it will show; iOS Safari never fires one and installs from the Share sheet instead, so it gets
 * instructions rather than a button. Nothing here appears once the app is already installed.
 */
export function InstallCard() {
  const { canPrompt, needsManualSteps, installed } = useInstallState();
  const install = useInstallPrompt();
  const [busy, setBusy] = useState(false);

  if (installed) {
    return (
      <Card title="Khata is installed" hint="Running from your home screen" aside={<Smartphone className="size-4 text-muted-foreground" aria-hidden />}>
        <p className="text-sm leading-6 text-muted-foreground">
          Open Khata like any other app. Opt into notifications for shared activity. If the connection drops while your book is open, you can keep a new entry as a draft.
        </p>
      </Card>
    );
  }

  return (
    <Card title="Install Khata" hint="Add it to your home screen and open it like an app" aside={<Download className="size-4 text-muted-foreground" aria-hidden />}>
      <div className="flex flex-col gap-4">
        {canPrompt ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void install()
                    .then((outcome) => {
                      if (outcome === "dismissed") toast.info("You can install Khata from the browser menu.");
                    })
                    .catch(() => toast.error("The install prompt could not open. Try the browser menu."))
                    .finally(() => setBusy(false));
                }}
              >
                <Download />
                {busy ? "Installing" : "Install Khata"}
              </Button>
            </div>
            <p className="text-[13px] leading-5 text-muted-foreground">
              Open without browser bars. Use the home-screen shortcuts for entries and splits. Your book needs a connection to load.
            </p>
          </>
        ) : needsManualSteps ? (
          <>
            <div className="rounded-xl bg-secondary p-3 text-[13px] leading-5 text-muted-foreground">
              <p className="font-medium text-display">On this browser, install from the Share sheet</p>
              <p className="mt-1.5">
                Tap <Share className="mx-0.5 inline size-3.5 align-[-2px]" aria-hidden /> <span className="font-medium text-display">Share</span>, then{" "}
                <span className="font-medium text-display">Add to Home Screen</span>. If offered, turn on Open as Web App.
              </p>
            </div>
            <p className="text-[13px] leading-5 text-muted-foreground">
              Sign in from the installed app to open your book. You can enable shared activity notifications in Settings.
            </p>
          </>
        ) : (
          <p className="text-sm leading-6 text-muted-foreground">
            Look for Install Khata or Add to Home Screen in your browser menu.
          </p>
        )}
      </div>
    </Card>
  );
}