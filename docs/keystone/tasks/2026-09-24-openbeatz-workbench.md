# Task Creation: OpenBeatz context-aware Odoo Workbench

## Goal

Deliver an admin-only OpenBeatz Workbench inside the Odoo 19 backend. It must follow the active Odoo record, render factual campaign context and compact visuals, and let an administrator ask for help or invoke only explicitly confirmed, authorized actions.

The first meaningful user outcome is Campaign Studio: an administrator viewing a marketing campaign can immediately understand its readiness, audience and blockers, then safely prepare the audience when the underlying Odoo rules allow it.

## Context inspected

- `odoo_addons/openbeatz_marketing_campaigns/__manifest__.py`: Odoo 19 campaign module with no custom web assets today.
- `odoo_addons/openbeatz_marketing_campaigns/models/campaign.py`: campaign states, revisioning, audience preparation, approvals and delivery-policy rules.
- `odoo_addons/openbeatz_marketing_campaigns/views/openbeatz_marketing_campaign_views.xml`: current campaign form, audience, approvals and reporting surfaces.
- `odoo_addons/openbeatz_marketing_core/security/openbeatz_marketing_security.xml` and campaign access CSV: existing OpenBeatz roles and campaign access controls.
- `odoo_addons/openbeatz_workspace/*`: later migration-review extension surface.
- `packages/odoo-mcp/*`: policy-controlled generic Odoo MCP gateway, including field/method restrictions and request budgets.
- root `package.json`: pnpm workspace with TypeScript, Vitest, ESLint and Prettier; Odoo addon tests are separate Python/Odoo runtime tests.
- User decisions recorded in this task: use individual OAuth identity, grant the rail to admins only initially, launch Campaign Studio first, use Odoo Documents for explicitly saved substantial outputs, target Odoo 19, and keep deployment plus data-egress policy unresolved.

## Requirements inventory

### Critical requirements

- The Workbench is a native Odoo backend sidecar, not an externally hosted widget embedded by iframe.
- It detects the active Odoo model, record and action; it auto-follows navigation and supports explicitly pinning an earlier campaign context.
- The first production slice supports `openbeatz.marketing.campaign` and Campaign Studio only.
- Only an administrator sees and can invoke the Workbench in the pilot.
- Interactive requests use an individual OAuth identity for each user. No browser-held shared credential or gateway static token is allowed.
- The server, not browser-supplied context, authorizes records, resolves allowed fields and performs mutations as the active Odoo user.
- Context screens show factual state, revision, bounded audience counts and actionable blockers; they do not imply data has changed.
- Any action that changes Odoo state requires a review/confirmation screen, server-side revalidation and an auditable result.
- Draft responses remain transient. A user explicitly saves a substantive result to the Odoo Documents backend; the system never creates a document for every chat turn.
- The implementation must support Odoo 19.

### Non-functional requirements

- Security: follow Odoo ACLs/record rules, use least-privilege OAuth scopes, redact sensitive data before it reaches any assistant boundary, and prevent generic browser CRUD.
- Privacy: no final data-egress/retention policy is decided. Do not release an external-model path until it is approved.
- Accessibility: keyboard-operable rail and panel, visible focus, semantic controls, labelled charts and text equivalents.
- Resilience: cancel stale context loads, identify stale data/actions, show recoverable error states and never report an action successful before Odoo confirms it.
- Performance target: a cached/small campaign context appears within 750ms of navigation; a slow request shows the correct loading state without blocking Odoo.
- Auditability: record mutation actor, target, action, timestamp, result and correlation ID; omit raw prompts, tokens and unfiltered response data.
- Compatibility: do not alter public Odoo Website forms or existing standard campaign semantics.

### Good-to-haves

- Full-screen Workbench focus mode as an Odoo client action.
- Campaign visual export or saved briefing document templates.
- Migration Resolver, Operations Radar, Relationship Brain and Event Room.
- External ChatGPT/MCP-App companion using selected read-only domain tools.
- Per-user saved pins and user-configurable dock width.

### Stack and architecture context

