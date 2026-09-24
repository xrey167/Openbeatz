# Task Creation: Produktionsreife GET- und TicketPAY-Clients

## Goal

`@openbeatz/get-client` und `@openbeatz/ticketpay-client` sollen vollständige,
typsichere und betriebssichere Server-to-Server-SDKs werden. Beide Clients
bekommen ein konsistentes Komfort- und Sync-Erlebnis; GET-Schreibzugriffe
bleiben dabei klar vom sicheren Standard-Leseclient getrennt.

## Context inspected

- `packages/get-client/src/**`: aktueller GET-Read-Client mit Cursor-Paging,
  Zod-Validierung und ohne Timeout, Abbruch oder Retry.
- `packages/ticketpay-client/src/**`: TicketPAY-Exportclient mit Page-Paging,
  JSON-Validierung und grundlegenden Wiederholungen.
- `packages/integration-core/src/index.ts`: gemeinsame HTTP-, Paging- und
  Fehlerverträge.
- `packages/*-to-odoo/src/workflows/**`: bestehende Sync-Konsumenten.
- Offizielle GET-Project-API-Referenz und TicketPAY Export API, geprüft am
  2026-09-24.

## Requirements inventory

### Critical requirements

- Bestehende Read-APIs bleiben kompatibel.
- Öffentliche Antworten werden vor der Nutzung validiert; unbekannte
  Quellfelder bleiben erhalten, wenn der Anbieter sie liefert.
- Timeout, Abbruch, Retry, `Retry-After` und Fehlerklassifikation sind für
  beide Clients nachvollziehbar und testbar.
- Syncs können sicher seitenweise fortgesetzt werden und melden Fortschritt,
  ohne implizit unbeschränkte Daten im Speicher zu sammeln.
- TicketPAY unterstützt dokumentierte JSON- und CSV-Exporte.
- Alle GET-Mutationen liegen hinter einer separat benannten, explizit
  erzeugten Schreiboberfläche. Sie werden nie automatisch wiederholt.

### Non-functional requirements

- Keine Zugangsdaten, Authorization-Header, Rohdaten oder PII in Fehlern und
  Diagnoseereignissen.
- Keine neue persistente Laufzeitabhängigkeit.
- TypeScript strict und bestehende ESM/CJS-Package-Exports bleiben gültig.
- Jede neue Außenwirkung erhält einen aussagekräftlichen roten und grünen
  Test; die Gesamt-Regression läuft vor Review.

### Good-to-haves

- Komfort-Wrapper für zeitgefilterte TicketPAY-Syncs.
- Präzisere, dokumentierte Domänenmodelle über die bisherige Mindestvalidierung
  hinaus.
- Beispiele für Betriebsdiagnose und CSV-Streaming.

### Stack and architecture context

- Stack: TypeScript, Zod, Vitest, pnpm workspace, tsup.
- Grenzen: `integration-core` stellt nur neutrale Verträge bereit; die beiden
  Client-Pakete besitzen Authentifizierung, Anbieterpfade und API-Fehler.
- Integration: GET Project API mit Bearer-Token; TicketPAY Export API mit
  API-Key im Authorization-Header; Odoo-Workflows sind Konsumenten, keine
  Eigentümer der Quell-HTTP-Details.
- Einschränkung: Kein echter API-Key liegt im Repository vor; Beweise erfolgen
  über vertragsnahe Transporttests, nicht gegen Produktion.

### Unknowns and assumptions

- Unbekannt: Welche GET-Schreibberechtigungen ein Produktivschlüssel trägt.
- Annahme: Alle offiziell dokumentierten GET-Mutationen gehören zur separaten
  Schreiboberfläche, nicht zum Standardclient.
- Annahme: TicketPAY-CSV ist ein Downloadformat; der Client parst CSV nicht
  stillschweigend in teilweise typisierte Objekte.

## Iteration layering

### Iteration 1: kontrollierte Transportbasis

