# Spezifikation: SSO-loses Kunden-Matching (Multi-Matching) für Open Beatz

Status: final synthesis. Base: Design A (deterministic tiered HMAC identity layer). Grafted from Design C: the conservative auto set, the holder e-mail suppression, the bridge/no-weak-chain guard, the per-event DOB sentinel detector, a restricted schema for low-entropy material, and a decision log that stores domains only. Grafted from Design B: no double counting of GET copies, near-miss reporting, and the check of the SSO pipeline gap.
Target: `packages/identity-resolution` (about 600 lines of TypeScript: normalizers, keys, rules, clustering, mapping) plus `packages/openbeatz-store/migrations/0006_identity_resolution.sql`.

---

## 1. Rollen und Ziel

**Ziel.** The spec gives one consistent customer view: `ob_customer` → TicketPAY orders and articles (buyer role) → TicketPAY tickets (holder) → GET ticket → chip (tag assignment) → GET transactions and payments. It is built without SSO. In OB26, 0 of 29,710 orders carry `sso_user_id`, and the 8 earlier TicketPAY events have no SSO at all.

**Principles (binding).**

1. **The object chain stays structural and exact. Person matching never decides it again.** The chain runs order ← ticket (`shop_order_id`, relation `order`) → GET ticket (`ob_source_bridge`, `barcode_hmac` + `external_ticket_id_hmac`) → tag assignment (`ticketId`/`externalTicketId`) → `tagSession` → transactions. Identity only decides which _observations_ belong to the same natural person.
2. **Tiers.** There are three link tiers:
   - `source_verified`: SSO only, see §6.
   - `manual_verified`: reviewer or SSO claim, with an evidence reference.
   - `rule_verified`: new. It is exact equality on composite HMAC keys after normalization, and its evidence must point to a stored member/edge row.

   `rule_verified` **never** satisfies a `source_verified` posting and is **never** upgraded to `source_verified`, not even after an SSO attach.

3. **No silent fuzzy joins.** Auto decisions use only exact equality of composite keys. Phonetic, nickname, typo, swap and initial signals are review-blocking keys only. The README principle is amended to: "no fuzzy matching; rule_verified = exact multi-attribute equality with a stored decision".
4. **No raw PII in any store table.** The HMAC construction is the same as in `pseudonym.ts`, but uses a **separate identity secret** (`OPENBEATZ_IDENTITY_HMAC_SECRET`, at least 32 characters). The normalizer version is part of the domain.

**Rollen** (`role`). There is exactly one observation per `(tenant, source_record, role)`.

| role          | Source resource                       | Created when                                                                                                                                                                  |
| ------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `buyer`       | `ticketpay:shop_orders`               | always (mail is always present)                                                                                                                                               |
| `holder`      | `ticketpay:tickets`                   | only if `isPersonalizedHolder(ticket, order)` (§2.9)                                                                                                                          |
| `get_holder`  | `get:tickets`                         | only if `sourceName` does **not** match `^TicketpayNewApi_` (box office, guest list). GET tickets pushed by TicketPAY do not create an observation: they are copies (see R1). |
| `chip_user`   | `get:tag_assignments`                 | always if at least one valid name or e-mail value is present                                                                                                                  |
| `sso_account` | `sso:users` (new source system `sso`) | on SSO login or account sync                                                                                                                                                  |

Buyer ≠ holder. The order relation is never a person identity. Only rule R2 (same order, full name equal) links buyer and holder.

---

## 2. Normalisierung (exact algorithms, `NORMALIZER_VERSION = 1`)

All functions are pure. They return `string | null` (`null` means missing: no key, only a quality flag).

### 2.1 `normText(s)`

1. If `s` is not a string, return `null`.
2. `s.normalize('NFKC')`.
3. Remove control and zero-width characters: `/[\u0000-\u001F\u007F\u200B-\u200D\u2060\uFEFF]/g`.
4. `trim`, then collapse `\s+` to `' '`.
5. `toLocaleLowerCase('de-DE')`.
6. Placeholder set, compared after step 5: `'' '-' '.' 'x' 'xx' 'xxx' 'n/a' 'na' 'null' 'none' 'keine' 'unbekannt' 'test' 'asdf'`. A value in this set returns `null`.

### 2.2 `foldGerman(s)` (names, street, city)

1. Replace `ä→ae ö→oe ü→ue ß→ss ẞ→ss`. Recompose to NFC **first**, so that the input `u+U+0308` is also caught.
2. `normalize('NFD')`, then remove `/\p{M}/gu`.
3. Special map: `ł→l đ→d ø→o æ→ae œ→oe þ→th`.

### 2.3 Names: `normName(given, family)` returns `{givenStrict, givenPrimary, familyStrict, familyCore}`

