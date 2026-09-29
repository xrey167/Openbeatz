/**
 * OB26 products that go to the review list although they are mapped
 * (article plan §4.2, table "Diese Fälle gehen trotz Zuordnung in die
 * Prüfliste"). The package gets its components from the plan (§4.1), so
 * `package_without_components` does not apply; its source VAT stays a
 * `vat_mismatch`.
 */
export interface Ob26ReviewCase {
  readonly sourceId: string;
  readonly reason:
    | "vat_mismatch"
    | "unknown_attribute_value"
    | "zero_price_paid_item"
    | "priced_free_item"
    | "no_sales"
    | "pos_price_mismatch"
    | "vat_review"
    | "bundled_credit";
  readonly role: "TICKETING" | "BUCHHALTUNG";
}

const cases = (
  reason: Ob26ReviewCase["reason"],
  role: Ob26ReviewCase["role"],
  ids: readonly string[]
): Ob26ReviewCase[] => ids.map((sourceId) => ({ sourceId, reason, role }));

export const OB26_REVIEW_CASES: readonly Ob26ReviewCase[] = [
  ...cases("vat_mismatch", "BUCHHALTUNG", ["61930"]),
  ...cases("unknown_attribute_value", "TICKETING", ["1624228"]),
  ...cases("zero_price_paid_item", "TICKETING", ["1624042"]),
  ...cases("priced_free_item", "TICKETING", [
    "1624221",
    "1624222",
    "1624231",
    "1624223",
    "1624232",
    "1624219"
  ]),
  ...cases("no_sales", "TICKETING", ["1633850"]),
  ...cases("pos_price_mismatch", "TICKETING", ["1666087", "1660809", "1666085", "1652617"]),
  ...cases("vat_review", "BUCHHALTUNG", ["1646560", "1646416", "1646557", "1646558"]),
  ...cases("bundled_credit", "BUCHHALTUNG", [
    "1666179",
    "1666180",
    "1666181",
    "1666182",
    "1666183",
    "1624036",
    "1624037",
    "1624038",
    "1624039",
    "1624040"
  ])
];
