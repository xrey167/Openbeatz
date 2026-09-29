---
"@openbeatz/ticketpay-client": patch
---

`iterateAll` no longer loops forever when `minWindowMs` is 0, negative or not
finite: windows are whole seconds, so the option is raised to a floor of one
second.
