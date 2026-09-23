/** Public MCP transport and tool contracts. */
export interface McpFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly headers?: { get(name: string): string | null };
  json?(): Promise<unknown>;
  text?(): Promise<string>;
}

export interface McpFetchInit {
  readonly method: "POST";
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly signal?: AbortSignal;
}

export type McpFetch = (url: string, init: McpFetchInit) => Promise<McpFetchResponse>;

export interface McpClientInfo {
  readonly name: string;
  readonly version: string;
}

export interface McpInitializeResult {
  readonly protocolVersion: string;
  readonly serverInfo?: McpClientInfo;
  readonly capabilities: Readonly<Record<string, unknown>>;
}

export interface McpToolDefinition {
  readonly name: string;
  readonly description?: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
}

export interface McpToolCallResult {
  readonly content: readonly {
    readonly type: string;
    readonly text?: string;
    readonly [key: string]: unknown;
  }[];
  readonly isError?: boolean;
  readonly structuredContent?: unknown;
}

export interface OdooToolPolicy {
  /** Exact Odoo model names exposed to tools. Use "*" only for a deliberately broad integration credential. */
  readonly models: readonly string[];
  readonly allowCreate?: boolean;
  readonly allowWrite?: boolean;
  readonly allowDelete?: boolean;
  /** Enables `odoo_call_model_method`; prefer an allow-list for production credentials. */
  readonly allowModelMethods?: boolean;
  readonly allowedModelMethods?: readonly string[];
}
