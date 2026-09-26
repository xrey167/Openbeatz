import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { isWithSchema, parseWithSchema } from "@openbeatz/integration-core";
import { z } from "zod";

const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/, "Expected a lowercase SHA-256 digest");
const sourceIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((value) => !/[\r\n]/.test(value), "Source identifiers must not contain line breaks");
const base64UrlSchema = z
  .string()
  .min(1)
  .max(8_192)
  .regex(/^[A-Za-z0-9_-]+$/, "Expected unpadded base64url data");

const decodeKey = (key: string): Buffer => {
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(key))
    throw new TypeError("Analytics source locator key must use base64 or base64url encoding");
  const bytes = Buffer.from(key, key.includes("-") || key.includes("_") ? "base64url" : "base64");
  if (bytes.byteLength !== 32)
    throw new TypeError("Analytics source locator key must decode to exactly 32 bytes");
  return bytes;
};

const isAes256Key = (key: string): boolean => {
  try {
    decodeKey(key);
    return true;
  } catch {
    return false;
  }
};

/** The only provider records which can be resolved by the high-risk live proxy. */
export const analyticsLiveLocatorResourceSchema = z.enum([
  "orders",
  "transactions",
  "tickets",
  "cancellations",
  "vouchers",
  "donations",
  "fees"
]);
export type AnalyticsLiveLocatorResource = z.infer<typeof analyticsLiveLocatorResourceSchema>;
export const parseAnalyticsLiveLocatorResource = (input: unknown): AnalyticsLiveLocatorResource =>
  parseWithSchema(analyticsLiveLocatorResourceSchema, input, "Analytics live locator resource");
export const isAnalyticsLiveLocatorResource = isWithSchema<AnalyticsLiveLocatorResource>(
  analyticsLiveLocatorResourceSchema
);

/**
 * Ciphertext-only row payload accepted by the analytics store. It deliberately
 * has no provider ID or other recoverable identifier at the persistence boundary.
 */
export const analyticsSecureSourceLocatorSchema = z
  .object({
    resource: analyticsLiveLocatorResourceSchema,
    subjectHmac: sha256Schema,
    ciphertext: base64UrlSchema,
    nonce: base64UrlSchema.refine(
      (value) => Buffer.from(value, "base64url").byteLength === 12,
      "Expected a 96-bit AES-GCM nonce"
    ),
    authTag: base64UrlSchema.refine(
      (value) => Buffer.from(value, "base64url").byteLength === 16,
      "Expected a 128-bit AES-GCM authentication tag"
    ),
    keyVersion: z.number().int().positive().max(32_767)
  })
  .strict();
export type AnalyticsSecureSourceLocator = z.infer<typeof analyticsSecureSourceLocatorSchema>;
export const parseAnalyticsSecureSourceLocator = (input: unknown): AnalyticsSecureSourceLocator =>
  parseWithSchema(analyticsSecureSourceLocatorSchema, input, "Encrypted TicketPAY source locator");
export const isAnalyticsSecureSourceLocator = isWithSchema<AnalyticsSecureSourceLocator>(
  analyticsSecureSourceLocatorSchema
);

/** Plaintext exists only in process memory immediately around AES-GCM operations. */
export const analyticsSourceLocatorPlaintextSchema = z
  .object({ providerId: sourceIdSchema, eventSourceId: sourceIdSchema })
  .strict();
export type AnalyticsSourceLocatorPlaintext = z.infer<typeof analyticsSourceLocatorPlaintextSchema>;
export const parseAnalyticsSourceLocatorPlaintext = (
  input: unknown
): AnalyticsSourceLocatorPlaintext =>
  parseWithSchema(
    analyticsSourceLocatorPlaintextSchema,
    input,
    "TicketPAY source locator plaintext"
  );
export const isAnalyticsSourceLocatorPlaintext = isWithSchema<AnalyticsSourceLocatorPlaintext>(
  analyticsSourceLocatorPlaintextSchema
);

export const analyticsSourceLocatorKeySchema = z
  .object({
    keyVersion: z.number().int().positive().max(32_767),
    /** Base64 or base64url encoded 32-byte AES-256 key. Never write this value to logs. */
    key: z
      .string()
      .trim()
      .min(43)
      .max(256)
      .refine((value) => !/[\r\n]/.test(value), "Locator keys must not contain line breaks")
      .refine(isAes256Key, "Locator keys must encode exactly 32 AES-256 key bytes")
  })
  .strict();
export type AnalyticsSourceLocatorKey = z.infer<typeof analyticsSourceLocatorKeySchema>;
export const parseAnalyticsSourceLocatorKey = (input: unknown): AnalyticsSourceLocatorKey =>
  parseWithSchema(analyticsSourceLocatorKeySchema, input, "Analytics source locator key");
export const isAnalyticsSourceLocatorKey = isWithSchema<AnalyticsSourceLocatorKey>(
  analyticsSourceLocatorKeySchema
);

export const analyticsSourceLocatorCipherConfigSchema = z
  .object({
    activeKey: analyticsSourceLocatorKeySchema,
    /** Previous keys remain decrypt-only during a documented rotation overlap. */
    decryptOnlyKeys: z.array(analyticsSourceLocatorKeySchema).max(8).default([])
  })
  .strict()
  .superRefine((value, context) => {
    const versions = [
      value.activeKey.keyVersion,
      ...value.decryptOnlyKeys.map((key) => key.keyVersion)
    ];
    if (new Set(versions).size !== versions.length)
      context.addIssue({
        code: "custom",
        path: ["decryptOnlyKeys"],
        message: "Source locator key versions must be unique"
      });
  });
