"use client";

import { Check, Copy, Link2, Loader2, Mail, MessageCircle, RefreshCw, Share2, Trash2, Users } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { toast } from "@/lib/status";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ActiveInviteDto, ShareBook } from "@/db/shares";

type Person = ShareBook["people"][number];

export type InviteActions = {
  ensureDirect: (personId: string) => Promise<string>;
  createGroup: (name: string, memberIds: string[]) => Promise<string | null>;
  updateGroup: (id: string, input: { name?: string; memberIds?: string[] }) => Promise<void>;
  createInvite: (groupId: string, input: { email?: string; personId?: string }) => Promise<{ url: string; emailSent: boolean }>;
  revokeInvite: (inviteId: string) => Promise<void>;
};

const emailSchema = z.email("Enter a valid email address");
const NEW_GROUP = "__new__";
const DIRECT = "__direct__";

function daysLeft(expiresAt: string) {
  const days = Math.max(1, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000)));
  return `${days} ${days === 1 ? "day" : "days"}`;
}

export function InviteShareBox({
  url,
  shareLabel,
  email,
  emailSent,
  expiresAt,
  onRefresh,
  onRevoke,
  busy,
}: {
  url: string;
  shareLabel: string;
  email?: string | null;
  emailSent?: boolean;
  expiresAt?: string;
  onRefresh?: () => void;
  onRevoke?: () => void;
  busy?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const shareText = `Join "${shareLabel}" on Khata so we can split expenses: ${url}`;
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  function copy() {
    navigator.clipboard
      .writeText(url)
      .then(() => {
        setCopied(true);
        toast.success("Link copied");
        window.setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => toast.error("Could not copy. Select the link and copy it by hand."));
  }

  function share() {
    navigator.share({ title: "Join me on Khata", text: shareText }).catch(() => {
      // Dismissing the native share sheet rejects.
    });
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {emailSent && email ? (
        <p className="flex items-center gap-2 rounded-xl bg-credit/10 px-3 py-2.5 text-[13px] font-medium text-credit">
          <Check className="size-4 shrink-0" aria-hidden />
          <span className="min-w-0">An email with this link is on its way to {email}.</span>
        </p>
      ) : null}

      <div className="min-w-0 rounded-xl bg-secondary p-1.5 pl-3.5">
        <div className="flex min-w-0 items-start gap-2">
          <p className="min-w-0 flex-1 pt-1.5 font-mono text-[13px] break-all text-display">
            {url}
          </p>
          <Button type="button" size="sm" className="shrink-0" onClick={copy} aria-label="Copy invite link">
            {copied ? <Check /> : <Copy />}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted-foreground">
        <span>
          {email ? `Locked to ${email}` : "Anyone with this link can join"}
          {expiresAt ? ` · expires in ${daysLeft(expiresAt)}` : " · valid 7 days"}
        </span>
        {onRefresh || onRevoke ? (
          <span className="flex items-center gap-2">
            {onRefresh ? (
              <button
                type="button"
                disabled={busy}
                onClick={onRefresh}
                className="inline-flex items-center gap-1 font-medium text-muted-foreground transition-colors hover:text-display disabled:opacity-50"
              >
                <RefreshCw className="size-3" aria-hidden />
                New link
              </button>
            ) : null}
            {onRevoke ? (
              <button
                type="button"
                disabled={busy}
                onClick={onRevoke}
                className="inline-flex items-center gap-1 font-medium text-muted-foreground transition-colors hover:text-destructive disabled:opacity-50"
              >
                <Trash2 className="size-3" aria-hidden />
                Revoke
              </button>
            ) : null}
          </span>
        ) : null}
      </div>

      <div className={canShare ? "grid grid-cols-2 gap-2" : "grid gap-2"}>
        {canShare ? (
          <Button type="button" variant="outline" onClick={share}>
            <Share2 />
            Share
          </Button>
        ) : null}
        <a
          href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ variant: "outline" })}
        >
          <MessageCircle />
          WhatsApp
        </a>
      </div>
    </div>
  );
}

function findMatchingInvite(
  invites: ActiveInviteDto[] | undefined,
  groupId: string | undefined,
  personId: string | undefined,
): ActiveInviteDto | undefined {
  if (!invites?.length || !groupId) return undefined;
  if (personId) {
    return invites.find((inv) => inv.groupId === groupId && inv.personId === personId);
  }
  return invites.find((inv) => inv.groupId === groupId && !inv.personId && !inv.email);
}

/**
 * 1-tap invite sheet: opens directly onto an active shareable link (reusing any
 * unexpired invite or minting one automatically), with optional email delivery,
 * unlinked-member quick picks, or switching to a group.
 */
