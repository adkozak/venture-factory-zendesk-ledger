# Zendesk Token Dependency Ledger

Live tool: https://adkozak.github.io/venture-factory-zendesk-ledger/

A zero-dependency, browser-local experiment. It merges successive Zendesk seven-day API-token usage-report CSVs into a deduplicated dependency ledger before Zendesk retires API tokens as an authentication method.

Independent transition utility. Not affiliated with or endorsed by Zendesk.

## Deliberate scope

The prototype:

- accepts CSV files only in the browser;
- validates required report fields and tolerates documented header variants;
- removes overlapping request rows;
- groups requests by truncated token identifier, endpoint pattern, IP address, and user agent;
- flags incomplete rolling history and activity near or beyond the 30-day inactivity threshold;
- downloads a spreadsheet-safe ledger and a non-sensitive aggregate evidence receipt.

It does not accept credentials, call Zendesk, create OAuth clients, change authentication, edit Power Automate packages, or certify that a token is safe to deactivate.

## Privacy and the "request a ledger" link

This tool has no server, no account, and no analytics. After analyzing your reports, an optional button opens a
prefilled GitHub issue on this repository containing only the aggregate evidence receipt (report count, token count,
history span, duplicate/invalid row counts) — never token IDs, URLs, IP addresses, user agents, or identities. Opening
that link is the only way this project observes real usage; nothing is sent automatically.

## Run locally

From the repository root:

```sh
python3 -m http.server 8000
```

Then open `http://localhost:8000`. The bundled sample is synthetic and uses reserved example IP ranges and `.invalid` email addresses.

## Test

```sh
node --test tests/ledger.test.mjs
```

No install step or network access is required.

## Experiment contract

This repository is the published mirror of an experiment tracked as V-001 in a private venture-factory portfolio. The authoritative, prewritten contract lives in that portfolio's `state/ventures.yaml` and `ventures/V-001.md` records. Maximum cost is €0 and the fixed review date is 2026-09-12. Product scope or success criteria must not be expanded or weakened without new evidence.