export type AnalyticsSourceLocatorCipherConfig = z.infer<
  typeof analyticsSourceLocatorCipherConfigSchema
>;
export const parseAnalyticsSourceLocatorCipherConfig = (
  input: unknown
): AnalyticsSourceLocatorCipherConfig =>
  parseWithSchema(
    analyticsSourceLocatorCipherConfigSchema,
    input,
    "Analytics source locator cipher"
  );
export const isAnalyticsSourceLocatorCipherConfig =
  isWithSchema<AnalyticsSourceLocatorCipherConfig>(analyticsSourceLocatorCipherConfigSchema);

export interface AnalyticsSourceLocatorCipher {
  encrypt(input: {
    readonly tenantKey: string;
    readonly resource: AnalyticsLiveLocatorResource;
    readonly subjectHmac: string;
    readonly plaintext: AnalyticsSourceLocatorPlaintext;
  }): AnalyticsSecureSourceLocator;
  decrypt(input: {
    readonly tenantKey: string;
    readonly locator: AnalyticsSecureSourceLocator;
  }): AnalyticsSourceLocatorPlaintext;
}

const associatedData = (input: {
  readonly tenantKey: string;
  readonly resource: AnalyticsLiveLocatorResource;
  readonly subjectHmac: string;
  readonly keyVersion: number;
}): Buffer =>
  Buffer.from(
    `openbeatz.ticketpay.live-locator.v1\u0000${input.tenantKey}\u0000${input.resource}\u0000${input.subjectHmac}\u0000${input.keyVersion}`,
    "utf8"
  );

const checkedTenant = (value: string): string => {
  const tenant = value.trim();
  if (tenant === "" || tenant.length > 128 || /[\r\n]/.test(tenant))
    throw new TypeError("Analytics source locator tenant is invalid");
  return tenant;
};

/**
 * Creates an in-memory AES-256-GCM key ring. It never persists or logs
 * plaintext locators; callers supply only the resulting ciphertext to SQL.
 */
export const createAnalyticsSourceLocatorCipher = (
  input: z.input<typeof analyticsSourceLocatorCipherConfigSchema>
): AnalyticsSourceLocatorCipher => {
  const config = parseAnalyticsSourceLocatorCipherConfig(input);
  const keys = new Map<number, Buffer>([
    [config.activeKey.keyVersion, decodeKey(config.activeKey.key)],
    ...config.decryptOnlyKeys.map((key) => [key.keyVersion, decodeKey(key.key)] as const)
  ]);
  const activeKey = keys.get(config.activeKey.keyVersion);
  if (activeKey === undefined)
    throw new TypeError("Analytics source locator active key is unavailable");

  return {
    encrypt(input) {
      const resource = parseAnalyticsLiveLocatorResource(input.resource);
      const subjectHmac = sha256Schema.parse(input.subjectHmac);
      const tenantKey = checkedTenant(input.tenantKey);
      const plaintext = parseAnalyticsSourceLocatorPlaintext(input.plaintext);
      const nonce = randomBytes(12);
      const payload = Buffer.from(JSON.stringify(plaintext), "utf8");
      const cipher = createCipheriv("aes-256-gcm", activeKey, nonce, { authTagLength: 16 });
      cipher.setAAD(
        associatedData({
          tenantKey,
          resource,
          subjectHmac,
          keyVersion: config.activeKey.keyVersion
        }),
        { plaintextLength: payload.byteLength }
      );
      const ciphertext = Buffer.concat([cipher.update(payload), cipher.final()]);
      return parseAnalyticsSecureSourceLocator({
        resource,
        subjectHmac,
        ciphertext: ciphertext.toString("base64url"),
        nonce: nonce.toString("base64url"),
        authTag: cipher.getAuthTag().toString("base64url"),
        keyVersion: config.activeKey.keyVersion
      });
    },
    decrypt(input) {
      const locator = parseAnalyticsSecureSourceLocator(input.locator);
      const tenantKey = checkedTenant(input.tenantKey);
      const key = keys.get(locator.keyVersion);
      if (key === undefined)
        throw new TypeError("Analytics source locator key version is unavailable");
      const decipher = createDecipheriv(
        "aes-256-gcm",
        key,
        Buffer.from(locator.nonce, "base64url"),
        {
          authTagLength: 16
        }
      );
      decipher.setAAD(
        associatedData({
          tenantKey,
          resource: locator.resource,
          subjectHmac: locator.subjectHmac,
          keyVersion: locator.keyVersion
        })
      );
      decipher.setAuthTag(Buffer.from(locator.authTag, "base64url"));
      const payload = Buffer.concat([
        decipher.update(Buffer.from(locator.ciphertext, "base64url")),
        decipher.final()
      ]);
      let value: unknown;
      try {
        value = JSON.parse(payload.toString("utf8"));
      } catch {
        throw new TypeError("Analytics source locator plaintext is invalid");
      }
      return parseAnalyticsSourceLocatorPlaintext(value);
    }
  };
};
