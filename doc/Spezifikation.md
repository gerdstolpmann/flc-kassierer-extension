# Spezifikation der Browser-Erweiterung

Die Browser-Erweiterung soll für Manifest V3 entwickelt werden
und sowohl unter Google Chrome als auch Mozilla Firfox lauffähig sein.
Es werden mehrere Funktionen entwickelt, die jeweils auf einer
Unterseite der Erweiterung dargestellt werden.

# Mandanten

Die Erweiterung kann mehrere Mandanten enthalten. Jeder Mandant
speichert Daten in einem eigenen Bereich, getrennt von den Daten
der anderen Mandanten.

Ein Mandant wird durch einen Namen identifiziert. Namen dürfen nicht
doppelt vorkommen (Groß- und Kleinschreibung wird nicht unterschieden).

Alle Daten der Unterseiten (Einstellungen, Buchungen, Cache der
easyVerein-Daten, gespeicherte Mollie-Transaktionen, gemerkte
Referenznummern usw.) gehören zum geöffneten Mandanten. Wo diese
Spezifikation "dauerhaft in chrome.storage.local" sagt, ist der Bereich
des Mandanten gemeint. Die Schlüssel haben dort das Präfix
"t:<Mandanten-ID>:"; die Liste der Mandanten liegt unter "tenants".

Auf der Startseite können die Mandanten verwaltet werden:
 - Öffnen eines Mandanten
 - Neuer Mandant
 - Mandant löschen

Jeder Mandant ist passwortgeschützt. Beim Erstellen eines Mandanten
muss das Passwort gesetzt werden. Beim Öffnen eines Mandanten wird
das Passwort geprüft. Löschen ist auch ohne Passwort möglich.

Token und Passwörter werden mit einem sicheren Hash des Passworts
verschlüsselt, bevore sie in "chrome.storage" gespeichert werden.
Andere Daten sollen unverschlüsselt gespeichert werden.
 - Aus dem Passwort und einem zufälligen Salt (je Mandant) wird mit
   PBKDF2-SHA-256 (600.000 Runden) ein AES-GCM-Schlüssel abgeleitet.
 - Verschlüsselt werden die API-Token und das Passwort des
   E-Mail-Postfachs.
 - Das Passwort selbst wird nicht gespeichert. Geprüft wird es, indem ein
   gespeicherter, mit dem Schlüssel verschlüsselter Prüfwert entschlüsselt
   wird.
 - Ein vergessenes Passwort lässt sich nicht wiederherstellen; der Mandant
   kann dann nur gelöscht werden.
 - Löschen entfernt den Mandanten mit allen seinen Daten, nach einer
   Rückfrage.

Erst nachdem ein Mandant geöffnet worden ist, erscheinen die Unterseiten.
Es kann immer nur ein Mandant zu einer Zeit geöffnet sein.
 - Der geöffnete Mandant (ID und Schlüssel) liegt in
   "chrome.storage.session". Dieser Speicher ist nur im Arbeitsspeicher und
   gilt für alle Seiten der Erweiterung; nach einem Neustart des Browsers
   ist kein Mandant geöffnet.
 - Wird ein anderer Mandant geöffnet oder der Mandant geschlossen, werden
   die anderen offenen Seiten der Erweiterung neu geladen.
 - Wird eine Unterseite ohne geöffneten Mandanten aufgerufen (z.B. die
   Einstellungen über die Verwaltung der Erweiterungen), geht es zur
   Startseite.
 - In der Kopfzeile gibt es einen Button "Schließen", der den Mandanten
   schließt. Ein automatisches Sperren gibt es nicht.

Ist ein Mandant geöffnet, zeigt die Startseite die Liste der Funktionen
und darunter die Verwaltung der Mandanten.

Im Titelbereich wird der Name des geöffneten Mandanten prominent
angezeigt. Außerdem kann bei der Erstellung eines Mandanten die
Hintergrundfarbe gewählt werden - hierzu werden mehrere Pastelltöne
zur Auswahl angeboten. Die Farbe wird als Seitenhintergrund aller Seiten
verwendet, und der Name in der Kopfzeile steht auf einem Feld in dieser
Farbe.

Daten aus Versionen vor den Mandanten (vor 0.20.0) werden nicht
übernommen: Beim ersten Start der neuen Version werden alle Schlüssel
außer der Mandantenliste und den Daten der Mandanten gelöscht. Danach
steht im Speicher "storageFormat": 2, und es wird nicht mehr geprüft.

# Unterseite "Einstellungen"

Hier sollen API-Token eingegeben werden können. Diese werden im Browser
als "chrome.storage" gespeichert. Nachdem die Token einmal eingegeben
sind, wird nur angezeigt, dass sie vorhanden sind (wie Passwort-Feld).
Man kann sie aber jederzeit überschreiben.

Die Eingabefelder für Token und das Passwort des Postfachs sollen nicht
mit dem Passwort-Manager des Browsers zusammenwirken (kein Angebot zum
Speichern oder Ausfüllen). Sie sind daher keine Passwort-Felder
(type="password"), sondern Textfelder, deren Zeichen per CSS
(-webkit-text-security) verdeckt werden. Auf der Startseite (Passwort des
Mandanten) bleiben es Passwort-Felder, damit der Passwort-Manager dort
helfen kann.

Folgende Token können eingegeben werden:
 - pretix-Token
 - Mollie-Token (ein Organisations-Token mit den Berechtigungen
   "invoices.read", "settlements.read" und "balances.read"; ein
   API-Schlüssel live_… genügt nicht)
 - SumUp-Token (ein API-Schlüssel aus dem SumUp-Dashboard mit der
   Berechtigung "sales.read")
 - easyVerein-Token

Außerdem der Merchant-Code des SumUp-Kontos (z.B. "MH4H92C7"). Er ist
kein Geheimnis und wird angezeigt.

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
 - Briefbogen für die Belegerzeugung (PDF, höchstens 2 MB) und die Ränder
   des Textbereichs in cm (oben, rechts, unten, links; vorgeschlagen 4,5 /
   2 / 2,5 / 2,5). Siehe [Belegerzeugung](Belegerzeugung.md). Der
   Briefbogen kann gelöscht werden. "Probeseite anzeigen" erzeugt mit den
   eingegebenen (auch noch nicht gespeicherten) Werten eine Beispielseite.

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

# Unterseite "Buchungen"

Diese Unterseite benötigt das easyVerein-Token (für Bankkonten,
Buchungskonten und Abteilungen/Projekte). Wenn es nicht vorhanden ist, wird
sofort ein Fehler angezeigt.

Diese Seite dient dazu, Buchungsdaten vorzubereiten und als CSV-Datei
bereitzustellen. Die weiteren Unterseiten befüllen die Buchungen soweit
spezifiziert. Es gibt dann hier eine Möglichkeit, die CSV-Datei abzuholen,
so dass man diese händisch nach easyVerein hochladen kann.

