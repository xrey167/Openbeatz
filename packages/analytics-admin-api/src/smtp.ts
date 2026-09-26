import { createTransport } from "nodemailer";
import { z } from "zod";

import { isWithSchema, parseWithSchema } from "@openbeatz/integration-core";
import type { AnalyticsAccount } from "./contracts.js";
import type { EmailVerificationDeliveryPort, PasswordResetDeliveryPort } from "./host.js";

const smtpDeliveryConfigSchema = z
  .object({
    host: z.string().trim().min(1).max(255),
    port: z.number().int().min(1).max(65_535),
    secure: z.boolean(),
    user: z.string().trim().min(1).max(1_000).optional(),
    password: z.string().min(1).max(4_096).optional(),
    from: z.string().email().max(320),
    publicBaseUrl: z
      .string()
      .url()
      .max(2_000)
      .refine((value) => {
        try {
          return new URL(value).protocol === "https:";
        } catch {
          return false;
        }
      }, "Expected an HTTPS public URL")
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.user === undefined) !== (value.password === undefined))
      context.addIssue({
        code: "custom",
        path: [value.user === undefined ? "user" : "password"],
        message: "SMTP user and password must be supplied together"
      });
  });

export type SmtpDeliveryConfig = z.output<typeof smtpDeliveryConfigSchema>;
export const parseSmtpDeliveryConfig = (input: unknown): SmtpDeliveryConfig =>
  parseWithSchema(smtpDeliveryConfigSchema, input, "Analytics SMTP delivery configuration");
export const isSmtpDeliveryConfig = isWithSchema<SmtpDeliveryConfig>(smtpDeliveryConfigSchema);

export interface SmtpMailMessage {
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

/** An intentionally tiny mail boundary; implementations must not log messages. */
export interface SmtpMailTransport {
  sendMail(message: SmtpMailMessage): Promise<unknown>;
}

export interface SmtpDeliveryPortOptions {
  readonly transport: SmtpMailTransport;
  readonly from: string;
  readonly publicBaseUrl: string;
}

export interface SmtpDeliveryPorts {
  readonly verification: EmailVerificationDeliveryPort;
  readonly passwordReset: PasswordResetDeliveryPort;
}

const publicUrl = (baseUrl: string, path: string, token: string): string => {
  const normalizedBase = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const url = new URL(path, normalizedBase);
  url.searchParams.set("token", token);
  return url.toString();
};

const deliver = async (transport: SmtpMailTransport, message: SmtpMailMessage): Promise<void> => {
  try {
    await transport.sendMail(message);
  } catch {
    // Do not retain or decorate the provider error: SMTP libraries can include
    // recipient or message snippets in an error response.
    throw new Error("SMTP delivery failed");
  }
};

const verificationMessage = (
  account: AnalyticsAccount,
  verificationToken: string,
  expiresAt: string,
  from: string,
  publicBaseUrl: string
): SmtpMailMessage => ({
  from,
  to: account.email,
  subject: "Verify your OpenBeatz Analytics account",
  text: [
    "Verify your OpenBeatz Analytics account.",
    "",
    `Open the following link before ${expiresAt}:`,
    publicUrl(publicBaseUrl, "verify-email", verificationToken),
    "",
    "If you did not request this account, you can ignore this email."
  ].join("\n")
});

const passwordResetMessage = (
  account: AnalyticsAccount,
  resetToken: string,
  expiresAt: string,
  from: string,
  publicBaseUrl: string
): SmtpMailMessage => ({
  from,
  to: account.email,
  subject: "Reset your OpenBeatz Analytics password",
  text: [
    "Reset your OpenBeatz Analytics password.",
    "",
    `Open the following link before ${expiresAt}:`,
    publicUrl(publicBaseUrl, "reset-password", resetToken),
    "",
    "If you did not request a reset, you can ignore this email."
  ].join("\n")
});

/**
 * Wraps a mail transport as the two one-time-token delivery ports required by
 * the host. The returned object retains neither configuration nor token state.
 */
export const createSmtpDeliveryPorts = (options: SmtpDeliveryPortOptions): SmtpDeliveryPorts => {
  const config = parseSmtpDeliveryConfig({
    host: "injected-transport.invalid",
    port: 1,
    secure: false,
    from: options.from,
    publicBaseUrl: options.publicBaseUrl
  });
  return {
    verification: {
      deliver: async ({ account, verificationToken, expiresAt }) =>
        deliver(
          options.transport,
          verificationMessage(
            account,
            verificationToken,
            expiresAt,
            config.from,
            config.publicBaseUrl
          )
        )
    },
    passwordReset: {
      deliver: async ({ account, resetToken, expiresAt }) =>
        deliver(
          options.transport,
          passwordResetMessage(account, resetToken, expiresAt, config.from, config.publicBaseUrl)
        )
    }
  };
};

/**
 * Production composition for a normal SMTP server. Credentials remain in the
 * caller's deployment secret store and are passed only to Nodemailer.
 */
export const createNodemailerSmtpDeliveryPorts = (input: unknown): SmtpDeliveryPorts => {
  const config = parseSmtpDeliveryConfig(input);
  const transport = createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    ...(config.user === undefined ? {} : { auth: { user: config.user, pass: config.password! } })
  });
  return createSmtpDeliveryPorts({
    transport: {
      sendMail: async (message) => transport.sendMail(message)
    },
    from: config.from,
    publicBaseUrl: config.publicBaseUrl
  });
};
