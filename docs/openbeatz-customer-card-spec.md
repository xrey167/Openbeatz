# Kundenkarte: Stammfelder, kalkulierte Felder, Marketing und Segmentierung

**Datei:** `docs/openbeatz-customer-card-spec.md`
**Stand:** 28.09.2026 (geprüfte und korrigierte Fassung)
**Status:** Verbindliche Spezifikation. Entwurf zur Freigabe durch Fachbereich und Datenschutz.
**Geltungsbereich:** Debitor `OB Customer` 50010 in `openbeatz-store`, Stufe 4, Migration `0011_customer_card`

Dieses Dokument führt drei Vorprofile (june, sources, schema), drei Entwürfe (navision, marketing, analytics) und zwei Gutachten zusammen. Grundlage ist der Entwurf „navision“. Aus „marketing“ sind die im Code bestätigten Befunde N1–N7 übernommen, aus „analytics“ die Analysebausteine. Die Fehler aus den Gutachten sind korrigiert. Die Punkte aus der abschließenden Prüfung (Abschnitt „Korrekturen durch Prüfung“, K1–K52) sind in den Text eingearbeitet.

Für die Erstellung wurde nur gelesen. Es gab keine Änderungen, keine Commits und keine API-Aufrufe. Auf die lokalen Datenbanken liefen nur Zähl- und Schemaabfragen. Personendaten wurden weder gelesen noch ausgegeben.

Im Code selbst nachgeprüft:

- **Constraint-Namen:** `ob_customer_status_valid` und `ob_customer_source_of_truth_valid` (0001:62-64, 0006:224-225).
- **Schlüssel:** Alle Schlüssel sind `uuid`.
- **Cluster-Mitglieder:** `ob_identity_cluster_member` hat eine Spalte `status`, keine Spalte `active`.
- **Cluster:** `ob_identity_cluster` hat die Spalte `retired_in_run_row_id`.
- **Qualitätsflags:** Der CHECK `ob_identity_observation_flags_valid` (0006:493-497) enthält bereits `get_drift`, `chip_transfer_suspect`, `personalized` und `organization`.
- **Einwilligungs-Ledger:** `consent_ledger.py:25-31` setzt `evidence_status` standardmäßig auf `"verified"`. `delivery_block_reason` sperrt schon heute jeden Eintrag, der nicht `verified` ist.
- **Konfiguration:** `config.ts:37` zählt `["closed","auto_closed"]` als personalisiert. Die Liste lässt sich über `OPENBEATZ_IDENTITY_PERSONALIZED_STATUSES_JSON` übersteuern.
- **Löschsperre:** Gelöschte Beobachtungen werden nie wieder beobachtet (`persist.ts:164-167`, `engine.ts:162-175`).
- **Rollen:** Es gibt nur `openbeatz_store_writer` und `openbeatz_store_reader`. Der Writer hat `EXECUTE` auf `erase_observation`/`erase_customer`. Über Default Privileges erhält er außerdem `SELECT, INSERT, UPDATE` auf jede neue Tabelle.
- **Migrationen:** openbeatz-store 0000–0006 sind im Repo, lokal angewendet ist nur bis 0005. ticketpay-store 0007 und get-store 0008 sind committet (HEAD `9964e34`), lokal aber nicht angewendet.

---

## 1 Entscheidungen

### 1.1 Architektur

| Nr. | Frage                                                                                | Entscheidung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Begründung                                                                                                                                                                                                     |
| --- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1  | Woher kommen Merkmale (Alter, Geschlecht, PLZ-Gebiet, Land, Sprache, Zugangsklasse)? | **Nur aus dem Lauf der Identitätsauflösung (IR), im Speicher.** Das neue Modul `identity-resolution/src/attributes.ts` berechnet sie. `persist.ts` schreibt sie in derselben Transaktion wie die Beobachtung.                                                                                                                                                                                                                                                                                                                                                                                                                                  | Klartext sieht nur der IR-Lauf (Live-API, `cli.ts`). Die Quell-Stores verwerfen diese Felder bewusst. Damit sind die im Plan vorgesehenen Quell-Identitätstabellen (Plan 5.1, `tp_order_party` usw.) überholt. |
| E2  | Woran hängen die Merkmalswerte?                                                      | **Zwei Ebenen.** 50067 `ob_observation_attribute` enthält den vergröberten Wert je Beobachtung; dieser Wert ist die Wahrheit. 50012 `ob_customer_attribute_entry` enthält den aufgelösten Wert je Debitor mit Zweck und Aufbewahrungsfrist. Der Job `customer_attributes` leitet 50012 aus 50067 ab und verweist auf die Gewinner-Beobachtung. Der Job liest 50067 nur über die SECURITY-DEFINER-Funktion `openbeatz_identity.derive_customer_attribute_candidates(run)`.                                                                                                                                                                      | Merge: Auflösung über `v_openbeatz_customer_resolved`. Split: Diff-Buchung (`cleared`/`observed`). Löschung: kaskadiert über `erase_observation`. Klartext muss nie erneut gelesen werden.                     |
| E3  | Werden Kennzahlen am Debitor gespeichert?                                            | **Nein.** Kennzahlen sind FlowFields, also Sichten oder Snapshots. Das gilt für `identity_confidence`, `first_seen_at`, `last_seen_at`, für Land und Sprache (Sicht über 50012) und für alle Kennzahlen. Am Debitor gespeichert wird nur, wofür jemand verantwortlich ist: Status, Sperre, Widerspruch, Klasse und Nachvollziehbarkeit.                                                                                                                                                                                                                                                                                                        | Navision-Regel. `v_openbeatz_customer_identity` liefert bereits `identity_confidence` und die Rollenzähler `buyer_count` … `sso_account_count` (0006:1040-1098).                                               |
| E4  | Wo liegt die Verbindung zum Odoo-Partner?                                            | **In der eigenen Tabelle 50069** `openbeatz_link.ob_customer_odoo_link`. 50011 bleibt nur für SSO und erhält **kein** `key_version`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Spec §5.7: 50011 enthält nur verifizierte Identitäten. Eine Partner-ID ist ein Exportverweis mit eigenem Lebenszyklus. Die Aussage in Audit W15 („50011 auch `odoo_partner`“) wird korrigiert.                 |
| E5  | `country_code` am Debitor?                                                           | **Nur bei `organization`.** Für Personen gilt der CHECK `country_code IS NULL`. Am Debitor gibt es kein `language_code`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Keine zweite Wahrheit (Audit M9). Land und Sprache stehen als Merkmal in 50012 und als FlowField.                                                                                                              |
| E6  | Beziehungsposten zwischen Personen (bought_for, resold_to …)?                        | **Werden nicht gebaut.** Es gibt nur die Zähler in 50016: `tickets_for_others`, `distinct_other_holders`, `repersonalized_out_to_other`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Datenminimierung, kein sozialer Graph. Kein Segment braucht diese Kante.                                                                                                                                       |
| E7  | Geburtskohorte speichern?                                                            | **Nein.** Gespeichert werden nur `AGE_BAND_AT_EVENT` je Edition und `ADULT_AT_EVENT`. Das aktuelle Mindestalter wird berechnet: Es ist das **Maximum über alle Editionen** von (Untergrenze des Bandes + volle Jahre seit Eventstart).                                                                                                                                                                                                                                                                                                                                                                                                         | Weniger Quasi-Identifikatoren. Für die Altersprüfung genügt eine konservative Untergrenze, und das Maximum ist die engste sichere Schranke.                                                                    |
| E8  | `customer_kind` bei `email_role`?                                                    | `unknown`. `organization` entsteht nur über get:companies oder manuell. `mapping.ts:124-128` wird angepasst. Heute vergibt der Code nur `person` oder `organization`, nie `unknown`.                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Audit 4.8                                                                                                                                                                                                      |
| E9  | Welche Inhaber liefern Merkmale?                                                     | Nur Inhaber mit `personalize=true` **und** `personalize_status='closed'`, ohne Käuferkopie. Die vollständige Kopie erkennt schon heute `isPersonalizedHolder` (`observations.ts:704-735`, `inherited`). Neu sind die Teilflags `holder_dob_is_buyers` und `holder_address_is_buyers`. `auto_closed` fällt aus `DEFAULT_PERSONALIZED_STATUSES` (`config.ts:37`). Das ändert die Beobachtungsmenge (OB26: 1.546 Tickets), deshalb braucht es einen neuen IR-Probelauf.                                                                                                                                                                           | `auto_closed`: 99,4 % Namensgleichheit mit dem Käufer. `closed`: nur 60,4 % Namens- und 62,0 % Mailgleichheit. Audit 4.8 verlangt `closed`.                                                                    |
| E10 | Welche Chip-Nutzer liefern Merkmale?                                                 | Chip-Nutzer mit `is_primary_identity = true`. **Heute filtert der IR-Lauf das nicht** (`observations.ts:540-600`): Jede Zuordnung mit Personendaten wird `chip_user`. Audit 4.8 verlangt den Filter; der IR-Lauf wird entsprechend angepasst. `chip_transfer_suspect` bedeutet nur, dass der Name von der Elternbeobachtung (Inhaber oder Käufer) abweicht. Das Flag schließt die **eigenen** Merkmale des Chip-Nutzers nicht aus, verhindert aber, dass Chipdaten auf den Eltern-Debitor übertragen werden. Kennzahlen zählen `DISTINCT` Session. Der Zuordnungsstatus ist immer `Ok` (Typ `TicketScan`) und ist deshalb nie Besuchsnachweis. | 88.802 Zuordnungen auf 75.819 Sessions (OB25 38.615/36.413, OB26 50.187/39.406; Audit H9). Genau eine primäre Zuordnung je Session.                                                                            |
| E11 | Sind GET-Kopien von TicketPAY-Tickets Merkmalquelle?                                 | **Nie.** Abweichungen erscheinen nur als `get_drift`; das ist im Code umgesetzt.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 97.866 Kopien, R1                                                                                                                                                                                              |
| E12 | Kennzahlen trotz getrennter Datenbanken?                                             | `obstore` kann `tpstore` und `getstore` nicht joinen. Die Kennzahlen entstehen deshalb nur aus openbeatz-eigenen Fakten: aus den Belegen 50100–50121 des Projektors und aus `openbeatz_ledger.ob_posting_line`, über den **Faktenvertrag** in 4.4.                                                                                                                                                                                                                                                                                                                                                                                             | Getrennte PostgreSQL-Datenbanken                                                                                                                                                                               |

### 1.2 Einwilligung und Marketing

| Nr. | Entscheidung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Beleg                                                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| E13 | **Blocker vor jedem Import von Einwilligungssignalen:** Die Consent-Ingestion bekommt das Pflichtfeld `evidenceStatus`. Die Quellen `ticketpay_checkout`, `june_import` und `legacy_*` dürfen nur `legacy_unverified` schreiben. `verified` dürfen nur `website_form_doi`, `sso_profile_doi`, `double_opt_in` und `manual_verified` setzen. Alles andere wird abgelehnt. Auch das Formular (`form.py:147`) schreibt heute direkt ins Ledger und erbt dabei `verified`.                                                                                                                                                                                        | `consent_ledger.py:25-31` (`default="verified"`). Die Ingestion (`consent_ledger.py:83-140`) setzt `evidence_status` nicht. |
| E14 | Das TicketPAY-Flag `newsletter` ist **keine Einwilligung**. Es wird als Quellsignal 50068 gespeichert (`source_flag_unverified`) und höchstens als `legacy_unverified` ins Ledger übernommen (F-P1b). Versand erst nach DOI. Beim Inhaberticket ist offen, ob der Inhaber selbst das Häkchen gesetzt hat oder der Käufer bei der Personalisierung.                                                                                                                                                                                                                                                                                                            | Audit H17                                                                                                                   |
| E15 | `ds_confirmation` ist ein **Text**, kein Boolean (100 % gefüllt, Werteliste unbekannt). Bis zur Klärung (F-D1) wird es nur als Klassencode gespeichert, **nie weitergeleitet** und nie ausgewertet.                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Füllraten OB26; Audit F-D1                                                                                                  |
| E16 | **Re-Permission ist nie ein Versandsegment.** Eine E-Mail an Kontakte ohne Einwilligung, die um Einwilligung bittet, ist selbst Werbung (§ 7 UWG). `RE_PERMISSION` ist nur eine Ledger-Prüfliste.                                                                                                                                                                                                                                                                                                                                                                                                                                                             | analytics N5                                                                                                                |
| E17 | Export **nie** in `mailing.list` oder `mailing.contact`. Segmente gehen in das neue Modell `openbeatz.marketing.segment.member`. Das Odoo-Segment bekommt das Feld `definition_source` (`engagement`, `store_export`, `static_import`), und `resolve_partners()` verzweigt danach. Bestehende Engagement-Segmente (Plan B01–B10) bleiben unverändert mit `engagement`.                                                                                                                                                                                                                                                                                        | `mailing.py:86-88`; `segment.py:9-45`; `campaign.py:19,205`                                                                 |
| E18 | Der Odoo-Kontakt entsteht im IR-Lauf, dem einzigen Prozess mit Klartext. Die Ingestion bekommt `lang` und `countryCode` auch für Personen und aktualisiert bestehende Partner. Bei gleicher, aber unverifizierter E-Mail entsteht ein Kandidat in `dedupe_review` statt eines neuen Partners. Heute legt `_ingest_partner` ohne `emailVerified` stillschweigend einen neuen Partner an. Der SSO-gebundene Weg in `ticketpay-to-odoo-sync.ts:88-110` wird für Kontakte abgelöst. Auch die Engagements (`ticketpay-to-odoo-sync.ts:121-127`), die heute `partnerIdentity` nur mit SSO-ID tragen, verweisen künftig auf den Kontakt `openbeatz/contact/KU-<Nr>`. | `ingestion.py:312-372`; OB26: 0 von 29.710 Aufträgen mit SSO-ID                                                             |
| E19 | Abmeldungen über die Odoo-Blacklist werden Ledger-Einträge: Ein Hook auf `mail.blacklist` erzeugt `revoked` mit `unsubscribe_source='blacklist'`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Im Code gibt es keinen Treffer für `blacklist`/`opt_out`.                                                                   |
| E20 | Über den Versand entscheidet **ausschließlich Odoo** (`is_sendable`, `delivery_block_reason`, `delivery.policy`). Die Karte zeigt nur eine Vorschau.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Research-Leitplanken                                                                                                        |

### 1.3 Datenschutz und Nummern

| Nr. | Entscheidung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E21 | Die Sperre wird in drei getrennten Flags ausgewiesen:<br>• **`privacy_blocked`** = `status IN ('restricted','erased') OR blocked_scope='all'`. Es sperrt alle Zwecke außer FIN_RECON und PRIVACY.<br>• **`marketing_blocked`** = `privacy_blocked OR marketing_objection_at IS NOT NULL OR blocked_scope='marketing'`.<br>• **`profiling_blocked`** = `privacy_blocked OR marketing_blocked OR profiling_objection_at IS NOT NULL OR blocked_scope='profiling'`.<br>Ein Profilingwiderspruch sperrt nur Zwecke mit `profiling=true`, nicht EVENT_OPS, SUPPORT oder den unsegmentierten Newsletter (MKT_NEWSLETTER). |
| E22 | Der Tombstone behält `display_name = 'Kunde <Nr>'` und erfüllt damit den CHECK `^Kunde [0-9]+$`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| E23 | Scores steuern nur die Auswahl der Zielgruppe, **nie** Preis, Zugang oder Zahlart. Es gibt keine automatisierte Entscheidung nach Art. 22.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| E24 | **Migrationsnummern laut Auftrag:** 0007 `event_master`, 0008 `item_catalog`, 0009 `multi_hop_links`, 0010 Analyseschicht, **0011 `customer_card`**, 0012 `dimensions_payment`, 0013 `posting_guards`. Audit 5.1/5.3 wird neu nummeriert; dort sind auch die Nummern der Quell-Stores veraltet (tatsächlich ticketpay-store 0007 = `order_ticket_commercial_fields`). Bis 0012 stehen Zahlart und Codeklasse nur als Rohcode mit CHECK `^[A-Z0-9_]{2,32}$` in der Karte.                                                                                                                                            |
| E25 | **Tabellennummern:** Die laut Segmentplan 2.1 freie Strecke 50067–50099 wird ab 50067 verbindlich vergeben (Abschnitt 4.2). Belegt der Analyse-Entwurf (0010) Nummern darin, wandert der Block geschlossen nach 50080 ff.                                                                                                                                                                                                                                                                                                                                                                                           |
| E26 | **Aufteilung 0010/0011:** 0010 liefert 50007, 50008, 50015–50017 und die Faktensichten (4.4). 0011 liefert Profil, Datenschutz, Consent, Segmente und Karte. Fehlt etwas in 0010, zieht 0011 es nach Abstimmung nach.                                                                                                                                                                                                                                                                                                                                                                                               |
| E27 | **Rangfolge der Quellen:**<br>• GENDER: C > H > GH.<br>• Alter: C > H > GH > B.<br>• Adressmerkmale: **zuerst die jüngste Edition**, dann B = H > C > GH (Gleichrang).<br>Begründung: Die Chip-Registrierung macht die anwesende Person selbst, und dort ist das Geburtsdatum am besten gefüllt (95,5 %). Die Käuferanschrift ist Rechnungs- und Wohnanschrift. Die Rangfolge steht als `source_rank jsonb` in 50006, damit Gleichrang abbildbar ist.                                                                                                                                                               |
| E28 | **Besondere Kategorien (Art. 9) werden nie profiliert.** Ausgabeart BARRIEREFREI (50046), Gebühr `GEB-ANB-BAR` und Kontingentart Inklusion sind Gesundheitsindikatoren. Sie werden kein Merkmal, keine Kennzahl, kein Segmentfeld und erscheinen nie in der Karte. Sie bleiben nur am Beleg (EVENT_OPS). Spenden (`DUR-SPE`) werden ebenfalls nicht profiliert.                                                                                                                                                                                                                                                     |

---

## 2 Ist-Stand und Datenlage

### 2.1 Ist-Stand im Code

| Objekt                                             | Fundstelle                                                                                                                  | Heute                                                                                                                                                                                                                                                                                                       | Befund                                                                                                                                        |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `openbeatz.ob_customer` (50010)                    | `schema.ts:442-478`; 0000:93-106; 0001:59-64; 0006:223-230                                                                  | Spalten: `row_id` (uuid), `customer_no`, `display_name`, `customer_kind`, `status` (active/inactive/archived/merged), `country_code`, `source_of_truth` (manual/get/ticketpay/mixed), `observed_at`, `mapping_version`, `merged_into_row_id`. CHECK `(status='merged') = (merged_into_row_id IS NOT NULL)`. | Es fehlen `restricted`/`erased` und `sso`/`odoo`. `country_code` füllt niemand. Keine Sperr- oder Datenschutzfelder, kein Anlagedatum.        |
| Zod-Vertrag                                        | `contracts.ts:89-101`                                                                                                       | `status` nur active/inactive/archived                                                                                                                                                                                                                                                                       | **Fehler:** `merged` und `mergedIntoRowId` fehlen, `sourceOfTruth` ohne `sso`/`odoo`                                                          |
| Kundenanlage                                       | `persist.ts:1017-1031`                                                                                                      | `display_name = 'Kunde ' \|\| customer_no`                                                                                                                                                                                                                                                                  | Ein reiner SSO-Cluster wird `mixed` (`persist.ts:1005-1008`).                                                                                 |
| Organisation                                       | `mapping.ts:124-128`                                                                                                        | `organization`, wenn der Ein-Mitglieder-Cluster das Flag `organization` **oder** `email_role` trägt, sonst `person`                                                                                                                                                                                         | Widerspricht Audit 4.8 (E8)                                                                                                                   |
| `ob_customer_identity` (50011, Schema `openbeatz`) | 0006:3-16, 471-485                                                                                                          | nur `sso_user`, `verified_by` sso_login/sso_order                                                                                                                                                                                                                                                           | bleibt so (E4)                                                                                                                                |
| Beobachtung 50061                                  | 0006:124-146, 486-506                                                                                                       | `role`, `event_row_id`, `admitted`, `admission_barcode_hmac`, `quality_flags` text[] (CHECK-Liste mit 13 Werten inkl. `get_drift`, `chip_transfer_suspect`), `phone_type`, `normalizer_version`, `status` (active/superseded/erased)                                                                        | Keine Merkmalswerte                                                                                                                           |
| Schlüssel 50062                                    | `keys.ts:9-33`; 0006:540-553                                                                                                | HMAC je Domäne. `person-email:v1`/`person-phone:v1` (stat), `g-dob:v1` (guard), `person-name-address:v1` (review) …                                                                                                                                                                                         | Ob ein Schlüssel existiert, zeigt Erreichbarkeit und Datenqualität. `shared` steht nur in `ob_identity_key_stat` für E-Mail und Telefon.      |
| Cluster                                            | `ob_identity_cluster` (`customer_row_id`, `verification`, `retired_in_run_row_id`), `ob_identity_cluster_member` (`status`) | –                                                                                                                                                                                                                                                                                                           | Basis der Auflösung                                                                                                                           |
| `erase_customer` / `erase_observation`             | 0006:827-940                                                                                                                | Merge-Familie rekursiv, Beobachtungen → `erased`, Schlüssel und Schlüsselstatistik gelöscht, SSO → superseded, Merge-Log `erase`. Gelöschte Beobachtungen werden im nächsten Lauf übersprungen (`persist.ts:164-167`).                                                                                      | **Lücke:** kein Tombstone am Debitor, abgeleitete Daten bleiben stehen, der Aufruf ist dem Writer erlaubt                                     |
| `v_openbeatz_customer_overview`                    | 0001:396-441                                                                                                                | Σ `daily_metric` je Debitor                                                                                                                                                                                                                                                                                 | **Fehler:** löst Zusammenführungen nicht auf und zeigt `merged`                                                                               |
| `v_openbeatz_customer_resolved`                    | 0006:984-1008                                                                                                               | `customer_row_id` → `resolved_customer_row_id`, `resolved_customer_no`, `merge_depth`                                                                                                                                                                                                                       | Basis aller Kartensichten                                                                                                                     |
| `v_openbeatz_customer_identity`                    | 0006:1040-1098                                                                                                              | `identity_confidence`, Rollenzähler je Rolle, Linkzähler                                                                                                                                                                                                                                                    | schließt `merged` aus, `erased` noch nicht                                                                                                    |
| IR-Eingabe                                         | `observations.ts:140-183`                                                                                                   | Namen, E-Mail, Geburtstag, Telefon, Anschrift, Firma, `age` (nur DOB-Prüfung)                                                                                                                                                                                                                               | **Nicht gelesen:** `gender`, `language`, `newsletter`, `ds_confirmation`, GET `role`/`data`/`companyName`                                     |
| SSO                                                | `observations.ts:35-43, 625-650`; `sso-client/src/models/index.ts:44-58`                                                    | Der IR-Typ `SsoLogin` kennt `birthdate` und `emailVerified`, wird aber nicht befüllt. Das OIDC-Modell des sso-client hat weder `birthdate` noch `locale`.                                                                                                                                                   | SSO-Pfad ungenutzt                                                                                                                            |
| TicketPAY-Store 0007 (committet)                   | `ticketpay-store/migrations/0007_…commercial_fields.sql`; `schema.ts:470-479, 590-602`                                      | `payment_method_code`, `used_code_hmac`, `campaign_code`, `campaign_row_id`, `language_code`, `bill_number_hmac` (Klartext wird entfernt), `personalize`, `personalize_status`, `personalization_due`, `original_price_cents`, `ticket_fee_cents`, `parent_ticket_*`, Ticket-`channel`                      | Lokal nicht angewendet. Es fehlen `delivery_*`, `tags`, `ticket_downloads`, `newsletter` und `ds_confirmation` (die beiden letzten bewusst).  |
| GET-Store 0008 (committet)                         | `get-store/src/schema.ts:670-726`                                                                                           | `get_ticket.has_company_name`, `real_credits`/`gift_credits`, `ticket_type_name_hmac`, `get_transaction.payment_*`                                                                                                                                                                                          | Lokal nicht angewendet. `is_primary_identity` steht schon an `get_tag_assignment`. get-store 0009 (`accreditation_class`) gibt es noch nicht. |
| TicketPAY → Odoo                                   | `ticketpay-to-odoo-sync.ts:88-127`                                                                                          | Kontakt nur mit `sso_user_id`, `name` = E-Mail; das Engagement trägt `partnerIdentity` nur mit SSO. `newsletter` und `language` werden verworfen.                                                                                                                                                           | Wird abgelöst (E18)                                                                                                                           |
| Odoo-Ledger                                        | `consent_ledger.py:10-78`                                                                                                   | Kanal email/sms/whatsapp, `purpose` (Char), `status`, `evidence_status` **default verified**, `text_version`, `delivery_block_reason`. `partner_id` mit `ondelete="cascade"`.                                                                                                                               | E13; eine Löschung darf den Partner nur anonymisieren, nie löschen                                                                            |
| Odoo-Formular                                      | `form.py:147`                                                                                                               | schreibt sofort `granted` bzw. `denied` mit Default `verified`; UTM-Felder an `form.submission`                                                                                                                                                                                                             | Kein DOI                                                                                                                                      |
| Odoo-Zustellung                                    | `delivery.py:26-30, 68-78, 510-552`                                                                                         | Ereignisse accepted, delivered, soft/hard_bounce, reply, provider_timeout. Suppression-Gründe hard_bounce/manual/provider. Nur `hard_bounce` führt zur Sperre.                                                                                                                                              | Es fehlen `open`, `click`, `complaint`, `unsubscribe` und eine Soft-Bounce-Regel.                                                             |
| Odoo-Segment                                       | `segment.py:9-45`                                                                                                           | nur Engagement-Filter (Plan B01–B08)                                                                                                                                                                                                                                                                        | E17                                                                                                                                           |
| Odoo-Partnerzähler                                 | `openbeatz_marketing_workspace/models/res_partner.py:25-57`                                                                 | `openbeatz_marketing_newsletter_sendable`, Zähler für Consent, Suppression, Engagement, Zustellung und Identität (Plan B10)                                                                                                                                                                                 | Namenskonvention `openbeatz_*` (nicht `x_*`)                                                                                                  |
| Rollen                                             | `bootstrap-roles.sql`                                                                                                       | `openbeatz_store_writer` (inkl. `openbeatz_identity`, `EXECUTE erase_*`, Default Privileges SELECT/INSERT/UPDATE auf neue Tabellen), `openbeatz_store_reader` (nur Sichten)                                                                                                                                 | Es fehlen profile_writer, consent_projector, segment_admin, marketing_reader und privacy_officer.                                             |