- Odoo backend: Odoo 19 Python addons, XML views/security rules, Owl-based web client assets.
- Existing domain modules: marketing core, event marketing, campaigns, forms and workspace migration.
- Existing gateway: TypeScript `@openbeatz/odoo-mcp`, Streamable HTTP/stdio compatible; generic model tools are policy-controlled but do not by themselves represent the logged-in Odoo user.
- Proposed new addon: `odoo_addons/openbeatz_workbench`.
- Proposed service boundaries:
  - Workbench Owl UI: navigation awareness, panel state, visualization rendering and confirmation UI.
  - Odoo Workbench server layer: contextual read models, Odoo-session authorization, action revalidation, documents persistence and audit events.
  - Assistant/OAuth gateway: individual-user OAuth token validation and later model orchestration; this is a separate boundary from generic Odoo MCP tools.
- Integrations: Odoo web client/action service, Odoo ORM and access controls, Odoo Documents, OAuth/OIDC provider, and later an approved AI/model provider.

### Unknowns and assumptions

- Unknown: OAuth/OIDC issuer, authorization server configuration, discovery URL, public client ID, PKCE support, scopes, token exchange/BFF design and whether the existing Odoo session is itself federated.
- Unknown: whether prompts/responses may leave the Odoo hosting boundary, the approved AI provider, retention period, geographic/data-processing requirements, and how user consent is communicated.
- Unknown: Odoo deployment environment (self-hosted, Odoo.sh or other), addon deployment path, asset build/deployment process and administrator access to server configuration.
- Assumption: “admin for now” means a dedicated Workbench Admin group or an Odoo system-administrator equivalent, not every current Marketing Manager. Confirm the exact Odoo group mapping before UI visibility is implemented.
- Assumption: Odoo Documents is available because the existing Workspace addon depends on `documents`; it will be used only after a user explicitly chooses Save to Documents.
- Assumption: v1 can prove the native context/UI/action path without calling an external model until the egress decision is made.

## Iteration layering

### Iteration 1: trusted Workbench foundation and Campaign Studio read path

- Outcome: an administrator opens a campaign in Odoo and sees a context-following Campaign Studio panel with factual readiness and audience visuals.
- Scope: addon skeleton, admin feature gate, context resolver, Workbench rail/panel, Campaign Studio read model, loading/error/unsupported states, one or more deep links and tests.
- Deferred: external AI/model calls, persistent conversations, document saving and state-changing actions.

### Iteration 2: safe campaign assistance and explicit save/action flows

- Outcome: the administrator can request a campaign briefing or draft, save an approved output to Odoo Documents, and prepare an audience through an explicit confirmation step.
- Scope: OAuth identity integration, assistant boundary approved for the chosen provider, Documents export, prepare-audience action endpoint, audit events, stale/retry handling and permission/state tests.
- Deferred: campaign approval/sending, unrestricted data queries, migration/operations personalities and external MCP-host mutation.

### Iteration 3: hardening and controlled expansion

- Outcome: Campaign Studio is accessible, observable and safe enough for a controlled pilot; the foundation can add Migration Resolver without copying context/auth code.
- Scope: performance work, accessibility validation, visual refinements, operational telemetry, role expansion decision, pilot feedback, Migration Resolver read-only slice preparation.
- Deferred: autonomous agents, bulk actions, public deployment and cross-module generic chat.

## Vertical slices

1. **Resolve pilot security and deployment contracts**
   - Value: prevents the UI from being built around an authentication or hosting assumption that cannot ship.
   - Work: identify OAuth/OIDC issuer and per-user flow; decide token audience/scopes, PKCE/BFF posture, token storage and logout/expiry behaviour; decide model/data-egress policy; confirm Odoo deployment type and addon asset deployment route; define Workbench Admin group mapping.
   - Dependencies: access to the Odoo deployment/operator and identity-provider configuration.
   - Acceptance:
     - a short approved architecture decision record names the OAuth flow, user identity source, scopes, token boundary and refresh/logout behaviour;
     - a separate decision permits, prohibits or defers external model calls;
     - a deployment runbook identifies where the addon and backend assets are installed;
     - the pilot group has an exact Odoo group/role mapping.
   - Verification: security/deployment owner review; a non-production login proves that User A and User B receive distinct identities and cannot reuse each other’s authorization.
   - Safety note: block any external AI call or action endpoint until this task passes.
   - Change Review focus: no shared OAuth credential, no browser secret/token persistence outside the approved model, and no ambiguous “admin” authorization.

