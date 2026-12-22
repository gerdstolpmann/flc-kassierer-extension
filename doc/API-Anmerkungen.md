# Anmerkungen zu den APIs

## easyVerein

Die v3.0-Version der API ist hier dokumentiert:
https://docs.easyverein.com/api/reference/#v30/v30/description/introduction

Das Token muss am "Authorization"-Header als Bearer-Token gesendet werden.

Das Rate-Limit ist zu beachten.

Bei JSON-Requests ist der Content-Type des Bodies auf application/json zu
setzen.

## `invoice`-Endpunkt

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
 - Aufzählungswerte werden klein geschrieben, z.B. "kind": "expense";
   "Expense" wird mit HTTP 400 abgelehnt.
 - Das Formularfeld "path" und der Content-Disposition-Header stammen aus
   der Python-Bibliothek python-easyverein
   (https://github.com/waza-ari/python-easyverein).

## Mollie-API

Die API ist hier dokumentiert: https://docs.mollie.com/reference/
