# Task Creation: Versionstabiler GET- und TicketPAY-Sync-Dienst

## Goal

Ein betreibbarer, read-only Hintergrunddienst synchronisiert freigegebene GET- und TicketPAY-Daten in Odoo, setzt nach Abstürzen ohne Duplikate fort und macht Quelle, Fortschritt, Vollständigkeit und Fehler für Administratoren nachvollziehbar. Die erste Kompatibilitätsmatrix ist Odoo 15–19; interaktive Workbench-OAuth-Verbindungen bleiben getrennt von der technischen Dienstidentität.

## Context inspected

- `packages/get-client/src/api/get-client.ts`, `packages/get-client/src/models/get-schemas.ts` — validierte GET-Resources, cursor-basiertes Paging und Transaktionsfilter `receivedFrom`/`receivedUntil`; übrige GET-Listen bieten kein einheitliches Zeitfilter.
- `packages/ticketpay-client/src/api/exports-api.ts`, `packages/ticketpay-client/src/models/index.ts` — paginierte Export-Resources, Filter `updated_iso`/`from`/`to` und TicketPAY-Seiten.
- `packages/get-to-odoo/src/workflows/get-to-odoo-sync.ts`, `packages/ticketpay-to-odoo/src/workflows/ticketpay-to-odoo-sync.ts` — typisierte Record-Mappings, aber kein Poller/Daemon; die Klassen bearbeiten jeweils einzelne Records.
- `packages/marketing-ingestion/src/index.ts`, `odoo_addons/openbeatz_marketing_core/models/ingestion.py`, `odoo_addons/openbeatz_marketing_core/models/external_identity.py` — gemeinsamer Ingestionvertrag, auditierte Runs, externe Identitäten und Review/DLQ. Derzeit führt eine schon bekannte Identität zu Replay statt zu einem versionierten Update.
- `odoo_addons/openbeatz_marketing_core/__manifest__.py`, `controllers/ingestion.py`, `packages/odoo-client/src/odoo-client.ts`, `packages/odoo-client/src/json2-transport.ts` — aktuelle Addons als Odoo 19 markiert; vorhandener JSON-RPC-Client und separater JSON-2-Transport bieten Ansatzpunkte, aber noch keine bewiesene Addon-Kompatibilität 15–19.
- `infra/odoo-test/compose.yml`, `infra/odoo-test/README.md`, `docs/keystone/tasks/2026-09-24-get-ticketpay-analytics-followup.md` — Odoo-19-Testpfad, Analytics-Datenschutz-/Frischeanforderungen und Runtime-Gate.
- Offizielle Odoo-Doku: JSON-2 ist neu in Odoo 19; externe API ist tarifabhängig und bisherige Modell-RPC-Endpunkte sollen laut Dokumentation in Odoo 22 entfernt werden: <https://www.odoo.com/documentation/19.0/developer/reference/external_api.html>.
- Arbeitsbaum ist breit verändert und enthält bestehende uncommittete/ungetrackte Nutzerarbeit. Slices dürfen nur ihre klar benannten Dateien anfassen; nichts global formatieren, stagen oder zurücksetzen.

## Implementation status at task-creation refresh

- Slice 1 is implemented in the current worktree: Odoo marketing ingestion reports `updated` for supported versioned master-data updates, protects against stale source versions, and keeps unsupported engagement changes from silently mutating existing targets. GET/TicketPAY mapping workflows and the TypeScript ingestion contract accept the new outcome.
- Slice 1 static evidence recorded by the implementer: focused tests (17), workspace `pnpm test` (28 files / 137 tests), `pnpm typecheck`, `pnpm lint`, targeted Prettier, Python AST parsing, and `git diff --check` passed. Odoo model tests were not run; these static checks do not prove Odoo runtime behavior.
- Slice 2 implementation is present: the TypeScript checkpoint port validates scope, state, counts, cursor/watermark and non-sensitive failure-class inputs; the Odoo checkpoint model/ACL and SavepointCase tests cover idle lookup, begin/complete, partial-page cursor/watermark retention, failure recovery, and integrator-only management. Static TypeScript evidence after these tests: `pnpm test` (28 files / 141 tests), `pnpm typecheck`, `pnpm lint`, targeted Prettier, Python AST parsing, and scoped `git diff --check` passed. Odoo SavepointCase tests remain unexecuted because Odoo is not installed and static-only was requested.
- No daemon/service-runner package exists yet. Do not begin the poller until Slice 2 checkpoint atomicity and failure semantics are covered.

