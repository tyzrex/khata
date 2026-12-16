import { GROCERY_CATEGORIES } from "@/lib/grocery-categories";
import { ENDPOINTS } from "@/server/agent/openapi";

/** A short guide for a language model, served as /api/v1/llms.txt. */
export function llmsText(origin: string) {
  const base = `${origin}/api/v1`;
  return `# Khata API

> Khata is a personal expense & grocery ledger with a Splitwise-style share book. This API lets an assistant act for one Khata user.

Base URL: ${base}
OpenAPI: ${base}/openapi.json
MCP endpoint: ${origin}/api/mcp (Streamable HTTP; one scoped key per bot).
Auth: send the user's personal key as \`Authorization: Bearer khata_...\` (or \`X-API-Key: khata_...\`). Keys are made in Khata → Settings → API keys.

## Rules

- Call GET /context first (or MCP \`get_context\`). It returns the book's active \`currency\`, \`timezone\`, \`today\`, friends, groups, categories, accounts, and balances. Use the exact names it returns.
- Refer to people by name. "me" is the user. A unique first name is enough.
- If a response has ok:false with \`candidates\`, ask the user which one they meant. Never guess between people: it moves money.
- Every response has \`message\`. Read it back to the user.
- Personal spending → POST /transactions. A bill shared with friends → POST /expenses. Someone paying back → POST /settlements.
- Amounts use the book's base \`currency\` from /context (NPR by default). An entry made in another currency carries that too: send {"currency": "USD", "foreignAmount": 20, "fxRate": 134.25} instead of "amount" and the base amount is computed from those two.
- Dates are YYYY-MM-DD, "today", "yesterday", or "tomorrow" in the book's \`timezone\` (Asia/Kathmandu by default). Date defaults to today.
- Personal receipts & grocery tracking: pass \`receiptData\` on POST /transactions or PATCH /transactions/{id} (and MCP \`create_transaction\` / \`update_transaction\`) to attach itemized lines without creating a duplicate transaction. Passing \`receiptData: null\` clears it; omitting \`receiptData\` on PATCH keeps any existing receipt intact. Pass \`budgetMonths\` (1–24, default 1) on an expense to spread bulk pantry purchases evenly across multiple months in Budgets.
- Each \`receiptData.items\` entry supports: \`description\`, \`englishDescription\` (optional translated label), \`amount\`, \`quantity\` (default 1), \`unit\` (optional, e.g. "kg", "L", "pack"), and grocery \`category\` (${GROCERY_CATEGORIES.join(", ")}). Optional receipt totals: \`taxTip\`, \`discountTotal\`, \`detectedTotal\`.
- Work only within the user's delegated task and the key's read/write/delete permissions. Deletion needs its own scope and an authorized task that includes removal.
- When retrying a POST /expenses or POST /settlements after a timeout, resend it with the same Idempotency-Key header (any unique string, or an "externalId" in the body). The first answer comes back instead of a second entry.

## Endpoints

${ENDPOINTS.map(([method, path, text]) => `- ${method} ${path} — ${text}`).join("\n")}

## Examples

"I spent 450 on lunch at Bajeko Sekuwa with my Nabil card"
POST /transactions {"amount": 450, "merchant": "Bajeko Sekuwa", "category": "Food", "account": "Nabil"}

Accounts are the caller's own; /context lists them. An account name you send is matched
case-insensitively against that list, and an unknown one is rejected rather than created.

"I paid $20 for Figma, the dollar was 134.25"
POST /transactions {"currency": "USD", "foreignAmount": 20, "fxRate": 134.25, "merchant": "Figma", "category": "Bills"}

"Log my REWE grocery trip for 8.67 with butter and salmon"
POST /transactions {"amount": 8.67, "merchant": "REWE Markt", "category": "Groceries", "account": "DKB", "receiptData": {"items": [{"description": "Kerrygold Butter", "englishDescription": "Kerrygold Butter", "amount": 2.39, "quantity": 1, "category": "dairy"}, {"description": "Lachsfilet", "englishDescription": "Salmon fillet", "amount": 6.28, "quantity": 1, "unit": "pack", "category": "meat_seafood"}], "detectedTotal": 8.67}}

"Attach this receipt to my existing REWE transaction tx_123"
PATCH /transactions/tx_123 {"receiptData": {"items": [{"description": "Milka Alpenmilch", "englishDescription": "Milka milk chocolate", "amount": 1.49, "category": "chocolates_desserts"}], "detectedTotal": 1.49}}

"Split dinner 1200 with Sameer and Anita, I paid"
POST /expenses {"description": "Dinner", "amount": 1200, "splitWith": ["Sameer", "Anita"]}

"Rajan paid 3000 for fuel for the Biker Gang"
POST /expenses {"description": "Fuel", "amount": 3000, "group": "Biker Gang", "paidBy": "Rajan"}

"I paid 500 for Anita's movie ticket"
POST /expenses {"description": "Movie ticket", "amount": 500, "splitWith": ["Anita"], "excludeMe": true}

"Groceries 900: my share 600, Anita 300"
POST /expenses {"description": "Groceries", "amount": 900, "splitMode": "exact", "split": {"me": 600, "Anita": 300}}

"Food 300 shared by all three; drinks 200 shared only by Anita and Sameer"
POST /expenses/preview {"description":"Dinner","items":[{"description":"Food","amount":300,"splitWith":["Anita","Sameer"]},{"description":"Drinks","amount":200,"split":[{"person":"Anita"},{"person":"Sameer"}]}]}
Send the same body to POST /expenses with an externalId when ready. The total is derived from the items. A split array selects exactly who shares a line; splitWith also includes the user and payer. Receipt details are returned by GET /expenses/:id. Edits need the current version; receipt details are preserved unless replaced or clearItems:true.

"Sameer paid me back 1425"
POST /settlements {"from": "Sameer", "amount": 1425}

"Make a group Pokhara trip with Sameer and Bikash"
POST /groups {"name": "Pokhara trip", "members": ["Sameer", "Bikash"], "createMissing": true}

"Who owes me?"
GET /balances

"How much did I spend on food this month?"
GET /transactions?category=Food&from=2026-10-01&to=2026-10-31 → data.totals.spent

"Amazon refunded 19.99 on transaction tx_123"
POST /transactions/tx_123/refund {"amount": 19.99, "note": "Returned cable"}

"How many Sperrkonto months and visa work days do I have left?"
GET /student (or MCP \`get_student_status\`)

"Log 4 hours at TU Ilmenau HiWi today (exempt from 140-day cap)"
POST /student/shifts {"employer": "TU Ilmenau HiWi", "hours": 4, "dayType": "exempt"}
`;
}
