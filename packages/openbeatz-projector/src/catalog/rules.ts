import { maskKey, normalizeN1 } from "./normalize.js";

/**
 * Mapping rules of the article plan (§4.3–§4.7, §5.4) as data plus pure
 * matchers. Deterministic keys (fee type with sign, GET product key with
 * variant key, GET position type, voucher pool) become `auto_link` rules;
 * they link automatically (`rule_verified`) only once the accounting has
 * approved the rule (four-eyes, migration 0008). Name rules only ever
 * propose (review list 50037).
 */

export const RULE_CREATED_BY = "openbeatz-projector";
export const PLAN_EVIDENCE = "doc:docs/openbeatz-article-structure-plan.md";

export interface Target {
  readonly item: string;
  readonly variant: string;
}

export interface DeterministicRule {
  readonly code: string;
  readonly priority: number;
  readonly system: "ticketpay" | "get";
  readonly referenceType: "tp_fee_type" | "tp_voucher_pool" | "get_system_key" | "get_item_type";
  readonly matchField: "fee_type_sign" | "product_variant_key" | "item_type";
  readonly matchOperator: "equals" | "regex";
  readonly matchPattern: string;
  readonly targetItem: string;
  /** Fixed variant code or `{ATTRIBUTE}` (taken from the key). */
  readonly variantTemplate: string;
  readonly attributeExtraction: Readonly<Record<string, unknown>>;
}

// ─── TicketPAY fees (plan §4.4) ──────────────────────────────────────────────

export type FeeSide = "provider" | "customer";

interface FeeRuleSpec {
  readonly feeType: string;
  readonly side: FeeSide;
  readonly item: string;
  /** Fixed variant, or `ZAHLART` / `VERSANDZONE` resolved per key. */
  readonly variant: string;
}

const FEE_RULES: readonly FeeRuleSpec[] = [
  { feeType: "ticket_fee", side: "provider", item: "AR-GEB-ANB-TIC", variant: "STANDARD" },
  { feeType: "ticket_fee", side: "customer", item: "AR-GEB-KUN-VVK", variant: "STANDARD" },
  { feeType: "booking_fee", side: "provider", item: "AR-GEB-ANB-BUC", variant: "STANDARD" },
  { feeType: "commission_fee", side: "provider", item: "AR-GEB-ANB-ZAH", variant: "ZAHLART" },
  {
    feeType: "printing_fee_premium_ticket",
    side: "provider",
    item: "AR-GEB-ANB-SER",
    variant: "DRUCK"
  },
  {
    feeType: "printing_fee_premium_ticket",
    side: "customer",
    item: "AR-GEB-KUN-DRU",
    variant: "STANDARD"
  },
  { feeType: "shipping_fee_de", side: "provider", item: "AR-GEB-ANB-SER", variant: "VERSAND" },
  { feeType: "shipping_fee_eu", side: "provider", item: "AR-GEB-ANB-SER", variant: "VERSAND" },
  { feeType: "shipping_fee_non_eu", side: "provider", item: "AR-GEB-ANB-SER", variant: "VERSAND" },
  { feeType: "shipping_fee_de", side: "customer", item: "AR-GEB-KUN-VER", variant: "DE" },
  { feeType: "shipping_fee_eu", side: "customer", item: "AR-GEB-KUN-VER", variant: "EU" },
  { feeType: "shipping_fee_non_eu", side: "customer", item: "AR-GEB-KUN-VER", variant: "NICHT-EU" },
  { feeType: "repersonalization_fee", side: "provider", item: "AR-GEB-ANB-SER", variant: "UMPERS" },
  {
    feeType: "repersonalization_fee",
    side: "customer",
    item: "AR-GEB-KUN-UMP",
    variant: "STANDARD"
  },
  { feeType: "resale_percentage_fee", side: "provider", item: "AR-GEB-ANB-SER", variant: "RESALE" },
  {
    feeType: "resale_percentage_fee",
    side: "customer",
    item: "AR-GEB-KUN-WVK",
    variant: "STANDARD"
  },
  { feeType: "gift_package", side: "provider", item: "AR-GEB-ANB-SER", variant: "VERPACKUNG" },
  { feeType: "gift_package", side: "customer", item: "AR-GEB-KUN-GES", variant: "STANDARD" },
  { feeType: "refund_fee", side: "provider", item: "AR-GEB-ANB-RUE", variant: "ZAHLART" },
  { feeType: "voucher_fee", side: "provider", item: "AR-GEB-ANB-GSC", variant: "STANDARD" },
  { feeType: "accessibility_fee", side: "provider", item: "AR-GEB-ANB-BAR", variant: "STANDARD" }
];

