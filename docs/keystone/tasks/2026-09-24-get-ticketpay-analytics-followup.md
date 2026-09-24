# Task Creation: GET and TicketPAY Analytics follow-up

## Goal

Bring the in-progress GET/TicketPAY Analytics sidecar to a verified, operator-ready Odoo 19
release. Preserve the admin-only, per-user OAuth and privacy boundaries while making snapshot
freshness trustworthy, source detail navigable, saved files usable in the target Odoo Documents
setup, and any later model-assisted analysis conditional on an explicit data-processing decision.

## Context inspected

- `docs/keystone/tasks/2026-09-24-get-ticketpay-analytics.md` — original approved scope and
  milestone plan; it predates the recent implementation and is no longer an accurate progress log.
- `packages/get-mcp/src/index.ts`, `packages/ticketpay-mcp/src/index.ts`, and
  `packages/analytics-gateway/README.md` — bounded, read-only MCP surfaces, OIDC scopes, tenant
  checks, and deployment configuration.
- `odoo_addons/openbeatz_analytics/models/analytics.py` — Odoo context resolution, personal OAuth
  calls, point-in-time metric snapshots, bounded detail RPCs, report/attachment handling, and
  retention/snapshot cron methods.
- `odoo_addons/openbeatz_analytics/static/src/analytics/analytics_dock.js` and
  `analytics_dock.xml` — local aggregate comparison, source snapshot controls, record summaries,
  scoped exact detail, and saved-report entry point.
- `odoo_addons/openbeatz_analytics/tests/test_analytics.py` — added Odoo regression tests for
  snapshot idempotency/truncation, report expiry/classification, and individual detail scopes.
- `odoo_addons/openbeatz_analytics/README.md`, addon manifest/views/cron, and
  `infra/odoo-test/scripts/run-suite.sh` — setup expectations, report view, scheduled work, and
  inclusion of the addon in fresh-install/upgrade tests.
- Current workspace status — broad concurrent dirty/untracked changes exist. Treat all unrelated
  files as user-owned; do not stage, format, revert, or commit them as part of these tasks.

## Requirements inventory

### Critical requirements

- Retain the Odoo 19, admin-only Analytics sidecar and active-record context behavior.
- Continue to use each user's own OAuth connection for interactive source access; never expose
  bearer/provider credentials to browser code or substitute a shared user token.
- Keep GET and TicketPAY MCP read-only, tenant-scoped, resource-allow-listed, bounded, and
  fail-closed. Exact PII detail must remain an explicit action requiring the admin role and both
  `analytics.pii` and `analytics.admin` scopes.
- Distinguish point-in-time snapshots from event-day or period-attributed metrics. Do not claim a
  historical trend unless the provider schema and calculation support it.
- Do not send prompts, records, identifiers, or PII to a cloud model until the user approves the
  provider and data-processing boundary. The current local deterministic comparison must remain
  usable without a model.
- Store saved output in access-protected Odoo attachments; only add Documents-app records if that
  module is present and the deployment supports the integration.
- Preserve 13-month aggregate and 90-day PII/audit retention behavior, with archived reports
  excluded from automatic deletion.

### Non-functional requirements

- Every displayed value has source, scope, snapshot/freshness time, and explicit completeness
  status. Failed syncs never replace the last complete value with partial data.
- Background work is bounded, resumable, auditable, safe under retry, and uses an explicitly
  connected, authorized administrator identity. Clarify consent for unattended token refresh before
  production activation.
- PII does not enter logs, ordinary summaries, metrics labels, or default exports. UI rendering
  escapes source data and discards stale responses when the active Odoo record changes.
- Accessibility, retry/empty/unconfigured states, and a no-Docker local development path are
  documented; static checks are not presented as Odoo runtime proof.

### Good-to-haves

- Server-side filters for supported dimensions, CSV/PDF aggregate exports, more metric-specific
  visualizations, and configurable stale-data thresholds.
