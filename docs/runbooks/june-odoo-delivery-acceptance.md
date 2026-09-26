# JUNE to Odoo delivery operations: acceptance runbook

**Purpose:** This P0 procedure turns the existing campaign gates, external-delivery claim protocol, delivery-event ingress, suppression, alerts, and reply queue into a verifiable service after the JUNE migration.

It does not select an ESP, change DNS, send a production message, or contain credentials. The corresponding release gate is **OpenBeatz Marketing → JUNE Replacement Readiness → Delivery operations accepted**. Leave it blocked until every applicable step has dated evidence and an accountable approver.

## Operating boundary

Odoo is authoritative for campaign approval, recipient eligibility, consent, suppression, delivery-event history, and reply handling status. The delivery worker is transport only: it claims one already-approved message, sends it through the selected provider, and reports its outcome. The provider retains raw mail or chat content in its protected mailbox or payload vault; Odoo stores only a protected reference and the facts needed to operate safely.

| Responsibility                       | Odoo role / system           | Permitted action                                                                                                                          |
| ------------------------------------ | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Delivery policy and campaign release | Marketing Manager            | Configures the channel-and-purpose policy, creates the audience, and approves a revision.                                                 |
| Provider record                      | Marketing Manager            | Creates the inactive provider record and sets rate/timeout limits in **Delivery Providers**.                                              |
| Secret and DNS                       | System administrator         | Sets the protected Odoo parameter, domain authentication, return path, and provider callback. Never shares a secret with Marketing users. |
| Transport                            | Marketing Integrator service | Uses only bearer-authenticated claim/result endpoints; it never writes Outbox states directly.                                            |
| Incidents and replies                | Marketing Operations         | Watches receipts and alerts, handles **Reply Queue**, and records a concise operational outcome.                                          |

## Odoo work surfaces

The menus below are the operational home. They avoid routine dependence on raw sync data or external transport logs.

| Menu                                          | Operator decision                                                                                                                                                  |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **OpenBeatz Marketing → Delivery Providers**  | Is the selected provider active and configured with conservative limits?                                                                                           |
| **Webhook Receipts**                          | Did Odoo accept, reject, de-duplicate, or rate-limit an inbound callback?                                                                                          |
| **Delivery Events**                           | What canonical accepted/delivered/bounce/reply/timeout fact is tied to which contact?                                                                              |
| **Reply Queue**                               | Who owns a provider reply, and is it new, assigned, or resolved?                                                                                                   |
| **Delivery Alerts**                           | Is a provider timeout or rate-limit incident open and acknowledged? Each new alert creates an Odoo To-do for Operations, with a Manager fallback during bootstrap. |
| **Consent Ledger / Suppression**              | Why may a contact no longer receive a message?                                                                                                                     |
| **Marketing Workbench → Delivery operations** | Which external claims have expired, which sends failed at the provider, which replies remain unresolved, and which contacts are actively suppressed?               |

Reply Queue exposes the protected payload reference but never a message body. An operator takes a reply, records a short operational resolution, then resolves or reopens it. Each state transition is immutable audit evidence. The actual reply content remains in the approved mailbox/vault under its separate access controls.

## Controlled configuration sequence

1. **Choose and approve the provider outside this repository.** Record vendor, service owner, processing approval, regions, support path, sending limits, webhook retry behaviour, and mailbox/reply capability in the release gate. A vendor choice is a business and privacy decision, not an Odoo default.
2. **Create the delivery provider inactive.** A Marketing Manager opens **Delivery Providers** and records a stable lowercase code, rate limit, HMAC maximum age, timeout threshold, and timeout window. The code is part of the callback URL and must not be casually renamed.
3. **Install the secret out of band.** A system administrator sets `openbeatz_marketing.delivery_webhook_secret.<provider-code>`. The secret is not a business-record field, export column, campaign attachment, or Git value. Rotate it with the provider inactive and repeat the signed callback test afterwards.
4. **Configure domain authentication and reply routing.** Complete the provider's SPF, DKIM, DMARC, custom return-path/bounce-domain and reply mailbox configuration for every actual sending domain. Capture resolver and provider validation evidence. The provider must emit normalized `reply` events and retain the referenced raw message under access-controlled retention rules.
5. **Configure sender policy fail-closed.** For every channel and purpose, activate exactly one approved delivery policy. `odoo_mailing` is only for an approved broadcast campaign and canonical `res.partner` recipients; `external_outbox` is only for the claim/result worker. Missing, disabled, or mismatched policies block sending.
6. **Verify automatic lease recovery.** The scheduled **OpenBeatz: reclaim expired delivery claims** job must be active under a system account and run every minute. It returns only expired leases to `queued`; every replacement claim still repeats policy, audience-revision, and consent checks.
7. **Activate only after the staging proof succeeds.** Do not compensate for missing configuration with direct Outbox updates, generic mailing lists, or an unapproved mailing.

