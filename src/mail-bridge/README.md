# mail-bridge

Kleiner HTTP-Dienst in Go, der die PDF-Anhänge eines IMAP-Postfachs für die
Browser-Erweiterung bereitstellt. Browser-Erweiterungen können keine
TCP-Verbindungen öffnen und daher nicht direkt per IMAP auf ein Postfach
zugreifen; Netcup bietet weder JMAP noch eine HTTP-API für Postfächer an.

Der Dienst liest das Postfach schreibgeschützt (Ordner wird mit `EXAMINE`
geöffnet, Anhänge mit `BODY.PEEK` gelesen). Einziger schreibender Zugriff ist
das Setzen eines Schlagworts (IMAP-Keyword, z.B. ein Thunderbird-Schlagwort)
an einer Nachricht; der Dienst löscht und verschiebt nichts.

Der IMAP-Server wird beim Dienst konfiguriert; alle Benutzer melden sich an
demselben Server an. Benutzername und Passwort gibt jeder Benutzer in der
Erweiterung ein. Sie werden mit jeder Anfrage übertragen, für die
IMAP-Anmeldung verwendet und vom Dienst weder gespeichert noch protokolliert.

## API

Alle `/v1`-Aufrufe erfordern die IMAP-Zugangsdaten des Benutzers per HTTP
Basic Auth (`Authorization: Basic base64(benutzer:passwort)`).

| Aufruf | Ergebnis |
|---|---|
| `GET /healthz` | `200`, ohne Anmeldung (für Health-Checks) |
| `GET /v1/attachments` | `{"attachments":[{"id","from","subject","date","filename","keywords"}]}` – PDF-Anhänge der neuesten `MAX_MESSAGES` Nachrichten, neueste zuerst; `keywords` sind die Schlagworte der Nachricht |
| `GET /v1/attachments/{id}` | Inhalt des Anhangs als `application/pdf` |
| `POST /v1/attachments/{id}/keyword` | Body `{"keyword":"erledigt"}`; setzt das Schlagwort an der Nachricht des Anhangs, Antwort `204` |

Fehler werden als `{"error": "…"}` geliefert: `401` (Zugangsdaten fehlen
oder IMAP-Anmeldung abgelehnt), `404` (Anhang nicht gefunden), `400`
(ungültiges Schlagwort), `409` (der Ordner speichert keine eigenen
Schlagworte) oder `502` (sonstiger IMAP-Fehler). Nach einer abgelehnten Anmeldung antwortet der
Dienst mit einer Sekunde Verzögerung, um das Durchprobieren von Passwörtern
zu bremsen.
Als PDF gilt ein Teil mit Typ `application/pdf` oder einem Dateinamen auf `.pdf`.

## Konfiguration

Über Umgebungsvariablen, siehe [`.env.example`](.env.example):

| Variable | Bedeutung | Standard |
|---|---|---|
| `IMAP_ADDR` | IMAP-Server als `host:port`, z.B. `mx2f6c.netcup.net:993` | – |
| `IMAP_SECURITY` | `tls` (IMAPS) oder `starttls` | `tls` |
| `IMAP_MAILBOX` | Ordner | `INBOX` |
| `MAX_MESSAGES` | Nur die neuesten N Nachrichten durchsuchen | `500` |
| `LISTEN_ADDR` | Adresse des HTTP-Servers | `:8080` |

## Betrieb

Der Dienst spricht selbst nur HTTP. Er muss **hinter HTTPS** betrieben werden
(TLS-Terminierung durch den Hosting-Anbieter oder einen Reverse-Proxy), da
die Zugangsdaten sonst im Klartext übertragen werden. Die Erweiterung akzeptiert für
den Mail-Dienst nur `https://`-Adressen (außer `localhost`).

Docker-Image bauen und starten:

```bash
docker build -t mail-bridge .
```

```bash
docker run --rm -p 8080:8080 --env-file .env mail-bridge
```

Das Image basiert auf `distroless/static` und läuft ohne Shell als
nicht-privilegierter Benutzer.

### Docker Compose

Eine fertige Compose-Datei liegt in
[`doc/mail-bridge-compose.yaml`](../../doc/mail-bridge-compose.yaml). Sie
startet das veröffentlichte Image, nur lokal erreichbar auf
`127.0.0.1:8085`; HTTPS übernimmt der vorhandene Reverse-Proxy. Die Anleitung
steht als Kommentar in der Datei.

### Fertiges Image aus GitHub Actions

Der Workflow [`.github/workflows/mail-bridge.yml`](../../.github/workflows/mail-bridge.yml)
testet den Dienst und baut das Image für `linux/amd64` und `linux/arm64`:

| Anlass | Ergebnis |
|---|---|
| Pull Request | Tests + Image bauen, **nicht** veröffentlichen |
| Push auf `main` | Image veröffentlichen als `latest`, `main` und `sha-<commit>` |
| Git-Tag `mail-bridge-v1.2.3` | Image veröffentlichen als `1.2.3` und `1.2` |

Veröffentlicht wird in der GitHub Container Registry:

```bash
docker pull ghcr.io/gerdstolpmann/flc-kassierer-extension/mail-bridge:latest
```

Neue Pakete in ghcr.io sind zunächst privat. Damit der Hosting-Anbieter das
Image ohne Anmeldung laden kann, auf GitHub unter „Packages“ →
`mail-bridge` → „Package settings“ die Sichtbarkeit auf „Public“ stellen.
Alternativ beim Anbieter mit einem Personal Access Token (Recht
`read:packages`) an `ghcr.io` anmelden.

Eine neue Version veröffentlichen:

```bash
git tag mail-bridge-v1.0.0
```

```bash
git push origin mail-bridge-v1.0.0
```

## Entwicklung

Voraussetzung: Go ≥ 1.24.

```bash
go test ./...
```

Die Tests starten einen IMAP-Server im Speicher (`imapmemserver`) mit zwei
Benutzern und prüfen Auflisten, Herunterladen und Dekodieren der Anhänge,
die Trennung der Postfächer und abgelehnte Anmeldungen.

Lokal starten (mit ausgefüllter `.env`):

```bash
set -a && source .env && set +a && go run .
```

In der Erweiterung dann als Adresse `http://localhost:8080` und die eigenen
IMAP-Zugangsdaten eintragen. Zum Ausprobieren ohne Erweiterung:

```bash
curl -u 'benutzer@example.org' http://localhost:8080/v1/attachments
```
