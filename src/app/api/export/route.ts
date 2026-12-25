import { limits } from "@/server/request-guard";
import { defineRoute } from "@/server/route";
import { exportTransactions } from "@/server/services/ledger";

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value == null ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const { GET } = defineRoute()({
  GET: {
    sensitive: true,
    limit: {
      limiter: limits.exports,
      key: ({ userId }) => userId,
      message: (retryAfter) => `Too many export downloads. Try again in ${retryAfter} seconds.`,
    },
    handle: async ({ userId, request }) => {
      const payload = await exportTransactions(userId);
      const format = new URL(request.url).searchParams.get("format")?.toLowerCase();
      if (format === "csv") {
        const header = [
          "Date",
          "Type",
          "Merchant",
          "Category",
          "Account",
          "Destination",
          "Amount",
          "Currency",
          "ForeignAmount",
          "FxRate",
          "BudgetMonths",
          "Note",
        ];
        const lines = [
          header.join(","),
          ...payload.transactions.map((t) =>
            [
              t.date,
              t.type,
              t.merchant,
              t.category,
              t.account,
              t.destinationAccount ?? "",
              t.amount,
              t.currency,
              t.foreignAmount ?? "",
              t.fxRate ?? "",
              t.budgetMonths ?? 1,
              t.note,
            ]
              .map(escapeCsvCell)
              .join(","),
          ),
        ];
        return new Response(`\uFEFF${lines.join("\r\n")}\r\n`, {
          headers: {
            "content-type": "text/csv; charset=utf-8",
            "content-disposition": 'attachment; filename="khata-export.csv"',
          },
        });
      }
      return new Response(JSON.stringify(payload, null, 2), {
        headers: {
          "content-type": "application/json; charset=utf-8",
          "content-disposition": 'attachment; filename="khata-export.json"',
        },
      });
    },
  },
});