- Optional cloud-model explanations after policy approval; OCR, embeddings, and semantic search
  remain outside this follow-up.

### Stack and architecture context

- Stack: Odoo 19 custom addons and Owl frontend; TypeScript workspace packages using the existing
  GET/TicketPAY clients, MCP SDK, and OIDC client; pnpm/Vitest for TypeScript; Docker Compose Odoo
  19/PostgreSQL suite for addon integration.
- Boundaries: Odoo resolves active record and stored aggregates; the server-side coordinator calls
  separate GET/TicketPAY MCP tools; the gateway validates OIDC/tenant/resource policy; provider
  secrets remain in deployment secret storage; reports are Odoo attachments, optionally surfaced
  through Documents.
- Current metric limitation: source MCP metric tools accept bounded requests and return aggregate
  snapshots, not a date-range time series. TicketPAY warns when its record cap truncates a result;
  GET exposes a continuation cursor. The Odoo UI therefore currently compares dated snapshots and
  must not describe these as sales by event date.
- Limitations: Docker is not available in the current host; the target Odoo deployment/edition,
  Documents-module availability, production identity issuer, secret manager, and cloud data policy
  have not been confirmed.

### Unknowns and assumptions

- Unknown: Does the target Odoo 19 deployment allow the custom addons, external gateway calls,
  scheduled jobs, and the optional Documents app? Confirm on the chosen staging environment.
- Unknown: Are provider dates, currencies, refunds, ticket counts, and attribution fields available
  with reliable semantics from GET/TicketPAY APIs? Inspect authoritative typed schemas before adding
  period metrics; do not infer revenue or cancellation meanings.
- Unknown: May the scheduled sync use an administrator's delegated OAuth connection while that user
  is offline? Confirm consent/token lifetime and audit expectations. Until confirmed, keep the
  cron disabled in production configuration or require an explicit service/consent design that
  preserves per-user attribution.
- Unknown: Which cloud model/provider and retention/data-processing terms, if any, are approved?
  Do not enable remote question analysis before an explicit answer.
- Assumption: The current `2026-09-24` working-tree implementation is the starting point; its
  behavior is not runtime-proven and no current dirty files are disposable.
- Assumption: Existing protected Odoo attachments are an acceptable fallback if the Documents app
  is absent; the report download action remains available either way.

## Iteration layering

### Iteration 1: prove the installed Odoo path and close the runtime gate

- Outcome: a fresh Odoo 19 database installs the Analytics addon, executes its tests, and an admin
  can use the sidecar against a staging Odoo instance without access or asset errors.
- Scope: run the newly expanded test suite; fix discovered manifest, cron, access, Owl, asset,
  attachment, or test-runner failures; perform browser acceptance on mapped/unmapped records and
  admin/non-admin users.
- Deferred: production credentials, real provider data, and model-assisted analysis.

### Iteration 2: trustworthy sync state and source semantics

- Outcome: operators and admins can tell what synced, when, whether it was complete, and exactly
  what each metric means; partial or stale data cannot masquerade as current.
- Scope: test/observe batch cursor behavior and retries; add visible last-success/last-failure,
  stale and budget/backlog status; validate metric units, scopes, and supported period semantics
  against source schemas. Add true period series only where sources support it.
- Deferred: claiming date-attributed revenue or combining incomparable source definitions.

### Iteration 3: investigation, saved-output fit, and deployment readiness

- Outcome: users can navigate useful bounded source records and saved reports in the chosen Odoo
  installation; operators can configure the secure integration and verify it end-to-end.
- Scope: pagination/filter UX and safe record details; Documents integration if available; OIDC,
  gateway, secrets, CI, security review, and staging smoke. Consider remote model analysis only
  after the data policy decision.
- Deferred: OCR, embeddings, provider mutations, unrestricted query language, and broad
  non-admin rollout.

## Vertical slices