/** Fee types that are cut off in the source (TPF-99): review only, never linked. */
export const TRUNCATED_FEE_TYPES: ReadonlySet<string> = new Set(["printing_fee_", "shipping_fee_"]);
/** Fee types that always get a review entry although they have a rule (plan §4.4). */
export const REVIEWED_FEE_TYPES: ReadonlySet<string> = new Set(["accessibility_fee"]);

export const FEE_RULES_CATALOG: readonly DeterministicRule[] = FEE_RULES.map((spec, index) => ({
  code: `TPF-${String(index + 1).padStart(2, "0")}`,
  priority: 100,
  system: "ticketpay",
  referenceType: "tp_fee_type",
  matchField: "fee_type_sign",
  matchOperator: "equals",
  matchPattern: `${spec.feeType}|${spec.side}`,
  targetItem: spec.item,
  variantTemplate: spec.variant === "ZAHLART" ? "{ZAHLART}" : spec.variant,
  attributeExtraction:
    spec.variant === "ZAHLART" ? { ZAHLART: { from: "fee_name", map: "payment_method" } } : {}
}));

/** Side of a fee: positive amounts are expenses (provider), negative ones customer fees. */
export const feeSide = (amountCents: number): FeeSide =>
  amountCents > 0 ? "provider" : "customer";

const PAYMENT_METHOD_NAMES: Readonly<Record<string, string>> = {
  "": "OHNE",
  "klarna pay later": "KLARNA-LATER",
  "klarna pay now": "KLARNA-NOW",
  "klarna pay over time": "KLARNA-OVERTIME",
  mastercard: "MASTERCARD",
  "sepa überweisung": "SEPA",
  sofort: "SOFORT",
  visa: "VISA",
  "vorkasse (überweisung)": "VORKASSE",
  ideal: "IDEAL"
};

/** ZAHLART of a commission or refund fee from its name, e.g. "… Visa (TicketPAY)" → VISA. */
export const paymentMethodOfFeeName = (feeName: string | null): string | null => {
  const name = normalizeN1(feeName ?? "")
    .replace(/^(Zahlungsabwicklungsgebühr|Rücküberweisungsgebühr)\s*/i, "")
    .replace(/\s*\(TicketPAY\)$/i, "")
    .trim()
    .toLowerCase();
  return PAYMENT_METHOD_NAMES[name] ?? null;
};

export interface FeeKey {
  readonly feeType: string;
  readonly side: FeeSide;
  readonly feeName: string | null;
}

export type RuleOutcome =
  | {
      readonly kind: "match";
      readonly rule: DeterministicRule;
      readonly target: Target;
      readonly qualifier: string | null;
      /** A review entry is written although the rule matches (e.g. plan-listed checks). */
      readonly reviewReason?: string;
    }
  | {
      readonly kind: "review";
      readonly reason: "new_source_key" | "unknown_attribute_value" | "no_rule";
      readonly proposal?: Target;
      readonly qualifier: string | null;
    };

