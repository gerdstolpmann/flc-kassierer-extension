# Anmerkungen zu den APIs

## easyVerein

Die v3.0-Version der API ist hier dokumentiert:
https://docs.easyverein.com/api/reference/#v30/v30/description/introduction

Das Token muss am "Authorization"-Header als Bearer-Token gesendet werden.

Das Rate-Limit ist zu beachten.

Bei JSON-Requests ist der Content-Type des Bodies auf application/json zu
setzen.

### `invoice`-Endpunkt

Zum Hochladen eines Belegbilds ist wie folgt vorzugehen:
 - Eine neue Rechnung wird als Entwurf erzeugt (is_draft auf true gesetzt),
   jedoch noch ohne Belegbild. Der HTTP-Response hat Status 201.
   Auch für Entwürfe verlangt die API die Felder total_price (z.B. 0),
   description oder invoice_items, und receiver oder related_address.
   receiver darf nicht leer sein.
   Sonst antwortet sie mit HTTP 400 ("Folgende Felder müssen angegeben
   werden: total_price, invoice_items" bzw. "Mindestens eines der folgenden
   Felder muss angegeben sein: related_address, receiver").
   Im Response-Body (JSON) findet sich die ID der Rechnung (Feld "id").
 - Ein PATCH-Request für die Rechnung wird gesendet (nach
   /api/v3.0/invoice/<id>). Der Body dieses Requests enthält das Belegbild.
   Die Kodierung ist multipart/form-data, das Formularfeld heißt "path". Es
   muss auch ein Content-Disposition-Header geschickt werden, z.B.
   `Content-Disposition: name="file"; filename="beleg.pdf"`.
 - Falls gewünscht, kann der Entwurfsmodus nun gelöscht werden. Hierzu einen
   weiteren PATCH-Request senden, diesmal als JSON-Request, und is_draft
   auf false setzen.

Hinweise zu Feldnamen und Werten:
 - JSON-Felder werden in snake_case geschrieben (is_draft, is_receipt,
   total_price, …). Unbekannte Felder (z.B. isDraft) ignoriert die API
   stillschweigend. Per curl geprüft; python-easyverein verwendet dagegen
   camelCase und ist hier nicht maßgeblich.
 - Aufzählungswerte haben die Schreibweise der API-Doku, nicht snake_case:
   "kind": "expense" ("Expense" wird mit HTTP 400 abgelehnt), aber
   "kind": "selfIssuedReceipt" (camelCase) für einen Eigenbeleg.
 - Das Formularfeld "path" und der Content-Disposition-Header stammen aus
   der Python-Bibliothek python-easyverein
   (https://github.com/waza-ari/python-easyverein).

### `bank-account`-Endpunkt

Pfad: /api/v3.0/bank-account

Einfaches GET

Beispiel-Antwort:
```
{
  "next": null,
  "previous": null,
  "results": [
    {
      "id": 575636385,
      "org": "https://easyverein.com/api/v3.0/organization/47811",
      "delete_after_date": null,
      "deleted_by": "",
      "created_at": "2026-09-20T23:53:44.460223+02:00",
      "updated_at": "2026-09-20T23:53:44.487548+02:00",
      "name": "Mollie",
      "color": "#23985d",
      "short": "MOLL",
      "billing_account": "https://easyverein.com/api/v3.0/billing-account/57886",
      "account_holder": null,
      "bank_name": null,
      "iban": "",
      "bic": "",
      "startsaldo": "0.00",
      "import_saldo": "0.00",
      "sphere": 9,
      "compute_startsaldo_on_import": false,
      "last_imported_date": null,
      "creditor_address": null,
      "order_sequence": null
    }
  ],
  "current": 1
}
```

### `billing-account`-Endpunkt

Pfad: /api/v3.0/billing-account

Einfaches GET mit Query-Parametern:
 - "skr": Name des Kontenrahmens, z.B. "skr=42"
 - "number_gte": minimale Nummer des Buchungskontos, z.B. "number_gte=42000"
 - "number_lte": maximale Nummer des Buchungskontos, z.B. "number_lte=42999"

Beispiel-Antwort:
```
{
  "next": null,
  "previous": null,
  "results": [
    {
      "id": 58279,
      "org": null,
      "delete_after_date": null,
      "deleted_by": "",
      "accounting_plans": [],
      "name": "Erlöse",
      "exclude_in_eur": false,
      "skr": "42",
      "number": 42000,
      "number_length": 5,
      "linked_bookings": 0,
      "default_sphere": null,
      "category": "Betriebliche Erträge"
    }
  ],
  "current": 1
}
```

Die Seite "Buchungen" holt alle SKR-42-Konten mit
`skr=42&number_gte=10000&number_lte=99999&limit=100` und folgt dem Link
`next` bis zur letzten Seite.

### `booking-project`-Endpunkt

Pfad: /api/v3.0/booking-project

Einfaches GET

Beispiel-Antwort:
```
{
  "next": null,
  "previous": null,
  "results": [
    {
      "id": 575638914,
      "org": "https://easyverein.com/api/v3.0/organization/47811",
      "delete_after_date": null,
      "deleted_by": "",
      "created_at": "2026-09-21T01:24:53.299874+02:00",
      "updated_at": "2026-09-21T01:24:53.323080+02:00",
      "name": "Fetish Flat",
      "color": "#23985d",
      "short": "FF",
      "budget": "0.00",
      "completed": false,
      "project_cost_centre": ""
    }
  ],
  "current": 1
}
```

### `booking`-Endpunkt

Pfad: /api/v3.0/booking

GET mit Parametern:
 - `date_gt`: Datum großer oder gleich
 - `date_lt`: Datum kleiner oder gleich
 - und andere

Beispiel-Antwort:
```
{
  "next": "https://easyverein.com/api/v3.0/booking?page=2",
  "previous": null,
  "results": [
    {
      "id": 237173253,
      "org": "https://easyverein.com/api/v3.0/organization/35967",
      "delete_after_date": null,
      "deleted_by": "",
      "created_at": "2026-05-27T06:23:53.654450+02:00",
      "updated_at": "2026-11-28T20:24:28.176577+01:00",
      "related_invoice": [
        "https://easyverein.com/api/v3.0/invoice/402051705"
      ],
      "amount": "84.00",
      "bank_account": "https://easyverein.com/api/v3.0/bank-account/402040509",
      "billing_account": "https://easyverein.com/api/v3.0/billing-account/153000",
      "description": "Verkauf 2xHoodie an Edgar W.",
      "date": "2026-01-13T00:00:00+01:00",
      "import_date": null,
      "receiver": "Edgar Johannes Weghorst (Mitglied)",
      "billing_id": "",
      "blocked": false,
      "payment_difference": "0.00",
      "counterpart_iban": "",
      "counterpart_bic": "",
      "twingle_donation": false,
      "booking_project": "https://easyverein.com/api/v3.0/booking-project/402045972",
      "sphere": 4,
      "cancels": null,
      "cancellation": null,
      "original_booking": null,
      "correction_booking": null
    },
    {
      "id": 237174219,
      "org": "https://easyverein.com/api/v3.0/organization/35967",
      "delete_after_date": null,
      "deleted_by": "",
      "created_at": "2026-05-27T06:23:53.654450+02:00",
      "updated_at": "2026-11-28T20:23:17.286268+01:00",
      "related_invoice": [
        "https://easyverein.com/api/v3.0/invoice/402054114"
      ],
      "amount": "-235.00",
      "bank_account": "https://easyverein.com/api/v3.0/bank-account/402040509",
      "billing_account": "https://easyverein.com/api/v3.0/billing-account/57780",
      "description": "Übertrag auf Girokonto",
      "date": "2026-01-23T00:00:00+01:00",
      "import_date": null,
      "receiver": "",
      "billing_id": "",
      "blocked": false,
      "payment_difference": "0.00",
      "counterpart_iban": "",
      "counterpart_bic": "",
      "twingle_donation": false,
      "booking_project": null,
      "sphere": 2,
      "cancels": null,
      "cancellation": null,
      "original_booking": null,
      "correction_booking": null
    },
    {
      "id": 237174237,
      "org": "https://easyverein.com/api/v3.0/organization/35967",
      "delete_after_date": null,
      "deleted_by": "",
      "created_at": "2026-05-27T06:23:53.654450+02:00",
      "updated_at": "2026-05-27T06:23:53.795413+02:00",
      "related_invoice": [
        "https://easyverein.com/api/v3.0/invoice/402055632"
      ],
      "amount": "2715.00",
      "bank_account": "https://easyverein.com/api/v3.0/bank-account/402040509",
      "billing_account": "https://easyverein.com/api/v3.0/billing-account/58280",
      "description": "Einnahmen Abendkasse Approved vom 31.1.26",
      "date": "2026-01-31T00:00:00+01:00",
      "import_date": null,
      "receiver": "Barverkauf",
      "billing_id": "",
      "blocked": false,
      "payment_difference": "0.00",
      "counterpart_iban": "",
      "counterpart_bic": "",
      "twingle_donation": false,
      "booking_project": "https://easyverein.com/api/v3.0/booking-project/401287632",
      "sphere": 4,
      "cancels": null,
      "cancellation": null,
      "original_booking": null,
      "correction_booking": null
    },
    {
      "id": 237174732,
      "org": "https://easyverein.com/api/v3.0/organization/35967",
      "delete_after_date": null,
      "deleted_by": "",
      "created_at": "2026-05-27T06:23:53.654450+02:00",
      "updated_at": "2026-05-27T06:23:53.795413+02:00",
      "related_invoice": [
        "https://easyverein.com/api/v3.0/invoice/402060543",
        "https://easyverein.com/api/v3.0/invoice/410421747",
        "https://easyverein.com/api/v3.0/invoice/410421855",
        "https://easyverein.com/api/v3.0/invoice/410422236"
      ],
      "amount": "-1779.70",
      "bank_account": "https://easyverein.com/api/v3.0/bank-account/402040509",
      "billing_account": "https://easyverein.com/api/v3.0/billing-account/58757",
      "description": "Ausgaben auf der Approved vom 31.1.26",
      "date": "2026-01-31T00:00:00+01:00",
      "import_date": null,
      "receiver": "",
      "billing_id": "",
      "blocked": false,
      "payment_difference": "0.00",
      "counterpart_iban": "",
      "counterpart_bic": "",
      "twingle_donation": false,
      "booking_project": "https://easyverein.com/api/v3.0/booking-project/401287632",
      "sphere": 4,
      "cancels": null,
      "cancellation": null,
      "original_booking": null,
      "correction_booking": null
    },
    {
      "id": 237174825,
      "org": "https://easyverein.com/api/v3.0/organization/35967",
      "delete_after_date": null,
      "deleted_by": "",
      "created_at": "2026-05-27T06:23:53.654450+02:00",
      "updated_at": "2026-05-27T06:23:53.795413+02:00",
      "related_invoice": [
        "https://easyverein.com/api/v3.0/invoice/402063513"
      ],
      "amount": "297.50",
      "bank_account": "https://easyverein.com/api/v3.0/bank-account/402040509",
      "billing_account": "https://easyverein.com/api/v3.0/billing-account/58282",
      "description": "Einnahmen aus der Garderobe auf der Approved vom 31.1.26",
      "date": "2026-01-31T00:00:00+01:00",
      "import_date": null,
      "receiver": "Barverkauf",
      "billing_id": "",
      "blocked": false,
      "payment_difference": "0.00",
      "counterpart_iban": "",
      "counterpart_bic": "",
      "twingle_donation": false,
      "booking_project": "https://easyverein.com/api/v3.0/booking-project/401287632",
      "sphere": 4,
      "cancels": null,
      "cancellation": null,
      "original_booking": null,
      "correction_booking": null
    }
  ],
  "current": 1
}
```

Hinweis Sphären:
 - 1 = Ideeller Bereich
 - 2 = Vermögensverwaltung
 - 4 = Wirtschaftlicher Geschäftsbetrieb
 - 41 = Wirtschaftlicher Geschäftsbetrieb 1
 - 9 = Sammelposten (nicht zugeordnet)

Andere Sphären sollten nicht vorkommen.

Hinweise zu den Feldern:
 - `billing_account` und `booking_project` sind URLs mit der ID am Ende,
   nicht mit der Kontonummer; Nummer und Name liefert
   `/api/v3.0/billing-account` (Feld `id`).
 - `cancels` ist bei einer Stornobuchung gesetzt, `cancellation` bei der
   stornierten Buchung.
 - `amount` ist eine Dezimalzahl in Textform.
 - `sphere` kann fehlen (null), solange eine Buchung nicht zugeordnet ist.


## Mollie-API

Die API ist hier dokumentiert: https://docs.mollie.com/reference/

Feldnamen abgeglichen mit dem offiziellen Node-SDK
(https://github.com/mollie/mollie-api-node, src/data/invoices/data.ts).

### Rechnungen (Invoices-API)

 - `GET https://api.mollie.com/v2/invoices?limit=250` (höchstens 250 pro
   Seite), neueste zuerst. Die Rechnungen stehen in `_embedded.invoices`,
   die nächste Seite in `_links.next.href` (`null` auf der letzten Seite).
   Filter: `reference`, `year`.
 - Die Invoices-API verlangt ein Organisations-Token (Organization Access
   Token) mit der Berechtigung `invoices.read`, als Bearer-Token. Ein
   API-Schlüssel (`live_…`/`test_…`) genügt nicht.
 - Felder einer Rechnung: `id` ("inv_…"), `reference` (z.B. "2024.10000"),
   `status` (open, paid, overdue), `issuedAt`/`paidAt`/`dueAt`
   (YYYY-MM-DD), `netAmount`/`vatAmount`/`grossAmount`
   (`{"value": "54.45", "currency": "EUR"}`), `lines` mit `period`
   (Leistungsmonat YYYY-MM), `description`, `count`, `vatPercentage`,
   `amount`.
 - `_links.pdf.href` verweist auf `https://www.mollie.com/merchant/download/invoice/<id>/<hash>`,
   also nicht auf api.mollie.com; die Erweiterung braucht dafür eine eigene
   Host-Berechtigung. Der Link enthält einen Hash und wird ohne Token
   abgerufen.

### Auszahlungen (Settlements-API)

 - `GET https://api.mollie.com/v2/settlements?limit=250`, neueste zuerst,
   Seiten wie bei den Rechnungen (`_embedded.settlements`,
   `_links.next.href`). Berechtigung `settlements.read` des
   Organisations-Tokens.
 - Felder: `id` ("stl_…"), `reference` (z.B. "19598148.2612.04"; der erste
   Teil ist die Organisationsnummer), `status` (open, pending, paidout,
   failed), `createdAt`, `settledAt` (ISO 8601 mit Uhrzeit; `null` bei
   offenen und anstehenden Auszahlungen), `amount`
   (`{"value": "677.33", "currency": "EUR"}`), `periods` (Aufstellung pro
   Monat), `_links.invoice`.
 - Einen Link auf ein PDF gibt es nicht. Die Seite in der Mollie-Oberfläche
   ist `https://my.mollie.com/dashboard/org_<organisationsnummer>/reports/settlements/<id>`.
 - Quelle: Node-SDK, src/data/settlements/data.ts.

## easyVerein: Rechnung mit Betrag anlegen

easyVerein zeigt als Betrag einer Rechnung die Summe ihrer Positionen an. Eine
Rechnung, die nur total_price setzt, erscheint mit Betrag 0. Rechnungen mit
Betrag werden daher zusammen mit einer Position angelegt:
`POST /api/v3.0/invoice/create-invoice` mit den Feldern der Rechnung und
`invoice_items: [{title, quantity, unit_price, tax_rate, gross}]` (Antwort 201
mit der Rechnung). tax_rate und gross müssen bei Rechnung und Positionen
übereinstimmen. Quelle: python-easyverein (`create_with_items`).

## easyVerein: Rechnungs- oder Referenznummer suchen

Ob eine Rechnungsnummer schon vorkommt, wird mit
`GET /api/v3.0/invoice?inv_number=<nummer>` geprüft, eine Referenznummer
(Mollie-Auszahlungen) mit `GET /api/v3.0/invoice?ref_number=<nummer>`. Da die API unbekannte
Filter stillschweigend ignoriert, vergleicht die Erweiterung die Nummern der
gelieferten Rechnungen zusätzlich selbst. Dass easyVerein den Filter
`ref_number` unterstützt, ist nicht geprüft; ohne Filter fände der Abgleich
nur Treffer auf der ersten Seite (100 Rechnungen).

## pretix-API

Dokumentation: https://docs.pretix.eu/dev/api/index.html

### Authentifizierung

Das Token wird als Authorization-Header geschickt. Eine Besonderheit ist,
dass statt "Bearer" der Präfix "Token" verwendet wird.

### Organisator

Der Organisator ist fest "FLC" (in Großbuchstaben).

### Event-Kurznamen

In der API tauchen die Event-Kurznamen einfach als "(event)" in
der URL auf.

### Endpunkt `invoices`

`GET /api/v1/organizers/(organizer)/events/(event)/invoices/`

Das pretix-System ist so konfiguriert, dass Rechnungen mit
`T-` anfangen, gefolgt von der Jahreszahl und einer fünfstelligen
Nummer, z.B. "T-2026-00020". Die Rechnungsnummer speichert
pretix im Feld `number`.

Falls bei einer Rechnung `is_cancellation` auf true gesetzt ist,
handelt es sich um eine Rechnungskorrektur, die die korrigierte
Rechnung ergänzt. Die Nummer der korrigierten Rechnung findet sich
in `refers`. Beispielsweise könnte es sich bei einer Rechnungskorrektur
um ein storniertes Ticket handeln. In diesem Fall werden negative
Beträge ausgewiesen, da eine Rückzahlung an den Besteller beschrieben
wird.

Um den Gesamtbetrag einer Rechnung zu ermitteln, müssen die
Rechnungszeilen aufaddiert werden.

Listen liefern höchstens 50 Einträge pro Seite; die nächste Seite steht in
`next`. Nach Datum kann nicht gefiltert werden, aber mit `ordering=-date`
nach Datum absteigend sortiert werden. Weitere Felder: `date`
(Rechnungsdatum), `order` (Bestellnummer), `invoice_to_company`,
`invoice_to_name`, `lines[].description`, `lines[].gross_value`.

`GET .../invoices/(number)/download/` liefert das PDF. Ist es noch nicht
erzeugt, antwortet pretix mit HTTP 409; dann nach einigen Sekunden erneut
anfragen. Bei HTTP 429 (Rate-Limit) ebenfalls warten.

Quelle: pretix-Dokumentation im Repository
https://github.com/pretix/pretix (doc/api/resources/invoices.rst,
doc/api/fundamentals.rst).

## Mollie: Saldo-Transaktionen

`GET https://api.mollie.com/v2/balances/primary/transactions` liefert die
Transaktionen des Hauptsaldos ("primary" ist ein Alias für die Saldo-ID).
Benötigt wird ein Organisations-Token mit der Berechtigung
"balances.read". Parameter: `limit` (höchstens 250) und `from` (ID der
ersten Transaktion der Seite, einschließlich). Die Liste ist neueste
zuerst sortiert; `from` und der Link `_links.next` führen zu älteren
Transaktionen. Einen Such- oder Datumsfilter gibt es nicht.

Felder: `id` (baltr_…), `type` (z.B. "payment", "refund", "chargeback",
"outgoing-transfer", "capture-rolling-reserve-release"), `createdAt`
(UTC), `initialAmount`, `resultAmount`, `deductions`, `deductionDetails`
(u.a. `fees`, `commissions`, `reservations`) und `context`. Bei
"payment" und "refund" enthält `context` u.a. `paymentId` und
`paymentDescription`.

Beispiel (gekürzt):

    {"id": "baltr_WhmDwNYR87FPDbiwBhUXCh", "type": "payment",
     "initialAmount": {"currency": "EUR", "value": "10.00"},
     "resultAmount": {"currency": "EUR", "value": "9.71"},
     "deductionDetails": {"fees": {"currency": "EUR", "value": "-0.02"},
                          "reservations": {"currency": "EUR", "value": "-0.09"}},
     "createdAt": "2022-12-16T11:23:25+00:00",
     "context": {"paymentId": "tr_…", "paymentDescription": "Order FF-PARTY-RCVWZ-P-1"}}

Quelle: https://docs.mollie.com/reference/list-balance-transactions und
https://docs.mollie.com/reference/pagination

## SumUp-Sales-API

Docs:
 - https://developer.sumup.com/resources/sales-api-guide/
 - https://developer.sumup.com/api/sales/list/
 - OpenAPI-Beschreibung: https://github.com/sumup/sumup-openapi
   (Pfade `/v1.0/merchants/{merchant_code}/sales…`)

Basis-URL `https://api.sumup.com`, Anmeldung mit einem API-Schlüssel aus
dem Dashboard (`Authorization: Bearer …`, Berechtigung `sales.read`). Der
Merchant-Code steht im Pfad; ein falscher Code ergibt HTTP 403 oder 404.

 - `GET /v1.0/merchants/{code}/sales?pagination_limit=25`: vollständige
   Verkäufe (`Sale`) mit Zeilen, sortiert nach der neuesten Aktivität,
   ohne Datumsfilter. Weitere Seiten mit `pagination_token` aus der
   Antwort.
 - `POST /v1.0/merchants/{code}/sales/search`: Body mit `start_date`
   (ISO 8601, Verkauf angelegt ab), `payment_statuses` (`PAID` oder
   `CHARGED_BACK`), `sales_channels` (z.B. `POS`, `SOLO`),
   `pagination_limit` (höchstens 25) und `pagination_token`. Liefert nur
   Zusammenfassungen (`id`, `total_amount`, `created_at`, `closed_at`),
   neueste zuerst nach `closed_at`.
 - `GET /v1.0/merchants/{code}/sales/{id}`: ein Verkauf.

Nur abgeschlossene, bezahlte Verkäufe der letzten zwei Jahre. Beträge sind
Ganzzahlen in der kleinsten Einheit gemäß `currency.scale` (bei EUR 2, also
Cent). Rückerstattungen sind eigene Verkäufe mit negativem Betrag.

Wichtige Felder eines `Sale`: `id`, `closed_at`, `price.gross_amount`,
`price.cart_discounts`, `payments[]` (`method`, z.B. `card` oder `cash`;
`type`, z.B. `purchase` oder `unreferenced_refund`), `items[]`. Eine Zeile
(`SaleItem`) hat `id` (innerhalb des Verkaufs), `type` (`CATALOG`,
`CUSTOM`, `FEE`, `DEPOSIT`, `GIFT_CARD`, weitere möglich), `name`,
`quantity` (Dezimalzahl), `price.unit_amount` (ohne Rabatt) und
`price.total_gross_amount_final` (nach Rabatten), sowie `features[]` mit
z.B. `item_id`, `variant_id` und `variant_name` bei Katalogprodukten.
Trinkgeld steckt nur in den Zahlbeträgen; die Gebühren von SumUp sind
nicht enthalten (dafür gibt es `/v1.0/merchants/{code}/payouts`).

## SumUp-Payouts-API

Quelle: offizielle OpenAPI-Beschreibung (https://github.com/sumup/sumup-openapi),
nicht gegen echte Daten geprüft.

- `GET https://api.sumup.com/v1.0/merchants/{merchant_code}/payouts`
  mit `start_date` und `end_date` (Pflicht, YYYY-MM-DD, einschließlich,
  bezogen auf das Auszahlungsdatum), optional `format=json`,
  `limit` (1–9999) und `order` (asc|desc). Keine Seiten.
- Berechtigung des API-Schlüssels: `payouts.read`.
- Antwort: Liste von Einträgen mit `id`, `type` (PAYOUT,
  CHARGE_BACK_DEDUCTION, REFUND_DEDUCTION, DD_RETURN_DEDUCTION,
  BALANCE_DEDUCTION), `amount` und `fee` (Dezimalzahl in der
  Hauptwährungseinheit, also Euro), `date`, `currency`, `status`
  (SUCCESSFUL|FAILED), `reference` und `transaction_code`.
- Laut Beschreibung ist `transaction_code` der Code „des ursprünglichen
  Verkaufs“. Bestätigt: Es gibt einen Eintrag je Verkauf, und alle
  Verkäufe einer Auszahlung haben dieselbe `reference`; die Erweiterung
  fasst Einträge mit gleicher `reference` zu einer Auszahlung zusammen.
- easyVerein verarbeitet mehrere Nummern (durch Leerzeichen getrennt) im
  Feld `ref_number`; eine Längenbegrenzung ist nicht bekannt (bei
  wöchentlichen Auszahlungen höchstens fünf PIDs).
- `reference` enthält den Text aus dem Buchungstext des Girokontos, darin
  die Auszahlungsnummer "PID<ziffern>" (von Leerzeichen umgeben).

