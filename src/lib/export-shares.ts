import type { ExpenseDto, SettlementDto } from "@/db/shares/types";

function csvCell(value: string | number | null | undefined): string {
  const raw = value == null ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) return `"${safe.replaceAll('"', '""')}"`;
  return safe;
}

function csvRow(cells: (string | number | null | undefined)[]): string {
  return cells.map(csvCell).join(",");
}

/** Format a group's shared expenses and settlements as an RFC 4180 CSV export. */
export function buildGroupCsv(input: {
  groupName: string;
  baseCurrency: string;
  expenses: ExpenseDto[];
  settlements: SettlementDto[];
}): string {
  const lines: string[] = [
    csvRow([
      "Type",
      "Date",
      "Group",
      "Description",
      "Category",
      `Amount (${input.baseCurrency})`,
      "Typed Currency",
      "Typed Amount",
      "FX Rate",
      "Paid By",
      "Split Mode",
      "Shares",
      "Note",
    ]),
  ];

  type Row = { sortDate: string; sortId: string; line: string };
  const rows: Row[] = [];

  for (const expense of input.expenses) {
    const paidBy = expense.payers?.length
      ? expense.payers.map((payer) => `${payer.name} (${payer.amount.toFixed(2)})`).join("; ")
      : expense.paidByName;
    const shares = expense.splits.map((split) => `${split.name}: ${split.amount.toFixed(2)}`).join("; ");
    rows.push({
      sortDate: expense.date,
      sortId: expense.id,
      line: csvRow([
        "Expense",
        expense.date,
        input.groupName,
        expense.description,
        expense.category ?? "",
        expense.amount.toFixed(2),
        expense.currency ?? input.baseCurrency,
        expense.foreignAmount != null ? expense.foreignAmount.toFixed(2) : "",
        expense.fxRate != null ? String(expense.fxRate) : "",
        paidBy,
        expense.splitMode,
        shares,
        expense.note,
      ]),
    });
  }

  for (const settlement of input.settlements) {
    rows.push({
      sortDate: settlement.date,
      sortId: settlement.id,
      line: csvRow([
        "Settlement",
        settlement.date,
        input.groupName,
        `${settlement.fromName} paid ${settlement.toName}`,
        "",
        settlement.amount.toFixed(2),
        settlement.currency ?? input.baseCurrency,
        settlement.foreignAmount != null ? settlement.foreignAmount.toFixed(2) : "",
        settlement.fxRate != null ? String(settlement.fxRate) : "",
        settlement.fromName,
        "settlement",
        `${settlement.toName}: ${settlement.amount.toFixed(2)}`,
        settlement.note,
      ]),
    });
  }

  rows.sort((a, b) => b.sortDate.localeCompare(a.sortDate) || b.sortId.localeCompare(a.sortId));
  for (const row of rows) lines.push(row.line);
  return `${lines.join("\r\n")}\r\n`;
}
