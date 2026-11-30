import { toPaisa } from "@/lib/money";

export const SPLIT_MODES = ["equal", "exact", "shares", "percent", "adjust", "quantity"] as const;
export type SplitMode = (typeof SPLIT_MODES)[number];

export type ExpensePayer = {
  personId: string;
  amount: number;
};

export class ShareInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShareInputError";
  }
}

const PAISA = 100;

export { toPaisa };

export function fromPaisa(paisa: number) {
  return paisa / PAISA;
}

export type SplitParticipant = {
  personId: string;
  amount?: number;
  weight?: number;
};

export type BuiltSplit = {
  personId: string;
  amount: number;
  weight: number | null;
};

function uniquePeople(participants: SplitParticipant[]) {
  const seen = new Set<string>();
  for (const participant of participants) {
    if (seen.has(participant.personId)) {
      throw new ShareInputError("Each person can appear only once in a split.");
    }
    seen.add(participant.personId);
  }
}

function allocateByWeights(totalPaisa: number, weights: number[]) {
  const sum = weights.reduce((total, weight) => total + weight, 0);
  if (!(sum > 0)) throw new ShareInputError("Split weights must be greater than zero.");
  const raw = weights.map((weight) => (totalPaisa * weight) / sum);
  const floors = raw.map((value) => Math.floor(value));
  let remainder = totalPaisa - floors.reduce((total, value) => total + value, 0);
  const order = raw
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  const shares = [...floors];
  for (const next of order) {
    if (remainder <= 0) break;
    shares[next.index] += 1;
    remainder -= 1;
  }
  return shares;
}

export function buildSplits(input: {
  mode: SplitMode;
  total: number;
  paidById: string;
  participants: SplitParticipant[];
}): BuiltSplit[] {
  if (!SPLIT_MODES.includes(input.mode)) throw new ShareInputError("Choose a supported split method.");
  const totalPaisa = toPaisa(input.total);
  if (totalPaisa <= 0) throw new ShareInputError("Amount must be greater than zero.");
  if (input.participants.length === 0) throw new ShareInputError("Add at least one person to the split.");
  uniquePeople(input.participants);
  // The payer can be absent. That means they covered the bill and took no share,
  // so everyone listed owes them their part.

  if (input.mode === "equal") {
    const base = Math.floor(totalPaisa / input.participants.length);
    let remainder = totalPaisa - base * input.participants.length;
    return input.participants.map((participant) => {
      const extra = remainder > 0 ? 1 : 0;
      remainder -= extra;
      return { personId: participant.personId, amount: fromPaisa(base + extra), weight: null };
    });
  }

  if (input.mode === "adjust") {
    const adjustments = input.participants.map((participant) => toPaisa(participant.weight ?? 0));
    if (adjustments.some((value) => !Number.isFinite(value))) {
      throw new ShareInputError("Adjustments must be valid amounts.");
    }
    const remainingPaisa = totalPaisa - adjustments.reduce((sum, value) => sum + value, 0);
    const count = input.participants.length;
    const base = Math.floor(remainingPaisa / count);
    let remainder = remainingPaisa - base * count;
    return input.participants.map((participant, index) => {
      const extra = remainder > 0 ? 1 : 0;
      remainder -= extra;
      const sharePaisa = base + extra + adjustments[index]!;
      if (sharePaisa < 0) {
        throw new ShareInputError("Adjustments leave someone with a negative share.");
      }
      return {
        personId: participant.personId,
        amount: fromPaisa(sharePaisa),
        weight: fromPaisa(adjustments[index]!),
      };
    });
  }

  if (input.mode === "exact") {
    const amounts = input.participants.map((participant) => {
      const paisa = toPaisa(participant.amount ?? NaN);
      if (!Number.isFinite(paisa) || paisa < 0) throw new ShareInputError("Every exact share needs an amount of zero or more.");
      return paisa;
    });
    const sum = amounts.reduce((total, amount) => total + amount, 0);
    if (sum !== totalPaisa) {
      throw new ShareInputError("Exact shares have to add up to the total.");
    }
    return input.participants.map((participant, index) => ({
      personId: participant.personId,
      amount: fromPaisa(amounts[index]!),
      weight: null,
    }));
  }

  const weights = input.participants.map((participant) => participant.weight ?? NaN);
  const allowsZero = input.mode === "quantity";
  if (weights.some((weight) => !Number.isFinite(weight) || (allowsZero ? weight < 0 : weight <= 0))) {
    throw new ShareInputError(
      allowsZero
        ? "Assigned quantities must be zero or more."
        : input.mode === "percent"
          ? "Every percent must be greater than zero."
          : "Every share count must be greater than zero.",
    );
  }
  if (allowsZero && !weights.some((weight) => weight > 0)) {
    throw new ShareInputError("Assign a positive quantity to at least one person.");
  }
  if (input.mode === "percent") {
    const percent = Math.round(weights.reduce((total, weight) => total + weight, 0) * 100);
    if (percent !== 10000) throw new ShareInputError("Percents have to add up to 100.");
  }
  const shares = allocateByWeights(totalPaisa, weights);
  return input.participants.map((participant, index) => ({
    personId: participant.personId,
    amount: fromPaisa(shares[index]!),
    weight: weights[index]!,
  }));
}