## Staging acceptance

Use anonymised recipients and an isolated sender/domain where possible. Keep provider payloads and credentials out of Odoo exports, test logs, tickets, and this repository.

| Test                        | Exercise                                                                                                                                                                                 | Required Odoo evidence                                                                                                                                                             |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Outbound claim              | Approve a test campaign with a current audience and granted consent. Have the worker call `POST /openbeatz/marketing/delivery/claim`, then `/result` with the same worker and claim IDs. | One claimed then dispatched/failed item; no direct Outbox-state write; a late or foreign result is rejected.                                                                       |
| Expired lease recovery      | Claim a delivery, stop the worker until its lease expires, then wait for the scheduled reclaimer or invoke the guarded Operations action.                                                | The entry returns once to `queued` with reason `claim_expired`; its old claim/result is rejected and a replacement worker must pass the final consent and revision gates again.    |
| Final consent gate          | Revoke consent or add a suppression after queueing but before claiming.                                                                                                                  | Claim is denied and the worker sends nothing.                                                                                                                                      |
| Standard mailing gate       | Attempt an unlinked mailing, a mailing-list recipient, and a mismatched policy.                                                                                                          | Odoo rejects all three; a permitted broadcast is limited to the current approved audience revision.                                                                                |
| Signed callback             | Send an accepted event and then the identical signed request to `POST /openbeatz/marketing/delivery/webhook/<provider-code>`.                                                            | First request is accepted, second is an idempotent replay, and one receipt/run exists.                                                                                             |
| Signature and rate failures | Use a tampered signature, expired timestamp, malformed envelope, and rate-limit burst.                                                                                                   | No business record for invalid signatures; expected 400/401/429 response; receipt/alert evidence where applicable.                                                                 |
| Bounce                      | Produce one soft and one hard bounce.                                                                                                                                                    | Both are delivery events; a hard bounce creates an active suppression and blocks the next send. The soft-bounce retry decision follows the approved provider policy.               |
| Reply routing               | Produce a provider reply with a protected payload reference.                                                                                                                             | A new Reply Queue item points to contact/message/reference; Operations takes, summarizes, resolves, and can reopen it without copying the body into Odoo.                          |
| Timeout and alert           | Produce provider timeouts above the threshold and a webhook rate limit.                                                                                                                  | Open Delivery Alerts show counts and threshold; Operations receives one native Odoo To-do per open alert and acknowledgement closes those To-dos while evidence remains immutable. |

`accepted` proves provider acceptance of a send request, not mailbox delivery. Attribution, opens, clicks, and revenue are separate P1 reporting evidence and must not be inferred from a transport status.

## Incident procedure

1. **Stop scope expansion.** Disable the affected delivery policy or provider. Do not bulk-edit contacts or consent to make a campaign sendable.
2. **Triage in Odoo.** Inspect the open alert, receipt, and delivery event by provider/message reference. Use the protected external reference rather than copying raw payloads into a profile.
3. **Contain delivery.** A hard bounce already creates suppression. Operations may retry a provider failure only through the controlled retry action after the campaign revision, policy, and current consent pass again. The scheduled reclaimer returns an expired claim to the queue; an expired claim is never evidence of a successful send.
4. **Handle replies.** Operations owns the Reply Queue item, works in the approved mailbox through its protected reference, records a concise outcome, and resolves it. Reopen if follow-up is needed.
5. **Recover and document.** Record provider incident reference, affected campaign/purpose, suppression impact, retry decision, and recipient notification decision in the release-gate evidence or incident system. Acknowledging an alert alone never accepts the gate.

## Evidence required to accept the gate

The `Delivery operations accepted` gate needs dated references to:

- selected provider, owner, processing approval, and support path;
- SPF/DKIM/DMARC and return-path verification for every production sender;
- provider record/code and proof that the protected secret is configured without exposing it;
- outbound claim/result and standard-mailing tests, including a consent change after queueing;
- expired-lease recovery proof, including rejection of the old worker's late result;
- signed webhook, replay, malformed signature, rate limit, soft/hard bounce, reply queue, timeout alert, acknowledgement, and recovery;
- monitoring/alert destination, this runbook's incident owner, and the named, dated formal approver.

Until that evidence exists on a real staging or production-like provider, this is a tested code path, **not** a production-ready delivery service. The local disposable Odoo/PostgreSQL suite validates addons and upgrades; it cannot prove DNS, ESP reputation, mailbox delivery, provider callbacks, or response times.