## Requirements inventory

### Critical requirements

- Quelle ist GET oder TicketPAY; beide Source-Clients werden ausschließlich read-only instanziiert.
- Ein fortlaufender Node.js-Dienst führt bounded Polling aus, verhindert überlappende Läufe je Scope und fährt bei SIGTERM geordnet herunter.
- Daten werden mit stabilen Source-Identitäten und versionierten, feldbegrenzten Upserts verarbeitet; unveränderliche Engagements werden nicht durch Stammdaten-Upserts verändert.
- Der Checkpoint wird erst nach erfolgreicher Verarbeitung der zugehörigen Seite weitergesetzt. Wiederholung derselben Seite ist idempotent.
- Zustand und Laufstatus bleiben in Odoo; keine zusätzliche Queue oder lokale nicht gesicherte Checkpoint-DB.
- Der Odoo-Service-Login ist ein dedizierter, minimal berechtigter Integrationsnutzer. Interaktive per-user OAuth bleibt separat.
- Logs und Healthchecks enthalten keine Credentials, Tokens, PII oder unredigierte Provider-Payloads.
- TicketPAY-Event-Scopes sind durch die Event-Allowlist begrenzt. GET muss für die Projekt-ID-Erkennung den organisationsweiten Projektkatalog lesen; der Nutzer hat diesen Metadaten-Lesezugriff am 2026-09-25 ausdrücklich freigegeben. Vor dem Mapping in Odoo werden ausschließlich Projekte aus der konfigurierten GET-Allowlist verarbeitet. Ein vollständiger Kataloglauf schlägt fehl, wenn eine freigegebene Projekt-ID nicht gefunden wird.

### Non-functional requirements

- Polling-Default fünf Minuten, konfigurierbar; Zeit-, Seiten-, Payload- und Retry-Budgets sind begrenzt.
- API-Fehler werden klassifiziert; nur transiente Netzwerk-/Timeout-/429-/5xx-Fehler werden begrenzt wiederholt.
- Ein fehlgeschlagener/partieller Lauf überschreibt weder letzte erfolgreiche Statuswerte noch vollständige Analyseaggregate.
- Odoo-Kompatibilität wird für 15–19 in einer expliziten Matrix getestet; automatische Versionserkennung fällt für unbekannte Versionen geschlossen aus.
- Lokal gilt die Nutzerentscheidung „static-only“: keine Behauptung über Odoo-Installations- oder Browserverhalten ohne Docker-/Staging-Beweis.

### Good-to-haves

- `doctor`, `sync --once`, Daemon-Start und Healthcheck-Subcommand für Betrieb/Diagnose.
- systemd-Service-Unit für Linux sowie ein dokumentiertes Windows-Betriebsprofil. Ein echter nativer Windows-Dienst benötigt einen Service-Wrapper; der eingebaute Task Scheduler ist die einfachere, aber nicht gleichwertige Daemon-Option.
- Admin-Ansicht mit Scope-Status, letzter kompletter Erfolg, Fehlerklasse und Mengenstatus.

### Stack and architecture context

- Stack: TypeScript, pnpm workspace, bestehende GET-/TicketPAY-/Odoo-Clients, Mapping-Pakete, Vitest; Python/Odoo-Addons und vorhandener Compose-Testpfad.
- Grenzen: `source-sync-service` orchestriert Polling und Scope-Zustand; bestehende Provider-Clients validieren Anbieter-I/O; Mapping-Pakete besitzen Normalisierung; `openbeatz_marketing.ingestion` bleibt Odoos auditierter Schreibpfad.
- Versionsadapter: Odoo 15–18 über bestehende External-RPC-Modelloperationen, Odoo 19 über JSON-2; gemeinsamer interner Marketing-Ingestionvertrag. Addons/Controller müssen versionsspezifisch kompatibel gemacht und getestet werden.
- Persistenz: versionierte Odoo-Sync-Status/Checkpoint-Records; Marketing Sync Runs/DLQ bleiben die Auditquelle. Keine rohe Provider-Kopie, nur freigegebene Stammdaten/Engagements und analytische Tagesaggregate; PII-Details bleiben live und explizit admin-autorisiert.
- Betrieb: ein einzelner Prozess, konfigurierbare Scopes/Secrets/URLs, keine Broker-Abhängigkeit; Linux systemd als bevorzugter Daemon-Host.