Die Buchungstabelle wird auf dieser Unterseite angezeigt. Der Tabelleninhalt
kann geändert werden. Es können Zeilen gelöscht werden. Es können aber keine
neuen Zeilen hinzukommen - dies ist nur über die anderen Unterseiten möglich.
Ein Button "Alle löschen" leert die Tabelle nach einer Rückfrage.
Wird eine einzelne Zeile mit einer Mollie-Transaktion (baltr_...)
gelöscht, gilt die Transaktion wieder als ungebucht (siehe "Tickets
holen").

Bankkonten, Buchungskonten und Abteilungen/Projekte ändern sich selten,
das Laden aus easyVerein dauert aber einige Sekunden. Sie werden daher im
Speicher der Browser-Erweiterung zwischengespeichert (Cache). Beim ersten
Aufruf werden sie aus easyVerein geladen und im Cache abgelegt; danach
werden sie aus dem Cache genommen. Eine Meldung informiert darüber
("Verwende Konten und Projekte aus dem Cache (Stand: <Datum, Uhrzeit>)").
Ein Button "Cache aktualisieren" lädt die Daten neu aus easyVerein und baut
die Seite neu auf.

Die Buchungstabelle wird im Speicher der Browser-Erweiterung
(chrome.storage.local) abgelegt und behält ihren Inhalt bis zum nächsten
Aufruf, auch über einen Neustart des Browsers hinweg. Jede Änderung wird
sofort gespeichert. Kommen Buchungen hinzu, während die Seite offen ist,
erscheinen sie sofort.

Die Spalten sind wie folgt:
 - Datum
 - Bankkonto-Name
 - Buchungskonto: SKR-42-Kontonummer (fünfstellig)
 - Abteilung/Projekt
 - Sphäre
 - Betrag
 - Transaktionsnummer
 - Verwendungszweck
 - Zahler/Empfänger

Die möglichen Bankkonto-Namen können von easyVerein über die
bank-account-API bezogen werden (siehe API-Anmerkungen). Der Bankkonto-Name
wird in der Tabelle als Dropdown angezeigt.

Das Buchungskonto kann als fünfstellige Nummer eingegeben werden.
Bei Hover wird der Name des Kontos angezeigt. Die Kontonamen können von
easyVerein über die billing-account-API bezogen werden. Da es sehr viele
Konten gibt, wird die Auswahl nicht als Dropdown angeboten. Will der Benutzer
ändern, muss die neue fünfstellige Nummer eingegeben werden. Sollte ein
Buchungskonto nicht in easyVerein existieren, soll die Nummer rot
dargestellt werden, und bei Hover soll "Konto existiert nicht" erscheinen.

Abteilung/Projekt wird nur als Kurzname angezeigt. Die möglichen
Abteilungen/Projekte können von easyVerein über die booking-project-API
bezogen werden. Abteilung/Projekt wird in der Tabelle als Dropdown angezeigt.

Sphären gibt es vier: "Ideeller Bereich", "Vermögensverwaltung",
"Wirtschaftlicher Geschäftsbetrieb" und "Wirtschaftlicher
Geschäftsbetrieb 1". Diese sollen als Dropdown mit Label "Ideell",
"Vermögen", "Geschäft" und "Liebhaberei" angezeigt werden. Auf
"Wirtschaftlicher Geschäftsbetrieb 1" werden alle nicht abzugsfähigen
Betriebsausgaben gebucht.

Der Betrag wird mit Vorzeichen eingetragen: Einnahmen positiv, Ausgaben
negativ. Die Unterseiten, die Buchungen hinzufügen, legen das Vorzeichen
fest.

Nachdem auf "LOS" geklickt wird:

Zuerst werden alle Zeilen geprüft. Fehlt in einer Zeile das Datum, das
Bankkonto, ein existierendes Buchungskonto oder die Sphäre, ist der Betrag
ungültig, oder gibt es Bankkonto bzw. Abteilung/Projekt nicht in easyVerein,
wird abgebrochen und es werden die betroffenen Zeilen mit dem Fehler
aufgelistet. Es wird keine CSV-Datei erzeugt.

Der CSV-Export erfolgt pro Bankkonto-Name. Zum Beispiel wird für das
Konto "Mollie" ein Export "Mollie.csv" erzeugt und zum Download angeboten.
Für jedes in der Tabelle vorkommendes Bankkonto wird ein Download-Link
angezeigt. Die Zeilen bleiben danach in der Tabelle stehen; sie werden
nach dem Hochladen in easyVerein händisch gelöscht. Wird die Tabelle
geändert, verschwinden die Download-Links, und LOS kann erneut ausgeführt
werden.

Die CSV-Dateien sollen folgendes Format haben:
 - als Feldtrenner wird das Semikolon verwendet
 - Zeilenende ist ein einfacher Linefeed, nicht CRLF
 - Zeichensatz UTF-8 ohne BOM
 - Felder, die ein Semikolon, ein Anführungszeichen oder einen Zeilenumbruch
   enthalten, werden in Anführungszeichen gesetzt; Anführungszeichen im Feld
   werden verdoppelt
 - Die erste Zeile definiert die Spalten, die in den weiteren Zeilen befüllt werden
 - Die Spalten sind:
   * Datum
   * Transaktionsnummer
   * Betrag
   * Verwendungszweck
   * Zahler / Empfänger
   * IBAN des Gegenkontos
   * BIC des Gegenkontos
   * Buchungskonto
   * Abteilung / Projekt
   * SKR 42 Sphäre
 - Das Bankkonto erscheint nicht, da ja für jedes Bankkonto eine eigene
   CSV-Datei exportiert wird.
 - Datum im ISO-Format <jahr>-<monat>-<tag>
 - Betrag mit Komma als Dezimalseparator, zwei Nachkommastellen, ohne
   Tausenderpunkte, z.B. -677,33
 - "IBAN des Gegenkontos": wird nicht befüllt (Leerstring)
 - "BIC des Gegenkontos": wird nicht befüllt (Leerstring)
 - Abteilung/Projekt: dies ist der Kurzname
 - SKR 42 Sphäre: "Ideeller Bereich", "Vermögensverwaltung",
   "Wirtschaftlicher Geschäftsbetrieb" oder "Wirtschaftlicher
   Geschäftsbetrieb 1"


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

## Besondere Behandlung von E-Mails mit Absender SumUp

Bei E-Mails mit dem Absender "no-reply@notification.sumup.com" kann es
sich um E-Mails handeln, die Auszahlungsberichte und Rechnungen als
PDF-Anhang enthalten. Diese können durch Namen erkannt werden:
 - Rechnung mit Transaktionsgebühren:
   "<jahr><monat>-<merchant>-monthly-fee-invoice.pdf"
 - Auszahlungsbericht:
   "<jahr><monat>-<merchant>-monthly-payout-report.pdf"
 - Kartenzahlungsbericht:
   "<jahr><monat>-<merchant>-monthly-payout-payments-report.pdf"

Hierbei ist <jahr> vierstellig und <monat> ist zweistellig angegeben.

Wenn ein solcher PDF-Anhang erkannt wird, bietet die Erweiterung an,
Buchungszeilen hinzuzufügen und/oder die Details des hochgeladenen
Belegs anzupassen.

Umsetzung:
 - In der Tabelle steht unter dem Dateinamen die erkannte Art (z.B.
   "SumUp-Gebührenrechnung 2026-11"). Der Beleg wird immer vorbelegt
   hochgeladen; bei Rechnung und Kartenzahlungsbericht gibt es zusätzlich
   ein Häkchen "Buchungszeilen erzeugen" (vorausgewählt).
 - Voraussetzungen: SumUp-Token mit der Berechtigung "payouts.read" und
   Merchant-Code in den Einstellungen; für Buchungszeilen das Bankkonto,
   die Buchungskonten und das Projekt in easyVerein. Fehlt etwas, startet
   der Auftrag nicht.
 - Der Merchant-Code im Dateinamen muss zu dem in den Einstellungen
   passen, sonst Fehler.
 - Abgefragt werden die Auszahlungen mit Auszahlungsdatum im Monat des
   Berichts (GET /v1.0/merchants/{merchant}/payouts mit start_date und
   end_date). Gezählt werden nur Einträge mit type "PAYOUT", status
   "SUCCESSFUL" und Währung EUR; andere Einträge (Abzüge für
   Erstattungen, Chargebacks usw., fehlgeschlagene Auszahlungen) werden
   mit einer Warnung im Protokoll übergangen. Gibt es im Monat keine
   Auszahlung, ist das ein Fehler.
 - Die API liefert einen Eintrag je Verkauf; alle Verkäufe einer
   Auszahlung haben dieselbe `reference`. Einträge mit gleicher
   `reference` werden daher zu einer Auszahlung zusammengefasst (Betrag
   und Gebühren addiert).
 - Gibt es in easyVerein schon einen Beleg mit derselben Rechnungsnummer
   (Fall 1) bzw. Referenznummer (Fall 2 und 3), wird nichts angelegt
   (Fehler).
 - Die Gebührensumme richtet sich nach dem Auszahlungsdatum und kann an
   den Monatsgrenzen von der Rechnung abweichen; das wird dann in
   easyVerein von Hand korrigiert.
 - Beträge der Buchungszeilen sind negativ (Gebühren und Auszahlungen
   verlassen das Verrechnungskonto); Belege haben positive Beträge.

1. Fall: Eine Rechnung wird erkannt:

Um die Details zu ermitteln, wird die payouts-API von SumUp aufgerufen.
Der Betrag der Rechnung wird erhalten, indem die `fee`-Felder im
betreffenden Monat zusammengezählt werden.

Damit können diese Details im Beleg für easyVerein ausgefüllt werden:
 - date: Das Datum der Rechnung, wie auf dem PDF: der Erste des Monats
   nach <jahr><monat> (die E-Mail kommt einige Tage später)
 - description: "Transaktionsgebühren SumUp <jahr>-<monat>"
 - gross: true
 - inv_number: "<merchant>-<jahr><monat>" (die Rechnungsnummer auf dem PDF)
 - ref_number: leer lassen
 - is_draft: true
 - is_receipt: true
 - kind: "expense"
 - receiver: "SumUp Limited"
 - total_price: die Summe der Gebühren
 - tax_rate: 0 (SumUp berechnet keine Umsatzsteuer)

Außerdem soll eine Buchungszeile erstellt werden:
 - Datum: das Datum der Rechnung (wie beim Beleg)
 - Bankkonto: "SumUp-Verrechnungskonto"
 - Buchungskonto: 68550 (Nebenkosten des Geldverkehrs)
 - Abteilung/Projekt: AVV
 - Sphäre: Ideeller Bereich
 - Transaktionsnummer: leer lassen
 - Verwendungszweck: "Rechnung <merchant>-<jahr><monat>"
 - Zahler/Empfänger: "SumUp Limited"
 - Betrag: die Summe der Gebühren, negativ

2. Fall: Ein Auszahlungsbericht wird erkannt:

Für Auszahlungen kann easyVerein bereits selbst Buchungszeilen für das
Girokonto erstellen, wenn die Daten vom Girokonto abgerufen werden. Es
muss aber sichergestellt werden, dass diese Zeilen mit dem PDF automatisch
verknüpft werden. Dies wird erreicht, indem die Referenznummer (`ref_number`)
des easyVerein-Belegs korrekt gesetzt wird.

Um die Details zu ermitteln, wird die payouts-API von SumUp aufgerufen.
Diese liefert im Feld `reference` den Text, der auch im Buchungstext
des Girokontos auftaucht. Die eigentliche Referenznummer hat das Format
"PID<nummer>" wobei <nummer> eine Ganzzahl ist (unbekannte Zahl von Stellen,
die PID-Nummer ist jedoch von Leerzeichen umgeben).

Der Auszahlungsbericht (monatlich) umfasst mehrere Einzelauszahlungen
(meist wöchentlich). Alle PID-Nummern sollen zusammengetragen werden,
und zu einem String konkateniert werden, getrennt durch ein einzelnes
Leerzeichen. Dieser String wird dann in die `ref_number` des easyVerein-
Belegs eingetragen.

Damit ergibt sich folgender Beleg für easyVerein:
 - date: Das Datum der E-Mail
 - description: fest "Auszahlung auf Girokonto"
 - gross: true
 - inv_number: leer lassen
 - ref_number: wie oben berechnet
 - is_draft: true
 - is_receipt: true
 - kind: "revenue"
 - receiver: "Umbuchung"
 - total_price: der Gesamt-Auszahlbetrag
 - tax_rate: 0 (SumUp berechnet keine Umsatzsteuer)

Anmerkung zu `total_price`:
Der Beleg soll mit einem Betrag versehen werden, der dem Gesamt-
Auszahlungsbetrag entspricht (`amount` - die Gebühren in `fee`
bleiben unberücksichtigt).

Der Beleg gehört zur Buchung auf dem Girokonto, die easyVerein selbst aus
den Kontodaten erzeugt; daher werden hier keine Buchungszeilen erzeugt.

3. Fall: Ein Kartenzahlungsbericht wird erkannt.

Mittels der payouts-API wird der Gesamt-Auszahlungsbetrag ermittelt.
Damit wird folgender easyVerein-Beleg erzeugt:
 - date: Das Datum der E-Mail
 - description: fest "Auszahlung auf Girokonto"
 - gross: true
 - inv_number: leer lassen
 - ref_number: "SumUpPayout-<jahr>-<monat>" (wie im Verwendungszweck der
   Buchungszeilen, damit easyVerein sie verknüpfen kann)
 - is_draft: true
 - is_receipt: true
 - kind: "expense"
 - receiver: "Umbuchung"
 - total_price: der Gesamt-Auszahlbetrag
 - tax_rate: 0 (SumUp berechnet keine Umsatzsteuer)

Dieser Beleg gehört zur Buchung auf dem Verrechnungskonto (daher
"expense"), der Auszahlungsbericht aus Fall 2 zur Gutschrift auf dem
Girokonto (daher "revenue").

Außerdem werden Buchungszeilen für das Verrechnungskonto erzeugt (die
Auszahlung verlässt das Verrechnungskonto):

Für jede Auszahlung wird nach LOS eine Buchungszeile wie
folgt erzeugt:
 - Datum: das Datum der Auszahlung
 - Bankkonto: "SumUp-Verrechnungskonto"
 - Buchungskonto: 13720 (Geldtransit)
 - Abteilung/Projekt: leer lassen
 - Sphäre: Vermögensverwaltung
 - Transaktionsnummer: die PID-Nummer der Auszahlung (der
   "transaction_code" von SumUp gehört zu einem einzelnen Verkauf und
   taugt daher nicht)
 - Verwendungszweck: "Auszahlung SumUpPayout-<jahr>-<monat>"
 - Zahler/Empfänger: "Umbuchung"
 - Betrag: der Auszahlungsbetrag dieser Auszahlung, negativ

# Unterseite "Dateien hochladen"

Mit dieser Unterseite werden Belege hochgeladen, die nicht per E-Mail
kommen, z.B. Fotos oder PDFs aus WhatsApp.

Falls kein easyVerein-Token in den Einstellungen konfiguriert ist, wird nur
angezeigt, dass das easyVerein-Token fehlt.

Eingabe des Auftrags: Dateien werden per Drag & Drop auf die Seite gezogen
(die ganze Seite nimmt Dateien an; eine umrandete Fläche zeigt, wohin) oder
über den Button "Dateien auswählen …" gewählt. Erlaubt sind PDF- und
JPEG-Dateien (erkannt am Typ oder an der Endung .pdf, .jpg, .jpeg) bis
20 MB. Andere, leere oder zu große Dateien werden mit einer Meldung
ignoriert, ebenso Dateien, die schon in der Liste stehen.

Die Dateien werden in einer Tabelle angezeigt, mit den Spalten:
 - Datei (Dateiname)
 - Größe
 - Beschreibung: Eingabefeld, vorbelegt mit dem Dateinamen ohne Endung
 - Empfänger: Eingabefeld, leer bedeutet "unbekannt"
 - Status
 - ein Button, der die Datei wieder aus der Liste entfernt

Unter der Tabelle steht "Jetzt die Dateien als Rechnungsentwürfe nach
easyVerein hochladen?" und dann der LOS-Button.

Ausführung des Auftrags: Jede noch nicht hochgeladene Datei der Liste wird
als eigener Rechnungsentwurf hochgeladen, wie bei "E-Mail-Rechnungen
hochladen" (is_receipt true, kind "expense", is_draft true, total_price 0,
gross true). receiver ist der eingegebene Empfänger (oder "unbekannt"),
description die eingegebene Beschreibung. Das Belegbild wird mit seinem
Typ (application/pdf bzw. image/jpeg) hochgeladen. Danach steht in der
Spalte Status "✓ hochgeladen", und die Zeile kann nicht mehr geändert
werden. Werden danach weitere Dateien hinzugefügt, wird der LOS-Button
wieder freigegeben; ein weiterer Auftrag lädt nur die neuen Dateien hoch.

