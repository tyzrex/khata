export type CostLine = { name: string; amount: string; category: string; on: boolean };

export type CostTemplateId = "wg" | "couple" | "trip" | "blank";

/** Starting lists for monthly shared costs. A group edits, deletes and adds lines; nothing here is required. */
export const COST_TEMPLATES: { id: CostTemplateId; label: string; hint: string; costs: CostLine[] }[] = [
  {
    id: "wg",
    label: "WG / shared flat",
    hint: "Rent, utilities and the broadcasting fee. Turn off anything this flat does not share.",
    costs: [
      { name: "Miete", amount: "", category: "Bills", on: true },
      { name: "Nebenkosten", amount: "", category: "Bills", on: true },
      { name: "Strom", amount: "", category: "Bills", on: true },
      { name: "Internet", amount: "", category: "Bills", on: true },
      { name: "Rundfunkbeitrag", amount: "18.36", category: "Bills", on: true },
    ],
  },
  {
    id: "couple",
    label: "Couple",
    hint: "Groceries and the bills you both use. Leave out anything one of you pays alone.",
    costs: [
      { name: "Groceries", amount: "", category: "Food", on: true },
      { name: "Internet", amount: "", category: "Bills", on: true },
      { name: "Household", amount: "", category: "Shopping", on: false },
    ],
  },
  {
    id: "trip",
    label: "Trip",
    hint: "Stay, food and getting there. Add the costs this trip actually has.",
    costs: [
      { name: "Stay", amount: "", category: "Stay", on: true },
      { name: "Food", amount: "", category: "Food", on: true },
      { name: "Transport", amount: "", category: "Transport", on: true },
    ],
  },
  {
    id: "blank",
    label: "Empty",
    hint: "One blank line. Name the costs this group shares.",
    costs: [{ name: "", amount: "", category: "Bills", on: true }],
  },
];

const NAME_KEY = "khata.cost-template-by-name";

export function linesFor(id: CostTemplateId): CostLine[] {
  const template = COST_TEMPLATES.find((item) => item.id === id) ?? COST_TEMPLATES[3]!;
  return template.costs.map((line) => ({ ...line }));
}

/** Remember which list a new group asked for, so the first monthly-costs open matches it. */
export function rememberCostTemplate(selfId: string, groupName: string, id: CostTemplateId) {
  const name = groupName.trim().toLowerCase();
  if (!name) return;
  try {
    const raw = window.localStorage.getItem(NAME_KEY + "." + selfId);
    const map = raw ? (JSON.parse(raw) as Record<string, CostTemplateId>) : {};
    map[name] = id;
    window.localStorage.setItem(NAME_KEY + "." + selfId, JSON.stringify(map));
  } catch {
    // The dialog still offers every list when storage is blocked.
  }
}

export function costTemplateFor(selfId: string, groupName: string): CostTemplateId | null {
  try {
    const raw = window.localStorage.getItem(NAME_KEY + "." + selfId);
    if (!raw) return null;
    const id = (JSON.parse(raw) as Record<string, CostTemplateId>)[groupName.trim().toLowerCase()];
    return COST_TEMPLATES.some((item) => item.id === id) ? id : null;
  } catch {
    return null;
  }
}
