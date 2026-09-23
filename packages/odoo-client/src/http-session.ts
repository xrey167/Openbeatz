import { isWithSchema, parseWithSchema } from "@openbeatz/integration-core";
import { z } from "zod";

const cookieName = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/);
const cookieValue = z
  .string()
  .max(4_096)
  .refine((value) => !/[;\r\n]/.test(value), "Cookie values must not contain delimiters");
const cookiePath = z.string().startsWith("/").max(2_048);
const defaultMaxCookies = 50;
const defaultMaxCookieHeaderBytes = 8_192;

export const odooSessionCookieSchema = z.object({
  name: cookieName,
  value: cookieValue,
  path: cookiePath.default("/"),
  expiresAt: z.number().int().nonnegative().optional(),
  secure: z.boolean().default(true),
  httpOnly: z.boolean().default(true),
  sameSite: z.enum(["lax", "strict", "none"]).optional()
});
export type OdooSessionCookie = z.infer<typeof odooSessionCookieSchema>;
export const parseOdooSessionCookie = (input: unknown): OdooSessionCookie =>
  parseWithSchema(odooSessionCookieSchema, input, "Odoo session cookie");
export const isOdooSessionCookie = isWithSchema<OdooSessionCookie>(odooSessionCookieSchema);

export const odooSessionCookieJarOptionsSchema = z
  .object({
    origin: z.string().url(),
    cookies: z.array(odooSessionCookieSchema).max(defaultMaxCookies).optional(),
    maxCookies: z.number().int().positive().max(defaultMaxCookies).optional(),
    maxCookieHeaderBytes: z.number().int().positive().max(65_536).optional()
  })
  .superRefine((options, context) => {
    if ((options.cookies?.length ?? 0) > (options.maxCookies ?? defaultMaxCookies))
      context.addIssue({
        code: "custom",
        path: ["cookies"],
        message: "Initial cookies exceed the configured cookie limit"
      });
  });
export type OdooSessionCookieJarOptions = z.infer<typeof odooSessionCookieJarOptionsSchema>;
export const parseOdooSessionCookieJarOptions = (input: unknown): OdooSessionCookieJarOptions =>
  parseWithSchema(odooSessionCookieJarOptionsSchema, input, "Odoo session cookie jar options");
export const isOdooSessionCookieJarOptions = isWithSchema<OdooSessionCookieJarOptions>(
  odooSessionCookieJarOptionsSchema
);

const cookieKey = (cookie: Pick<OdooSessionCookie, "name" | "path">): string =>
  `${cookie.name}\u0000${cookie.path}`;
const isPathMatch = (requestPath: string, cookiePathValue: string): boolean =>
  requestPath === cookiePathValue ||
  (requestPath.startsWith(cookiePathValue) &&
    (cookiePathValue.endsWith("/") || requestPath[cookiePathValue.length] === "/"));
const defaultCookiePath = (responseUrl: URL): string => {
  const path = responseUrl.pathname;
  const separator = path.lastIndexOf("/");
  return separator <= 0 ? "/" : path.slice(0, separator);
};

/**
 * An origin-scoped, in-memory cookie jar for explicit Odoo web-session integrations.
 * It intentionally refuses Domain attributes and never persists cookie values.
 */
export class OdooSessionCookieJar {
  private readonly origin: string;
  private readonly cookies = new Map<string, OdooSessionCookie>();
  private readonly maxCookies: number;
  private readonly maxCookieHeaderBytes: number;

  public constructor(options: OdooSessionCookieJarOptions) {
    const parsed = parseOdooSessionCookieJarOptions(options);
    this.origin = new URL(parsed.origin).origin;
    this.maxCookies = parsed.maxCookies ?? defaultMaxCookies;
    this.maxCookieHeaderBytes = parsed.maxCookieHeaderBytes ?? defaultMaxCookieHeaderBytes;
    for (const cookie of parsed.cookies ?? []) this.set(cookie);
  }

