import { ValidationError } from "@openbeatz/integration-core";
import {
  campaignAgentResponseSchema,
  type CampaignAgent,
  type CampaignAgentResponse,
  type ControlPlaneProvider
} from "./contracts.js";

type AgentFetch = (input: string | URL, init: RequestInit) => Promise<Response>;

export interface McpCampaignAgentOptions {
  /** Versioned Streamable HTTP endpoint of the OpenBeatz external agent. */
  readonly endpoint: string;
  /** Explicit HTTPS hostname allow-list. A provider token is never sent elsewhere. */
  readonly allowedHosts: readonly string[];
  readonly fetch?: AgentFetch;
  readonly requestTimeoutMs?: number;
}

const validateEndpoint = (endpoint: string, allowedHosts: readonly string[]): URL => {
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

const object = (input: unknown, label: string): Record<string, unknown> => {
  if (typeof input !== "object" || input === null || Array.isArray(input))
    throw new ValidationError(`${label} is invalid`);
  return input as Record<string, unknown>;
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
    this.endpoint = validateEndpoint(options.endpoint, options.allowedHosts);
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
    try {
      const response = await this.fetchImplementation(this.endpoint, {
        method: "POST",
        redirect: "error",
        signal: controller.signal,
        headers: {
          accept: "application/json",
          authorization: `Bearer ${input.accessToken}`,
          "content-type": "application/json",
          "mcp-protocol-version": "2025-06-18"
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: input.correlationId,
          method: "tools/call",
          params: {
            name: "openbeatz.agent.respond",
            arguments: {
              version: "v1",
              requestId: input.correlationId,
              provider: input.provider.code,
              capability: input.capability,
              context: input.context
            }
          }
        })
      });
      if (!response.ok) throw new ValidationError("MCP agent rejected the request");
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new ValidationError("MCP agent returned invalid JSON");
      }
      const envelope = object(payload, "MCP agent response");
      if (envelope.jsonrpc !== "2.0" || envelope.id !== input.correlationId)
        throw new ValidationError("MCP agent response correlation is invalid");
      if (envelope.error !== undefined) throw new ValidationError("MCP agent reported an error");
      const result = object(envelope.result, "MCP agent result");
      return campaignAgentResponseSchema.parse(result.structuredContent);
    } catch (error) {
      if (controller.signal.aborted) throw new ValidationError("MCP agent request timed out");
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}
