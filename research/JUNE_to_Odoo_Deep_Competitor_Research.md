# JUNE zu Odoo Deep Competitor Research

**Stand:** 23. September 2026  
**Adressaten:** OpenBeatz Geschäftsführung, Marketing, Operations und Umsetzungsteam  
**Gegenstand:** Ablösung von JUNE / JuneApp als Data- und Marketing-Plattform durch Odoo 19 Enterprise auf Odoo.sh oder einer eigenen Instanz.

## Entscheidung in einem Satz

Odoo ist eine tragfähige Ablöseplattform, wenn es als **kanonische Quelle für Kontakte, Organisationen, Consent, Event-, Ticket- und Kommunikationsdaten** betrieben wird und OpenBeatz drei gezielte Erweiterungsbereiche einplant: ein belastbares Identity-/Consent-Fundament, vollständige GET-/TicketPAY-Ereignisintegration und eine produktionsreife Versand- und Rückkanalstrecke.

JUNE sollte nach dem Cutover **kein paralleler Kontakt-Master** mehr sein. Odoo-Standard deckt den operativen Marketing- und Eventkern bereits ab. JUNE-spezifische Features wie frei beschreibbare Datenbanken, Conditional Multi-Step Forms, WhatsApp-Flows und RFM benötigen dagegen teilweise eigene Umsetzung. Diese Features sind bewusst P2, bis ein JUNE-Inventar ihre tatsächliche Nutzung und ihren Mehrwert bestätigt.

## Evidenz und Grenzen

Diese Analyse kombiniert offizielle Produktdokumentation mit einer Leseanalyse des OpenBeatz-Repositories. Dort existieren bereits klar abgegrenzte TypeScript-Clients für GET, TicketPAY und Odoo sowie Workflow-Pakete für GET- und TicketPAY-Synchronisation.

Ohne Export oder Zugang zur konkreten JUNE-Instanz kann nicht belastbar festgestellt werden, welche Features aktiv genutzt werden, welche Consent-Nachweise vorhanden sind oder welche konkreten Fehler immer wieder auftreten. JUNE-Funktionen werden daher als **öffentlich dokumentierte Produktparität** bewertet. Das JUNE-Inventar ist ein verbindliches Discovery-Gate vor der finalen Aufwandsschätzung.

### Klassifikationen

| Klasse | Bedeutung | Lieferform |
|---|---|---|
| **Odoo-Standard** | In Odoo vorhanden und fachlich ausreichend. | App aktivieren, konfigurieren und abnehmen. |
| **Konfiguration/Studio** | Ohne eigenes Addon erreichbar, aber modell- oder regelabhängig. | Felder, Views, Automatisierungen, Templates und Rollen konfigurieren. |
| **Integration** | Externes System oder Versanddienst muss angebunden werden. | Adapter, Mapping, Webhook/Poller, Monitoring und Reconciliation. |
| **Eigenentwicklung** | Fachlogik oder UX fehlt in Odoo-Standard. | Eigenes Odoo-Addon oder isolierter Integrationsdienst mit Tests. |
| **Nicht übernehmen** | Kein belegter Nutzen oder unvertretbare Betriebsverantwortung. | Archivieren oder durch einen Standardprozess ersetzen. |

## OpenBeatz-Ausgangslage

Die vorhandenen Quellclients können wesentlich mehr Daten liefern, als die heute implementierten Sync-Workflows nach Odoo abbilden:

| Quelle | Bereits erkennbare Daten | Heutige Lücke für Marketing |
|---|---|---|
| **GET** | Projekte, Firmen, Produkte, Tickets, Transaktionen, Bereiche und Zahlungsbelege | Der aktuelle Workflow ordnet ein GET-Projekt im Kern nur einem Odoo-Partner zu. Ticket-, Transaktions- und Ereigniskontext fehlt. |
| **TicketPAY** | Shops, Events, Produkte, Bestellungen, Zahlungen, Tickets, Stornos, Gebühren, Kampagnen und Mitarbeitende | Der aktuelle Workflow legt für eine Bestellung im Kern einen Partner an bzw. aktualisiert ihn. Event, Kauf, Storno, Produkt und Consent sind nicht fachlich modelliert. |
| **Odoo-Adapter** | Kontakte, Produkte, Projekte, Aufgaben, analytische Konten, Budgets, Budgetzeilen und Eingangsrechnungen | Eine solide technische Basis, aber kein kanonisches Profil-, Consent-, Identity- oder Event-Engagement-Modell. |

