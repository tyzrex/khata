"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ScanLine, Trash2 } from "lucide-react";
import { useState } from "react";
import { Card } from "@/components/balances-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { requestJson } from "@/lib/api-client";
import { toast } from "@/lib/status";

export type ReceiptProvider = "gemini" | "openai" | "anthropic";

export type ReceiptConfigDto = {
  configured: boolean;
  provider: ReceiptProvider | null;
  model: string | null;
  keyHint: string | null;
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
  const { data } = useQuery({
    queryKey: receiptConfigKey,
    queryFn: async () => (await requestJson<{ config: ReceiptConfigDto }>("/api/receipts/config")).config,
  });

  const [provider, setProvider] = useState<ReceiptProvider>("gemini");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [syncedProvider, setSyncedProvider] = useState<ReceiptProvider | null>(null);

  if (data?.provider && syncedProvider !== data.provider) {
    setSyncedProvider(data.provider);
    setProvider(data.provider);
    setModel(data.model ?? "");
  }

  const save = useMutation({
    mutationFn: () =>
      requestJson<{ config: ReceiptConfigDto }>("/api/receipts/config", {
        method: "PATCH",
        json: {
          provider,
          model: model.trim() || null,
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        },
      }),
    onSuccess: async () => {
      setApiKey("");
      await queryClient.invalidateQueries({ queryKey: receiptConfigKey });
      toast.success("Receipt reader settings saved");
    },
    onError: (caught) => {
      toast.error(caught instanceof Error ? caught.message : "Could not save those receipt reader settings.");
    },
  });

  const remove = useMutation({
    mutationFn: () => requestJson<void>("/api/receipts/config", { method: "DELETE" }),
    onSuccess: async () => {
      setApiKey("");
      setModel("");
      setSyncedProvider(null);
      await queryClient.invalidateQueries({ queryKey: receiptConfigKey });
      toast.success("Receipt reader API key removed");
    },
    onError: (caught) => {
      toast.error(caught instanceof Error ? caught.message : "Could not remove that API key.");
    },
  });

  const meta = PROVIDER_META[provider];
  const trimmedKey = apiKey.trim();
  const keyTooShort = trimmedKey.length > 0 && trimmedKey.length < 8;
  const needsNewKey = !data?.configured || provider !== data.provider;
  const canSave = !save.isPending && !keyTooShort && (!needsNewKey || trimmedKey.length >= 8);

  return (
    <Card
      title="Receipt reader (BYOK)"
      hint="Bring your own Gemini, OpenAI, or Anthropic API key to scan grocery and restaurant receipt photos into itemized expenses."
      aside={
        data?.configured && data.provider ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-credit/10 px-2.5 py-1 text-xs font-medium text-credit">
            <ScanLine className="size-3.5" aria-hidden />
            {PROVIDER_META[data.provider].label} · {data.keyHint}
          </span>
        ) : null
      }
    >
      <div className="grid gap-4">
        <p className="text-[13px] leading-5 text-muted-foreground">
          Your key is encrypted at rest and only used when you scan a receipt. Photos are sent to your chosen provider for parsing and are never stored by Khata. Pasting digital eBon / text receipts also works without any key.
        </p>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="byok-provider">Provider</Label>
            <Select items={PROVIDER_ITEMS} value={provider} onValueChange={(value) => value && setProvider(value as ReceiptProvider)}>
              <SelectTrigger id="byok-provider" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(PROVIDER_META).map(([id, item]) => (
                  <SelectItem key={id} value={id}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="byok-model">
              Model <span className="font-normal text-muted-foreground">· optional</span>
            </Label>
            <Input
              id="byok-model"
              autoComplete="off"
              value={model}
              placeholder={meta.defaultModel}
              onChange={(event) => setModel(event.target.value)}
            />
          </div>
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="byok-key">
            {data?.configured ? (
              <>
                Replace API key <span className="font-normal text-muted-foreground">· optional</span>
              </>
            ) : (
              "API key"
            )}
          </Label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="byok-key"
              type="password"
              autoComplete="off"
              value={apiKey}
              placeholder={data?.configured ? `Saved (${data.keyHint}) — leave blank to keep it` : meta.placeholder}
              onChange={(event) => setApiKey(event.target.value)}
              className="flex-1"
            />
            <div className="flex gap-2">
              <Button type="button" disabled={!canSave} onClick={() => save.mutate()}>
                {save.isPending ? "Saving…" : "Save settings"}
              </Button>
              {data?.configured ? (
                <Button
                  type="button"
                  variant="outline"
                  className="hover:bg-destructive/10 hover:text-destructive"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate()}
                  aria-label="Remove saved receipt reader key"
                >
                  <Trash2 className="size-4" />
                  Remove
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