1. Apply `normText` to both fields. Missing on either side returns `null` for the whole name (no name keys).
2. Remove title tokens (whole token, a trailing `.` is optional): `herr frau hr fr dr prof dipl ing dipl.-ing med mag mr mrs ms`.
3. `foldGerman`.
4. Separators `[-‐‑–—'’`´.]`become`' '`. Remove every other character that is not `[a-z ]`, including digits. Collapse spaces.
5. `givenStrict` = tokens joined with a space (`'anna lena'`). `givenPrimary` = first token (`'anna'`). `familyStrict` = all tokens, particles kept (`'von der heide'`). `familyCore` = without particles `von van de der den zu zur vom di da le la`. It is used for review only.
6. Name placeholders: `max mustermann`, `erika mustermann`, `familyStrict.length < 2`, or `givenPrimary === familyStrict`. These set `name_placeholder` and produce no name keys.
7. Review only: `koelnerPhonetik(familyCore)`.

### 2.4 E-mail: `normEmail(s)` returns `{exact, canonical, flags}`

1. Apply `normText`. Strip a leading `mailto:`, surrounding `<>`, `"` and `'`, and trailing `.,;`. If the value contains `[;, ]`, take the first part.
2. Validate with `^[^@\s]+@[^@\s]+\.[a-z]{2,}$`, and require that the domain contains no `..`. On failure: flag `email_invalid`, return `null`. This applies above all to free text from GET.
3. Convert the domain to punycode with `domainToASCII` (`node:url`). `exact` = `local@domain`.
4. Aliases: `googlemail.com→gmail.com`; `me.com` and `mac.com` → `icloud.com`.
5. `gmail.com`: remove all `.` in the local part and remove `+…`. `outlook.*`, `hotmail.*`, `live.*`, `icloud.com`, `posteo.de`, `mailbox.org`, `proton.me`, `protonmail.*`: remove `+…` only. Leave every other domain unchanged (gmx, web.de, t-online, freenet, unknown). `gmx.de` ≠ `gmx.net`.
6. Role and placeholder local parts `info kontakt office mail tickets ticket buchhaltung noreply no-reply admin service`, festival domains (configured) and disposable domains (configured list) set flag `email_role` and produce no match keys.
7. Typo domain map (`gmial.com gmail.de gmx.dee web.dd t-onlien.de wed.de …`): produces only the review key `person-email-typo:v1`, built over the corrected address. Never a canonical key.

### 2.5 Birth date: `normDob(s, eventStartDate, ticketAge?)` returns `{dob, flags}`

1. Accepted formats: `D.M.YYYY` / `DD.MM.YYYY`, `YYYY-MM-DD`, `DD/MM/YYYY`, `DD-MM-YYYY`, and ISO datetime. **No** two-digit years (they give `null` plus `dob_unparsed`).
2. ISO datetime: with no time or 00:00 local, take the date as written. With an offset or `Z`, convert to `Europe/Berlin` first (`Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin'})`). Example: `1999-12-04T23:00:00Z` becomes `1999-12-05`.
3. Validate as a real calendar date (round trip through `Date.UTC`). Output `YYYY-MM-DD`.
4. Plausibility: the age at `eventStartDate` must be between 14 and 99, else `dob_implausible` and `null`.
5. Fixed sentinel list: `1900-01-01 1901-01-01 1970-01-01 1980-01-01 1990-01-01 2000-01-01`, the event start date, and the import date. These give `dob_sentinel` and `null`.
6. Data-driven sentinel: a DOB carried by at least 1% of the observations of one event (and at least 20 observations) becomes `dob_sentinel`. This is computed in the run before the keys.
7. TicketPAY ticket: if `|computedAge − age| > 1`, set `dob_suspect`. The DOB is then excluded from **all** keys.

### 2.6 Phone: `normPhone(s, countryIso2)` returns `{e164, type}` (`libphonenumber-js/max`)

1. Keep `[0-9+]`. `+49(0)` / `+490` becomes `+49`. A leading `00` becomes `+`.
2. A leading `0` without `+` is national, with default region = `countryIso2 ?? 'DE'`. A bare `49` followed by 10–11 digits is tried as `+49…`.
3. `parsePhoneNumber(…, region)`. If `!isValid()`, return `null` with flag `phone_invalid`.
4. Placeholders: all digits the same, `0123456789`/`123456789` sequences, fewer than 6 national digits, or the configured hotline list. These give `null`.
5. `type = getType()`. Only `MOBILE` is used in auto rules. `FIXED_LINE` and anything else feed review only.

### 2.7 Country, postcode, address

1. `normCountry`: `deutschland germany de d deu brd` → `DE`; `österreich oesterreich austria at aut` → `AT`; `schweiz switzerland ch che` → `CH`; other valid ISO2 values are kept. Empty with a 5-digit zip → `DE`. Anything else → `null`.
2. `normZip(zip, country)`: keep digits for DE/AT/CH. DE: 4 digits are padded with a leading `0` (`1067`→`01067`), and the result must match `^\d{5}$`. AT/CH: `^\d{4}$`. Others: uppercase with spaces removed. The key component is `${country}|${zip}`.
3. `normStreet`: `foldGerman`. Then `straße|strasse|str.|str` → `str`, `platz|pl.` → `pl`. House number with `/(\d+)\s*([a-z])?(?:\s*[-\/]\s*\d+[a-z]?)?\s*$/`, giving `12a`. Remove the remaining punctuation and spaces. The address component is `${country}|${zip}|${street}|${houseNo}` and exists only if all four parts are valid.
4. City: plausibility only (the zip/city check). It is **never** a key.

### 2.8 Not keys, ever

`customer_ip`, `company_name` (a non-empty value only sets the flag `organization`), GET `companyName`, `gender` (free text, not used even as a guard), `age` (only for the DOB check), `matching_id`/`matching_required`, `created_iso` (ordering only), barcodes and ticket ids (structural), and amount, product or date.

### 2.9 `isPersonalizedHolder(ticket, order)` (inherited-holder guard)

```
personalized = ticket.personalize === true
   && PERSONALIZED_STATUSES.has(ticket.personalize_status)      // set to be confirmed in the live dry run (§7.2 Q1)
inherited = normEmail(ticket.mail).exact === normEmail(order.mail).exact
   && eqName(ticket, order) && eqDob(ticket.birthday, order.birthday)
   && normZip(ticket.zip) === normZip(order.zip)
return personalized && !(inherited && ticket.personalize !== true)
```

- Non-personalized ticket: no holder observation. The holder stays unknown and is reached only through the order relation.
- Personalized ticket that is identical to the buyer: it gets a holder observation (self-purchase), and R2 links it to the buyer.
- **Holder e-mail suppression:** if the holder's `email.canonical` equals the order e-mail but the holder's `(givenPrimary, familyStrict)` differs from the buyer's, the holder observation gets **no** e-mail-based keys. It gets flag `email_is_buyers`. This stops the group buyer's mail from pulling group members into one customer.