# Unterseite "Mollie-Rechnungen holen"

Diese Unterseite benötigt sowohl das Mollie-Token als auch das
easyVerein-Token. Wenn eines nicht vorhanden ist, wird sofort
ein Fehler angezeigt.

Desweiteren muss es das Bankkonto "Mollie-Verrechnungskonto" in easyVerein
bzw. den gecachten Buchungsdaten geben. Wenn nicht, wird eine Fehlermeldung
ausgegeben. Falls es das Projekt AVV nicht gibt, wird gleichfalls sofort
mit Fehler abgebrochen.
(Gibt es noch keine gecachten Daten, werden sie aus easyVerein geladen und
im Cache abgelegt. Die Fehlermeldung weist darauf hin, dass nach dem Anlegen
in easyVerein der Cache auf der Seite "Buchungen" aktualisiert werden muss.)

Wie in den anderen Unterseiten wird zunächst ein Auftrag spezifiziert,
und nach dem Drücken des "LOS"-Buttons wird dieser ausgeführt.

Um den Auftrag einzugeben wird auf die "invoices"-API des
Zahlungsdienstleisters Mollie zugegriffen (mollie.com), und alle
Rechnungsdaten nicht älter als 6 Monate werden geladen. Bei Mollie
wird einmal pro Monat eine Rechnung ausgestellt, nämlich am Anfang
des Folgemonats, auf den sich die Leistung bezieht. Die wesentlichen
Rechnungsdaten werden in einer Tabelle angezeigt:

 - Rechnungs-ID ("inv_"-Nummer)
 - Referenznummer
 - abgeleitete Rechnungsnummer (siehe unten)
 - Bruttobetrag
 - ein Link zum PDF (mit dem Link wird das PDF in einem externen
   PDF-Reader angezeigt)

Die "abgeleitete Rechnungsnummer" hat die Form MOLLIE-<jahr>-<monat>,
wobei <jahr> die vierstellige Jahreszahl und <monat> der Leistungsmonat
ist (zweistellig, z.B. MOLLIE-2026-09). Der Leistungsmonat steht in den
Rechnungspositionen ("period"); fehlt er, ist es der Monat vor dem
Rechnungsdatum.

Außerdem werden die abgeleiteten Rechnungsnummern mit easyVerein abgeglichen.
Ist eine Nummer bereits in easyVerein bekannt, kann davon ausgegangen werden,
dass die Rechnung bereits früher nach easyVerein hochgeladen wurde. In diesem
Fall wird die Rechnung in der Tabelle als "hochgeladen" markiert.

Die Rechnungen können durch Anklicken einer Checkbox ausgewählt werden.

Nach dem Drücken auf "LOS" werden die ausgewählten Rechnungen nach
easyVerein hochgeladen. Die Felder sollten wie folgt gesetzt werden:

 - date: Das Datum der Rechnung
 - description: fest "Transaktionsgebühren"
 - gross: true
 - inv_number: die abgeleitete Rechnungsnummer
 - is_draft: true
 - is_receipt: true
 - kind: "expense"
 - receiver: "Mollie B.V."
 - ref_number: die Referenznummer (also NICHT "inv_")
 - total_price: der Bruttobetrag
 - tax_rate: 0 (Mollie berechnet keine Umsatzsteuer, Reverse Charge)

Damit easyVerein den Betrag anzeigt, wird die Rechnung zusammen mit einer
Rechnungsposition angelegt: Titel "Transaktionsgebühren", Menge 1,
Einzelpreis = Bruttobetrag, Steuersatz 0, gross true.

Außerdem wird das zugehörige PDF von Mollie heruntergeladen und nach
easyVerein hochgeladen.

Nachdem "LOS" geklickt wurde, wird ein Fortschrittsbericht ausgegeben.
Wenn es zu einem Fehler kommt, wird die Verarbeitung abgebrochen.
Dabei soll möglichst klar werden, welche Rechnung zu dem Fehler
geführt hat.

## Zusatzfunktion: Umsatzsteuer

Da Mollie in den Niederlanden beheimatet ist, müssen wir Umsatzsteuer
nach §13b Umsatzsteuergesetz abführen. Hierzu müssen Belege generiert
werden.

Diese Zusatzfunktion wird durch eine Checkbox aktiviert, die direkt
vor dem "LOS"-Button platziert ist. Wenn aktiviert, passiert folgendes
zusätzlich nach dem Hochladen jeder Mollie-Rechnung:

Es wird geprüft, ob in easyVerein (bzw. den gecachten Daten) das
Bankkonto "Verrechnung Umsatzsteuer" existiert. Wenn nicht, wird eine
Fehlermeldung angezeigt und abgebrochen. (Die Prüfung erfolgt nach dem
Klick auf "LOS", bevor die erste Rechnung hochgeladen wird.)

Es wird ein Beleg in easyVerein als Entwurf angelegt.

 - date: Das Datum der Rechnung
 - description: fest "Umsatzsteuer nach §13b Umsatzsteuergesetz"
 - gross: true
 - inv_number: die abgeleitete Rechnungsnummer mit angehängtem String "-TAX"
 - is_draft: true
 - is_receipt: false
 - kind: "revenue". Das ist kontraintuitiv, entspricht aber dem
   (positiven) Vorzeichen der Buchungszeile: So wird das Konto 38162 im
   Positiven geführt, und beim späteren Begleichen der Umsatzsteuer kann
   eine Ausgabe hinzugefügt werden. Als "selfIssuedReceipt" hätte der
   Beleg das falsche Vorzeichen.
 - total_price: siehe unten
 - tax_rate: 0 (keine Umsatzsteuer auf Umsatzsteuer)
 - receiver: fest "Eigenbeleg FLC Frankfurter Leder Club e.V." (der Verein
   selbst, als Eigenbeleg gekennzeichnet, damit den GoB entsprochen wird)

Der Betrag des Belegs ist 19% des in der Mollie-Rechnung ausgewiesenen Betrags,
kaufmännisch auf Cent gerundet, d.h. total_price wird auf diesen Wert gesetzt.

Außerdem wird eine Zeile zum Beleg hinzugefügt: 
"19% Umsatzsteuer des in der Rechnung <abgeleitete Rechnungsnummer>
ausgewiesenen Betrags" als title und dem Rechenweg als description, z.B.
"19% von €19,11 in der Mollie-Rechnung" (Menge 1, Einzelpreis = Betrag des
Belegs, Steuersatz 0, gross true). Wie bei den Mollie-Rechnungen wird der Beleg
zusammen mit der Zeile über invoice/create-invoice angelegt.

## Buchungszeilen

Für jede Mollie-Rechnung wird nach dem Hochladen eine neue Buchungszeile
in der Buchungstabelle (Unterseite "Buchungen") angelegt:
 - Datum: das Datum der Rechnung
 - Bankkonto: "Mollie-Verrechnungskonto"
 - Buchungskonto: 68551
 - Abteilung/Projekt: AVV
 - Sphäre: Ideeller Bereich
 - Transaktionsnummer: leer lassen
 - Verwendungszweck: die abgeleitete Rechnungsnummer
 - Zahler/Empfänger: "Mollie B.V."
 - Betrag: der Bruttobetrag der Rechnung mit negativem Vorzeichen

