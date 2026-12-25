"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Plus, ScanLine, Trash2 } from "lucide-react";
import { useState } from "react";
import { Card } from "@/components/balances-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLanguage } from "@/components/use-language";
import { requestJson } from "@/lib/api-client";
import { toast } from "@/lib/status";

export type ReceiptProvider = "gemini" | "openai" | "anthropic";

export type ReceiptAccountDto = {
  id: string;
  name: string;
  provider: ReceiptProvider;
  model: string | null;
  keyHint: string;
  enabled: boolean;
  sortOrder: number;
};

export type ReceiptConfigDto = {
  configured: boolean;
  provider: ReceiptProvider | null;
  model: string | null;
  keyHint: string | null;
  accounts: ReceiptAccountDto[];
};

export const receiptConfigKey = ["receipt-config"] as const;

export const PROVIDER_META: Record<ReceiptProvider, { label: string; defaultModel: string; placeholder: string }> = {
  gemini: { label: "Google Gemini", defaultModel: "gemini-2.5-flash", placeholder: "AIza..." },
  openai: { label: "OpenAI", defaultModel: "gpt-4.1-mini", placeholder: "sk-..." },
  anthropic: { label: "Anthropic", defaultModel: "claude-haiku-4-5", placeholder: "sk-ant-..." },
};

const PROVIDER_ITEMS: Record<string, string> = Object.fromEntries(
  Object.entries(PROVIDER_META).map(([id, meta]) => [id, meta.label]),
);

export function ReceiptReaderCard() {
  const queryClient = useQueryClient();
  const { t } = useLanguage();
  const { data } = useQuery({
    queryKey: receiptConfigKey,
    queryFn: async () => (await requestJson<{ config: ReceiptConfigDto }>("/api/receipts/config")).config,
  });
  const [provider, setProvider] = useState<ReceiptProvider>("gemini");
  const [name, setName] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");

  const refreshConfig = async () => queryClient.invalidateQueries({ queryKey: receiptConfigKey });
  const add = useMutation({
    mutationFn: () => requestJson<{ config: ReceiptConfigDto }>("/api/receipts/config", {
      method: "POST",
      json: { provider, name: name.trim(), apiKey: apiKey.trim(), model: model.trim() || null },
    }),
    onSuccess: async () => {
      setName("");
      setApiKey("");
      setModel("");
      await refreshConfig();
      toast.success("Receipt reader account added");
    },
    onError: (caught) => toast.error(caught instanceof Error ? caught.message : "Could not add that receipt reader account."),
  });
  const update = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      requestJson(`/api/receipts/config/${id}`, { method: "PATCH", json: { enabled } }),
    onSuccess: refreshConfig,
    onError: (caught) => toast.error(caught instanceof Error ? caught.message : "Could not update that account."),
  });
  const remove = useMutation({
    mutationFn: (id: string) => requestJson<void>(`/api/receipts/config/${id}`, { method: "DELETE" }),
    onSuccess: refreshConfig,
    onError: (caught) => toast.error(caught instanceof Error ? caught.message : "Could not remove that account."),
  });
  const removeAll = useMutation({
    mutationFn: () => requestJson<void>("/api/receipts/config", { method: "DELETE" }),
    onSuccess: async () => {
      await refreshConfig();
      toast.success("All receipt reader accounts removed");
    },
    onError: (caught) => toast.error(caught instanceof Error ? caught.message : "Could not remove those accounts."),
  });

  const meta = PROVIDER_META[provider];
  const accounts = data?.accounts ?? [];
  const canAdd = Boolean(name.trim() && apiKey.trim().length >= 8) && !add.isPending && accounts.length < 10;

  return (
    <Card
      title="Receipt reader (BYOK)"
      hint="Save multiple Gemini, OpenAI, or Anthropic keys. AI features can send receipt images, purchases, pantry items and questions to enabled providers. Requests rotate between enabled accounts and may retry with another provider. Enable only providers you trust with this data."
      aside={data?.configured ? (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-credit/10 px-2.5 py-1 text-xs font-medium text-credit">
          <ScanLine className="size-3.5" aria-hidden />
          {accounts.filter((account) => account.enabled).length} {t("active keys")}
        </span>
      ) : null}
    >
      <div className="grid gap-5">
        <p className="text-[13px] leading-5 text-muted-foreground">
          {t("Keys are encrypted at rest. Receipt photos and grocery names sent for translation go to your selected provider and are not stored by Khata. Digital eBon text parsing still works without an API key.")}
        </p>

        {accounts.length ? (
          <div className="grid gap-2">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-display">{t("Saved accounts")} <span className="font-normal text-muted-foreground">({accounts.length}/10)</span></h3>
              <Button type="button" variant="outline" size="xs" disabled={removeAll.isPending} onClick={() => removeAll.mutate()}>
                <Trash2 className="size-3.5" />{t("Remove all")}
              </Button>
            </div>
            {accounts.map((account) => (
              <div key={account.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-[13px] font-semibold text-display">{account.name}</p>
                    <span className="rounded-md bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{PROVIDER_META[account.provider].label}</span>
                    {account.enabled ? <span className="rounded-md bg-credit/10 px-1.5 py-0.5 text-[10px] font-medium text-credit">{t("Enabled")}</span> : <span className="rounded-md bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{t("Paused")}</span>}
                  </div>
                  <p className="mt-1 truncate text-xs text-muted-foreground">{account.keyHint} · {account.model || PROVIDER_META[account.provider].defaultModel}</p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Button type="button" variant="outline" size="xs" disabled={update.isPending} onClick={() => update.mutate({ id: account.id, enabled: !account.enabled })}>
                    {update.isPending ? <LoaderCircle className="size-3.5 animate-spin" /> : null}
                    {t(account.enabled ? "Pause" : "Enable")}
                  </Button>
                  <Button type="button" variant="outline" size="icon-xs" aria-label={`${t("Remove")} ${account.name}`} disabled={remove.isPending} onClick={() => remove.mutate(account.id)}>
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        <div className="grid gap-3 rounded-xl border border-border bg-secondary/30 p-3 sm:p-4">
          <div>
            <h3 className="text-sm font-semibold text-display">{t("Add an API account")}</h3>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{t("Add another key for the same provider or spread requests across providers. Up to 10 keys.")}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="byok-provider">{t("Provider")}</Label>
              <Select items={PROVIDER_ITEMS} value={provider} onValueChange={(value) => value && setProvider(value as ReceiptProvider)}>
                <SelectTrigger id="byok-provider" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(PROVIDER_META).map(([id, item]) => <SelectItem key={id} value={id}>{item.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="byok-name">{t("Account name")}</Label>
              <Input id="byok-name" value={name} onChange={(event) => setName(event.target.value)} placeholder={t("e.g. Gemini personal")} maxLength={60} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="byok-model">{t("Model")} <span className="font-normal text-muted-foreground">· {t("optional")}</span></Label>
              <Input id="byok-model" autoComplete="off" value={model} placeholder={meta.defaultModel} onChange={(event) => setModel(event.target.value)} maxLength={80} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="byok-key">{t("API key")}</Label>
              <Input id="byok-key" type="password" autoComplete="off" value={apiKey} placeholder={meta.placeholder} onChange={(event) => setApiKey(event.target.value)} />
            </div>
          </div>
          <div>
            <Button type="button" disabled={!canAdd} onClick={() => add.mutate()}>
              {add.isPending ? <LoaderCircle className="animate-spin" /> : <Plus />}
              {add.isPending ? t("Adding account…") : t("Add account")}
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}