### 2.10 HMAC

```ts
identityHmac(domain, parts: string[]) =
  createHmac('sha256', IDENTITY_SECRET)
    .update(`${tenantKey}\u0000${domain}\u0000${parts.join('\u001f')}`).digest('hex')
```

- `domain` always carries the version, for example `person-email-name:v1`.
- A key exists only if **every** part is present and has no blocking flag.
- New type `IdentityDomain` (a separate union, **not** the `PseudonymDomain` of the source secret).

---

## 3. Match-Regeln

Priority = processing order (lower number first). "Key not shared" and similar conditions come from `ob_identity_key_stat` (§4.1). A rule applies only to keys that exist, meaning all their parts are present and valid.

| id                  | Fields / key domain                                                                                                                                                              | Role scope                                          | Outcome                                                                                                                                                                                 | Why                                                                                                                                                                                                 |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R0_SSO              | `sso-user:v1` (order `sso_user_id`, SSO subject)                                                                                                                                 | buyer, sso_account                                  | **auto_link** (tier `source_verified` on the `sso:users` record, §6)                                                                                                                    | An authenticated identifier is ground truth                                                                                                                                                         |
| R1_TICKET_COPY      | `ob_source_bridge` TicketPAY ticket ↔ GET ticket                                                                                                                                 | holder ↔ GET ticket                                 | **structural, no edge**                                                                                                                                                                 | A GET copy of TicketPAY data does not create an observation. It is compared only for drift: a differing GET name or e-mail sets flag `get_drift` on the holder, and it is never counted as evidence |
| R2_SAME_ORDER_SELF  | same `shop_order_id` AND `person-email-name:v1` equal AND DOB not in conflict                                                                                                    | buyer ↔ holder of the **same** order                | **auto_link**                                                                                                                                                                           | Personalized to oneself. The scope is one order, so a family mail cannot spread                                                                                                                     |
| R7_CHIP_SAME_TICKET | tag assignment on a bridged ticket; `givenPrimary+familyStrict` equal to the holder (or to the buyer if no holder observation exists); DOB equal or missing on one side          | chip_user ↔ holder/buyer of the same ticket         | **auto_link**                                                                                                                                                                           | The ticket is exact context, so name equality is enough. If the names differ: flag `chip_transfer_suspect`, and the chip user becomes its own observation (review only through R3/R4)               |
| R4_EMAIL_GIVEN_DOB  | `person-email-given-dob:v1` = email.canonical ∥ givenPrimary ∥ dob                                                                                                               | buyer, holder, get_holder, chip_user; across events | **auto_link** (never if `email_role`)                                                                                                                                                   | Two independent strong attributes plus the given name. Covers surname changes. Twins fail it because their given names differ                                                                       |
| R3_EMAIL_FULLNAME   | `person-email-name:v1` = email.canonical ∥ givenPrimary ∥ familyStrict                                                                                                           | buyer, holder, get_holder; chip_user → **review**   | **auto_link** only if the e-mail key is `!shared` and not `organization`; otherwise **review**                                                                                          | The many buyers without a DOB. The shared-mail and Jr./Sr. risk is contained by the stats and the R3 bridge limit (§4.3 G8)                                                                         |
| R5_NAME_DOB_MOBILE  | `person-name-dob-mobile:v1` = givenPrimary ∥ familyStrict ∥ dob ∥ e164 (MOBILE)                                                                                                  | buyer, holder; across years                         | **auto_link** only if the phone key is `!shared` (≤1 distinct given AND ≤1 distinct family)                                                                                             | The mail-change bridge, with three independent attributes including a personal mobile                                                                                                               |
| R6_NAME_DOB_ZIP     | `person-name-dob-zip:v1` = givenPrimary ∥ familyStrict ∥ dob ∥ country\|zip                                                                                                      | buyer, holder; across years                         | **review** (flag `R6_PROMOTABLE`). It becomes auto only via config `rules.R6.auto=true` after an audit showing ≥99.5% precision (§7.4). In the dry run it is evaluated as "shadow auto" | The main mail-change bridge. Common names in one zip area are plausible, so it is not auto before measurement                                                                                       |
| R8_NAME_MOBILE      | `person-name-mobile:v1` (without DOB)                                                                                                                                            | buyer, holder                                       | **review**                                                                                                                                                                              | Parents enter their own number for their children. Unmeasured                                                                                                                                       |
| R9_NAME_CHANGE      | `person-email-given:v1` equal, familyStrict different, DOB missing                                                                                                               | buyer, holder                                       | **review**                                                                                                                                                                              | Marriage, or a sibling. Never auto                                                                                                                                                                  |
| R10_NAME_ADDRESS    | `person-name-address:v1` (without DOB)                                                                                                                                           | buyer, holder                                       | **review**                                                                                                                                                                              | A father and son with the same name in one household                                                                                                                                                |
| R11_NAME_DOB        | `person-name-dob:v1` only                                                                                                                                                        | all                                                 | **review, low priority**. Created only if the key hits ≤2 clusters; otherwise no candidate                                                                                              | Common name plus DOB collisions at festival scale                                                                                                                                                   |
| R12_VARIANTS        | `person-phonetic-dob:v1` (Kölner(familyCore) ∥ givenPrimary ∥ dob), `person-email-typo:v1`, `person-name-swapped-dob:v1`                                                         | all                                                 | **review**                                                                                                                                                                              | Suggestions only. Silent fuzzy joins are forbidden                                                                                                                                                  |
| R13_INHERITED       | non-personalized ticket with buyer data                                                                                                                                          | holder                                              | **never** (no observation, §2.9)                                                                                                                                                        | Otherwise a whole group collapses into the buyer                                                                                                                                                    |
| R14_SHARED_EMAIL    | `person-email:v1` equal, full name different                                                                                                                                     | buyer, holder                                       | **never** (no edge; counted in the stats)                                                                                                                                               | Family or group mail                                                                                                                                                                                |
| R15_FORBIDDEN       | e-mail alone, name alone, name+city, name+zip without DOB, phone alone, landline, address alone, IP, company, gender, age, `matching_id`, amount, date or product, e-mail domain | all                                                 | **never** (no key or no candidate)                                                                                                                                                      | Too weak or shared                                                                                                                                                                                  |