Falls die Zusatzfunktion für die Umsatzsteuer aktiviert ist, wird
eine zweite Zeile angelegt:
 - Datum: das Datum der Rechnung
 - Bankkonto: "Verrechnung Umsatzsteuer"
 - Buchungskonto: 38162
 - Abteilung/Projekt: AVV
 - Sphäre: Ideeller Bereich
 - Transaktionsnummer: leer lassen
 - Verwendungszweck: die abgeleitete Rechnungsnummer mit Suffix "-TAX"
 - Zahler/Empfänger: "FLC Frankfurter Leder Club e.V."
 - Betrag: der Betrag des Umsatzsteuerbeleges mit positivem Vorzeichen

# Unterseite "Mollie-Auszahlungsberichte holen"

Diese Unterseite benötigt sowohl das Mollie-Token als auch das
easyVerein-Token. Wenn eines nicht vorhanden ist, wird sofort
ein Fehler angezeigt.

Desweiteren muss es das Bankkonto "Mollie-Verrechnungskonto" in easyVerein
bzw. den gecachten Buchungsdaten geben. Wenn nicht, wird eine Fehlermeldung
ausgegeben. Falls es das Projekt AVV nicht gibt, wird gleichfalls sofort
mit Fehler abgebrochen.
(Gibt es noch keine gecachten Daten, werden sie aus easyVerein geladen und
im Cache abgelegt. Die Fehlermeldung weist darauf hin, dass nach dem Anlegen
in easyVerein der Cache auf der Seite "Buchungen" aktualisiert werden muss.)

Wie in den anderen Unterseiten wird zunächst ein Auftrag spezifiziert,
und nach dem Drücken des "LOS"-Buttons wird dieser ausgeführt.

Die Auszahlungen werden über die Settlements-API von Mollie geladen
(`GET /v2/settlements`, Berechtigung "settlements.read" des Mollie-Tokens).
Angezeigt werden nur ausgezahlte Auszahlungen (Status "paidout", in der
Mollie-Oberfläche "Bezahlt") der letzten 6 Monate.

(Ursprünglich war vorgesehen, die Seite
https://my.mollie.com/dashboard/org_19598148/reports/settlements in einem
Tab zu öffnen und per HTML-Scraping auszulesen,
[Beispiel](specdata/Mollie-Auszahlungen.html). Die Settlements-API liefert
dieselben Daten zuverlässiger, ohne zusätzliche Berechtigungen und ohne
den Umweg über einen Tab.)

Die Auszahlungen werden mit den Belegen abgeglichen, die bereits nach
easyVerein hochgeladen wurden (Suche nach ref_number).

Danach wird in der Extension angezeigt, welche Berichte ladbar sind.
Eine Tabelle wird angezeigt, bei der für jeden Bericht angezeigt wird:

 - Die Nummer (Feld "reference"), z.B. 19598148.2612.04. Die Nummer ist
   anklickbar und führt in einem neuen Tab zu derselben Seite, die auch
   in Mollie angezeigt wird, wenn man auf die Tabellenzeile klickt, z.B.
   https://my.mollie.com/dashboard/org_19598148/reports/settlements/stl_wac7vk
   für den Beleg 19598148.2612.04. Die ID "stl_…" kommt aus dem Feld "id",
   die Organisationsnummer (19598148) ist der erste Teil der Nummer.
 - Datum (selbes Format wie in Mollie-Seite, z.B. "25. November 2026 um
   06:31"; Feld "settledAt", in deutscher Zeit)
 - Gesamtbetrag (Feld "amount")
 - ob bereits in easyVerein vorhanden
 
Pro Tabellenzeile gibt es eine Checkbox, die die Berichte auswählt.

Nach dem Klick auf "LOS" sollen Belege in easyVerein angelegt werden,
allerdings ohne ein PDF hochzuladen. Die Belege sollen diese Felder
haben:

 - date: Das Datum des Auszahlungsbelegs
 - description: fest "Mollie-Auszahlung auf Girokonto"
 - gross: true
 - inv_number: nicht angeben
 - ref_number: die Nummer des Auszahlungsreports, z.B. 19598148.2612.04
 - is_draft: true
 - is_receipt: true
 - kind: "selfIssuedReceipt" (Eigenbeleg, da es sich um eine Umbuchung
   zwischen eigenen Konten handelt)
 - receiver: "FLC Frankfurter Leder Club e.V."
 - total_price: der Gesamtbetrag
 - tax_rate: 0 (reine Auszahlung ohne Steuer)

Es soll eine Zeile zu dem Beleg hinzugefügt werden. Der Titel ist
"Auszahlung", und die description ist "Auszahlung auf das Girokonto".
Wie bei den Mollie-Rechnungen wird der Beleg zusammen mit der Zeile über
invoice/create-invoice angelegt (Menge 1, Einzelpreis = Gesamtbetrag,
Steuersatz 0, gross true). Als Datum wird der Tag von "settledAt" in
deutscher Zeit eingetragen.

Hinweis zur Buchung: easyVerein stellt eine Umbuchung als Abfolge einer
Auszahlung und einer Einnahme dar. Erster Buchungsschritt: Mollie-Konto an
Geldtransit; zweiter Buchungsschritt: Geldtransit an Girokonto. Diese
Unterseite legt nur den Beleg für den ersten Buchungsschritt an. Der zweite
wird händisch in easyVerein erfasst.

## Buchungszeilen

Für jeden Auszahlungsbeleg wird nach dem Anlegen eine neue Buchungszeile
in der Buchungstabelle (Unterseite "Buchungen") angelegt:
 - Datum: das Datum des Auszahlungsbelegs
 - Bankkonto: "Mollie-Verrechnungskonto"
 - Buchungskonto: 13721
 - Abteilung/Projekt: AVV
 - Sphäre: Vermögensverwaltung
 - Transaktionsnummer: Die Settlement-ID (stl_...)
 - Verwendungszweck: "Auszahlung " und dann die Nummer des Auszahlungsberichts
 - Zahler/Empfänger: "FLC Frankfurter Leder Club e.V."
 - Betrag: der Betrag der Auszahlung mit negativem Vorzeichen

# Unterseite "Tickets holen"

Diese Unterseite benötigt sowohl das pretix-Token als auch das
easyVerein-Token. Wenn eines nicht vorhanden ist, wird sofort
ein Fehler angezeigt. Zum Buchen wird außerdem das Mollie-Token benötigt
(Berechtigung "balances.read").

Hier geht es darum, die PDF-Rechnungen zu Tickets aus der
pretix-Installation bei https://tickets.flc-cloud.de abzuholen und
nach easyVerein zu transferieren.

Der Auftrag wird wie folgt angegeben: Der Benutzer wird aufgefordert,
einen Veranstaltungs-Kurznamen und ein Startdatum einzugeben, und dann
einen Button "NACHSEHEN" zu klicken. Das Startdatum ist mit dem 1. Januar
des laufenden Jahres vorbelegt. Gibt es die Veranstaltung in pretix nicht,
wird eine Fehlermeldung angezeigt.

Außerdem kann ein Buchungskonto angegeben werden:
 - "nicht buchen"
 - 42011 - Eintrittsgelder Ticket-Shop
 - 42051 - Erlöse aus Veranstaltungen Ticket-Shop
 - 40902 - Erlöse aus Verkauf Ticket-Shop
 - 66490 - nicht abzugsfähige Ausgaben

Außerdem kann ein Projekt angegeben werden - dies ist aber optional.
Die Liste wird von easyVerein bezogen (bzw. aus dem Cache). Wenn
möglich, wird das Projekt automatisch aus dem Kurznamen bestimmt
(dies kann aber vom Benutzer geändert werden):
 - der Kurzname "ff-party" setzt das Projekt auf "FF"
 - wenn der Kurzname mit "weihnacht" beginnt, ist das Projekt "WEIH"
 - wenn der Kurzname mit "workshop" beginnt, ist das Projekt "WORK"

Passt nichts davon, bleibt das Projekt initial leer. Die Vorbelegung
greift nur, wenn es das Projekt in easyVerein gibt und der Benutzer noch
kein Projekt von Hand gewählt hat.

Außerdem kann die Sphäre angegeben werden. Beim Buchen ist sie Pflicht.

Projekt und Sphäre werden nur angezeigt, wenn ein Buchungskonto gewählt
ist. Beim Klick auf NACHSEHEN wird geprüft, dass es das Buchungskonto, das
Bankkonto "Mollie-Verrechnungskonto" und ggf. das Projekt in easyVerein
gibt (über den Cache wie auf der Seite "Buchungen"). Werden die Angaben
nach NACHSEHEN geändert, verschwindet die Tabelle; es muss erneut
nachgesehen werden.

Nachdem auf NACHSEHEN geklickt worden ist, werden die Rechnungen zu
den Tickets gesucht, die zu der Veranstaltung passen und ein
Rechnungsdatum haben, das an oder nach dem Startdatum liegt. Außerdem
wird geprüft, ob die Rechnung schon nach easyVerein hochgeladen worden
ist (Suche nach der Rechnungsnummer in inv_number). Da pretix nicht
nach Datum filtern kann, werden die Rechnungen nach Datum absteigend
geholt; das Holen endet, sobald Rechnungen vor dem Startdatum
kommen. Soll gebucht werden, wird außerdem jede Rechnung einer
Mollie-Transaktion zugeordnet (siehe unten). Die so bestimmten Rechnungen
werden in einer Tabelle angezeigt. Die Spalten sind:
 - Rechnungsnummer (T-...)
 - Rechnungsdatum
 - Bestellnummer (in pretix `order` genannt)
 - Art: "Rechnung" oder "Rechnungskorrektur"
 - Brutto-Betrag (Summe der Rechnungszeilen; bei Korrekturen negativ)
 - Status: "✓ hochgeladen", wenn die Rechnung schon in easyVerein ist
 - nur beim Buchen: Mollie – der Zahlbetrag der zugeordneten Transaktion,
   oder eine Warnung bzw. ein Fehler (siehe unten)

Wie in den anderen Tabellen kann man die Rechnungen mit einer Checkbox
auswählen. Da diese Tabelle groß werden kann, gibt es zusätzlich die
Möglichkeit, alle noch nicht hochgeladenen Rechnungen auszuwählen, sowie die
Möglichkeit, die Auswahl zurückzusetzen.

Unter der Tabelle ist eine Checkbox: "Rechnungen als Entwurf hochladen."
Sie ist vorbelegt.

Nun erscheint auch der Button "LOS". Wenn geklickt, werden die ausgewählten
Rechnungen nach easyVerein hochgeladen, jeweils mit dem PDF der Rechnung aus
pretix. (Ist das PDF in pretix noch nicht erzeugt, antwortet pretix mit
HTTP 409; dann wird nach kurzer Wartezeit erneut angefragt.)

easyVerein verlangt, dass ein Beleg zuerst als Entwurf angelegt wird. Daher
wird jede Rechnung als Entwurf angelegt und das PDF angehängt. Ist die
Checkbox "Rechnungen als Entwurf hochladen" nicht gesetzt, wird der Entwurf
danach bestätigt (is_draft auf false); der Beleg ist dann nicht mehr
änderbar. Die Felder werden wie folgt gesetzt:

 - date: Das Datum der Rechnung
 - description: Falls es eine Korrektur ist: "Korrektur der Rechnung
   <T-nummer> zur Bestellung <bestellnummer> im FLC-Ticket-Shop" (mit der
   Nummer der korrigierten Rechnung aus `refers`), und ansonsten
   "Bestellung <bestellnummer> im FLC-Ticket-Shop".
 - gross: true
 - inv_number: Rechnungsnummer (T-...)
 - is_draft: zunächst immer true (siehe oben)
 - is_receipt: true
 - kind: falls der Gesamtbetrag positiv oder 0: "revenue", sonst "expense"
 - receiver: der Name des Bestellers. Falls unbekannt, "Anonymer Besteller".
   (pretix gibt den Namen als `invoice_to_company` (falls gesetzt) oder
   sonst in `invoice_to_name` zurück.)
 - ref_number: der String <KURZNAME>-<bestellnummer>, wobei der Kurzname der
   Veranstaltung in Großbuchstaben umgewandelt wird (z.B. FF2026-AB12C)
 - total_price: der Absolutwert des Bruttobetrags
 - tax_rate: 0 (keine Steuerberechnung)

