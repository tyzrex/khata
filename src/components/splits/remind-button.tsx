"use client";

import { BellRing } from "lucide-react";
import { useState } from "react";
import { useKhata } from "@/components/khata-provider";
import { Button } from "@/components/ui/button";
import { toast } from "@/lib/status";

/** One-tap nudge for someone who owes you: notifies linked users or copies a ready-to-send message. */
export function RemindButton({
  personId,
  groupId,
  label = "Remind",
  size = "xs",
  variant = "outline",
  className,
}: {
  personId: string;
  groupId?: string | null;
  label?: string;
  size?: "xs" | "sm" | "default";
  variant?: "outline" | "ghost" | "secondary";
  className?: string;
}) {
  const { shares } = useKhata();
  const [pending, setPending] = useState(false);

  async function nudge() {
    setPending(true);
    try {
      const result = await shares.remindBalance(personId, groupId);
      if (result.delivered) {
        toast.success(`Reminder sent to ${result.recipientName}`);
        return;
      }
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(result.message);
        toast.success(`Copied reminder for ${result.recipientName}`);
      } else {
        toast.success(result.message);
      }
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not send reminder.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={className}
      disabled={pending}
      onClick={() => void nudge()}
    >
      <BellRing className="size-3.5" aria-hidden />
      {pending ? "Sending…" : label}
    </Button>
  );
}