**Folgerung:** Der Wechsel darf nicht nur `JUNE -> Odoo Email Marketing` heißen. Er muss die Quellereignisse auf ein überprüfbares Profil- und Consent-Modell führen. Erst dann sind dynamische Zielgruppen, Event-Journeys und Umsatzattribution vertrauenswürdig.

## Capability-Matrix

| Fähigkeit | JUNE-Verhalten | Odoo-Deckung | Zielumsetzung für OpenBeatz | Entscheidung |
|---|---|---|---|---|
| Kontakt-Datenbank und Custom Fields | Frei modellierbare Datenbanken, Listenfelder, Unique Key und API.[S1] | Teilweise Standard | `res.partner` als kanonischer Kontakt. Wenige klar definierte Fachattribute statt eines zweiten generischen Marketing-Masters. | P0 Eigenentwicklung für Profil-Erweiterung und fachliche Schlüssel. |
| Öffentliche Daten-API | Öffentliche Create/Update-Operationen und kontrolliertes Read je Datenbank.[S1] | Eigenentwicklung | Eine versionierte OpenBeatz-API vor Odoo; keine unbeschränkte generische Schreib-API auf Odoo-Modelle. | P0 API-Adapter, Authentisierung, Rate Limits und Audit. |
| Identität und Stitching | Multichannel-Datensätze können E-Mail und Telefonnummer zusammenführen.[S6] | Eigenentwicklung | Deterministische Match-Regeln, Kandidaten-Queue, manuelle Freigabe und Merge-Audit. | P0 Identity Registry und Dedupe-Workflow. |
| Consent und Abmeldung | Subscription-Status wird datenbankbezogen gepflegt.[S7] | Konfiguration plus Eigenentwicklung | Odoo Unsubscribe verwenden; Consent-Herkunft, Zweck, Textversion und Nachweis als Ledger ergänzen. | P0 Consent-Ledger und Migrationsregeln. |
| Dynamische Segmente | Regelbasierte, laufend aktualisierte Segmente.[S5] | Konfiguration plus Integration | Odoo Domains/Mailing-Zielgruppen; Ticket- und Eventkennzahlen als berechnete Felder bereitstellen. | P1 Segmentkatalog und Event-Scoring-Felder. |
| Newsletter und E-Mail-Kampagnen | Listen, Segmente, Vorlagen, A/B-Tests und automatisierte Kampagnen.[S4] | Odoo-Standard | Email Marketing für Templates, Versand, Abmeldung und Link Tracking. | P1 Konfiguration und Kampagnenmigration. |
| A/B-Tests | Zwei Varianten innerhalb des Kampagnenprozesses.[S4] | In Sandbox validieren | Gegen eine repräsentative JUNE-Kampagne testen; kein Custom Build vor einem bestätigten Gap. | P1, nur bei aktiver Nutzung. |
| Journey-Automation | Workflow Builder auf CRM-Daten und Triggern.[S2] | Konfiguration plus Integration | Marketing Automation und Studio; externe Ereignisse werden zuerst idempotent als Odoo-Ereignisse gespeichert. | P1 Trigger-Katalog und Server Actions. |
| E-Mail-Antworten und Bounces | IMAP-Inbox für Antworten sowie Soft-/Hard-Bounces.[S1] | Konfiguration plus Eigenentwicklung | Mail-Gateway und Bounce-Status nutzen; Suppression, Quelle, Zustellstatus und Folgeaktion nachvollziehbar zurückführen. | P0 Versand-Run-Log und Fehler-Monitoring. |
| Basic Forms | Datenbankgebundene Formulare.[S1] | Odoo-Standard | Odoo Website Forms können CRM-, Kontakt-, Task- und andere Records erzeugen.[S9] | P1 Templates, Feldmapping, Anti-Abuse und Datenschutztexte. |
| Conditional Multi-Step Embedded Forms | Mehrschritt, Conditional Logic, Prefill, Hidden Fields und Snippet-Einbettung.[S3] | Eigenentwicklung | Eigenes Web-Form-Addon auf kanonisches Profil und Consent-Modell. | P2, nur für bestätigte aktive Forms. |
| Landingpages | Editor und direkte Form-Einbindung.[S3] | Odoo-Standard | Odoo Website/Landingpages, wiederverwendbare Marken- und Kampagnenvorlagen. | P1 Publishing-Prozess. |
| WhatsApp Templates und Inbox | Meta-Integration, Templates, Kampagnen, segmentierbare Inbox und Interaktions-Trigger.[S6] | Odoo-Standard Enterprise plus Konfiguration | Odoo WhatsApp mit Meta Business API, genehmigten Templates und dynamischen Variablen.[S11] | P1 WABA, Nummern, Rollen und Template-Governance. |
| WhatsApp Form- und Journey-UX | Mehrstufige Forms und dynamischer Content in WhatsApp.[S3] | Eigenentwicklung | Webhook-basierter Conversation-Orchestrator oder spezialisierter Provider; Ereignisse nach Odoo zurückschreiben. | P2, nur bei belegtem Conversion-Mehrwert. |
| Events, Tickets und Kommunikation | JUNE ist datenbankgetrieben; operative Ticketdaten liegen extern. | Odoo-Standard plus Integration | Odoo Events für Registrierungen, Tickets, Fragen und Event-Kommunikation.[S8] GET/TicketPAY bleiben für extern erzeugte Daten maßgeblich. | P0/P1 Event- und Ticketmapping. |
| Ticketbasierte Trigger | Datenänderungen und Aktivitäten können Aktionen auslösen.[S2] | Integration plus Konfiguration | Kauf, Storno, Check-in, Eventstart/-ende, Produkt und Umsatz als Geschäftsergebnis modellieren. | P1 Event Inbox und Trigger Registry. |
| RFM-Analyse | Native RFM-Automation nach Recency, Frequency, Monetary.[S12] | Eigenentwicklung | Geplanter, versionierter Score-Job aus Bestellungen/Transaktionen, erklärbare Zeitfenster und Segment-Tags. | P2 Scoring-Modul. |
| Link Tracking und Kampagnenreporting | Kampagnen- und Datenaktivitäten.[S4] | Odoo-Standard plus Integration | Odoo Link Tracker und Marketingberichte.[S13] Umsatzattribution durch Ticket-/Bestellereignisse ergänzen. | P1 Reporting-Modell und Dashboard. |
| Zustellbarkeit und Versand | Mail-Verarbeitung und Bounce-Daten.[S1] | Konfiguration plus externer Dienst | Dedizierter SMTP/ESP, SPF, DKIM, DMARC, Bounce-Domain, Suppression, Limits und Alarmierung. | P0 Betriebs- und Abnahmekonzept. |
| DSGVO-Auskunft und Löschung | JUNE wirbt mit DSGVO-konformer Datenhaltung.[S5] | Konfiguration plus Eigenentwicklung | Retention, Auskunftsexport, Löschprüfung und Consent-Nachweis über alle Quellen. | P0 Datenschutzkonzept; keine pauschale Löschung von Finanzbelegen. |