### Unknowns and assumptions

- Unknown: tatsächlicher Odoo-Hosttyp, Edition/Tarif und externer API-Zugang. Vor Staging muss der Betreiber nachweisen, dass Custom Addons und ein externer Integrationszugang verfügbar sind.
- Unknown: tatsächliche Provider-Kontingente und die Semantik ausgewählter TicketPAY-Storno-/Statusfelder. Nur dokumentierte und getestete Felder dürfen importiert werden.
- Assumption: Odoo 15–19 ist die erste Supportmatrix. Ältere/future Odoo-Versionen sind nicht implizit versprochen, sondern benötigen einen getesteten Adapter/Addon-Port.
- Assumption: Die erste vertikale Strecke verwendet ein GET-Projekt plus dessen Event-/Produkt-Stammdaten und danach einen freigegebenen TicketPAY-Event-Scope; breitere Ressourcen werden schrittweise freigeschaltet.
- Assumption: dedizierter Odoo-Integrationsnutzer mit rotierbarem Secret ist für unbeaufsichtigte Sync-Läufe zulässig; der Dienst ist bei fehlender Berechtigung/Tarifunterstützung deaktiviert.
- Adjacent Analytics decisions carried forward: the interactive Workbench is admin-only and Campaign Studio-focused for the initial pilot; per-user OAuth remains separate from this daemon's technical Odoo integration identity. The analytics model provider/data-processing policy, Odoo hosting/addon deployment capability, and final saved-output surface remain undecided. Odoo 19 is the immediate known target; Odoo 15–18 compatibility remains a separately gated expansion, not a deployment claim.

## Iteration layering

### Iteration 1: eine wiederholbare GET→Odoo-Strecke

- Outcome: ein ausführbarer Dienst kann Provider/Odoo-Konfiguration prüfen, eine begrenzte GET-Resource lesen, versioniert in Odoo anlegen/aktualisieren und ohne Duplikate erneut verarbeiten.
- Scope: Ingestion-Upsertvertrag, kleinster Sync-Status/Checkpoint, `doctor` plus einmaliger Lauf, Odoo-19-Testkonfiguration.
- Deferred: vollständige Resource-Abdeckung, TicketPAY, historische Analyseaggregate und Odoo-15–18-Port.

### Iteration 2: Quellenabdeckung und Analysepersistenz

- Outcome: freigegebene GET-/TicketPAY-Scopes laufen unabhängig, wiederaufnehmbar und ohne Rohdatenpersistenz; Analytics sieht nur vollständige, definierte Aggregate.
- Scope: Poller, TicketPAY-Updatefenster, weitere Resource-Mapper, Metriksemantik, Admin-Status.
- Deferred: Produktivaktivierung vor Hosting-/Tarif-/Credential-Freigabe.

### Iteration 3: Versionen und betreibbare Auslieferung

- Outcome: getestete Odoo-15–19-Matrix, klare Installation/Secrets/Health-/Recovery-Anleitung und ein nachweisbarer Staginglauf.
- Scope: API-/Addon-Adapter, CI-Matrix, systemd-Paket, Windows-Profil, Security-Review und Staging-Abnahme.
- Deferred: ältere/future Versionen außerhalb der Matrix, Provider-Schreibzugriffe, vollständige Rohdatenarchive und nicht belegte KPI-Bedeutungen.

## Vertical slices

