import { getBookPreferences } from "@/db/book-preferences";
import { recordNotifications } from "@/db/notifications";
import { getShareBook } from "@/db/shares";
import { displayName } from "@/db/shares/names";
import { formatMoney } from "@/lib/format";
import { ShareInputError } from "@/lib/split";
import { NotFoundError, RateLimitError } from "@/server/errors";
import { sendDirectPush } from "@/server/push";

const COOLDOWN_MS = 12 * 60 * 60 * 1000;
const recentNudges = new Map<string, number>();

export type BalanceNudgeResult = {
  delivered: boolean;
  channel: "notification" | "copy";
  recipientName: string;
  amount: number;
  message: string;
};

/**
 * Send a one-tap payment reminder to someone who owes the caller money.
 *
 * Linked Khata users receive an in-app notification + Web Push (subject to a 12h cooldown per
 * sender/recipient pair). Unlinked friends still get a ready-to-share reminder string carrying
 * the exact amount and any configured IBAN or PayPal handle.
 */
export async function sendBalanceNudge(
  actorId: string,
  input: { personId: string; groupId?: string | null },
): Promise<BalanceNudgeResult> {
  const [book, prefs, senderName] = await Promise.all([
    getShareBook(actorId),
    getBookPreferences(actorId),
    displayName(actorId),
  ]);

  let targetPerson = book.people.find((person) => person.id === input.personId && !person.isSelf);
  let scopeTitle: string | null = null;
  let amount = 0;
  let targetUrl = "/balances";

  if (input.groupId) {
    const owned = book.groups.find((group) => group.id === input.groupId);
    const joined = owned ? null : book.joinedGroups.find((group) => group.id === input.groupId);
    if (!owned && !joined) throw new NotFoundError("That group was not found.");
    const group = owned ?? joined!;
    scopeTitle = group.name;
    targetUrl = `/groups/${encodeURIComponent(group.id)}?tab=balances`;
    targetPerson = group.members.find((person) => person.id === input.personId && !person.isSelf) ?? targetPerson;
    const debt = group.balances.youAreOwed.find((item) => item.fromId === input.personId);
    amount = debt?.amount ?? 0;
  } else {
    const ownDebt = book.overall.youAreOwed.find((item) => item.fromId === input.personId);
    if (ownDebt) amount += ownDebt.amount;
    for (const group of book.joinedGroups) {
      const debt = group.balances.youAreOwed.find((item) => item.fromId === input.personId);
      if (debt) {
        amount += debt.amount;
        if (!targetPerson) targetPerson = group.members.find((person) => person.id === input.personId && !person.isSelf);
      }
    }
  }

  if (!targetPerson) throw new NotFoundError("That person is not in your book.");
  if (amount < 0.005) {
    throw new ShareInputError(`${targetPerson.name} does not owe you anything right now.`);
  }

  const formattedAmount = formatMoney(amount, prefs);
  const where = scopeTitle ? ` in ${scopeTitle}` : "";
  const paymentHints: string[] = [];
  if (book.self.iban) paymentHints.push(`IBAN: ${book.self.iban}`);
  if (book.self.paypal) paymentHints.push(`PayPal: paypal.me/${book.self.paypal}`);
  const payLine = paymentHints.length ? ` (${paymentHints.join(" · ")})` : "";
  const message = `Hey ${targetPerson.name.split(" ")[0] ?? targetPerson.name}, friendly reminder for ${formattedAmount}${where} on Khata${payLine}.`;

  const linkedUserId = targetPerson.linkedUserId;
  if (!linkedUserId) {
    return {
      delivered: false,
      channel: "copy",
      recipientName: targetPerson.name,
      amount,
      message,
    };
  }

  const cooldownKey = `${actorId}:${linkedUserId}:${input.groupId ?? "all"}`;
  const last = recentNudges.get(cooldownKey) ?? 0;
  const elapsed = Date.now() - last;
  if (elapsed < COOLDOWN_MS) {
    const remainingSeconds = Math.max(60, Math.ceil((COOLDOWN_MS - elapsed) / 1000));
    throw new RateLimitError("You already sent a reminder recently. Wait a while before nudging again.", remainingSeconds);
  }
  recentNudges.set(cooldownKey, Date.now());

  const title = scopeTitle ? `Reminder · ${scopeTitle}` : "Balance reminder";
  const detail = `${senderName} nudged you about ${formattedAmount}${where}`;
  const dayKey = new Date().toISOString().slice(0, 10);

  await recordNotifications([
    {
      userId: linkedUserId,
      kind: "balance_due",
      title,
      detail,
      url: targetUrl,
      amount,
      eventKey: `nudge:${actorId}:${input.groupId ?? "all"}:${dayKey}:${Math.floor(Date.now() / COOLDOWN_MS)}`,
    },
  ]);

  await sendDirectPush(linkedUserId, {
    title,
    body: detail,
    url: targetUrl,
    tag: `khata-nudge-${actorId}-${input.groupId ?? "all"}`,
  });

  return {
    delivered: true,
    channel: "notification",
    recipientName: targetPerson.name,
    amount,
    message,
  };
}
