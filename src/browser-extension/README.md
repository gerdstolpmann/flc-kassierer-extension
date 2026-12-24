# Die Browser-Erweiterung

Manifest-V3-Erweiterung für Google Chrome und Mozilla Firefox, gebaut mit
[Vite](https://vite.dev) und TypeScript (ohne UI-Framework).
Die Spezifikation steht in [`doc/Spezifikation.md`](../../doc/Spezifikation.md).

## Entwicklung

Voraussetzung: Node.js ≥ 22.

```bash
npm install
```

Einmalig bauen (Ergebnis in `dist/chrome` bzw. `dist/firefox`):

```bash
npm run build
```

Während der Entwicklung automatisch neu bauen:

```bash
npm run dev:chrome
```

```bash
npm run dev:firefox
```

Typprüfung:

```bash
npm run typecheck
```

Firefox-Version mit `web-ext lint` prüfen (nach dem Build):

```bash
npm run lint:firefox
```

### In den Browser laden

**Chrome:** `chrome://extensions` öffnen → „Entwicklermodus“ einschalten →
„Entpackte Erweiterung laden“ → `dist/chrome` auswählen. Nach einem neuen Build
auf der Erweiterungskarte auf „Neu laden“ klicken.

**Firefox:** `about:debugging#/runtime/this-firefox` öffnen →
„Temporäres Add-on laden …“ → `dist/firefox/manifest.json` auswählen.
Alternativ mit [web-ext](https://github.com/mozilla/web-ext), das bei
Änderungen automatisch neu lädt:

```bash
npx web-ext run --source-dir dist/firefox
```

Ein Klick auf das Erweiterungssymbol öffnet die Startseite in einem neuen Tab.

### GitHub Actions

Der Workflow [`.github/workflows/browser-extension.yml`](../../.github/workflows/browser-extension.yml)
führt bei Pull Requests und auf `main` Typprüfung, Build und `web-ext lint`
aus. Die fertigen ZIP-Dateien für Chrome und Firefox (ohne Source-Maps) stehen
auf der Seite des Workflow-Laufs unter „Artifacts“ zum Download bereit.

Für ein Release die Version in `package.json` erhöhen, mergen und taggen.
Der Workflow lässt dann die Firefox-Version bei addons.mozilla.org signieren
(Kanal „unlisted“: signiert, aber nicht im öffentlichen Katalog) und legt ein
GitHub-Release mit Chrome-ZIP, Firefox-ZIP und signierter Firefox-XPI an.
Die `.xpi`-Datei lässt sich in jedem Firefox per Drag & Drop installieren.

```bash
git tag extension-v0.2.0
```

```bash
git push origin extension-v0.2.0
```

Voraussetzungen für das Signieren:

- GitHub-Environment `Mozilla-AddOn` mit den **Secrets** `MOZILLA_USER`
  („JWT issuer“, Format `user:12345678:123`) und `MOZILLA_TOKEN`
  („JWT secret“). Beides gibt es auf addons.mozilla.org unter
  Developer Hub → „Manage API Keys“.
- Empfohlen: im Environment unter „Deployment branches and tags“ nur Tags
  `extension-v*` zulassen.
- Jede Version kann nur einmal signiert werden; für ein neues Release muss die
  Version in `package.json` erhöht werden.
- Da der Code gebündelt ist, wird der Quellcode (`src/browser-extension`)
  für die Prüfung durch Mozilla mit hochgeladen.

## Aufbau

```
manifest.ts               erzeugt manifest.json je Ziel (chrome/firefox)
icons/icon.svg            Vorlage des Icons
scripts/render-icons.cjs  rendert die Icon-PNGs (node scripts/render-icons.cjs, braucht Playwright)
vite.config.ts            Build: Seiten + Background-Worker
src/
  public/icons/           Icons der Erweiterung (16, 32, 48, 128 px)
  background/worker.ts    Background-Worker: führt alle Web-Requests aus
  shared/
    hosts.ts              Liste der erlaubten Web-Dienste (→ host_permissions)
    http.ts               request(): Web-Request über den Worker
    messages.ts           Nachrichtenformat Seite ↔ Worker
    settings.ts           Einstellungen in chrome.storage.local
    bookings.ts           Buchungstabelle in chrome.storage.local, CSV-Export
    easyverein-cache.ts   Cache für Bankkonten, Buchungskonten, Projekte
    mollie-transactions.ts  Mollie-Saldo-Transaktionen (dauerhaft), gebuchte IDs
    dates.ts              Datum in deutscher Zeit
    known-ref-numbers.ts  in easyVerein gefundene ref_numbers (Abgleich Mollie)
  api/
    easyverein.ts         easyVerein-Client (Rechnungsentwürfe)
    mollie.ts             Mollie-Client (Rechnungen, Auszahlungen, Saldo-Transaktionen)
    pretix.ts             pretix-Client (Ticket-Rechnungen)
    mail.ts               Zugriff auf das Postfach über den Dienst mail-bridge
  ui/
    common.css            gemeinsames Design aller Unterseiten
    layout.ts             Kopfzeile/Navigation, Liste der Unterseiten
    task.ts               einheitlicher Ablauf „Auftrag → LOS → Protokoll“
    dom.ts                kleine DOM-Helfer
  pages/
    index.html            Startseite
    settings/             Unterseite „Einstellungen“
    email-invoices/       Unterseite „E-Mail-Rechnungen hochladen“
    file-upload/          Unterseite „Dateien hochladen“ (PDF/JPEG per Drag & Drop)
    bookings/             Unterseite „Buchungen“
    mollie-invoices/      Unterseite „Mollie-Rechnungen holen“
    mollie-settlements/   Unterseite „Mollie-Auszahlungsberichte holen“
    pretix-tickets/       Unterseite „Tickets holen“
    mollie-reconcile/     Unterseite „Abgleich Mollie“ (mit freigegebenen Rücklagen)
    sumup-sales/          Unterseite „SumUp-Umsätze“
```

### Web-Requests und CORS

Erweiterungsseiten rufen Web-Dienste **nie direkt** auf, sondern immer über
`request()` aus `src/shared/http.ts`. Die Anfrage wird per
`runtime.sendMessage` an den Background-Worker geschickt, der sie mit `fetch`
ausführt. Weil alle Hosts in `host_permissions` des Manifests stehen, gelten
dort keine CORS-Einschränkungen.

- Neue Dienste werden **nur** in `src/shared/hosts.ts` eingetragen; daraus
  werden `host_permissions` erzeugt, und der Worker lehnt alle anderen Hosts ab.
- Binärdaten (PDFs) werden Base64-kodiert zwischen Seite und Worker übertragen
  (`responseType: 'bytes'`, Body-Art `bytes` bzw. `multipart`).
- Bei HTTP 429 (Rate-Limit, z.B. easyVerein) wiederholt der Worker die Anfrage
  bis zu dreimal und beachtet dabei `Retry-After`.
- Unter Firefox müssen Host-Berechtigungen ggf. vom Benutzer bestätigt werden;
  dafür gibt es auf der Einstellungsseite den Abschnitt „Zugriffsrechte“.
- Eingetragen sind u.a. die pretix-Instanz `tickets.flc-cloud.de` und der
  Mail-Dienst `mailbridge.flc-cloud.de` (Voreinstellung in den Einstellungen).
- Wird in den Einstellungen ein anderer Mail-Dienst eingetragen (z.B.
  `http://localhost:8080` zum Entwickeln), wird beim Speichern die
  Berechtigung für genau diesen Host angefordert (`optional_host_permissions`
  im Manifest), und der Worker erlaubt zusätzlich diesen Origin.

### E-Mail-Postfach

Browser-Erweiterungen können kein IMAP sprechen. Das Postfach wird daher über
den Dienst [`mail-bridge`](../mail-bridge/README.md) gelesen, der als
Docker-Container betrieben wird. Der E-Mail-Server ist beim Dienst
eingerichtet. In den Einstellungen der Erweiterung gibt jeder Benutzer seine
eigenen IMAP-Zugangsdaten ein; sie werden mit jeder Anfrage per HTTP Basic
Auth (über HTTPS) an den Dienst geschickt.

### Neue Unterseite hinzufügen

1. `src/pages/<name>/index.html` und `src/pages/<name>/<name>.ts` anlegen
   (Vorlage: `email-invoices`).
2. Die HTML-Datei in `vite.config.ts` unter `rolldownOptions.input` eintragen.
3. Die Seite in `PAGES` in `src/ui/layout.ts` eintragen.
4. Für den Ablauf „LOS → Protokoll“ `createTask()` aus `src/ui/task.ts` verwenden.

## Offene Punkte

- Icons fehlen noch.