Evaluation per candidate pair: all rules are evaluated, and the edge carries the **lowest** rule id with outcome `auto_link`. If there is none, it carries the lowest with `review`. Blocking is done only by a hash join on `(key_domain, key_hmac)`. Keys whose block holds more than 50 observations (hot keys) are not expanded, and they are logged.

---

## 4. Clustering und Konfliktguards

### 4.1 Key stats (step 2 of the run, strictly **before** any edge)

For each `(domain, key_hmac)` of `person-email:v1` and `person-phone:v1`, count across all events of the tenant:

- `observation_count`
- `distinct_given` = count of distinct `person-email-given:v1` or `person-phone-given:v1`
- `distinct_family` = count of distinct `person-email-name:v1` / `person-phone-name:v1`, divided by the given count
- `distinct_dob` = count of distinct `person-email-dob:v1`
- `distinct_event`

Flags:

- `shared` = `distinct_given ≥ 2 OR distinct_dob ≥ 2 OR distinct_family ≥ 2`
- `group` = `distinct_given ≥ 3`, or the buyer has more than 10 tickets in one order
- `hot` = `observation_count > 50`

Effects:

- `shared` or `group` disables R3-auto (it becomes review) and R5-auto (review).
- `group` also removes the key from every review rule except R4, where given name plus DOB discriminate.

### 4.2 Deterministic run (full rebuild)

1. Extract observations and keys (in the loader, from API data held in memory).
2. Compute the key stats and the per-event DOB sentinels. The sentinels mark keys as invalid; the keys are then recomputed.
3. Generate candidate pairs and edges (§3). Edges are append-only: a new run supersedes the previous edge only if the decision changed.
4. **Seeds**: union all `R0` edges and all review edges with `review_status='accepted'`. Guards apply here too, but manual decisions win: a guard conflict on a manual accept is an error, and the run stops for that cluster pair.
5. **Phase 1 (context)**: union `R2`, then `R7`, with guards.
6. **Phase 2 (cross-event)**: union the auto edges in the fixed order `(rule priority R4 < R3 < R5 < R6*, key_hmac ASC, a_obs_row_id ASC, b_obs_row_id ASC)`. The result is independent of input order.
7. Before **every** union of `A = find(a)` and `B = find(b)` with `A ≠ B`, check guards G1–G8 on `A ∪ B`, using incrementally maintained cluster summaries. On the first failure the edge becomes `decision='guard_blocked'` with a `guard_reason`, and a review item is created. No union happens.
8. Diff against the previous generation, then customer mapping (§5.7) and the merge log.

### 4.3 Guards (exact conditions on `A ∪ B`)

Cluster summary = sets of: `dob` (guard key `g-dob:v1`), `givenPrimary` (`g-given:v1`), `sso`, `admission` = map `event_row_id → Set(barcode_hmac)`, `emailKeys`, `zipKeys`, `mobileKeys`, `size`, `cannotLink` = observation ids.

| Guard                        | Condition that blocks                                                                                                                                                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1 single-DOB                | `                                                                                                                                                                                                                             | dob(A∪B)          | > 1` (missing DOBs do not count)                                                                                                                                                                   |
| G2 single-given (twin guard) | `                                                                                                                                                                                                                             | givenPrimary(A∪B) | > 1`                                                                                                                                                                                               |
| G3 single-SSO                | `                                                                                                                                                                                                                             | sso(A∪B)          | > 1`. Also writes a cannot-link between the two SSO anchors (`reason='sso_conflict'`)                                                                                                              |
| G4 cannot-link               | any pair `(x∈A, y∈B)` in `ob_identity_cannot_link` (checked across the whole cluster, not only at the edge endpoints)                                                                                                         |
| G5 event concurrency         | for any event: `                                                                                                                                                                                                              | admission[event]  | > 1`, meaning two different **admission** tickets (`ob_item.item_kind='admission'`) of holder or chip_user observations were both checked in or chipped. Several orders by the same buyer are fine |
| G6 size caps                 | `size(A∪B) > 20` OR `                                                                                                                                                                                                         | emailKeys         | > 6`OR`                                                                                                                                                                                            | zipKeys | > 3`OR` | mobileKeys | > 2` |
| G7 big bridge                | `size(A) ≥ 5 AND size(B) ≥ 5`                                                                                                                                                                                                 |
| G8 weak chain (R3 limit)     | edge rule = R3, `size(A) ≥ 2 AND size(B) ≥ 2`, and not (`dob(A)` and `dob(B)` both non-empty and equal). An e-mail+name hit without DOB may only attach a single observation, never join two histories (no weak transitivity) |
| G9 organization              | an observation with flag `organization` or `email_role` is joined only via R0 or a manual decision. Otherwise the link is `customer_kind='organization'` as a singleton                                                       |
| G10 quality                  | handled in the key layer: `dob_suspect`, `dob_sentinel`, `email_invalid`, `email_role`, `phone_invalid`, `name_placeholder` mean the attribute does not exist for any rule                                                    |

Merged guards are **not** checked against `gender`, so free-text gender cannot cause a false split.

