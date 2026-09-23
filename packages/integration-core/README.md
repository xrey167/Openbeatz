# Integration core

Shared contracts for integration packages. It is intentionally not an external API client, so it has no endpoint layer.

## Structure

```text
src/models/     pagination and validated external-identity contracts
src/transport/  HTTP request and integration-error contracts
src/index.ts    stable public exports
```

## API

Use `Page`, `PageRequest`, `HttpTransport`, `IntegrationError` and the external identity registry contracts to build clients and workflows without coupling them to Odoo. `InMemoryExternalIdentityRegistry` is only for tests/local development; production implementations must persist mappings durably.