  public set(input: OdooSessionCookie): void {
    const cookie = parseOdooSessionCookie(input);
    if (cookie.expiresAt !== undefined && cookie.expiresAt <= Date.now()) {
      this.cookies.delete(cookieKey(cookie));
      return;
    }
    this.removeExpired();
    const key = cookieKey(cookie);
    if (!this.cookies.has(key) && this.cookies.size >= this.maxCookies)
      throw new RangeError(`Odoo session cookie limit of ${this.maxCookies} exceeded`);
    const header = [...this.cookies]
      .filter(([existingKey]) => existingKey !== key)
      .map(([, existing]) => `${existing.name}=${existing.value}`)
      .concat(`${cookie.name}=${cookie.value}`)
      .join("; ");
    if (new TextEncoder().encode(header).byteLength > this.maxCookieHeaderBytes)
      throw new RangeError(
        `Odoo session cookie header exceeds the ${this.maxCookieHeaderBytes}-byte limit`
      );
    this.cookies.set(key, cookie);
  }

  /**
   * Stores one Set-Cookie header. Domain cookies are rejected to keep the jar origin-scoped.
   * When supplied, the response URL determines the RFC default path for cookies without Path.
   */
  public setFromHeader(value: string, responseUrl?: string): void {
    const response = responseUrl === undefined ? undefined : new URL(responseUrl);
    if (response !== undefined && response.origin !== this.origin)
      throw new TypeError("Set-Cookie response URL must match the cookie jar origin");
    const segments = value.split(";").map((segment) => segment.trim());
    const pair = segments.shift();
    const separator = pair?.indexOf("=") ?? -1;
    if (separator <= 0 || pair === undefined) throw new TypeError("Invalid Set-Cookie header");
    const cookie: Record<string, unknown> = {
      name: pair.slice(0, separator),
      value: pair.slice(separator + 1),
      ...(response === undefined ? {} : { path: defaultCookiePath(response) })
    };
    let maxAge: number | undefined;
    let expiresAt: number | undefined;
    for (const segment of segments) {
      const index = segment.indexOf("=");
      const attribute = (index < 0 ? segment : segment.slice(0, index)).trim().toLowerCase();
      const attributeValue = index < 0 ? undefined : segment.slice(index + 1).trim();
      if (attribute === "domain")
        throw new TypeError("Domain Set-Cookie attributes are not supported");
      if (attribute === "path" && attributeValue !== undefined) cookie.path = attributeValue;
      if (attribute === "secure") cookie.secure = true;
      if (attribute === "httponly") cookie.httpOnly = true;
      if (attribute === "samesite" && attributeValue !== undefined)
        cookie.sameSite = attributeValue.toLowerCase();
      if (attribute === "max-age" && attributeValue !== undefined) {
        const seconds = Number(attributeValue);
        if (!Number.isInteger(seconds)) throw new TypeError("Invalid Set-Cookie Max-Age attribute");
        maxAge = seconds;
      }
      if (attribute === "expires" && attributeValue !== undefined) {
        const timestamp = Date.parse(attributeValue);
        if (!Number.isNaN(timestamp)) expiresAt = Math.max(0, timestamp);
      }
    }
    if (maxAge !== undefined) cookie.expiresAt = Date.now() + Math.max(0, maxAge) * 1_000;
    else if (expiresAt !== undefined) cookie.expiresAt = expiresAt;
    this.set(cookie as OdooSessionCookie);
  }

  public headerFor(url: string): string | undefined {
    const target = new URL(url);
    if (target.origin !== this.origin) return undefined;
    const now = Date.now();
    const matches: OdooSessionCookie[] = [];
    for (const [key, cookie] of this.cookies) {
      if (cookie.expiresAt !== undefined && cookie.expiresAt <= now) {
        this.cookies.delete(key);
        continue;
      }
      if (cookie.secure && target.protocol !== "https:") continue;
      if (isPathMatch(target.pathname, cookie.path)) matches.push(cookie);
    }
    return matches.length === 0
      ? undefined
      : matches
          .sort((left, right) => right.path.length - left.path.length)
          .map((cookie) => `${cookie.name}=${cookie.value}`)
          .join("; ");
  }

  private removeExpired(now = Date.now()): void {
    for (const [key, cookie] of this.cookies)
      if (cookie.expiresAt !== undefined && cookie.expiresAt <= now) this.cookies.delete(key);
  }
}

export const isOdooSessionCookieJar = (input: unknown): input is OdooSessionCookieJar =>
  input instanceof OdooSessionCookieJar;