### 2.2 Stand der lokalen Datenbanken

| DB         | Stand                                                                                                                                                                                                          |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `obstore`  | Migration 0005, **ohne** Schema `openbeatz_identity`. 0 Debitoren, 0 Links, 0 Posten. `ob_event` hat `starts_at`, aber kein `event_kind` (kommt mit 0007).                                                     |
| `tpstore`  | ohne ticketpay-store 0007: `language_code`, `payment_method_code`, `used_code_hmac`, `personalize_status` und `ticket_fee_cents` fehlen. `tp_shop_order.bill_number` enthält noch Klartext; 0007 entfernt ihn. |
| `getstore` | ohne get-store 0008. `get_tag_assignment` mit `tag_session_hmac`, `is_identity_provider`, `is_primary_identity` ist vorhanden.                                                                                 |
| `analysis` | nur Barcode-Hilfstabellen                                                                                                                                                                                      |

Echte Füllstände der Karte lassen sich erst messen, wenn 0006 angewendet ist und ein IR-Lauf stattgefunden hat.

### 2.3 Historie (aggregiert, nachgezählt)

| Event  | Edition           | Aufträge | bezahlte Hauptaufträge | invited | addon | Tickets | TP `checked_in` | Besuchsquelle    |
| ------ | ----------------- | -------- | ---------------------- | ------- | ----- | ------- | --------------- | ---------------- |
| 33962  | OB22              | 16.095   | 8.863                  | 6.881   | 0     | 30.427  | 23.225          | `tp_checkin`     |
| 79556  | OB23              | 27.490   | 14.265                 | 7.234   | 3.741 | 55.561  | 42.822          | `tp_checkin`     |
| 94978  | OB24              | 25.858   | 16.857                 | 3.778   | 3.443 | 44.255  | **0**           | `none`           |
| 109459 | OB25              | 26.658   | 19.772                 | 3.176   | 1.610 | 43.978  | **2**           | `get_validation` |
| 118605 | OB26              | 29.710   | 21.416                 | 3.502   | 2.358 | 53.888  | 46.277          | `both`           |
| 125447 | OB27 (Vorverkauf) | 7.730    | 7.460                  | 12      | 181   | 17.238  | 0               | offen            |
| 108756 | Test              | 1        | 0                      | –       | –     | 2       | 0               | ausgeschlossen   |

**Bezahlter Hauptauftrag** heißt hier: `paid`, `status='approved'`, Kanal shop oder manager, ohne Elternauftrag.

- Gebuchte, aber unbezahlte Aufträge (`approved`, `paid=false`) zählen nicht. In OB26 sind das 50 Hauptaufträge; im Finanzstatus stehen sie als `awaiting_reconciliation` (Audit 4.1).
- `checked_in_at` ist bei 0 von 245.349 Tickets gesetzt.

**GET:**

| Projekt     | Tickets | Tag-Zuordnungen | davon ohne Ticket | Transaktionen | Sessions (= primäre Zuordnungen) |
| ----------- | ------- | --------------- | ----------------- | ------------- | -------------------------------- |
| OB25 (AAPK) | 44.097  | 38.615          | 3.483             | 683.532       | 36.413                           |
| OB26 (AASI) | 54.028  | 50.187          | 3.218             | 723.174       | 39.406                           |

Für OB26 ist `get_ticket_validation` leer. Den Einlass liefern nur `TicketValidation`-Transaktionen: 43.660 Ok-Buchungen auf 39.455 Sessions.

**Referenzwerte:**

- **Ticketumsatz OB26 (Audit 4.2, nachgezählt):** 45.095 Tickets mit `price_cents > 0`, zusammen 579.884.410 Cent. Nach der Formel mit `parent_ticket_row_id IS NULL` kommen die 100-%-Gutschein-Tickets mit Preis 0 hinzu. Die Summe bleibt dabei gleich; im Filter stehen 1.651 Tickets mit Preis 0, davon sind die Nachfolger abzuziehen.
- **Ticketanzahl je bezahltem Hauptauftrag, OB26 (21.327 Aufträge mit verkauftem Ticket; 89 Hauptaufträge ohne verkauftes Ticket):**

  | Tickets je Auftrag | Anteil |
  | ------------------ | ------ |
  | 1                  | 39,0 % |
  | 2                  | 41,3 % |
  | 3–4                | 14,3 % |
  | 5–9                | 4,2 %  |
  | ≥ 10               | 0,6 %  |

  Aufträge mit ≥ 5 Tickets: zusammen 4,82 %.

- **Median des Auftragswerts je Edition:** OB22 180,00 € · OB23 215,80 € · OB24 233,80 € · OB25 227,80 € · OB26 212,85 € · OB27 249,80 €. Grenzwerte werden deshalb je Version festgelegt.

### 2.4 Füllraten OB26 (Quelle: `fill-rates-ob26-redacted.txt` und Vorprofile)

**TP-Auftrag (Rolle B)**

| Feld                                              | Füllrate / Verteilung                                                                                                                            | Nutzung in der Karte                         |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| `mail`                                            | 100 %                                                                                                                                            | Schlüssel, `EMAIL_STATUS`                    |
| `birthday`                                        | 88,0 %. Die Lücken fallen fast ganz auf die 3.502 Gästeaufträge.                                                                                 | `AGE_BAND_AT_EVENT` (Rang 4)                 |
| `phone`                                           | 80,2 %                                                                                                                                           | `MOBILE_STATUS`                              |
| `zip` / `city` / `street`                         | 87,9 % / 88,0 % / 88,0 %                                                                                                                         | `POSTAL_AREA2`, `ADDRESS_COMPLETE`           |
| `country`                                         | DE 25.633 (86,3 %), leer 3.562, AT 180, CH 165, FR 38, US 22, CZ 22, IT 19                                                                       | `COUNTRY`                                    |
| `language`                                        | 100 %: de 28.905 (97,3 %), en 780 (2,6 %), es 11, fr 8, nl 6                                                                                     | `LANGUAGE` (einzige Quelle)                  |
| `newsletter`                                      | 100 % boolesch; Anteil `true` noch nicht gemessen                                                                                                | Signal 50068 (E14)                           |
| `gender`                                          | **0,0 %**                                                                                                                                        | keine Quelle                                 |
| `company_name`, `sso_user_id`                     | 0,0 % / 0 von 29.710                                                                                                                             | –                                            |
| `used_code`                                       | 19,7 % (5.863)                                                                                                                                   | `promo_code_class`                           |
| `campaign`                                        | 2,4 % (710)                                                                                                                                      | `campaign_code`                              |
| `payment_method`                                  | 87,7 % = alle bezahlten: STDCC 43,1 %, KLPL 22,1 %, KLPN 12,3 %, TPEOB 11,1 %, KLPOT 4,7 %, TPCCVC/TPCCMC/TPESU/TPCCLY/TPEVK/IPID zusammen 6,7 % | Präferenz, `BNPL_USER` (K1)                  |
| `channel`                                         | shop 72,0 %, manager 12,5 %, addon 7,9 %, personalization_payment 5,1 %, resale_payment 2,5 %; historisch `sponsor` 186                          | Kanal, Gästeliste                            |
| `status`                                          | approved 26.079, invited 3.502, timedout 71, free 26, uninvited 16, refunded 11, payment_required 4, reserved 1                                  | Statusmatrix Audit 4.1                       |
| `delivery_gift` / `delivery_status`               | je 9,4 %                                                                                                                                         | `gift_package` (über die Gebühr GEB-KUN-GES) |
| `customer_ip`, `ticket_link`, `questions_answers` | 89,5 % / 100 % / 0 %                                                                                                                             | nie                                          |

**TP-Ticket (Rolle H)**

| Feld                                      | Füllrate / Verteilung                                                           | Nutzung in der Karte                                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `birthday` / `age`                        | 92,2 % / 85,3 %                                                                 | `AGE_BAND_AT_EVENT` (Rang 2) nur aus `birthday`. `age` dient nur der Plausibilitätsprüfung (IR-Spec 2.8). |
| `gender`                                  | 85,0 %: m 23.299, f 22.391, d 134 (dazu 134 leer)                               | `GENDER` (Rang 2)                                                                                         |
| Anschrift                                 | 91,9 %                                                                          | `POSTAL_AREA2`, `COUNTRY`                                                                                 |
| `personalize` / `personalize_status`      | true 51.453 / closed 91,5 %, not_necessary 4,3 %, auto_closed 2,9 %, open 1,3 % | nur `closed` (E9)                                                                                         |
| Mail = Auftragsmail / Name = Auftragsname | 65,2 % / 63,7 % (bei `closed`: 62,0 % / 60,4 %)                                 | Flag `email_is_buyers`                                                                                    |
| `newsletter`                              | 100 % boolesch                                                                  | Signal 50068                                                                                              |
| `ds_confirmation`                         | 100 %, **Text**                                                                 | Signal 50068, gesperrt (E15)                                                                              |
| `ticket_type`                             | print 47.999, premium_ticket 5.887, self_choose 2                               | `premium_ticket_flag`                                                                                     |
| `ticket_downloads`                        | 100 % (Zahl), im Store nicht übernommen                                         | `ticket_downloaded_flag` erst nach Store-Erweiterung (F-M4)                                               |

**GET-Ticket (Rolle GH)**

| Feld             | Füllrate / Verteilung                                                                                                                | Nutzung in der Karte                                 |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| Personendaten    | 1:1-Kopie der TP-Inhaber. Nativ sind nur 79 manuell angelegte („Added by …“) und 84 ohne `sourceName`; `companyName` 131, `role` 132 | nur native Tickets                                   |
| `gender`         | Male 23.298, Female 22.391, Unspecified 8.205, Various 134                                                                           | –                                                    |
| `ticketTypeName` | u. a. Weekend 16.939, Dayticket Sa 9.151, VIP Weekend 2.637, **Backstage Guest 436**, Battery Box 520, Riesenradflatrate 459         | Kategorie (über 50038 → 50033), `ACCRED_CLASS=guest` |
| `cancelled`      | true 3.150                                                                                                                           | gültige Eintrittsberechtigung                        |

**GET-Zuordnung (Rolle C)**

| Feld                            | Füllrate / Verteilung                                                  | Nutzung in der Karte            |
| ------------------------------- | ---------------------------------------------------------------------- | ------------------------------- |
| `dateOfBirth`                   | **95,5 %**                                                             | `AGE_BAND_AT_EVENT` (Rang 1)    |
| `gender`                        | 83,6 %: Male 21.290, Female 20.555, Various 123                        | `GENDER` (Rang 1)               |
| `zipCode` / `country`           | 85,1 %: DE 41.832, CH 317, AT 306                                      | `POSTAL_AREA2`, `COUNTRY`       |
| `email`                         | 96,1 %                                                                 | Schlüssel                       |
| `companyName` / `role` / `data` | nicht leer ~0,6 % / 0,0 % / 10,4 % (Freitext; 5.238 Werte, meist leer) | `ACCRED_CLASS` (nur im IR-Lauf) |
| `is_primary_identity`           | 78,5 % (39.406)                                                        | Rollenfilter (E10)              |
| `is_identity_provider`          | 79,6 %                                                                 | nicht genutzt                   |
| ohne Ticket                     | 6,4 % (3.218; OB25 3.483)                                              | Crew-Verdacht                   |
| Sammeltickets                   | 22 Tickets mit ≥ 10 Zuordnungen, zusammen 3.300; Maximum 695           | `ACCRED_CLASS=crew`             |

**SSO (Rolle S):** alle Felder 0 %, kein Export (Audit M8); Nutzung erst später.

---

## 3 Feldkatalog

### Legende

**Rolle**

| Kürzel | Rolle                                    |
| ------ | ---------------------------------------- |
| B      | Käufer                                   |
| H      | TP-Inhaber (`closed`, keine Käuferkopie) |
| GH     | GET-Inhaber, nativ                       |
| C      | Chip-Nutzer, primär                      |
| S      | SSO                                      |
| O      | Odoo                                     |
| D      | abgeleitet oder strukturell              |

**Aktualisierung**

| Kürzel | Auslöser                                                                              |
| ------ | ------------------------------------------------------------------------------------- |
| IR     | IR-Lauf                                                                               |
| ATT    | Job `customer_attributes`                                                             |
| ED     | Job `customer_event_stats` (täglich 04:00 und nach jedem veröffentlichten Quell-Load) |
| KPI    | Job `customer_kpi` (täglich)                                                          |
| CON    | `consent_import` (stündlich)                                                          |
| ENG    | `engagement_import` (täglich)                                                         |
| SEG    | `segment_eval`                                                                        |
| DSF    | Datenschutzfunktion 50014                                                             |
| MAN    | manuell mit Nachweis                                                                  |
| VIEW   | beim Lesen berechnet                                                                  |

**Datenschutzklasse (DS)**

| Klasse | Bedeutung                                                                                                            |
| ------ | -------------------------------------------------------------------------------------------------------------------- |
| K0     | Pseudonymschlüssel (HMAC), nur im Schema `openbeatz_identity`                                                        |
| K1     | `restricted`: nur mit Zweck `profiling=true`, freigegebener Rechtsgrundlage und Alter ≥ 18; nie in `v_customer_card` |
| K2     | Quasi-Identifikator: nur als Band, Ausgabe ab n ≥ k (k = 10), höchstens zwei K2-Felder je Segment ohne Freigabe      |
| K3     | niedrig                                                                                                              |
| K4     | Aggregat bzw. technisch                                                                                              |
| X      | nie im Store (nur Odoo oder SSO)                                                                                     |
| A9     | besondere Kategorie (E28): nie in Karte, Merkmal oder Segment                                                        |

**Zweck (50005)**

| Kürzel | Zweck          |
| ------ | -------------- |
| FIN    | FIN_RECON      |
| OPS    | EVENT_OPS      |
| ANA    | ANALYTICS_AGG  |
| SEG    | MKT_SEGMENT    |
| PERS   | MKT_PERSONAL   |
| NL     | MKT_NEWSLETTER |
| SUP    | SUPPORT        |
| PRIV   | PRIVACY        |

**Nie im Store:** Geburtsdatum, Geburtstag (Tag und Monat), Geburtsjahr, PLZ-5, Straße, Ort, Name, E-Mail, Telefonnummer, IP, Ticket-Link, Barcode im Klartext, Rechnungsnummer, Freitext (`data`, `questions_answers`, `order_information`, `ds_confirmation`-Wert), Gutscheincode im Klartext und Barrierefreiheits-Kennzeichen (A9).

### 3.1 Stamm (gespeichert in `openbeatz.ob_customer`, 50010)

| Feld                                               | Typ                                                                 | Regel                                                                                                                                                                                                                                                                  | Quelle             | Rolle | Akt.    | DS  | Zweck    |
| -------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ----- | ------- | --- | -------- |
| `row_id`                                           | uuid                                                                | vorhanden                                                                                                                                                                                                                                                              | –                  | D     | IR      | K4  | alle     |
| `customer_no`                                      | bigint, Sequenz                                                     | vorhanden; Anzeige `KU-<Nr>`                                                                                                                                                                                                                                           | –                  | D     | IR      | K3  | alle     |
| `display_name`                                     | text                                                                | CHECK: bei `person`/`unknown` genau `^Kunde [0-9]+$`, bei `organization` frei, aber `!~ '@'`. Bleibt beim Tombstone.                                                                                                                                                   | `persist.ts:1026`  | D     | IR      | K3  | alle     |
| `customer_kind`                                    | person / organization / unknown                                     | `organization` nur über get:companies oder manuell (E8)                                                                                                                                                                                                                | IR, MAN            | D     | IR/MAN  | K3  | ANA      |
| `customer_class`                                   | consumer / guest_only / accredited / organization / internal / test | Rangfolge test > internal > accredited > organization > guest_only > consumer. Steuert die harten Ausschlüsse. Quellen: Ausgabeart (50046: AKKREDITIERUNG, PERSONAL → accredited; GAESTELISTE → guest_only), `ACCRED_CLASS`, `GUEST_LIST`, Test-Event, `SSO_INTERNAL`. | Merkmale, 50046    | D     | ATT/MAN | K3  | OPS, ANA |
| `customer_class_source`                            | derived / manual                                                    | Bei manueller Übersteuerung überschreibt ATT nicht.                                                                                                                                                                                                                    | –                  | D     | ATT/MAN | K4  | –        |
| `status`                                           | + `restricted`, `erased`                                            | `merged` ⇔ `merged_into_row_id` (vorhanden). `restricted` und `erased` nur über DSF (Guard-Trigger).                                                                                                                                                                   | IR, DSF            | D     | IR/DSF  | K3  | PRIV     |
| `merged_into_row_id`                               | uuid                                                                | vorhanden                                                                                                                                                                                                                                                              | IR                 | D     | IR      | K4  | –        |
| `source_of_truth`                                  | + `sso`, `odoo`                                                     | reiner SSO-Cluster → `sso`                                                                                                                                                                                                                                             | IR                 | D     | IR      | K4  | –        |
| `country_code`                                     | char(2) null                                                        | CHECK `customer_kind='organization' OR country_code IS NULL`                                                                                                                                                                                                           | MAN, get:companies | D     | MAN     | K3  | FIN      |
| `blocked_scope`                                    | '' / marketing / profiling / all                                    | entspricht „Gesperrt“ in Navision; nur DSF                                                                                                                                                                                                                             | 50014              | D     | DSF     | K3  | PRIV     |
| `restricted_at`, `restriction_reason`              | timestamptz; art18 / dispute / legal_hold                           | Art. 18; CHECK `status <> 'restricted' OR restricted_at IS NOT NULL`                                                                                                                                                                                                   | 50014              | D     | DSF     | K3  | PRIV     |
| `marketing_objection_at`                           | timestamptz                                                         | Art. 21 Abs. 2                                                                                                                                                                                                                                                         | 50014              | D     | DSF     | K3  | PRIV     |
| `profiling_objection_at`                           | timestamptz                                                         | Art. 21 Abs. 1                                                                                                                                                                                                                                                         | 50014              | D     | DSF     | K3  | PRIV     |
| `erased_at`                                        | timestamptz                                                         | CHECK `(status='erased') = (erased_at IS NOT NULL)`                                                                                                                                                                                                                    | 50014              | D     | DSF     | K4  | PRIV     |
| `privacy_blocked`                                  | bool GENERATED STORED                                               | `status IN ('restricted','erased') OR blocked_scope='all'`                                                                                                                                                                                                             | –                  | D     | VIEW    | K3  | PRIV     |
| `marketing_blocked`                                | bool GENERATED STORED                                               | `privacy_blocked` (ausgeschrieben) OR `marketing_objection_at IS NOT NULL OR blocked_scope='marketing'`                                                                                                                                                                | –                  | D     | VIEW    | K3  | PRIV     |
| `profiling_blocked`                                | bool GENERATED STORED                                               | `marketing_blocked` (ausgeschrieben) OR `profiling_objection_at IS NOT NULL OR blocked_scope='profiling'`                                                                                                                                                              | –                  | D     | VIEW    | K3  | PRIV     |
| `is_test`, `is_internal`                           | bool GENERATED STORED                                               | `customer_class='test'` bzw. `'internal'`                                                                                                                                                                                                                              | –                  | D     | VIEW    | K4  | alle     |
| `created_at`, `last_modified_at`                   | timestamptz                                                         | Default `clock_timestamp()` bzw. Trigger. Bestandszeilen werden aus dem frühesten `ob_identity_cluster.created_at` des Debitors nachgetragen, sonst aus `observed_at`.                                                                                                 | –                  | D     | –       | K4  | –        |
| `created_in_run_row_id`, `last_profile_run_row_id` | uuid                                                                | Nachvollziehbarkeit (IR-Lauf `ob_import_run`, Lauf 50008)                                                                                                                                                                                                              | –                  | D     | IR/ATT  | K4  | –        |
| `observed_at`, `mapping_version`                   | vorhanden                                                           | –                                                                                                                                                                                                                                                                      | –                  | D     | IR      | K4  | –        |

### 3.2 Identität und Datenqualität (FlowFields, `v_customer_card`)

| Feld                                                                     | Typ                                                         | Regel                                                                                                                                    | Quelle                               | Rolle | Akt. | DS  | Zweck    |
| ------------------------------------------------------------------------ | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ----- | ---- | --- | -------- |
| `resolved_customer_no`                                                   | bigint                                                      | Überlebender                                                                                                                             | `v_openbeatz_customer_resolved`      | D     | VIEW | K3  | alle     |
| `identity_confidence`                                                    | sso_verified / manual_verified / rule_verified / unverified | Es gelten die Werte der Sicht, nicht die des Plans.                                                                                      | `v_openbeatz_customer_identity`      | D     | VIEW | K3  | ANA, SEG |
| `role_count_b/h/gh/c/s`                                                  | int                                                         | aktive Cluster-Mitglieder je Rolle, übernommen aus `buyer_count` … `sso_account_count`                                                   | `v_openbeatz_customer_identity`      | alle  | VIEW | K4  | ANA      |
| `is_buyer`, `is_holder`, `is_get_holder`, `is_chip_user`, `has_sso`      | bool                                                        | Rollenzähler > 0                                                                                                                         | wie oben                             | alle  | VIEW | K3  | SEG      |
| `is_prospect`                                                            | bool                                                        | Inhaber oder Chip-Nutzer ohne verkauftes Ticket als Käufer                                                                               | 50015                                | D     | KPI  | K3  | SEG      |
| `primary_role`                                                           | code                                                        | Rolle mit den meisten Editionen; bei Gleichstand B > H > C > GH > S                                                                      | 50016                                | D     | KPI  | K3  | SEG      |
| `first_seen_at`, `last_seen_at`                                          | timestamptz                                                 | min/max `observed_at` der aktiven Beobachtungen aktiver Mitglieder nicht stillgelegter Cluster                                           | 50061/50065/50066 über Definer-Sicht | alle  | VIEW | K3  | ANA      |
| `has_ticketpay`, `has_get_ticket`, `has_chip`, `has_cashless_normalized` | bool                                                        | Datenumfang                                                                                                                              | 50015-Kopf                           | D     | KPI  | K4  | ANA      |
| `sso_account`, `sso_linked_at`                                           | bool, ts                                                    | 50011 aktiv; `first_seen_at`                                                                                                             | 50011                                | S     | IR   | K3  | SEG      |
| `sso_last_login_at`, `digital_active`                                    | ts, bool                                                    | 50011 `last_seen_at`; Login in den letzten 12 Monaten                                                                                    | 50011                                | S     | VIEW | K3  | SEG      |
| `odoo_partner_linked`                                                    | bool                                                        | aktiver Link                                                                                                                             | 50069                                | O     | CON  | K3  | NL       |
| `odoo_partner_ref`                                                       | text `res.partner:<id>@<db>`                                | nur für segment_admin und privacy_officer, nie in der Lesersicht                                                                         | 50069                                | O     | CON  | K3  | NL, PRIV |
| `attribute_conflict_count`                                               | int                                                         | Anzahl der Merkmale mit Konflikt                                                                                                         | `v_customer_attribute_conflict`      | D     | VIEW | K4  | ANA      |
| `data_quality_flags`                                                     | text[] mit Zählern                                          | `dob_suspect`, `name_placeholder`, `chip_transfer_suspect`, `get_drift`, `shared_ticket`, `guest_list`: Anzahl der Beobachtungen je Flag | 50061 über Definer-Sicht             | alle  | VIEW | K4  | ANA      |

### 3.3 Merkmale (Katalog 50006; Werte in 50067 → 50012)

`value_code` wird durchgehend in Großbuchstaben gespeichert (CHECK in 4.5). Rollen stehen im Katalog mit ihren technischen Namen (`buyer`, `holder`, `get_holder`, `chip_user`, `sso_account`).