1. **Versionierte Ingestion aktualisiert vorhandene Stammdaten sicher**
   - Status: implemented in the current worktree; static checks passed as listed in “Implementation status at task-creation refresh”; Odoo runtime tests remain pending.
   - Value: Wiederkehrende GET-/TicketPAY-Syncs bilden Änderungen ab, statt nach dem ersten Import dauerhaft nur Replay zu melden.
   - Work: version/hash-basierte Upsert-Regeln für bestehende externe Identitäten implementieren; mutable Event-/Produkt-/Organisationsfelder strikt allowlisten; unveränderliche Engagements und Konflikte separat behandeln; den bestehenden Ingestionvertrag additive erweitern.
   - Dependencies: keine; Ausgangspunkt sind vorhandene Marketing-Core/Event-Marketing-Modelle.
   - Acceptance: identische Version ist idempotent; neuere Version aktualisiert erlaubte Felder auf demselben Ziel; ältere Version kann nichts zurückrollen; konkurrierende Zustellung erzeugt kein Duplikat; Identitäts-Rebinding wird abgewiesen; jeder Lauf bleibt auditiert.
   - Verification: Odoo-Modeltests für create/update/replay/out-of-order/concurrency sowie TypeScript-Porttests; `pnpm test` und `pnpm typecheck`.
   - Change Review focus: SQL-Constraint/Transaktionsgrenzen, Update-Allowlist, PII-Minimierung und keine stillen Änderungen an Engagement-/Finanzsemantik.

2. **Ein GET-Scope ist mit persistentem Checkpoint resumierbar**
   - Status: implementation and static checks are present; Odoo SavepointCase runtime verification remains pending under the current static-only constraint.
   - Value: Ein Neustart setzt die erste nützliche Integration ohne erneute manuelle Vollkontrolle fort.
   - Work: Odoo-Modell/Service für Checkpoints nach Quelle, Resource und Scope ergänzen; nur vollständige Seiten bestätigen; `get-client` + `get-to-odoo` für den kleinsten freigegebenen Stammdaten-Scope verbinden; bei Crash die aktuelle Seite wiederholen.
   - Dependencies: Slice 1.
   - Acceptance: Cursor wird nach vollständiger Seite atomar gespeichert; Crash vor Bestätigung liest dieselbe Seite erneut und erzeugt keine Duplikate; Status enthält keine Record-IDs/PII; separate Scopes blockieren sich nicht.
   - Verification: Fake-Source/Odoo-Vertragstest für Paging, Crashpunkte, leere Seite, invalid cursor, abgebrochener Request und Wiederanlauf; Odoo SavepointTests.
   - Change Review focus: Checkpoint-Reihenfolge, page-token-Vertraulichkeit, Transaktionsatomizität und Starvation.

3. **`source-sync-service` läuft als diagnosierbarer GET-Daemon**
   - Value: Betreiber können GET sicher verbinden, prüfen und einen vollständigen Basisabgleich wiederholt ausführen.
   - Work: neues Workspace-Paket mit Konfigurationsschema, Secret-Auflösung, Odoo-Versions-Preflight, `doctor`, `sync --once`, Poll-Loop, Single-flight, Abort/Timeout und Graceful Shutdown; zunächst GET-Projekt/Event-/Produkt-/Organisationsmappings nach vorhandener Modellfreigabe.
   - Dependencies: Slice 2; der bestehende Odoo-19-Compose-Testpfad bleibt erster Runtime-Contract.
   - Acceptance: fehlende/ungültige Secrets oder inkompatibles Addon stoppen vor Provider-Datenabruf; Allowlist ist verpflichtend; zwei Prozesszyklen und Prozessneustart bleiben idempotent; `SIGTERM` schließt sauber; Logs sind redigiert.
   - Verification: Unit-/Integrationstests mit simuliertem GET/Odoo, Typecheck/Build/CLI-Contract; Odoo-19-Compose-Tests werden auf Docker-fähigem Runner ausgeführt.
   - Change Review focus: Credential-Flows, URL-/TLS-Allowlist, Shutdown und bounded memory/request budgets.

4. **TicketPAY-Scopes laufen mit sauberer Update- und Replay-Semantik**
   - Value: TicketPAY-Daten kommen über denselben betrieblichen Pfad in Odoo, ohne Statusänderungen als neue, falsche Käufe zu deuten.
   - Work: Event-/Produktdefinitionen und nur semantisch freigegebene Order-/Engagementfelder über TicketPAY-Client und Mapper importieren; `updated_iso`-Abfrage mit begrenztem Überlappungsfenster und Seitennummern fortsetzen; Storno/Status explizit behandeln.
   - Dependencies: Slices 1–3.
   - Acceptance: Grenzzeitpunkte und Duplikatseiten sind getestet; Event-Scope wird vor Speicherung geprüft; geänderte Stammdaten aktualisieren dasselbe Ziel; Bestellung/Storno werden gemäß dokumentiertem Statusmodell repräsentiert; unklare Beträge werden nicht als Umsatz importiert.
   - Verification: TicketPAY Fake-API-Tests für Zeitfenster, Pagination, Retry, 401/403/429/5xx, Event-Mismatch und Schemaabweichung; Odoo Ingestion-/Reviewtests.
   - Change Review focus: PII, Event-/Tenant-Isolation, Umsatz-/Refund-Semantik und append-only versus Update-Regeln.

