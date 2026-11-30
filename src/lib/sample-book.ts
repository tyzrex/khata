import type { SharedCategory } from "@/lib/constants";
import type { SplitMode, SplitParticipant } from "@/lib/split";

export type SampleExpense = {
  id: string;
  groupId: string | null;
  description: string;
  date: string;
  amount: number;
  paidById: string;
  splitMode: SplitMode;
  category: SharedCategory | null;
  note: string;
  participants: SplitParticipant[];
  transactionExternalIds: string[];
};

export type SampleSettlement = {
  id: string;
  groupId: string | null;
  fromPersonId: string;
  toPersonId: string;
  amount: number;
  date: string;
  note: string;
  transactionExternalId: string | null;
};

export const samplePeople = [
  { id: "person-self", name: "You", isSelf: true },
  { id: "person-lena", name: "Lena", isSelf: false },
  { id: "person-jonas", name: "Jonas", isSelf: false },
  { id: "person-mia", name: "Mia", isSelf: false },
] as const;

export const sampleGroup = {
  id: "group-wg",
  name: "WG Kreuzberg",
  memberIds: ["person-self", "person-lena", "person-jonas", "person-mia"],
};

const flat = ["person-self", "person-lena", "person-jonas", "person-mia"].map((personId) => ({ personId }));

export const sampleExpenses: SampleExpense[] = [
  {
    id: "exp-ikea",
    groupId: null,
    description: "IKEA shelves for the hallway",
    date: "2026-09-15",
    amount: 180,
    paidById: "person-self",
    splitMode: "equal",
    category: "Shopping",
    note: "Outside the WG book. Lena paid her half back by PayPal.",
    participants: [{ personId: "person-self" }, { personId: "person-lena" }],
    transactionExternalIds: [],
  },
  {
    id: "exp-internet",
    groupId: "group-wg",
    description: "Internet (Vodafone), September",
    date: "2026-09-27",
    amount: 48,
    paidById: "person-self",
    splitMode: "equal",
    category: "Bills",
    note: "",
    participants: flat,
    transactionExternalIds: [],
  },
  {
    id: "exp-rewe",
    groupId: "group-wg",
    description: "REWE shared groceries",
    date: "2026-10-02",
    amount: 96,
    paidById: "person-jonas",
    splitMode: "equal",
    category: "Food",
    note: "",
    participants: flat,
    transactionExternalIds: [],
  },
  {
    id: "exp-strom",
    groupId: "group-wg",
    description: "Stromabschlag October",
    date: "2026-10-03",
    amount: 120,
    paidById: "person-lena",
    splitMode: "percent",
    category: "Bills",
    note: "Split by room size.",
    participants: [
      { personId: "person-self", weight: 40 },
      { personId: "person-lena", weight: 20 },
      { personId: "person-jonas", weight: 30 },
      { personId: "person-mia", weight: 10 },
    ],
    transactionExternalIds: [],
  },
  {
    id: "exp-pizza",
    groupId: "group-wg",
    description: "Pizza night",
    date: "2026-10-05",
    amount: 54,
    paidById: "person-jonas",
    splitMode: "shares",
    category: "Food",
    note: "",
    participants: [
      { personId: "person-self", weight: 1 },
      { personId: "person-lena", weight: 1 },
      { personId: "person-jonas", weight: 2 },
      { personId: "person-mia", weight: 2 },
    ],
    transactionExternalIds: [],
  },
  {
    id: "exp-kino",
    groupId: "group-wg",
    description: "Kino – Yorck",
    date: "2026-10-06",
    amount: 27,
    paidById: "person-self",
    splitMode: "exact",
    category: "Entertainment",
    note: "Matches the two Girokonto charges the same evening.",
    participants: [
      { personId: "person-self", amount: 12.5 },
      { personId: "person-lena", amount: 14.5 },
    ],
    transactionExternalIds: ["giro-kino-1250", "giro-kino-1450"],
  },
];

export const sampleSettlements: SampleSettlement[] = [
  {
    id: "settle-lena-ikea",
    groupId: null,
    fromPersonId: "person-lena",
    toPersonId: "person-self",
    amount: 90,
    date: "2026-10-06",
    note: "PayPal credited 89,50 €, so the 0,50 € fee stays on the bank line and out of the share book.",
    transactionExternalId: "paypal-lena-8950",
  },
];