1. **Install and exercise the Analytics addon in Odoo 19**
   - Value: admins and maintainers get proof that the existing vertical slice actually loads and
     works inside Odoo, not merely under static checks.
   - Work: run the fresh-install suite (now including `openbeatz_analytics`), fix integration
     failures, then validate the sidecar in a real Odoo 19 browser with `?debug=assets`. Check
     cron model references, OAuth status, report form/download, context changes, transient RPC
     failures, and admin visibility.
   - Dependencies: Docker-capable Odoo 19 runtime; staging host/edition confirmation for browser
     acceptance. Do not use production credentials or data for the disposable test suite.
   - Acceptance: module installs cleanly; all Analytics `SavepointCase` tests pass; non-admins
     cannot see/call Analytics; an admin can open a mapped record, refresh a snapshot, inspect safe
     rows, and save/download an attachment-backed report; unsupported/unmapped context and retry
     states behave clearly.
   - Verification: `docker compose --env-file infra/odoo-test/.env -f infra/odoo-test/compose.yml
     run --rm odoo-tests`; then browser test with `?debug=assets`. If testing an existing database,
     run the upgrade suite with a real immutable `ODOO_LEGACY_REF`.
   - Change Review focus: access rules, cron execution as the intended user, source-data escaping,
     Odoo 19 action/context extraction, and attachment ACLs.

2. **Make scheduled snapshots observable, resumable, and consent-safe**
   - Value: admins can distinguish healthy freshness from a silent or incomplete refresh, and
     operators can safely recover from a failed or budget-limited run.
   - Work: characterize no-provider/no-connection/revoked-scope/provider-timeout/partial-page
     behavior; test cursor wrap and updates under retry; persist or expose a minimal per-source
     sync status (last attempt, last complete success, failure class, processed/failed counts,
     cursor/budget state) without PII; surface stale/partial status in Overview. Decide and enforce
     the approved policy for unattended per-user OAuth token refresh before activating the cron in
     production.
   - Dependencies: Slice 1 runtime. Consent decision is a production activation gate; development
     can proceed with test connections.
   - Acceptance: each identity advances through bounded batches without starvation; one failure
     does not abort later scopes; retries update the same day/scope/metric rows; incomplete responses
     preserve the last complete snapshot; logs/status contain no tokens, record identifiers, or
     PII; disconnected, stale, failed, and budget-limited states are visible.
   - Verification: Odoo tests using fake MCP responses and controlled cursors; trigger cron twice
     in staging with separate per-user OAuth connections and inspect audit/status; test token
     revocation and recovery.
   - Change Review focus: no shared-token fallback, OAuth ownership checks, request/time budget,
     cursor fairness, DB savepoint behavior, and freshness claims.

3. **Define and deliver source metrics with defensible period semantics**
   - Value: decision-makers can answer historical comparisons without mistaking cumulative
     snapshots for event-day or accounting-period facts.
   - Work: inspect typed GET/TicketPAY client schemas and authoritative API contracts; document
     definition, unit, currency, cancellation/refund treatment, timestamp/time zone, pagination
     completeness, and retention for every supported metric. Add date-bounded/time-series MCP
     queries and Odoo projections only for fields whose meaning and filtering can be proven. If a
     provider cannot support that, retain point-in-time snapshot comparison and visibly state the
     limit rather than synthesizing a daily series.
   - Dependencies: Slice 1; source schema evidence/credentials or provider fixtures. No inferred
     mappings from ambiguous fields.
   - Acceptance: each KPI has a tested definition and source provenance; all date ranges are
     bounded; pagination/currency/time-zone boundaries are explicit; incomplete data is marked or
     rejected; UI labels event-time versus snapshot-time correctly.
   - Verification: MCP contract tests for date bounds/time zones/pages, fixtures at interval
     boundaries, metric calculation tests with independently derived expected values, and review
     against authoritative source documentation.
   - Change Review focus: listedAmount versus actual revenue, refunds/cancellations, inclusive
     bounds, duplicate pages, source freshness, and the prohibition on unsupported attribution.