| Code                                          | Werte                                                       | Regel                                                                                                                                                                                                                                                                                                                      | Quelle und Rangfolge                                                                                             | Rolle       | Akt.   | DS      | Zweck                             |
| --------------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------- | ------ | ------- | --------------------------------- |
| `AGE_BAND_AT_EVENT` (Pflicht: `event_row_id`) | U16, 16-17, 18-20, 21-24, 25-29, 30-34, 35-44, 45+, UNKNOWN | volle Lebensjahre am Eventstart (50020), im Speicher berechnet. UNKNOWN bei `dob_sentinel`, `dob_implausible`, `dob_unparsed`, `dob_suspect` oder `holder_dob_is_buyers`.                                                                                                                                                  | C `dateOfBirth` 95,5 % > H `birthday` 92,2 % > GH > B 88,0 %; `age` nie                                          | C, H, GH, B | IR→ATT | K2      | SEG, OPS                          |
| `ADULT_AT_EVENT`                              | bool                                                        | Alter ≥ 18 am Eventstart                                                                                                                                                                                                                                                                                                   | wie oben                                                                                                         | C, H, GH, B | IR     | K3      | OPS                               |
| `AGE_BAND` (aktuell)                          | wie oben                                                    | das Band, in das `AGE_MIN_NOW` fällt (Untergrenze)                                                                                                                                                                                                                                                                         | abgeleitet                                                                                                       | D           | VIEW   | K2      | SEG                               |
| `AGE_MIN_NOW`                                 | int                                                         | max über Editionen von (`band_lower` + volle Jahre seit Eventstart); U16 → 0; nur UNKNOWN → NULL                                                                                                                                                                                                                           | abgeleitet                                                                                                       | D           | VIEW   | K3      | PRIV (Altersfilter)               |
| `GENDER`                                      | F / M / D / U                                               | m/Male → M, f/Female → F, d/Various → D, sonst U. Nie aus dem Vornamen, nie Schlüssel, nie Grundlage einer Anrede. D ist nie allein Segmentwert (Zellgröße).                                                                                                                                                               | C 83,6 % > H 85,0 % > GH (B 0 % entfällt)                                                                        | C, H, GH    | IR     | K2      | SEG (nur nach Freigabe F-P2)      |
| `COUNTRY`                                     | ISO2                                                        | aus der Anschrift; leer + fünfstellige PLZ → DE (`normCountry`). Das Zahlungsland gilt nie als Wohnsitz und dient nur als markierter Ersatz (`country_source='payment'`).                                                                                                                                                  | jüngste Edition, dann B 88,0 % = H 91,9 % > C 85,1 % > GH                                                        | B, H, C, GH | IR     | K3      | SEG                               |
| `POSTAL_AREA2`                                | `DE-00`…`DE-99`; `AT-1`…`AT-9`, `CH-1`…`CH-9`; sonst leer   | nie PLZ-5; H nur ohne `holder_address_is_buyers`                                                                                                                                                                                                                                                                           | wie `COUNTRY`                                                                                                    | B, H, C, GH | IR     | K2      | SEG                               |
| `STATE_CODE`, `DISTANCE_BAND`                 | Bundesland; 0-50, 50-150, 150-300, 300-500, 500+ km         | über 50009 und den Veranstaltungsort 50022                                                                                                                                                                                                                                                                                 | abgeleitet                                                                                                       | D           | VIEW   | K3      | SEG, OPS                          |
| `LANGUAGE`                                    | ISO 639-1 **in Großbuchstaben** (DE, EN, ES, FR, NL)        | jüngster Auftrag                                                                                                                                                                                                                                                                                                           | nur B `language_code` 100 %; später SSO-`locale`                                                                 | B           | IR     | K3      | SEG, NL                           |
| `EMAIL_STATUS`                                | VALID / INVALID / ROLE / SHARED / NONE                      | Die beste Rolle gewinnt.                                                                                                                                                                                                                                                                                                   | Schlüssel `person-email:v1`, Flags `email_invalid`/`email_role`/`email_is_buyers`, `ob_identity_key_stat.shared` | B, H, C     | IR     | K3      | SUP                               |
| `MOBILE_STATUS`                               | MOBILE / FIXED_LINE / OTHER / INVALID / NONE                | nur Verfügbarkeit, kein Versandrecht                                                                                                                                                                                                                                                                                       | `phone_type`, `phone_invalid`; B 80,2 %, H 85,0 %, C 83,6 %                                                      | B, H, C     | IR     | K3      | SUP                               |
| `EMAIL_VERIFIED`                              | bool                                                        | –                                                                                                                                                                                                                                                                                                                          | SSO `emailVerified`                                                                                              | S           | IR     | K3      | SEG                               |
| `ADDRESS_COMPLETE`, `DOB_PRESENT`             | bool                                                        | Schlüssel `person-name-address:v1` (Name plus vollständige Anschrift) bzw. `g-dob:v1` ohne `dob_sentinel`/`dob_suspect`                                                                                                                                                                                                    | 50062                                                                                                            | B, H, C     | IR     | K3      | SUP, ANA                          |
| `ACCRED_CLASS`                                | CREW / ARTIST / VENDOR / PRESS / STAFF / GUEST / NONE       | Freitext `data` wird im Speicher über die Regeltabelle (F-C1) klassifiziert. Signale: Sammelticket ≥ 10 Zuordnungen, Zuordnung ohne Ticket, native GET-Tickets mit `companyName`/`role` („Added by …“), Kategorie `ERL-EIN-AKK` → CREW/ARTIST, `ERL-EIN-GST` („Backstage Guest“, 436) → GUEST, Ausgabeart PERSONAL → STAFF | GET `role` 0 %, `data` 10,4 %, `companyName` ~0,6 %                                                              | C, GH       | IR     | K3      | OPS                               |
| `ORGANIZATION_FLAG`                           | bool                                                        | nie Debitorart ohne get:companies                                                                                                                                                                                                                                                                                          | TP `company_name` 0 %, GET `get_ticket.has_company_name`                                                         | alle        | IR     | K3      | FIN                               |
| `GUEST_LIST` (je Edition)                     | bool                                                        | Status invited oder free, Kanal sponsor, Ausgabeart GAESTELISTE                                                                                                                                                                                                                                                            | Auftrag, 50046                                                                                                   | B           | ATT    | K3      | ANA, OPS                          |
| `RAFFLE_TICKET` (je Edition)                  | bool                                                        | Ausgabeart GEWINNSPIEL                                                                                                                                                                                                                                                                                                     | 50046                                                                                                            | B, H        | ED     | K3      | SEG                               |
| `PRICE_GROUP` (je Edition)                    | ANWOHNER, KULTURPASS, CORPORATE_BENEFITS, GROUP …           | `customer_price_group_code` aus 50041 bzw. Codeklasse                                                                                                                                                                                                                                                                      | 0008 `item_catalog`                                                                                              | B           | ED     | K3      | SEG                               |
| `LEAD_SOURCE`                                 | Formular- bzw. UTM-Klasse                                   | erster Touch                                                                                                                                                                                                                                                                                                               | Odoo `form.submission`                                                                                           | O           | CON    | K3      | SEG                               |
| `SSO_INTERNAL`                                | bool                                                        | Ausschluss aus Kennzahlen und Marketing                                                                                                                                                                                                                                                                                    | SSO-Rollen                                                                                                       | S           | IR     | K3      | OPS                               |
| `BNPL_USER`                                   | bool                                                        | `payment_method_code IN ('KLPL','KLPOT')`                                                                                                                                                                                                                                                                                  | Auftrag                                                                                                          | B           | ED     | **K1**  | FIN; Marketing gesperrt bis F-CC5 |
| `ALCOHOL_TOBACCO_AFFINITY`                    | NONE / LOW / HIGH                                           | Anteil der Credits in `ERL-GAS-BIE/-WEI/-SPI/-ALK` und `ERL-HAN-TAB`; nur bei `AGE_MIN_NOW ≥ 18`                                                                                                                                                                                                                           | 50017                                                                                                            | C           | KPI    | **K1**  | PERS (F-CC5)                      |
| `CUSTOM_<code>`                               | je Definition                                               | JUNE Custom Fields; eine eigene 50006-Zeile je Feld, nie JSON                                                                                                                                                                                                                                                              | JUNE-Export, Odoo-Formular                                                                                       | O           | MAN    | je Feld | je Feld                           |

### 3.4 Kontaktfähigkeit und Einwilligung (Projektion aus Odoo; Master ist Odoo)

| Feld                                                                 | Typ                                                                                                       | Regel                                                                                                 | Quelle                             | Rolle | Akt. | DS  | Zweck    |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------- | ----- | ---- | --- | -------- |
| `consent_status[channel,purpose]`                                    | granted / denied / revoked / unknown / none                                                               | jüngster Consent-Eintrag (`record_kind='consent'`, `occurred_at DESC, entry_no DESC`)                 | 50013                              | O     | CON  | K3  | NL, SEG  |
| `consent_evidence_status`                                            | verified / legacy_unverified                                                                              | erst verlässlich, wenn E13 umgesetzt ist                                                              | 50013                              | O     | CON  | K3  | NL       |
| `consent_source`, `processing_source`                                | website_form / website_form_doi / ticketpay_checkout / june_import / sso_profile / manual / double_opt_in | Ledger `source`/`processing_source`                                                                   | 50013                              | O     | CON  | K3  | PRIV     |
| `consent_legal_basis`, `consent_text_version`, `consent_text_sha256` | code, text, hex64                                                                                         | Ledger                                                                                                | 50013                              | O     | CON  | K3  | PRIV     |
| `consent_at`, `consent_revoked_at`                                   | ts                                                                                                        | Ledger `occurred_at`, `revoked_at`                                                                    | 50013                              | O     | CON  | K3  | NL, PRIV |
| `doi_status`                                                         | none / pending / confirmed / expired / not_required                                                       | **neu in Odoo** (7.3 O2); jüngster Eintrag `record_kind='doi'`                                        | 50013                              | O     | CON  | K3  | NL       |
| `doi_requested_at`, `doi_confirmed_at`                               | ts                                                                                                        | neu                                                                                                   | 50013                              | O     | CON  | K3  | PRIV     |
| `unsubscribed_at`, `unsubscribe_source`                              | ts; link / reply / manual / complaint / form / blacklist / objection                                      | jüngster Eintrag `record_kind='unsubscribe'`; Blacklist-Hook (E19)                                    | 50013                              | O     | CON  | K3  | NL, PRIV |
| `suppressed[channel]`, `suppression_reason`                          | bool; hard_bounce / soft_bounce_rule / complaint / manual / provider                                      | Odoo `suppression` (heute nur hard_bounce/manual/provider)                                            | 50013                              | O     | CON  | K3  | NL       |
| `re_permission_required`                                             | bool                                                                                                      | `granted ∧ legacy_unverified` oder `doi_status='expired'`; **nur Prüfliste** (E16)                    | abgeleitet                         | D     | VIEW | K3  | PRIV     |
| `source_newsletter_signal_last`, `_at`                               | opt_in / opt_out / none; ts                                                                               | jüngstes Quellsignal, keine Einwilligung                                                              | 50068                              | B, H  | IR   | K3  | PRIV     |
| `marketing_min_age_ok[purpose]`                                      | bool                                                                                                      | `AGE_MIN_NOW ≥ purpose.min_age_years`; NULL gilt als nicht erfüllt                                    | abgeleitet                         | D     | VIEW | K3  | NL, SEG  |
| `email_reachable_preview`                                            | bool                                                                                                      | Formel 5.10; nur Vorschau                                                                             | abgeleitet                         | D     | VIEW | K3  | SEG      |
| `sms_reachable_preview`, `whatsapp_reachable_preview`                | bool                                                                                                      | wie oben, mit `MOBILE_STATUS='MOBILE'` und Kanal-Consent; WhatsApp erst mit eingerichtetem WABA-Konto | abgeleitet                         | D     | VIEW | K3  | SEG      |
| `contact_email`, `contact_mobile`, `contact_name`, `birthday_dm`     | –                                                                                                         | nur in `res.partner`; die Karte verweist nur. `birthday_dm` nur mit eigener Einwilligung (F-P5).      | Odoo                               | O     | –    | X   | NL       |
| `preferences_explicit` (Themen, Frequenz, Kanal)                     | Codes `PREF_*`                                                                                            | Odoo-Präferenzcenter (neu)                                                                            | 50013 (`record_kind='preference'`) | O     | CON  | K3  | PERS     |

### 3.5 Kalkuliert: Kauf und Umsatz (50016 je Edition, verdichtet in 50015)

**Kaufedition** ist jede Edition, in der der Debitor als B mindestens ein verkauftes Ticket nach 5.3 hat (Audit 4.9). Add-ons zählen zum Käufer und zur Edition des Elternauftrags.

| Feld                                                                                        | Typ                         | Regel                                                                                                                              | Quelle          | Rolle | Akt.   | DS           | Zweck    |
| ------------------------------------------------------------------------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------- | ----- | ------ | ------------ | -------- |
| `first_paid_order_at`, `last_paid_order_at`                                                 | ts                          | min/max bezahlter Hauptauftrag (5.2)                                                                                               | `v_fact_order`  | B     | KPI    | K3           | ANA, SEG |
| `acquisition_edition_no`, `acquisition_role`                                                | int; buyer/holder/chip_user | erste Kaufedition (B) oder erste Teilnahme (H/C)                                                                                   | Fakten          | D     | KPI    | K3           | ANA, SEG |
| `acquisition_channel`, `acquisition_campaign_code`, `acquisition_promo_class`               | code                        | erster Hauptauftrag                                                                                                                | `v_fact_order`  | B     | KPI    | K3           | ANA      |
| `first_edition_no`, `last_edition_no`                                                       | int                         | Kauf oder Teilnahme                                                                                                                | 50016           | D     | KPI    | K3           | SEG      |
| `editions_purchased_count`                                                                  | int                         | Anzahl Kaufeditionen                                                                                                               | 50016           | B     | KPI    | K3           | SEG      |
| `main_orders_count`, `addon_orders_count`                                                   | int                         | 5.2; Add-on zählt zum Elternauftrag                                                                                                | `v_fact_order`  | B     | ED/KPI | K3           | SEG      |
| `tickets_bought_count`                                                                      | int                         | 5.3, nur Artikel mit `item_kind='admission'`                                                                                       | `v_fact_ticket` | B     | ED/KPI | K3           | SEG      |
| `tickets_for_others_count`, `distinct_other_holders`                                        | int                         | Inhaber-Debitor ≠ Käufer; Inhaber `closed` ohne Kopie (E6)                                                                         | `v_fact_ticket` | B     | ED     | K3           | SEG      |
| `ticket_gross_cents`                                                                        | bigint                      | Σ `price_cents` verkaufter Tickets aller Kategorien (Eintritt und Zusatzartikel); nie Listenpreis                                  | `v_fact_ticket` | B     | ED/KPI | K4           | ANA      |
| `discount_cents`                                                                            | bigint                      | Σ (`original_price_cents` − `price_cents`), untere Grenze 0                                                                        | `v_fact_ticket` | B     | ED     | K4           | ANA      |
| `ticket_refund_cents`                                                                       | bigint                      | Ticket `refunded` bzw. Auftrag `refunded`/`chargeback_settled`                                                                     | Fakten          | B     | ED     | K4           | ANA      |
| `ticket_net_cents`                                                                          | bigint                      | brutto − Erstattung                                                                                                                | –               | B     | ED/KPI | K4           | SEG      |
| `customer_fee_cents`                                                                        | bigint                      | `ticket_fee_cents` + Gebührenaufträge GEB-KUN-*; **nie** der `tp_fee`-Betrag (Abrechnungsposten)                                   | Fakten          | B     | ED     | K4           | ANA      |
| `repersonalization_fee_cents`, `reperso_fee_payer`                                          | bigint, bool                | Kanal personalization_payment (GEB-KUN-UMP)                                                                                        | `v_fact_order`  | B     | ED     | K4           | ANA      |
| `resale_volume_cents`, `resale_in`                                                          | bigint, int                 | Kanal resale_payment; **nie** in net, CLV oder RFM                                                                                 | `v_fact_order`  | B     | ED     | K4           | ANA      |
| `resale_out`, `resale_seller_flag`                                                          | int, bool                   | Original mit Status `sold`                                                                                                         | `v_fact_ticket` | B/H   | ED     | K3           | SEG      |
| `repersonalized_out`, `repersonalized_in`                                                   | int                         | Status `repersonalized` bzw. Nachfolger                                                                                            | `v_fact_ticket` | H     | ED     | K3           | ANA      |
| `avg_order_value_cents`                                                                     | bigint                      | net / `main_orders_count`                                                                                                          | –               | B     | KPI    | K4           | SEG      |
| `aov_index`                                                                                 | numeric(5,2)                | Mittel über Editionen von (Auftragswert / Median der Edition)                                                                      | 50073           | B     | KPI    | K3           | SEG      |
| `order_value_band`                                                                          | V1…V5                       | Grenzen je Version; KPI-2026.1: < 100 €, 100–199 €, 200–299 €, 300–499 €, ≥ 500 €                                                  | 50007-Band      | B     | KPI    | K3           | SEG      |
| `max_group_size`, `group_organizer_flag`                                                    | int, bool                   | Tickets je Hauptauftrag ≥ `group_min_tickets` (5)                                                                                  | `v_fact_ticket` | B     | KPI    | K3           | SEG      |
| `free_invited_tickets_count`                                                                | int                         | invited/free/FREE TICKETS, Ausgabeart FREI/GAESTELISTE; nie Umsatz                                                                 | Fakten          | B/H   | ED     | K3           | OPS      |
| `cancelled_tickets_count`, `refund_flag`, `chargeback_flag`                                 | int, bool                   | Audit 4.4 (`deactivated` + `refunded`)                                                                                             | Fakten          | B     | ED     | K3           | ANA      |
| `abandoned_checkout_flag`                                                                   | bool                        | timedout/aborted ohne bezahlten Auftrag derselben Edition innerhalb von 48 h; invited ausgenommen                                  | `v_fact_order`  | B     | ED     | K3           | SEG      |
| `bought_current_edition`, `next_edition_purchased_flag`                                     | bool                        | Kauf in der Vorverkaufs-Edition (heute OB27)                                                                                       | 50016           | B     | KPI    | K3           | SEG      |
| `premium_ticket_flag`, `postal_delivery_flag`, `gift_package_flag`, `voucher_purchase_flag` | bool                        | `ticket_type='premium_ticket'` bzw. GEB-KUN-DRU; GEB-KUN-VER; GEB-KUN-GES; Kategorie `DUR-GSC`                                     | Fakten          | B     | ED     | K3           | SEG      |
| `voucher_redeemed_flag`, `promo_code_class`                                                 | bool, code                  | `used_code_hmac` → Codeklasse. Die Verbindung Einlösung ↔ Gutschein gibt es erst mit `code_hmac` (ticketpay-store `voucher_keys`). | Fakten          | B     | ED     | K3           | SEG      |
| `price_group_code`, `price_phase_class_min`                                                 | code, code                  | 50041 `customer_price_group_code`; kleinste Phasenklasse aus 50043 (FRUEHBUCHER … TAGESKASSE)                                      | `v_fact_ticket` | B     | ED     | K3           | SEG      |
| `payment_method_primary`                                                                    | Rohcode                     | häufigste Zahlart; FK erst mit 0012                                                                                                | `v_fact_order`  | B     | ED     | K3 (BNPL K1) | ANA      |
| `upgrade_flag`, `box_office_flag`                                                           | bool                        | Kategorie `ERL-UPG-TIC`; Phasenklasse TAGESKASSE bzw. Produkt „(Tageskasse)“                                                       | `v_fact_ticket` | B     | ED     | K3           | SEG      |
| `personalization_open_count`, `personalization_due_at`                                      | int, ts                     | Status open vor Frist; nur OPS                                                                                                     | `v_fact_ticket` | B/H   | ED     | K3           | OPS      |
| `ticket_downloaded_flag`                                                                    | bool                        | Quelle `ticket_downloads` 100 %, aber nicht im Store (F-M4)                                                                        | –               | H     | ED     | K3           | OPS      |

### 3.6 Kalkuliert: Besuch und Zutritt

| Feld                                                                            | Typ                                            | Regel                                                                                                                                                                                                                        | Quelle                                 | Rolle | Akt.   | DS  | Zweck    |
| ------------------------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ----- | ------ | --- | -------- |
| `attendance_source` (je Edition)                                                | tp_checkin / get_validation / both / none      | Spalte an 50020 (falls 0007 sie liefert), sonst Seed `ob_edition_attendance_source`                                                                                                                                          | Seed                                   | D     | ED     | K4  | ANA      |
| `participated` (je Edition)                                                     | bool                                           | gültige Eintrittsberechtigung (Audit 4.2: TP-Status approved/invited/free/payment_required, gebrückt mit GET `cancelled=false`) auf einem Artikel mit `item_kind='admission'` (also ohne `ERL-EIN-AKK`/`-BER`), als H oder C | `v_fact_ticket`, `v_fact_chip_session` | H, C  | ED     | K3  | SEG      |
| `attended` (je Edition)                                                         | bool, **NULL bei `none`**                      | Check-in in TP oder GET `TicketValidation` Ok                                                                                                                                                                                | Fakten                                 | H, C  | ED     | K3  | SEG      |
| `editions_participated_count`                                                   | int                                            | –                                                                                                                                                                                                                            | 50016                                  | H, C  | KPI    | K3  | SEG      |
| `editions_attended_count`, `editions_attended_known`                            | int                                            | Besuche; `_known` = messbare Editionen (OB24 nie)                                                                                                                                                                            | 50016                                  | H, C  | KPI    | K3  | SEG      |
| `consecutive_editions_participated`                                             | int                                            | Serie bis zur letzten Edition                                                                                                                                                                                                | 50016                                  | D     | KPI    | K3  | SEG      |
| `returning_buyer_flag`, `returning_visitor_flag`                                | bool                                           | Audit 4.9 (5.5)                                                                                                                                                                                                              | 50016                                  | D     | KPI    | K3  | SEG      |
| `editions_since_last_participation`, `days_since_last_order`, `tenure_editions` | int                                            | –                                                                                                                                                                                                                            | 50015                                  | D     | KPI    | K3  | SEG      |
| `tickets_held_count`                                                            | int                                            | gültig gehaltene Tickets                                                                                                                                                                                                     | `v_fact_ticket`                        | H     | ED     | K3  | SEG      |
| `no_show_count`                                                                 | int                                            | Teilnahme ohne Besuch, nur messbare Editionen                                                                                                                                                                                | 50016                                  | H, C  | KPI    | K3  | SEG      |
| `checkin_rate_holder_pct`                                                       | numeric                                        | eingecheckt / gültig gehalten (messbar)                                                                                                                                                                                      | 50016                                  | H     | KPI    | K3  | SEG      |
| `first_checkin_at`, `arrival_day_code`, `early_arrival_flag`                    | ts, DO/FR/SA/SO/ANREISE (50023), bool          | erste GET-`TicketValidation` je Session; früh = vor Festivalbeginn (OB26 ≈ 28,8 % der Sessions, im Probelauf zu bestätigen)                                                                                                  | `v_fact_chip_session`                  | C     | ED     | K3  | SEG, OPS |
| `checkin_days_count`                                                            | int                                            | Tage mit Einlass                                                                                                                                                                                                             | `v_fact_chip_session`                  | C     | ED     | K3  | ANA      |
| `days_after_presale_start`, `days_before_event`                                 | int                                            | erster Hauptauftrag ↔ `presale_starts_at` bzw. Eventstart (0007)                                                                                                                                                             | Fakten + 50020                         | B     | ED     | K3  | SEG      |
| `booking_window` / `_mode`                                                      | >300, 181-300, 91-180, 31-90, 8-30, 0-7, event | je Edition bzw. häufigstes Band (OB26: 26,9 / 15,0 / 19,8 / 16,6 / 10,8 / 7,3 / 3,6 %)                                                                                                                                       | –                                      | B     | ED/KPI | K3  | SEG      |
| `early_bird_flag`                                                               | bool                                           | Phasenklasse (50043) FRUEHBUCHER oder FRUEH, ersatzweise `days_after_presale_start ≤ v.early_bird_days`                                                                                                                      | –                                      | B     | ED     | K3  | SEG      |
| `purchase_daypart_mode`, `purchase_weekday_mode`                                | code                                           | häufigste Tageszeit bzw. häufigster Wochentag (für die Versandzeit)                                                                                                                                                          | `v_fact_order`                         | B     | KPI    | K3  | SEG      |

### 3.7 Kalkuliert: Gastro und Chip (nur C; Umsatz gehört dem Chip-Nutzer)

| Feld                                                      | Typ               | Regel                                                                                            | Quelle                | Rolle | Akt. | DS                                                 | Zweck |
| --------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------ | --------------------- | ----- | ---- | -------------------------------------------------- | ----- |
| `chip_sessions_count`                                     | int               | `DISTINCT` Session (`tag_session_hmac`); Kartentausch (`TagRestore`) wird verkettet              | `v_fact_chip_session` | C     | ED   | K3                                                 | SEG   |
| `pos_transactions_count`                                  | int               | Pos-Buchungen                                                                                    | –                     | C     | ED   | K4                                                 | ANA   |
| `cashless_spend_credits`                                  | numeric           | Σ SellProduct ohne Pfand, Top-up, Auszahlung, Trinkgeld und Spende (OB26 p50 70,6)               | –                     | C     | ED   | K4                                                 | SEG   |
| `cashless_spend_cents`                                    | bigint NULL       | erst nach Normalisierung                                                                         | –                     | C     | ED   | K4                                                 | SEG   |
| `cashless_spend_band`                                     | S1…S5             | Grenzen je Version; Vorschlag < 20, 20–69, 70–126, 127–209, ≥ 210 Credits                        | 50007-Band            | C     | KPI  | K3                                                 | SEG   |
| `spend_per_day_credits`                                   | numeric           | Ausgaben / `checkin_days_count`                                                                  | –                     | C     | KPI  | K4                                                 | ANA   |
| `topup_count`, `topup_cents`, `onsite_topup_method`       | int, bigint, code | TopupProduct (`DUR-GUT-AUF`); `payment_*` (get 0008)                                             | –                     | C     | ED   | K3                                                 | SEG   |
| `prepaid_credits`, `gift_credits_received`                | numeric           | `DUR-GUT-WAK` bzw. `MIN-FGU-*`; `real_credits`/`gift_credits`                                    | –                     | C     | ED   | K3                                                 | SEG   |
| `payout_flag`, `payout_cents`                             | bool, bigint      | OnlinePayout (`DUR-GUT-AUS`, laut Artikelplan noch nicht beobachtet); kein Umsatz                | –                     | C     | ED   | K3                                                 | SEG   |
| `deposit_net_positions`                                   | int               | Pfand ausgegeben − zurück (`DUR-PFW-*`)                                                          | –                     | C     | ED   | K4                                                 | ANA   |
| Ausgaben je Erlösklasse                                   | 50017             | `ERL-GAS-*`, `ERL-HAN-MER/-WAR`, `ERL-ZUS-*`                                                     | –                     | C     | ED   | K3; `ERL-GAS-BIE/-WEI/-SPI/-ALK`, `ERL-HAN-TAB` K1 | SEG   |
| `merch_buyer_flag`, `breakfast_flag`, `service_user_flag` | bool              | `ERL-HAN-MER`; `ERL-GAS-FRU` oder Breakfast Club (`ERL-GAS-VOR`); `ERL-ZUS-DIE`                  | 50017                 | C     | KPI  | K3                                                 | SEG   |
| `top_fnb_class`                                           | code              | größter Anteil an `ERL-GAS-*`; Alkoholklassen nur bei `AGE_MIN_NOW ≥ 18`, sonst AFG oder UNKNOWN | 50017                 | C     | KPI  | **K1**, wenn alkoholbezogen                        | PERS  |
| `chip_transfer_suspect_count`                             | int               | Flag aus dem IR-Lauf                                                                             | 50061                 | C     | KPI  | K4                                                 | ANA   |
| `preferred_area`                                          | code              | häufigste Site-Area; erst nach fachlicher Prüfung (Audit H1)                                     | –                     | C     | KPI  | K3                                                 | ANA   |

### 3.8 Präferenzen (abgeleitet; Kategorien laut Artikelplan 3.5)