## Zielarchitektur

```text
GET ───────────┐
               ├─> OpenBeatz Integration Core ─> Odoo Addons ─> Odoo Standard Apps
TicketPAY ─────┘       validate/map/audit          profile/      CRM, Events, Email,
                                                     consent/      Automation, Website,
                                                     identity/     WhatsApp, Dashboards
                                                     events
                                                          │
                                            Versanddienst, Meta, Bounce/Reply Webhooks
```

### Kanonische Verantwortlichkeiten

| Schicht | Verantwortung | Konkrete Umsetzung |
|---|---|---|
| Quellsysteme | GET und TicketPAY bleiben autoritativ für dort entstandene Projekte, Events, Tickets, Bestellungen und Transaktionen. | Delta-Abruf oder Webhook mit Quellzeit, Cursor und Rohreferenz. |
| Integration Core | Validierung, Normalisierung, Idempotenz und Fehlerisolation. | Bestehende TypeScript-Packages um Event-Mapper, Outbox/Inbox und Audit erweitern. |
| OpenBeatz-Odoo-Addons | Kanonisches Profil, Consent, externe IDs, Engagement-Historie und Sync-Status. | Addons `openbeatz_marketing_core` und `openbeatz_event_marketing`. |
| Odoo-Standard | CRM, Events, Email Marketing, Marketing Automation, Website, WhatsApp, Documents und Dashboards. | Installations-/Konfigurationsprofil; keine Kopie nativer Odoo-Funktionen. |
| Versand und Betrieb | Zustellbarkeit, Bounces, Rate Limits, Datenschutz, Monitoring und Incident-Prozess. | Managed SMTP/ESP, DNS, Webhooks, Dashboard und Runbook. |

