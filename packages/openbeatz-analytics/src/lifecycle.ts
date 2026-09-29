export type LifecycleStage =
  | "EXCLUDED"
  | "GUEST_ONLY"
  | "PROSPECT"
  | "NEW"
  | "REACTIVATED"
  | "LOYAL"
  | "RETURNING"
  | "LAPSED"
  | "LOST"
  | "CONTACT_ONLY";

export interface LifecycleInput {
  readonly accredited: boolean;
  /** Edition numbers with a sold ticket of the customer (purchase editions). */
  readonly purchaseEditions: readonly number[];
  /** Editions in which the customer took part, with their held lines and how many were invitations or free tickets. */
  readonly participation: readonly {
    readonly edition: number;
    readonly lines: number;
    readonly inviteFree: number;
  }[];
}

/**
 * Lifecycle stage (spec 5.6); the first matching rule wins. `lastClosed` is
 * the last closed edition N.
 */
export const lifecycleStage = (input: LifecycleInput, lastClosed: number): LifecycleStage => {
  if (input.accredited) return "EXCLUDED";
  const purchases = [...new Set(input.purchaseEditions)].sort((left, right) => left - right);
  if (purchases.length === 0) {
    if (input.participation.length === 0) return "CONTACT_ONLY";
    const inviteFree = input.participation.reduce((sum, entry) => sum + entry.inviteFree, 0);
    const lines = input.participation.reduce((sum, entry) => sum + entry.lines, 0);
    if (inviteFree > 0 && inviteFree === lines) return "GUEST_ONLY";
    return "PROSPECT";
  }
  const last = purchases[purchases.length - 1] as number;
  const previous = purchases.length > 1 ? (purchases[purchases.length - 2] as number) : null;
  // NEW, REACTIVATED, LOYAL and RETURNING require a purchase in the last closed
  // edition N or in the running edition N+1; otherwise the customer has lapsed.
  if (last >= lastClosed) {
    if (previous === null) return "NEW";
    if (last - previous >= 2) return "REACTIVATED";
    return purchases.length >= 3 ? "LOYAL" : "RETURNING";
  }
  return last === lastClosed - 1 ? "LAPSED" : "LOST";
};

/** Input restricted to the editions up to `edition` (for the previous stage). */
export const inputUpTo = (input: LifecycleInput, edition: number): LifecycleInput => ({
  ...input,
  purchaseEditions: input.purchaseEditions.filter((entry) => entry <= edition),
  participation: input.participation.filter((entry) => entry.edition <= edition)
});
