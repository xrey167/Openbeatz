---
"@openbeatz/ticketpay-client": patch
"@openbeatz/get-client": patch
---

Fix silent data loss in the TicketPAY windowed export `iterateAll`: windows that
return a full page or report more rows than received are now split down to
single-page windows, every finished window must deliver exactly the reported
total (otherwise a descriptive error is thrown before any of its rows is
yielded), records are deduplicated by id across window borders, and a single
second that cannot be split is paged under the same count check or reported.
The GET cursor walk now reports a full maximum-size page that cannot advance
instead of ending the export silently.
