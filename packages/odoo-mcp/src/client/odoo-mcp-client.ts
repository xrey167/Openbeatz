import type {
  McpClientInfo,
  McpFetch,
  McpFetchInit,
  McpInitializeResult,
  McpToolCallResult,
  McpToolDefinition
} from "../models/index.js";

export const ODOO_MCP_PATH = "/mcp";

export interface OdooMcpClientOptions {
  /** Odoo base URL or its full /mcp endpoint URL. */
  readonly url: string;
  readonly bearerToken?: string;
  readonly database?: string;
  readonly fetch?: McpFetch;
  readonly requestTimeoutMs?: number;
}

export class OdooMcpError extends Error {
  public constructor(
    message: string,
    public readonly kind: "network" | "protocol" | "remote" | "timeout" | "transport",
    public readonly status: number,
    public readonly remoteData?: unknown,
    options?: ErrorOptions
  ) {
    super(message, options);
    this.name = "OdooMcpError";
  }
}

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

const mediaType = (value: string | null | undefined): string | undefined =>
  value?.split(";", 1)[0]?.trim().toLowerCase();

const ssePayload = (value: string): unknown => {
  for (const event of value.split(/\r?\n\r?\n/)) {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""))
      .join("\n");
    if (data) {
      try {
        return JSON.parse(data);
      } catch (cause) {
        throw new OdooMcpError("Odoo MCP returned invalid SSE JSON", "protocol", 200, undefined, {
          cause
        });
      }
    }
  }
  throw new OdooMcpError("Odoo MCP SSE response did not contain a message", "protocol", 200);
};

const endpointFor = (url: string): string => {
  const trimmed = url.trim().replace(/\/$/, "");
  if (!trimmed) throw new Error("Odoo MCP URL is required");
  return trimmed.endsWith(ODOO_MCP_PATH) ? trimmed : `${trimmed}${ODOO_MCP_PATH}`;
};

/** Native Streamable-HTTP MCP client for an Odoo instance that exposes `/mcp`. */
export class OdooMcpClient {
  private readonly endpoint: string;
  private readonly fetchImplementation: McpFetch;
  private readonly timeoutMs: number | undefined;
  private requestId = 1;
  private sessionId: string | undefined;
  private protocolVersion: string | undefined;

  public constructor(private readonly options: OdooMcpClientOptions) {
    this.endpoint = endpointFor(options.url);
    const nativeFetch = (globalThis as unknown as { readonly fetch?: McpFetch }).fetch;
    if (options.fetch === undefined && nativeFetch === undefined)
      throw new Error("A Fetch implementation must be provided in this runtime");
    this.fetchImplementation = options.fetch ?? nativeFetch!;
    this.timeoutMs = options.requestTimeoutMs;
    if (this.timeoutMs !== undefined && (!Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0))
      throw new Error("requestTimeoutMs must be a positive number");
  }

  public async initialize(
    clientInfo: McpClientInfo,
    protocolVersion = "2025-11-25"
  ): Promise<McpInitializeResult> {
    const result = asRecord(
      await this.request("initialize", {
        protocolVersion,
        capabilities: {},
        clientInfo
      })
    );
    if (
      result === undefined ||
      typeof result.protocolVersion !== "string" ||
      asRecord(result.capabilities) === undefined
    )
      throw new OdooMcpError("Odoo returned an invalid MCP initialize result", "protocol", 200);
    const serverInfo = asRecord(result.serverInfo);
    this.protocolVersion = result.protocolVersion;
    await this.notify("notifications/initialized");
    return {
      protocolVersion: result.protocolVersion,
      capabilities: asRecord(result.capabilities)!,
      ...(serverInfo !== undefined &&
      typeof serverInfo.name === "string" &&
      typeof serverInfo.version === "string"
        ? { serverInfo: { name: serverInfo.name, version: serverInfo.version } }
        : {})
    };
  }

  public async listTools(): Promise<readonly McpToolDefinition[]> {
    const result = asRecord(await this.request("tools/list", {}));
    if (result === undefined || !Array.isArray(result.tools))
      throw new OdooMcpError("Odoo returned an invalid MCP tools list", "protocol", 200);
    return result.tools.map((tool) => {
      const value = asRecord(tool);
      const inputSchema = value === undefined ? undefined : asRecord(value.inputSchema);
      if (value === undefined || typeof value.name !== "string" || inputSchema === undefined)
        throw new OdooMcpError("Odoo returned an invalid MCP tool", "protocol", 200);
      return {
        name: value.name,
        ...(typeof value.description === "string" ? { description: value.description } : {}),
        inputSchema
      };
    });
  }

