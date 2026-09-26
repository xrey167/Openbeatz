import type { Server } from "node:http";

import { createAnalyticsSourceLocatorCipher } from "@openbeatz/analytics-store";
import { createTicketpayClient } from "@openbeatz/ticketpay-client";

import {
  createAnalyticsAdminApi,
  type AnalyticsAdminApi,
  type LiveTicketpayDetailLoader
} from "./host.js";
import { createTicketpayLiveDetailLoader } from "./live-ticketpay.js";
import {
  createPostgresAnalyticsAdminPorts,
  createPostgresTicketpayLiveLocatorReader
} from "./postgres.js";
import { createNodemailerSmtpDeliveryPorts } from "./smtp.js";
import { isAnalyticsAdminRuntimeConfig, type AnalyticsAdminRuntimeConfig } from "./config.js";

export interface AnalyticsAdminRuntime {
  readonly api: AnalyticsAdminApi;
  /** Stops the HTTP server (when listening) and releases its owned PostgreSQL pool. */
  close(): Promise<void>;
}

const disabledLiveDetails: LiveTicketpayDetailLoader = {
  // The route is gated before this boundary can be reached. Keeping a
  // non-provider implementation here prevents an environment change from
  // creating raw access by accident.
  load: () =>
    Promise.reject(new Error("Live TicketPAY details are disabled in this deployment composition"))
};

const closeServer = async (server: Server): Promise<void> => {
  if (!server.listening) return;
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error === undefined ? resolve() : reject(error)))
  );
};

/**
 * Creates the concrete local-password API process graph. The live TicketPAY
 * capability exists only when its explicit high-risk config is complete.
 */
export const createAnalyticsAdminRuntime = (
  config: AnalyticsAdminRuntimeConfig
): AnalyticsAdminRuntime => {
  if (!isAnalyticsAdminRuntimeConfig(config))
    throw new TypeError("Invalid analytics admin runtime configuration");

  const delivery = createNodemailerSmtpDeliveryPorts(config.smtp);
  const ports = createPostgresAnalyticsAdminPorts({
    connectionString: config.databaseUrl,
    tenantKey: config.tenantKey
  });
  let liveLocatorReader: ReturnType<typeof createPostgresTicketpayLiveLocatorReader> | undefined;
  let liveDetails: LiveTicketpayDetailLoader = disabledLiveDetails;
  try {
    if (config.live !== undefined) {
      const live = config.live;
      liveLocatorReader = createPostgresTicketpayLiveLocatorReader({
        connectionString: live.proxyDatabaseUrl,
        tenantKey: config.tenantKey
      });
      liveDetails = createTicketpayLiveDetailLoader({
        tenantKey: config.tenantKey,
        hmacSecret: live.hmacSecret,
        cipher: createAnalyticsSourceLocatorCipher({
          activeKey: {
            key: live.locatorKey,
            keyVersion: live.locatorKeyVersion
          },
          decryptOnlyKeys:
            live.previousLocatorKey === undefined || live.previousLocatorKeyVersion === undefined
              ? []
              : [
                  {
                    key: live.previousLocatorKey,
                    keyVersion: live.previousLocatorKeyVersion
                  }
                ]
        }),
        locators: liveLocatorReader,
        ticketpay: createTicketpayClient({
          apiKey: live.ticketpayApiKey,
          ...(live.ticketpayApiBaseUrl === undefined ? {} : { baseUrl: live.ticketpayApiBaseUrl })
        })
      });
    }

    const api = createAnalyticsAdminApi({
      accounts: ports.accounts,
      sessions: ports.sessions,
      audit: ports.audit,
      analytics: ports.analytics,
      finance: ports.finance,
      liveDetails,
      verificationDelivery: delivery.verification,
      passwordResetDelivery: delivery.passwordReset,
      config: config.host
    });

    let closePromise: Promise<void> | undefined;
    return {
      api,
      close: () => {
        if (closePromise === undefined)
          closePromise = (async () => {
            try {
              await closeServer(api.server);
            } finally {
              await Promise.all([ports.close(), liveLocatorReader?.close()]);
            }
          })();
        return closePromise;
      }
    };
  } catch (error) {
    void liveLocatorReader?.close();
    void ports.close();
    throw error;
  }
};
