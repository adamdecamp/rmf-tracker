# Contributing to RAMP

Thanks for helping. RAMP is used to manage authorization of government systems, so changes are held to a high bar for correctness, security and plain wording.

## Before you start

- **Security problems** go through private reporting, not issues. See [SECURITY.md](SECURITY.md).
- **Never commit or attach real system data**: no classified information, CUI, real hostnames or IP addresses, real scan results, checklists, SSPs or credentials. Use `example.test` names, `10.0.0.0/8` addresses and the demo data.
- For anything larger than a bug fix, open an issue first so the approach can be agreed before you write it.

## Set up

Requirements: Node.js 22.13 or later and pnpm (the version is pinned in `package.json`).

```sh
pnpm install
pnpm dev           # http://localhost:3100: complete first-time setup in the browser
pnpm seed:dev      # then add demo systems and local test accounts
```

The first `pnpm seed:dev` writes the test accounts with random passwords to `tests/fixtures/dev-accounts.json`. That file is git-ignored; never commit it. Runtime data lives in `data/runtime/`, also ignored.

Before you open a pull request, run all four:

```sh
pnpm typecheck
pnpm check:type-rules   # unhandled promises, async callbacks where void is expected, non-exhaustive switches
pnpm test
pnpm build
```

CI runs the same checks on every pull request.

## How the code is organized

- `src/lib/*-core.ts` hold the pure logic (parsers, rules, calculations) with no database access. Each one has tests in `tests/*.test.ts`, run directly by Node's test runner with type stripping. Imports between core files use the `.ts` extension.
- `src/lib/*.ts` without `-core` are server modules (`import "server-only"`) that read the database and re-export their core module.
- `src/app/actions.ts` holds the server actions. Each one checks the user's system role before it changes anything and records an entry in the audit log.
- Database changes are additive migrations in `migrate()` in `src/lib/db.ts`. Add new columns to the `SCHEMA` constant too, so fresh databases get them. Never drop or rename a column that existing installs use.

## Rules for changes

- **No outbound network access.** The app must run fully air-gapped. Any new connection must be off by default, set up by an administrator, and described in the README.
- **No new runtime dependencies** without discussion. Air-gapped sites have to vet and carry every package.
- **Secrets come from environment variables**, never from the database or the repository.
- **Cite the source** for compliance logic (the NIST publication, DoD instruction or DISA document and section) in a code comment, and say in the UI when a result is a suggestion an assessor should confirm.
- **Keep the UI wording plain and specific.** Say what happened and what to do next.
- Tests cover the rule, its edge cases and what it rejects, not only the happy path.
- **Keep SQL portable.** RAMP runs on SQLite, but may one day also run on PostgreSQL. Don't add SQLite-only syntax that PostgreSQL can't accept: use `ON CONFLICT DO NOTHING` instead of `INSERT OR IGNORE`, and `string_agg(x, ', ')` instead of `group_concat(x, ', ')`. Each rule, with what to use instead, is in `src/lib/sql-portability-core.ts`, and `tests/sql-portability.test.ts` fails when uses grow. SQLite functions marked "shim" there, such as `datetime('now')`, are fine to keep.
- **Use the asynchronous database calls in new code**: `await q.all(…)`, `q.get`, `q.run` and `q.tx` from `src/lib/db.ts`, not `all`, `get`, `run` and `tx`. `tests/db-async.test.ts` counts the synchronous calls left and fails when they grow. A `q.tx` body may wait only on `q.*` calls; anything else (network, files, timers) belongs before or after the transaction.

## Pull requests

- Keep each pull request to one change, with a description of what changed and how you tested it. Include screenshots for UI changes, using demo data only.
- Update the README when behavior, settings or deployment steps change.
- By submitting a contribution you agree it is licensed under the Apache License 2.0, the same as the project (section 5 of the license).

## Code of conduct

Everyone taking part is expected to follow the [code of conduct](CODE_OF_CONDUCT.md).