/** Deterministic rule of a fee key (reference `tp_fee_type`, qualifier side[:ZAHLART]). */
export const matchFee = (key: FeeKey): RuleOutcome => {
  if (TRUNCATED_FEE_TYPES.has(key.feeType))
    return { kind: "review", reason: "new_source_key", qualifier: key.side };
  const rule = FEE_RULES_CATALOG.find(
    (entry) => entry.matchPattern === `${key.feeType}|${key.side}`
  );
  if (rule === undefined) return { kind: "review", reason: "new_source_key", qualifier: key.side };
  if (rule.variantTemplate === "{ZAHLART}") {
    const method = paymentMethodOfFeeName(key.feeName);
    if (method === null)
      return {
        kind: "review",
        reason: "unknown_attribute_value",
        proposal: { item: rule.targetItem, variant: "OHNE" },
        qualifier: `${key.side}:UNBEKANNT`
      };
    return {
      kind: "match",
      rule,
      target: { item: rule.targetItem, variant: method },
      qualifier: `${key.side}:${method}`
    };
  }
  return {
    kind: "match",
    rule,
    target: { item: rule.targetItem, variant: rule.variantTemplate },
    qualifier: key.side,
    ...(REVIEWED_FEE_TYPES.has(key.feeType) ? { reviewReason: "new_source_key" } : {})
  };
};

// ─── Vouchers (plan §4.5) ────────────────────────────────────────────────────

export const VOUCHER_RULE: DeterministicRule = {
  code: "TPV-01",
  priority: 100,
  system: "ticketpay",
  referenceType: "tp_voucher_pool",
  matchField: "item_type",
  matchOperator: "equals",
  matchPattern: "voucher",
  targetItem: "AR-DUR-GSC",
  variantTemplate: "STANDARD",
  attributeExtraction: {}
};

// ─── GET system keys and position types (plan §4.6) ──────────────────────────

const PAWN_KEYS = new Set(["sys_m_se_pawn", "sys_m_se_pawn_return"]);

interface SystemKeyRuleSpec {
  readonly code: string;
  readonly productKeys: ReadonlySet<string> | ((key: string) => boolean);
  readonly item: string;
  readonly attribute: string | null;
  readonly variants: Readonly<Record<string, string>>;
  /** Variant for any variant key (e.g. `standard` of top-ups), when `variants` has no entry. */
  readonly variantOfKey?: (productKey: string) => string | null;
}

const SYSTEM_KEY_RULES: readonly SystemKeyRuleSpec[] = [
  {
    code: "GET-SYS-PFW",
    productKeys: PAWN_KEYS,
    item: "AR-DUR-PFW",
    attribute: "PFANDART",
    variants: {
      becherpfand_2_: "BECHER",
      bierkrugpfand_5_: "KRUG",
      flaschenpfand_2_: "FLASCHE",
      shotpfand_1_: "SHOT",
      pet_pfand_0_25: "PET"
    }
  },
  {
    code: "GET-SYS-KAU",
    productKeys: PAWN_KEYS,
    item: "AR-DUR-KAU",
    attribute: "PFANDART",
    variants: {
      ballpfand_5_: "BALL",
      schluesselpfand_10_: "SCHLUESSEL",
      controllerpfand_10_: "CONTROLLER",
      niuway_5_: "NIUWAY-05",
      niuway_15_: "NIUWAY-15",
      niuway_50_: "NIUWAY-50"
    }
  },
  {
    code: "GET-SYS-TIP",
    productKeys: new Set(["sys_tip"]),
    item: "AR-DUR-TRI",
    attribute: "TRINKGELDART",
    variants: {
      custom: "CUSTOM",
      "percent_5.0000000000": "P05",
      "percent_10.0000000000": "P10",
      "percent_15.0000000000": "P15"
    }
  },
  {
    code: "GET-SYS-FOO",
    productKeys: new Set(["sys_m_se_discount"]),
    item: "AR-MIN-FOO",
    attribute: null,
    variants: { food_voucher: "STANDARD" }
  },
  {
    code: "GET-SYS-AKT",
    productKeys: new Set(["sys_m_se_discount"]),
    item: "AR-MIN-AKT",
    attribute: "AKTION",
    variants: { riesenradflatrate: "RIESENRAD", saturday_discount: "SAMSTAG" }
  },
  {
    code: "GET-SYS-AUF",
    productKeys: (key) => /^topup-(\d+|custom)$/.test(key),
    item: "AR-DUR-AUF",
    attribute: "BETRAG",
    variants: {},
    variantOfKey: (key) => {
      const amount = /^topup-(\d+|custom)$/.exec(key)?.[1];
      if (amount === undefined) return null;
      if (amount === "custom") return "FREI";
      return ["10", "20", "30", "50", "70", "80", "100"].includes(amount) ? amount : null;
    }
  },
  {
    code: "GET-SYS-GIFT",
    productKeys: new Set(["gift-custom"]),
    item: "AR-MIN-FGU",
    attribute: "HERKUNFT",
    variants: {},
    variantOfKey: () => "KASSE"
  }
];

