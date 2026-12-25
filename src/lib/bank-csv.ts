/**
 * Reads the CSV statements German banks export (Sparkasse, DKB, ING, N26, Commerzbank and
 * most others) into import rows. Banks agree on nothing — delimiter, preamble lines, column
 * names, date and number formats all differ — so columns are found by name, not position.
 */

export type BankRow = {
  externalId: string;
  legacyExternalId?: string;
  date: string;
  type: "expense" | "income" | "transfer";
  amount: number;
  currency: string;
  merchant: string;
  note: string;
  category: string;
  destinationAccount?: string;
  transferDirection?: "in" | "out";
};

export type BankStatement = { bank: string; rows: BankRow[]; skipped: number; currency: string };

const COLUMNS = {
  bankId: ["transaction id", "transaction-id", "buchungs-id", "transaktions-id", "umsatz-id"],
  date: ["buchungstag", "buchungsdatum", "buchung", "booking date", "date", "datum", "valutadatum", "wertstellung"],
  amount: ["betrag", "betrag (€)", "betrag (eur)", "amount (eur)", "amount", "umsatz in eur", "umsatz"],
  payee: [
    "beguenstigter/zahlungspflichtiger",
    "begünstigter/zahlungspflichtiger",
    "auftraggeber/empfänger",
    "partner name",
    "payee",
    "name zahlungsbeteiligter",
    "empfänger",
    "zahlungsempfänger",
  ],
  recipient: ["zahlungsempfänger*in"],
  payer: ["zahlungspflichtige*r"],
  purpose: ["verwendungszweck", "payment reference", "buchungstext", "umsatzart", "transaction type"],
  currency: ["waehrung", "währung", "currency"],
};

/** Splits one CSV line, honouring quotes and doubled quotes inside them. */
function splitLine(line: string, delimiter: string) {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i]!;
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) {
      cells.push(cell.trim());
      cell = "";
    } else cell += char;
  }
  cells.push(cell.trim());
  return cells;
}

function findColumn(header: string[], names: string[]) {
  for (const name of names) {
    const index = header.findIndex((cell) => cell.toLowerCase() === name);
    if (index >= 0) return index;
  }
  return -1;
}

export function parseGermanDate(value: string): string | null {
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const de = value.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/);
  if (!de) return null;
  const year = de[3]!.length === 2 ? `20${de[3]}` : de[3]!;
  return `${year}-${de[2]!.padStart(2, "0")}-${de[1]!.padStart(2, "0")}`;
}