| Feld                                                           | Typ                             | Regel                                                                                                             | Quelle         | Rolle | Akt.   | DS    | Zweck |
| -------------------------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------- | ----- | ------ | ----- | ----- |
| `preferred_item_category_code`, `preferred_category_share_pct` | code20, numeric                 | 5.8. Nur `ERL-*`, **ohne** Alkohol- und Tabakkategorien (diese nur in K1-Feldern), ohne `GEB-*`, `DUR-*`, `MIN-*` | 50017          | D     | KPI    | K3    | SEG   |
| `top_categories`                                               | code20[3]                       | Rang 1–3, gleicher Filter                                                                                         | 50017          | D     | KPI    | K3    | SEG   |
| `preferred_ticket_type`                                        | WEEKEND / TWO_DAY / DAY / GUEST | `ERL-EIN-WE` / `-2T` / `-1T` / `-GST`                                                                             | 50017          | B/H   | KPI    | K3    | SEG   |
| `preferred_festival_day`                                       | FR / SA / SO                    | Gültigkeit der Tagestickets (50023) + `arrival_day_code`                                                          | –              | D     | KPI    | K3    | SEG   |
| `vip_flag`                                                     | bool                            | Artikelmerkmal BEREICH = VIP (50034/50035) an `ERL-EIN-*` oder Kategorie `ERL-UPG-VIP`                            | 50017          | B/H   | ED/KPI | K3    | SEG   |
| `camping_flag`, `camping_type`                                 | bool, code                      | `ERL-CMP-*` (STP, GLA, MIE, SAN, STR)                                                                             | 50017          | B/H   | ED/KPI | K3    | SEG   |
| `day_ticket_only_flag`                                         | bool                            | nur `ERL-EIN-1T/-2T` in der Edition                                                                               | 50017          | B/H   | ED     | K3    | SEG   |
| `parking_flag`, `bus_flag`                                     | bool                            | `ERL-ZUS-MOB` nach Artikelmerkmal (TicketPAY hat laut Artikelplan keinen Parkartikel; Quelle GET)                 | 50017          | B/H   | ED     | K3    | SEG   |
| `locker_flag`, `experience_flag`, `fnb_preorder_flag`          | bool                            | `ERL-ZUS-SCH`, `ERL-ZUS-ERL`, `ERL-GAS-VOR`                                                                       | 50017          | B/H   | ED     | K3    | SEG   |
| `preferred_channel`                                            | code                            | häufigster Kanal der Hauptaufträge                                                                                | `v_fact_order` | B     | KPI    | K3    | SEG   |
| `preferred_payment_method_code`                                | Rohcode                         | Marketing nur als Gruppe CARD/WALLET/INVOICE; BNPL ist K1                                                         | `v_fact_order` | B     | KPI    | K3/K1 | ANA   |
| `preferred_language`                                           | ISO                             | = `LANGUAGE`                                                                                                      | 50012          | B     | VIEW   | K3    | SEG   |
| `ticket_delivery_preference`                                   | print / premium / postal        | `ticket_type`, Gebühren                                                                                           | –              | B     | KPI    | K3    | SEG   |

### 3.9 Scores, RFM und CLV (50015; Version 50007)

RFM wird nur für Debitoren mit `frequency_value ≥ 1` berechnet.

| Feld                                           | Typ                                                                                                     | Regel                                                                                                                           | Quelle     | Rolle | Akt. | DS                 | Zweck     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------- | ----- | ---- | ------------------ | --------- |
| `lifecycle_stage`                              | EXCLUDED / GUEST_ONLY / PROSPECT / NEW / REACTIVATED / LOYAL / RETURNING / LAPSED / LOST / CONTACT_ONLY | 5.6                                                                                                                             | 50015      | D     | KPI  | K3                 | SEG       |
| `lifecycle_stage_prev`, `lifecycle_changed_at` | code, date                                                                                              | vorheriger Snapshot (Journey-Trigger)                                                                                           | 50015      | D     | KPI  | K3                 | SEG       |
| `recency_editions`, `recency_days`             | int                                                                                                     | 5.7                                                                                                                             | 50015      | B     | KPI  | K3                 | SEG       |
| `frequency_value`                              | int                                                                                                     | Anzahl Kaufeditionen                                                                                                            | 50015      | B     | KPI  | K3                 | SEG       |
| `monetary_cents`                               | bigint                                                                                                  | `ticket_net` der letzten n Editionen; Cashless nur bei `ticket_net_plus_cashless` und nur normalisiert; ohne Resale, ohne Gäste | 50015      | B     | KPI  | K4                 | SEG       |
| `r_score`, `f_score`, `m_score`                | 1–5                                                                                                     | feste Grenzen je Version                                                                                                        | 50007      | B     | KPI  | K3                 | SEG       |
| `rfm_code`, `rfm_segment_code`                 | `545`; CHAMPION, LOYAL, POTENTIAL, NEW, AT_RISK, HIBERNATING, LOST                                      | `ob_kpi_calc_version_rfm_map`                                                                                                   | 50007      | B     | KPI  | K3                 | SEG       |
| `clv_realized_cents`                           | bigint                                                                                                  | `ticket_net` + `customer_fee` + `cashless_spend_cents` (nur normalisiert)                                                       | 50015      | D     | KPI  | K4                 | ANA       |
| `clv_band`                                     | CLV1…CLV5                                                                                               | Grenzen je Version                                                                                                              | 50007-Band | D     | KPI  | K3                 | SEG       |
| `clv_expected_next_cents`                      | bigint                                                                                                  | regelbasiert: Retentionsquote von Kohorte und Phase (50073) × Ø-Wert je Edition; kein ML                                        | 50073      | D     | KPI  | **K1** (Profiling) | PERS      |
| `churn_risk_band`                              | LOW / MID / HIGH                                                                                        | Phase × Recency × `engagement_band`                                                                                             | 50015      | D     | KPI  | K3                 | SEG       |
| `upsell_candidate`                             | NONE / VIP / CAMPING / DAY_TO_WEEKEND                                                                   | aus Präferenzen und Kaufmuster                                                                                                  | 50015      | D     | KPI  | K3                 | SEG       |
| `score_explained`                              | 50072-Zeilen                                                                                            | 3.12                                                                                                                            | 50072      | D     | KPI  | K4                 | PRIV, ANA |

### 3.10 Marketing-Herkunft, Attribution und Engagement

| Feld                                                                | Typ                                                             | Regel                                                                                   | Quelle         | Rolle | Akt.   | DS  | Zweck |
| ------------------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------- | -------------- | ----- | ------ | --- | ----- |
| `campaign_code_first`, `campaign_code_last`                         | code                                                            | Auftrag `campaign_code` (2,4 %), nur bei eindeutiger `campaign_row_id`                  | `v_fact_order` | B     | ED/KPI | K3  | SEG   |
| `promo_code_class_first`, `promo_code_class_last`, `code_user_flag` | code, bool                                                      | `used_code_hmac` (19,7 %) → Klasse, nie der Code                                        | `v_fact_order` | B     | ED/KPI | K3  | SEG   |
| `shop_first`                                                        | code                                                            | `tp_shop`                                                                               | `v_fact_order` | B     | KPI    | K3  | ANA   |
| `lead_source_code`, `first_utm_source/medium/campaign`              | code                                                            | Odoo `form.submission` (UTM-Felder vorhanden), erster Touch                             | 50013/50012    | O     | CON    | K3  | SEG   |
| `last_touch_campaign_code`, `attributed_revenue_cents`              | code, bigint                                                    | Odoo `campaign.attribution` (last_touch)                                                | 50070          | O     | ENG    | K3  | ANA   |
| `last_delivered_at`, `delivered_count_90d`, `delivered_ever`        | ts, int, **bool**                                               | `delivered` bzw. `mailing.trace`                                                        | 50070          | O     | ENG    | K3  | SEG   |
| `campaigns_received_30d/90d`, `last_campaign_at`                    | int, ts                                                         | `campaign.recipient` gesendet bzw. `delivery.event` `accepted` (für die Frequenzgrenze) | 50070          | O     | ENG    | K3  | NL    |
| `hard_bounce_count`, `last_hard_bounce_at`                          | int, ts                                                         | `hard_bounce`                                                                           | 50070          | O     | ENG    | K3  | NL    |
| `soft_bounce_consecutive`, `last_soft_bounce_at`                    | int, ts                                                         | Folge seit dem letzten `delivered`                                                      | 50070          | O     | ENG    | K3  | NL    |
| `reply_count`, `last_reply_at`, `open_reply`                        | int, ts, bool                                                   | `delivery.reply`                                                                        | 50070          | O     | ENG    | K3  | SUP   |
| `last_open_at`, `open_count_12m`                                    | ts, int                                                         | **neuer Ereignistyp** `open`; wegen Apple MPP nur schwaches Signal                      | 50070          | O     | ENG    | K3  | SEG   |
| `last_click_at`, `click_count_12m`                                  | ts, int                                                         | **neuer Ereignistyp** `click`                                                           | 50070          | O     | ENG    | K3  | SEG   |
| `complaint_at`                                                      | ts                                                              | **neuer Ereignistyp** `complaint` → sofortige Sperre                                    | 50070          | O     | ENG    | K3  | NL    |
| `engagement_band`                                                   | ACTIVE / WARM / PASSIVE / UNENGAGED / NEVER_MAILED / SUPPRESSED | 5.10                                                                                    | 50070          | D     | VIEW   | K3  | SEG   |
| `ab_test_group`, `journey_state`                                    | –                                                               | nur in Odoo, keine Projektion                                                           | Odoo           | O     | –      | K3  | PERS  |

### 3.11 Segmente

| Feld                                      | Typ                                         | Regel                                                                                                                                | Quelle                     | Rolle | Akt. | DS  | Zweck |
| ----------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------- | ----- | ---- | --- | ----- |
| `segments_current[]`                      | Code@Version, `joined_at`, `matched_groups` | offene Intervalle                                                                                                                    | `v_segment_member_current` | D     | SEG  | K3  | SEG   |
| `segment_count`, `last_segment_change_at` | int, ts                                     | –                                                                                                                                    | 50052                      | D     | SEG  | K4  | SEG   |
| `holdout[segment]`                        | bool                                        | deterministisch: `(('x' \|\| substr(md5(customer_no::text \|\| ':' \|\| segment_code), 1, 8))::bit(32)::bigint % 100) < holdout_pct` | 50052                      | D     | SEG  | K4  | SEG   |
| `export_status_odoo[segment]`             | exported / pending / unlinked / blocked     | 50053 + 50069 + 50071                                                                                                                | –                          | D     | SEG  | K4  | SEG   |

### 3.12 Datenschutz und Erklärung

| Feld                                                       | Typ               | Regel                                                                                                                                                                                                                       | Quelle | Akt. | DS  | Zweck                             |
| ---------------------------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ---- | --- | --------------------------------- |
| `open_privacy_request_kind`, `open_privacy_request_due_at` | code, date        | 50014 mit `status IN ('open','in_progress')`                                                                                                                                                                                | 50014  | DSF  | K3  | PRIV                              |
| `last_access_report_at`                                    | ts                | Art. 15                                                                                                                                                                                                                     | 50014  | DSF  | K4  | PRIV                              |
| `retention_until_min`                                      | date              | Minimum über 50012, 50015 und 50067                                                                                                                                                                                         | –      | VIEW | K4  | PRIV                              |
| `explain_*` (50072)                                        | typisierte Zähler | je `kpi_code`: `input_documents`, `input_fact_rows`, `editions_considered`, `excluded_test`, `excluded_guest`, `excluded_accred`, `excluded_resale`, `excluded_unmeasurable_edition`, `rule_ref`, `winner_observation_role` | 50072  | KPI  | K4  | PRIV (Art. 15 Abs. 1 lit. h), ANA |

---

## 4 Tabellen, Sichten und Migration `0011_customer_card`

### 4.1 Objekte aus dem Plan

| Nr.          | Objekt                                                                   | Schema                     | Migration               | Anmerkung                                                                                                                                                                                                                                                                                |
| ------------ | ------------------------------------------------------------------------ | -------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 50005        | `ob_processing_purpose`                                                  | openbeatz                  | 0011                    | zusätzliche Felder `is_marketing`, `profiling`, `min_age_years`, `min_cell_size`, `legal_basis_code`, `requires_doi`, `allowed_sensitivity`                                                                                                                                              |
| 50006        | `ob_customer_attribute_def`                                              | openbeatz                  | 0011                    | zusätzliche Felder `source_rank jsonb` (Rolle → Rang, Gleichrang erlaubt), `ordering_mode` (`edition_first`/`precedence_first`), `value_type` (code/bool/int), `allowed_values text[]`, `int_min`/`int_max`, `sensitivity`, `retention_months`, `default_purpose_code`, `requires_event` |
| 50007        | `ob_kpi_calc_version` + `_rfm_map`, **neu** `_lifecycle_map` und `_band` | openbeatz_analytics        | 0010 (sonst 0011)       | Bandgrenzen je Version (analytics N3)                                                                                                                                                                                                                                                    |
| 50008        | `ob_calc_run`                                                            | openbeatz_sync             | 0010 (sonst 0011)       | zusätzlich `ir_run_row_id`                                                                                                                                                                                                                                                               |
| 50009        | `ob_postal_area`                                                         | openbeatz                  | 0011                    | PLZ-2 → Land, Bundesland, Koordinate des Schwerpunkts; mit Lizenzangabe                                                                                                                                                                                                                  |
| 50010        | `ob_customer`                                                            | openbeatz                  | Erweiterung in 0011     | 3.1                                                                                                                                                                                                                                                                                      |
| 50011        | `ob_customer_identity`                                                   | openbeatz                  | unverändert             | nur `sso_user`                                                                                                                                                                                                                                                                           |
| 50012        | `ob_customer_attribute_entry`                                            | openbeatz                  | 0011                    | Debitor × Merkmal × Lauf, append-only                                                                                                                                                                                                                                                    |
| 50013        | `ob_customer_consent_projection`                                         | openbeatz                  | 0011                    | Bezug über 50069                                                                                                                                                                                                                                                                         |
| 50014        | `ob_privacy_request`                                                     | openbeatz                  | 0011                    | Art. 15/16/17/18/21                                                                                                                                                                                                                                                                      |
| 50015        | `ob_customer_kpi_snapshot`                                               | openbeatz_analytics        | 0010 + Spalten aus 0011 | zusätzlich `ir_run_row_id` und die Felder aus 3.5–3.9                                                                                                                                                                                                                                    |
| 50016        | `ob_customer_event_stat`                                                 | openbeatz_analytics        | 0010 + Spalten aus 0011 | zusätzlich `ir_run_row_id`, `edition_no`                                                                                                                                                                                                                                                 |
| 50017        | `ob_customer_event_category_stat`                                        | openbeatz_analytics        | 0010                    | –                                                                                                                                                                                                                                                                                        |
| 50018, 50019 | `ob_identity_edge`, `ob_customer_merge_log`                              | openbeatz_identity         | 0006 (umgesetzt)        | unverändert                                                                                                                                                                                                                                                                              |
| 50050–50054  | Segmentkopf, Regelzeile, Zugehörigkeit, Export, Feldkatalog              | openbeatz / openbeatz_sync | 0011                    | 50054 ist der einzige Feldkatalog für Karte, Segment und Export.                                                                                                                                                                                                                         |

### 4.2 Neue Nummern (verbindlich ab 50067)

| Nr.         | Objekt                                                                                                                                                                                                | Schema              | Art                   | Schreiber           |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | --------------------- | ------------------- |
| **50067**   | `ob_observation_attribute` (Beobachtungsmerkmal)                                                                                                                                                      | openbeatz_identity  | Posten je Beobachtung | IR-Lauf             |
| **50068**   | `ob_consent_source_signal` (Quell-Einwilligungssignal)                                                                                                                                                | openbeatz_identity  | append-only           | IR-Lauf             |
| **50069**   | `ob_customer_odoo_link` (Debitor ↔ `res.partner`)                                                                                                                                                     | openbeatz_link      | Verknüpfung           | `odoo_contact_sync` |
| **50070**   | `ob_customer_engagement_entry` (Zustellung, Interaktion, Abmeldung; nur Codes)                                                                                                                        | openbeatz           | append-only           | `engagement_import` |
| **50071**   | `ob_segment_odoo_target` (Segmentversion ↔ Odoo-Segment, Delta-Stand)                                                                                                                                 | openbeatz_sync      | Einrichtung und Stand | `segment_export`    |
| **50072**   | `ob_customer_kpi_explain_line` (Erklärzeile)                                                                                                                                                          | openbeatz_analytics | gemeinsam mit 50015   | `customer_kpi`      |
| **50073**   | `ob_cohort_statistic` (nur Aggregat, k-Unterdrückung)                                                                                                                                                 | openbeatz_analytics | Snapshot              | `customer_kpi`      |
| **50074**   | `ob_customer_profile_export_entry` (freigegebene Kartenfelder → Odoo-Profil)                                                                                                                          | openbeatz_sync      | append-only           | `profile_export`    |
| 50075       | reserviert: `ob_erasure_block`, **nur** falls F-CC9 eine Sperre auch für neue Quelldatensätze verlangt. Die Sperre für bekannte Quelldatensätze besteht bereits über den Beobachtungsstatus `erased`. | –                   | –                     | –                   |
| 50076       | reserviert: `ob_promo_code_class`, nur falls nicht in 0012                                                                                                                                            | –                   | –                     | –                   |
| 50077       | reserviert: `ob_customer_price_group`, nur falls nicht in 0008                                                                                                                                        | –                   | –                     | –                   |
| 50078–50079 | reserviert (manuelle Kundenkennzeichen, Präferenzcenter)                                                                                                                                              | –                   | –                     | –                   |

Der Beziehungsposten zwischen Personen wird nicht gebaut (E6).

### 4.3 Sichten

Alle Sichten liegen in `openbeatz_analytics`, mit `security_barrier = true` und `security_invoker = false`, ohne HMAC und nur mit Debitornummer.

| Sicht                                                                         | Inhalt                                                                                                         | Leser                                                     |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `v_customer_card`                                                             | eine Zeile je überlebendem Debitor (`status NOT IN ('merged','erased')`), Inhalte 3.1–3.12, **ohne K1 und A9** | marketing_reader                                          |
| `v_customer_card_restricted`                                                  | wie oben, zusätzlich K1                                                                                        | nur Segmentauswerter mit Zweckprüfung und privacy_officer |
| `v_customer_attribute_current`                                                | Gewinner je Merkmal                                                                                            | profile_writer, Auswerter                                 |
| `v_customer_attribute_conflict`                                               | ≥ 2 unterschiedliche Werte gleichen Rangs (bei `edition_first` je Edition)                                     | Datenqualität                                             |
| `v_customer_contact_point`                                                    | `email_status`, `mobile_status`, `address_complete`, `email_verified`, `email_is_buyers`                       | marketing_reader                                          |
| `v_customer_consent_current`                                                  | jüngster Stand je Kanal und Zweck, getrennt nach Consent, DOI und Abmeldung; Sperre                            | marketing_reader                                          |
| `v_customer_reachability_preview`                                             | `*_reachable_preview`                                                                                          | marketing_reader                                          |
| `v_customer_engagement_current`                                               | Aggregate aus 50070 + `engagement_band`                                                                        | marketing_reader                                          |
| `v_customer_kpi_latest`, `v_customer_kpi_history`                             | jüngster Snapshot der aktiven Version bzw. Stand zum Monatsultimo                                              | reader                                                    |
| `v_customer_kpi_explain`                                                      | 50072                                                                                                          | reader, privacy_officer                                   |
| `v_customer_edition_timeline`                                                 | 50016 je Edition (Reiter „Lebenslauf“)                                                                         | reader                                                    |
| `v_cohort_retention`                                                          | 50073, nur Zellen ≥ k                                                                                          | reader                                                    |
| `v_segment_member_current`, `v_segment_membership_interval`, `v_segment_size` | Größen < k erscheinen als `<k`                                                                                 | marketing_reader                                          |
| `v_openbeatz_customer_overview` (neu)                                         | gruppiert über `v_openbeatz_customer_resolved`, ohne `merged`/`erased`                                         | reader                                                    |

### 4.4 Faktenvertrag (Voraussetzung, geliefert von 0010 bzw. vom Projektor)

`obstore` kann die Quell-Stores nicht joinen. Die Kennzahljobs lesen deshalb **nur** die folgenden Sichten. Diese werden über die Belege 50100–50121 und `ob_posting_line` gebaut.

| Sicht                                                                 | Spalten                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `v_fact_order`                                                        | `order_row_id`, `buyer_customer_row_id`, `main_order_row_id` (= Eltern- oder eigener Auftrag), `main_buyer_customer_row_id`, `event_row_id`, `edition_no`, `event_kind`, `is_test`, `status`, `paid`, `channel`, `parent_order_row_id`, `created_at`, `amount_cents`, `payment_method_code`, `campaign_code`, `campaign_row_id`, `promo_code_class`, `has_voucher_fee`, `has_gift_fee`, `has_postal_fee`, `has_premium_fee`                                                                                                               |
| `v_fact_ticket`                                                       | `ticket_row_id`, `order_row_id`, `holder_customer_row_id` (nur `closed` ohne Kopie, sonst NULL), `status`, `ticket_channel`, `parent_ticket_row_id`, `price_cents`, `original_price_cents`, `ticket_fee_cents`, `item_category_code` (50033, über die Zuordnung 50038), `item_kind`, `issue_type_code` (50046), `price_phase_class` (50043), `price_group_code` (50041), `is_vip_area`, `day_codes`, `valid_entitlement`, `get_cancelled`, `checked_in_tp`, `personalization_open`, `personalization_due_at`, `ticket_type`, `edition_no` |
| `v_fact_chip_session`                                                 | `session_row_id` (OB25 und OB26 über `tag_session_hmac`), `chip_customer_row_id` (primäre Zuordnung), `ticket_row_id`, `event_row_id`, `edition_no`, `first_validation_at`, `validation_days`, `spend_credits`, `spend_cents_normalized`, `topup_count`, `topup_cents`, `onsite_topup_method`, `prepaid_credits`, `gift_credits`, `payout_cents`, `deposit_net_positions`, `accred_class`                                                                                                                                                 |
| `v_fact_chip_category`                                                | `session_row_id`, `item_category_code`, `revenue_class`, `quantity`, `credits`, `credits_normalized_cents`                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `ob_event.attendance_source` bzw. Seed `ob_edition_attendance_source` | OB22/OB23 `tp_checkin`, OB24 `none`, OB25 `get_validation`, OB26 `both`, OB27 offen                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

- `edition_no` ordnet Event 109885 der Edition OB25 zu (50024, Rolle `secondary_ticketing`) und schließt 108756 aus.
- `issue_type_code` BARRIEREFREI wird an den Faktensichten für die Kennzahljobs auf NULL gesetzt (E28).
- Optional liefert der Analyse-Entwurf eine Timeline (`ob_customer_timeline_entry`, eine Zeile je fachlichem Ereignis mit Belegverweis). Dann werden die drei Faktensichten als Projektionen dieser Timeline definiert.

**Blocker B-KPI:** Die Belege 50100–50121 haben nach der Umnummerierung keine Migration mehr (früher `sales_documents` 0009 und `chip_session_links` 0010). Solange sie fehlen, liefert 0011 nur Tabellen und Sichten, und alle Kennzahlen bleiben leer (F-CC1).

### 4.5 DDL-Kernstücke

Es gelten die Konventionen des Repos:

- `row_id uuid PRIMARY KEY DEFAULT gen_random_uuid()` und `UNIQUE (tenant_key,row_id)`.
- Fremdschlüssel sind zusammengesetzt über `(tenant_key, …_row_id)`.
- `ENABLE`/`FORCE ROW LEVEL SECURITY` mit der Policy `tenant_isolation` (Muster 0006:949-975).
- Posten sind append-only über einen Trigger nach dem Muster von `openbeatz_ledger.reject_posting_mutation()`. Er lässt Änderungen nur zu, wenn `current_setting('openbeatz.privacy_erase', true) = 'on'` gilt; diese Einstellung setzt nur `execute_privacy_request` lokal.
- Wegen der Default Privileges (Writer erhält SELECT/INSERT/UPDATE auf jede neue Tabelle) sind diese Trigger Pflicht und kein Zusatz.
- HMAC-Werte haben den CHECK `^[a-f0-9]{64}$`.

```sql
-- 50010
ALTER TABLE openbeatz.ob_customer
  DROP CONSTRAINT ob_customer_status_valid,
  ADD  CONSTRAINT ob_customer_status_valid
       CHECK (status IN ('active','inactive','archived','merged','restricted','erased')),
  DROP CONSTRAINT ob_customer_source_of_truth_valid,
  ADD  CONSTRAINT ob_customer_source_of_truth_valid
       CHECK (source_of_truth IN ('manual','get','ticketpay','mixed','sso','odoo')),
  ADD COLUMN customer_class text NOT NULL DEFAULT 'consumer'
       CHECK (customer_class IN ('consumer','guest_only','accredited','organization','internal','test')),
  ADD COLUMN customer_class_source text NOT NULL DEFAULT 'derived'
       CHECK (customer_class_source IN ('derived','manual')),
  ADD COLUMN blocked_scope text NOT NULL DEFAULT ''
       CHECK (blocked_scope IN ('','marketing','profiling','all')),
  ADD COLUMN restricted_at timestamptz,
  ADD COLUMN restriction_reason text CHECK (restriction_reason IN ('art18','dispute','legal_hold')),
  ADD COLUMN marketing_objection_at timestamptz,
  ADD COLUMN profiling_objection_at timestamptz,
  ADD COLUMN erased_at timestamptz,
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ADD COLUMN last_modified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ADD COLUMN created_in_run_row_id uuid,
  ADD COLUMN last_profile_run_row_id uuid,
  ADD COLUMN privacy_blocked boolean GENERATED ALWAYS AS
       (status IN ('restricted','erased') OR blocked_scope = 'all') STORED,
  ADD COLUMN marketing_blocked boolean GENERATED ALWAYS AS
       (status IN ('restricted','erased') OR blocked_scope IN ('all','marketing')
        OR marketing_objection_at IS NOT NULL) STORED,
  ADD COLUMN profiling_blocked boolean GENERATED ALWAYS AS
       (status IN ('restricted','erased') OR blocked_scope IN ('all','marketing','profiling')
        OR marketing_objection_at IS NOT NULL OR profiling_objection_at IS NOT NULL) STORED,
  ADD COLUMN is_test boolean GENERATED ALWAYS AS (customer_class = 'test') STORED,
  ADD COLUMN is_internal boolean GENERATED ALWAYS AS (customer_class = 'internal') STORED,
  ADD CONSTRAINT ob_customer_display_name_neutral_valid CHECK (
       (customer_kind IN ('person','unknown') AND display_name ~ '^Kunde [0-9]+$')
    OR (customer_kind = 'organization' AND display_name !~ '@')),
  ADD CONSTRAINT ob_customer_country_org_only_valid
       CHECK (customer_kind = 'organization' OR country_code IS NULL),
  ADD CONSTRAINT ob_customer_erased_valid CHECK ((status = 'erased') = (erased_at IS NOT NULL)),
  ADD CONSTRAINT ob_customer_restricted_valid
       CHECK (status <> 'restricted' OR (restricted_at IS NOT NULL AND restriction_reason IS NOT NULL));
-- Bestand: created_at aus min(ob_identity_cluster.created_at) je Debitor nachtragen, sonst observed_at.
-- Trigger ob_customer_privacy_fields_guard: Änderungen an status IN ('restricted','erased'), blocked_scope,
-- restricted_*, *_objection_at und erased_at nur bei openbeatz.privacy_request_row_id gesetzt
-- (SET LOCAL in execute_privacy_request); sonst RAISE. Grund: der Writer hat UPDATE auf ob_customer.
-- Vorher prüfen: bestehende Zeilen erfüllen den display_name-CHECK (persist.ts:1026 schreibt 'Kunde <Nr>').
```

