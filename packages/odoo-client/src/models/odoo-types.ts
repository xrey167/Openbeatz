export type OdooId = number;
export type OdooScalar = boolean | number | string | null;
export type OdooValue = OdooScalar | readonly OdooScalar[] | OdooFields;

export interface OdooFields {
  readonly [key: string]: OdooValue | readonly OdooFields[];
}

export type OdooDomainTerm = readonly [string, string, OdooValue];
export type OdooDomain = readonly ("&" | "|" | "!" | OdooDomainTerm)[];

export interface OdooPagination {
  readonly limit?: number;
  readonly offset?: number;
  readonly order?: string;
}

export interface OdooPartner {
  readonly id: string;
  readonly externalReference: string;
  readonly name: string;
  readonly email?: string;
}

export interface OdooServerVersion {
  readonly serverVersion?: string;
  readonly protocolVersion?: number;
}

export interface OdooApiErrorData {
  readonly name?: string;
  readonly message?: string;
  readonly debug?: string;
  readonly [key: string]: unknown;
}

export interface OdooJsonRpcError {
  readonly code?: number;
  readonly message?: string;
  readonly data?: OdooApiErrorData;
  readonly [key: string]: unknown;
}

export type OdooJsonRpcResponse<T> =
  | { readonly jsonrpc: "2.0"; readonly id: number; readonly result: T }
  | { readonly jsonrpc: "2.0"; readonly id: number; readonly error: OdooJsonRpcError };
