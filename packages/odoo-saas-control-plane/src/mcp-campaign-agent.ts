import { ValidationError } from "@openbeatz/integration-core";
import {
  campaignAgentResponseSchema,
  type CampaignAgent,
  type CampaignAgentResponse,
  type ControlPlaneProvider
} from "./contracts.js";

type AgentFetch = (input: string | URL, init: RequestInit) => Promise<Response>;

const asRecord = (input: unknown, label: string): Record<string, unknown> => {
  if (typeof input !== "object" || input === null || Array.isArray(input))
    throw new ValidationError(`${label} is invalid`);
  return input as Record<string, unknown>;
};

const mediaType = (value: string | null): string =>
  value?.split(";", 1)[0]?.trim().toLowerCase() ?? "";

const parseSseMessage = (value: string): unknown => {
  for (const event of value.split(/\r?\n\r?\n/)) {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""))
      .join("\n");
    if (data) {
      try {
        return JSON.parse(data);
      } catch {
        throw new ValidationError("MCP agent returned invalid SSE JSON");
      }
    }
  }
  throw new ValidationError("MCP agent SSE response did not contain a message");
};

export interface McpCampaignAgentOptions {
  /** Versioned Streamable HTTP endpoint of the OpenBeatz external agent. */
  readonly endpoint: string;
  /** Explicit HTTPS hostname allow-list. A provider token is never sent elsewhere. */
  readonly allowedHosts: readonly string[];
  readonly fetch?: AgentFetch;
  readonly requestTimeoutMs?: number;
}

/**
 * Validates the fixed external-agent destination without initiating network I/O. Runtime and
 * offline deployment preflight both use this so an OAuth bearer token can never be sent to an
 * endpoint that is absent from the explicit allow-list.
 */
export const parseMcpCampaignAgentEndpoint = (
  endpoint: string,
  allowedHosts: readonly string[]
): URL => {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new ValidationError("MCP agent endpoint is invalid");
  }
  if (url.protocol !== "https:" || !url.pathname || url.search || url.hash)
    throw new ValidationError("MCP agent endpoint must be an HTTPS URL without query or fragment");
  const allowed = new Set(allowedHosts.map((host) => host.trim().toLowerCase()).filter(Boolean));
  if (allowed.size === 0 || !allowed.has(url.hostname.toLowerCase()))
    throw new ValidationError("MCP agent endpoint host is not allow-listed");
  return url;
};

/**
 * Strict client for the single versioned MCP tool `openbeatz.agent.respond`.
 * It uses the OAuth access token only in the server-to-server request and never gives the agent
 * a generic Odoo transport, browser session, recipient list, attachment, or raw prompt.
 */
export class McpCampaignAgent implements CampaignAgent {
  private readonly endpoint: URL;
  private readonly fetchImplementation: AgentFetch;
  private readonly requestTimeoutMs: number;

  public constructor(options: McpCampaignAgentOptions) {
    this.endpoint = parseMcpCampaignAgentEndpoint(options.endpoint, options.allowedHosts);
    if (options.fetch === undefined && globalThis.fetch === undefined)
      throw new Error("A Fetch implementation is required for the MCP campaign agent");
    this.fetchImplementation = options.fetch ?? globalThis.fetch;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 20_000;
    if (
      !Number.isInteger(this.requestTimeoutMs) ||
      this.requestTimeoutMs < 1_000 ||
      this.requestTimeoutMs > 120_000
    )
      throw new ValidationError("MCP agent request timeout must be between 1000 and 120000 ms");
  }

  public async respond(input: {
    readonly provider: ControlPlaneProvider;
    readonly accessToken: string;
    readonly capability: string;
    readonly correlationId: string;
    readonly context: Readonly<Record<string, unknown>>;
  }): Promise<CampaignAgentResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.requestTimeoutMs);
    let requestId = 1;
    let sessionId: string | undefined;
    let protocolVersion: string | undefined;
    const send = async (body: Readonly<Record<string, unknown>>): Promise<Response> => {
      const response = await this.fetchImplementation(this.endpoint, {
        method: "POST",
        redirect: "error",
        signal: controller.signal,
        headers: {
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${input.accessToken}`,
          "content-type": "application/json",
          ...(sessionId === undefined ? {} : { "mcp-session-id": sessionId }),
          ...(protocolVersion === undefined ? {} : { "mcp-protocol-version": protocolVersion })
        },
        body: JSON.stringify(body)
      });
      if (!response.ok) throw new ValidationError("MCP agent rejected the request");
      const returnedSessionId = response.headers.get("mcp-session-id");
      if (returnedSessionId) sessionId = returnedSessionId;
      return response;
    };
    const responseBody = async (response: Response): Promise<unknown> => {
      try {
        return mediaType(response.headers.get("content-type")) === "text/event-stream"
          ? parseSseMessage(await response.text())
          : await response.json();
      } catch (error) {
        if (error instanceof ValidationError) throw error;
        throw new ValidationError("MCP agent returned invalid JSON");
      }
    };
    const request = async (
      method: string,
      params: Readonly<Record<string, unknown>>
    ): Promise<unknown> => {
      const id = String(requestId++);
      const envelope = asRecord(
        await responseBody(await send({ jsonrpc: "2.0", id, method, params })),
        "MCP agent response"
      );
      if (envelope.jsonrpc !== "2.0" || envelope.id !== id)
        throw new ValidationError("MCP agent response correlation is invalid");
      if (envelope.error !== undefined) throw new ValidationError("MCP agent reported an error");
      if (!("result" in envelope)) throw new ValidationError("MCP agent response is invalid");
      return envelope.result;
    };
    try {
      const initialized = asRecord(
        await request("initialize", {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "openbeatz-odoo-saas-control-plane", version: "0.1.0" }
        }),
        "MCP agent initialize result"
      );
      if (typeof initialized.protocolVersion !== "string" || !initialized.protocolVersion.trim())
        throw new ValidationError("MCP agent initialize result is invalid");
      protocolVersion = initialized.protocolVersion;
      await send({ jsonrpc: "2.0", method: "notifications/initialized" });
      const result = asRecord(
        await request("tools/call", {
          name: "openbeatz.agent.respond",
          arguments: {
            version: "v1",
            requestId: input.correlationId,
            provider: input.provider.code,
            capability: input.capability,
            context: input.context
          }
        }),
        "MCP agent result"
      );
      return campaignAgentResponseSchema.parse(result.structuredContent);
    } catch (error) {
      if (controller.signal.aborted) throw new ValidationError("MCP agent request timed out");
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}