const keyMatches = (spec: SystemKeyRuleSpec, productKey: string) =>
  typeof spec.productKeys === "function"
    ? spec.productKeys(productKey)
    : spec.productKeys.has(productKey);

const regexEscape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const SYSTEM_KEY_RULES_CATALOG: readonly DeterministicRule[] = SYSTEM_KEY_RULES.map(
  (spec) => ({
    code: spec.code,
    priority: 100,
    system: "get",
    referenceType: "get_system_key",
    matchField: "product_variant_key",
    matchOperator: "regex",
    matchPattern:
      typeof spec.productKeys === "function"
        ? spec.code === "GET-SYS-AUF"
          ? "^topup-([0-9]+|custom)\\|"
          : "^.*$"
        : `^(${[...spec.productKeys].map(regexEscape).join("|")})\\|(${
            Object.keys(spec.variants).length === 0
              ? ".*"
              : Object.keys(spec.variants).map(regexEscape).join("|")
          })$`,
    targetItem: spec.item,
    variantTemplate: spec.attribute === null ? "STANDARD" : `{${spec.attribute}}`,
    attributeExtraction:
      spec.attribute === null
        ? {}
        : { [spec.attribute]: { from: "product_variant_key", map: spec.variants } }
  })
);

/** Plan-listed checks on matched keys (saturday_discount: meaning to be confirmed). */
const REVIEWED_SYSTEM_KEYS = new Set(["sys_m_se_discount|saturday_discount"]);

/** Key families whose unknown variant keys are an unknown attribute value, not a missing rule. */
const KNOWN_FAMILIES: readonly [RegExp, Target][] = [
  [/^sys_m_se_pawn(_return)?$/, { item: "AR-DUR-PFW", variant: "BECHER" }],
  [/^sys_tip$/, { item: "AR-DUR-TRI", variant: "CUSTOM" }],
  [/^topup-/, { item: "AR-DUR-AUF", variant: "FREI" }],
  [/^sys_m_se_discount$/, { item: "AR-MIN-AKT", variant: "RIESENRAD" }]
];

/** Deterministic rule of a GET position key (reference `get_system_key`, qualifier = variant key). */
export const matchSystemKey = (productKey: string, variantKey: string | null): RuleOutcome => {
  for (const spec of SYSTEM_KEY_RULES) {
    if (!keyMatches(spec, productKey)) continue;
    const variant =
      (variantKey === null ? undefined : spec.variants[variantKey]) ??
      spec.variantOfKey?.(productKey);
    if (variant === undefined || variant === null) continue;
    const rule = SYSTEM_KEY_RULES_CATALOG.find((entry) => entry.code === spec.code);
    if (rule === undefined) continue;
    return {
      kind: "match",
      rule,
      target: { item: spec.item, variant },
      qualifier: variantKey,
      ...(REVIEWED_SYSTEM_KEYS.has(`${productKey}|${variantKey ?? ""}`)
        ? { reviewReason: "new_source_key" }
        : {})
    };
  }
  const family = KNOWN_FAMILIES.find(([pattern]) => pattern.test(productKey));
  if (family !== undefined)
    return {
      kind: "review",
      reason: "unknown_attribute_value",
      proposal: family[1],
      qualifier: variantKey
    };
  return { kind: "review", reason: "no_rule", qualifier: variantKey };
};

const ITEM_TYPE_TARGETS: Readonly<Record<string, Target>> = {
  OnlineDeliveryValueActivation: { item: "AR-DUR-WAK", variant: "ONLINE" },
  TicketDeliveryValueActivation: { item: "AR-DUR-WAK", variant: "TICKET" },
  TicketOnlineValueActivation: { item: "AR-DUR-WAK", variant: "TICKET-ONLINE" },
  OnlinePayout: { item: "AR-DUR-AUS", variant: "STANDARD" }
};

