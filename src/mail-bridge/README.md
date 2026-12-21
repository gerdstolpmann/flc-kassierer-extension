# mail-bridge

Kleiner HTTP-Dienst in Go, der die PDF-Anhänge eines IMAP-Postfachs für die
Browser-Erweiterung bereitstellt. Browser-Erweiterungen können keine
TCP-Verbindungen öffnen und daher nicht direkt per IMAP auf ein Postfach
zugreifen; Netcup bietet weder JMAP noch eine HTTP-API für Postfächer an.

Der Dienst greift nur lesend auf das Postfach zu (Ordner wird mit `EXAMINE`
geöffnet, Anhänge mit `BODY.PEEK` gelesen). Die IMAP-Zugangsdaten liegen nur
beim Dienst, die Erweiterung kennt nur Adresse und Token des Dienstes.

## API

Alle `/v1`-Aufrufe erfordern den Header `Authorization: Bearer <BRIDGE_TOKEN>`.

| Aufruf | Ergebnis |
|---|---|
| `GET /healthz` | `200`, ohne Anmeldung (für Health-Checks) |
| `GET /v1/attachments` | `{"attachments":[{"id","from","subject","date","filename"}]}` – PDF-Anhänge der neuesten `MAX_MESSAGES` Nachrichten, neueste zuerst |
| `GET /v1/attachments/{id}` | Inhalt des Anhangs als `application/pdf` |

Fehler werden als `{"error": "…"}` mit Status `401`, `404` oder `502` (IMAP-Fehler) geliefert.
Als PDF gilt ein Teil mit Typ `application/pdf` oder einem Dateinamen auf `.pdf`.

## Konfiguration

Über Umgebungsvariablen, siehe [`.env.example`](.env.example):

| Variable | Bedeutung | Standard |
|---|---|---|
| `BRIDGE_TOKEN` | Geheimnis, das auch in der Erweiterung eingetragen wird (mind. 32 Zeichen) | – |
| `IMAP_ADDR` | IMAP-Server als `host:port`, z.B. `mx2f6c.netcup.net:993` | – |
| `IMAP_SECURITY` | `tls` (IMAPS) oder `starttls` | `tls` |
| `IMAP_USER`, `IMAP_PASSWORD` | Zugangsdaten des Postfachs | – |
| `IMAP_MAILBOX` | Ordner | `INBOX` |
| `MAX_MESSAGES` | Nur die neuesten N Nachrichten durchsuchen | `500` |
| `LISTEN_ADDR` | Adresse des HTTP-Servers | `:8080` |

Token erzeugen:

```bash
openssl rand -hex 32
```

## Betrieb

Der Dienst spricht selbst nur HTTP. Er muss **hinter HTTPS** betrieben werden
(TLS-Terminierung durch den Hosting-Anbieter oder einen Reverse-Proxy), da
das Token sonst im Klartext übertragen wird. Die Erweiterung akzeptiert für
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

Die Tests starten einen IMAP-Server im Speicher (`imapmemserver`) und prüfen
Auflisten, Herunterladen und Dekodieren der Anhänge.

Lokal starten (mit ausgefüllter `.env`):

```bash
set -a && source .env && set +a && go run .
```

In der Erweiterung dann als Adresse `http://localhost:8080` eintragen.