Die Zeilen der Rechnung werden aus pretix übernommen. Hierzu wird
"title" auf den festen String "Position" gesetzt, und die "description"
auf die "description", die von pretix kommt. pretix trennt darin
mehrzeilige Texte mit `<br />`-Tags; diese werden durch " | " ersetzt, da
easyVerein sie nicht darstellen kann. Der quantity ist auf 1
gesetzt. unit_price ist der Bruttobetrag der Zeile aus pretix; ist der
Gesamtbetrag negativ (Korrektur), werden alle Zeilen mit umgekehrtem
Vorzeichen übernommen. So summieren sich die Zeilen genau zu total_price,
auch wenn eine Rechnung positive und negative Zeilen hat (z.B. Ticket und
Rabatt). tax_rate ist 0 und gross true, wie bei der Rechnung. Steuern
können unberücksichtigt bleiben.

Wenn gebucht werden soll, wird so vorgegangen: Es wird der Mollie-Endpunkt
"list balance transactions" verwendet, um alle Transaktionen einzulesen
(siehe "Speicher der Mollie-Transaktionen"). Die Verbindung zur Rechnung
kann nur über die Bestellnummer hergestellt werden. Die Bestellnummer
taucht im Feld context.paymentDescription auf, und zwar in der Form
<KURZNAME>-<order>-P-<suffix>, wobei der Kurzname wieder in Großbuchstaben
angegeben ist (z.B. "Order FF-PARTY-RCVWZ-P-1"). (Der Suffix ist eine
Zahl, die den Bezahlversuch anzeigt.) Verglichen wird exakt, so dass
z.B. "FF-PARTY-AB12C" nicht zu "FF-PARTY-AB12CD" passt. Eine Rechnung
wird nur mit Transaktionen vom Typ "payment" verglichen, eine
Rechnungskorrektur nur mit Transaktionen vom Typ "refund".

Das Ergebnis steht in der Spalte "Mollie" der Tabelle:
 - Rechnungen über 0 € (z.B. Freitickets) haben keine Zahlung: "0 €, keine
   Buchung". Sie können hochgeladen werden; eine Buchungszeile entsteht
   nicht.
 - Wird keine Transaktion gefunden, weil die Bezahlung noch nicht
   abgeschlossen ist oder nicht über Mollie lief (z.B. Überweisung), wird
   die Warnung "ohne Mollie-Transaktion" angezeigt. Die Rechnung kann
   trotzdem hochgeladen werden, eine Buchungszeile wird aber nicht
   erstellt; die Buchung muss von Hand erfolgen.
 - Werden mehrere Transaktionen gefunden, wird ein Fehler angezeigt. Die
   Rechnung kann dann nicht ausgewählt werden.
 - Ist die Transaktion schon gebucht (siehe unten), wird die Warnung
   "bereits gebucht mit <Rechnungsnummer> am <Datum>" angezeigt. Die
   Rechnung kann hochgeladen werden, eine Buchungszeile wird aber nur
   erstellt, wenn in der Zeile die Checkbox "trotzdem buchen" angekreuzt
   ist. Das kommt z.B. vor, wenn eine Bestellung geändert wird: pretix
   erstellt dann eine Rechnungskorrektur und eine neue Rechnung zur selben
   Bestellung, ohne dass erneut bezahlt wird.
 - Passt dieselbe Transaktion zu mehreren Rechnungen der Tabelle, wird bei
   jeder davon die Warnung "dieselbe Transaktion passt auch zu
   <Rechnungsnummern>" angezeigt, ebenfalls mit der Checkbox "trotzdem
   buchen".

Aus dem Transaktionsdatensatz wird extrahiert:
 - Die Transaktions-ID im Feld `id`
 - Der Zeitstempel im Feld `createdAt`
 - Der Zahlbetrag. Dieser ergibt sich aus der Summe von
   initialAmount.value (ein Dezimalstring als JSON-String) und,
   sofern vorhanden, deductionDetails.reservations.value (auch ein
   String, der eine Dezimalzahl darstellt). Letzterer Betrag hat,
   wenn vorhanden, immer das umgekehrte Vorzeichen zu
   initialAmount.value (bei "payment" negativ, bei "refund" positiv)
   und stellt den zurückgehaltenen Anteil dar (Hintergrund: bei Kreditkartenzahlungen wird ein Anteil erst
   einige Monate später ausgezahlt.) Wenn der Typ "payment" ist,
   ist der so erhaltene Zahlbetrag positiv. Beim Typ "refund" ist
   der Zahlbetrag negativ.

Falls der Zahlbetrag nicht plausibel ist, wird ein Fehler angezeigt, und
die Rechnung kann nicht ausgewählt werden. Gründe:
 - Es handelt sich um eine Rechnung und der Zahlbetrag ist negativ
 - Es handelt sich um eine Rechnungskorrektur und der Zahlbetrag ist positiv
 - Der Absolutwert des Zahlbetrages ist größer als in der Rechnung oder
   der Rechnungskorrektur angegeben

Nach dem Hochladen der Rechnung wird daraus eine neue Buchungszeile in der
Buchungstabelle (Unterseite "Buchungen") angelegt:
 - Datum: das Datum der Transaktion (in deutscher Zeit)
 - Bankkonto: "Mollie-Verrechnungskonto"
 - Buchungskonto: im Auftrag angegeben
 - Abteilung/Projekt: im Auftrag angegeben
 - Sphäre: im Auftrag angegeben
 - Transaktionsnummer: Die Transaktions-ID
 - Verwendungszweck: "Bestellung <KURZNAME>-<order>" (Kurzname in
   Großbuchstaben). Falls ein Teilbetrag zurückgehalten wurde, wird der
   Zweck ergänzt um: " - Teilzahlung, es wurde € <betrag> zurückgehalten".
 - Zahler/Empfänger: aus der Rechnung
 - Betrag: der Zahlbetrag mit dem Vorzeichen wie in Mollie

Die Erweiterung merkt sich dauerhaft (in `chrome.storage.local`), für
welche Transaktionen schon eine Buchungszeile angelegt wurde, zusammen mit
der Rechnungsnummer und dem Datum der Buchung. Außerdem merkt sie sich die
Angaben der Buchungszeile (Buchungskonto, Projekt, Sphäre, Verwendungszweck
ohne Zusatz, Zahler/Empfänger), die Mollie-Zahlung (context.paymentId) und
den zurückgehaltenen Betrag; damit werden später freigegebene Rücklagen
gebucht (siehe "Abgleich Mollie"). So wird dieselbe Zahlung
nicht zweimal gebucht, auch nicht, wenn die Buchungstabelle inzwischen
exportiert und geleert wurde. Passt eine Transaktion zu mehreren
ausgewählten Rechnungen, wird nur für die erste eine Buchungszeile
angelegt; für die anderen erscheint eine Warnung im Ausführungsprotokoll.
Ausnahme: Ist bei einer Rechnung "trotzdem buchen" angekreuzt, wird die
Buchungszeile auch dann angelegt, wenn die Transaktion schon gebucht ist.

Wird auf der Unterseite "Buchungen" eine einzelne Buchungszeile mit einer
Mollie-Transaktion (Transaktionsnummer baltr_...) gelöscht, gilt die
Transaktion wieder als ungebucht. "Alle löschen" (z.B. nach dem Export)
ändert daran nichts.

## Speicher der Mollie-Transaktionen

Mollie kann in der Liste der Saldo-Transaktionen nicht suchen. Daher
werden alle Transaktionen des letzten Jahres geladen und dauerhaft in der
Browser-Erweiterung gespeichert (`chrome.storage.local`), und zwar alle
Typen, nicht nur "payment" und "refund", da spätere Funktionen auch andere
Typen brauchen können. Gespeichert wird der vollständige Datensatz ohne `_links`.

Mollie liefert die Transaktionen nur neueste zuerst; der Parameter `from`
blättert ab einer Transaktion zu älteren. Daher:
 - Beim ersten Mal werden alle Seiten geladen (höchstens 250 Transaktionen
   pro Seite).
 - Später werden von vorne nur neue Transaktionen geladen, bis eine schon
   gespeicherte kommt.
 - Wurde das erste Laden abgebrochen, wird es beim nächsten Mal mit `from`
   ab der ältesten gespeicherten Transaktion fortgesetzt.