/** Position types without an article: movements only (category TEC-BEW, no reference). */
export const MOVEMENT_ITEM_TYPES: ReadonlySet<string> = new Set([
  "TicketValidation",
  "TagRestoreToNewTagSrc",
  "TagRestoreToNewTagDest",
  "MoneyTransfer"
]);
/** Position types decided per product or name, not by the type. */
export const PRODUCT_ITEM_TYPES: ReadonlySet<string> = new Set([
  "SellProduct",
  "TopupProduct",
  "ApiChange"
]);

export const ITEM_TYPE_RULES_CATALOG: readonly DeterministicRule[] = Object.entries(
  ITEM_TYPE_TARGETS
).map(([itemType, target], index) => ({
  code: `GET-TYPE-${String(index + 1).padStart(2, "0")}`,
  priority: 100,
  system: "get",
  referenceType: "get_item_type",
  matchField: "item_type",
  matchOperator: "equals",
  matchPattern: itemType,
  targetItem: target.item,
  variantTemplate: target.variant,
  attributeExtraction: {}
}));

/** Deterministic rule of a GET position type (reference `get_item_type`). */
export const matchItemType = (itemType: string): RuleOutcome | null => {
  if (MOVEMENT_ITEM_TYPES.has(itemType) || PRODUCT_ITEM_TYPES.has(itemType)) return null;
  const rule = ITEM_TYPE_RULES_CATALOG.find((entry) => entry.matchPattern === itemType);
  if (rule === undefined) return { kind: "review", reason: "no_rule", qualifier: null };
  return {
    kind: "match",
    rule,
    target: { item: rule.targetItem, variant: rule.variantTemplate },
    qualifier: null
  };
};

export const DETERMINISTIC_RULES: readonly DeterministicRule[] = [
  ...FEE_RULES_CATALOG,
  VOUCHER_RULE,
  ...SYSTEM_KEY_RULES_CATALOG,
  ...ITEM_TYPE_RULES_CATALOG
];

/** A key for the review list: unique-per-row keys (`sys_m_api_<uuid>`) are grouped. */
export const reviewSystemKey = (productKey: string): string =>
  maskKey(
    productKey.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "*")
  );

// ─── Category presets (50038, plan §4.3, §4.4, §4.6) ─────────────────────────

/** TicketPAY article group id → category (and issue type). */
export const ARTICLE_GROUP_CATEGORIES: readonly {
  readonly groupId: string;
  readonly category: string | null;
  readonly issueType?: string;
}[] = [
  { groupId: "313939", category: null, issueType: "FREI" },
  { groupId: "313930", category: "ERL-EIN-WE" },
  { groupId: "315366", category: "ERL-EIN-2T" },
  { groupId: "313932", category: "ERL-EIN-WE" },
  { groupId: "313940", category: "ERL-EIN-2T" },
  { groupId: "313931", category: "ERL-EIN-1T" },
  { groupId: "313933", category: "ERL-EIN-1T" },
  { groupId: "315432", category: "ERL-CMP-STP" },
  { groupId: "322897", category: "ERL-GAS-VOR" },
  { groupId: "315425", category: "ERL-ZUS-ERL" },
  { groupId: "313945", category: "ERL-UPG-TIC" },
  { groupId: "315436", category: "ERL-UPG-VIP" },
  { groupId: "315431", category: "ERL-ZUS-SCH" },
  { groupId: "315437", category: "ERL-ZUS-SCH" },
  { groupId: "320699", category: "ERL-CMP-MIE" },
  { groupId: "320700", category: "ERL-CMP-MIE" },
  { groupId: "320659", category: "ERL-CMP-GLA" }
];

