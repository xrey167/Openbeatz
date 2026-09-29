# Lokale OpenBeatz-Instanz

Ein Aufruf baut nach dem Klonen des Repositorys eine vollständige lokale Datenbank auf: alle Daten
von TicketPAY und GET, die Projektion in den OpenBeatz-Store und die Identitätsauflösung.

```bash
git clone <repository> && cd Openbeatz
pnpm install
pnpm local:setup
```

Beim ersten Aufruf legt das Skript die Datei `.env.local` an (nur für dich lesbar, von Git
ignoriert), erzeugt die geheimen Schlüssel und hält an. Trage dort die beiden Zugangsdaten ein und
starte `pnpm local:setup` erneut:

| Variable                     | Bedeutung                          |
| ---------------------------- | ---------------------------------- |
| `TICKETPAY_API_KEY`          | API-Schlüssel von TicketPAY        |
| `OPENBEATZ_GET_BEARER_TOKEN` | Bearer-Token der GET-Schnittstelle |

Die Zugangsdaten stehen nur in `.env.local` oder in der Umgebung. Sie werden nie ausgegeben, nie in
Argumenten übergeben und nie in Git gespeichert.

## Was passiert

| Schritt         | Inhalt                                                                                                                       |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `prerequisites` | Node.js 22 oder neuer, pnpm, Docker Compose und die Zugangsdaten prüfen                                                      |
| `database`      | PostgreSQL 16 im Docker-Container starten (Port 55432, nur lokal erreichbar), drei Datenbanken anlegen                       |
| `migrate`       | alle Migrationen des TicketPAY-Stores, des GET-Stores und des OpenBeatz-Stores                                               |
| `build`         | Loader, Projektor, Identitätsauflösung und Analytics bauen                                                                   |
| `discover`      | alle TicketPAY-Events und alle GET-Projekte ermitteln und in `.env.local` merken                                             |
| `load`          | alle Ressourcen beider Quellen in die Quell-Stores laden (Aufträge, Tickets, Zahlungen, Gebühren, Kassenbuchungen, ...)      |
| `project`       | Quellsätze in den OpenBeatz-Store spiegeln, Brücke TicketPAY zu GET, Event-Stamm und Artikelkatalog aufbauen                 |
| `identity`      | Kunden ohne SSO über alle Editionen auflösen                                                                                 |
| `analytics`     | nur mit `--include analytics`: Kennzahlen, Segmente und Kohorten (braucht eine freigegebene Berechnungsversion, siehe unten) |
| `verify`        | Zeilenzahlen aller Tabellen in allen drei Datenbanken ausgeben                                                               |

Jeder fertige Schritt wird in `.local-instance/state.json` vermerkt. Nach einem Abbruch (Netz, Platte,
Strg+C) setzt `pnpm local:setup` beim nächsten Aufruf dort fort. Der Ladelauf erzeugt nur neue
Revisionen für geänderte Datensätze, ein erneuter Lauf aktualisiert also den Bestand.

## Weitere Aufrufe

```bash
pnpm local:setup --dry-run                  # nur anzeigen, was passieren würde
pnpm local:setup --only load,project        # Daten neu laden und projizieren
pnpm local:setup --events 118605             # nur ein TicketPAY-Event
pnpm local:setup --sources ticketpay         # nur TicketPAY (Projektion und Identitätsauflösung brauchen beide Quellen und werden dann übersprungen)
pnpm local:setup --postgres-url postgresql://benutzer:kennwort@host:5432   # eigener Server statt Docker
pnpm local:status                            # Stand der Schritte und Zeilenzahlen
pnpm local:down                              # PostgreSQL stoppen, die Daten bleiben
pnpm local:reset --yes                       # alles löschen (Container, Daten, Stand)
```

## Was mit „alle Daten“ gemeint ist

Die lokale Instanz enthält alle Tabellen der drei Stores mit allen Datensätzen, die die Quellen
liefern. Der Datenschutz des Datenmodells gilt dabei unverändert: Namen, E-Mail-Adressen,
Telefonnummern, Postanschriften, Geburtsdaten, Barcodes, Chipnummern, Belegnummern und Gutscheincodes
werden nicht gespeichert, sondern nur als domänengetrennte HMAC-Schlüssel (siehe
`packages/source-store-loader/README.md`). Klartext liest nur die Identitätsauflösung, und nur im
Arbeitsspeicher. Wer Klartext lokal braucht, muss das als eigene Entscheidung mit dem
Datenschutzverantwortlichen klären (F-P1); das Skript tut es nicht.

`OPENBEATZ_STORE_HMAC_SECRET` und `OPENBEATZ_IDENTITY_HMAC_SECRET` werden einmal erzeugt und dürfen
danach nicht geändert werden. Ohne sie lassen sich die gespeicherten Schlüssel nicht neu bilden.
Sichere `.env.local` deshalb wie ein Passwort.

## Analytics

Der Schritt `analytics` läuft nur mit `--include analytics`. Er berechnet Kennzahlen, Segmente und
Kohorten und veröffentlicht sie. Das Skript gibt die Berechnungsversion nicht selbst frei: ohne
freigegebene Version (Entscheidung F-P1, Datenschutzverantwortliche) endet die Berechnung mit einem
Hinweis, und alle übrigen Schritte bleiben gültig.

## Aufwand

Die Werte stammen aus dem vollständigen Lauf über alle Editionen (OB22 bis OB27):

- **Platz:** rund 30 GB für die drei Datenbanken. Plane 40 GB frei ein.
- **Zeit:** Der Ladelauf braucht mehrere Stunden, weil GET rund 2 Millionen Kassenpositionen und TicketPAY
  über 550.000 Gebührenzeilen liefert. Die Projektion dauerte im Vollauf etwa 30 Minuten, die
  Identitätsauflösung etwa 2,5 Stunden. Die Zeiten hängen stark von Netz und Schnittstellen ab.
- **Netz:** die Schnittstellen begrenzen die Abfragen, deshalb lässt sich der Lauf nicht beliebig
  beschleunigen. Mit `--events` und `--projects` lädst du zum Ausprobieren nur einen Teil.