### P0-Datenmodell

- **Kanonisches Profil:** Person und Organisation in `res.partner`, ergänzt nur um klar definierte Marketingattribute. `mailing.contact` darf nicht zum zweiten Master werden.
- **External Identity:** Quelle, Entitätstyp, externe ID, Odoo-Zielmodell/-ID, Version/Hash, angelegt/aktualisiert. Unique Constraints verhindern doppelte Bindungen.
- **Consent Ledger:** Kanal, Zweck, Status, Herkunft, Rechtsgrundlage, Textversion, Zeitpunkt, Nachweis und Widerruf. Der sendefähige Status wird aus dem Ledger abgeleitet.
- **Event Engagement:** Referenzierbare Ereignisse für Kauf, Storno, Check-in, Eventstart, Produkt, Umsatz, Quelle und Zeitpunkt. Rohpayloads werden nur befristet und zugriffsgeschützt gespeichert.
- **Sync Run und Dead Letter Queue:** Korrelation, Eingang, Mapping-Ergebnis, Wiederholungen, finaler Fehler und manuelle Auflösung. Jede Änderung ist auditierbar.

## Priorisierter Delivery-Backlog

| Prio | Epos | Lieferumfang | Abnahme |
|---|---|---|---|
| P0 | Kanonische Identität und Dedupe | Identity Registry, Match-Regeln, Review Queue, Unique Constraints und Merge-Audit. | Wiederholte Verarbeitung erzeugt keine Duplikate; jede Zusammenführung ist rückverfolgbar. |
| P0 | Consent und Kommunikationserlaubnis | Ledger, Importregeln, Zweck-/Kanal-Matrix, Unsubscribe und Suppression-Synchronisation. | Versand nur bei nachweisbarer Berechtigung je Kanal und Zweck. |
| P0 | GET- und TicketPAY-Eventdaten | Mapping für Events, Tickets, Bestellungen, Stornos, Transaktionen und Quell-IDs; idempotente Verarbeitung. | Replayed Payloads erzeugen keine doppelten Odoo-Datensätze; Fehler landen in der DLQ. |
| P0 | Versandbetrieb | SMTP/ESP, SPF/DKIM/DMARC, Return Path, Bounce-Webhooks, Raten und Alarmierung. | Testversand besteht Authentifizierungs-, Bounce- und Reply-Roundtrip. |
| P1 | Segmente und Kampagnen | Segmentkatalog, Vorlagen, Rollen, Freigabe und UTM-Konvention. | Marketing kann drei repräsentative JUNE-Kampagnen ohne Engineering nachbauen. |
| P1 | Event Marketing | Odoo Events mit Ticketdaten verknüpfen; Trigger für Kauf, Storno, Check-in und Zeitpunkt. | Testkontakt durchläuft Event, Segment, E-Mail/WhatsApp, Tracking und Report. |
| P1 | Forms und Reporting | Standard Website Forms, Datenschutztexte, Kampagnen-Dashboards und Umsatzattribution. | Lead, Consent und Kampagnenquelle sind ohne Nachpflege auswertbar. |
| P2 | Forms-Parität | Conditional Multi-Step, Prefill, Hidden Fields, Embed-SDK und Mehrsprachigkeit. | Nur bei aktivem JUNE-Form-Inventar; E2E mit Consent- und Anti-Abuse-Tests. |
| P2 | WhatsApp Journeys | Interaktive Conversation-State-Machine, Meta-Webhooks, Fallback und Human Handover. | Jeder State, jedes Opt-in und jeder Fehler ist im Odoo-Profil sichtbar und auditierbar. |
| P2 | RFM und Spezialanalytik | Versionierter RFM-Job, Score-Erklärung, Grenzen und Segmentexport. | Score ist aus Testbestellungen reproduzierbar und gegen Rohdaten erklärbar. |

