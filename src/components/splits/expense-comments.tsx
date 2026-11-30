"use client";

import { MessageSquare, Send, Trash2 } from "lucide-react";
import { useState } from "react";
import { useKhata } from "@/components/khata-provider";
import { useMoneyFormat } from "@/components/use-money-format";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { ExpenseCommentDto } from "@/db/shares";
import { toast } from "@/lib/status";

function formatCommentTime(value: string, locale: string, timeZone: string) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(new Date(value));
}

export function ExpenseComments({
  expenseId,
  comments,
}: {
  expenseId: string;
  comments: ExpenseCommentDto[];
}) {
  const { shares } = useKhata();
  const fmt = useMoneyFormat();
  const [draft, setDraft] = useState("");
  const [posting, setPosting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function submitComment() {
    const body = draft.trim();
    if (!body) return;
    setPosting(true);
    try {
      await shares.addExpenseComment(expenseId, body);
      setDraft("");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not post comment.");
    } finally {
      setPosting(false);
    }
  }

  async function removeComment(commentId: string) {
    setDeletingId(commentId);
    try {
      await shares.deleteExpenseComment(expenseId, commentId);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not remove comment.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section aria-label="Comments" className="rounded-xl bg-secondary/70 px-3 py-3 text-[13px]">
      <div className="flex items-center gap-1.5 font-semibold text-foreground">
        <MessageSquare className="size-3.5" aria-hidden />
        <span>Comments</span>
        {comments.length > 0 ? <span className="text-muted-foreground">({comments.length})</span> : null}
      </div>

      {comments.length > 0 ? (
        <ul className="mt-2.5 flex flex-col divide-y divide-border">
          {comments.map((comment) => (
            <li key={comment.id} className="flex items-start justify-between gap-2 py-2 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{comment.authorName}</span> · {formatCommentTime(comment.createdAt, fmt.locale, fmt.timezone)}
                </p>
                <p className="mt-0.5 break-words whitespace-pre-wrap text-[13px] leading-5 text-display">{comment.body}</p>
              </div>
              {comment.canDelete ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="size-7 shrink-0 text-muted-foreground hover:text-destructive"
                  disabled={deletingId === comment.id}
                  aria-label="Delete comment"
                  onClick={() => void removeComment(comment.id)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1.5 text-xs text-muted-foreground">No comments yet. Add a note about tip, items, or corrections.</p>
      )}

      <div className="mt-2.5 flex items-end gap-2">
        <Textarea
          rows={2}
          value={draft}
          maxLength={1000}
          placeholder="Add a comment…"
          aria-label="Add a comment"
          onChange={(event) => setDraft(event.target.value)}
          className="min-h-14 flex-1 bg-card text-[13px]"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={posting || !draft.trim()}
          onClick={() => void submitComment()}
          className="shrink-0"
        >
          <Send className="size-3.5" />
          {posting ? "Posting" : "Post"}
        </Button>
      </div>
    </section>
  );
}