Manual decisions always win over rules. A wrong merge is corrected **only** by a cannot-link plus a rebuild, never by an ad-hoc UPDATE.

---

## 5. Datenmodell (migration `0006_identity_resolution.sql`)

Conventions as in 0000–0005:

- `row_id uuid DEFAULT gen_random_uuid()`, `tenant_key text NOT NULL`, `UNIQUE(tenant_key,row_id)`, composite tenant FKs `(tenant_key, x_row_id) → (tenant_key,row_id)`.
- `ENABLE` + `FORCE ROW LEVEL SECURITY`, policy `tenant_isolation` on `current_setting('app.tenant_key', true)`.
- `mapping_version int DEFAULT 1`. HMAC columns carry `CHECK (x ~ '^[a-f0-9]{64}$')`.

**New schema `openbeatz_identity`.** Reader roles get **no** grants. Only the matcher/writer role is granted. Readers see only the views in §5.9.

### 5.1 `openbeatz_identity.ob_identity_observation`

- Columns:
  - `source_record_row_id` FK `ob_source_record`
  - `source_observation_row_id` FK `ob_source_observation` (the revision the keys were built from)
  - `role` CHECK IN (`'buyer','holder','get_holder','chip_user','sso_account'`)
  - `event_row_id` FK `ob_event` NULL
  - `admission_barcode_hmac` NULL (the existing `ticket-barcode` HMAC, for G5)
  - `admitted boolean NOT NULL DEFAULT false`
  - `parent_observation_row_id` NULL (holder → buyer of the order; chip_user → holder)
  - `observed_at timestamptz NOT NULL`
  - `normalizer_version int NOT NULL`
  - `quality_flags text[] NOT NULL DEFAULT '{}'` CHECK `<@ ARRAY['email_invalid','email_role','email_is_buyers','dob_suspect','dob_sentinel','dob_implausible','dob_unparsed','phone_invalid','name_placeholder','organization','personalized','get_drift','chip_transfer_suspect']`
  - `phone_type` CHECK IN (`'mobile','fixed_line','other'`) NULL
  - `status` CHECK IN (`'active','superseded','erased'`), `superseded_at`
- Partial unique index `(tenant_key, source_record_row_id, role) WHERE status='active'`.
- Trigger: the role must match `ob_source_record.source_resource`:
  - buyer ← `ticketpay:shop_orders`
  - holder ← `ticketpay:tickets`
  - get_holder ← `get:tickets`
  - chip_user ← `get:tag_assignments`
  - sso_account ← `sso:users`

### 5.2 `openbeatz_identity.ob_identity_key`

- Columns: `observation_row_id` FK, `key_domain`, `key_hmac`, `key_use` CHECK IN (`'auto','review','stat','guard'`), `normalizer_version`.
- PK `(tenant_key, observation_row_id, key_domain)`. Index `(tenant_key, key_domain, key_hmac)`.
- `key_domain` CHECK IN:
  - auto: `sso-user:v1`, `person-email-name:v1`, `person-email-given-dob:v1`, `person-name-dob-mobile:v1`, `person-name-dob-zip:v1`
  - review: `person-name-mobile:v1`, `person-name-address:v1`, `person-name-dob:v1`, `person-phonetic-dob:v1`, `person-email-typo:v1`, `person-name-swapped-dob:v1`
  - stat: `person-email:v1`, `person-phone:v1`, `person-email-given:v1`, `person-email-dob:v1`, `person-phone-given:v1`, `person-phone-name:v1`
  - guard (low-entropy, restricted schema only): `g-dob:v1`, `g-given:v1`

  There are **no** single-field keys for zip, gender, initial or family name.

### 5.3 `openbeatz_identity.ob_identity_key_stat` (rewritten per run)

- Columns: `key_domain`, `key_hmac`, `observation_count`, `distinct_given`, `distinct_family`, `distinct_dob`, `distinct_event`, `shared bool`, `group_flag bool`, `hot bool`, `computed_in_run_row_id` FK `openbeatz_sync.ob_import_run`.
- PK `(tenant_key, key_domain, key_hmac)`.

### 5.4 `openbeatz_identity.ob_identity_edge` (append-only decision log)

- Columns:
  - `a_observation_row_id`, `b_observation_row_id`, CHECK `a < b`
  - `rule_id` CHECK IN (`'R0_SSO','R2_SAME_ORDER_SELF','R7_CHIP_SAME_TICKET','R4_EMAIL_GIVEN_DOB','R3_EMAIL_FULLNAME','R5_NAME_DOB_MOBILE','R6_NAME_DOB_ZIP','R8_NAME_MOBILE','R9_NAME_CHANGE','R10_NAME_ADDRESS','R11_NAME_DOB','R12_VARIANTS','MANUAL'`)
  - `rule_version int`
  - `matched_key_domains text[]` (domains, never values)
  - `decision` CHECK IN (`'auto_link','review','guard_blocked'`), `guard_reason` (NOT NULL iff `guard_blocked`)
  - `review_status` CHECK IN (`'pending','accepted','rejected'`) NULL (NOT NULL iff decision ≠ `auto_link`)
  - `review_priority int`
  - `reviewed_by`, `reviewed_at`, `evidence_reference` (NOT NULL iff review_status IN (`accepted`,`rejected`))
  - `created_in_run_row_id`, `status` (`active`/`superseded`), `superseded_at`
- Partial unique index `(tenant_key, a, b, rule_id) WHERE status='active'`.
- Trigger: forbids UPDATE except `status/superseded_at` and the review columns (pending → accepted/rejected, exactly once). Forbids DELETE.

### 5.5 `openbeatz_identity.ob_identity_cannot_link`