```sql
-- 50061 Qualitätsflags ergänzen (get_drift, chip_transfer_suspect sind schon vorhanden)
ALTER TABLE openbeatz_identity.ob_identity_observation
  DROP CONSTRAINT ob_identity_observation_flags_valid,
  ADD  CONSTRAINT ob_identity_observation_flags_valid CHECK (quality_flags <@ ARRAY[
    'email_invalid','email_role','email_is_buyers','dob_suspect','dob_sentinel','dob_implausible',
    'dob_unparsed','phone_invalid','name_placeholder','organization','personalized','get_drift',
    'chip_transfer_suspect',
    'holder_dob_is_buyers','holder_address_is_buyers','shared_ticket','accredited','guest_list']::TEXT[]);
```

```sql
-- 50067 Beobachtungsmerkmal
CREATE TABLE openbeatz_identity.ob_observation_attribute (
  row_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key text NOT NULL,
  observation_row_id uuid NOT NULL,          -- FK 50061 (tenant_key, row_id)
  attribute_code text NOT NULL,              -- FK 50006
  event_row_id uuid,                         -- Pflicht bei requires_event (Trigger über 50006)
  value_code text CHECK (value_code ~ '^[A-Z0-9][A-Z0-9_+\-]{0,31}$' AND value_code !~ '[0-9]{5,}'),
  value_bool boolean,
  value_int integer,                         -- Grenzen int_min/int_max aus 50006 (Trigger)
  quality_flags text[] NOT NULL DEFAULT '{}',
  normalizer_version integer NOT NULL CHECK (normalizer_version > 0),
  ir_run_row_id uuid NOT NULL,               -- FK ob_import_run
  derived_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT ob_observation_attribute_one_value_valid CHECK (num_nonnulls(value_code, value_bool, value_int) = 1),
  CONSTRAINT ob_observation_attribute_tenant_row_unique UNIQUE (tenant_key, row_id)
);
CREATE UNIQUE INDEX ob_observation_attribute_natural_unique
  ON openbeatz_identity.ob_observation_attribute (tenant_key, observation_row_id, attribute_code, event_row_id)
  NULLS NOT DISTINCT;
-- Trigger: value_code ∈ 50006.allowed_values, value_type passend, requires_event erfüllt.
-- Keine Leserolle erhält SELECT. Der Job customer_attributes liest nur über
-- openbeatz_identity.derive_customer_attribute_candidates(run) (SECURITY DEFINER, ohne Schlüssel).
```

```sql
-- 50012 Merkmalposten (Debitor)
CREATE TABLE openbeatz.ob_customer_attribute_entry (
  row_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key text NOT NULL,
  entry_no bigint GENERATED ALWAYS AS IDENTITY,
  customer_row_id uuid NOT NULL,             -- aufgelöster Debitor zum Laufzeitpunkt
  attribute_code text NOT NULL,
  event_row_id uuid,
  entry_type text NOT NULL CHECK (entry_type IN ('observed','cleared','correction','erased')),
  value_code text CHECK (value_code ~ '^[A-Z0-9][A-Z0-9_+\-]{0,31}$' AND value_code !~ '[0-9]{5,}'),
  value_bool boolean,
  value_int integer,
  source_role text NOT NULL CHECK (source_role IN
    ('buyer','holder','get_holder','chip_user','sso_account','odoo','manual','derived')),
  observation_attribute_row_id uuid,         -- FK 50067 (NULL bei odoo/manual/derived)
  candidate_count integer NOT NULL DEFAULT 1,
  conflict_flag boolean NOT NULL DEFAULT false,
  purpose_code text NOT NULL,                -- FK 50005
  retention_until date NOT NULL,
  reverses_entry_no bigint,
  calc_run_row_id uuid NOT NULL,
  observed_at timestamptz NOT NULL,
  CONSTRAINT ob_customer_attribute_entry_value_valid CHECK (
    (entry_type IN ('cleared','erased') AND num_nonnulls(value_code,value_bool,value_int) = 0)
 OR (entry_type IN ('observed','correction') AND num_nonnulls(value_code,value_bool,value_int) = 1)),
  CONSTRAINT ob_customer_attribute_entry_tenant_row_unique UNIQUE (tenant_key, row_id)
);
```

```sql
-- 50068 Quell-Einwilligungssignal (Nachweis, nie Versandrecht)
CREATE TABLE openbeatz_identity.ob_consent_source_signal (
  row_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key text NOT NULL,
  observation_row_id uuid NOT NULL,
  source_record_row_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('buyer','holder')),
  source_field text NOT NULL CHECK (source_field IN ('order.newsletter','ticket.newsletter','ticket.ds_confirmation')),
  signal text NOT NULL CHECK (signal IN ('checked','unchecked','value_class')),
  value_class text CHECK (value_class ~ '^[A-Z0-9_]{1,32}$'),  -- nur ds_confirmation (Text), Klassenliste F-D1
  source_observed_at timestamptz NOT NULL,
  evidence_status text NOT NULL DEFAULT 'source_flag_unverified'
    CHECK (evidence_status = 'source_flag_unverified'),
  forwarded_run_row_id uuid,
  forward_outcome text CHECK (forward_outcome IN
    ('ledger_legacy','skipped_objection','skipped_minor','skipped_unknown_age','not_forwarded')),
  CONSTRAINT ob_consent_source_signal_kind_valid CHECK (
    (source_field = 'ticket.ds_confirmation') = (signal = 'value_class')
    AND (signal = 'value_class') = (value_class IS NOT NULL)),
  CONSTRAINT ob_consent_source_signal_ds_not_forwarded_valid
    CHECK (source_field <> 'ticket.ds_confirmation' OR forwarded_run_row_id IS NULL),
  CONSTRAINT ob_consent_source_signal_tenant_row_unique UNIQUE (tenant_key, row_id)
);
```

```sql
-- 50069 Debitor ↔ Odoo-Partner
CREATE TABLE openbeatz_link.ob_customer_odoo_link (
  row_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key text NOT NULL,
  customer_row_id uuid NOT NULL,
  odoo_database text NOT NULL,
  odoo_partner_id integer NOT NULL,
  external_id text NOT NULL CHECK (external_id ~ '^KU-[0-9]+$'),
  link_method text NOT NULL CHECK (link_method IN ('ingestion_ack','dedupe_review','manual_verified','sso_partner')),
  status text NOT NULL CHECK (status IN ('active','superseded','rejected')),
  linked_at timestamptz NOT NULL,
  superseded_at timestamptz,
  evidence_reference text NOT NULL CHECK (evidence_reference ~ '^(ingestion-run|dedupe-review|manual|sso):[A-Za-z0-9_.:-]{1,80}$'),
  CONSTRAINT ob_customer_odoo_link_tenant_row_unique UNIQUE (tenant_key, row_id)
);
CREATE UNIQUE INDEX ob_customer_odoo_link_active_customer
  ON openbeatz_link.ob_customer_odoo_link (tenant_key, customer_row_id, odoo_database) WHERE status = 'active';
CREATE UNIQUE INDEX ob_customer_odoo_link_active_partner
  ON openbeatz_link.ob_customer_odoo_link (tenant_key, odoo_database, odoo_partner_id) WHERE status = 'active';
```

```sql
-- 50013 Consent-Projektion
CREATE TABLE openbeatz.ob_customer_consent_projection (
  row_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key text NOT NULL,
  entry_no bigint GENERATED ALWAYS AS IDENTITY,
  customer_row_id uuid NOT NULL,
  odoo_link_row_id uuid NOT NULL,            -- FK 50069
  record_kind text NOT NULL CHECK (record_kind IN
    ('consent','suppression','suppression_lifted','doi','unsubscribe','preference')),
  channel text NOT NULL CHECK (channel IN ('email','sms','whatsapp')),
  odoo_purpose text,
  status text CHECK (status IN ('granted','denied','revoked','unknown','suppressed','lifted')),
  evidence_status text CHECK (evidence_status IN ('verified','legacy_unverified')),
  consent_source text, processing_source text, legal_basis text, text_version text,
  text_sha256 text CHECK (text_sha256 ~ '^[a-f0-9]{64}$'),
  doi_status text CHECK (doi_status IN ('none','pending','confirmed','expired','not_required')),
  suppression_reason text CHECK (suppression_reason IN ('hard_bounce','soft_bounce_rule','manual','provider','complaint')),
  unsubscribe_source text CHECK (unsubscribe_source IN ('link','reply','manual','complaint','form','blacklist','objection')),
  preference_code text CHECK (preference_code ~ '^PREF_[A-Z0-9_]{1,28}$'),
  odoo_occurred_at timestamptz NOT NULL,
  odoo_revoked_at timestamptz,
  odoo_reference text NOT NULL CHECK (odoo_reference ~ '^[a-z_.]+:[0-9]+$'),
  import_run_row_id uuid NOT NULL,
  CONSTRAINT ob_customer_consent_projection_kind_valid CHECK (
    (record_kind = 'consent')     = (status IN ('granted','denied','revoked','unknown') AND evidence_status IS NOT NULL)
    AND (record_kind = 'doi')     = (doi_status IS NOT NULL)
    AND (record_kind = 'unsubscribe') = (unsubscribe_source IS NOT NULL)),
  CONSTRAINT ob_customer_consent_projection_ref_unique UNIQUE (tenant_key, odoo_reference, record_kind),
  CONSTRAINT ob_customer_consent_projection_tenant_row_unique UNIQUE (tenant_key, row_id)
);
```

```sql
-- 50070 Engagement-Posten (keine Inhalte, keine Adressen)
CREATE TABLE openbeatz.ob_customer_engagement_entry (
  row_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key text NOT NULL,
  customer_row_id uuid NOT NULL,
  odoo_link_row_id uuid NOT NULL,
  channel text NOT NULL CHECK (channel IN ('email','sms','whatsapp')),
  event_type text NOT NULL CHECK (event_type IN ('accepted','delivered','soft_bounce','hard_bounce','open','click',
                                                 'reply','complaint','provider_timeout','unsubscribe','attribution')),
  campaign_code text CHECK (campaign_code ~ '^[A-Z0-9_\-]{1,40}$'),
  attributed_revenue_cents bigint,
  odoo_reference text NOT NULL CHECK (odoo_reference ~ '^[a-z_.]+:[0-9]+$'),
  occurred_at timestamptz NOT NULL,
  import_run_row_id uuid NOT NULL,
  CONSTRAINT ob_customer_engagement_entry_ref_unique UNIQUE (tenant_key, odoo_reference, event_type),
  CONSTRAINT ob_customer_engagement_entry_tenant_row_unique UNIQUE (tenant_key, row_id)
);
```

```sql
-- 50071 Ziel des Segmentexports in Odoo
CREATE TABLE openbeatz_sync.ob_segment_odoo_target (
  row_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_key text NOT NULL,
  segment_code text NOT NULL, version integer NOT NULL,
  odoo_database text NOT NULL, odoo_segment_id integer,
  definition_source text NOT NULL CHECK (definition_source IN ('store_export','static_import')),
  last_export_row_id uuid,
  last_audience_hash text CHECK (last_audience_hash ~ '^[a-f0-9]{64}$'),
  status text NOT NULL CHECK (status IN ('pending','active','suspended')),
  CONSTRAINT ob_segment_odoo_target_version_unique UNIQUE (tenant_key, segment_code, version, odoo_database),
  CONSTRAINT ob_segment_odoo_target_tenant_row_unique UNIQUE (tenant_key, row_id)
);
```

**Änderungen an bestehenden Objekten in 0011:**

- **`ob_identity_observation.quality_flags`:** wie oben um sechs Werte erweitert.
- **`erase_observation`:** löscht zusätzlich 50067 und 50068 der betroffenen Beobachtungen, mit gesetztem Flag `openbeatz.privacy_erase`.
- **`erase_customer`:** wird von `execute_privacy_request` umhüllt (8.4). `EXECUTE` wird dem Writer entzogen und nur `openbeatz_privacy_officer` gewährt.
- **50050:**
  - `segment_type` wird `static` / `dynamic` / `snapshot` / `import`.
  - Neue Felder: `requires_consent_preview`, `exclude_accred` (Standard true), `exclude_test_internal` (CHECK true), `max_frequency_30d`, `holdout_pct` (0–20).
- **50051:** zusätzliche Operatoren `changed_within_days` und `in_segment`. Verweise sind nur auf freigegebene Segmente erlaubt und müssen zyklenfrei sein.
- **50052:** zusätzlich `holdout boolean` und der Eintragstyp `erased`.
- **50053:** zusätzlich `unlinked_count`, `blocked_preview_count`, `odoo_target_row_id` (50071), `delta_added_hash`, `delta_removed_hash`.
- **50054:** zusätzlich `sensitivity` (inkl. A9 → nie zulässig), `allowed_purpose_codes`, `min_age_years`, `requires_profiling`, `export_to_odoo`, `june_equivalent` und `source_view` mit CHECK auf `v_customer_card`, `v_customer_card_restricted`, `v_customer_edition_timeline`, `v_customer_consent_current`, `v_customer_engagement_current`.

### 4.6 Reihenfolge in `0011_customer_card.sql`

**Voraussetzungen:**

- 0006 `identity_resolution`
- 0007 `event_master` (`presale_starts_at`, `event_kind`, Tage 50023, Referenz 50024, `attendance_source`)
- 0008 `item_catalog` (50033, 50034/50035, 50038, 50041, 50043, 50046)
- 0009 `multi_hop_links`
- 0010 Analyse (50007, 50008, 50015–50017, Faktensichten 4.4)

**Schritte:**

1. 50010: CHECKs, Spalten, Nachtrag von `created_at`, Trigger `last_modified_at` und `ob_customer_privacy_fields_guard`; Werteliste der `quality_flags`.
2. 50005, 50006, 50009.
3. 50067 und 50068 (`openbeatz_identity`), Funktion `derive_customer_attribute_candidates`, danach 50012.
4. 50069, 50013, 50070, 50014.
5. 50050–50054 (Erweiterungen), 50071, 50074, `validate_segment_version()`, Unveränderlichkeits-Trigger.
6. Falls 0010 sie nicht liefert: `_lifecycle_map`, `_band`, 50072, 50073 und die Zusatzspalten an 50015/50016.
7. Funktionen `execute_privacy_request` und `build_access_report`; Erweiterung von `erase_observation`.
8. Sichten aus 4.3, einschließlich der neuen `v_openbeatz_customer_overview`.
9. Rollen in `bootstrap-roles.sql` und Grants (8.6), einschließlich `REVOKE EXECUTE … erase_* FROM openbeatz_store_writer`.

**Seeds** gehören nicht in die Migration. Sie laufen per Skript mit Nachweis:

- Zwecke, Merkmaldefinitionen, PLZ-Gebiete
- `attendance_source`
- Regeltabelle ACCRED
- RFM-, Lebenszyklus- und Bandversion `KPI-2026.1` im Status `draft`
- Startsegmente im Status `draft`

**Code außerhalb der Migration:**

- **`identity-resolution`:**
  - neues Modul `attributes.ts`;
  - `observations.ts:140-183` liest zusätzlich `gender`, `language`, `newsletter`, `ds_confirmation` und GET `role`/`data`/`companyName`;
  - Chip-Nutzer nur bei `isPrimaryIdentity` (E10);
  - `persist.ts` schreibt 50067 und 50068 in der Beobachtungstransaktion;
  - neuer Schritt Odoo-Kontakt → 50069;
  - `config.ts:37` nur noch `closed`;
  - `mapping.ts:124-128`: `email_role` → `unknown`;
  - `persist.ts:1005-1008`: reiner SSO-Cluster → `sso`.
- **`openbeatz-store`:** `schema.ts` angleichen. `contracts.ts:89-101` bekommt `status` mit merged/restricted/erased, `mergedIntoRowId`, `sourceOfTruth` mit sso/odoo und die neuen Stammfelder.
- **`ticketpay-to-odoo`:** Der Kontaktweg entfällt. Engagements bekommen `partnerIdentity` `openbeatz/contact/KU-<Nr>`.
- **Projektor-Jobs:** `customer_attributes`, `customer_event_stats`, `customer_kpi`, `consent_import`, `engagement_import`, `segment_eval`, `segment_export`, `profile_export`, `privacy_execute`, `retention_purge`.
- **Odoo:** Abschnitt 7.3.

---

## 5 Berechnungsregeln (SQL)

Alle Abfragen laufen unter `set_config('app.tenant_key', …, true)`.

- `R` = `openbeatz_analytics.v_openbeatz_customer_resolved` (Spalten `customer_row_id`, `resolved_customer_row_id`).
- Festival-Editionen: `event_kind='festival_edition'`, ohne 108756. Gerechnet wird immer über `edition_no`, nie über `event_row_id` (109885 → OB25).
- `v` = freigegebene Version 50007.

### 5.1 Basis: aktive Debitoren

```sql
WITH cust AS (
  SELECT r.customer_row_id AS any_row_id, r.resolved_customer_row_id AS customer_row_id
  FROM openbeatz_analytics.v_openbeatz_customer_resolved r
  JOIN openbeatz.ob_customer c ON c.tenant_key = r.tenant_key AND c.row_id = r.resolved_customer_row_id
  WHERE c.status NOT IN ('merged','erased','restricted')     -- restricted: Snapshot eingefroren
    AND c.customer_class NOT IN ('test','internal')
)
```

### 5.2 Bezahlter Hauptauftrag (Audit 4.1/4.2; nicht Plan-W14)

```sql
paid_main AS (
  SELECT cust.customer_row_id, o.order_row_id, o.edition_no, o.created_at, o.amount_cents
  FROM openbeatz_analytics.v_fact_order o
  JOIN cust ON cust.any_row_id = o.buyer_customer_row_id
  WHERE o.status = 'approved' AND o.paid                 -- 'vouchered' erst nach T-Q2
    AND o.channel IN ('shop','manager')
    AND o.parent_order_row_id IS NULL
    AND o.event_kind = 'festival_edition' AND NOT o.is_test)
-- main_orders_count = count(*); addon_orders_count = Aufträge channel='addon' mit parent ∈ paid_main
-- `paid` allein zählt nie; personalization_payment / resale_payment nie als Hauptauftrag
```

### 5.3 Verkauftes Ticket und Umsatz

```sql
sold AS (
  SELECT cust.customer_row_id, o.edition_no, t.*
  FROM openbeatz_analytics.v_fact_ticket t
  JOIN openbeatz_analytics.v_fact_order o ON o.order_row_id = t.order_row_id
  JOIN cust ON cust.any_row_id = o.main_buyer_customer_row_id     -- Add-on → Käufer des Elternauftrags
  WHERE o.paid AND o.status = 'approved' AND o.channel IN ('shop','addon','manager')
    AND t.status IN ('approved','sold','repersonalized','claimed')
    AND t.parent_ticket_row_id IS NULL        -- Nachfolger (reperso/resale) nie als Verkauf;
                                              -- historisch bis zur Parent-Auflösung: t.price_cents > 0
    AND o.event_kind = 'festival_edition' AND NOT o.is_test)
SELECT customer_row_id, edition_no,
  count(*) FILTER (WHERE item_kind = 'admission')                      AS tickets_bought,
  sum(price_cents)                                                     AS ticket_gross_cents,
  sum(ticket_fee_cents)                                                AS customer_fee_cents,
  sum(GREATEST(original_price_cents - price_cents, 0))                 AS discount_cents
FROM sold GROUP BY 1,2;
-- Kaufedition(E) := EXISTS sold(E)
-- ticket_refund_cents: Σ price_cents WHERE t.status='refunded' OR o.status IN ('refunded','chargeback_settled')
-- resale_volume_cents: Σ amount_cents channel='resale_payment' des Zweitkäufers (nie in net/CLV/RFM)
-- Qualitätstor Q4: OB26 Σ price_cents = 579.884.410 Cent; Ticketzahl = 45.095 + Tickets mit Preis 0 ohne Vorgänger
```

### 5.4 Teilnahme und Besuch je Edition (Audit 4.9; OB24 = NULL)

```sql
presence AS (                        -- Inhaber- und Chip-Zeilen
  SELECT cust.customer_row_id, t.edition_no, t.valid_entitlement AS entitled,
         t.checked_in_tp AS tp_in, NULL::timestamptz AS get_first
  FROM openbeatz_analytics.v_fact_ticket t JOIN cust ON cust.any_row_id = t.holder_customer_row_id
  WHERE t.item_kind = 'admission' AND t.edition_no IS NOT NULL
  UNION ALL
  SELECT cust.customer_row_id, s.edition_no,
         COALESCE(t.valid_entitlement AND t.item_kind = 'admission', false), NULL, s.first_validation_at
  FROM openbeatz_analytics.v_fact_chip_session s
  JOIN cust ON cust.any_row_id = s.chip_customer_row_id
  LEFT JOIN openbeatz_analytics.v_fact_ticket t ON t.ticket_row_id = s.ticket_row_id
  WHERE COALESCE(s.accred_class,'none') = 'none' AND s.edition_no IS NOT NULL)
SELECT p.customer_row_id, p.edition_no, a.attendance_source,
  bool_or(p.entitled) AS participated,
  CASE a.attendance_source
    WHEN 'none'           THEN NULL
    WHEN 'tp_checkin'     THEN COALESCE(bool_or(p.tp_in), false)
    WHEN 'get_validation' THEN bool_or(p.get_first IS NOT NULL)
    WHEN 'both'           THEN COALESCE(bool_or(p.tp_in), false) OR bool_or(p.get_first IS NOT NULL)
  END AS attended,
  min(p.get_first) AS first_checkin_at
FROM presence p JOIN openbeatz.ob_edition_attendance_source a ON a.edition_no = p.edition_no
GROUP BY 1,2,3;
-- no_show = participated AND attended = false  (NULL zählt nie)
-- Chip-Session ohne Ticket (ticketlos) begründet keine Teilnahme; nur Besuch, falls accred_class='none'
```

### 5.5 Wiederkehrer

```sql
returning_buyer_flag(N)   := Kaufedition(N) AND EXISTS Kaufedition(E) WITH E.edition_no < N.edition_no
returning_visitor_flag(N) := attended(N) IS TRUE AND EXISTS participated(E) WITH E.edition_no < N.edition_no
-- OB24: nur participated; editions_attended_count zählt nur attended IS TRUE,
-- editions_attended_known zählt Editionen mit attendance_source <> 'none'
```

### 5.6 Lebenszyklus (`ob_kpi_calc_version_lifecycle_map`, Version KPI-2026.1)

**Bezeichnungen:**

- `N` = letzte abgeschlossene Edition, `N+1` = laufender Vorverkauf.
- `L` = letzte Kaufedition, `P` = vorherige Kaufedition, `cnt` = Anzahl der Kaufeditionen (nach 5.3).

| Rang | Phase        | Bedingung                                                                                                                        |
| ---- | ------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| 0    | EXCLUDED     | `customer_class = 'accredited'`                                                                                                  |
| 1    | GUEST_ONLY   | keine Kaufedition; mindestens ein Einladungs- oder Freikartenauftrag bzw. -ticket, alle Teilnahmen über Einladung oder Freikarte |
| 2    | PROSPECT     | keine Kaufedition, aber Teilnahme als H/C über ein verkauftes Ticket eines anderen                                               |
| 3    | NEW          | `L ∈ {N, N+1}` und kein `P`                                                                                                      |
| 4    | REACTIVATED  | `L ∈ {N, N+1}` und `L − P ≥ 2` (mindestens eine ausgelassene Edition)                                                            |
| 5    | LOYAL        | `L ∈ {N, N+1}`, `L − P = 1`, `cnt ≥ 3`                                                                                           |
| 6    | RETURNING    | `L ∈ {N, N+1}`, `L − P = 1`, `cnt < 3`                                                                                           |
| 7    | LAPSED       | `L = N − 1`                                                                                                                      |
| 8    | LOST         | `L ≤ N − 2`                                                                                                                      |
| 9    | CONTACT_ONLY | alles Übrige: weder Kaufedition noch Teilnahme noch Einladung (z. B. nur SSO, nur abgebrochene Aufträge)                         |

Es gewinnt die erste zutreffende Zeile. Durch Rang 9 ist die Tabelle vollständig und überschneidungsfrei. Gäste- und Freikarten zählen nie als Kauf. Editionsabstände werden über `edition_no` gerechnet.

### 5.7 RFM (feste Grenzwerte je Version; nur `frequency_value ≥ 1`)