2. **Deliver an admin-gated Workbench shell that follows Odoo navigation**
   - Value: administrators get a persistent side rail and panel that correctly identifies the campaign they are currently viewing.
   - Work: create `openbeatz_workbench`; register Odoo 19 backend assets; add rail/panel/focus-mode host; build a Workbench context service that observes action/model/record changes; implement auto-follow, pin/unpin, request cancellation and unsupported-context UI; render Workbench only for the approved pilot group.
   - Likely areas: new addon manifest, static Owl JS/XML/SCSS, server capability endpoint, security XML and backend asset declarations.
   - Dependencies: Slice 1 group/deployment decision; Odoo 19 frontend API validation.
   - Acceptance:
     - an authorized admin sees the rail on backend screens and can open/close it using keyboard controls;
     - an unauthorized user sees no Workbench entry point and receives no workbench data endpoint access;
     - navigating Campaign A → Campaign B changes context; rapid navigation never renders Campaign A after Campaign B is current;
     - pinning Campaign A keeps that context while navigating elsewhere, with an explicit Switch to current record control;
     - unsupported records render the approved empty state without a broad data fetch.
   - Verification: Odoo web-client tests where feasible plus manual browser test for navigation/pinning/role visibility; Odoo addon install/upgrade smoke test.
   - Change Review focus: top-level component lifecycle cleanup, asset bundle scope, authorization before context response and no visual overlay that blocks required Odoo actions.

3. **Serve a permission-scoped Campaign Studio context and readiness visual**
   - Value: an admin can understand a campaign’s state and blockers without opening several current Odoo tabs.
   - Work: create a server-owned campaign context read model; resolve campaign state/revision, segment reference, audience counts, approval evidence and delivery-policy outcome from existing domain services; apply a bounded data contract; return card-ready data and deep-link descriptors; render readiness checklist, audience funnel and clear source links in Campaign Studio.
   - Dependencies: Slice 2 context reference and pilot role. Reuse existing campaign business rules; do not duplicate them in JavaScript.
   - Acceptance:
     - Campaign Studio activates only for a readable `openbeatz.marketing.campaign` record;
     - it shows state, revision, total/eligible/excluded audience metrics and readiness blockers from authoritative Odoo rules;
     - no recipient identity, email or unconstrained record list appears in the initial payload;
     - every blocker contains a reason and a deep link or named next action;
     - archived campaigns are visibly read-only;
     - unknown/missing data is labelled rather than counted as zero.
   - Verification: Odoo Python tests for context resolver with draft, pending-approval, approved, archived, missing-policy and unauthorized cases; browser/manual visual check against seeded campaigns.
   - Change Review focus: consistency with `action_prepare_audience`, approval and delivery-policy rules; field minimization; deterministic visual calculations.

4. **Add actionable read-only campaign assistance behind the OAuth boundary**
   - Value: an administrator can ask “why is this blocked?” and get a useful answer tied to the exact active campaign without granting generic data access.
   - Work: after Slice 1 approves external processing, introduce an assistant adapter using the chosen per-user OAuth flow; use a structured context packet and intent-specific tools such as `get_campaign_readiness` and `get_campaign_audience_breakdown`; return answer text, evidence references, cards and suggested actions; implement timeout/retry and provider-unavailable UI.
   - Dependencies: Slice 1 external model/data policy and OAuth decision; Slice 3 context contract.
   - Acceptance:
     - User A’s OAuth identity is used and logged for their assistant request; User B cannot access User A’s context via changed browser inputs;
     - prompt/context payload contains only approved campaign fields and bounded aggregate audience information;
     - answers cite Odoo evidence references and are labelled as assistance/suggestions;
     - provider failure leaves Odoo unchanged and displays the defined recovery message;
     - no persistent transcript is created by default.
   - Verification: mocked provider tests, OAuth authorization tests with two users, data-contract snapshots and manual expired-token/logout tests.
   - Safety note: if egress remains disallowed, this slice becomes a local deterministic “Explain readiness” service and retains the same UI contract until a provider is approved.
   - Change Review focus: prompt-injection handling for untrusted Odoo text, data egress, per-user OAuth enforcement, output validation and observability redaction.

