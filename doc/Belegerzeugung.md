# Belegerzeugung

Für manche Unterseiten sollen Belege als PDF-Dateien erzeugt werden.
Diese sollen technisch mit "pdfmake" gemacht werden, und es soll
möglich sein, einen PDF-Briefbogen hochzuladen, der dann mit "pdf-lib"
dem PDF unterlegt wird.

Der Beleg besteht aus Metadaten und dem PDF.

## Metadaten

### Belegdatum

Das Belegdatum ist frei wählbar.

### Belegnummer

Es gibt einen Zähler pro Mandant und Jahr für die Belege. Für jeden
Beleg wird eine Nummer im Format "X-<jahr>-<nummer>" erzeugt, wobei
<jahr> die vierstellige Jahreszahl aus dem Belegdatum ist,
und <nummer> eine fortlaufende dreistellige Nummer (Zählerwert).
Nachdem ein Beleg eine Nummer erhalten hat, wird der Zähler um 1 erhöht.

### Titel

Der Titel ist ein String, der frei vergeben werden kann.

### Beschreibung

Die Beschreibung ist ein String, der frei vergeben werden kann.

### Effektiver Betrag

Es gibt einen effektiven Betrag in Euro. Negative Beträge sollen
möglich sein und stehen für Ausgaben, während positive Beträge für
Einnahmen stehen. Ein Nullbetrag ist möglich und soll der Einfachheit
halber immer als Ausgabe gelten.

## Das PDF-Dokument

Der Inhalt des PDF-Dokumentes wird im Markdown-Format angegeben.
Das PDF soll Format A4 haben.
