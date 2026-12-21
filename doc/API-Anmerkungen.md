# Anmerkungen zu den APIs

## easyVerein

Die v3.3-Version der API ist hier dokumentiert:
https://docs.easyverein.com/api/reference/#v30/v30/description/introduction

Das Token muss am "Authorization"-Header als Bearer-Token gesendet werden.

Das Rate-Limit ist zu beachten.

Bei JSON-Requests ist der Content-Type des Bodies auf application/json zu
setzen.

## `invoice`-Endpunkt

Zum Hochladen eines Belegbilds ist wie folgt vorzugehen:
 - Eine neue Rechnung wird als Entwurf erzeugt (is_draft auf true gesetzt),
   jedoch noch ohne Belegbild. Der HTTP-Response hat Status 201.
   Im Response-Body (JSON) findet sich die ID der Rechnung (Feld "id").
 - Ein PATCH-Request für die Rechnung wird gesendet (nach
   /api/v3.0/invoice/<id>). Der Body dieses Requests enthält das Belegbild.
   Die Kodierung ist multipart/form-data. Es muss auch ein Content-Disposition-
   Header geschickt werden (mit dem Dateinamen).
 - Falls gewünscht, kann der Entwurfsmodus nun gelöscht werden. Hierzu einen
   weiteren PATCH-Request senden, diesmal als JSON-Request, und is_draft
   auf false setzen.