```sql
recency_editions := current_edition_no - max(edition_no) FILTER (WHERE Kaufedition)
frequency_value  := count(DISTINCT edition_no) FILTER (WHERE Kaufedition)
monetary_cents   := Σ ticket_net_cents der letzten v.monetary_window_editions
                    + CASE WHEN v.monetary_basis = 'ticket_net_plus_cashless' AND has_cashless_normalized
                           THEN Σ cashless_spend_cents ELSE 0 END
r_score := CASE WHEN recency_editions <= 0 THEN 5 WHEN recency_editions = 1 THEN 4
                WHEN recency_editions = 2 THEN 3 WHEN recency_editions = 3 THEN 2 ELSE 1 END
f_score := LEAST(frequency_value, 5)
m_score := width_bucket(monetary_cents, v.monetary_thresholds_cents) + 1   -- 4 aufsteigende Grenzen → 1..5
rfm_code := r_score::text || f_score || m_score
rfm_segment_code := (SELECT m.segment_code FROM openbeatz_analytics.ob_kpi_calc_version_rfm_map m
                     WHERE m.calc_version_code = v.code AND rfm_code ~ m.pattern
                     ORDER BY m.priority LIMIT 1)
```

Startvorschlag für Monetary über drei Editionen: 150 €, 300 €, 600 €, 1.000 €. Die Werte werden erst nach dem IR-Probelauf aus der Kundenverteilung (p20/p40/p60/p80) freigegeben.

### 5.8 Bevorzugte Kategorie

```sql
WITH age AS (SELECT customer_row_id, age_min_now FROM openbeatz_analytics.v_customer_attribute_current_age)
SELECT DISTINCT ON (x.customer_row_id) x.customer_row_id, x.item_category_code,
  round(100.0 * x.val / NULLIF(sum(x.val) OVER (PARTITION BY x.customer_row_id), 0), 1) AS share_pct
FROM (SELECT s.customer_row_id, s.item_category_code,
             sum(s.gross_cents + COALESCE(s.credits_normalized_cents,0)) AS val, sum(s.quantity) AS qty
      FROM openbeatz_analytics.ob_customer_event_category_stat s
      WHERE s.edition_no > :current_edition_no - :monetary_window_editions
        AND s.item_category_code LIKE 'ERL-%'
        AND s.item_category_code NOT IN ('ERL-GAS-BIE','ERL-GAS-WEI','ERL-GAS-SPI','ERL-GAS-ALK','ERL-HAN-TAB')
      GROUP BY 1,2) x
ORDER BY x.customer_row_id, x.val DESC, x.qty DESC, x.item_category_code;
-- Alkohol/Tabak nur in den K1-Feldern ALCOHOL_TOBACCO_AFFINITY/top_fnb_class, dort mit JOIN age WHERE age_min_now >= 18
```

### 5.9 Aktuelles Merkmal und Konflikt

```sql
-- Job customer_attributes: Kandidaten aus 50067, bereitgestellt durch
-- openbeatz_identity.derive_customer_attribute_candidates(run) (SECURITY DEFINER)
WITH cand AS (
  SELECT r.resolved_customer_row_id AS customer_row_id, a.attribute_code, a.event_row_id,
         a.value_code, a.value_bool, a.value_int, a.row_id AS attr_row_id, o.role, o.observed_at,
         (d.source_rank ->> o.role)::int AS role_rank, d.ordering_mode, ev.starts_at
  FROM openbeatz_identity.ob_observation_attribute a
  JOIN openbeatz_identity.ob_identity_observation o
       ON o.tenant_key = a.tenant_key AND o.row_id = a.observation_row_id AND o.status = 'active'
  JOIN openbeatz_identity.ob_identity_cluster_member m
       ON m.tenant_key = o.tenant_key AND m.observation_row_id = o.row_id AND m.status = 'active'
  JOIN openbeatz_identity.ob_identity_cluster cl
       ON cl.tenant_key = m.tenant_key AND cl.row_id = m.cluster_row_id AND cl.retired_in_run_row_id IS NULL
  JOIN openbeatz_analytics.v_openbeatz_customer_resolved r
       ON r.tenant_key = cl.tenant_key AND r.customer_row_id = cl.customer_row_id
  JOIN openbeatz.ob_customer_attribute_def d
       ON d.tenant_key = a.tenant_key AND d.attribute_code = a.attribute_code
  LEFT JOIN openbeatz.ob_event ev ON ev.tenant_key = a.tenant_key AND ev.row_id = a.event_row_id
  WHERE COALESCE(a.value_code,'') <> 'UNKNOWN'
    AND (d.source_rank ? o.role)),                     -- Rolle im Katalog nicht zugelassen → kein Kandidat
ranked AS (
  SELECT c.*,
         min(role_rank) OVER (PARTITION BY customer_row_id, attribute_code, event_row_id,
                              CASE WHEN ordering_mode = 'edition_first' THEN starts_at END) AS min_rank,
         max(starts_at) OVER (PARTITION BY customer_row_id, attribute_code, event_row_id) AS max_start
  FROM cand c),
stats AS (
  SELECT customer_row_id, attribute_code, event_row_id, count(*) AS candidate_count,
         count(DISTINCT COALESCE(value_code, value_bool::text, value_int::text))
           FILTER (WHERE role_rank = min_rank
                     AND (ordering_mode <> 'edition_first' OR starts_at IS NOT DISTINCT FROM max_start)) > 1
           AS conflict_flag
  FROM ranked GROUP BY 1,2,3)
SELECT DISTINCT ON (c.customer_row_id, c.attribute_code, c.event_row_id)
       c.*, s.candidate_count, s.conflict_flag
FROM cand c JOIN stats s USING (customer_row_id, attribute_code, event_row_id)
ORDER BY c.customer_row_id, c.attribute_code, c.event_row_id,
  CASE WHEN c.ordering_mode = 'edition_first' THEN c.starts_at END DESC NULLS LAST,
  c.role_rank NULLS LAST, c.starts_at DESC NULLS LAST, c.observed_at DESC, c.attr_row_id;
-- Diff gegen den letzten Stand in 50012 → 'observed' (neu/geändert) bzw. 'cleared' (weggefallen)
```

`v_customer_attribute_current` liest 50012:

- nur `entry_type IN ('observed','correction')`;
- nur nicht stornierte Posten mit `retention_until ≥ current_date`;
- aufgelöst über `R`;
- `correction` vor `observed`, danach nach `entry_no DESC`.

Merkmale ohne Edition (z. B. `GENDER`) bilden die NULL-Gruppe von `event_row_id`.

`AGE_MIN_NOW` = `max` über alle `AGE_BAND_AT_EVENT` des Debitors (5.11).

### 5.10 Consent, Erreichbarkeit, Engagement

```sql
-- v_customer_consent_current: je Satzart getrennt, dann verbunden
WITH base AS (
  SELECT r.resolved_customer_row_id AS customer_row_id, p.*
  FROM openbeatz.ob_customer_consent_projection p
  JOIN openbeatz_analytics.v_openbeatz_customer_resolved r ON r.customer_row_id = p.customer_row_id),
consent AS (SELECT DISTINCT ON (customer_row_id, channel, odoo_purpose) * FROM base
            WHERE record_kind = 'consent'
            ORDER BY customer_row_id, channel, odoo_purpose, odoo_occurred_at DESC, entry_no DESC),
doi     AS (SELECT DISTINCT ON (customer_row_id, channel, odoo_purpose) * FROM base
            WHERE record_kind = 'doi'
            ORDER BY customer_row_id, channel, odoo_purpose, odoo_occurred_at DESC, entry_no DESC),
unsub   AS (SELECT DISTINCT ON (customer_row_id, channel) * FROM base
            WHERE record_kind = 'unsubscribe'
            ORDER BY customer_row_id, channel, odoo_occurred_at DESC, entry_no DESC),
supp    AS (SELECT DISTINCT ON (customer_row_id, channel) customer_row_id, channel,
                   record_kind = 'suppression' AS suppressed, suppression_reason FROM base
            WHERE record_kind IN ('suppression','suppression_lifted')
            ORDER BY customer_row_id, channel, odoo_occurred_at DESC, entry_no DESC)
SELECT … FROM consent c LEFT JOIN doi d USING (customer_row_id, channel, odoo_purpose)
         LEFT JOIN unsub u USING (customer_row_id, channel) LEFT JOIN supp s USING (customer_row_id, channel);

email_reachable_preview :=
      l.status = 'active'                                        -- 50069
  AND cp.email_status = 'VALID'
  AND c.status = 'granted'
  AND c.evidence_status = 'verified'
  AND COALESCE(d.doi_status, 'none') IN ('confirmed','not_required')
  AND NOT COALESCE(s.suppressed, false)
  AND (u.odoo_occurred_at IS NULL OR u.odoo_occurred_at < c.odoo_occurred_at)   -- Klammern zwingend
  AND NOT cu.marketing_blocked
  AND cu.customer_class IN ('consumer','guest_only')
  AND a.age_min_now IS NOT NULL AND a.age_min_now >= pp.min_age_years;  -- 50005 MKT_NEWSLETTER

engagement_band := CASE
  WHEN suppressed_email                                                        THEN 'SUPPRESSED'
  WHEN NOT delivered_ever                                                      THEN 'NEVER_MAILED'
  WHEN last_click_at >= now() - interval '90 days'                             THEN 'ACTIVE'
  WHEN greatest(last_click_at, last_open_at, last_reply_at) >= now() - interval '180 days'
    OR last_paid_order_at >= now() - interval '180 days'                        THEN 'WARM'
  WHEN greatest(last_click_at, last_open_at, last_reply_at, last_paid_order_at)
       >= now() - interval '365 days'                                          THEN 'PASSIVE'
  ELSE 'UNENGAGED' END;
-- greatest() ignoriert NULL. Ein Kauf zählt als Engagement (jährlicher Festivalzyklus).
-- Grenzwerte versioniert in 50007 (F-CC7).
```

### 5.11 Mindestalter und harte Filter

```sql
age_min_now := max( CASE band WHEN 'UNKNOWN' THEN NULL
                    ELSE band_lower(band) + floor(extract(year FROM age(now(), ev.starts_at)))::int END )
               über alle AGE_BAND_AT_EVENT des Debitors;
-- band_lower: U16→0, 16-17→16, 18-20→18, 21-24→21, 25-29→25, 30-34→30, 35-44→35, 45+→45
-- Segmentfilter hart: age_min_now >= greatest(purpose.min_age_years, segment.min_age_years); NULL → ausgeschlossen
hard_filter := NOT privacy_blocked
  AND (NOT purpose.is_marketing  OR NOT marketing_blocked)
  AND (NOT purpose.profiling     OR NOT profiling_blocked)
  AND customer_class NOT IN ('test','internal')
  AND (NOT segment.exclude_accred OR customer_class <> 'accredited')
```

### 5.12 Kohorte und Erklärzeilen

```sql
-- 50073: Kohortengröße aus kpi_latest allein, Editionsraster per CROSS JOIN
WITH cohort AS (
  SELECT acquisition_edition_no, acquisition_role, count(*) AS cohort_size
  FROM kpi_latest GROUP BY 1,2),
grid AS (
  SELECT k.customer_row_id, k.acquisition_edition_no, k.acquisition_role, e.edition_no
  FROM kpi_latest k JOIN festival_editions e ON e.edition_no >= k.acquisition_edition_no),
cells AS (
  SELECT g.acquisition_edition_no, g.acquisition_role, g.edition_no,
         count(*) FILTER (WHERE s.participated)  AS participated,
         count(*) FILTER (WHERE s.kaufedition)   AS purchased,
         avg(s.ticket_net_cents) FILTER (WHERE s.kaufedition) AS avg_net_cents
  FROM grid g LEFT JOIN event_stat s
    ON s.customer_row_id = g.customer_row_id AND s.edition_no = g.edition_no
  GROUP BY 1,2,3)
SELECT c.*, co.cohort_size,
       co.cohort_size < p.min_cell_size OR c.participated < p.min_cell_size OR c.purchased < p.min_cell_size
         AS suppressed
FROM cells c JOIN cohort co USING (acquisition_edition_no, acquisition_role)
CROSS JOIN openbeatz.ob_processing_purpose p WHERE p.purpose_code = 'ANALYTICS_AGG';
-- Bei suppressed = true werden participated, purchased und avg_net_cents in v_cohort_retention als NULL ausgegeben.
-- coverage_note: Kohorten vor OB25 ohne Chip-Nutzer; OB24 ohne Besuch
-- 50072: je Snapshot × kpi_code die Zähler aus 3.12; Summe erklärter Eingaben = Faktenzeilen (Q9)
```

---

## 6 Segmentkatalog mit JUNE-Parität

Regeln innerhalb einer Regelgruppe sind UND-verknüpft, Gruppen untereinander ODER. Jedes dynamische Segment durchläuft die harten Filter aus 5.11. Größen unter k werden als `<k` ausgegeben. Über den Versand entscheidet Odoo.

### 6.1 JUNE-Mechanismen A01–A17 und Bestand B01–B10

| JUNE    | Mechanismus                                                                                                            | Abbildung                                                                                                                                     | Status                           |
| ------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| A01     | statische Liste / Datenbank                                                                                            | `segment_type='import'` bzw. `'static'`; `manual_add` mit `evidence_reference` (Import-Hash, Hash von `june_list_id`); Segment `JUNE-<Liste>` | 0011; Inhalt nach Inventory-Gate |
| A02     | Custom Fields                                                                                                          | 50006 `CUSTOM_<code>` + 50054-Feld; TP `questions_answers`/`additional_fields` 0 %                                                            | nach Inventar                    |
| A03     | Identität/Stitching                                                                                                    | IR (umgesetzt) + 50069; Segment `IDENT_VERIFIED` (`identity_confidence IN ('sso_verified','manual_verified')`)                                | 0011                             |
| A04     | Abo-Status                                                                                                             | `NL_FAEHIG` = `email_reachable_preview`                                                                                                       | 0011 + Odoo 7.3                  |
| A05     | dynamische Segmente                                                                                                    | Auswerter 50051/50052, `refresh_mode`                                                                                                         | 0011                             |
| A06     | Pre-Actions                                                                                                            | Odoo-Gate `delivery_block_reason` + Segmentfelder `max_frequency_30d`, Ausschluss `UNENGAGED`                                                 | 0011 + Odoo                      |
| A07     | A/B-Test                                                                                                               | Odoo-Standard; im Store nur `holdout_pct`                                                                                                     | Odoo                             |
| A08     | Journey                                                                                                                | Odoo; Einstieg über Segment-Join (`lifecycle_stage_prev ≠ lifecycle_stage`, `changed_within_days`)                                            | P2                               |
| A09     | Bounce                                                                                                                 | `BOUNCE_RISIKO`: `soft_bounce_consecutive ≥ 2` ∨ `hard_bounce_count ≥ 1` (Ausschluss)                                                         | nach Odoo-Regel O6               |
| A10     | Antwort                                                                                                                | `OFFENE_ANTWORT`: `open_reply` (Zweck SUP)                                                                                                    | in Odoo vorhanden                |
| A11     | Formular/UTM                                                                                                           | `LEAD_<code>`: `lead_source_code = X`                                                                                                         | 0011                             |
| A12     | WhatsApp                                                                                                               | `WA_ERREICHBAR`: `whatsapp_reachable_preview`                                                                                                 | nach WABA                        |
| A13     | Ticket-Trigger                                                                                                         | `TRG_KAUF`, `TRG_STORNO`, `TRG_CHECKIN` (SEG) und `PERSO_OFFEN` (OPS) über `changed_within_days`                                              | 0011                             |
| A14     | RFM                                                                                                                    | `RFM-<SEG>` je Zeile der RFM-Map                                                                                                              | 0010/0011                        |
| A15     | Attribution/Link-Tracking                                                                                              | `KAMPAGNE-<code>`: `campaign_code_first = X` ∨ `last_touch_campaign_code = X`; `GEKLICKT-<code>` nach Odoo-Ereignis `click`                   | teilweise                        |
| A16     | DSGVO                                                                                                                  | harter Filter (5.11), keine eigene Segmentart                                                                                                 | 0011                             |
| A17     | Erreichbarkeit                                                                                                         | `REACH_EMAIL`, `REACH_SMS`                                                                                                                    | 0011                             |
| B01–B08 | bestehende Odoo-Engagement-Segmente (purchase, cancellation, check_in, event_started/ended, product, Umsatz, Zeitraum) | unverändert mit `definition_source='engagement'`                                                                                              | vorhanden                        |
| B09–B10 | Kanal-/Zweck-Gate, Partnerzähler                                                                                       | unverändert; neue Profilfelder nach Konvention `openbeatz_profile_*`                                                                          | vorhanden                        |

### 6.2 Fachsegmente

Die Kategoriecodes folgen dem Artikelplan 3.5 (`ERL-*`), nicht Plan 2.4.

| Code                                    | Zweck      | Regel                                                                                                                                                           |
| --------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NL_FAEHIG                               | NL         | `email_reachable_preview` (nur Vorschau der Größe)                                                                                                              |
| STAMMGAST                               | SEG        | `editions_participated_count ≥ 3` (Besuch nur, wo messbar)                                                                                                      |
| RUECKGEW27                              | SEG        | Gruppe 1: `attended(OB26) IS TRUE` ∧ ¬`next_edition_purchased_flag`.<br>Gruppe 2: `participated(OB25)` ∧ ¬`Kaufedition(OB26)` ∧ ¬`next_edition_purchased_flag`. |
| WIEDERKAEUFER27                         | ANA        | `returning_buyer_flag(OB27)`                                                                                                                                    |
| NEUKUNDE26                              | SEG        | `lifecycle_stage='NEW'` ∧ `acquisition_edition_no = 26`                                                                                                         |
| LAPSED                                  | SEG        | `lifecycle_stage='LAPSED'`                                                                                                                                      |
| LOST_WINBACK                            | SEG        | `lifecycle_stage='LOST'` ∧ `clv_band ≥ CLV3`                                                                                                                    |
| REAKTIVIERT                             | SEG        | `lifecycle_stage='REACTIVATED'` ∧ `changed_within_days 30`                                                                                                      |
| PROSPECT                                | SEG        | `lifecycle_stage='PROSPECT'` (mitgebracht, nie selbst gekauft)                                                                                                  |
| FRUEHBUCH                               | SEG        | `early_bird_flag` in `last_n=2` ∨ `booking_window_mode ∈ {>300, 181-300}`                                                                                       |
| KURZFRISTIG                             | SEG        | `booking_window_mode ∈ {0-7, 8-30, event}`                                                                                                                      |
| GRUPPE                                  | SEG        | `max_group_size ≥ 5`                                                                                                                                            |
| VIP                                     | SEG        | `vip_flag` in `last_n=2` (Artikelmerkmal BEREICH=VIP oder `ERL-UPG-VIP`)                                                                                        |
| CAMPER                                  | SEG        | `ERL-CMP-*` in `current_edition` ∨ `early_arrival_flag` in `last_n=1`                                                                                           |
| TAGESGAST                               | SEG        | `day_ticket_only_flag` in der letzten Edition                                                                                                                   |
| UPSELL-WE / UPSELL-VIP / UPSELL-CAMPING | SEG        | `upsell_candidate = DAY_TO_WEEKEND` / `VIP` / `CAMPING`                                                                                                         |
| NOSHOW                                  | SEG        | `no_show` in Edition X (`attendance_source ≠ none` Pflicht)                                                                                                     |
| CASHLESS-HI                             | SEG        | `cashless_spend_band ∈ {S4,S5}`; Cent-Regeln nur mit `has_cashless_normalized`                                                                                  |
| TOPUP                                   | SEG        | `topup_count ≥ 1` (`current_edition`)                                                                                                                           |
| PREPAID                                 | SEG        | `prepaid_credits > 0`                                                                                                                                           |
| MERCH                                   | SEG        | `merch_buyer_flag`                                                                                                                                              |
| GESCHENK                                | SEG        | `gift_package_flag` ∨ `voucher_purchase_flag` ∨ `tickets_for_others_count ≥ 1`                                                                                  |
| GUTSCHEIN                               | SEG        | `voucher_purchase_flag` ∨ `voucher_redeemed_flag`                                                                                                               |
| CODE-<Klasse>                           | SEG        | `promo_code_class_last = X` (z. B. CORPORATE_BENEFITS)                                                                                                          |
| PREISGRUPPE-<X>                         | SEG        | `PRICE_GROUP = X` (KULTURPASS mit dem Mindestalter des Zwecks)                                                                                                  |
| WEITERVERKAUF                           | ANA        | `resale_seller_flag`                                                                                                                                            |
| KAUFABBRUCH                             | SEG        | `abandoned_checkout_flag(current_edition)` ∧ ¬`bought_current_edition`                                                                                          |
| RFM-CHAMP / RFM-RISK                    | SEG        | `rfm_segment_code='CHAMPION'` bzw. `IN ('AT_RISK','HIBERNATING')`                                                                                               |
| CHURN_HIGH                              | SEG        | `churn_risk_band='HIGH'` ∧ `engagement_band ≠ 'UNENGAGED'`                                                                                                      |
| REGION-<BL>                             | SEG        | `STATE_CODE = X` (K2; Kombination höchstens mit einem weiteren K2-Feld)                                                                                         |
| ANREISE-FERN                            | SEG        | `DISTANCE_BAND ∈ {300-500, 500+}` ∨ `COUNTRY ≠ 'DE'`                                                                                                            |
| FRUEHANREISE                            | SEG        | `early_arrival_flag` in `last_n=2`                                                                                                                              |
| AUSLAND                                 | SEG        | `COUNTRY NOT IN ('DE')`                                                                                                                                         |
| SPRACHE-EN                              | SEG        | `LANGUAGE='EN'`                                                                                                                                                 |
| ALTER-18-24                             | SEG        | `AGE_BAND ∈ {18-20, 21-24}`; nur nach Freigabe F-P2                                                                                                             |
| SSO                                     | SEG        | `sso_account`                                                                                                                                                   |
| GEWINNSPIEL                             | SEG        | `RAFFLE_TICKET` in `last_n=1`; Importsegmente `GEWINNSPIEL<Jahr>` mit Nachweis                                                                                  |
| UNENGAGED                               | Ausschluss | `engagement_band='UNENGAGED'`, als `in_segment`-Ausschluss für Broadcasts                                                                                       |
| BOUNCE_RISIKO                           | Ausschluss | A09                                                                                                                                                             |

### 6.3 Operative Segmente (Zweck EVENT_OPS, nie für Newsletter freigegeben)

| Code              | Regel                                                                                                                             |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| PERSO_OFFEN       | `personalization_open_count > 0` ∧ Frist ≤ 14 Tage                                                                                |
| INHABER-<Edition> | `tickets_held_count(Edition) ≥ 1`                                                                                                 |
| CHECKIN_HEUTE     | `first_checkin_at::date = current_date`                                                                                           |
| PARKEN            | `parking_flag(current_edition)`                                                                                                   |
| GAESTELISTE       | `customer_class='guest_only'` ∨ `free_invited_tickets_count(current) > 0`; nie mit Umsatz- oder Wiederkäuferregeln kombinieren    |
| CREW              | `customer_class='accredited'`; einziges Segment ohne Accred-Ausschluss; aus allen Marketing- und Kennzahlsegmenten ausgeschlossen |
| PAYOUT_INFO       | `payout_flag = false` ∧ Restguthaben > 0 (Hinweis zum Verfall)                                                                    |

### 6.4 Ausdrücklich unzulässig als Versandsegment

| Code                                         | Grund                                                                                                  |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| RE_PERMISSION                                | nur Ledger-Prüfliste (`re_permission_required`); Versand wäre Werbung ohne Einwilligung (§ 7 UWG, E16) |
| BNPL_USER                                    | K1, bonitätsnah; Freigabe fehlt (F-CC5)                                                                |
| ALCOHOL_* / `top_fnb_class` mit Alkoholbezug | K1; nur mit F-P1a, F-CC5 und Mindestalter 18                                                           |
| Geschlecht allein, `GENDER='D'`              | nur als Filter nach F-P2, nie Segmentzweck „Ansprache nach Geschlecht“; D nie als alleiniger Wert      |
| Barrierefreiheit / Inklusion / Spende        | A9 bzw. nicht profiliert (E28)                                                                         |

`validate_segment_version()` lehnt die Freigabe ab, wenn:

- ein Feld nicht in 50054 steht, sein Zweck nicht passt oder seine Klasse A9 ist;
- ein K1-Feld ohne `profiling=true`, Rechtsgrundlage oder `min_age_years ≥ 18` verwendet wird;
- mehr als zwei K2-Felder ohne Datenschutzfreigabe kombiniert werden;
- `min_age_years` unter dem Minimum des Zwecks liegt;
- ein NL-Zweck ohne `requires_consent_preview` gewählt ist;
- ein `in_segment`-Verweis einen Zyklus bildet.

---

## 7 Marketing-Ausspielung (Odoo, SSO, Einwilligung)

### 7.1 Wege

