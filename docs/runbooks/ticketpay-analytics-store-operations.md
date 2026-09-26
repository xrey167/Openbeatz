# TicketPAY Analytics Store — Betriebs-Runbook

Dieses Runbook gilt für die eigenständige TicketPAY-Analytics-Datenbank. Es
verbindet weder Odoo noch GET mit dem Store und ersetzt keine Buchhaltung oder
Zahlungsabwicklung.

## Vor der ersten Inbetriebnahme

1. PostgreSQL 16 mit einem persistenten, verschlüsselten Volume bereitstellen.
2. Als Cluster-Administrator `infra/analytics/bootstrap-roles.sql` mit dem
   expliziten Parameter `analytics_migration_owner` ausführen. Der Owner erhält
   ausschließlich für den journalisierten Funktions-Owner-Wechsel die
   Mitgliedschaft in `analytics_locator_guard`; Runtime-Logins erhalten diese
   Mitgliedschaft nie. Die Login-Rollen für Writer, Reader, Admin-API und
   Live-Proxy werden danach getrennt angelegt und jeweils nur ihrer
   gleichnamigen Gruppenrolle zugeordnet.
3. Die Migrationen ausschließlich über die dedizierte Datenbank-Owner-Verbindung
   `ANALYTICS_MIGRATIONS_DATABASE_URL` anwenden, niemals über Writer, Reader,
   Admin-API oder Live-Proxy. Jede Anwendung setzt `app.tenant_key`
   transaktional; eine Verbindung ohne Tenant-Kontext darf keine Geschäftszeilen
   lesen oder schreiben.
4. Nach der Rollen- und Migrationsinstallation auf der dedizierten Datenbank
   `infra/analytics/harden-database-access.sql` mit dem Owner ausführen und
   für jeden Prozess genau eine neue Login-Rolle über
   `infra/analytics/provision-application-login.sql` anlegen. Das Skript fragt
   das Passwort geschützt ab und erlaubt `analytics_writer`,
   `analytics_reader`, `analytics_admin_api` sowie nach dokumentierter
   Freigabe `analytics_live_proxy`. Für den Live-Proxy ist zusätzlich dieselbe
   nicht geheime Approval-Reference wie beim Feature-Flag Pflicht; Owner-Rechte,
   zweite Gruppenmitgliedschaften, `DELETE` und `BYPASSRLS` sind verboten.
5. Deployment-Secrets ausschließlich im Secret-Store hinterlegen: Datenbank-URLs,
   TicketPAY-Credential, HMAC-Secret, AES-GCM-Locator-Key und Mail-Transport.
   Sie gehören weder in `.env`-Dateien im Repository noch in Logs.
6. Einen begrenzten Sync mit einem Testtenant durchführen und die Views
   `analytics.v_ticketpay_sync_health` und `analytics.v_ticketpay_event_overview`
   prüfen. Ein `partial`- oder `cap_suspected`-Zyklus ist kein vollständiger Import.

## Sync und Reconciliation

- Der Analytics-Sync ist alleiniger Owner von Lease, Fence und Cursor. Der
  bestehende Odoo-`source-sync-service` wird nicht gestartet, um dieselben Daten
  parallel zu schreiben.
- Alle sichtbaren TicketPAY-Events werden entdeckt. `sold_articles` und
  `employees` bleiben bis zu einem validierten Providervertrag importgesperrt.
- Bei Pagination-Caps, verlorener Lease oder Fehlern bleibt ein Zyklus
  `partial`, `cap_suspected` oder `failed`; Leser sehen nur publizierte Daten.
- Die Event- und Health-Views zeigen die tatsächliche letzte Cycle-Phase,
  deklarierte/entdeckte Event-Anzahlen, Check-ins, Shop-Anzeige und den letzten
  veröffentlichten Zeitpunkt. Ein laufender, fehlgeschlagener oder begrenzter
  neuer Cycle darf deshalb nicht als vollständige oder frische Datenlage
  interpretiert werden.
