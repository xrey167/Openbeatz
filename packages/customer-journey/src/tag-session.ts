/** A GET chip session address used by `tags/{tagNr}/sessions/{sessionCounter}/transactions`. */
export interface GetTagSessionReference {
  readonly tagNr: string;
  readonly sessionCounter: string;
}

export type GetTagSessionParser = (tagSession: string) => GetTagSessionReference | undefined;

/**
 * Splits a GET tag-assignment `tagSession` into tag number and session
 * counter. GET documents both parts separately on the tag endpoints but only
 * a combined string on tag assignments; the counter is the trailing integer
 * after a separator (`-`, `_`, `:`, `/`, `#`, `.` or whitespace). Anything
 * else is reported as unresolved instead of being guessed. Callers can inject
 * their own parser once the provider format is confirmed.
 */
export const parseGetTagSession: GetTagSessionParser = (tagSession) => {
  const match = /^(.*[^\s:/#_.-])[\s:/#_.-]+(\d+)$/.exec(tagSession.trim());
  if (match === null) return undefined;
  const [, tagNr, sessionCounter] = match;
  if (tagNr === undefined || sessionCounter === undefined) return undefined;
  return { tagNr, sessionCounter };
};