## Inventory-Gate vor der finalen Schätzung

| Bereich | Verbindlich zu erfassen |
|---|---|
| Daten | Alle JUNE-Datenbanken, Felder, Unique Keys, Datensatzanzahlen, Aktualisierungszeitpunkte, API-Tokens, Importquellen. |
| Identität | E-Mail, Mobilnummer, externe IDs, Match-Regeln, Dubletten, bekannte Fehlzusammenführungen. |
| Consent | Opt-in-Herkunft, Zwecke, Texte, DOI-Nachweise, Widerrufe, manuelle Korrekturen und Sperrlisten. |
| Marketing | Kampagnen, Templates, Segmente, A/B-Tests, Zustell-/Bounce-Kennzahlen und UTM-Regeln. |
| Automationen | Trigger, Bedingungen, Waits, Aktionen, Cronjobs, Webhooks, Fehler und Eigentümer. |
| Forms/Landingpages | URLs, Einbettung, Feldlogik, Prefill/Hidden Fields, Sprachen, Conversion und Consent-Text. |
| WhatsApp | WABA, Nummern, Template-Status, Flows, Opt-ins, Interaktionen, Abrechnung und Verantwortliche. |
| Wiederkehrende Probleme | Fehlerbeschreibung, Auswirkung, Häufigkeit, Beweis, Workaround, Sollverhalten und Priorität. |

## Stufenweise Migration

1. **Discovery und Datenprofilierung:** JUNE-Exporte versionieren, Daten zählen, Consent-Lücken markieren, Dublettenrate messen und Testfälle aus realen Problemen ableiten.
2. **P0-Fundament:** Odoo-Addons, Quellenmapping, Consent, Versanddomain und Monitoring in Staging abnehmen. Vor dem Zustellbarkeits-Gate keine produktive Marketing-Sendung.
3. **Kontrollierter Parallelbetrieb:** Nur ausgewählte, dokumentierte Kampagnen über Odoo senden. JUNE bleibt für noch nicht migrierte Abläufe lesbar; es darf keine beidseitige Kontaktpflege geben.
4. **Wellenmigration:** Erst Standard-Newsletter und Eventkommunikation, dann Segmente/Automationen, zuletzt P2-Spezialfunktionen. Jede Welle benötigt Daten- und Business-Acceptance.
5. **Cutover und Archiv:** JUNE-Schreibzugriff sperren, finales Delta migrieren, Versandrechte auf Odoo beschränken, Exporte und Auditnachweise aufbewahren. Ein Rückfall ist ein kontrollierter Versandstopp bzw. der Wechsel auf den letzten validierten Versandweg - keine Rücksynchronisation zweier Master.

## Abnahme und Betriebsrisiken

| Test | Szenario | Abnahme |
|---|---|---|
| T1 Idempotenz | Dieselbe GET-/TicketPAY-Payload dreimal verarbeiten. | Ein Profil und ein fachlicher Datensatz; Audit pro Eingang, keine Dubletten. |
| T2 Identität | Gleiche E-Mail, neue Telefonnummer; Konfliktfall; manuelle Review. | Nur sichere Matches automatisch, alle übrigen Fälle in Queue und erklärbar. |
| T3 Consent | Import, DOI, Abmeldung, neue Bestellung und manuelle Sperre. | Keine Sendung gegen Ledger-Status; Herkunft und Zeitpunkt exportierbar. |
| T4 Event Journey | Kauf, Storno und Check-in auslösen. | Segment und erlaubte Kommunikation ändern sich ohne manuelle Korrektur. |
| T5 Zustellbarkeit | Gültige Adresse, Soft-/Hard-Bounce, Antwort und Provider-Timeout. | Status, Suppression, Inbox-Routing, Retry und Alarm werden protokolliert. |
| T6 Reporting | Kampagnen-URL klicken und Ticket kaufen. | Kampagne, Quelle, Kontakt und Umsatzattribution sind mit Grenzen nachvollziehbar. |
| T7 Datenschutz | Auskunfts- und Löschanfrage über einen Quellsystemkontakt. | Export vollständig; Löschung respektiert Aufbewahrung und dokumentiert Ausnahmen. |

Wesentliche Leitplanken:

- Neue Versandinfrastruktur mit niedrigen, kontrollierten Volumina betreiben; keine unkontrollierte Vollmigration in den Versand.
- Kontakte ohne belastbaren Consent-Nachweis nicht stillschweigend in Marketingkampagnen übernehmen. Sie benötigen eine separate Re-Permission-Entscheidung.
- WhatsApp hängt an Meta-Template-Approval, WABA-Betrieb und Kanalgebühren. Interaktive JUNE-Parität ist ausdrücklich kein P0-Kriterium.
- Keine freien JSON-Profile als Ersatz für fachliche Modelle. Jede Erweiterung braucht Eigentümer, Zweck, Zugriffskonzept und Retention.
- JUNE und Odoo dürfen zu keinem Zeitpunkt gleichzeitig Kontakt-Master sein.

## Quellen

- **S1 - JUNE Data Platform:** [Funktionen und Steuerung einzelner Datenbanken](https://knowledge.juneapp.com/de/articles/13560475-funktionen-und-steuerung-einzelner-datenbanken) - Datenbanken, Felder, API, öffentliche Zugriffsregeln sowie IMAP/Bounces.
- **S2 - JUNE Automation:** [Automation](https://knowledge.juneapp.com/de/collections/18193614-automation) - Workflow Builder, Trigger, Journeys und RFM als dokumentierte Automationsbereiche.
- **S3 - JUNE Forms:** [JUNE Forms](https://knowledge.juneapp.com/de/articles/14046407-june-forms-profi-formulare-fur-landingpages-und-whatsapp-flows) - Mehrschritt-Forms, Conditional Logic, Prefill, Hidden Fields, Einbettung und WhatsApp-Veröffentlichung.
- **S4 - JUNE E-Mail-Kampagnen:** [E-Mail-Kampagnen](https://knowledge.juneapp.com/de/articles/6911669-e-mail-kampagnen) - Segmente, Pre-Actions, A/B-Tests und Vorlagen.
- **S5 - JUNE Einführung:** [Einführung](https://knowledge.juneapp.com/de/articles/6884672-einfuhrung) - Data Platform, dynamische Listen und Modulübersicht.
- **S6 - JUNE WhatsApp:** [WhatsApp Modul](https://knowledge.juneapp.com/de/articles/12973849-whatsapp-modul) - WABA, Multichannel-Datenbank, Kampagnen und Interaktions-Trigger.
- **S7 - JUNE Subscription:** [Kontakte auf Subscribed setzen](https://knowledge.juneapp.com/de/articles/15799985-kontakte-in-der-datenbank-manuell-auf-subscribed-setzen) - Subscription- und Segmentlogik.
- **S8 - Odoo Events:** [Create events](https://www.odoo.com/documentation/19.0/applications/marketing/events/event_setup/create_events.html) - Events, Tickets, Registrierungen, Kommunikation, Fragen und Eventseite.
- **S9 - Odoo Website Forms:** [Forms](https://www.odoo.com/documentation/19.0/applications/websites/website/web_design/building_blocks/forms.html) - Standard-Form-Aktionen für CRM, Kontakt, Projekt und weitere Modelle.
- **S10 - Odoo Studio:** [Automation rules](https://www.odoo.com/documentation/19.0/applications/studio/automated_actions.html) - Ereignis-, Zeit- und externe Trigger sowie E-Mail, SMS und WhatsApp-Aktionen.
- **S11 - Odoo WhatsApp:** [WhatsApp](https://www.odoo.com/documentation/19.0/applications/productivity/whatsapp.html) - Enterprise-Scope, Meta API, Templates, Variablen und Inbox.
- **S12 - JUNE RFM:** [RFM Analysis](https://knowledge.juneapp.com/en/articles/7931657-rfm-analysis) - Recency, Frequency, Monetary als JUNE-Automation.
- **S13 - Odoo Link Tracker:** [Link tracker](https://www.odoo.com/documentation/19.0/nl/applications/websites/website/reporting/link_tracker.html) - Kampagnenzuordnung und Klicktracking.

## Nächste Entscheidung

Discovery mit JUNE-Export und Zugang zu einem nicht produktiven Odoo-19-Staging freigeben. Erst nach dem Inventory kann die Matrix mit tatsächlich genutzten Features, konkreten Aufwänden, Eigentümern und einer verbindlichen Migrationsreihenfolge finalisiert werden.