export type PairDebt = {
  fromId: string;
  toId: string;
  amount: number;
};

export type ExpenseForBalance = {
  groupId: string | null;
  paidById: string;
  payers?: ExpensePayer[] | null;
  splits: { personId: string; amount: number }[];
};

export type SettlementForBalance = {
  groupId: string | null;
  fromPersonId: string;
  toPersonId: string;
  amount: number;
};

function pairKey(debtor: string, creditor: string) {
  return `${debtor}\0${creditor}`;
}

function addDebt(matrix: Map<string, number>, debtor: string, creditor: string, paisa: number) {
  if (debtor === creditor || paisa === 0) return;
  let remaining = paisa;
  const reverseKey = pairKey(creditor, debtor);
  const reverse = matrix.get(reverseKey) ?? 0;
  if (reverse > 0) {
    if (reverse >= remaining) {
      const left = reverse - remaining;
      if (left === 0) matrix.delete(reverseKey);
      else matrix.set(reverseKey, left);
      return;
    }
    matrix.delete(reverseKey);
    remaining -= reverse;
  }
  const forwardKey = pairKey(debtor, creditor);
  matrix.set(forwardKey, (matrix.get(forwardKey) ?? 0) + remaining);
}

export function pairwiseDebts(
  expenses: ExpenseForBalance[],
  settlements: SettlementForBalance[],
  groupId?: string,
): PairDebt[] {
  const matrix = new Map<string, number>();
  const inScope = (value: string | null) => (groupId === undefined ? true : value === groupId);

  for (const expense of expenses) {
    if (!inScope(expense.groupId)) continue;
    if (!expense.payers || expense.payers.length === 0) {
      for (const split of expense.splits) {
        addDebt(matrix, split.personId, expense.paidById, toPaisa(split.amount));
      }
      continue;
    }
    const nets = new Map<string, number>();
    for (const payer of expense.payers) {
      nets.set(payer.personId, (nets.get(payer.personId) ?? 0) + toPaisa(payer.amount));
    }
    for (const split of expense.splits) {
      nets.set(split.personId, (nets.get(split.personId) ?? 0) - toPaisa(split.amount));
    }
    const creditors = [...nets.entries()]
      .filter(([, paisa]) => paisa > 0)
      .map(([id, paisa]) => ({ id, paisa }))
      .sort((a, b) => b.paisa - a.paisa || a.id.localeCompare(b.id));
    const debtors = [...nets.entries()]
      .filter(([, paisa]) => paisa < 0)
      .map(([id, paisa]) => ({ id, paisa: -paisa }))
      .sort((a, b) => b.paisa - a.paisa || a.id.localeCompare(b.id));
    let dIdx = 0;
    let cIdx = 0;
    while (dIdx < debtors.length && cIdx < creditors.length) {
      const debtor = debtors[dIdx]!;
      const creditor = creditors[cIdx]!;
      const transfer = Math.min(debtor.paisa, creditor.paisa);
      if (transfer > 0) addDebt(matrix, debtor.id, creditor.id, transfer);
      debtor.paisa -= transfer;
      creditor.paisa -= transfer;
      if (debtor.paisa === 0) dIdx += 1;
      if (creditor.paisa === 0) cIdx += 1;
    }
  }
  for (const settlement of settlements) {
    if (!inScope(settlement.groupId)) continue;
    addDebt(matrix, settlement.toPersonId, settlement.fromPersonId, toPaisa(settlement.amount));
  }

  return [...matrix.entries()]
    .map(([key, paisa]) => {
      const [fromId, toId] = key.split("\0");
      return { fromId: fromId!, toId: toId!, amount: fromPaisa(paisa) };
    })
    .filter((debt) => debt.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.fromId.localeCompare(b.fromId));
}