Gespeichert wird nur das letzte Jahr: Transaktionen, die älter als ein
Jahr sind, werden nicht benötigt. Das Laden endet daher, sobald eine
Transaktion kommt, die älter als ein Jahr ist, und bei jedem Aktualisieren
werden ältere Transaktionen aus dem Speicher entfernt. Ebenso werden die
gemerkten gebuchten Transaktionen auf das letzte Jahr beschränkt.

Die Transaktionen werden bei jedem NACHSEHEN mit Buchen aktualisiert.

Weitere Buchungsfälle werden in einer weiteren Unterseite behandelt
(werden).

# Unterseite "Abgleich Mollie"

Diese Unterseite benötigt das easyVerein- als auch das Mollie-Token. Fehler,
wenn eines davon nicht gesetzt ist.

Diese Seite spürt Mollie-Transaktionen auf, die einen unbekannten
Transaktionstyp haben oder die auf eine unbekannte Bestellung verweisen.
Nur die Transaktionen im Zwischenspeicher werden analysiert (siehe
"Speicher der Mollie-Transaktionen", also das letzte Jahr). Die Seite
zeigt an, wie viele Transaktionen gespeichert sind und von wann der Stand
ist. Ein Button "Transaktionen aktualisieren" holt neue Transaktionen von
Mollie in den Zwischenspeicher (wie bei "Tickets holen").

Nach dem Klicken auf LOS passiert folgendes:

 - Transaktionen mit unbekannten Typen werden gesucht. Als bekannt werden
   diese Typen betrachtet:
    - payment
    - refund
    - outgoing-transfer
    - invoice-compensation
    - api-payment-rolling-reserve-release und
      capture-rolling-reserve-release (freigegebene Rücklagen, siehe unten)
 - Transaktionen der Typen payment und refund werden gesucht, denen
   keine Bestellung in easyVerein zugeordnet werden kann. Hierzu wird
   versucht, die `ref_number` zu bestimmen, unter der die Rechnung
   in easyVerein bekannt sein müsste (aus `<kurzname>-<order>`). Sie
   steht in context.paymentDescription vor "-P-<Zahl>", z.B. ergibt
   "Order FF-PARTY-RCVWZ-P-1" die ref_number "FF-PARTY-RCVWZ". Lässt sich
   keine ref_number bestimmen (z.B. bei Zahlungen, die nicht aus dem
   Ticket-Shop kommen), wird die Transaktion ebenfalls gemeldet.

Jede ref_number wird einzeln bei easyVerein abgefragt; das Protokoll
zeigt den Fortschritt. ref_numbers, zu denen es eine Rechnung gibt, merkt
sich die Erweiterung dauerhaft (in `chrome.storage.local`, beschränkt auf
das letzte Jahr), so dass ein erneuter Abgleich nur noch die übrigen
abfragt.

Hinweis: Ein refund hat dieselbe paymentDescription wie die ursprüngliche
Zahlung. Er gilt daher schon als zugeordnet, wenn es die ursprüngliche
Rechnung gibt, auch wenn die Rechnungskorrektur in easyVerein fehlt.

Die so bestimmten Transaktionen werden tabellarisch angezeigt. Die
Spalten sind:
 - Datum (createdAt)
 - Transaktions-ID
 - Typ
 - Beschreibung, falls verfügbar - diese wird aus den Feldern
   context.paymentDescription, context.refundDescription oder
   context.chargebackDescription erzeugt (das erste nicht leere Feld)
 - Grund: "unbekannter Typ", "Beschreibung ohne Bestellnummer" oder
   "keine Rechnung mit ref_number <ref_number>"

Die neuesten Transaktionen stehen oben. Gibt es keine auffälligen
Transaktionen, meldet das Protokoll dies statt einer Tabelle.

Die Transaktions-ID ist klickbar. Falls darauf geklickt wird,
zeigt die Erweiterung in einem Overlay den formatierten JSON-Text der
Transaktion an. Ein Button erlaubt es, das Overlay wieder zu schließen
(ebenso die Escape-Taste).

## Freigegebene Rücklagen

Bei Kreditkartenzahlungen hält Mollie einen Teil des Betrags zurück
(deductionDetails.reservations, siehe "Tickets holen") und gibt ihn
später in einer eigenen Transaktion vom Typ
"api-payment-rolling-reserve-release" frei. (Die Mollie-Dokumentation
nennt auch "capture-rolling-reserve-release"; dieser Typ wird gleich
behandelt.) Der freigegebene Betrag steht in initialAmount.value; weitere
Abzüge gibt es nicht. context.paymentId und context.paymentDescription
sind gesetzt. Rücklagen gibt es bisher nur bei Tickets.

Nach dem Klicken auf LOS werden außerdem die Freigaben gesucht, für die
noch keine Buchungszeile angelegt wurde. Sie werden über
context.paymentId der ursprünglichen Transaktion vom Typ payment
zugeordnet, und es wird geprüft, ob diese über die Erweiterung gebucht
wurde (siehe "Tickets holen"). Die Freigaben werden in einem eigenen
Abschnitt "Freigegebene Rücklagen" über der Tabelle der auffälligen
Transaktionen angezeigt. Die Spalten sind:
 - Checkbox (vorbelegt)
 - Datum (createdAt)
 - Transaktions-ID (klickbar wie oben)
 - Beschreibung (context.paymentDescription)
 - Betrag
 - Ursprüngliche Buchung: Verwendungszweck, Buchungskonto, Projekt und
   Sphäre der ursprünglichen Buchung, oder eine Warnung

Eine Warnung wird angezeigt, und die Freigabe kann nicht ausgewählt
werden, wenn
 - die ursprüngliche Zahlung nicht gespeichert ist,
 - die ursprüngliche Zahlung nicht über die Erweiterung gebucht wurde,
 - der freigegebene Betrag nicht positiv ist, oder
 - die Summe aller Freigaben zu einer Zahlung den zurückgehaltenen
   Betrag übersteigt.
In diesen Fällen muss von Hand gebucht werden.

Ein Button "Buchungszeilen anlegen" legt für die ausgewählten Freigaben
je eine Buchungszeile an:
 - Datum: das Datum der Freigabe (in deutscher Zeit)
 - Bankkonto: "Mollie-Verrechnungskonto"
 - Buchungskonto, Abteilung/Projekt, Sphäre: wie bei der ursprünglichen
   Buchung
 - Transaktionsnummer: die Transaktions-ID der Freigabe
 - Verwendungszweck: wie bei der ursprünglichen Buchung, ergänzt um
   " - Restzahlung, freigegeben € <betrag>", z.B. "Bestellung
   FF-PARTY-RCVWZ - Restzahlung, freigegeben € 5,00"
 - Zahler/Empfänger: wie bei der ursprünglichen Buchung
 - Betrag: der freigegebene Betrag

Danach gilt die Freigabe als gebucht und erscheint nicht mehr. Wird ihre
Buchungszeile auf der Unterseite "Buchungen" einzeln gelöscht, gilt sie
wieder als ungebucht (wie bei "Tickets holen").

# Unterseite "SumUp-Umsätze"

Für diese Unterseite wird das easyVerein- und das SumUp-Token sowie der
SumUp-Merchant-Code benötigt. Außerdem muss es in easyVerein das Bankkonto
"SumUp-Verrechnungskonto" geben.

Diese Seite ermittelt mittels der SumUp-Sales-API die Umsätze und
schlägt Buchhaltungszeilen vor, die noch vom Benutzer interaktiv
geändert werden können. Außerdem werden Rechnungen vorbereitet.

Der Benutzer kann ein Startdatum eingeben, und dann auf den
"NACHSEHEN"-Button klicken. Daraufhin werden alle Umsätze von
SumUp abgerufen, aggregiert und editierbar in einer Tabelle
dargestellt. Details siehe unten.

Abgerufen werden die bezahlten Verkäufe (Zahlungsstatus PAID), die ab dem
Startdatum (0 Uhr deutscher Zeit) angelegt wurden, aus den Kanälen POS
(Kassen-App) und SOLO (Solo-Terminal). SumUp liefert höchstens die
letzten zwei Jahre. Die Suche liefert nur die IDs; die Verkäufe mit ihren
Zeilen werden aus der Verkaufsliste geholt (und, falls dort nicht
gefunden, einzeln).

Unter der Tabelle steht der "LOS"-Button. Wenn dieser geklickt wird,
werden aus der Umsatztabelle Rechnungsentwürfe und Buchungszeilen erzeugt.
Details siehe unten.

Die Umsätze werden wie folgt aggregiert:
 - alle Umsätze mit freier Eingabe des Produkttextes werden einzeln
   dargestellt. (In der SumUp-Sales-API haben diese items den Typ
   "CUSTOM".)
 - alle Umsätze aus dem Katalog werden pro Produkt und Tag aggregiert.
   (In der SumUp-Sales-Api haben diese items den Typ "CATALOG".)
   Dies heißt, dass für jedes Produkt, das an einem Tag verkauft
   wurde, alle Beträge addiert werden. Man sieht also, dass ein
   bestimmtes Produkt an einem Tag N mal verkauft wurde. Es kann davon
   ausgegangen werden, dass sich der Preis des Produkts an einem Tag
   nicht ändert.
 - Rückbuchungen und Chargebacks können ignoriert werden. Es soll aber
   unterhalb der Tabelle eine Warnung angegeben werden, wenn diese
   Umsätze vorhanden sind.
    * Rückerstattungen sind bei SumUp eigene Verkäufe mit negativem
      Betrag (bzw. einer Zahlung, die kein "purchase" ist). Sie werden
      ausgelassen.
    * Chargebacks werden über eine eigene Suche (Zahlungsstatus
      CHARGED_BACK) gefunden. Die ursprünglichen Verkäufe werden
      trotzdem gezählt; die Chargebacks werden von Hand gebucht.
 - Barzahlungen werden nicht in SumUp erfasst. Falls doch ein Verkauf mit
   einer Barzahlung vorkommt, wird er ausgelassen, mit Warnung.
 - Trinkgeld wird nicht berücksichtigt.
 - Zeilen anderer Typen (z.B. "FEE", "DEPOSIT", "GIFT_CARD") werden wie
   "CUSTOM" einzeln dargestellt, mit Warnung.
 - Datum ist der Tag des Verkaufsabschlusses (closed_at) in deutscher
   Zeit.
 - Als Gesamtpreis gilt der Betrag nach Rabatten. Katalogprodukte mit
   unterschiedlichem Einzelpreis am selben Tag ergeben getrennte Zeilen.
   Rabatte auf den ganzen Warenkorb stehen nicht bei den Zeilen; gibt es
   sie, erscheint eine Warnung.

