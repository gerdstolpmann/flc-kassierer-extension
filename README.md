# Tools für den FLC-Kassierer

## Installation

Firefox: Nach [Releases](../../releases) gehen und auf die neueste Datei
mit Endung ".xpi" klicken. Firefox bietet an, die Erweiterung zu
installieren. Rechte werden erfragt, um auf die APIs zugreifen zu
können.

Chrome: Nach [Releases](../../releases) gehen und auf die neueste Datei
mit "chrome" im Namen und Endung ".zip" herunterladen. In einem
Ordner entpacken. In der URL-Bar chrome://extensions aufrufen.
Dort den Entwicklermodus einschalten, und "entpackte Erweiterung
laden". Hierbei den entpackten Ordner auswählen und bestätigen.
Die Erweiterung erscheint und muss noch im Sicherheitscheck
bestätigt werden.

Hinweis: Bei Chrome ist die Erweiterung nur lauffähig, solange
der Entwicklermodus eingeschaltet bleibt.

## Einrichtung

 - Zuerst einen Mandanten erstellen mit frei wählbarem Passwort.
 - Auf die Seite "Einstellungen" gehen, und die API-Token und das
   E-Mail-Passwort eintragen. Beides speichern.
 - Auf die Seite "Buchungen" gehen. Es werdeb wichtige Einstellungen
   von easyVerein abgeholt.


## Dokumente

- [`src/browser-extension`](src/browser-extension/README.md): Browser-Erweiterung (Chrome, Firefox)
- [`src/mail-bridge`](src/mail-bridge/README.md): HTTP-Zugang zum IMAP-Postfach (Docker-Container, Go)
- [`doc/Spezifikation.md`](doc/Spezifikation.md): Spezifikation