- Columns: `a_observation_row_id < b_observation_row_id`, `reason` CHECK IN (`'review_rejected','sso_conflict','customer_request','event_concurrency'`), `evidence_reference NOT NULL`, `created_by`, `created_at`.
- UNIQUE `(tenant_key, a, b)`.

### 5.6 `openbeatz_identity.ob_identity_cluster` / `ob_identity_cluster_member`

- Cluster: `generation int`, `customer_row_id` FK `ob_customer`, `verification` CHECK IN (`'rule_verified','manual_verified','sso_verified'`), `anchor_observation_row_id`, `member_count`, `created_in_run_row_id`, `retired_in_run_row_id` NULL.
- Member: `cluster_row_id`, `observation_row_id`, `joined_via_edge_row_id` NULL (seed), `generation`, `status` (`active`/`superseded`).
- Partial unique `(tenant_key, observation_row_id) WHERE status='active'`.

### 5.7 Changes to existing objects

- **`openbeatz.ob_customer`**:
  - `status` CHECK becomes `('active','inactive','archived','merged')`.
  - New column `merged_into_row_id uuid` (tenant FK to itself), `CHECK ((status='merged') = (merged_into_row_id IS NOT NULL))`.
  - `display_name` stays non-PII (`'Kunde <customer_no>'`).
- **Customer mapping per cluster:**
  - Collect the customers of the members' currently active links.
  - 0 customers: create a new one.
  - 1 customer: keep it.
  - More than 1: survivor = the one holding SSO, otherwise the lowest `customer_no`. The others get `status='merged'`.
  - Split: the part holding the SSO anchor (otherwise the most members, then the oldest `observed_at`) keeps the old customer, and the rest get new customers.
  - Postings are **not** re-pointed. Analytics resolve through the `merged_into_row_id` chain (`v_openbeatz_customer_resolved`), so nothing is double-counted.
- **`openbeatz_link.ob_customer_source_link`**:
  - `link_method` CHECK becomes `('source_verified','manual_verified','rule_verified')`.
  - New columns `identity_member_row_id uuid NULL`, `identity_role text NULL`.
  - `CHECK (link_method <> 'rule_verified' OR (identity_member_row_id IS NOT NULL AND evidence_reference ~ '^identity-member:[0-9a-f-]{36}$'))`.
  - Trigger: the member row exists, is active, and its cluster's `customer_row_id` = `NEW.customer_row_id`.
  - The existing unique-active-link-per-source-record rule stays, so one order sits in only one customer.
- **Resource trigger** (0001 `validate_*_source_link_resource`): `source_verified` customer links are also allowed for `sso:users`, and for `ticketpay:shop_orders` **only if** an active buyer observation with a key `sso-user:v1` exists. `rule_verified` is allowed for the five observation resources.
- **`ob_posting_line.relation_resolution`** CHECK and the 0001 CHECK `relation_resolution IN (...)` gain `'rule_verified'`.
- **`has_master_link` / `has_bridged_master_link`**: new branch
  `($3='rule_verified' AND link.link_method IN ('rule_verified','manual_verified','source_verified') AND relation.relation_method IN ('source_verified','manual_verified'))`, direct link analogously.
  The `source_verified` branch stays **unchanged** (strict).
- **`is_known_source_resource`**: new `WHEN 'sso' THEN resource_value = 'sso:users'`.
- **`openbeatz.ob_customer_identity`** (planned 50011):
  - Columns: `customer_row_id`, `identity_type` CHECK IN (`'sso_user'`), `identity_hmac`, `verified_by` CHECK IN (`'sso_login','sso_order'`), `first_seen_at`, `last_seen_at`, `status`.
  - Partial unique `(tenant_key, identity_hmac) WHERE status='active'` and `(tenant_key, customer_row_id) WHERE status='active'`.
  - Deliberately no e-mail, name or DOB identities.

### 5.8 `openbeatz_identity.ob_customer_merge_log`

- Columns: `run_row_id`, `kind` CHECK IN (`'merge','split','sso_attach','sso_split','erase'`), `surviving_customer_row_id`, `other_customer_row_id`, `cause_edge_row_id` NULL, `cannot_link_row_id` NULL, `from_generation`, `to_generation`, `occurred_at`.
- Append-only.

### 5.9 Views (reader, `security_invoker=false`)

- `v_openbeatz_identity_review_queue`: `edge row_id`, `rule_id`, `matched_key_domains`, `guard_reason`, `priority`, the roles and events of both sides, and the quality flags. **No PII, no HMACs.** The masked side-by-side evidence (`privacy.ts createMasker(true)`) is rendered only in the internal review tool from live API data.
- `v_openbeatz_customer_identity`: customer, `identity_confidence` (`sso_verified > manual_verified > rule_verified`), member counts per role, and the method mix.
- `v_openbeatz_customer_journey`: customer → TicketPAY order/article → ticket → GET ticket → chip session → transactions, with `link_method` per hop.
- `v_openbeatz_identity_quality`: fill rates, `shared` rate, clusters that break G1/G5 (must be 0), review backlog per rule.

---

## 6. SSO-Backfill

0. **Pipeline check first.** Check whether the TicketPAY checkout writes `sso_user_id` for logged-in buyers at all (0 of 29,710 may be a pipeline gap). Record it in the dry-run report as Q3.
1. **Order with `sso_user_id`**: the buyer observation gets `sso-user:v1`.
   - First sighting: create an `sso:users` source record plus an `sso_account` observation plus `ob_customer_identity(sso_user, 'sso_order')`.
   - The order and the `sso:users` record get **`source_verified`** customer links. All later orders with the same SSO id join that customer without further attributes.