4. **Complete the bounded Details explorer without widening PII access**
   - Value: an admin can investigate a source list and reach the relevant source record without
     exporting an unbounded or accidentally sensitive dump.
   - Work: add next-page/filter controls using the source MCP continuation contract; show useful
     safe summary columns and source/reference context; add explicit exact-record detail action,
     clear PII warning, and source drill-down link where the provider offers a stable URL. Preserve
     request-generation checks so navigation cannot display an old record's response.
   - Dependencies: Slice 1 runtime and Slice 3's verified record semantics. Existing methods only
     show a bounded first page, and current list summaries are intentionally minimal.
   - Acceptance: filters/page size are schema-bounded; no generic provider query or mass export is
     introduced; exact details require the user's own OAuth grant plus admin and both PII scopes;
     denied attempts are audited; context navigation clears stale detail data; pagination labels
     truncation accurately.
   - Verification: Odoo/UI tests for GET cursor and TicketPAY page cases; MCP negative tests for
     out-of-scope IDs and oversized requests; browser inspection with authorized and unauthorized
     OAuth scopes.
   - Change Review focus: source summary field allow-lists, PII leaks, row identity stability,
     pagination loops, safe URL handling, and audit metadata.

5. **Fit saved reports to the installed Odoo Documents experience**
   - Value: admins can find, open, download, and manage reports using the document surface actually
     available in their Odoo deployment.
   - Work: confirm whether `documents` is installed/available in the selected Odoo edition. If it
     is, link the protected report attachment to a Documents record/folder with the correct access
     group; if absent, keep the current Analytics Reports attachment list/form/download as the
     supported fallback. Verify archive and cleanup behavior on both surfaces.
   - Dependencies: Slice 1 and target deployment/edition confirmation. Do not add a hard dependency
     on an optional Enterprise addon before that confirmation.
   - Acceptance: only permitted admins can open/download; report provenance and classification are
     visible; 90-day PII cleanup removes the report and file unless archived; the chosen surface
     does not create a second unmanaged copy.
   - Verification: Odoo module-load tests with Documents present and absent, attachment access
     tests, and retention/archive staging checks.
   - Change Review focus: record rules, attachment linkage, duplicate files, expiration and
     archived-document preservation.

6. **Gate remote natural-language analysis behind a data-processing decision**
   - Value: administrators can ask broader questions only when data boundaries and provider policy
     are knowingly approved; until then, the local aggregate comparator remains available.
   - Work: first record the approved model provider/hosting, user OAuth linkage, whether prompts or
     responses may leave Odoo, retention/deletion policy, and allowed redacted schema. Then add an
     adapter that receives aggregate facts only, validates a structured answer against those facts,
     records non-PII provenance, and routes person/ticket questions to the audited exact-detail UI
     without prompting a model. Keep a disabled configuration state until the decision is made.
   - Dependencies: explicit user/security approval for provider and data-processing boundary;
     Slice 3's metric definitions. This slice is blocked from enabling remote calls until both
     decisions are recorded.
   - Acceptance: tests prove no raw source record, person name, email, ticket/order detail, access
     token, or provider secret enters the model request, response persistence, or logs; unsupported
     questions are refused or redirected; provider outage leaves local analysis usable.
   - Verification: adapter contract tests with a capture model, redaction/property tests, denied
     PII-question tests, and security review of outbound request/retention behavior.
   - Change Review focus: data minimization, prompt injection through provider text, output
     hallucination, model retention, scopes, and kill switch.

