# OpenBeatz Odoo 19 test environment

This directory runs the OpenBeatz marketing addons against an ephemeral Odoo
19 and PostgreSQL environment. It is the local and CI gate for module loading,
`SavepointCase` tests, controller tests and access-control tests. It is not a
replacement for an ESP sandbox or a production-like staging acceptance.

## Prerequisites

- Docker Compose v2
- an Odoo 19 image that matches the target deployment edition
- when Enterprise applications are part of the target deployment, an approved
  Enterprise addons mount provided outside this repository

Copy `.env.example` to `.env` and adjust image versions only to the Odoo and
PostgreSQL versions approved for production. The supplied database password is
test-only and must never be reused. Compose builds a minimal Odoo test image
that adds Git solely for the immutable-release upgrade suite.

## Fresh installation and regression suite

```bash
docker compose --env-file infra/odoo-test/.env \
  -f infra/odoo-test/compose.yml run --rm odoo-tests
```

The command creates a database in a PostgreSQL tmpfs, installs all marketing
addons and runs their Odoo tests with `--test-enable`. The database disappears
when the Compose project is torn down:

```bash
docker compose --env-file infra/odoo-test/.env \
  -f infra/odoo-test/compose.yml down --volumes --remove-orphans
```

## Upgrade suite

The upgrade suite must use an actual, immutable prior release. Set
`ODOO_LEGACY_REF` to its signed Git tag or commit and select `TEST_SUITE=upgrade`.
The runner creates a temporary, shared Git clone for that release, installs the
old addons into the disposable database, then upgrades using the checked-out
addons and runs their tests.

```bash
TEST_SUITE=upgrade ODOO_LEGACY_REF=<release-tag> \
  docker compose --env-file infra/odoo-test/.env \
  -f infra/odoo-test/compose.yml run --rm odoo-tests
```

Keep representative, anonymised legacy records in the release fixture module
once the first pre-cutover release is tagged. No JUNE export or production
database is mounted in this environment.

## CI contract

CI runs a fresh-install suite on every pull request. The upgrade suite runs
when a release tag is supplied by a protected pipeline variable. Secrets for
an Enterprise source, ESP sandbox or a real Odoo instance are not used by the
fresh suite.