/** "-1.234,56", "1234,56", "-1'234.56", "-12.34" and "+12,00 €" all read correctly. */
export function parseAmount(value: string): number | null {
  const clean = value.replace(/['’€$£₹\s]|[A-Za-z]{3}/g, "");
  if (!clean) return null;
  const lastComma = clean.lastIndexOf(",");
  const lastDot = clean.lastIndexOf(".");
  const normalized = lastComma > lastDot ? clean.replace(/\./g, "").replace(",", ".") : clean.replace(/,/g, "");
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

function guessBank(header: string[]) {
  const has = (name: string) => header.some((cell) => cell.toLowerCase() === name);
  if (has("auftragskonto") || has("beguenstigter/zahlungspflichtiger")) return "Sparkasse";
  if (has("zahlungsempfänger*in")) return "DKB";
  if (has("auftraggeber/empfänger")) return "ING";
  if (has("partner name") || has("partner iban") || (has("payee") && has("transaction type"))) return "N26";
  if (has("umsatzart") && has("buchungstext")) return "Commerzbank";
  return "Bank";
}

/** FNV-1a: stable, tiny, and plenty to tell statement lines apart within one book. */
function hash(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

const RULES: { match: RegExp; categories: string[] }[] = [
  { match: /\b(expatrio|coracle|fintiba|sperrkonto|bafög|bafoeg|stipendium|daad)\b/i, categories: ["Block Account Monthly", "Income", "Salary"] },
  { match: /\b(gehalt|lohn|salary|bezüge)\b/i, categories: ["Salary", "Income"] },
  { match: /\b(miete|kaltmiete|warmmiete|hausverwaltung|wohnungsbau|studierendenwerk.*miete|wohnheim)\b/i, categories: ["Rent", "Bills"] },
  { match: /\b(rewe|edeka|lidl|aldi|netto|penny|kaufland|norma|alnatura|denns|bio company|tegut|globus|go asia|asia markt)\b/i, categories: ["Groceries", "Food"] },
  { match: /\b(mensa|thoska|studierendenwerk|lieferando|wolt|uber eats|mcdonald|burger king|starbucks|restaurant|cafe|café|bäckerei|backerei|döner)\b/i, categories: ["Food"] },
  { match: /\b(tu ilmenau|technische universität|semesterbeitrag|hochschule|universität)\b/i, categories: ["Bills", "Education"] },
  { match: /\b(deutsche bahn|db vertrieb|db fernverkehr|bvg|mvg|hvv|vbb|rmv|deutschlandticket|flixbus|uber|bolt|tier|lime|shell|aral|esso|jet tankstelle)\b/i, categories: ["Transport"] },
  { match: /\b(stadtwerke|vattenfall|e\.on|eon|enbw|strom|gasag|telekom|vodafone|o2|telefonica|1&1|congstar|beitragsservice|rundfunk)\b/i, categories: ["Bills"] },
  { match: /\b(versicherung|allianz|huk|ergo|axa|debeka|haftpflicht|techniker krankenkasse|\btk\b|aok|barmer|\bdak\b|mawista|dr-walter|hansemerkur)\b/i, categories: ["Insurance", "Bills", "Health"] },
  { match: /\b(netflix|spotify|disney|amazon prime|prime video|apple\.com|icloud|youtube|audible|chatgpt|openai)\b/i, categories: ["Subscriptions", "Entertainment"] },
  { match: /\b(apotheke|arzt|praxis|zahnarzt|klinik)\b/i, categories: ["Health"] },
  { match: /\b(kino|cinema|eventim|steam|playstation)\b/i, categories: ["Entertainment"] },
  { match: /\b(amazon|zalando|ikea|otto|mediamarkt|saturn|dm drogerie|dm-drogerie|rossmann|h&m|primark|decathlon|\baction\b|\btedi\b|woolworth)\b/i, categories: ["Shopping"] },
];

export function guessCategory(text: string, income: boolean, available: string[]) {
  const pick = (names: string[]) => names.map((name) => available.find((cat) => cat.toLowerCase() === name.toLowerCase())).find(Boolean);
  if (income) {
    for (const rule of RULES.slice(0, 2)) {
      if (rule.match.test(text)) {
        const found = pick(rule.categories);
        if (found) return found;
      }
    }
    return pick(["Salary", "Income"]) ?? pick(["Other"]) ?? available[0] ?? "Income";
  }
  for (const rule of RULES) {
    if (rule.categories.includes("Income") || rule.categories.includes("Salary")) continue;
    if (rule.match.test(text)) {
      const found = pick(rule.categories);
      if (found) return found;
    }
  }
  return pick(["Other"]) ?? available[0] ?? "Other";
}

function cleanMerchant(value: string) {
  return value
    .replace(/\s+/g, " ")
    .replace(/\b(SAGT DANKE|GMBH & CO\.? KG|GMBH|AG|SE)\b\.?/gi, "")
    .replace(/\/\/.*$/, "")
    .trim()
    .slice(0, 160);
}

export function parseBankCsv(
  text: string,
  categories: string[],
  currency = "EUR",
  options?: { accountNames?: string[]; currentAccount?: string },
): BankStatement {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim() !== "");
  let headerIndex = -1;
  let delimiter = ";";
  for (let i = 0; i < Math.min(lines.length, 40); i++) {
    for (const candidate of [";", ",", "\t"]) {
      const cells = splitLine(lines[i]!, candidate);
      if (cells.length > 2 && findColumn(cells, COLUMNS.date) >= 0 && findColumn(cells, COLUMNS.amount) >= 0) {
        headerIndex = i;
        delimiter = candidate;
        break;
      }
    }
    if (headerIndex >= 0) break;
  }
  if (headerIndex < 0) throw new Error("No date and amount columns found. Export the statement as CSV from your bank's online banking.");

  const header = splitLine(lines[headerIndex]!, delimiter);
  const col = {
    bankId: findColumn(header, COLUMNS.bankId),
    date: findColumn(header, COLUMNS.date),
    amount: findColumn(header, COLUMNS.amount),
    payee: findColumn(header, COLUMNS.payee),
    recipient: findColumn(header, COLUMNS.recipient),
    payer: findColumn(header, COLUMNS.payer),
    purpose: findColumn(header, COLUMNS.purpose),
    currency: findColumn(header, COLUMNS.currency),
  };
  const expectedCurrency = currency.trim().toUpperCase() || "EUR";
  const otherAccounts = (options?.accountNames ?? [])
    .filter((name) => name.trim() && name.trim().toLowerCase() !== (options?.currentAccount ?? "").trim().toLowerCase());
  const bank = guessBank(header);
  const seen = new Map<string, number>();
  const rows: BankRow[] = [];
  let skipped = 0;

  for (const line of lines.slice(headerIndex + 1)) {
    const cells = splitLine(line, delimiter);
    const date = parseGermanDate(cells[col.date] ?? "");
    const signed = parseAmount(cells[col.amount] ?? "");
    const lineCurrency = (col.currency >= 0 ? (cells[col.currency] ?? "") : "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3);
    if (!date || signed === null || signed === 0 || (lineCurrency && lineCurrency !== expectedCurrency)) {
      skipped++;
      continue;
    }
    const income = signed > 0;
    const counterparty =
      (col.payee >= 0 ? cells[col.payee] : "") || (income ? (col.payer >= 0 ? cells[col.payer] : "") : col.recipient >= 0 ? cells[col.recipient] : "") || "";
    const purpose = col.purpose >= 0 ? (cells[col.purpose] ?? "") : "";
    const combinedText = `${counterparty} ${purpose}`;
    const merchant = cleanMerchant(counterparty || purpose) || (income ? "Incoming payment" : "Card payment");
    const matchedOwnAccount = otherAccounts.find((name) => name.length >= 3 && combinedText.toLowerCase().includes(name.toLowerCase()));
    const isInternalTransfer = /\b(umbuchung|eigenübertrag|eigenuebertrag|internal transfer)\b/i.test(combinedText);
    const key = `${date}|${signed}|${counterparty}|${purpose}`;
    const occurrence = (seen.get(key) ?? 0) + 1;
    seen.set(key, occurrence);
    const transferCategory = categories.find((c) => /^transfer/i.test(c)) ?? "Transfer";
    const legacyExternalId = `csv-${bank.toLowerCase()}-${hash(`${key}|${occurrence}`)}`;
    const bankId = cells[col.bankId]?.trim();
    const stableId = bankId && bankId.length <= 140 && !/^(?:-|n\/?a|notprovided|0)$/i.test(bankId);
    rows.push({
      externalId: stableId ? `csv-id-${bankId}` : legacyExternalId,
      ...(stableId ? { legacyExternalId } : {}),
      date,
      type: isInternalTransfer ? "transfer" : income ? "income" : "expense",
      amount: Math.round(Math.abs(signed) * 100) / 100,
      currency: lineCurrency || expectedCurrency,
      merchant,
      note: purpose.replace(/\s+/g, " ").slice(0, 500),
      category: isInternalTransfer ? transferCategory : guessCategory(combinedText, income, categories),
      ...(isInternalTransfer && !income && matchedOwnAccount ? { destinationAccount: matchedOwnAccount } : {}),
      ...(isInternalTransfer && !(!income && matchedOwnAccount) ? { transferDirection: income ? "in" : "out" } : {}),
    });
  }
  return { bank, rows, skipped, currency: expectedCurrency };
}