7. **Package the gateway and Odoo configuration for a controlled staging release**
   - Value: operators can install the approved slice reproducibly, observe it, disable it safely,
     and demonstrate an end-to-end flow before production.
   - Work: define the actual Odoo deployment target and addon installation procedure; create
     deployment templates for gateway replicas/health checks, OIDC issuer/audience/tenant, explicit
     GET project and TicketPAY event allow-lists, endpoint host allow-list, and secret-manager
     references; add per-source health/disable controls and a staging runbook. Do not place secrets
     in repository env files. Run end-to-end tests from mapped Odoo context through each MCP and
     back to saved Odoo report.
   - Dependencies: Slice 1; Odoo environment confirmation; approved gateway hosting and secret
     manager; production identities and provider test credentials. Slice 6 remains independently
     disabled if its privacy decision is pending.
   - Acceptance: clean staging install and rollback/disable are documented; misconfigured OIDC,
     tenant, allow-list, or secret fails closed; Odoo and MCP authorization agree; E2E evidence
     covers GET and TicketPAY aggregates, detail denial/allow, freshness, save/download, and
     retention; production activation has an explicit operator sign-off.
   - Verification: gateway unit/type/build checks, Odoo Compose suite, staging health check and
     E2E smoke, dependency/security review, and documented rollback rehearsal.
   - Change Review focus: secret exposure, issuer/audience/tenant checks, route allow-list, network
     timeouts, service health, feature disable behavior, and rollback.

## Risks and dependencies

- **Runtime validation is presently blocked:** Docker is unavailable on this host, so none of the
  recent Odoo tests or actual Owl/cron behavior is confirmed. Resolve this first on a
  Docker-capable host or approved Odoo staging instance.
- **Source metric contract:** current tools expose bounded aggregates/summaries, not a verified
  event-time daily series. Discovery may conclude that only point-in-time snapshots are supportable
  without provider changes.
- **Delegated OAuth in cron:** background reuse of a user's OAuth connection may require explicit
  consent and issuer support. Do not enable unattended production sync until approved and tested.
- **Deployment environment:** Odoo Online may not support these custom addons/gateway requirements;
  determine Odoo.sh/self-hosted/edition before release planning.
- **Documents:** the current addon uses ordinary Odoo attachments; first confirm the optional
  Documents module and edition before adding integration.
- **Cloud analysis:** provider, outbound processing, and retention are unresolved. This does not
  block local snapshot comparisons or source detail work, but it blocks remote model activation.
- **Dirty checkout:** changes span unrelated packages/addons/scripts. Keep each implementation
  slice scoped; never broadly stage or rewrite the workspace.

## Subagent opportunities

- No delegation is proposed at task creation time. The first slice is coupled across Odoo model,
  cron, assets, and runtime and should have one implementation owner. After its interfaces and
  runtime fixtures pass, independent read-only reviews of source metric semantics or deployment
  threat paths may be parallelized without editing shared code.

## Handoff

Next module: `implementation`, beginning with Slice 1's first action: run the Odoo 19 fresh-install
suite on a Docker-capable environment and fix only failures attributable to the Analytics addon;
then perform the real-browser acceptance. The task-creation artifact is sequencing guidance, not
evidence of test or runtime completion.

### Checkpoint

Active sequence: `change-review` -> `implementation` follow-up -> `task-creation`.

Completed: inspected the original Analytics task breakdown, current Odoo sidecar/snapshot/details
implementation, source MCP/gateway contracts, Odoo test runner, report storage, and deployment
notes; separated implemented behavior from outstanding product and runtime risks.

Blocked by: Docker/Odoo runtime unavailable locally; production Odoo deployment, cron OAuth consent,
Documents-module presence, historical source metric semantics, and cloud model/data policy remain
unconfirmed.

Next check: run `docker compose --env-file infra/odoo-test/.env -f infra/odoo-test/compose.yml run
--rm odoo-tests` on a Docker-capable host; inspect module installation and test results before
staging browser checks.

Action: ask user.

Todo tail: Next / upcoming task: `implementation` — validate/fix the Analytics addon in the Odoo 19
fresh-install suite, then stage the admin sidecar acceptance flow.

Prompt: Approve proceeding to the implementation follow-up, starting with the Docker-capable Odoo
fresh-install and browser verification gate.