5. **Analytische Tagesaggregate bleiben vollständig und nachvollziehbar**
   - Value: Odoo Analytics kann synchronisierte Daten nutzen, ohne Provider-Rohdaten zu archivieren oder Snapshots als Eventzeitreihen auszugeben.
   - Work: ausschließlich belegte GET-/TicketPAY-Kennzahlen und Dimensionen definieren; bounded Fenster/Versionen in Tagesaggregaten speichern; Sync-Version, Scope, Stichtag und Vollständigkeitsstatus auf Aggregat beziehen; Partial-Failure erhält letzten vollständigen Wert.
   - Dependencies: Slices 2–4 und validierte Provider-Feldsemantik.
   - Acceptance: jede KPI hat definierte Einheit, Quellzeit, Währung/Scope, Provenance und vollständige Pagination; unklare Umsatz-/Attributions-/Storno-Werte bleiben ausgeschlossen oder als Snapshot gekennzeichnet; 13-Monats-Retention bleibt getestet; keine PII in Aggregate/Logs.
   - Verification: unabhängige Referenzfixtures, Fenstergrenzen/Zeitzonen/Mehrwährungstests, Odoo Aggregate-/Retention-Tests und Regression der Analytics-Oberfläche.
   - Change Review focus: period semantics, Partial-Run-Promotion, Datenminimierung und korrekte Freshnesslabels.

6. **Odoo 15–19 wird durch Transport- und Addon-Matrix unterstützt**
   - Status: version detection and transport routing are implemented for JSON-RPC (15–18) and JSON-2 (19), with fail-closed unknown-version handling. Addon manifests/compatibility and the Odoo 15–19 runtime matrix remain pending; transport support alone is not end-to-end version support.
   - Value: derselbe Dienst kann installierte Odoo-Versionen über denselben internen Vertrag ansprechen, ohne beliebige Versionen ungeprüft zu behaupten.
   - Work: `/web/version`-/Capability-Erkennung und Adapterrouting; bisherige External-RPC-Nutzung für Odoo 15–18, JSON-2 für Odoo 19; Marketing-Core-/Event-Marketing-/Sync-Status-Addons versionskompatibel verpacken; CI-Testcontainer für 15, 16, 17, 18 und 19 dokumentieren.
   - Dependencies: Slices 1–5 stabil; verfügbares Docker/CI und API-fähige Odoo-Edition für Integrationstests.
   - Acceptance: jede Version installiert notwendige Addons und führt denselben Ingestion-/Checkpoint-Vertragstest aus; unbekannte Versionen stoppen fail-closed; API fehlend/planbedingt gesperrt wird vor Sync eindeutig angezeigt.
   - Verification: Odoo-Matrix in CI (Module-Install, Savepoint-/Controllertests), Protokollvertragstests für beide Adapter und Installationsprüfung mit optionalen Modulen abwesend.
   - Change Review focus: echte Versionskompatibilität statt nur Transport, Auth-Schema, RPC-Abkündigung und Addon-Abhängigkeiten.

