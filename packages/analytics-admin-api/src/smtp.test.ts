import { describe, expect, it } from "vitest";

import {
  createSmtpDeliveryPorts,
  isSmtpDeliveryConfig,
  parseSmtpDeliveryConfig,
  type SmtpMailTransport
} from "./smtp.js";

describe("SMTP token delivery", () => {
  it("only sends one-time tokens through the injected transport and never exposes them in configuration", async () => {
    const messages: Array<{
      readonly to: string;
      readonly subject: string;
      readonly text: string;
    }> = [];
    const transport: SmtpMailTransport = {
      sendMail(message) {
        messages.push(message);
        return Promise.resolve();
      }
    };
    const ports = createSmtpDeliveryPorts({
      transport,
      from: "no-reply@openbeatz.test",
      publicBaseUrl: "https://analytics.openbeatz.test/"
    });

    await ports.verification.deliver({
      account: {
        accountId: "account-1",
        email: "reader@example.test",
        emailVerified: false,
        createdAt: "2026-09-25T12:00:00.000Z",
        role: "reader"
      },
      verificationToken: "verification-token-not-for-logs",
      expiresAt: "2026-09-25T13:00:00.000Z"
    });

    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      to: "reader@example.test",
      subject: "Verify your OpenBeatz Analytics account"
    });
    expect(messages[0]?.text).toContain("verification-token-not-for-logs");
    expect(JSON.stringify(ports)).not.toContain("verification-token-not-for-logs");
  });

  it("rejects non-HTTPS public URLs and keeps SMTP credentials paired", () => {
    expect(
      isSmtpDeliveryConfig({
        host: "smtp.openbeatz.test",
        port: 587,
        secure: false,
        from: "no-reply@openbeatz.test",
        publicBaseUrl: "http://analytics.openbeatz.test"
      })
    ).toBe(false);
    expect(() =>
      parseSmtpDeliveryConfig({
        host: "smtp.openbeatz.test",
        port: 587,
        secure: false,
        from: "no-reply@openbeatz.test",
        publicBaseUrl: "https://analytics.openbeatz.test",
        user: "smtp-user"
      })
    ).toThrow();
  });
});