export function InviteDialog({
  book,
  open,
  onOpenChange,
  groupId,
  person,
  actions,
}: {
  book: ShareBook;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId?: string;
  person?: Person;
  actions: InviteActions;
}) {
  const owned = book.groups.filter((group) => group.kind === "group");
  const [selectedPerson, setSelectedPerson] = useState<Person | undefined>(person);
  const [choice, setChoice] = useState<string>(groupId ?? (person ? DIRECT : (owned[0]?.id ?? NEW_GROUP)));
  const [newName, setNewName] = useState(person ? `${person.name} & you` : "");
  const [emailInput, setEmailInput] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ url: string; emailSent: boolean; email?: string | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoMintedFor = useRef<string | null>(null);

  const direct = choice === DIRECT;
  const creating = choice === NEW_GROUP;
  const selectedGroup = owned.find((item) => item.id === choice);
  const directGroupId =
    selectedPerson && direct
      ? book.groups.find((g) => g.kind === "direct" && g.members.some((m) => m.id === selectedPerson.id))?.id
      : undefined;
  const resolvedGroupId = direct ? directGroupId : creating ? undefined : choice;
  const existingInvite = findMatchingInvite(book.invites, resolvedGroupId, selectedPerson?.id);
  const existingUrl =
    existingInvite && typeof window !== "undefined" ? `${window.location.origin}/invite/${existingInvite.token}` : null;

  const activeUrl = created?.url ?? existingUrl;
  const activeEmail = created ? created.email : existingInvite?.email;
  const activeEmailSent = created?.emailSent ?? false;
  const placeholders =
    !selectedPerson && selectedGroup ? selectedGroup.members.filter((member) => !member.isSelf && !member.linkedUserId) : [];

  async function resolveTargetGroupId() {
    if (direct) {
      if (!selectedPerson) throw new Error("Pick a group.");
      return directGroupId ?? (await actions.ensureDirect(selectedPerson.id));
    }
    if (creating) {
      const name = newName.trim();
      if (!name) throw new Error("Give the group a name.");
      const id = await actions.createGroup(name, selectedPerson ? [book.self.id, selectedPerson.id] : [book.self.id]);
      if (!id) throw new Error("Could not create that group. Try again.");
      setChoice(id);
      return id;
    }
    if (selectedPerson && selectedGroup && !selectedGroup.members.some((member) => member.id === selectedPerson.id)) {
      await actions.updateGroup(selectedGroup.id, {
        memberIds: [...selectedGroup.members.map((member) => member.id), selectedPerson.id],
      });
    }
    return choice;
  }

  async function mintLink(opts?: { email?: string; force?: boolean }) {
    const email = opts?.email?.trim().toLowerCase() || undefined;
    if (email) setSendingEmail(true);
    else setLoading(true);
    setError(null);
    try {
      const targetId = await resolveTargetGroupId();
      const result = await actions.createInvite(targetId, {
        email,
        personId: selectedPerson?.id,
      });
      setCreated({ url: result.url, emailSent: result.emailSent, email: email ?? null });
      if (email) {
        setEmailInput("");
        toast.success(result.emailSent ? `Invite emailed to ${email}` : "Email-locked link created");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create that invite.");
    } finally {
      setLoading(false);
      setSendingEmail(false);
    }
  }

  useEffect(() => {
    if (!open || creating) return;
    if (existingUrl || created) return;
    const key = `${choice}:${selectedPerson?.id ?? "any"}`;
    if (autoMintedFor.current === key) return;
    autoMintedFor.current = key;
    void mintLink();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, choice, selectedPerson?.id, creating, existingUrl]);

  async function handleEmailSubmit(event: FormEvent) {
    event.preventDefault();
    setEmailError(null);
    const trimmed = emailInput.trim();
    const parsed = emailSchema.safeParse(trimmed);
    if (!parsed.success) {
      setEmailError(parsed.error.issues[0]?.message ?? "Enter a valid email address");
      return;
    }
    await mintLink({ email: parsed.data, force: true });
  }

  async function handleRevoke() {
    if (!existingInvite) return;
    setLoading(true);
    setError(null);
    try {
      await actions.revokeInvite(existingInvite.id);
      setCreated(null);
      autoMintedFor.current = `${choice}:${selectedPerson?.id ?? "any"}`;
      toast.success("Invite link revoked");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not revoke that invite.");
    } finally {
      setLoading(false);
    }
  }

  const shareLabel = direct
    ? "our shared expenses"
    : selectedGroup?.name ?? (creating ? newName.trim() || "the new group" : "the group");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {selectedPerson
              ? selectedGroup
                ? `Invite ${selectedPerson.name} to ${selectedGroup.name}`
                : `Invite ${selectedPerson.name}`
              : `Invite to ${selectedGroup?.name ?? "a group"}`}
          </DialogTitle>
          <DialogDescription>
            {selectedPerson
              ? `Share the link below so ${selectedPerson.name} can view and split expenses with you. Your personal ledger stays private.`
              : "Share this link in your group chat. Everyone who joins sees only this group."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {selectedPerson && groupId ? (
            <div className="flex items-center justify-between rounded-xl bg-secondary/70 px-3 py-2 text-[13px]">
              <span>
                Personal link for <span className="font-semibold text-display">{selectedPerson.name}</span> (keeps their past splits)
              </span>
              <button
                type="button"
                className="font-medium text-interactive hover:underline"
                onClick={() => {
                  setSelectedPerson(undefined);
                  setCreated(null);
                  autoMintedFor.current = null;
                }}
              >
                General link
              </button>
            </div>
          ) : null}

          {creating ? (
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void mintLink();
              }}
            >
              <Input
                autoFocus
                autoComplete="off"
                placeholder="New group name (e.g. WG, Trip)"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
              />
              <Button type="submit" disabled={loading || !newName.trim()}>
                {loading ? "Creating…" : "Create"}
              </Button>
            </form>
          ) : loading && !activeUrl ? (
            <div className="flex items-center gap-2.5 rounded-xl bg-secondary px-4 py-3 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Preparing invite link…
            </div>
          ) : activeUrl ? (
            <InviteShareBox
              url={activeUrl}
              shareLabel={shareLabel}
              email={activeEmail}
              emailSent={activeEmailSent}
              expiresAt={existingInvite?.expiresAt}
              busy={loading || sendingEmail}
              onRefresh={() => void mintLink({ force: true })}
              onRevoke={existingInvite ? () => void handleRevoke() : undefined}
            />
          ) : (
            <Button type="button" onClick={() => void mintLink()} disabled={loading}>
              <Link2 />
              Create invite link
            </Button>
          )}

          {error ? (
            <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}

          {!creating ? (
            <form onSubmit={(event) => void handleEmailSubmit(event)} className="border-t border-border pt-3">
              <label className="block text-[13px] font-medium text-display">
                Or send to their email
                <span className="mt-1.5 flex min-w-0 gap-2">
                  <Input
                    type="email"
                    autoComplete="email"
                    placeholder="friend@example.com"
                    value={emailInput}
                    disabled={sendingEmail}
                    className="flex-1"
                    onChange={(event) => {
                      setEmailInput(event.target.value);
                      if (emailError) setEmailError(null);
                    }}
                  />
                  <Button type="submit" variant="outline" className="shrink-0" disabled={sendingEmail || !emailInput.trim()}>
                    <Mail />
                    {sendingEmail ? "Sending…" : "Send"}
                  </Button>
                </span>
              </label>
              {emailError ? <p className="mt-1 text-xs font-medium text-destructive">{emailError}</p> : null}
            </form>
          ) : null}

          {placeholders.length ? (
            <div className="border-t border-border pt-3">
              <p className="text-[13px] font-medium text-display">Link an existing member</p>
              <p className="mt-0.5 text-[12px] text-muted-foreground">Pick someone already in {selectedGroup?.name} so their past shares connect to their account.</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {placeholders.map((member) => (
                  <Button
                    key={member.id}
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => {
                      setSelectedPerson(member);
                      setCreated(null);
                      autoMintedFor.current = null;
                    }}
                  >
                    Invite {member.name}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          {selectedPerson && !groupId ? (
            <details className="border-t border-border pt-3 text-[13px]">
              <summary className="flex w-fit cursor-pointer items-center gap-1.5 font-medium text-muted-foreground hover:text-display">
                <Users className="size-3.5" aria-hidden />
                {direct ? `Or invite ${selectedPerson.name} to a group instead` : `Target: ${selectedGroup?.name ?? "New group"}`}
              </summary>
              <div className="mt-2.5 grid gap-2">
                <Select
                  items={{
                    [DIRECT]: "Just us, no group",
                    ...Object.fromEntries(owned.map((item) => [item.id, item.name])),
                    [NEW_GROUP]: "New group",
                  }}
                  value={choice}
                  onValueChange={(value) => {
                    if (!value) return;
                    setChoice(value);
                    setCreated(null);
                    autoMintedFor.current = null;
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={DIRECT}>Just us, no group</SelectItem>
                    {owned.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.name}
                      </SelectItem>
                    ))}
                    <SelectItem value={NEW_GROUP}>New group</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </details>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
