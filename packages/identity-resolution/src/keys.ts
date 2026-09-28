import { createHmac } from "node:crypto";

import type { Observation } from "./model.js";

/**
 * Identity key domains (§5.2). A separate union from the source-store
 * `PseudonymDomain`: identity keys use their own secret and always carry the
 * normalizer version in the domain.
 */
export const AUTO_KEY_DOMAINS = [
  "sso-user:v1",
  "person-email-name:v1",
  "person-email-given-dob:v1",
  "person-name-dob-mobile:v1",
  "person-name-dob-zip:v1"
] as const;
export const REVIEW_KEY_DOMAINS = [
  "person-name-mobile:v1",
  "person-name-address:v1",
  "person-name-dob:v1",
  "person-phonetic-dob:v1",
  "person-email-typo:v1",
  "person-name-swapped-dob:v1"
] as const;
export const STAT_KEY_DOMAINS = [
  "person-email:v1",
  "person-phone:v1",
  "person-email-given:v1",
  "person-email-dob:v1",
  "person-phone-given:v1",
  "person-phone-name:v1"
] as const;
export const GUARD_KEY_DOMAINS = ["g-dob:v1", "g-given:v1"] as const;

export type IdentityDomain =
  | (typeof AUTO_KEY_DOMAINS)[number]
  | (typeof REVIEW_KEY_DOMAINS)[number]
  | (typeof STAT_KEY_DOMAINS)[number]
  | (typeof GUARD_KEY_DOMAINS)[number];

export type KeyUse = "auto" | "review" | "stat" | "guard";

export const keyUse = (domain: IdentityDomain): KeyUse =>
  (AUTO_KEY_DOMAINS as readonly string[]).includes(domain)
    ? "auto"
    : (REVIEW_KEY_DOMAINS as readonly string[]).includes(domain)
      ? "review"
      : (STAT_KEY_DOMAINS as readonly string[]).includes(domain)
        ? "stat"
        : "guard";

/** Domain-separated HMAC over the normalized parts (§2.10). */
export type IdentityHasher = (domain: IdentityDomain, parts: readonly string[]) => string;

export const createIdentityHasher = (tenantKey: string, secret: string): IdentityHasher => {
  if (secret.length < 32)
    throw new TypeError("The identity HMAC secret must have at least 32 characters");
  return (domain, parts) =>
    createHmac("sha256", secret)
      .update(`${tenantKey}\u0000${domain}\u0000${parts.join("\u001f")}`)
      .digest("hex");
};

/** HMAC of an internal, non-key value (revision hashes); never a match key. */
export const createRevisionHasher =
  (tenantKey: string, secret: string) =>
  (label: string, value: string): string =>
    createHmac("sha256", secret)
      .update(`${tenantKey}\u0000revision:${label}\u0000${value}`)
      .digest("hex");

const present = (parts: readonly (string | null | undefined)[]): parts is readonly string[] =>
  parts.every((part) => typeof part === "string" && part.length > 0);

/**
 * Builds every key of an observation. A key exists only if all of its parts
 * are present; quality flags have already removed blocked attributes
 * (G10). `email_role` and `email_is_buyers` suppress every e-mail key.
 */
export const buildKeys = (
  observation: Observation,
  hash: IdentityHasher
): Map<IdentityDomain, string> => {
  const keys = new Map<IdentityDomain, string>();
  const add = (domain: IdentityDomain, ...parts: (string | null | undefined)[]): void => {
    if (present(parts)) keys.set(domain, hash(domain, parts));
  };
  const flags = observation.flags;
  const name = observation.name;
  const given = name?.givenPrimary ?? null;
  const family = name?.familyStrict ?? null;
  const dob = observation.dob;
  const emailAllowed = !flags.has("email_role") && !flags.has("email_is_buyers");
  const email = emailAllowed ? (observation.email?.canonical ?? null) : null;
  const phone = observation.phone?.e164 ?? null;
  const mobile = observation.phone?.type === "mobile" ? phone : null;

  add("sso-user:v1", observation.ssoSubject);
  add("person-email-name:v1", email, given, family);
  add("person-email-given-dob:v1", email, given, dob);
  add("person-name-dob-mobile:v1", given, family, dob, mobile);
  add("person-name-dob-zip:v1", given, family, dob, observation.zipKey);

  add("person-name-mobile:v1", given, family, mobile);
  add("person-name-address:v1", given, family, observation.address);
  add("person-name-dob:v1", given, family, dob);
  add("person-phonetic-dob:v1", name?.familyPhonetic ?? null, given, dob);
  if (emailAllowed)
    add(
      "person-email-typo:v1",
      observation.email?.typoCorrected ?? observation.email?.canonical ?? null
    );
  if (name !== null) {
    const pair = [name.givenStrict, name.familyStrict].sort();
    add("person-name-swapped-dob:v1", pair[0], pair[1], dob);
  }

  add("person-email:v1", email);
  add("person-phone:v1", phone);
  add("person-email-given:v1", email, given);
  add("person-email-dob:v1", email, dob);
  add("person-phone-given:v1", phone, given);
  add("person-phone-name:v1", phone, given, family);

  add("g-dob:v1", dob);
  add("g-given:v1", given);
  return keys;
};