2. **SSO login (sub, email + email_verified, optional given/family/birthdate)** creates an `sso_account` observation. It uses the same normalizers. The e-mail is used **only** if `email_verified=true`.
   - Candidate clusters: those that share `person-email-name:v1` or `person-email-given-dob:v1` with the observation.
   - **Exactly one** candidate, guards G1–G4 green, no other SSO id: attach. The cluster becomes `verification='sso_verified'`. Write merge log `sso_attach`.
   - **Important:** the existing `rule_verified` links of the members stay `rule_verified`. **No upgrade**, because SSO proves control of the current mail, not ownership of old orders.
   - **0 candidates**: new customer.
   - **More than 1 candidate, a shared mail, or only review hits**: no auto attach. Instead run the claim flow: the account area shows masked candidates (event, year, masked order number, ticket count, `m***@gmail.com`). Proof of possession is a one-time link to the historic order mail, or order number + postcode. A confirmed claim becomes `MANUAL` edge accepted with `evidence_reference='sso-claim:<id>'` and member links `manual_verified`. A denied claim writes a cannot-link (`customer_request`).
3. **Contradiction** (a verified DOB or given name contradicts members, or a second SSO id): write cannot-links (`sso_conflict`), rebuild, and log `sso_split` in the merge log.
4. **Calibration.** Per rule and `rule_version` on SSO-verified clusters:
   - precision = 1 − (auto edges between observations that later belong to different SSO ids, or were split in step 3) / auto edges
   - recall = SSO pairs connected by rules / all SSO-confirmed pairs

   Below 99.5%, the rule is demoted to review and `rule_version` is bumped. R6 is promoted only through §7.4 or through this measurement.

---

## 7. Validierung auf echten Daten

### 7.1 Procedure

Shadow run over the live APIs (all 8 TicketPAY events plus OB26, GET projects including tag assignments and ticket validations), written into a **scratch tenant**. The report is masked (privacy.ts).

### 7.2 Open questions the dry run must answer (before holder keys are enabled)

- Q1: value distribution of `personalize` / `personalize_status`, and the share of "ticket fields == order fields" per status. This confirms `PERSONALIZED_STATUSES`.
- Q2: format of GET `dateOfBirth` (date vs instant).
- Q3: SSO fill rate of `sso_user_id` per event, and a spot check of a known logged-in purchase.

### 7.3 Metrics to report (per event and total)

- **Fill and validity rates** per field and role: mail (expected ≈100%), birthday, phone valid and mobile share, zip valid, placeholder, sentinel and `dob_suspect` rates.
- **Observations** per role and event, the inherited-holder share, `email_is_buyers` count, `chip_transfer_suspect` rate, `get_drift` rate.
- **Key stats**: distribution of `distinct_given` per e-mail/phone key (1/2/3–5/>5), number of `shared`/`group`/`hot` keys, and the top 10 by masked count.
- **Pairs per rule and decision** (auto / review / guard_blocked), plus the **shadow auto** for R6.
- **Guard hits** per guard G1–G9.
- **Cluster size distribution**: histogram 1, 2, 3–5, 6–10, 11–20, >20 (must be 0); clusters per number of events; share of observations in multi-event clusters (the returning-visitor rate); customers vs mentions shown as a range.
- **Conflicts**: clusters with more than 1 DOB, more than 1 given name, more than 1 SSO, or G5 violations. All **must be 0**, and the report fails otherwise.
- **Review queue size** per rule and priority, plus the **near-miss** list: pairs where only one guard or only the missing DOB prevented auto.
- **Plausibility checks**:
  - ticket count per order = number of tickets in the order
  - 100% of the `TicketpayNewApi_*` GET tickets are bridged
  - chip user vs holder name agreement on the same ticket
  - DOB vs `age` (±1)
  - zip/city consistency
  - customers per event ≤ tickets sold
- **Examples**: one masked example record for every object, drawn from the real data: TicketPAY order and ticket, GET ticket, tag assignment, transaction, `ob_source_bridge`, observation per role, key (domain plus the first 8 hex characters), key_stat, one edge per rule, cannot-link, cluster, member, `ob_customer`, `ob_customer_identity`, `ob_customer_source_link`, merge log, and one `v_openbeatz_customer_journey` row.

### 7.4 Precision audit

Two reviewers on masked evidence. A stratified sample of 50–100 auto edges per rule (R2, R3, R4, R5, R7) and 100 shadow-auto R6 edges. Acceptance: at least 99.5%, measured with a 95% CI upper bound on false merges of ≤0.5%. Cohen's κ ≥ 0.8. A rule below the target is demoted to review. R6 is promoted if it meets the target.

### 7.5 Monitoring per sync run

Merge and split deltas. Alert when one run merges more than 1% of clusters. Guard-block spikes, backlog growth, and the conflict counters (= 0).

---

## 8. Testfälle (vitest; SQL cases against PostgreSQL 16 like the existing bridge tests)

