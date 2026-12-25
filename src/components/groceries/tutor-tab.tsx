"use client";

import { GraduationCap, Loader2, Plus, Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useMoneyFormat } from "@/components/use-money-format";
import { requestJson } from "@/lib/api-client";
import { toast } from "@/lib/status";

type TutorSuggestion = {
  name: string;
  quantity: number;
  unit: string | null;
  preferredStore: string | null;
  estimatedPrice: number | null;
  reason: string;
};

type TutorAnswer = {
  answer: string;
  estimatedMonthlySavings: number | null;
  highlights: string[];
  suggestedBasketAdditions: TutorSuggestion[];
};

const PRESET_QUESTIONS = [
  "Where am I spending the most on groceries, and how can I cut costs this month?",
  "Which store is cheapest for my current shopping basket and frequent items?",
  "Look at my pantry and buying habits — build an economical weekly shopping basket.",
  "Which grocery items jumped in price recently and what should I swap?",
];

export function GroceryTutorTab({
  hasAiKey,
  providers,
  receiptCount,
  productCount,
  onAddSuggestionsToBasket,
}: {
  hasAiKey: boolean;
  providers: { id: string; name: string; provider: string }[];
  receiptCount: number;
  productCount: number;
  onAddSuggestionsToBasket: (items: TutorSuggestion[]) => Promise<void>;
}) {
  const fmt = useMoneyFormat();
  const [accountId, setAccountId] = useState("");
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [result, setResult] = useState<{ question: string; tutor: TutorAnswer } | null>(null);

  async function ask(promptText: string) {
    const clean = promptText.trim();
    if (!clean || !hasAiKey) return;
    setLoading(true);
    try {
      const response = await requestJson<{ tutor: TutorAnswer }>("/api/groceries/tutor", {
        method: "POST",
        json: { question: clean, accountId: accountId || undefined },
        timeoutMs: 65_000,
      });
      setResult({ question: clean, tutor: response.tutor });
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not reach the AI tutor.");
    } finally {
      setLoading(false);
    }
  }

  async function addSuggested(items: TutorSuggestion[]) {
    if (items.length === 0) return;
    setAdding(true);
    try {
      await onAddSuggestionsToBasket(items);
      toast.success(`Added ${items.length} suggested ${items.length === 1 ? "item" : "items"} to your shopping basket.`);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not add suggestions to basket.");
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="grid gap-4">
      <Card className="gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-display">
              <GraduationCap className="size-4 text-brand-tint" />
              AI Grocery &amp; Finance Tutor
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Asking sends your question, store and product details from {receiptCount} receipts ({productCount} products), prices, spending and budget summaries, pantry and basket to an enabled AI provider. Automatic selection may retry with a second enabled provider. Choose one account below to restrict delivery.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {providers.length > 0 && (
            <label className="mb-2 grid w-full gap-1 text-xs">
              Send this question and grocery data to
              <select className="rounded-lg border bg-background p-2" value={accountId} disabled={loading} onChange={(event) => setAccountId(event.target.value)}>
                <option value="">Automatic · {providers.map((account) => account.provider).join(", ")}</option>
                {providers.map((account) => <option key={account.id} value={account.id}>{account.name} · {account.provider} only</option>)}
              </select>
            </label>
          )}
          {PRESET_QUESTIONS.map((preset) => (
            <Button
              key={preset}
              type="button"
              variant="outline"
              size="xs"
              className="h-auto whitespace-normal py-1.5 text-left"
              disabled={!hasAiKey || loading}
              onClick={() => {
                setQuestion(preset);
                void ask(preset);
              }}
            >
              {preset}
            </Button>
          ))}
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void ask(question);
          }}
          className="grid gap-2"
        >
          <Textarea
            rows={3}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask anything about your grocery prices, weekly spending, store choices, or how to hit your budget…"
            className="bg-background text-xs"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            {!hasAiKey ? (
              <span className="text-xs text-muted-foreground">
                Add an AI key in{" "}
                <Link href="/settings" className="font-medium text-interactive underline underline-offset-2">
                  Settings → API &amp; automation
                </Link>{" "}
                to use the Finance Tutor.
              </span>
            ) : (
              <span className="text-[11px] text-muted-foreground">Answers use your exact receipt averages and store totals.</span>
            )}
            <Button type="submit" size="sm" disabled={!hasAiKey || loading || question.trim().length < 2}>
              {loading ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
              {loading ? "Analyzing receipts…" : "Ask tutor"}
            </Button>
          </div>
        </form>
      </Card>

      {result ? (
        <Card className="gap-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <p className="text-xs font-medium text-muted-foreground">“{result.question}”</p>
            {result.tutor.estimatedMonthlySavings != null && result.tutor.estimatedMonthlySavings > 0 ? (
              <Badge variant="outline" className="border-credit/30 bg-credit/10 text-credit">
                Est. savings: {fmt.money(result.tutor.estimatedMonthlySavings)}/mo
              </Badge>
            ) : null}
          </div>

          {result.tutor.highlights.length > 0 ? (
            <ul className="grid gap-1.5 rounded-xl border border-border bg-secondary/40 p-3 text-xs">
              {result.tutor.highlights.map((point, index) => (
                <li key={index} className="flex items-start gap-2 text-display">
                  <span className="mt-1 size-1.5 shrink-0 rounded-full bg-brand" aria-hidden />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="whitespace-pre-line text-sm leading-6 text-foreground">{result.tutor.answer}</div>

          {result.tutor.suggestedBasketAdditions.length > 0 ? (
            <div className="grid gap-2 border-t border-border pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-display">Recommended shopping basket additions</span>
                <Button
                  type="button"
                  size="xs"
                  disabled={adding}
                  onClick={() => void addSuggested(result.tutor.suggestedBasketAdditions)}
                >
                  <Plus className="size-3.5" />
                  Add all to basket ({result.tutor.suggestedBasketAdditions.length})
                </Button>
              </div>
              <div className="divide-y divide-border rounded-xl border border-border">
                {result.tutor.suggestedBasketAdditions.map((item, idx) => (
                  <div key={`${item.name}-${idx}`} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-display">
                        {item.name}
                        {item.quantity !== 1 || item.unit ? (
                          <span className="ml-1.5 font-normal text-muted-foreground">
                            ({item.quantity}{item.unit ? ` ${item.unit}` : ""})
                          </span>
                        ) : null}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {item.preferredStore ? `Best at ${item.preferredStore}` : ""}
                        {item.preferredStore && item.reason ? " · " : ""}
                        {item.reason}
                      </p>
                    </div>
                    {item.estimatedPrice != null ? (
                      <span className="figure shrink-0 font-medium text-display">~{fmt.money(item.estimatedPrice)}</span>
                    ) : null}
                    <Button type="button" variant="outline" size="xs" disabled={adding} onClick={() => void addSuggested([item])}>
                      + Basket
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}