- Outcome: Beide Clients verhalten sich bei Abbruch, Timeout, transienten
  Fehlern und ungültigen Antworten einheitlich und nachweisbar.
- Scope: Request-Optionen, Retry-Policy, Fehlerdetails und rote Tests.
- Deferred: zusätzliche GET-Operationen und CSV.

### Iteration 2: vollständige Read- und Exporterfahrung

- Outcome: Integrationen können GET- und TicketPAY-Daten kontrolliert
  seitenweise lesen, fortsetzen und bei TicketPAY auch als CSV herunterladen.
- Scope: Paging-Fortschritt, Resume, Modelle, CSV und API-Dokumentation.
- Deferred: GET-Mutationen.

### Iteration 3: bewusst getrennte GET-Mutationen

- Outcome: Berechtigte Serverprozesse können dokumentierte GET-Schreibvorgänge
  über klare, validierte und nicht wiederholte Befehle ausführen.
- Scope: Mutation-Factory, Eingabe-/Ausgabegrenzen, Tests, Sicherheitsdocs.
- Deferred: produktive Ausführung ohne separat konfigurierte Schlüssel.

## Vertical slices

1. **Gemeinsame Resilienzverträge bereitstellen**
   - Value: Betreiber können Fehler behandeln und Syncs abbrechen, ohne sich
     auf anbieterspezifische Implementierungsdetails zu stützen.
   - Work: Request-Optionen, Abort, Timeout, Retry-Entscheidung und sichere
     Diagnoseereignisse in `integration-core` und beiden Transporten ergänzen.
   - Dependencies: keine.
   - Acceptance: Ein sicherer GET/Export-Request wird retried; ein Abort wird
     nie retried; fehlende Secrets in Diagnosepayloads sind getestet.
   - Verification: neue fokussierte Vitest-Fälle sowie Typprüfung.
   - Change Review focus: keine Retry-Logik für Mutationen, kein Secret-Leak.

2. **TicketPAY-Export komfortabel und vollständig abrufbar machen**
   - Value: Sync-Jobs können alle dokumentierten Exportressourcen als
     validiertes JSON oder bewusst angefordertes CSV verarbeiten.
   - Work: Options für Paging/Fortschritt/Fortsetzung, CSV-Download und
     Erweiterung der dokumentierten Kernmodelle.
   - Dependencies: Slice 1.
   - Acceptance: JSON-Paging und CSV verwenden identische Filter und den
     Authorization-Header; letzte Seiten werden nicht doppelt abgerufen.
   - Verification: URL-, Retry-, Abort-, CSV- und Paging-Tests.
   - Change Review focus: PII im Orders-Modell und CSV-Speicherverhalten.

3. **GET-Read-Oberfläche vollständig synchronisationsfähig machen**
   - Value: Integrationen erhalten für alle Listenressourcen eine konsistente
     Iteration mit Cursor-Fortsetzung und verlässlicher Validierung.
   - Work: einheitliche Listen-/Iteratorschnittstelle, fehlende read-only
     Komfortzugriffe und vollständige Weitergabe von Requestoptionen.
   - Dependencies: Slice 1.
   - Acceptance: Cursor, Filter und Abbruch bleiben über jede Folgeseite
     erhalten; bisherige Aufrufe bleiben lauffähig.
   - Verification: Cursor-/Filter-/Abort-Regressionstests und Package-Build.
   - Change Review focus: Backwards Compatibility der öffentlichen Exporte.

4. **GET-Mutationsclient sicher abgrenzen**
   - Value: Entwickler:innen erkennen schon beim Erzeugen des Clients, dass
     sie eine schreibende Berechtigung einsetzen.
   - Work: `GetMutationClient`/Factory, separate Exporte, strikt validierte
     Request-Verträge, Content-Type, Korrelation und einheitliche Leerkörper-
     Antworten einführen.
   - Dependencies: Slice 1 und 3.
   - Acceptance: `createGetClient` bleibt read-only; Mutation ist nur über die
     eigene Factory erreichbar und wird für 408/429/5xx nicht automatisch
     wiederholt.
   - Verification: Importsurface- und Transporttests.
   - Change Review focus: Trennung von Read/Write und idempotenzkritische
     HTTP-Methoden.

