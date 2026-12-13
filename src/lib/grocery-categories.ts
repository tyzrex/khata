export const GROCERY_CATEGORIES = [
  "produce",
  "dairy",
  "meat_seafood",
  "bakery",
  "daily_foods",
  "chocolates_desserts",
  "snacks",
  "drinks",
  "household",
  "other",
] as const;

export type GroceryCategory = (typeof GROCERY_CATEGORIES)[number];

export const GROCERY_CATEGORY_LABELS: Record<GroceryCategory, string> = {
  produce: "Fruits & veg",
  dairy: "Dairy & eggs",
  meat_seafood: "Meat & seafood",
  bakery: "Bread & bakery",
  daily_foods: "Daily foods & staples",
  chocolates_desserts: "Chocolates & desserts",
  snacks: "Snacks & chips",
  drinks: "Drinks & coffee",
  household: "Household & care",
  other: "Other",
};

const LEGACY_CATEGORY_MAP: Record<string, GroceryCategory> = {
  protein: "meat_seafood",
  pantry: "daily_foods",
};

export function normalizeGroceryName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}%]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function normalizeGroceryCategory(raw: string | null | undefined, fallback: GroceryCategory = "other"): GroceryCategory {
  if (!raw) return fallback;
  const cleaned = raw.trim().toLowerCase();
  if ((GROCERY_CATEGORIES as readonly string[]).includes(cleaned)) return cleaned as GroceryCategory;
  return LEGACY_CATEGORY_MAP[cleaned] ?? fallback;
}

const CATEGORY_RULES: { category: GroceryCategory; match: RegExp }[] = [
  {
    category: "chocolates_desserts",
    match: /(?:schoko\w*|choc\w*|milka|ritter\s*sport|lindt|ferrero|nutella|haribo|gummib\w*|candy|sweets|suss\w*|\beis\b|speiseeis|eiscreme|ice\s*cream|kuchen\w*|cake|torte\w*|brownie|cookie\w*|keks\w*|waffel\w*|waffle|donut|pudding|tiramisu|dessert|mousse|praline|marzipan|karamell|caramel|bonbon|twix|snickers|\bmars\b|bounty|hanuta|duplo|toffifee|knoppers|kinder\s*(?:riegel|schoko|bueno|pingui))/i,
  },
  {
    category: "snacks",
    match: /(?:chips\w*|crisps|nachos|tortilla\s*chips|popcorn|pretzel|salzstangen|cracker|knabber\w*|erdnuss\w*|peanut\w*|cashew\w*|mandel\w*|almond\w*|pistazi\w*|pistachio|walnuss\w*|trail\s*mix|studentenfutter|pringles|doritos|\btuc\b)/i,
  },
  {
    category: "meat_seafood",
    match: /(?:fisch\w*|\bfish\b|lachs\w*|seelachs\w*|salmon|thunfisch\w*|\btuna\b|forelle\w*|trout|dorade|kabeljau|pangasius|hering|matjes|makrele|sardine|garnele\w*|shrimp|scampi|calamari|tintenfisch|muschel\w*|meeresfr\w*|hahn\w*|huhn\w*|hahnchen\w*|haehnchen\w*|pute\w*|turkey|chicken|fleisch\w*|\bmeat\b|rind\w*|\bbeef\b|schwein\w*|\bpork\b|hack\w*|mince\w*|steak|schnitzel|cordon\s*bleu|wurst\w*|bratwurst|currywurst|salami|schinken\w*|\bham\b|speck|\bbacon\b|leberkase|frikadelle|geflugel)/i,
  },
  {
    category: "dairy",
    match: /(?:butter\w*|margarine|kerrygold|ghee|milch\w*|\bmilk\b|haferdrink|mandeldrink|sojadrink|joghurt\w*|yogurt|kase\w*|kaese\w*|cheese|gouda|emmental\w*|cheddar|parmesan|feta|camembert|brie|sahne\w*|schmand|creme\s*fraiche|quark|mozzarella|frischkase|skyr|kefir|\bei\b|\beier\b|freiland\s*ei|\beggs?\b)/i,
  },
  {
    category: "produce",
    match: /(?:banan\w*|apfel\w*|apfels|birne\w*|pear|traub\w*|grape\w*|erdbeer\w*|strawberr\w*|blaubeer\w*|heidelbeer\w*|blueberr\w*|himbeer\w*|raspberr\w*|tomat\w*|gurke\w*|cucumber|kartoffel\w*|potato\w*|zwiebel\w*|onion\w*|knoblauch|garlic|salat\w*|rucola|spinat|obst|gemuse|avocado|zitrone\w*|lemon|limette\w*|lime|mango|ananas|pineapple|orange\w*|mandarine\w*|clementine|karotte\w*|mohre\w*|carrot\w*|paprika|brokkoli|broccoli|blumenkohl|pilz\w*|champignon\w*|mushroom\w*|zucchini|aubergine|ingwer|ginger|petersilie|basilikum|koriander|schnittlauch|lauch|porree)/i,
  },
  {
    category: "bakery",
    match: /(?:brot\w*|\bbread\b|toast\w*|croissant|baguette|bagel|ciabatta|brezel|laugen\w*|pita|fladenbrot|semmel|weck\w*|schrippe)/i,
  },
  {
    category: "drinks",
    match: /(?:wasser\w*|mineralwasser|sprudel|\bwater\b|saft\w*|\bjuice\b|schorle|kaffee\w*|coffee|espresso|cappuccino|latte|\btee\b|\btea\b|eistee|cola|fanta|sprite|limo\w*|bier\w*|\bbeer\b|wein\w*|\bwine\b|sekt|prosecco|energy|red\s*bull|smoothie|\bmate\b)/i,
  },
  {
    category: "household",
    match: /(?:papier|toilettenpapier|kuchenrolle|taschentuch\w*|spul\w*|detergent|waschmittel|weichspul\w*|\bsoap\b|seife|shampoo|duschgel|zahnpasta|zahnburste|\bdeo\b|mullbeutel|trash\s*bag|reiniger|cleaner|schwamm|alufolie|backpapier|frischhalte|kerze|serviett)/i,
  },
  {
    category: "daily_foods",
    match: /(?:reis\w*|\brice\b|nudel\w*|pasta|spaghetti|penne|fusilli|macaroni|mehl\w*|flour|olivenol|rapsol|sonnenblumenol|\bol\b|\boil\b|salz|salt|zucker|sugar|essig|vinegar|sauce|sosse|ketchup|mayo\w*|senf|mustard|pesto|tomatenmark|passata|konserve|bohne\w*|bean\w*|linsen|lentil\w*|kichererbse\w*|chickpea\w*|tofu|tempeh|haferflocken|oats|musli|muesli|cereal|cornflakes|gewurz|spice|pfeffer|curry|honig|honey|marmelade|konfiture|\bjam\b|suppe\w*|soup|eintopf|pizza|lasagne|ravioli|maultaschen|gnocchi|knodel|wrap)/i,
  },
];

export function classifyGroceryCategory(name: string, override?: string | null): GroceryCategory {
  if (override) {
    return normalizeGroceryCategory(override, "other");
  }
  const normalized = normalizeGroceryName(name);
  for (const rule of CATEGORY_RULES) {
    if (rule.match.test(normalized)) return rule.category;
  }
  return "other";
}
