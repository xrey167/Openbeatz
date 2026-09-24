# Task Creation: GET and TicketPAY Analytics

## Goal

Deliver an admin-only Odoo 19 Analytics sidecar that derives context from the
current record, combines safe synchronized metrics with bounded live GET and
TicketPAY reads, supports auditable detail drill-downs, and saves reports in
Odoo attachments/Documents.

## Context inspected

- `packages/get-client` and `packages/ticketpay-client`: typed source boundaries
  with validated paged reads.
- `packages/odoo-mcp`: existing policy-controlled MCP patterns and OIDC gateway
  integration.
- `odoo_addons/openbeatz_marketing_workspace`: current admin-only sidecar and
  Odoo 19 Owl entry point.
- `openbeatz.marketing.external.identity` and event engagement projections:
  existing external-identity and campaign-context seams.

## Requirements inventory

### Critical requirements

- Separate, read-only GET and TicketPAY MCP server packages; no generic provider
  request tool, CSV bulk tool, or provider mutation surface.
- A single Odoo Analytics app, admin-only, with overview, analysis, details and
  saved-report areas.
- Per-user OIDC identity reaches the server boundary; team provider credentials
  stay in deployment secret storage and never reach browser code.
- Live source reads are available for troubleshooting; synchronized daily metrics
  provide history. Results always identify source and freshness.
- Raw PII is permitted only in an auditable direct admin drill-down. It must not
  enter logs, model prompts, model results, analytics aggregates or default
  exports.
- Aggregate metrics are retained for 13 months; PII reports and audit metadata
  for 90 days unless explicitly archived.

### Constraints and assumptions

- Odoo 19 custom addons and a deployable gateway are required; no Odoo Online
  inline-widget fallback is implemented.
- The cloud model is an optional, configured adapter and receives redacted facts
  only. OCR and embeddings remain Phase 2.
- Existing dirty source-client, Odoo-MCP, root-config and script changes are
  protected and will not be edited by this delivery unless separately requested.

## Iteration layering

### Iteration 1: runnable, read-only vertical path

One admin opens a mapped Odoo event/campaign, sees synchronized GET/TicketPAY
metrics and can issue one bounded live source query through policy-controlled
MCP tools.

### Iteration 2: useful investigation and report retention

Add redacted question analysis, direct admin detail lookup, attachment-backed
reports, cleanup and complete empty/loading/error states.

### Iteration 3: operational hardening

Add production OIDC validation, gateway telemetry, deployment manifests,
accessibility checks and live staging smoke coverage.

## Vertical slices

1. **Shared analytics contract and metric catalog**
   - Value: callers receive a stable, source-labelled query/result contract.
   - Work: create source, period, metric, context, provenance and redaction
     contracts plus deterministic aggregate helpers and focused red tests.
   - Acceptance: invalid queries, unknown metrics and raw PII model context are
     rejected before a provider call.
   - Verification: Vitest contract and aggregation tests.

2. **GET read-only MCP analytics path**
   - Value: an OIDC-authorized caller can read a bounded project/transaction
     overview without holding a GET token.
   - Work: add policy parsing, JWT-claim-facing authorization seam, GET tool
     schemas, pagination limits, aggregate and exact-ID detail tools.
   - Acceptance: no write tools exist; policy, result and concurrency budgets
     reject oversized or unauthorized requests.
   - Verification: unit tests with fake GET transport and MCP tool calls.

3. **TicketPAY read-only MCP analytics path**
   - Value: an OIDC-authorized caller can inspect event/order/transaction
     summaries and bounded details using the existing TicketPAY client.
   - Work: mirror the source-policy seam with TicketPAY resource allow-lists and
     metric catalog mapping.
   - Acceptance: API key is never surfaced; unsupported resources and overly
     broad filters fail closed.
   - Verification: Vitest fake-client contract tests.

4. **Odoo analytics read model and contextual sidecar**
   - Value: an administrator sees the right source filters and source-fresh
     cards while viewing a campaign, event, product or partner.
   - Work: add `openbeatz_analytics`, safe context resolution via external
     identities, daily metric model, admin ACLs, Odoo endpoint and Owl panel.
   - Acceptance: non-admin users see nothing; mapped and unmapped contexts have
     distinct bounded responses and all five primary UI states.
   - Verification: Odoo Python tests plus asset/static review.

5. **Analytics coordinator, synchronized/live mode and direct details**
   - Value: an admin can switch a KPI between stored history and a safe live
     source read, then drill to one authorized detail record.
   - Work: coordinate metric catalog, MCP calls, freshness, correlation IDs and
     direct-detail audit events; keep PII out of aggregate and log paths.
   - Acceptance: stale/live provenance is visible; a failed live read preserves
     a marked prior metric; details require admin and exact identifiers.
   - Verification: integration tests with fake MCP servers and authorization
     cases.

6. **Redacted question analysis and saved reports**
   - Value: administrators can ask an approved analytics question and explicitly
     retain an aggregate or PII-classified report.
   - Work: pluggable cloud-model adapter, redacted context builder, report
     metadata/attachment flow, Documents link when available and retention cron.
   - Acceptance: PII questions redirect to direct details; prompts are redacted;
     reports retain source/freshness/author metadata and expire on schedule.
   - Verification: model-adapter tests, Odoo report/retention tests and fixture
     inspection proving no PII in prompts/logs.

7. **Deployment and review hardening**
   - Value: operators can configure, observe, disable and verify the feature.
   - Work: configuration templates, OIDC/secret validation, metrics without
     data labels, feature flag, documentation, accessibility and smoke checks.
   - Acceptance: failure to configure OIDC or a secret fails closed; analytics
     can be disabled without changing source or campaign data.
   - Verification: configuration/parser tests, full regression suite, security
     review and staging smoke when credentials are available.

## Risks and dependencies

- A real OIDC issuer, gateway deployment and secret manager are not available in
  the repository; implementation provides fail-closed configuration seams and
  test doubles, not a production identity deployment.
- Current Odoo addon tests require an Odoo runtime not bundled here; Python tests
  will be added but may need external execution for proof.
- The current dirty working tree is protected. All new functionality begins in
  clean paths, avoiding collisions with prior Odoo-MCP and GET changes.

## Handoff

Next module: `implementation`. Begin with the shared contracts and a GET source
vertical slice; run a change review after the first integrated package/addon
checkpoint rather than treating the task creation as proof.

## Checkpoint

Active sequence: Product Planning -> Task Creation -> Implementation.

Gates satisfied: user-approved scope, Odoo 19 target, admin-only access,
retention rules, source strategy, model redaction and deferred OCR are explicit.

Next required skill: `implementation`.

Next check: establish a focused red test for the first read-only analytics
contract before adding source MCP code.

Action: continue now.

Todo tail: Next / upcoming task: implement shared analytics contracts and the
first bounded GET MCP aggregate path.
