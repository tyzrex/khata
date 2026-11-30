"use client";

import { Check, Copy, CreditCard, ExternalLink, Landmark } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useKhata } from "@/components/khata-provider";
import { useLanguage } from "@/components/use-language";
import { PayQr } from "@/components/pay-qr";
import { useMoneyFormat } from "@/components/use-money-format";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "cn";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { PersonDto } from "@/db/shares/types";
import { epcPayload, formatIban, paymentDetailsSchema, paypalLink } from "@/lib/girocode";
import { toast } from "@/lib/status";

/** Opens a small form for one person's IBAN and PayPal.me name. `children` is the trigger label. */
export function PaymentDetailsButton({
  person,
  self = false,
  className,
  children,
}: {
  person: Pick<PersonDto, "id" | "name" | "iban" | "paypal">;
  self?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { shares } = useKhata();
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [iban, setIban] = useState("");
  const [paypal, setPaypal] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function start() {
    setIban(person.iban ? formatIban(person.iban) : "");
    setPaypal(person.paypal ?? "");
    setError(null);
    setOpen(true);
  }

  async function save() {
    const parsed = paymentDetailsSchema.safeParse({ iban, paypal });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the details.");
      return;
    }
    setPending(true);
    try {
      await shares.savePaymentDetails(person.id, parsed.data);
      toast.success("Payment details saved");
      setOpen(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" className={className} onClick={start}>
        <Landmark className="size-3.5" />
        {children}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{self ? t("How friends pay you") : `${t("How to pay")} ${person.name}`}</DialogTitle>
            <DialogDescription>
              {t("Add an IBAN, a PayPal name, or both. Only the methods you save are offered. Settling in cash still works with neither.")}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <label className="grid gap-1.5">
              <span className="text-[12px] font-medium text-muted-foreground">IBAN</span>
              <Input value={iban} onChange={(e) => setIban(e.target.value)} placeholder="DE89 3704 0044 0532 0130 00" autoComplete="off" spellCheck={false} className="font-mono" />
            </label>
            <label className="grid gap-1.5">
              <span className="text-[12px] font-medium text-muted-foreground">PayPal.me name</span>
              <div className="flex items-center rounded-lg border border-input bg-card pl-3 text-sm focus-within:border-ring">
                <span className="text-muted-foreground">paypal.me/</span>
                <input value={paypal} onChange={(e) => setPaypal(e.target.value)} placeholder="lenamueller" autoComplete="off" spellCheck={false} className="h-10 min-w-0 flex-1 bg-transparent pr-3 outline-none md:h-9" />
              </div>
            </label>
            {error ? (
              <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-[13px] font-medium text-destructive">
                {error}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={pending} onClick={() => void save()}>
              {pending ? "Saving" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className="size-8 rounded-lg px-0 hover:bg-secondary"
      aria-label={label}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? <Check className="size-3.5 text-credit" /> : <Copy className="size-3.5" />}
    </Button>
  );
}

/**
 * How the money actually moves: a GiroCode any German banking app can scan, the IBAN to copy,
 * and a PayPal link with the amount in it. `payee` is who receives the money.
 */
export function PayPanel({
  payee,
  recipientName,
  payerName,
  amount,
  youPay,
  reference,
}: {
  payee: PersonDto;
  /** The account holder name the bank expects; for yourself that is your account name, not "You". */
  recipientName: string;
  payerName: string;
  amount: number;
  youPay: boolean;
  reference: string;
}) {
  const fmt = useMoneyFormat();
  const { t } = useLanguage();
  if (!payee.iban && !payee.paypal) return null;
  const giro = Boolean(payee.iban && fmt.currency === "EUR");
  const payload = giro && payee.iban ? epcPayload({ name: recipientName, iban: payee.iban, amount, reference }) : null;
  const paypal = payee.paypal ? paypalLink(payee.paypal, amount, fmt.currency) : null;
  const intro = youPay
    ? t(
        giro && paypal
          ? "Scan the GiroCode in your banking app, or pay with PayPal. Record it here once sent."
          : giro
            ? "Scan the GiroCode in your banking app. Record it here once sent."
            : paypal
              ? "Pay with PayPal. Record it here once sent."
              : "Copy the IBAN into your banking app. Record it here once sent.",
      )
    : giro
      ? `Show this GiroCode to ${payerName}. Their banking app fills in the IBAN and ${fmt.money(amount)}.`
      : paypal
        ? `Send ${payerName} this PayPal link for ${fmt.money(amount)}.`
        : `Send ${payerName} this IBAN for ${fmt.money(amount)}.`;
  return (
    <section className="rounded-xl border border-border bg-secondary/40 p-3.5">
      <p className="text-[13px] font-semibold text-display">{youPay ? `Pay ${payee.name}` : `Let ${payerName} pay you`}</p>
      <p className="mt-0.5 text-[12px] text-muted-foreground">{intro}</p>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start">
        {payload ? <PayQr value={payload} label={`GiroCode for ${fmt.money(amount)} to ${payee.name}`} className="size-32 shrink-0 rounded-lg border border-border" /> : null}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {payee.iban ? (
            <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5">
              <CreditCard className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] text-muted-foreground">IBAN</span>
                <span className="block truncate font-mono text-[12px] text-display">{formatIban(payee.iban)}</span>
              </span>
              <CopyButton text={payee.iban} label="Copy IBAN" />
            </div>
          ) : null}
          {payee.iban ? (
            <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] text-muted-foreground">Reference</span>
                <span className="block truncate text-[12px] text-display">{reference}</span>
              </span>
              <CopyButton text={reference} label="Copy reference" />
            </div>
          ) : null}
          {paypal && youPay ? (
            <a href={paypal} target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "justify-start")}>
              <ExternalLink className="size-3.5" />
              Pay {fmt.money(amount)} with PayPal
            </a>
          ) : null}
          {paypal && !youPay ? (
            <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] text-muted-foreground">PayPal</span>
                <span className="block truncate text-[12px] text-display">{paypal.replace("https://", "")}</span>
              </span>
              <CopyButton text={paypal} label="Copy PayPal link" />
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** Settings card for your own payment details, which friends see when they owe you. */
export function GettingPaidCard() {
  const { shares } = useKhata();
  const { t } = useLanguage();
  const self = shares.book.self;
  return (
    <section className="rounded-3xl bg-card p-5 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground" aria-hidden>
            <Landmark className="size-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] leading-6 font-semibold tracking-[-0.015em] text-display">{t("Getting paid")}</h2>
            <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">
              {self.iban && self.paypal
                ? t("Friends can scan your GiroCode or open a PayPal link. Members of groups you run see these details too.")
                : self.iban
                  ? t("Friends who owe you can scan a GiroCode for your IBAN. Members of groups you run see it too.")
                  : self.paypal
                    ? t("Friends who owe you get a PayPal link with the amount filled in.")
                    : t("Add an IBAN, a PayPal name, or both. Only the methods you save are offered. Settling in cash still works with neither.")}
            </p>
          </div>
        </div>
        <PaymentDetailsButton person={self} self>
          {t(self.iban || self.paypal ? "Edit" : "Add IBAN / PayPal")}
        </PaymentDetailsButton>
      </div>
      {self.iban || self.paypal ? (
        <dl className="mt-4 grid gap-2.5 sm:grid-cols-2">
          {self.iban ? (
            <div className="rounded-xl border border-border px-3.5 py-2.5">
              <dt className="text-[11px] text-muted-foreground">IBAN</dt>
              <dd className="mt-0.5 truncate font-mono text-[13px] text-display">{formatIban(self.iban)}</dd>
            </div>
          ) : null}
          {self.paypal ? (
            <div className="rounded-xl border border-border px-3.5 py-2.5">
              <dt className="text-[11px] text-muted-foreground">PayPal</dt>
              <dd className="mt-0.5 truncate text-[13px] text-display">paypal.me/{self.paypal}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}
    </section>
  );
}