  public async callTool(
    name: string,
    arguments_: Readonly<Record<string, unknown>> = {}
  ): Promise<McpToolCallResult> {
    if (!name.trim()) throw new Error("MCP tool name is required");
    const result = asRecord(await this.request("tools/call", { name, arguments: arguments_ }));
    if (result === undefined || !Array.isArray(result.content))
      throw new OdooMcpError("Odoo returned an invalid MCP tool result", "protocol", 200);
    const content = result.content.map((item) => {
      const value = asRecord(item);
      if (value === undefined || typeof value.type !== "string")
        throw new OdooMcpError("Odoo returned invalid MCP content", "protocol", 200);
      return {
        type: value.type,
        ...(typeof value.text === "string" ? { text: value.text } : {}),
        ...value
      };
    });
    return {
      content,
      ...(typeof result.isError === "boolean" ? { isError: result.isError } : {}),
      ...("structuredContent" in result ? { structuredContent: result.structuredContent } : {})
    };
  }

  private async request(
    method: string,
    params: Readonly<Record<string, unknown>>
  ): Promise<unknown> {
    const id = this.requestId++;
    const response = await this.send({ jsonrpc: "2.0", id, method, params });
    const body = await this.responseBody(response);
    const envelope = asRecord(body);
    if (envelope === undefined || envelope.jsonrpc !== "2.0")
      throw new OdooMcpError(
        "Odoo returned an invalid MCP JSON-RPC envelope",
        "protocol",
        response.status
      );
    const error = asRecord(envelope.error);
    if (error !== undefined)
      throw new OdooMcpError(
        typeof error.message === "string" ? error.message : "Odoo MCP error",
        "remote",
        response.status,
        error
      );
    if (!("result" in envelope))
      throw new OdooMcpError(
        "Odoo MCP response did not contain a result",
        "protocol",
        response.status
      );
    return envelope.result;
  }

  private async notify(method: string): Promise<void> {
    await this.send({ jsonrpc: "2.0", method });
  }

  private async send(body: Readonly<Record<string, unknown>>) {
    const controller = this.timeoutMs === undefined ? undefined : new AbortController();
    const timer =
      controller === undefined ? undefined : setTimeout(() => controller.abort(), this.timeoutMs);
    let response;
    try {
      const headers: Record<string, string> = {
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        ...(this.options.bearerToken === undefined
          ? {}
          : { authorization: `Bearer ${this.options.bearerToken}` }),
        ...(this.options.database === undefined
          ? {}
          : { "x-odoo-database": this.options.database }),
        ...(this.sessionId === undefined ? {} : { "mcp-session-id": this.sessionId }),
        ...(this.protocolVersion === undefined
          ? {}
          : { "mcp-protocol-version": this.protocolVersion })
      };
      const init: McpFetchInit = {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        ...(controller === undefined ? {} : { signal: controller.signal })
      };
      response = await this.fetchImplementation(this.endpoint, init);
    } catch (cause) {
      throw new OdooMcpError(
        controller?.signal.aborted ? "Odoo MCP request timed out" : "Odoo MCP request failed",
        controller?.signal.aborted ? "timeout" : "network",
        0,
        undefined,
        { cause }
      );
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    if (!response.ok)
      throw new OdooMcpError(
        `Odoo MCP request failed with HTTP ${response.status}`,
        "transport",
        response.status
      );
    const returnedSessionId = response.headers?.get("mcp-session-id");
    if (returnedSessionId !== null && returnedSessionId !== undefined)
      this.sessionId = returnedSessionId;
    return response;
  }

  private async responseBody(response: Awaited<ReturnType<McpFetch>>): Promise<unknown> {
    if (mediaType(response.headers?.get("content-type")) === "text/event-stream") {
      if (response.text === undefined)
        throw new OdooMcpError("Odoo MCP SSE response cannot be read", "protocol", response.status);
      let text: string;
      try {
        text = await response.text();
      } catch (cause) {
        throw new OdooMcpError(
          "Odoo MCP SSE response could not be read",
          "protocol",
          response.status,
          undefined,
          { cause }
        );
      }
      return ssePayload(text);
    }
    if (response.json === undefined)
      throw new OdooMcpError("Odoo MCP JSON response cannot be read", "protocol", response.status);
    let body: unknown;
    try {
      body = await response.json();
    } catch (cause) {
      throw new OdooMcpError(
        "Odoo MCP returned invalid JSON",
        "protocol",
        response.status,
        undefined,
        { cause }
      );
    }
    return body;
  }
}

export const createOdooMcpClient = (options: OdooMcpClientOptions): OdooMcpClient =>
  new OdooMcpClient(options);
