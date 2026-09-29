---
"@openbeatz/source-store-loader": minor
"@openbeatz/get-client": patch
---

Add a loader that fills the TicketPAY and GET stores from the live APIs with
allowlisted, HMAC-pseudonymized projections and verifies counts, sums,
foreign-key resolution and TicketPAY-to-GET bridge coverage. Fix GET cursor
pagination: GET returns `next` as a complete URL, and only its `next` token
may be sent back; iterators also skip records GET repeats across pages.