5. **Save an explicit campaign output into Odoo Documents**
   - Value: useful briefs and drafts become organized Odoo artifacts only when the administrator asks to keep them.
   - Work: define a Documents filing convention such as `OpenBeatz / Campaigns / <campaign>`; add Save to Documents confirmation; generate approved file content/metadata; link saved document and campaign; surface a success card with Open document; prevent automatic persistence for ordinary replies.
   - Dependencies: Slice 1 confirms Documents access/deployment; Slice 4 produces approved output or Slice 3 supplies deterministic briefing content.
   - Acceptance:
     - Save to Documents is an explicit action with document name, destination folder and campaign link visible before confirmation;
     - no document is created simply by opening the Workbench or submitting a question;
     - saved documents inherit/access-align with the campaign’s approved audience/role model as defined by the Documents owner;
     - failure to create or link the document does not claim success and does not lose the transient draft;
     - the generated document never includes credentials, raw prompts or restricted recipient data.
   - Verification: Odoo test with Documents enabled, authorized/unauthorized save paths, manual opening of the created document and retry-after-failure test.
   - Change Review focus: Documents folder permissions, attachment/file format, campaign-document linkage, idempotency on retry and sensitive-content minimization.

6. **Prepare a campaign audience through a reviewed, auditable action**
   - Value: administrators can complete the first high-value mutation from the Workbench without bypassing campaign controls.
   - Work: add a review/confirmation panel; send campaign ID plus expected revision; server re-reads campaign, validates current state/role and invokes the existing audience-preparation domain action; return resulting counts and deep link; record a minimal Workbench action audit event.
   - Dependencies: Slices 2 and 3; individual OAuth/session decision from Slice 1; no external model is required for the mutation itself.
   - Acceptance:
     - the action is unavailable for states/roles that cannot prepare an audience;
     - confirmation names the campaign and expected effect before submit;
     - stale revision/state returns a refresh-required outcome without changing records;
     - success reports actual prepared/audience result from Odoo, not a predicted value;
     - audit entry includes actor, action, target, timestamp, correlation ID and outcome but not raw prompts/tokens;
     - duplicate submission is prevented in UI and safe/reported correctly at the server boundary.
   - Verification: Python tests for allowed, denied, stale and repeat paths; manual campaign test; audit-record inspection; regression suite for current campaign transitions.
   - Change Review focus: reusing canonical campaign methods, race handling, role checks, audit redaction and no path to approval/sending.

7. **Pilot hardening, accessibility and operational proof**
   - Value: the Campaign Studio pilot can be evaluated safely before expanding into migration or operations work.
   - Work: add frontend/server telemetry without personal data; measure context timings/errors; accessibility review; responsive layout tests; role matrix tests; operator/admin documentation; feature flag and disable/rollback route; conduct a controlled admin pilot and collect workflow evidence.
   - Dependencies: Slices 2–6.
   - Acceptance:
     - rail, panel, confirmation dialogs and visual data all work by keyboard and expose text equivalents;
     - slow/failed requests use approved loading/error states and do not block Odoo;
     - metrics identify request outcome/latency without prompts, tokens, recipient lists or model payloads;
     - an administrator can disable the Workbench feature without uninstalling campaign modules or changing campaign data;
     - pilot review records whether users found campaign blockers and completed the permitted workflow more directly than the existing view.
   - Verification: accessibility keyboard/screen-reader pass, responsive manual tests, telemetry review, feature-flag rollback demonstration and pilot sign-off.
   - Change Review focus: privacy of telemetry, compatibility with normal Odoo navigation, operational rollback and no regression to campaign views/security.