- Finanzberichte zeigen Providerbeobachtung und manuelle Gegenwerte getrennt.
  Eine mehrtägige Reconciliation verwendet ausschließlich die serverseitig
  aggregierte, veröffentlichte TicketPAY-Beobachtung für exakt ihren Zeitraum;
  ein ohne beobachteten Quellwert eingereichter Gegenwert bleibt
  `awaiting_reconciliation` und wird nicht fälschlich als `reconciled` abgelegt.
  Der Status `reconciled` darf erst nach Evidenzreferenz und fachlicher
  Freigabe gesetzt werden. Dies erzeugt keine Buchung und keine Zahlung.
- Selbstregistrierung erzeugt ausschließlich die Rolle `reader`. Die Rollen
  `finance` und `system` werden nur durch einen versionierten, auditierten
  Betriebsprozess vergeben; es gibt absichtlich keinen öffentlichen
  Rollenverwaltungs-Endpunkt. Nur diese beiden Rollen dürfen eine neue,
  unveränderliche Finance-Reconciliation-Revision anlegen.

## Tenant-Grenze in V1

V1 wird pro Tenant mit einer dedizierten Analytics-Datenbank und getrennten
Writer-, Reader-, Admin-API- und Live-Proxy-Logins betrieben. Der
transaktionale Wert `app.tenant_key` ist dabei ein kontrollierter
Anwendungskontext, keine Berechtigung für ein gemeinsam genutztes
Multi-Tenant-Login. Ein Runtime-Login darf nie für einen zweiten Tenant
wiederverwendet werden. Shared-Multi-Tenant-Betrieb ist erst nach einer
session-user-gebundenen Tenant-Policy und PostgreSQL-Rollentests zulässig.

## Live-Details: Hochrisiko-Gate

`LIVE_RAW_DETAILS_ENABLED` ist beim Deployment standardmäßig `false`. Ein Wert
`true` wird nur akzeptiert, wenn die dedizierte Live-Proxy-Verbindung,
TicketPAY-Credential, HMAC-Secret, ein korrekt kodierter AES-256-GCM-Locator-Key
mit Version **und** `LIVE_RAW_DETAILS_APPROVAL_REFERENCE` vorhanden sind. Die
Proxy-Verbindung muss ein separates Login nutzen, das ausschließlich
`analytics_live_proxy` setzen kann; sie darf nicht das Admin-API-Login
wiederverwenden. Der Wert der Approval-Reference ist nicht geheim, muss aber
auf den vollständigen, prüfbaren Freigabevorgang zeigen.

Der Sync verschlüsselt die Locator mit `ANALYTICS_SOURCE_LOCATOR_KEY` und
`ANALYTICS_SOURCE_LOCATOR_KEY_VERSION`. Der Live-Proxy muss dazu exakt denselben
aktiven AES-256-Key und dieselbe Version über `ANALYTICS_LIVE_LOCATOR_KEY` und
`ANALYTICS_LIVE_LOCATOR_KEY_VERSION` erhalten. Bei einer Rotation werden die
Werte gemeinsam gewechselt; ein vorheriger Live-Key darf nur für die
dokumentierte Entschlüsselungsüberlappung konfiguriert bleiben.

Vor der Aktivierung sind schriftlich erforderlich und unter dieser Referenz zu
belegen:

- Freigabe der Datenverantwortung und Datenschutzbewertung,
- Freigabe durch Fraud-/Betriebsverantwortung,
- Bestätigung, dass alle registrierten Passwortkonten die Rohwerte sehen dürfen,
- ein getesteter Audit- und Incident-Prozess.

Der Proxy ist auf `orders`, `transactions`, `tickets`, `cancellations`,
`vouchers`, `donations` und `fees` beschränkt. Er darf nur einen bereits
publizierten, event- und tenant-gebundenen AES-GCM-Source-Locator über die
Security-Definer-Resolverfunktion auflösen. Er darf weder Provider-Payloads
noch entschlüsselte IDs protokollieren oder cachen; Antworten tragen
`Cache-Control: no-store`. Jeder Abruf wird mit Konto, Ressource, Ziel-HMAC,
Ergebnis, Zeit und Korrelation ohne Payload auditiert.

## Konten, Secrets und Backups

- Registrierung bleibt offen, aber E-Mail-Verifikation ist vor Login erforderlich.
  Es gibt bewusst kein MFA; die akzeptierte Restgefahr wird im Risiko-Register
  geführt.