Das Ergebnis der Aggregation wird dann in einer Tabelle dargestellt.
Diese hat die Spalten:
 - Datum
 - Buchungstext: aus Produktname oder freiem Produkttext (SumUp-Feld `name`)
 - Quantität
 - Einzelpreis
 - Gesamtpreis
 - Buchungskonto. Es werden folgende Konten zur Auswahl angeboten:
    * 40000 - "Echte Mitgliedsbeiträge"
    * 40500 - "Geldzuwendungen ohne Zuwendungsbestätigung"
    * 40901 - "Erlöse aus Verkauf"
    * 42050 - "Erlöse aus Veranstaltungen"
    * 48300 - "Sonstige betriebliche Erträge"
    * 66490 - "nicht abzugsfähige Ausgaben"
 - Projekt (kann leer sein)
 - Sphäre
   (bei 40000 und 40500 auf "Ideeller Bereich", bei 66490 auf
   "Wirtschaftlicher Geschäftsbetrieb 1" vorbelegt, sonst auf
   "Wirtschaftlicher Geschäftsbetrieb")
 - Status: "✓ vorhanden", wenn es in easyVerein schon eine Rechnung mit
   der Referenznummer der Zeile gibt (siehe unten), bzw. "✓ gebucht (ohne
   Rechnung)" bei einer Zeile, die mit dem Buchungskonto 40000 gebucht
   wurde; diese Zeilen werden nicht noch einmal angelegt.

Das Buchungskonto ist mit 40901 vorbelegt. Ändert man es, wird die Sphäre
neu vorbelegt.

Hiervon sollen der Buchungstext, das Buchungskonto, das Projekt und
die Sphäre editierbar sein.

Zeilen dieser Tabelle sollen gelöscht werden können.

Für das folgende wird eine Referenznummer benötigt, die Rechnungen
und Buchungen verbindet. Diese hat den Aufbau "SumUp-<hash>", wobei
in den Hash die SumUp-IDs der Sale-Items einfließen, aus denen die Zeile
besteht (jeweils Verkaufs-ID und Zeilen-ID). So bleibt die Nummer gleich,
auch wenn der Buchungstext geändert wird, und gleichartige Zeilen eines
Tages (z.B. zweimal "Spende" mit Quantität 1) bekommen unterschiedliche
Nummern. Bei einem erneuten Abruf lässt sich so erkennen, welche Zeilen
schon in easyVerein angelegt sind.

Der Hash soll 12 alphanumerische Zeichen enthalten (nur Großbuchstaben).

Umsetzung in easyVerein-Rechnungsentwürfe: Für jede Zeile aus der Umsatztabelle
wird ein Rechnungsentwurf erzeugt, außer beim Buchungskonto 40000 (Echte
Mitgliedsbeiträge): Dafür kann davon ausgegangen werden, dass die
Rechnung in easyVerein schon existiert; es wird nur die Buchungszeile
angelegt. Weil es dann keine Rechnung mit der Referenznummer gibt, merkt
sich die Erweiterung (in `chrome.storage.local`, zwei Jahre lang) die
Referenznummern dieser Zeilen. Wird eine solche Buchungszeile auf der
Unterseite "Buchungen" einzeln gelöscht, gilt die Zeile wieder als
ungebucht.

Rechnungsentwurf:
 - date: Das Datum des Umsatzes
 - description: "POS-Umsatz <quantity> x <buchungstext>"
 - gross: true
 - inv_number: bleibt leer
 - is_draft: true
 - is_receipt: false
 - kind: "revenue"
 - receiver: "Anonyme Kartenzahlung"
 - ref_number: berechnete Referenznummer
 - total_price: der aggregierte Betrag des Umsatzes
 - tax_rate: 0 (keine Steuerberechnung)

Die Rechnungsentwürfe haben auch Zeilen. Jedes Sale-Item, das in den
aggregierten Umsatz eingeflossen ist, soll in eine Rechnungszeile umgesetzt
werden:
 - Einzelbetrag, Quantität und Gesamtbetrag: aus dem Umsatz (ist das
   Sale-Item rabattiert, passt Quantität × Einzelpreis nicht zum Betrag;
   dann wird eine Rechnungszeile mit Quantität 1 über den Betrag angelegt,
   und die description nennt Quantität und Einzelpreis)
 - title: "POS-Umsatz <buchungstext>"
 - description: "Verkauf SumUp <sales-ID>" (damit rückverfolgbar)
 - tax_rate: 0, gross: true

Umsetzung in Buchungszeilen:
 - Datum: das Datum von SumUp
 - Bankkonto: "SumUp-Verrechnungskonto"
 - Buchungskonto: aus Umsatztabelle
 - Abteilung/Projekt: aus Umsatztabelle
 - Sphäre: aus Umsatztabelle
 - Transaktionsnummer: die berechnete Referenznummer
 - Verwendungszweck: "POS-Umsatz <quantity> x <buchungstext> <referenznummer>"
 - Zahler/Empfänger: "Anonyme Kartenzahlung"
 - Betrag: der aggregierte Betrag des Umsatzes

Vor dem Anlegen wird geprüft, ob es die gewählten Buchungskonten und
Projekte in easyVerein gibt. Angelegt werden alle Zeilen der Tabelle, die
nicht schon vorhanden sind; nach dem Anlegen steht im Status
"✓ angelegt", und die Zeile kann nicht mehr geändert werden.

# Unterseite "Freier Eigenbeleg"

Für diese Unterseite wird das easyVerein-Token benötigt.  Für den
Mandant muss ein PDF-Briefkopf und sowie die Ränder des Textbereichs
(in cm) hinterlegt sein.

Es soll ein PDF-Eigenbeleg erzeugt werden mit beliebig einzugebenden
Metadaten (außer Belegnummer) und mit beliebigem Dokumentinhalt, der
vom Benutzer im Markdown-Format angegeben wird.

Die Belegerzeugung findet statt wie in [Belegerzeugung](Belegerzeugung.md)
beschrieben.

Die Metadaten sind:
 - Belegdatum: vorbelegt auf das heutige Datum
 - Belegnummer: wie in "Belegerzeugung" beschrieben automatisch generiert
 - Titel: einzeilger Freitext
 - Beschreibung: einzeiliger Freitext
 - Effektiver Betrag in Euro (auch negative Werte möglich)
 
Der Dokumenteninhalt wird in einem mehrzeiligen Freitextfeld angegeben.
Es können Platzhalter verwendet werden:
 - %belegdatum% wird durch das Belegdatum ersetzt
 - %belegnummer% wird durch die Belegnummer ersetzt
 - %titel% wird durch den Titel ersetzt
 - %beschreibung% wird durch die Beschreibung ersetzt
 - %betrag% wird durch den Betrag ersetzt (mit Komma als Dezimalseparator und
   fest zwei Nachkommastellen, ohne Währung)
 - %absbetrag% wird durch den Absolutwert des Betrags ersetzt (gleiche
   Formatierung)
   
Die Platzhalter werden unterhalb der Eingabefelder in einem rollbaren
Bereich beschrieben.

Es gibt zwei Knöpfe: "VORSCHAU" und "LOS". Beim Klicken auf "VORSCHAU"
wird das PDF erzeugt und in einem externen Betrachter angezeigt.

Bei "LOS" wird der Beleg nach easyVerein hochgeladen:
 - date: das Belegdatum
 - description: der Titel
 - gross: true
 - inv_number: Belegnummer
 - ref_number: bleibt leer
 - is_draft: true
 - is_receipt: true
 - kind: "revenue" oder "expense", je nach Vorzeichen des effektiven Betrags
 - receiver: "Eigenbeleg FLC Frankfurter Leder Club e.V."
 - total_price: der Absolutwert des Betrags
 - tax_rate: 0 (keine Steuerberechnung)

Außerdem wird eine Belegzeile hinzugefügt, mit Titel, Beschreibung und dem
Absolutwert des Betrags.

Umsetzung:
 - Neben dem Belegdatum wird die nächste Belegnummer angezeigt; vergeben
   wird sie erst bei "LOS". Die Vorschau zeigt diese Nummer.
 - Vor dem Anlegen wird geprüft, ob es die Nummer in easyVerein schon gibt
   (z.B. weil der Mandant neu angelegt wurde); dann wird sie übersprungen
   (mit Warnung im Protokoll) und die nächste genommen.
 - Der Zähler wird erhöht, sobald der Beleg in easyVerein angelegt ist,
   auch wenn danach das Hochladen des PDFs scheitert.
 - Das PDF wird als `<belegnummer>.pdf` hochgeladen.
 - Die Vorschau öffnet das PDF in einem neuen Tab (Vorschauseite der
   Erweiterung mit dem PDF-Betrachter des Browsers); die Seite der
   Erweiterung bleibt unverändert. Die Vorschau lässt sich eine Stunde
   lang neu laden.
 - Das Inhaltsfeld ist mit einer Vorlage vorbelegt, die die Platzhalter
   verwendet.

## Zusatzfunktion Vorlagen

Eine Vorlage für den Eigenbeleg besteht aus:
 - Titel
 - Beschreibung
 - Dokumenteninhalt im Markdown-Format
 
Eine Vorlage kann gespeichert werden, indem auf den Knopf "VORLAGE
SPEICHERN" gedrückt wird. Dies speichert die in den Feldern Titel,
Beschreibung und Dokumenteninhalt vorhandenen Werte.  Der Titel wird
als Primärschlüssel verwendet, d.h. wenn es bereits eine Vorlage mit
dem Titel gibt, wird diese überschrieben.

Ein Dropdown-Menü listet die Titel aller gespeicherten Vorlagen und
enthält auch das neutrale Element "(keine)" solange noch nichts
ausgewählt worden ist. Durch Auswahl eines Elements wird die Vorlage
geladen.

Es gibt auch einen Knopf "VORLAGE LÖSCHEN". Dies löscht die im Feld
Title genannte Vorlange (soweit existent).