8. **Prepare the next mini-app contract without implementing it: Migration Resolver**
   - Value: confirms the Workbench architecture can extend to migration work while Campaign Studio remains the pilot scope.
   - Work: context survey of migration item/review data, source-to-target evidence classification, role/PII boundary, proposed read-model contract and acceptance tests; do not ship the UI in this task.
   - Dependencies: findings from Campaign Studio context API and pilot feedback.
   - Acceptance:
     - documented `get_migration_review_case` contract includes allowed fields, evidence sources, missing-data state and action boundary;
     - the plan explicitly rules out automatic reconciliation, document overwrite and automatic replay;
     - a follow-up delivery task can be estimated without reopening core context/auth architecture.
   - Verification: design/security review with Workspace Manager/Integrator; no production code required.
   - Change Review focus: reusability without coupling migration modules to campaign-only logic.

## Risks and dependencies

- **OAuth ambiguity:** individual OAuth is required but issuer/client/scopes are unknown. This blocks real assistant and action authorization design; resolve in Slice 1.
- **Data egress unknown:** an external model provider may be prohibited or require contract/DPA review. Preserve a local, read-only vertical slice so UI/context work is not blocked; block provider integration until approved.
- **Deployment unknown:** custom Odoo assets and controllers may be unavailable on the final hosting option. Validate deployment before investing in an asset-heavy shell.
- **Service credential mismatch:** the existing generic MCP gateway may run with an integration credential rather than user delegation. Do not use it directly for interactive user mutations.
- **Campaign-rule drift:** duplicate readiness calculations can conflict with existing Odoo actions. Keep business rules in Odoo services and return a read model instead of reimplementing in Owl.
- **PII/consent exposure:** audience data can contain sensitive partner information. Default to aggregates, approved fields and bounded drill-down only.
- **Odoo web-client internals:** Odoo 19 frontend extension points must be validated in the target distribution; isolate UI integration behind Workbench-specific services.
- **Documents authorization:** Documents access and folder policy can differ from campaign ACLs. Design the filing/link policy before enabling save.
- **Scope expansion:** do not add Migration Resolver, Operations Radar or external MCP-app UI until Campaign Studio passes pilot acceptance criteria.

## Recommended execution order and parallelism

- Start Slice 1 first; it resolves the identity, egress and deployment gates that affect every later slice.
- After Slice 1, Slices 2 and 3 can proceed sequentially because both own the new Workbench addon and its core context contract.
- Slice 4 can be investigated in parallel with Slice 5 only after the structured Campaign Studio context contract is stable. They should not share server request models without an explicit interface review.
- Slice 6 depends on the canonical campaign context/action contract and should follow Slice 3; it must not be delegated as a generic write-tool task.
- Slice 7 follows a working vertical path. Slice 8 is read-only planning and may run during the pilot.

## Handoff

Next module: `implementation` for Slice 1 only after an Odoo deployment owner and identity provider owner provide the missing OAuth/deployment/data-egress decisions. Slice 1 should be implemented with high reasoning and a mandatory security-focused change review before moving to the Workbench UI.

## Checkpoint

Active sequence: Product Planning → Task Creation.

Current skill: `task-creation`.

Gates satisfied with evidence:

- Product direction is defined: native Odoo context-aware sidecar, Campaign Studio first, contextual visuals and safe assistance.
- Pilot scope is constrained: Campaign Studio only; no automatic approval/sending or generic browser CRUD.
- Target compatibility is stated: Odoo 19.
- Initial visibility is stated: admin only.
- Persistence direction is stated: explicit user-save to Odoo Documents, transient ordinary output.
- Authentication direction is stated: individual OAuth identity per user.

Required unresolved gate:

- OAuth issuer/client/scopes, deployment route and external-model/data-egress policy need owner confirmation before implementation can safely begin.

Next required skill: `implementation`.

Next check for target skill: verify the approved OAuth/deployment decision record, then inspect the target Odoo 19 web-client extension API in the actual deployment environment before adding the Workbench addon.

Continuation action: ask user.

Todo tail: Next / upcoming task: obtain OAuth issuer/client/scope, deployment and data-egress decisions, then begin Implementation Slice 1.

Prompt: Please provide the OAuth/OIDC provider and deployment details when available; until then, use this task creation as the approved sequencing baseline.