- Passwort-Hashes müssen Argon2id sein. Sessions sind serverseitig, HttpOnly,
  Secure und SameSite=Strict; mutierende Routen verlangen CSRF-Schutz. Ein
  erfolgreicher Reset erhöht vor Commit den monotonen `security.account.auth_epoch`
  und widerruft alle Sessions danach in einer zweiten Anweisung mit frischem
  PostgreSQL-Snapshot. Jede Session speichert den Entstehungs-Epoch; ihr Lookup
  verlangt Gleichheit mit dem aktuellen Account-Epoch. Die Login-Fertigstellung
  prüft denselben Epoch zusammen mit aktivem, verifiziertem und entsperrtem
  Accountzustand und legt die Session in einer Transaktion an; ein paralleler
  Reset kann deshalb keine Sitzung aus einem alten Passwort-Hash hinterlassen.
- HMAC- und Locator-Keys mindestens jährlich sowie nach Verdacht rotieren.
  Rotation braucht einen dokumentierten Re-Hash-/Re-Encrypt-Plan und einen
  getesteten Rollback.
- Tägliche verschlüsselte Backups fahren, Restore mindestens quartalsweise in
  einer isolierten Umgebung testen und den Nachweis mit Zeit, Operator und
  Wiederherstellungsdauer ablegen.

## Aufbewahrung redigierter Staging-Projektionen

`analytics.tp_ingest_projection` enthält ausschließlich strikt redigierte
Page-Projektionen. Der Produktbetrieb und alle
Anwendungsrollen besitzen weder einen Delete-Endpunkt noch `DELETE`- oder
Funktionsrechte dafür. Nach einem freigegebenen Aufbewahrungszeitraum darf nur
der Datenbank-Migration-Owner das versionierte Skript
`infra/analytics/purge-terminal-ingest-projections.sql` ausführen.

Der Lauf benötigt einen konkreten Tenant, einen vergangenen Cutoff, ein
genehmigtes Betriebsticket und die SHA-256-Prüfsumme genau dieses Skripts. Die
Routine löscht ausschließlich Projektionen, deren Sync-Cycle terminal ist, und
schreibt ohne Projektionsinhalt einen append-only Audit-Eintrag mit Anzahl,
Cutoff, Ticket, Script-Hash, aufrufendem Login und Owner nach
`security.maintenance_audit`. Fakten, Snapshots, Locators, Konten, Sessions,
Finance-Daten und Backups sind nicht Teil dieses Retention-Laufs.

## Manueller Löschprozess

Es gibt absichtlich keinen Produkt- oder API-Löschbutton und die
Anwendungsrollen erhalten kein `DELETE`. Eine Tenant- oder Event-Löschung darf
nur durch einen berechtigten Betriebsprozess erfolgen:

1. Löschauftrag, Tenant/Event, Rechtsgrund, genehmigende Rolle und Backup-Folge
   in einem Ticket erfassen.
2. Betroffenen Sync anhalten und das konkrete, tenant-gebundene Ziel in einer
   schreibgeschützten Abfrage verifizieren.
3. Ein autorisierter Datenbankoperator führt ein versioniertes, transaktionales
   Maintenance-Skript in einem Wartungsfenster aus; keine freien SQL-Snippets
   über Anwendungszugänge verwenden.
4. Source-Locators, Analytics-Fakten, Snapshots, Sessions und Backups gemäß
   Aufbewahrungsentscheidung behandeln. Der Vorgang wird ohne Rohwerte auditiert.
5. Views, RLS-Grenzen und Sync-Health danach prüfen; das Löschprotokoll mit
   Prüfsumme des Maintenance-Skripts abschließen.

## Incident-Checkliste

- Bei unerwartetem Live-Detail-Zugriff: Feature-Flag deaktivieren, Sessions
  widerrufen, Audit exportieren und Verantwortliche informieren. Den
  TicketPAY-Providerzugang sowie den Locator-Key nach dokumentierter
  Forensik-/Rotationsentscheidung sperren oder rotieren.
- Bei Tenant-Grenzverletzung: Datenbankzugänge sperren, `app.tenant_key`-Wiring
  und RLS testen, erst nach dokumentierter Ursache wieder freigeben.
- Bei fehlendem Backup oder Restore-Fehler: neue Produktivfreigaben stoppen,
  Backup-Pipeline reparieren und einen erfolgreichen Restore-Nachweis erbringen.