| Nr. | Weg                                    | Inhalt                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Status heute                                                                                                 |
| --- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 1   | **Kontaktbrücke** (Schritt im IR-Lauf) | Je Debitor mit `EMAIL_STATUS='VALID'` (B oder H) geht ein `contact` an die Marketing-Ingestion. Inhalt: `externalId='KU-<Nr>'` (Quelle `openbeatz`, Typ `contact`), Vor- und Nachname, E-Mail, Mobilnummer, `lang`, `countryCode`, `emailVerified` nur bei SSO. Keine Anrede aus dem Geschlecht; Geburtstag nur nach F-P5. Die Antwort mit Partner-ID schreibt 50069 (`ingestion_ack`). Gleiche, unverifizierte E-Mail → `dedupe_review`. Merge: Hinweis `merge_hint` an Odoo, Link des übernommenen Debitors → `superseded`. | fehlt; `ticketpay-to-odoo-sync.ts:88-127` wird für Kontakte und die Partnerreferenz der Engagements abgelöst |
| 2   | **Einwilligungsnachweis**              | Erst nach E13 und Freigabe F-P1b. Voraussetzungen: 50068 `order.newsletter` bzw. `ticket.newsletter = checked`, kein Widerspruch, `age_min_now ≥ 16`. Dann geht ein Ledger-Eintrag mit `status='unknown'` (bzw. nach Entscheidung `granted`) und `evidence_status='legacy_unverified'`. Weitere Felder: `source='ticketpay_checkout'`, `textVersion='ticketpay-checkout-unknown'`, `proofReference='obs:<observation_row_id>'`. **Kein** Versand vor DOI.                                                                     | fehlt (Audit H17)                                                                                            |
| 3   | **Segmentexport**                      | Nach Freigabe (50050 `approved`, `export_to_odoo`) legt 50071 das Odoo-Segment `SEG:<code>:v<version>` mit `definition_source='store_export'` an. Das Delta aus join/leave in 50052 geht nach 50053 (`audience_hash`, `unlinked_count`, `blocked_preview_count`). Die Ingestion `segment_membership` sendet externe IDs. Odoo löst sie über `external.identity` auf und schreibt `openbeatz.marketing.segment.member` (`joined_at`/`left_at`).                                                                                | fehlt                                                                                                        |
| 4   | **Profilfelder** (50074)               | Whitelist in das Modul-Modell `openbeatz.marketing.customer.profile` (1:1 zu `res.partner`, Felder `openbeatz_profile_*`): `lifecycle_stage`, `rfm_segment_code`, `clv_band`, `editions_participated_count`, `last_edition_no`, `next_edition_purchased_flag`, `preferred_ticket_type`, `preferred_item_category_code`, `sso_account`. **Nie** Geschlecht, Alter, PLZ-Gebiet, K1- oder A9-Felder, HMAC oder Cent-Beträge. Nur für Zweck MKT_PERSONAL und nach Freigabe.                                                       | fehlt                                                                                                        |
| 5   | **Rückweg Consent** (stündlich)        | Ledger, Suppression, DOI, Blacklist-Abmeldung, Präferenzcenter → 50013                                                                                                                                                                                                                                                                                                                                                                                                                                                        | teilweise                                                                                                    |
| 6   | **Rückweg Engagement** (täglich)       | `delivery.event` (accepted, delivered, Bounces, reply), `mailing.trace` (opened/clicked/bounced), Link Tracker, Beschwerden, `campaign.recipient`, `campaign.attribution` → 50070                                                                                                                                                                                                                                                                                                                                             | Öffnung, Klick und Beschwerde je Kontakt fehlen                                                              |
| 7   | **Versandentscheidung**                | nur Odoo: `is_sendable`, `delivery_block_reason`, `delivery.policy` (odoo_mailing / external_outbox / disabled); neu dazu Frequenzgrenze und Holdout                                                                                                                                                                                                                                                                                                                                                                          | vorhanden, ohne Frequenzgrenze                                                                               |
| 8   | **SSO**                                | Der IR-Lauf liest SSO-Logins (`collectIdentityInput` ergänzen; der Typ `SsoLogin` existiert) → 50011, `EMAIL_VERIFIED`, `SSO_INTERNAL`, `sso_last_login_at`. Einwilligungen aus dem SSO-Profil nur mit DOI (`sso_profile_doi`). Später `locale` → `LANGUAGE` (das OIDC-Modell des sso-client muss dafür `locale` aufnehmen). Rollen aus `claims` nur als Flag intern/extern.                                                                                                                                                  | SSO-Pfad heute 0 %, keine Ressource `sso:users` (Audit M8)                                                   |

### 7.2 `resolve_partners()` und Kampagne

- Bei `definition_source='engagement'` bleibt der heutige Weg.
- Bei `store_export` und `static_import` gelten die Mitglieder mit offenem Intervall, ohne Holdout.
- `action_prepare_audience` (`campaign.py:198-226`) prüft je Empfänger erneut `delivery_block_reason` und die Frequenzgrenze `max_frequency_30d`.
- Kanäle:
  - E-Mail nur über Mailings an `res.partner` (`odoo_mailing`);
  - SMS und WhatsApp über `external_outbox`;
  - **kein** `mailing.list` und **kein** `mailing.contact` (`mailing.py:86-88`, README).

### 7.3 Nötige Odoo-Änderungen

| Nr. | Änderung                                                                                                                                                                                                                                            | Modul                      |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| O1  | Ingestion `consent`: Pflichtfeld `evidenceStatus`; Quellen-Whitelist für `verified` (E13); `default="verified"` am Modell entfernen                                                                                                                 | `openbeatz_marketing_core` |
| O2  | Modell `openbeatz.marketing.doi.request` mit `partner_id`, Kanal, Zweck, `token_hash`, `requested_at`, `expires_at`, `confirmed_at`, `text_version`. Eine Bestätigung erzeugt Ledger `granted`/`verified` mit `proof_reference='doi:<id>'`.         | `_core`                    |
| O3  | `form.py:147`: `pending` + DOI-Anfrage statt sofort `verified`                                                                                                                                                                                      | `_forms`                   |
| O4  | Hook `mail.blacklist._add`/`_remove` → Ledger `revoked` (`unsubscribe_source='blacklist'`); eine neue Einwilligung nur per DOI                                                                                                                      | `_core`                    |
| O5  | `delivery.event.event_type` um `open`, `click`, `complaint`, `unsubscribe` erweitern; `complaint` → Suppression `complaint`; `suppression.reason` um `complaint`, `soft_bounce_rule` erweitern                                                      | `_core`                    |
| O6  | Soft-Bounce-Regel: n aufeinanderfolgende Soft-Bounces → Suppression `soft_bounce_rule` (F-CC7)                                                                                                                                                      | `_core`                    |
| O7  | `campaign.max_frequency_30d` und Übernahme des Holdouts                                                                                                                                                                                             | `_campaigns`               |
| O8  | `segment.definition_source`, Modell `segment.member`, Verzweigung in `resolve_partners()`                                                                                                                                                           | `_campaigns`               |
| O9  | Ingestion-Typen `segment_membership`, `customer_profile`, `privacy_erase`, `merge_hint`. `privacy_erase` **anonymisiert** den Partner und löscht ihn nie, weil `consent.ledger.partner_id` mit `ondelete="cascade"` die Nachweise mitlöschen würde. | `_core`                    |
| O10 | Partner-Ingestion (`ingestion.py:312-372`): `lang`/`country_id` auch für Personen; bestehende Partner aktualisieren (nach `versionOrHash`); `dedupe_review` bei gleicher, unverifizierter E-Mail statt Neuanlage                                    | `_core`                    |
| O11 | Präferenzcenter (Themen, Frequenz, Kanal) → Ledger-Zweck bzw. Präferenzeintrag                                                                                                                                                                      | `_forms`                   |
| O12 | Export-Endpunkte für den Rückweg: nur Modell:ID-Referenzen und Codes, keine Inhalte                                                                                                                                                                 | `_core`                    |
| O13 | Modell `openbeatz.marketing.customer.profile` (Weg 4), Felder `openbeatz_profile_*`                                                                                                                                                                 | `_core`                    |

### 7.4 Klartext-Kontaktdaten

Klartext-Kontaktdaten liegen nur in `res.partner` und im SSO. Der Geburtstag (Tag und Monat) für Geburtstagsmails liegt, wenn überhaupt, nur in Odoo und nur mit eigener Einwilligung (F-P5). Der Store kennt nur `odoo_partner_ref`, Codes und Zähler.

---

## 8 Datenschutz

### 8.1 Zwecke (50005, Vorschlag zur Freigabe)

| Zweck          | is_marketing | Rechtsgrundlage      | profiling | Mindestalter | Aufbewahrung                   | k   |
| -------------- | ------------ | -------------------- | --------- | ------------ | ------------------------------ | --- |
| FIN_RECON      | nein         | c (§ 147 AO)         | nein      | –            | 10 J. (Belege)                 | –   |
| EVENT_OPS      | nein         | b                    | nein      | –            | 24 Mon. nach Edition           | –   |
| ANALYTICS_AGG  | nein         | f                    | nein      | –            | 36 Mon.                        | 10  |
| MKT_SEGMENT    | ja           | f oder a (**F-P1a**) | ja        | 16           | 36 Mon. nach letzter Aktivität | 10  |
| MKT_NEWSLETTER | ja           | a (+ DOI)            | nein      | 16           | bis Widerruf                   | –   |
| MKT_PERSONAL   | ja           | a                    | ja        | 18           | bis Widerruf, max. 24 Mon.     | 10  |
| SUPPORT        | nein         | b                    | nein      | –            | 36 Mon.                        | –   |
| PRIVACY        | nein         | c                    | nein      | –            | 3 J. nach Abschluss            | –   |

### 8.2 Zweckbindung und Minimierung

- Jeder Posten in 50012 erbt Zweck und `retention_until` aus 50006/50005.
- 50054 legt je Feld `allowed_purpose_codes`, `sensitivity` und `requires_profiling` fest.
- Ein Profilingwiderspruch schließt nur Zwecke mit `profiling=true` aus (E21). Der Betroffene kann dann nur noch unsegmentierte Newsletter erhalten.
- Ein Marketingwiderspruch schließt alle Marketingzwecke aus. Zusätzlich setzt die Ingestion im Ledger für alle Marketingzwecke `revoked`.
- Gespeichert werden nur Bänder (Alter, PLZ-2, km-Band), Codes und Zähler.
- Ohne Freigabe höchstens zwei K2-Felder je Segment oder Export; Zählausgaben < k werden unterdrückt.
- K1-Felder erscheinen nie in `v_customer_card`, nie im Profilexport und nie im Artefakt.
- A9-Indikatoren (E28) werden nie abgeleitet.
- Mindestalter: Ein unbekanntes Alter gilt als nicht erfüllt. Alkohol, Tabak und Zahlart kommen erst ab 18 in Frage.
- Es gibt keine automatisierte Entscheidung (Art. 22, E23).

### 8.3 Klassen der Felder (Kurzfassung)

| Klasse | Felder                                                                                                                                         |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| K0     | Schlüssel 50062, `admission_barcode_hmac`, `used_code_hmac`, `bill_number_hmac`; nur `openbeatz_identity` bzw. Quell-Store                     |
| K1     | `BNPL_USER`, `ALCOHOL_TOBACCO_AFFINITY`, `top_fnb_class` (alkoholbezogen), `clv_expected_next_cents`, `preferred_payment_method_code` bei BNPL |
| K2     | `AGE_BAND*`, `GENDER`, `POSTAL_AREA2`                                                                                                          |
| A9     | Barrierefreiheit/Inklusion (Ausgabeart, Gebühr, Kontingent); nie in der Karte                                                                  |
| X      | alle Klartext-Personendaten (Abschnitt 3, „Nie im Store“)                                                                                      |

### 8.4 Löschung (Art. 17): `openbeatz.execute_privacy_request(request_row_id)`

Die Funktion ist SECURITY DEFINER und nur für `openbeatz_privacy_officer` ausführbar. Sie setzt `SET LOCAL openbeatz.privacy_erase = 'on'` und `openbeatz.privacy_request_row_id` und läuft in diesen Schritten:

1. `openbeatz_identity.erase_customer()` aufrufen. Die Funktion bestimmt die Merge-Familie selbst rekursiv. Die Erweiterung von `erase_observation` löscht 50067 und 50068 mit. Die gelöschten Beobachtungen (Status `erased`) sperren den Wiederaufbau aus denselben Quelldatensätzen; `persist.ts` und `engine.ts` überspringen sie bereits. Eine eigene Sperrtabelle ist nur nötig, wenn F-CC9 auch neue Quelldatensätze erfasst (50075 reserviert).
2. 50012, 50015–50017, 50070, 50072 und 50074 der Merge-Familie löschen.
3. 50013 zu Tombstones ohne Zweckdetails umwandeln.
4. In 50052 `erased` buchen und frühere Posten löschen. Offene Exporte erhalten einen Leave-Posten.
5. 50069 → `superseded` und Ingestion `privacy_erase` an Odoo. Odoo anonymisiert den Partner; der Ledger-Nachweis bleibt nach Odoo-Regel erhalten (O9).
6. Tombstone setzen: `status='erased'`, `erased_at`, `blocked_scope='all'`; gesetzte `restricted_*`-Felder bleiben als Historie stehen. `display_name` bleibt `Kunde <Nr>` (E22).
7. Die Belege 50100 ff. behalten `customer_row_id` (§ 147 AO). Die Zähler landen in 50014 `result_counts`.

### 8.5 Einschränkung, Widerspruch, Auskunft, Aufbewahrung

**Art. 18 (Einschränkung):**

- `status='restricted'`, `restricted_at`, `restriction_reason`.
- Die Jobs überspringen den Debitor; seine Snapshots bleiben eingefroren.
- Er ist aus allen Segmenten und Exporten ausgeschlossen (`privacy_blocked`).
- Bei Aufhebung geht der Status zurück auf `active`. `restricted_at` bleibt als Historie stehen; der CHECK verlangt nur die Richtung restricted ⇒ gesetzt.
- Zusammenführung: `openbeatz.merge_customers` (SECURITY DEFINER, für den Schreiber der Identitätsauflösung freigegeben) überträgt Einschränkung und Widersprüche des zusammengeführten Debitors auf den Überlebenden, sodass eine Zusammenführung den Schutz nie aufhebt und den IR-Lauf nicht abbricht.
- Nach einer Löschung wird die Odoo-Verknüpfung tombstoned (Partner 0, `erased:<row_id>`); Einwilligungs- und Engagement-Zeilen eines gelöschten Debitors können nicht mehr angelegt werden.

**Art. 21 Abs. 1 (Widerspruch gegen Profiling):** `profiling_objection_at`. Folge: `profiling_blocked`.

**Art. 21 Abs. 2 (Widerspruch gegen Werbung):** `marketing_objection_at` und Ledger `revoked`. Folge: `marketing_blocked`.

**Art. 15 (Auskunft):** `openbeatz.build_access_report(customer_no)` liefert:

- Stammfelder;
- Merkmale mit Quelle (Rolle, Edition) und Grund der Rangfolge;
- Kennzahlen mit den Erklärzeilen aus 50072 (lit. h);
- Segmentintervalle, Consent-Projektion, Odoo-Link und Datenschutzvorgänge.

Der Bericht enthält keine HMAC-Werte. Die Klartext-Stammdaten ergänzen Odoo bzw. der IR-Lauf.

**Aufbewahrung:** Der Job `retention_purge` läuft wöchentlich.

| Objekt                    | Frist                                                     |
| ------------------------- | --------------------------------------------------------- |
| 50012, 50015–50017, 50072 | letzter Stand plus Monatsultimo, 24 Monate                |
| 50067                     | Lebensdauer der Beobachtung, höchstens `retention_months` |
| 50070                     | 24 Monate                                                 |
| 50073                     | ohne Frist (keine Personendaten)                          |
| 50052                     | 24 Monate nach Leave                                      |

### 8.6 Rollen

| Rolle                                                  | Rechte                                                                                                                                                                                                                                  |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `openbeatz_store_writer` (vorhanden; IR und Projektor) | wie heute, dazu 50067 und 50068 (INSERT). Kein `EXECUTE` mehr auf `erase_*`. UPDATE auf `ob_customer` bleibt, aber Datenschutzfelder schützt der Guard-Trigger.                                                                         |
| `openbeatz_profile_writer` (neu)                       | 50012, 50015–50017, 50072, 50073; `EXECUTE derive_customer_attribute_candidates`; nicht 50010, kein SELECT auf `openbeatz_identity`                                                                                                     |
| `openbeatz_consent_projector` (neu)                    | 50013, 50069 (Status), 50070                                                                                                                                                                                                            |
| `openbeatz_segment_admin` (neu)                        | 50050–50054, 50071, 50074; `odoo_partner_ref` lesen                                                                                                                                                                                     |
| `openbeatz_marketing_reader` (neu)                     | nur `v_customer_card`, `v_customer_contact_point`, `v_customer_consent_current`, `v_customer_reachability_preview`, `v_customer_engagement_current`, `v_segment_*`; **nie** `openbeatz_identity.*` und nie `v_customer_card_restricted` |
| `openbeatz_privacy_officer` (neu)                      | `execute_privacy_request`, `build_access_report`, `erase_*`, `v_customer_card_restricted`                                                                                                                                               |
| `openbeatz_store_reader` (vorhanden)                   | wie heute, dazu die neuen Reader-Sichten ohne Marketing- und K1-Inhalt                                                                                                                                                                  |

Die Default Privileges in `bootstrap-roles.sql` geben dem Writer SELECT/INSERT/UPDATE auf jede neue Tabelle. Für 50012, 50013, 50052, 50053, 50067, 50068, 50070, 50072 und 50074 wird deshalb UPDATE ausdrücklich entzogen, und die append-only-Trigger sind Pflicht.

---

## 9 Tests und Qualitätstore

### 9.1 Migrationstests (`openbeatz-store/src/migrations.test.ts`, `schema.test.ts`)

1. Neue Tabellen im richtigen Schema; RLS und FORCE; Policy `tenant_isolation`; keine Verweise auf `ticketpay`/`get`.
2. CHECKs:
   - `display_name` bei Personen `^Kunde [0-9]+$`, auch für Nummern ≥ 100000; `@` bei Organisationen wird abgelehnt;
   - `country_code` bei Personen ist NULL;
   - `status` ↔ `merged_into_row_id`/`erased_at`; restricted ⇒ `restricted_at`;
   - genau ein Wert in 50067; Wertregel in 50012;
   - `value_code` mit `@`, mit Kleinbuchstaben oder mit einer Ziffernfolge ≥ 5 wird abgelehnt;
   - `value_int` außerhalb von `int_min`/`int_max` wird abgelehnt;
   - `evidence_status` in 50068 ist fest; `ds_confirmation` nur als `value_class` und nie weitergeleitet;
   - Satzart-CHECK in 50013;
   - HMAC- und Referenzmuster, Muster für `evidence_reference` in 50069.
3. Generierte Spalten: Ein Profilingwiderspruch setzt `profiling_blocked`, aber **nicht** `privacy_blocked` und nicht `marketing_blocked`.
4. Guard-Trigger: Der Writer kann `status='erased'`, `blocked_scope` und die Widerspruchsfelder außerhalb von `execute_privacy_request` nicht setzen.
5. 50069: Ein zweiter aktiver Link je Debitor oder je Partner wird abgelehnt.
6. Append-only: UPDATE/DELETE auf 50012, 50013, 50052, 50053, 50067, 50068, 50070, 50072 und 50074 wird abgelehnt; mit gesetztem `openbeatz.privacy_erase` innerhalb der Datenschutzfunktion ist es erlaubt.
7. Rollen und Grants nach 8.6; `erase_*` ist für den Writer nicht mehr ausführbar.
8. `contracts.ts` stimmt mit der DB überein (merged/restricted/erased, `mergedIntoRowId`, sso/odoo).
9. `v_openbeatz_customer_overview` zeigt weder `merged` noch `erased` und summiert beim Überlebenden.

### 9.2 Fachliche SQL-Szenarien (synthetische Fixtures)

| Nr. | Szenario                                                                                                     | Erwartung                                                                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | Selbstkauf                                                                                                   | beide Rollen am selben Debitor, Umsatz einmal                                                                                                   |
| S2  | Gruppe mit Käuferkopie: 4 Tickets, davon 2 `closed` mit eigenen Daten, 1 `closed` mit Kopie, 1 `auto_closed` | Umsatz nur beim Käufer. Merkmale nur von den 2 Inhabern. `tickets_for_others_count = 2`.                                                        |
| S3  | Umpersonalisierung                                                                                           | Vorgänger ohne Teilnahme, Nachfolger mit Teilnahme ohne Kauf, Gebühr nur beim Zahler                                                            |
| S4  | Weiterverkauf                                                                                                | `resale_volume_cents` nie in net, CLV oder RFM; der Erstkauf bleibt                                                                             |
| S5  | Crew-Sammelticket mit ≥ 10 Zuordnungen                                                                       | `accredited`, in keiner Kennzahl, Lebenszyklus EXCLUDED, nur Segment CREW                                                                       |
| S6  | Chip-Übergabe (Name ≠ Käufer, nicht personalisiertes Ticket)                                                 | Cashless und Merkmale beim Chip-Nutzer; der Käufer erbt nichts; der Inhaber hat nur den Einlass                                                 |
| S7  | Kartentausch                                                                                                 | Sessions verkettet, keine Doppelzählung                                                                                                         |
| S8  | Gästeliste                                                                                                   | kein Umsatz, nie Wiederkäufer, GUEST_ONLY                                                                                                       |
| S9  | OB24                                                                                                         | `attended IS NULL`, `editions_attended_known` ohne OB24, nie NOSHOW                                                                             |
| S10 | Add-on                                                                                                       | dem Käufer und der Edition des Elternauftrags zugerechnet, auch wenn der Add-on-Auftrag eine andere Käuferbeobachtung hat                       |
| S11 | Test-Event 108756                                                                                            | ausgeschlossen, in 50072 gezählt                                                                                                                |
| S12 | Merge                                                                                                        | Karte beim Überlebenden, Segment leave/join, keine Doppelzählung                                                                                |
| S13 | Split                                                                                                        | Diff `cleared`/`observed` in 50012                                                                                                              |
| S14 | Löschung                                                                                                     | 0 Posten, Tombstone `Kunde <Nr>`, Segment `erased`; der nächste IR-Lauf baut aus denselben Quelldatensätzen nichts wieder auf (Status `erased`) |
| S15 | Einschränkung / Profilingwiderspruch / Marketingwiderspruch                                                  | jeweils die richtigen Ausschlüsse; beim Profilingwiderspruch bleiben EVENT_OPS und MKT_NEWSLETTER erlaubt                                       |
| S16 | U16, 16-17, UNKNOWN                                                                                          | aus Marketing ausgeschlossen                                                                                                                    |
| S17 | Segmentfreigabe mit K1-Feld ohne Profiling, mit drei K2-Feldern oder mit A9-Feld                             | abgelehnt                                                                                                                                       |
| S18 | Merkmalskonflikt (gleicher Rang, bei Adresse gleiche Edition)                                                | erscheint in `v_customer_attribute_conflict`                                                                                                    |
| S19 | Vorschau: Abmeldung nach der Einwilligung; jüngster Eintrag ist ein DOI-Satz                                 | `email_reachable_preview = false` bzw. korrekte Auswertung (prüft Klammerung und Trennung der Satzarten)                                        |
| S20 | Lebenszyklus-Grenzfälle                                                                                      | jede Kombination von L/P/cnt, Gast, Teilnahme und nichts davon ergibt genau eine Phase                                                          |
| S21 | Chip-Session ohne Ticket                                                                                     | keine Teilnahme, kein Umsatz beim Inhaber                                                                                                       |
| S22 | Holdout                                                                                                      | kein Debitor erhält wegen negativer Hashwerte immer Holdout; Verteilung ≈ `holdout_pct`                                                         |
| S23 | Kohorte                                                                                                      | `cohort_size` ist über alle Editionsspalten gleich; Zellen < k sind leer                                                                        |

### 9.3 IR-Tests

- `attributes.ts`: Bandgrenzen (Eventstart −1/0/+1 Tag), Sentinel-Geburtsdaten, Geschlecht-Mapping (m/f/d, Male/Female/Various/Unspecified), PLZ-2 für DE/AT/CH, leeres Land + PLZ-5 → DE, Sprache in Großbuchstaben, `age` wird nie als Band verwendet.
- Flags `holder_*_is_buyers`; `auto_closed` liefert keine Inhaberbeobachtung; ein nicht primärer Chip-Nutzer liefert keine Beobachtung.
- Kein Klartext in persistierten Zeilen: Snapshot-Test über alle geschriebenen Spalten und Regex-Scan des SQL-Logs.

### 9.4 Odoo-Tests

- `consent` ohne `evidenceStatus` wird abgelehnt; `ticketpay_checkout` mit `verified` wird abgelehnt.
- DOI-Ablauf und DOI-Ablauffrist.
- Blacklist → Ledger `revoked`.
- `segment.member` → `resolve_partners()`.
- `mailing.py` lehnt Listen weiterhin ab.
- Frequenzgrenze und Holdout.
- `privacy_erase` anonymisiert den Partner, und die Ledger-Einträge bleiben erhalten.
- Partner-Ingestion ohne verifizierte E-Mail bei vorhandener gleicher E-Mail → `dedupe_review`.

### 9.5 Qualitätstore je Lauf (in 50008 protokolliert; bei Verstoß `failed`, dann wird nichts veröffentlicht)

| Tor                  | Prüfung                                                                                                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1 PII-Scan          | Regex über alle Textspalten der Kundentabellen und -sichten: `@`, `\d{5,}`, Datumsmuster, `+49`/`0049`. Soll: 0.                                                                                                |
| Q2 Abdeckung         | Anteil bezahlter Hauptaufträge mit Debitor ≥ 99 %; der Rest steht in der Prüfliste.                                                                                                                             |
| Q3 Merkmalfüllung    | je Rolle ≥ Quellfüllrate − 10 Pp.: Alter C ≥ 85 %, Geschlecht H/C ≥ 75 %, Sprache B ≈ 100 %; `UNKNOWN` beim Altersband ≤ Quelllücke + 2 Pp.                                                                     |
| Q4 Abstimmung        | Σ `ticket_gross_cents` aller Debitoren + nicht zugeordnet = 579.884.410 Cent (OB26) ± 0. Ticketzahl = 45.095 + Tickets mit Preis 0 ohne Vorgänger.                                                              |
| Q5 Besuch            | 0 `attended`-Werte ≠ NULL für Editionen mit `attendance_source='none'`                                                                                                                                          |
| Q6 Konflikte         | `GENDER`-Konflikte < 2 % der Debitoren mit ≥ 2 Quellen; alle Merkmale < 3 %; sonst IR-Review                                                                                                                    |
| Q7 k-Anonymität      | keine Aggregatzelle < k im Reader; die Kombination AGE_BAND × GENDER × POSTAL_AREA2 nie in Exporten                                                                                                             |
| Q8 Segmente          | Jede Zugehörigkeit ist erklärbar (`matched_groups` nicht leer). 0 Debitoren mit `customer_class='accredited'` in Marketingsegmenten. Odoo `accepted` = `member_count − unlinked_count − blocked_preview_count`. |
| Q9 Erklärbarkeit     | je KPI: Summe erklärter Eingaben = Faktenzeilen; eine Wiederholung ergibt denselben Hash                                                                                                                        |
| Q10 Drift            | Segmentgröße ± 30 % gegenüber dem Vorlauf → Warnung und Freigabe                                                                                                                                                |
| Q11 Versionsbindung  | Snapshots nur mit `approved`-Version; `ir_run_row_id` gesetzt                                                                                                                                                   |
| Q12 Merge-Integrität | Kein aktiver Posten zeigt ohne Auflösung auf `merged`; Overview ohne `merged`                                                                                                                                   |
| Q13 Aufbewahrung     | 0 Posten mit `retention_until < heute` nach `retention_purge`                                                                                                                                                   |
| Q14 Consent          | Vorschaugröße NL ≤ Anzahl `granted`/`verified`/DOI `confirmed` in Odoo                                                                                                                                          |
| Q15 A9               | 0 Merkmale, Kennzahlen oder Segmentfelder mit Bezug auf BARRIEREFREI/Inklusion                                                                                                                                  |