/** GET accounting category key → category (plan §4.6). */
export const ACCOUNTING_CATEGORY_CATEGORIES: Readonly<Record<string, string>> = {
  "food.main": "ERL-GAS-SPE",
  "food.snack": "ERL-GAS-SPE",
  "food.topping": "ERL-GAS-SPE",
  "food.breakfast": "ERL-GAS-FRU",
  "bev.alcoholic.beer": "ERL-GAS-BIE",
  "bev.alcoholic.wine": "ERL-GAS-WEI",
  "bev.alcoholic.mix_wine": "ERL-GAS-WEI",
  "bev.alcoholic.sparkling_wine": "ERL-GAS-WEI",
  "bev.alcoholic.mix_spirits": "ERL-GAS-SPI",
  "bev.alcoholic.mix_spirits.energydrink": "ERL-GAS-SPI",
  "bev.alcoholic.spirits.shot": "ERL-GAS-SPI",
  "bev.alcoholic.spirits.bottle": "ERL-GAS-SPI",
  "bev.alcoholic.other": "ERL-GAS-ALK",
  "bev.nonalcoholic.water": "ERL-GAS-AFG",
  "bev.nonalcoholic.softdrink": "ERL-GAS-AFG",
  "bev.nonalcoholic.energydrink": "ERL-GAS-AFG",
  "bev.nonalcoholic.other": "ERL-GAS-AFG",
  "bev.nonalcoholic.coffee_tea": "ERL-GAS-HEI",
  "goods.merchandise": "ERL-HAN-MER",
  "goods.general": "ERL-HAN-WAR",
  "goods.tobacco": "ERL-HAN-TAB",
  "common.pawn": "DUR-PFW-MEH",
  "common.tip": "DUR-TRI",
  "common.topup": "DUR-GUT-AUF",
  "common.service": "ERL-ZUS-DIE",
  "common.fee": "GEB-KUN-VOR",
  "common.discount": "MIN-RAB-AKT",
  "common.voucher": "DUR-GSC",
  "common.ticket": "ERL-EIN",
  "common.donation": "DUR-SPE"
};

/** GET position type → category preset (plan §4.6). */
export const ITEM_TYPE_CATEGORIES: Readonly<Record<string, string>> = {
  OnlineDeliveryValueActivation: "DUR-GUT-WAK",
  TicketDeliveryValueActivation: "DUR-GUT-WAK",
  TicketOnlineValueActivation: "DUR-GUT-WAK",
  OnlinePayout: "DUR-GUT-AUS",
  TicketValidation: "TEC-BEW",
  TagRestoreToNewTagSrc: "TEC-BEW",
  TagRestoreToNewTagDest: "TEC-BEW",
  MoneyTransfer: "TEC-BEW",
  ApiChange: "TEC-BEW"
};

/** TicketPAY fee type and side → category preset (plan §4.4). */
export const feeCategory = (feeType: string, side: FeeSide): string | null => {
  const rule = FEE_RULES.find((spec) => spec.feeType === feeType && spec.side === side);
  if (rule === undefined) return null;
  return FEE_ITEM_CATEGORIES[rule.item] ?? null;
};

const FEE_ITEM_CATEGORIES: Readonly<Record<string, string>> = {
  "AR-GEB-ANB-TIC": "GEB-ANB-TIC",
  "AR-GEB-ANB-BUC": "GEB-ANB-BUC",
  "AR-GEB-ANB-ZAH": "GEB-ANB-ZAH",
  "AR-GEB-ANB-SER": "GEB-ANB-SER",
  "AR-GEB-ANB-RUE": "GEB-ANB-RUE",
  "AR-GEB-ANB-GSC": "GEB-ANB-GSC",
  "AR-GEB-ANB-BAR": "GEB-ANB-BAR",
  "AR-GEB-KUN-VVK": "GEB-KUN-VVK",
  "AR-GEB-KUN-DRU": "GEB-KUN-DRU",
  "AR-GEB-KUN-VER": "GEB-KUN-VER",
  "AR-GEB-KUN-UMP": "GEB-KUN-UMP",
  "AR-GEB-KUN-WVK": "GEB-KUN-WVK",
  "AR-GEB-KUN-GES": "GEB-KUN-GES"
};

/** All (fee type, side) pairs of the plan, for the category presets. */
export const FEE_TYPE_SIDES: readonly (readonly [string, FeeSide])[] = FEE_RULES.map(
  (spec) => [spec.feeType, spec.side] as const
);
