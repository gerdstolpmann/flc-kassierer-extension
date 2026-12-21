# Spezifikation der Browser-Erweiterung

Die Browser-Erweiterung soll für Manifest V3 entwickelt werden
und sowohl unter Google Chrome als auch Mozilla Firfox lauffähig sein.
Es werden mehrere Funktionen entwickelt, die jeweils auf einer
Unterseite der Erweiterung dargestellt werden.

# Unterseite "Einstellungen"

Hier sollen API-Token eingegeben werden können. Diese werden im Browser
als "chrome.storage" gespeichert. Nachdem die Token einmal eingegeben
sind, wird nur angezeigt, dass sie vorhanden sind (wie Passwort-Feld).
Man kann sie aber jederzeit überschreiben.

Folgende Token können eingegeben werden:
 - pretix-Token
 - Mollie-Token
 - SumUp-Token
 - easyVerein-Token

Außerdem:
 - Persönliche Zugangsdaten zum E-Mail-Postfach (Benutzername und Passwort),
   damit jeder Benutzer sein eigenes Postfach verknüpfen kann, sowie die
   Adresse des Mail-Dienstes (`src/mail-bridge`, voreingestellt).
   Browser-Erweiterungen können kein IMAP sprechen; der Mail-Dienst meldet
   sich mit diesen Zugangsdaten per IMAP an und stellt die PDF-Anhänge per
   HTTP bereit. Der E-Mail-Server selbst ist beim Mail-Dienst eingerichtet,
   da sich alle Benutzer an demselben E-Mail-Dienst anmelden.
 - Schlagwort für erledigte E-Mails (voreingestellt: "erledigt"). Einzutragen
   ist der Schlüssel, unter dem Thunderbird das Schlagwort als IMAP-Keyword
   speichert (für das Schlagwort "ERLEDIGT" meist "erledigt"). Leer heißt:
   kein Schlagwort setzen.

# Generelles Layout der Funktions-Unterseiten

Die folgenden Unterseiten sind alle so aufgebaut, dass ein Auftrag eingegeben
werden kann, und man dann auf einen "LOS"-Button klicken kann, damit der Auftrag
ausgeführt wird. Sobald dies geschehen ist, wird der Button ausgegraut, und auf
der restlichen Seite erscheint unter dem Button ein Ausführungsprotokoll. Falls
die Ausführung erfolgreich ist, wird "Fertig" angezeigt. Ggf. gibt es dann weitere
Interaktionen. Falls die Ausführung nicht erfolgreich ist (z.B. fehlgeschlagener
HTTP-Request, oder ein unerwartetes Datenformat), wird dies in rot angezeigt.
Der Auftrag kann dann korrigiert werden.

Die Unterseiten sollen ein einheitliches Design haben, und durch
eine gemeinsame CSS-Datei gestaltet werden.

# Unterseite "E-Mail-Rechnungen hochladen"

Eingabe des Auftrags:

Falls keine Zugangsdaten zum E-Mail-Postfach in den Einstellungen eingetragen sind, wird nur angezeigt,
dass aus diesem Grund kein Auftrag erstellt werden kann. Falls kein easyVerein-Token
in den Einstellungen konfiguriert ist, wird nur angezeigt, dass das easyVerein-Token
fehlt.

Ansonsten: Die E-Mails aus der Inbox des Servers werden eingelesen. Es werden alle
Nachrichten herausgefiltert, die herunterladbare Anhänge im PDF-Format haben.
Es wird eine Tabelle angezeigt, die für jede Nachricht anzeigt: Absenderadresse,
Betreff, Name des Anhangs.
Nachrichten, die bereits das Schlagwort für erledigte E-Mails tragen, sind
zunächst ausgeblendet. Ein Schalter "Erledigte anzeigen" blendet sie ein; sie
sind dann mit "✓ erledigt" gekennzeichnet.

Jeder Anhang kann durch eine Checkbox ausgewählt werden (Multi-Select). Unter der
Tabelle steht "Jetzt ausgewählte Anhänge nach easyVerein hochladen?" und dann der
LOS-Button.

Ausführung des Auftrags: Die ausgewählten PDF-Anhänge werden heruntergeladen und
in das easyVerein-System als Rechnungsentwürfe hochgeladen (per "invoice"-API).
Der Typ der Rechnung wird auf "Ausgabe" gestellt (is_receipt auf true setzen,
sowie "kind" auf "expense"). Das is_draft-Feld wird auf
true gesetzt. Weil die API sie verlangt, werden außerdem total_price auf 0,
gross auf true, receiver auf den Absender der E-Mail (oder "unbekannt") und
description auf den Betreff der E-Mail gesetzt. Ansonsten werden keine
Metadaten angegeben.

Nach erfolgreichem Hochladen wird die E-Mail mit dem Schlagwort für erledigte
E-Mails markiert. Schlägt nur das Markieren fehl, wird das im Protokoll als
Warnung vermerkt; der Auftrag läuft weiter.
