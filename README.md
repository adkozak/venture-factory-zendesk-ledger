# Zendesk Token Dependency Ledger

A zero-dependency, browser-local experiment for V-001. It merges successive Zendesk seven-day API-token usage-report CSVs into a deduplicated dependency ledger.

## Deliberate scope

The prototype:

- accepts CSV files only in the browser;
- validates required report fields and tolerates documented header variants;
- removes overlapping request rows;
- groups requests by truncated token identifier, endpoint pattern, IP address, and user agent;
- flags incomplete rolling history and activity near or beyond the 30-day inactivity threshold;
- downloads a spreadsheet-safe ledger and a non-sensitive aggregate evidence receipt.

The live experiment also presents a concrete paid cutover pack
(local project persistence, ownership and migration-status tracking, cutover/rollback
checklists, before/after report comparison, and an audit-ready export). The existing
opt-in GitHub issue path measures free saved-ledger demand without collecting payment,
purchase intent, or sensitive report values. The owner-directed introductory plan is
€9 for the first 10 buyers and €19 afterward. The paid pack is not for sale until the
downloadable artifact and a real merchant-of-record checkout have both been verified.

It does not accept credentials, call Zendesk, create OAuth clients, change authentication, edit Power Automate packages, or certify that a token is safe to deactivate.

## Run locally

From the repository root:

```sh
python3 -m http.server 8000 --directory ventures/V-001-zendesk-token-ledger
```

Then open `http://localhost:8000`. The bundled sample is synthetic and uses reserved example IP ranges and `.invalid` email addresses.

## Test

```sh
node --test ventures/V-001-zendesk-token-ledger/tests/ledger.test.mjs
```

No install step or network access is required.

## Experiment contract

The authoritative, prewritten contract is in `state/ventures.yaml` and `ventures/V-001.md`. Maximum cost is €0 and the fixed review date is 2026-09-12. Product scope or success criteria must not be expanded or weakened without new evidence.