Umsetzung:
 - Die Vorlagen werden je Mandant gespeichert und im Dropdown nach Titel
   sortiert.
 - Das Laden einer Vorlage überschreibt Titel, Beschreibung und Inhalt;
   Belegdatum und Betrag bleiben.
 - Unter den Knöpfen steht, was passiert ist (gespeichert, überschrieben,
   geladen, gelöscht, keine Vorlage mit diesem Titel).
 - Ohne Titel kann keine Vorlage gespeichert werden.
 - Vor dem Löschen wird nachgefragt. Wird die ausgewählte Vorlage
   gelöscht, steht das Dropdown wieder auf "(keine)".
 
# Unterseite "Auswertung Sphäre/Projekt/Konto"

Hierfür wird das easyVerein-Token benötigt.

Der Auftrag wird angegeben, indem ein Geschäftsjahr eingegeben wird.
Mögliche Geschäftsjahre sind 2026 und die folgenden Jahre bis zum
Jahr, indem die Seite aufgerufen wird.

Nach dem Drücken des "LOS"-Buttons werden die Buchungsdaten aus easyVerein
abgerufen, die in das Jahr fallen und wie folgt aggregiert. Dabei entsteht
ein strukturierter Bericht mit drei Schachtelebenen:
 - Sphäre
 - Projekt
 - Buchungskonto

Hierbei steht S für die Menge der im Geschäftsjahr vorkommenden Sphären.
P(s) steht für die im Geschäftsjahr und Sphäre s ∈ S vorkommenden Projekte,
wobei auch "ohne Projekt" als ein Element hinzukommt. K(p,s) steht für
die im Geschäftsjahr vorkommenden Buchungskonten, die eine Zuordnung zu
dem Projekt aus p ∈ P(s) und der Sphäre s ∈ S haben.

Für jede Sphäre s ∈ S soll ein Sphärenbericht angefertigt werden. Die
Sphärenberichte werden untereinander ausgegeben.

Ein Sphärenbericht für s sieht so aus:
 - Einnahmen in Sphäre: die Summe aller positiven Beträge in Buchungen
   mit Zuordnung zu s
 - Ausgaben in Sphäre: der Absolutwert der Summe aller negativen Beträge
   in Buchungen mit Zuordnung zu s
 - Tabelle mit Projektergebnissen für alle Projekte p ∈ P(s)
 - Tabelle mit Kontoberichten für alle Konten k ∈ K(p,s) und beliebigem
   Projekt p
 - Liste mit Projektberichten für alle Projekte p ∈ P(s). Diese werden
   untereinander ausgegeben.

Die Tabelle mit Projektergebissen enthält Zeilen für die Projekte
p ∈ P(s), und aggregiert jeweils Einnahmen und Ausgaben. Der Überschuss
wird auch angegeben (Einnahme minus Ausgabe).

Die Tabelle mit Kontoberichten für s, k und beliebigem p sieht so aus:
 - Einnahmen in Konto: die Summe aller positiven Beträge in Buchungen
   mit Zuordnung zu s und k, wobei unerheblich ist, zu welchem Projekt
   die Einnahme zugeordnet ist
 - Ausgaben in Konto: der Absolutwert der Summe aller negativen Beträge
   in Buchungen mit Zuordnung zu s und k, wobei unerheblich ist, zu
   welchem Projekt die Einnahme zugeordnet ist
 - Überschuss: Einnahmen minus Ausgaben

Ein Projektbericht für s und p sieht so aus:
 - Einnahmen in Projekt: die Summe aller positiven Beträge in Buchungen
   mit Zuordnung zu s und p
 - Ausgaben in Projekt: der Absolutwert der Summe aller negativen Beträge
   in Buchungen mit Zuordnung zu s und p
 - Tabelle mit Kontenberichten für alle Konten k ∈ K(p,s)

Ein Kontobericht für s, p und k sieht so aus:
 - Einnahmen in Konto: die Summe aller positiven Beträge in Buchungen
   mit Zuordnung zu s, p und k
 - Ausgaben in Konto: der Absolutwert der Summe aller negativen Beträge
   in Buchungen mit Zuordnung zu s, p und k
 - Überschuss: Einnahmen minus Ausgaben

Beispielsweise könnte der Bericht so aussehen:
```
# Auswertung Sphäre/Projekt/Konto 2026

## 1 - Ideeller Bereich

Einnahmen in Sphäre: 100,00 €
Ausgaben in Sphäre: 80,00 €
Überschuss in Sphäre: 20,00 €

| Projekt | Einnahmen | Ausgaben | Überschuss |
|---|--:|--:|--:|
| Ohne Projekt | 10,00 | 5,00 | 5,00 |
| AVV | 90,00 | 75,00 | 15,00 |
| **Summe** | **100,00** | **80,00** | **20,00** |

| Konto | Name | Einnahmen | Ausgaben | Überschuss |
|---|---|--:|--:|--:|
| 40000 | Mitgliedsbeiträge | 10,00 | 0,00 | 10,00 |
| 63030 | Transportkosten | 0,00 | 5,00 | -5,00 |
| 63040 | Veranstaltungskosten | 90,00 | 0,00 | 90,00 |
| 64000 | Versicherungen | 0,00 | 75,00 | -75,00 |
| **Summe** | | **100,00** | **80,00** | **20,00** |

### 1 - Ohne Projekt

Einnahmen in Ohne Projekt: 10,00 €
Ausgaben in Ohne Projekt: 5,00 €
Überschuss in Ohne Projekt: 5,00 €

| Konto | Name | Einnahmen | Ausgaben | Überschuss |
|---|---|--:|--:|--:|
| 40000 | Mitgliedsbeiträge | 10,00 | 0,00 | 10,00 |
| 63030 | Transportkosten | 0,00 | 5,00 | -5,00 |
| **Summe** | | **10,00** | **5,00** | **5,00** |

### 1 - AVV

Einnahmen in AVV: 90,00 €
Ausgaben in AVV: 75,00 €
Überschuss in AVV: 15,00 €

| Konto | Name | Einnahmen | Ausgaben | Überschuss |
|---|---|--:|--:|--:|
| 63040 | Veranstaltungskosten | 90,00 | 0,00 | 90,00 |
| 64000 | Versicherungen | 0,00 | 75,00 | -75,00 |
| **Summe** | | **90,00** | **75,00** | **15,00** |

---

## 2 - Vermögensverwaltung

(ähnlich)
```

Hinweis:
 - auch Konten, die auf Kosten hindeuten, können Einnahmen aufweisen,
   etwa wegen Rückerstattungen
 - auch Konten, die auf Einnahen hindeuten, können Ausgaben aufweisen

Unter dem Bericht erscheint ein "KOPIEREN"-Button. Durch Betätigen
wird der Bericht im Markdown-Format in die Zwischenablage kopiert.

Umsetzung:
 - In der Navigation heißt die Seite "Auswertung".
 - Geschäftsjahr ist das Kalenderjahr (1.1. bis 31.12. einschließlich);
   Auswahl in einem Dropdown, vorbelegt mit dem aktuellen Jahr.
 - Ausgelassen werden stornierte Buchungen und die Stornobuchungen
   (Felder `cancellation` bzw. `cancels` gesetzt), Buchungen auf den
   Zahlungsverkehrs- und Verrechnungskonten 14000 bis 16999 sowie
   gelöschte Buchungen (`delete_after_date` gesetzt). Das Protokoll nennt
   die Anzahlen.
 - Buchungen ohne Buchungskonto erscheinen in der Zeile "ohne Konto"
   (Kontonummer "–", am Ende der Tabelle). Buchungen ohne Sphäre oder mit
   unbekannter Sphäre zählen als Sammelposten (unbekannte mit Warnung).
 - Reihenfolge: Sphären 1, 2, 4, 41, 9 (Namen: Ideeller Bereich,
   Vermögensverwaltung, Wirtschaftlicher Geschäftsbetrieb, Liebhaberei,
   Sammelposten (nicht zugeordnet)); Projekte "Ohne Projekt" zuerst, dann
   alphabetisch; Konten nach Nummer.
 - Je Sphäre und Projekt wird auch der Überschuss angegeben; alle
   Tabellen haben eine Summenzeile.
 - Die Überschriften der Sphären und der Projekte darin beginnen mit der
   Sphärennummer, z.B. "1 - Ideeller Bereich" und "1 - Ohne Projekt".
   Zwischen den Sphärenberichten steht eine durchgehende Linie (im
   Markdown `---`). Auf der Seite sind die Projektüberschriften kleiner
   als die Sphärenüberschriften.
 - Konto 38162 (Umsatzsteuer nach §13b) wird ausgelassen: Seine Beträge
   gehen in keine Summe ein. Unter jeder Tabelle, die Beträge dieses
   Kontos auslässt (Projekttabelle der Sphäre und Kontentabelle des
   Projekts), steht ein Hinweis, z.B. "Ausgelassen: Konto 38162 mit
   Einnahme 7,32 €" bzw. "… mit Einnahme 7,32 € und Ausgabe 2,00 €".
   Ein Projekt, das nur Buchungen auf 38162 hat, erscheint mit leerer
   Tabelle und dem Hinweis. Das Protokoll nennt die Anzahl dieser
   Buchungen.
 - Die Kontentabelle der Sphäre steht unter der Projekttabelle. Sie fasst
   jedes Konto über alle Projekte der Sphäre zusammen, ist wie die
   Kontentabellen der Projekte nach Kontonummer sortiert ("ohne Konto" am
   Ende), hat eine Summenzeile (gleich der Summenzeile der
   Projekttabelle) und bekommt ebenfalls den Hinweis zu Konto 38162.
 - Beträge mit Tausenderpunkt und zwei Nachkommastellen; negative
   Überschüsse erscheinen auf der Seite rot.
 - Auf der Seite erscheint der Bericht als formatierte Tabellen; KOPIEREN
   liefert Markdown mit Standard-Tabellen (Zahlenspalten rechtsbündig).
 - Die Buchungen verweisen per ID auf Buchungskonto und Projekt; Namen und
   Kontonummern werden dazu aus easyVerein geladen (Buchungskonten des
   SKR 42, andere einzeln).
 - Listen aus easyVerein werden seitenweise geholt (je 100 Einträge,
   höchstens 1000 Seiten). Gibt es mehr Seiten, bricht die Seite mit
   einer Fehlermeldung ab, statt mit unvollständigen Daten zu rechnen
   (gilt für alle Seiten, die Listen aus easyVerein holen).