5. **Dokumentierte GET-Konfigurationsmutationen liefern**
   - Value: Berechtigte Backends können Sites, Areas, Fields, Produkte,
     Varianten und Tag-Blacklists mit Eingabevalidierung verwalten.
   - Work: Ressourcengruppen, Modelle, Pfade und Tests entsprechend der
     offiziellen GET-Verträge ergänzen.
   - Dependencies: Slice 4.
   - Acceptance: Jeder Befehl validiert Eingaben, URL-Kodierung und Methode;
     keine Mutation wird stillschweigend wiederholt.
   - Verification: vertragsnahe Fake-Transporttests je Gruppe.
   - Change Review focus: DELETE-Pfade, Pflichtfelder, Rückwärtskompatibilität.

6. **Finanz- und Tag-Mutationen bewusst und prüfbar liefern**
   - Value: Berechtigte Integrationen können Tickets upserten, Rückerstattungen
     anfordern sowie Tag-Payouts und -Änderungen kontrolliert ausführen.
   - Work: getrennte Befehle samt spezifischen Eingabeschemas, eindeutiger
     Referenzen und nicht wiederholter Transportausführung.
   - Dependencies: Slice 4.
   - Acceptance: Finanz- und Chip-bezogene Aufrufe tragen keine versteckte
     Retry- oder Batch-Semantik und verlangen die dokumentierten Schlüssel.
   - Verification: Method-/Body-/Fehler-/No-Retry-Tests.
   - Change Review focus: irreversible Wirkung, Referenz- und PII-Felder.

7. **Dokumentation, Regression und Review-Paket abschließen**
   - Value: Konsumenten können die sicheren Oberflächen korrekt einsetzen und
     Reviewer erhalten ausführbare Belege.
   - Work: READMEs, Beispiele, Changelog und vollständige Build-/Test-Checks.
   - Dependencies: Slices 1–6.
   - Acceptance: Package-Exports, Typecheck, fokussierte und komplette Tests
     sind grün; Docs unterscheiden Read- und Write-Schlüssel klar.
   - Verification: `pnpm test`, `pnpm typecheck`, `pnpm lint` und
     `pnpm check:package-exports`.
   - Change Review focus: Public API, Secretsicherheit und Dokumentationswahrheit.

## Risks and dependencies

- GET-Write-Endpoints können Finanz- oder Zutrittszustände verändern. Minderung:
  separate Factory, keine automatischen Wiederholungen, strikte Tests.
- Anbieterantworten können trotz Dokumentation unvollständige oder leere Bodies
  liefern. Minderung: explizite Validierung und getestete Leerkörper-Semantik.
- Keine produktiven Zugangsdaten: Vertragstests beweisen SDK-Verhalten, aber
  nicht Schlüsselberechtigungen oder Anbieterverfügbarkeit.
- Gemeinsame Verträge dürfen andere Integrationsclients nicht brechen.
  Minderung: additive Optionen und vollständige Workspace-Regression.

## Subagent opportunities

- Keine parallele Umsetzung vorgesehen: Transport- und öffentliche
  TypeScript-Verträge überschneiden sich stark und sollen in einem Diff
  konsistent bleiben.

## Handoff

Next module: `implementation`, weil der Nutzer die vollständige Umsetzung
ausdrücklich freigegeben hat und die Slices nun sequenziert sind.

### Checkpoint

Keystone checkpoint: task-creation -> implementation
Completed: Repository- und API-Kontext geprüft; sieben vertikale Slices mit
Akzeptanz- und Prüfbedingungen festgelegt.
Blocked by: none.
Next check: Implementation-Isolation-Gate sowie ein roter Test für den ersten
Resilienzvertrag.
Action: continue now.
Todo tail: Next / upcoming task: Implementierung von Slice 1 beginnen.