| #   | Input                                                                                                                                                                                                                                                                                       | Expected                                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| T1  | `'Müller'`, `'Mueller'`, `'MÜLLER'`, `'Mu\u0308ller'`                                                                                                                                                                                                                                       | all give `familyStrict='mueller'`                                                                                 |
| T2  | `'Max.Mustermann+ob@GoogleMail.com'` vs `'maxmustermann@gmail.com'`; `'a.b@web.de'` vs `'ab@web.de'`; `a@gmx.de` vs `a@gmx.net`                                                                                                                                                             | first pair has the same canonical; web.de pair differs; gmx pair differs                                          |
| T3  | `'05.12.1999'`, `'5.12.1999'`, `'1999-12-05'`, `'1999-12-04T23:00:00Z'`; `'5.12.99'`; `'01.01.1900'`                                                                                                                                                                                        | 1999-12-05 ×4; `null`+`dob_unparsed`; `null`+`dob_sentinel`                                                       |
| T4  | `'0171 1234567'`, `'+49 (0)171-1234567'`, `'0049171 1234567'`; `'030 1234567'`                                                                                                                                                                                                              | `+491711234567` MOBILE ×3; FIXED_LINE, no auto key                                                                |
| T5  | zip `1067`, country empty                                                                                                                                                                                                                                                                   | `DE\|01067`                                                                                                       |
| T6  | Same HMAC input under `person-email:v1` vs `person-email-name:v1`, and under the identity secret vs the source secret                                                                                                                                                                       | all hashes differ                                                                                                 |
| T7  | Order (anna@x.de, Anna Schmidt) with 4 non-personalized tickets carrying copied buyer data                                                                                                                                                                                                  | 1 buyer observation, 0 holder observations, 1 cluster of size 1                                                   |
| T8  | Group order by buyer Tom Maier (tom@x.de) with 3 personalized tickets (Lisa Maier, Jan Maier, Ben Kurz), each mail tom@x.de                                                                                                                                                                 | holders get `email_is_buyers` and no e-mail keys; 4 separate customers                                            |
| T9  | Twins: same e-mail, DOB, zip and family name, given Lena vs Lara                                                                                                                                                                                                                            | R4 keys differ, G2 blocks any union → 2 customers                                                                 |
| T10 | Kevin Wolf: 2023 k.wolf@web.de, 2025 kw95@gmail.com, same DOB and same mobile                                                                                                                                                                                                               | R5 auto → one customer across both years                                                                          |
| T11 | Like T10 but only the same zip, no phone                                                                                                                                                                                                                                                    | R6 review (shadow auto); 2 customers until review or promotion                                                    |
| T12 | Lukas Müller, 1999-03-02, twice in different zips, no mail or phone match                                                                                                                                                                                                                   | R11 review (only if the key hits ≤2 clusters), no auto link                                                       |
| T13 | chip user "Julia Roth" on a ticket whose holder is "Julia Roth", DOB missing on GET                                                                                                                                                                                                         | R7 auto                                                                                                           |
| T14 | chip user "Max Beck" on a ticket whose holder is "Julia Roth"                                                                                                                                                                                                                               | no link, `chip_transfer_suspect`, chip user stays its own observation                                             |
| T15 | GET ticket from `TicketpayNewApi_118605` with a different givenName than the TicketPAY holder                                                                                                                                                                                               | no get_holder observation; holder gets `get_drift`; no effect on clusters                                         |
| T16 | Cluster A {buyer 2023, holder 2023} and cluster B {buyer 2025, holder 2025}, linked only by R3 (same mail + full name), no DOB on either side                                                                                                                                               | G8 blocks the union → review `bridge`                                                                             |
| T17 | Two personalized admission tickets of OB25 in the would-be cluster, both chipped                                                                                                                                                                                                            | G5 blocks the union → review, `event_concurrency`                                                                 |
| T18 | Cluster with SSO id X plus an order carrying SSO id Y joined via R3                                                                                                                                                                                                                         | G3 blocks; cannot-link `sso_conflict`                                                                             |
| T19 | Review rejection A-B, then a rebuild with a new edge B-C and C-A                                                                                                                                                                                                                            | G4 across the whole cluster: A and B are never joined                                                             |
| T20 | Shuffled input order, 10 runs                                                                                                                                                                                                                                                               | identical clusters and customer numbers; a second run produces no new edges or merges (idempotent)                |
| T21 | Two customers merged (customer_no 17, 42)                                                                                                                                                                                                                                                   | 17 survives; 42 gets `status='merged'`, `merged_into_row_id`=17; the merge log is written; postings are unchanged |
| T22 | SSO login with verified mail, exactly one consistent cluster                                                                                                                                                                                                                                | `sso_verified` cluster; member links **stay** `rule_verified`; `ob_customer_identity` is active                   |
| T23 | SQL: `rule_verified` link without `identity_member_row_id`; raw mail in `key_hmac`; a second customer for the same SSO HMAC; a `source_verified` posting via a `rule_verified` link; a reader role running SELECT on `openbeatz_identity.ob_identity_key`; queries without `app.tenant_key` | all rejected, or empty (RLS)                                                                                      |
| T24 | Buyer with `company_name='Stadtwerke'` and mail `info@stadtwerke.de`                                                                                                                                                                                                                        | `organization` + `email_role`, no e-mail keys, singleton `customer_kind='organization'`                           |
| T25 | 3% of the OB24 holders have DOB 2000-01-01                                                                                                                                                                                                                                                  | the per-event sentinel detector sets `dob_sentinel`, and these observations produce no DOB keys                   |

---

**Implementation size.**

- TypeScript (about 600 lines):
  - `normalize.ts` ~190 (text, name, email, dob, phone, zip, street, Kölner Phonetik)
  - `keys.ts` ~90 (observation extraction, §2.9, HMAC)
  - `rules.ts` ~110 (key stats, candidate pairs, rule table)
  - `cluster.ts` ~130 (union-find, summaries, G1–G9, deterministic order)
  - `mapping.ts` ~80 (customer mapping, merge log, link rows)
- SQL: one migration, `0006_identity_resolution.sql`.
- Dependency: `libphonenumber-js`.

Relevant files:

- `/home/user/Openbeatz/packages/source-store-loader/src/pseudonym.ts`
- `/home/user/Openbeatz/packages/openbeatz-store/migrations/0001_openbeatz_store_operational_guards.sql`
- `/home/user/Openbeatz/packages/openbeatz-store/migrations/0003_source_relationships.sql`
- `/home/user/Openbeatz/packages/openbeatz-store/migrations/0005_source_bridge.sql`
- `/home/user/Openbeatz/packages/customer-journey/src/privacy.ts`
- `/home/user/Openbeatz/packages/openbeatz-store/README.md`