export function simplifyNets(nets: { id: string; amount: number }[]): PairDebt[] {
  const creditors = nets
    .map((net) => ({ id: net.id, paisa: toPaisa(net.amount) }))
    .filter((net) => net.paisa > 0)
    .sort((a, b) => b.paisa - a.paisa);
  const debtors = nets
    .map((net) => ({ id: net.id, paisa: -toPaisa(net.amount) }))
    .filter((net) => net.paisa > 0)
    .sort((a, b) => b.paisa - a.paisa);
  const result: PairDebt[] = [];
  let debtorIndex = 0;
  let creditorIndex = 0;
  while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
    const debtor = debtors[debtorIndex]!;
    const creditor = creditors[creditorIndex]!;
    const paisa = Math.min(debtor.paisa, creditor.paisa);
    if (paisa > 0) result.push({ fromId: debtor.id, toId: creditor.id, amount: fromPaisa(paisa) });
    debtor.paisa -= paisa;
    creditor.paisa -= paisa;
    if (debtor.paisa === 0) debtorIndex += 1;
    if (creditor.paisa === 0) creditorIndex += 1;
  }
  return result;
}

export function validateExpensePayers(payers: ExpensePayer[], total: number): ExpensePayer[] {
  if (payers.length === 0) throw new ShareInputError("Pick at least one person who paid.");
  const seen = new Set<string>();
  let sum = 0;
  for (const payer of payers) {
    if (seen.has(payer.personId)) throw new ShareInputError("Each payer can appear only once.");
    seen.add(payer.personId);
    const paisa = toPaisa(payer.amount);
    if (!Number.isFinite(paisa) || paisa <= 0) {
      throw new ShareInputError("Every payer amount must be greater than zero.");
    }
    sum += paisa;
  }
  if (sum !== toPaisa(total)) {
    throw new ShareInputError("Payer amounts have to add up to the total.");
  }
  return payers.map((payer) => ({ personId: payer.personId, amount: fromPaisa(toPaisa(payer.amount)) }));
}

export function primaryPayerId(payers: ExpensePayer[]): string {
  return [...payers].sort((a, b) => toPaisa(b.amount) - toPaisa(a.amount))[0]!.personId;
}

export function netsFromDebts(personIds: string[], debts: PairDebt[]) {
  const nets = new Map(personIds.map((id) => [id, 0]));
  for (const debt of debts) {
    nets.set(debt.fromId, (nets.get(debt.fromId) ?? 0) - toPaisa(debt.amount));
    nets.set(debt.toId, (nets.get(debt.toId) ?? 0) + toPaisa(debt.amount));
  }
  return [...nets.entries()].map(([id, paisa]) => ({ id, amount: fromPaisa(paisa) }));
}
