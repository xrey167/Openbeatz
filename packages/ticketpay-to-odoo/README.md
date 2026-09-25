# TicketPAY-to-Odoo workflows

The integration boundary for TicketPAY source data and Odoo target operations.

## Structure

```text
src/workflows/  TicketPAY-to-Odoo mapping and synchronization orchestration
src/index.ts    stable public exports
```

## API

```ts
import { TicketPayToOdooSync } from "@openbeatz/ticketpay-to-odoo";

const result = await sync.syncOrder(order, correlationId);
```

`TicketPayToOdooSync` consumes a validated TicketPAY order, maintains durable external-ID mappings and emits audit events. TicketPAY endpoint access remains in `@openbeatz/ticketpay-client`; no API endpoint or transport code belongs here.

Only orders with TicketPAY's documented `paid: true` flag are projected as purchase engagements. Explicitly unpaid orders are skipped without creating contacts; if the flag is absent, the mapper fails closed before writing. Refunds, cancellations, transaction payouts, and recognized accounting revenue are not inferred from free-form order status or product list prices and require their own source mapping and reconciliation rules.
