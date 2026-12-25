"use client";

import { useState } from "react";
import { PayQr } from "@/components/pay-qr";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";

export function AuthenticatorSettings() {
  const session = authClient.useSession();
  const enabled = session.data?.user.twoFactorEnabled;
  const [setup, setSetup] = useState<{ totpURI: string; backupCodes: string[] } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <section className="rounded-3xl bg-card p-5 shadow-card lg:col-span-2">
      <h2 className="text-[15px] font-semibold text-display">Two-step verification {enabled && "· On"}</h2>
      <p className="mt-1 text-[13px] text-muted-foreground">Require an authenticator code when signing in with a password. Google sign-in uses your Google security settings.</p>
      <form className="mt-4 grid max-w-md gap-3 text-sm" onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const form = event.currentTarget;
        const values = new FormData(form);
        setError("");
        setBusy(true);
        try {
          const password = String(values.get("password"));
          if (!enabled && !setup) {
            const { data, error } = await authClient.twoFactor.enable({ password });
            if (error) return setError(error.message ?? "Check your password.");
            form.reset();
            if (data.method !== "totp") return setError("Authenticator setup is unavailable.");
            setSetup(data);
            return;
          }
          const result = setup
            ? await authClient.twoFactor.verifyTotp({ code: String(values.get("code")).trim() })
            : await authClient.twoFactor.disable({ password });
          if (result.error) return setError(result.error.message ?? "Verification failed. Please try again.");
          form.reset();
          setSetup(null);
          await session.refetch();
        } catch {
          setError("Connection failed. Reload to check your security settings.");
        } finally {
          setBusy(false);
        }
      }}>
        {setup ? (
          <>
            <p>Scan with your authenticator app or enter this setup key manually.</p>
            <PayQr value={setup.totpURI} label="Authenticator setup QR code" className="size-44" />
            <code className="break-all">{new URL(setup.totpURI).searchParams.get("secret")}</code>
            <p>Save these single-use recovery codes somewhere private. They are shown only during setup.</p>
            <pre className="select-all rounded-xl bg-muted p-3">{setup.backupCodes.join("\n")}</pre>
            <label><input required type="checkbox" /> I saved my recovery codes</label>
            <label>Six-digit code<Input name="code" required autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" /></label>
          </>
        ) : <label>Current password<Input type="password" autoComplete="current-password" name="password" required /></label>}
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button size="sm" type="submit" disabled={busy || !session.data}>
            {busy ? "Checking…" : setup ? "Verify and enable" : enabled ? "Disable two-step verification" : "Set up authenticator"}
          </Button>
          {setup && <Button size="sm" variant="outline" type="button" disabled={busy} onClick={() => { setSetup(null); setError(""); }}>Cancel</Button>}
        </div>
      </form>
    </section>
  );
}