7. **Dienst ist installierbar, beobachtbar und staging-freigabefähig**
   - Status: reference systemd unit and operator instructions are implemented, with a static contract test. The Windows service-wrapper profile, systemd host verification, secret-manager integration, rollback drill, and staging evidence remain pending.
   - Value: ein Operator kann den Dienst sicher einrichten, prüfen, neu starten, abschalten und eine Wiederherstellung demonstrieren.
   - Work: systemd-Unit mit least-privilege user, Restart/Shutdown/EnvironmentFile-Secret-Referenzen; Windows-Betriebsprofil und erforderlichen Wrapper transparent dokumentieren; Health-/Statusausgabe ohne sensible Daten; per-source disable, Rotation, Rollback- und Staging-Runbook.
   - Dependencies: Slices 1–6; tatsächliche Hosting-/Tarif-/Secret-Manager-Auswahl.
   - Acceptance: Secrets liegen nicht im Repo; Fehlerhafte OIDC/API-/Scope-Konfiguration stoppt fail-closed; deaktivieren/rollback verhindert weitere Provider- und Odoo-Aufrufe; Stagingbeleg zeigt vollständigen Lauf, Recovery, Freshness, PII-Kontrolle und Rotation.
   - Verification: systemd-Konfigurationstest, Prozess-/Signaltests, `pnpm test`, `pnpm typecheck`, `pnpm lint`, Odoo-Matrix und End-to-End-Staging-Smoke. Auf diesem Host bleiben Docker/Odoo-Tests ausdrücklich pending, solange Docker fehlt.
   - Change Review focus: Service-Berechtigungen, Secrets, Restart-Loop, Health-Information, Rollback und Betriebswahrheit.

## Risks and dependencies

- **Odoo Hosting/Tarif:** Custom Addons oder externe API können fehlen. Vor produktiver Bereitstellung muss ein Odoo-Owner die Kombination aus Odoo.sh/self-hosted/Online, Edition und API-Zugang verifizieren.
- **Versionsmatrix-Aufwand:** Die bestehenden Addons deklarieren 19.0; breite Kompatibilität ist nicht mit einem Odoo-Transport allein erreicht. Slice 6 ist ein Release-Gate, kein optionaler Testnachtrag.
- **RPC-End-of-life:** Legacy RPC ist ab 19 veraltet und für 22 zur Entfernung vorgesehen. JSON-2 deckt nur aktuelle Versionen ab; ältere Adapter müssen zeitlich begrenzt und matrixgetestet sein.
- **Mapping/Upsert-Risiko:** Bisherige externe Identität blockiert Aktualisierung. Bestehende Daten brauchen eine migrationssichere versionierte Update-Regel vor dem Poller.
- **Source semantics:** GET-Listen ohne Zeitfilter brauchen bounded vollständige Scans; TicketPAY-Storno und Beträge dürfen nur nach Vertrags-/Fixture-Beleg gemappt werden.
- **Runtime proof:** Lokale Odoo/Docker-Runtime wurde nicht ausgeführt; Odoo 15–19 sowie Service-Manager-Abnahme benötigen CI/Docker/Staging.
- **Dirty worktree:** Änderungen bleiben nach Slice eng begrenzt; keine globalen Formatierungen, Staging oder Commits ohne separate explizite Aufforderung.

## Subagent opportunities

- Keine Delegation während des ersten Kernpfads: Ingestion-Vertrag, Identitätsupdate und Checkpointmodell teilen zentrale Schnittstellen.
- Nach Slice 3 können getrennte read-only Reviews Source-Semantik und Odoo-Versionsthreats prüfen. Erwartete Artefakte sind Befundlisten, keine parallelen Edits; vor Merge ist ein gemeinsamer Integrationsreview nötig.

## Handoff

Next module: `change-review`, because Slice 2 has implementation and static proof, and the checkpoint persistence/permissions/data contract requires independent review. Inspect the scoped diff, evaluate cursor/watermark atomicity, non-sensitive failure metadata, Odoo group enforcement and partial/error recovery; Odoo SavepointCase runtime execution remains pending by user choice.

### Checkpoint

Keystone checkpoint: `implementation` → `change-review`
Completed: Slice 2 checkpoint adapter/model/ACL and regression tests implemented; full TypeScript suite (28 files / 141 tests), workspace typecheck/lint, targeted formatting, Python AST parsing and scoped `git diff --check` passed.
Blocked by: Odoo SavepointCase/runtime execution is intentionally unavailable in this static-only environment; independent review of this data/permission-sensitive work remains required.
Next check: Review the scoped diff for checkpoint atomicity, sensitive-state handling, authorization, and retry semantics; confirm no cursor or watermark advancement on partial pages and preserve the prior last-success marker after errors.
Action: continue now.
Todo tail: Next / upcoming task: `change-review` — inspect Slice 2 checkpoint contract, model, ACL, and tests; record findings and Odoo-runtime limitation.
Prompt: `$keystone:change-review` prüfen und Findings klassifizieren; Odoo-Runtime-Lücke ausdrücklich festhalten.
