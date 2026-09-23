/** Fetch contract accepted by the native OIDC client. */
export type SsoFetch = (input: string | URL, init?: RequestInit) => Promise<Response>;