---

## 10 Artefakt-Darstellung (maskiert)

**Datengrundlage:**

- Nur synthetische Beispielwerte, deutlich als „Beispiel, fiktiv“ gekennzeichnet.
- Keine echten Debitornummern, keine HMAC-Werte, keine Einzelsätze.
- Echte Zahlen nur als Aggregate aus Abschnitt 2 (Füllraten in Prozent, Editionssummen); Zellen < 10 erscheinen als „< 10“.

**Aufbau (Navision-Debitorkarte mit Registern):**

1. **Kopf:** „Kunde 1234“ (fiktiv); Chips für Klasse, Status, Gesperrt-Symbol mit Umfang, `identity_confidence` und Lebenszyklusphase.
2. **Allgemein:** Rollenzähler B/H/GH/C/S, erste und letzte Edition, erste und letzte Sichtung, Datenumfang.
3. **Merkmale:** nur Bänder (Altersband, Geschlechtscode, Land, PLZ-Gebiet als „DE-8x“, Sprache, Zugangsklasse).
   - Je Feld ein Info-Popover mit Quelle/Rolle, Edition, Rangfolge, Kandidaten, Konflikt, DS-Klasse und Zweck.
   - K2-Felder erscheinen erst nach dem Hinweis „Zweck freigegeben?“.
4. **Kennzahlen:** Kacheln für netto, AOV-Index, CLV-Band, Cashless-Band, Check-in-Quote und RFM (`545 → CHAMPION`). Jede Kachel hat „Warum?“ mit den Erklärzeilen aus 50072.
5. **Lebenslauf:**
   - Editionsleiste OB22–OB27 mit den Zuständen gekauft, teilgenommen und besucht.
   - OB24 grau als „nicht messbar“, OB25 mit dem Hinweis „nur GET“.
   - Dazu Kategorien und Einlasstag.
6. **Marketing:**
   - Consent-Matrix Kanal × Zweck mit dem Hinweis „Vorschau, Versandentscheidung in Odoo“.
   - Erreichbarkeit als Ja/Nein-Symbole ohne Adressen.
   - DOI-Status, Engagement-Band, Odoo-Link ja/nein.
   - Klartextfelder als „nur in Odoo“ mit Schloss-Symbol.
7. **Segmente:** aktuelle Zugehörigkeiten mit Beitrittsdatum und `matched_groups`.
8. **Datenschutz:** Sperrumfang (drei Flags), offene Vorgänge, Aufbewahrung bis.

**Zusatzseiten:**

- Feldkatalog als filterbare Tabelle (Gruppe, DS-Klasse, Zweck, Aktualisierung, heute verfügbar ja/nein).
- Segmentkatalog mit JUNE-Spalte.
- Einwilligungsfluss als Diagramm: IR → 50068 → Ingestion → Ledger/DOI → 50013.
- Nummernplan 50005–50079 mit Migration.
- Kohortenmatrix als Struktur („n/a bis zum ersten IR-Lauf“).

K1- und A9-Felder werden grundsätzlich nicht dargestellt.

---

## 11 Offene Fragen

| Nr.   | Frage                                                                                                                                                                                                                                                                                                                             | Blockiert                  |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| F-CC1 | Migrationsnummer der Belege 50100–50121 (früher `sales_documents` 0009 und `chip_session_links` 0010). Liefert der Projektor sie in 0010 oder mit eigener Nummer? Audit 5.1/5.3 neu nummerieren (0011 customer_card, 0012 dimensions_payment, 0013 posting_guards) und die Nummern der Quell-Stores an den Repo-Stand angleichen. | alle Kennzahlen (B-KPI)    |
| F-CC2 | Bestätigt der Analyse-Entwurf 0010 den Faktenvertrag 4.4 (inkl. `edition_no`, `main_buyer_customer_row_id`, `item_kind`, `issue_type_code`) bzw. die Timeline, die Tabellen 50007/50008/50015–50017 und die Nummernstrecke ab 50067?                                                                                              | Migration 0011             |
| F-CC3 | Freigabe der Merkmals- und Signalerzeugung im IR-Lauf (E1); `auto_closed` aus der Konfiguration; Filter `is_primary_identity`; `email_role` → `unknown`.                                                                                                                                                                          | Merkmale                   |
| F-CC4 | E13 umsetzen, bevor Newsletter-Signale importiert werden.                                                                                                                                                                                                                                                                         | Einwilligungsweg 2         |
| F-P1a | Rechtsgrundlage für Profiling und Segmente (Einwilligung oder berechtigtes Interesse).                                                                                                                                                                                                                                            | MKT_SEGMENT, MKT_PERSONAL  |
| F-P1b | Darf TicketPAY `newsletter=true` als `legacy_unverified` ins Ledger (Textversion unbekannt)? Mit Status `unknown` oder `granted`? Gilt das Inhaber-Häkchen als Erklärung des Inhabers, wenn der Käufer personalisiert hat?                                                                                                        | Weg 2                      |
| F-D1  | Bedeutung und Werteliste von `ds_confirmation` (Text).                                                                                                                                                                                                                                                                            | Signal bleibt gesperrt     |
| F-P2  | Sind Geschlecht und Altersband im Marketing zulässig?                                                                                                                                                                                                                                                                             | ALTER-18-24, GENDER-Filter |
| F-P4  | Mindestalter 16 oder 18 je Zweck.                                                                                                                                                                                                                                                                                                 | Altersfilter               |
| F-P5  | Geburtstag (Tag und Monat) in Odoo für Geburtstagsmails (JUNE-Automation) – mit eigener Einwilligung, oder gar nicht?                                                                                                                                                                                                             | Kontaktbrücke, Journey     |
| F-CC5 | Sind Alkohol- und Tabakaffinität, BNPL und `clv_expected_next` als Merkmal zulässig?                                                                                                                                                                                                                                              | K1-Felder                  |
| F-CC6 | DOI-Pflicht und Ablauffrist; Übergang der JUNE- und TicketPAY-Altbestände; zulässige Re-Permission-Wege ohne Werbemail (z. B. Opt-in im Checkout oder im SSO).                                                                                                                                                                    | NL                         |
| F-CC7 | Grenzwerte: Soft-Bounces bis zur Sperre, Engagement-Bänder, Frequenzgrenze, Holdout.                                                                                                                                                                                                                                              | Odoo O6/O7                 |
| F-CC8 | Nachweisstufe der Partner-Verknüpfung: Genügt `ingestion_ack`? Review-Regel bei gleicher, unverifizierter E-Mail.                                                                                                                                                                                                                 | 50069                      |
| F-CC9 | Genügt die Sperre über den Beobachtungsstatus `erased` (dieselben Quelldatensätze), oder muss auch ein neuer Quelldatensatz derselben Person (Schlüsselabgleich) gesperrt werden – und wäre das mit Art. 17 und der Datenminimierung vereinbar? Nur im zweiten Fall wird 50075 gebaut.                                            | Löschung                   |
| F-K3  | Altersbänder, PLZ-Raster AT/CH, Lebenszyklus-, RFM-, CLV- und Cashless-Grenzwerte (KPI-2026.1) nach dem IR-Probelauf; `group_min_tickets`; k.                                                                                                                                                                                     | Freigabe der Version       |
| F-K5  | Zählen Gästeliste und Freikarte als Teilnahme?                                                                                                                                                                                                                                                                                    | STAMMGAST, Lebenszyklus    |
| F-C1  | Regeltabelle für `ACCRED_CLASS` (Freitext `data`, Schwelle für Sammeltickets, ticketlose Zuordnungen, `ERL-EIN-GST`).                                                                                                                                                                                                             | Ausschlüsse                |
| F-M1  | Werteliste von `tp_ticket.tags`; Whitelist der Klassen für `used_code`/`campaign`.                                                                                                                                                                                                                                                | Codeklassen                |
| F-M2  | Nach Anwenden von ticketpay-store 0007 und get-store 0008 alle Events neu laden (T-Q5), damit `payment_method_code`, `language_code`, `used_code_hmac`, `personalize_status`, Ticketlinie und `ticket_type_name_hmac` gefüllt sind und die Klartext-Rechnungsnummern verschwinden.                                                | Datenlage                  |
| F-M3  | Im IR-Probelauf messen: Anteil `newsletter=true`, Käuferkopien je Personalisierungsstatus, Mobilanteil, `dob_sentinel`-Rate, Alters- und Geschlechtsverteilung je Rolle, Anteil `chip_transfer_suspect`.                                                                                                                          | Q3, Q6                     |
| F-M4  | `tp_ticket.ticket_downloads` (100 %) in den TicketPAY-Store aufnehmen?                                                                                                                                                                                                                                                            | `ticket_downloaded_flag`   |

**Zu korrigierende Dokumentstellen** (folgen aus diesem Dokument):

- **Audit 5.1/5.3:**
  - 0006 enthält weder `restricted`/`erased` noch `sso`/`odoo`; beides kommt jetzt mit 0011.
  - Nummern neu vergeben; `ob_payment_method` → 0012.
  - Quell-Store-Nummern: ticketpay-store 0007 = `order_ticket_commercial_fields` (committet); get-store 0008 committet.
- **Audit W15:** 50011 ohne `odoo_partner`; die Partnerreferenz steht in 50069.
- **Plan 50010:** FlowFields statt gespeicherter Spalten; Regel für `display_name`.
- **Plan 50011:** nur `sso_user`; die Typen EMAIL/PHONE/NAME_DOB/ODOO_PARTNER/GET_COMPANY streichen.
- **Plan 50012:** zweistufig über 50067.
- **Plan 50013:** Bezug über 50069, zusätzliche Spalten.
- **Plan 50006:** Rangfolge je Merkmal als `source_rank`; `ticketpay_buyer` nicht für GENDER.
- **Plan 2.4/2.5:**
  - `ERL-*`-Codes (VIP über das Artikelmerkmal BEREICH bzw. `ERL-UPG-VIP`, nicht `ERL-EIN-VIP*`);
  - Hauptauftrag nach Audit 4.1/4.2;
  - „Festivals besucht“ mit `attendance_source`.
- **Plan 2.6/2.7 und 5.1 (Zeilen 1141 ff.):** Merkmale entstehen im IR-Lauf.
- **Plan 5.x, Zeile 1155:** Profilexport ohne Altersband und PLZ-Gebiet (Weg 4).
- **Plan B4, C14, C15, C20, F-D4 und Audit 1.4:**
  - Historie OB22–OB27 ist geladen;
  - Zahlart aus `payment_method_code`;
  - Kampagne 2,4 % und Code 19,7 % sind quellbelegt;
  - Land aus der Anschrift.
- **IR-Spec 2.8:** `gender` bleibt kein Schlüssel, wird aber als vergröbertes Merkmal (50067) gelesen; `age` bleibt reine DOB-Prüfung.
- **F-P1:** in F-P1a und F-P1b aufteilen.
- **Audit 4.8 ↔ `config.ts:37`:** angleichen; Audit 4.8 ↔ `observations.ts` (Filter `is_primary_identity`) angleichen.

---

## Korrekturen durch Prüfung

Geprüft wurde gegen den Code (`packages/openbeatz-store/migrations/0006_identity_resolution.sql`, `bootstrap-roles.sql`, `identity-resolution/src/{config,mapping,observations,persist,engine}.ts`, `contracts.ts`, `ticketpay-store`/`get-store`-Migrationen, `odoo_addons/openbeatz_marketing_*`, `ticketpay-to-odoo-sync.ts`), gegen die Dokumente (Segmentplan, Artikelplan, Audit 4.x/5.1, IR-Spec) und gegen aggregierte Zählungen auf `tpstore`/`getstore`/`obstore`. Personendaten wurden nicht gelesen.

**Code und Schema**

- **K1 Qualitätsflags:** `get_drift` und `chip_transfer_suspect` stehen bereits im CHECK (0006:493-497). Neu sind nur `holder_dob_is_buyers`, `holder_address_is_buyers`, `shared_ticket`, `accredited` und `guest_list`; letzteres verlangt Audit 4.7, es fehlte bisher. Das DDL ist ergänzt.
- **K2 E10 (Chip-Nutzer):** Der IR-Lauf filtert `is_primary_identity` heute nicht (`observations.ts:540-600`). `chip_transfer_suspect` bedeutet nur „Name ≠ Elternbeobachtung“ und trifft jede legitime Weitergabe eines nicht personalisierten Tickets. Das Flag schließt deshalb nicht die eigenen Merkmale aus, sondern nur die Übertragung auf den Eltern-Debitor. Der Zuordnungsstatus ist immer `Ok` (Typ `TicketScan`) und damit kein Besuchsnachweis.
- **K3 Sperre gegen Wiederaufbau:** Die Sperre existiert bereits über den Beobachtungsstatus `erased` (`persist.ts:164-167`, `engine.ts:162-175`). 50075 wird nicht gebaut und nur für F-CC9 reserviert. 8.4 Schritt 3 entfällt; S14 prüft den vorhandenen Mechanismus.
- **K4 Rollen:** Eine Rolle `openbeatz_identity_writer` gibt es nicht; es gibt nur `openbeatz_store_writer`/`_reader`.
  - Der Writer hat `EXECUTE` auf `erase_*` und erhält über Default Privileges SELECT/INSERT/UPDATE auf jede neue Tabelle.
  - Folgen: EXECUTE entziehen, UPDATE auf Posten entziehen, append-only-Trigger sind Pflicht, dazu ein Guard-Trigger für die Datenschutzfelder an 50010.
- **K5 Löschbarkeit:** Append-only-Posten ließen sich trotz „Löschung über Definer-Funktion“ nicht löschen, weil der Trigger auch für den Definer greift. Neu ist ein Bypass-Flag `openbeatz.privacy_erase`, das nur `execute_privacy_request` lokal setzt.
- **K6 Zugriff auf 50067:** Der Job `customer_attributes` hätte SELECT auf `openbeatz_identity` gebraucht, im Widerspruch zu „keine Leserolle“. Neu ist die Definer-Funktion `derive_customer_attribute_candidates`.
- **K7 CHECK für Einschränkung:** `ob_customer_restricted_valid` als Äquivalenz hätte Löschung und Aufhebung einer Einschränkung blockiert. Jetzt gilt nur die Implikation.
- **K8 Nachtrag `created_at`:** `created_at` per Default hätte bei Bestandszeilen das Migrationsdatum geschrieben. Jetzt wird es aus dem Cluster bzw. `observed_at` nachgetragen.
- **K9 `is_marketing`:** 5.11 nutzt `purpose.is_marketing`, 50005 hatte die Spalte nicht. Sie ist ergänzt.
- **K10 Rangfolge mit Gleichrang:** E27 verlangt Gleichrang B = H, und `array_position(text[])` kann keinen Gleichrang abbilden. Jetzt steht die Rangfolge als `source_rank jsonb` mit technischen Rollennamen im Katalog. Auch die Konfliktprüfung bei `edition_first` wurde auf „gleiche Edition“ korrigiert.
- **K11 Muster für `value_code`:** Das Muster erlaubte Ziffernfolgen ≥ 5 (Test 9.1 behauptete das Gegenteil). Außerdem war `value_int` unbegrenzt, sodass z. B. ein Geburtsjahr hätte gespeichert werden können. Ergänzt sind `!~ '[0-9]{5,}'` und die Grenzen `int_min`/`int_max` aus 50006.
- **K12 LANGUAGE:** Das Muster verlangt Großbuchstaben, die Spec nutzte aber `de`/`en` und `LANGUAGE='en'`. Jetzt wird `LANGUAGE` groß gespeichert, das Segment prüft `'EN'`, `EMAIL_STATUS`/`MOBILE_STATUS` ebenfalls in Großbuchstaben.
- **K13 `ds_confirmation`:** Das Feld ist Text, kein Boolean. 50068 bekommt `signal='value_class'` und `value_class`; der CHECK koppelt die Feldart.
- **K14 Engagement-Ereignisse:** Odoo kennt `accepted`, nicht `sent`. 50070 ist angepasst. Die Suppression-Gründe sind heute nur hard_bounce/manual/provider (O5 ergänzt).
- **K15 Löschung in Odoo:** `consent.ledger.partner_id` hat `ondelete="cascade"`. `privacy_erase` muss anonymisieren und darf nie löschen (O9).
- **K16 Partner-Ingestion:** `_ingest_partner` aktualisiert bestehende Partner nie und legt bei unverifizierter E-Mail stillschweigend einen neuen an (O10 präzisiert).
- **K17 Engagement-Referenz:** Die Engagements aus `ticketpay-to-odoo-sync.ts:121-127` tragen `partnerIdentity` nur mit SSO und bleiben ohne SSO unaufgelöst. Sie werden auf `KU-<Nr>` umgestellt (E18).
- **K18 Odoo-Namenskonvention:** Die Konvention lautet `openbeatz_*`, nicht `x_ob_*`. Das Profil liegt im Modul-Modell `openbeatz.marketing.customer.profile` (O13). Die vorhandenen Partnerzähler (Plan B10) werden berücksichtigt.
- **K19 Organisationsart:** `mapping.ts` erzeugt heute nur `person` oder `organization`, nie `unknown` (E8 präzisiert).
- **K20 Kontrakt:** `contracts.ts` fehlt zusätzlich `sourceOfTruth` sso/odoo.
- **K21 Rollenzähler:** `v_openbeatz_customer_identity` liefert die Rollenzähler bereits. Sie werden wiederverwendet; die Sicht schließt `erased` nicht aus.
- **K22 SSO-Typ:** Der IR-Typ `SsoLogin` enthält `birthdate` (anders als das OIDC-Modell des sso-client). Präzisiert.

**SQL-Logik**

- **K23 Consent-Sicht:** `v_customer_consent_current` mischte Consent-, DOI- und Abmeldesätze in einem `DISTINCT ON`. War der jüngste Satz ein DOI, war `status` NULL und die Vorschau falsch. Jetzt gibt es je Satzart eine CTE, und der Satzart-CHECK steht an 50013.
- **K24 `engagement_band`:** `delivered_ever` war mal int, mal bool. Jetzt ist es bool, die Bedingung lautet `NOT delivered_ever`.
- **K25 Holdout:** `hashtext() % 100` liefert für negative Hashwerte negative Reste, sodass etwa die Hälfte immer im Holdout gelandet wäre. `hashtext` ist außerdem nicht versionsstabil. Neu ist ein md5-basierter Bucket. Test S22.
- **K26 Kohorten:** `cohort_size` wurde je Edition aus dem Join gezählt und war damit nicht die Kohortengröße. Jetzt wird die Größe aus `kpi_latest` gezählt, das Editionsraster per LEFT JOIN gebildet, und alle Zählzellen < k werden unterdrückt. Test S23.
- **K27 Lebenszyklus:** Debitoren ohne Kauf, Teilnahme und Einladung (nur SSO, nur abgebrochene Aufträge) fielen in keine Phase, obwohl S20 Vollständigkeit behauptet. Neu ist Rang 9 CONTACT_ONLY.
- **K28 Kaufedition:** Nach Audit 4.9 ist die Kaufedition „Edition mit verkauftem Ticket (4.2)“, nicht „bezahlter Hauptauftrag“. Wiederkäufer, RFM, Lebenszyklus und RUECKGEW27 sind umgestellt.
- **K29 Add-on-Zuordnung:** Add-ons wurden über den Käufer des Add-on-Auftrags zugerechnet, obwohl Audit 4.3 den Elternauftrag verlangt. Neu sind `main_buyer_customer_row_id` im Faktenvertrag und Test S10.
- **K30 Teilnahme:** Sie wurde über `LIKE 'ERL-EIN-%'` gezählt und schloss damit `ERL-EIN-AKK`/`-BER` ein. Außerdem galt jede Chip-Session als berechtigt. Jetzt zählt nur `item_kind='admission'` mit gültiger Eintrittsberechtigung des Session-Tickets; ticketlose Sessions begründen keine Teilnahme (S21).
- **K31 Editionen:** 5.4 gruppierte nach `event_row_id` (109885 ≠ OB25) und filterte weder Festival noch Test. Jetzt wird überall über `edition_no` gerechnet.
- **K32 Bevorzugte Kategorie:** 5.8 nutzte `:age_min_now` als Einzelparameter in einer Mengenabfrage, und das K3-Feld hätte bei Volljährigen Alkohol- und Tabakpräferenzen offengelegt. Jetzt sind ALK/TAB aus K3-Präferenzen immer ausgeschlossen, ebenso `GEB-*`, `DUR-*` und `MIN-*`.
- **K33 Mindestalter:** `AGE_MIN_NOW` nahm nur die jüngste Edition. Das Maximum über alle Editionen ist die engere sichere Schranke (E7).
- **K34 TP-Alter:** TP `age` als Ersatzquelle für das Band widerspricht IR-Spec 2.8 („only for the DOB check“) und bringt keinen Mehrwert (85,3 % < 92,2 %). Gestrichen.
- **K35 Qualitätstor Q4:** Mit `parent_ticket_row_id IS NULL` statt `price_cents > 0` bleibt die Summe gleich, die Ticketzahl steigt aber um die 100-%-Gutschein-Tickets. Q4 ist präzisiert (nachgezählt: 46.746 Tickets im Filter, davon 1.651 mit Preis 0).

**Daten und Füllraten (nachgezählt)**

- **K36 Ticketlose Zuordnungen:** OB26 hat 3.218 (6,4 %); die zuvor genannten 6.701 sind die Summe aus OB25 (3.483) und OB26.
- **K37 Sessions OB25:** OB25 hat 36.413 Sessions (`tag_session_hmac`), nicht „–“. Sessions = primäre Zuordnungen, genau eine je Session.
- **K38 Vorverkauf und Test:** Bezahlte Hauptaufträge OB27 aktuell 7.460 (nicht 7.462). Das Test-Event 108756 hat 2 Tickets. 50 Hauptaufträge in OB26 sind `approved` mit `paid=false` und zählen nicht.
- **K39 `ticket_type`:** Die Werte sind `print`, `premium_ticket` und `self_choose` (2), nicht `premium`.
- **K40 `has_company_name`:** Die Spalte steht an `get_ticket` (131 native Tickets), nicht an der Tag-Zuordnung. get-store 0009 (`accreditation_class`) gibt es noch nicht.
- **K41 Quell-Store-Migrationen:** ticketpay-store 0007 und get-store 0008 sind committet (HEAD `9964e34`), nicht nur im Arbeitsbaum; lokal sind sie nicht angewendet.
- **K42 `ticket_downloads`:** Das Feld ist in der Quelle zu 100 % gefüllt, fehlt aber im Store (neu F-M4).
- **K43 Weitere GET-Felder:** `is_identity_provider` (79,6 %) wird ausgewiesen, aber nicht genutzt. „Backstage Guest“ (436) wird als Signal für `ACCRED_CLASS=GUEST` bzw. `ERL-EIN-GST` aufgenommen.

**Artikelplan und Kategorien**

- **K44 Kategoriecodes:** `ERL-EIN-VIP*` existiert nicht. VIP ergibt sich aus dem Artikelmerkmal BEREICH=VIP bzw. `ERL-UPG-VIP`. Weitere Zuordnungen:
  - Frühstück `ERL-GAS-FRU`/`-VOR`;
  - Alkohol `ERL-GAS-BIE/-WEI/-SPI/-ALK`, Tabak `ERL-HAN-TAB`;
  - Gutschein `DUR-GSC` (nicht `DUR-GUT`, das ist Chip-Guthaben);
  - Parken/Bus `ERL-ZUS-MOB` (TicketPAY hat keinen Parkartikel);
  - Upgrade `ERL-UPG-TIC`;
  - Gebühren GEB-KUN-DRU/-VER/-GES/-UMP.
- **K45 Kategorienummer:** `item_category_code` verweist auf 50033; 50038 ist nur die Quellzuordnung.
- **K46 Frühbucher:** Die Frühbucherregel nutzt die Phasenklasse aus 50043 (FRUEHBUCHER/FRUEH) statt der Preisstufe.
- **K47 Ausgabeart:** Die Ausgabeart 50046 (GAESTELISTE, GEWINNSPIEL, AKKREDITIERUNG, PERSONAL) steuert `customer_class`, `GUEST_LIST`, das neue Merkmal `RAFFLE_TICKET` (JUNE C17 Gewinnspiel) und `ACCRED_CLASS=STAFF`.

**Datenschutz**

- **K48 Besondere Kategorien:** Ausgabeart BARRIEREFREI, Gebühr `GEB-ANB-BAR` und Kontingent Inklusion sind Gesundheitsindikatoren (Art. 9). Sie werden nie profiliert (E28, Klasse A9, Q15, Validierung). Spenden (`DUR-SPE`) werden nicht profiliert, und Trinkgeld und Spende gehen nicht in die Cashless-Ausgaben ein.
- **K49 Geschlecht:** `GENDER='D'` (134 bzw. 123) ist nie alleiniger Segmentwert. Eine Anrede wird nie aus dem Geschlecht abgeleitet.
- **K50 Nachweisreferenz:** `evidence_reference` in 50069 war Freitext und hätte PII aufnehmen können. Jetzt gilt ein Muster-CHECK.
- **K51 Inhaber-Häkchen:** Das Newsletter-Häkchen am Inhaberticket kann vom Käufer gesetzt worden sein. Das ist in F-P1b aufgenommen. Außerdem neu F-P5 (Geburtstag für die JUNE-Geburtstagsautomation).

**JUNE-Parität und Nummern**

- **K52 JUNE-Parität und Nummern:**
  - A01–A17 sind abgedeckt. Neu aufgenommen sind die bestehenden Odoo-Engagement-Segmente B01–B10 (`definition_source='engagement'`) und das Gewinnspiel (C17).
  - Nummern: 50067–50099 sind laut Segmentplan 2.1 frei, es gibt keine Kollision. 50018/50019 (Edge, Merge-Log) sind in 4.1 ergänzt. 50075 ist nur reserviert.
  - Weitere Dokumentkorrekturen sind ergänzt: Audit W15, Plan Zeile 1155, IR-Spec 2.8, Audit 4.8 ↔ `observations.ts`.
