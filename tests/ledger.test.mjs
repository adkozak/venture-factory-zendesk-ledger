import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  ReportError,
  buildEvidenceReceipt,
  buildLedgerRequestUrl,
  countVerifyNowTokens,
  endpointPattern,
  ledgerToCsv,
  mergeReports,
  parseCsv,
  parseReport,
} from "../ledger.mjs";

const fixture = (name) => readFile(fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url)), "utf8");

test("RFC-style CSV parsing handles quoted commas, doubled quotes, newlines, BOM, and CRLF", () => {
  const rows = parseCsv('\uFEFFa,b,c\r\n1,"two, too","line 1\nline 2"\r\n2,"say ""hi""",3\r\n');
  assert.deepEqual(rows, [
    ["a", "b", "c"],
    ["1", "two, too", "line 1\nline 2"],
    ["2", 'say "hi"', "3"],
  ]);
});

test("report parser accepts documented header aliases and skips malformed rows", () => {
  const report = parseReport(
    [
      "Request timestamp,API token ID,HTTP method,Endpoint,HTTP status,User ID & email",
      "2026-08-20T10:00:00Z,tok_1,get,https://example.zendesk.com/api/v2/tickets/123.json,200,user@example.invalid",
      "not-a-date,tok_2,post,https://example.zendesk.com/api/v2/tickets.json,201,user@example.invalid",
    ].join("\n"),
    "aliases.csv",
  );
  assert.equal(report.records.length, 1);
  assert.equal(report.records[0].method, "GET");
  assert.equal(report.records[0].userIdentity, "user@example.invalid");
  assert.equal(report.invalidRows.length, 1);
});

test("missing required columns produce a precise error", () => {
  assert.throws(
    () => parseReport("Timestamp,Method,URL\n2026-08-20T10:00:00Z,GET,/api/v2/tickets.json", "missing.csv"),
    (error) => error instanceof ReportError && error.code === "MISSING_HEADERS" && /tokenIdentifier/.test(error.message),
  );
});

test("merging reports deduplicates overlap and ranks inactivity risks", async () => {
  const reports = [
    parseReport(await fixture("sample-report-week-1.csv"), "week-1.csv"),
    parseReport(await fixture("sample-report-week-2.csv"), "week-2.csv"),
  ];
  const result = mergeReports(reports, new Date("2026-08-22T12:00:00Z"));
  assert.equal(result.totalRows, 7);
  assert.equal(result.validRequestCount, 6);
  assert.equal(result.duplicatesRemoved, 1);
  assert.equal(result.tokenCount, 3);
  assert.equal(result.historyDays, 42);
  assert.equal(result.tokens[0].tokenIdentifier, "tok_8f21");
  assert.equal(result.tokens[0].risk.level, "VERIFY_NOW");
  assert.equal(result.tokens.find((token) => token.tokenIdentifier === "tok_31aa").risk.level, "OBSERVED_ACTIVE");
});

test("endpoint patterns remove query strings and normalize numeric IDs and UUIDs", () => {
  assert.equal(endpointPattern("https://acme.zendesk.com/api/v2/tickets/12345.json?include=users"), "/api/v2/tickets/:id.json");
  assert.equal(
    endpointPattern("https://acme.zendesk.com/api/v2/items/123e4567-e89b-12d3-a456-426614174000"),
    "/api/v2/items/:uuid",
  );
});

test("ledger export neutralizes spreadsheet formulas", () => {
  const report = parseReport(
    'Timestamp,Token identifier,Token description,Method,URL\n2026-08-20T10:00:00Z,tok_1,"=HYPERLINK(""bad"")",GET,https://example.zendesk.com/api/v2/tickets.json',
  );
  const csv = ledgerToCsv(mergeReports([report], new Date("2026-08-22T12:00:00Z")));
  assert.equal(csv.includes('"\'=HYPERLINK(""bad"")"'), true);
});

test("evidence receipt excludes sensitive report values", async () => {
  const report = parseReport(await fixture("sample-report-week-1.csv"), "week-1.csv");
  const receipt = buildEvidenceReceipt(mergeReports([report], new Date("2026-08-22T12:00:00Z")));
  const serialized = JSON.stringify(receipt);
  for (const forbidden of ["tok_8f21", "203.0.113.10", "PowerAutomate", "ops@example.invalid", "/api/v2/tickets"]) {
    assert.equal(serialized.includes(forbidden), false);
  }
  assert.equal(receipt.report_count, 1);
  assert.equal(receipt.token_count, 2);
});

test("ledger request URL targets the repository issue tracker and excludes sensitive values", async () => {
  const reports = [
    parseReport(await fixture("sample-report-week-1.csv"), "week-1.csv"),
    parseReport(await fixture("sample-report-week-2.csv"), "week-2.csv"),
  ];
  const result = mergeReports(reports, new Date("2026-08-22T12:00:00Z"));
  const receipt = buildEvidenceReceipt(result);
  const url = buildLedgerRequestUrl(receipt, "https://github.com/adkozak/venture-factory-zendesk-ledger", countVerifyNowTokens(result));
  assert.equal(url.startsWith("https://github.com/adkozak/venture-factory-zendesk-ledger/issues/new?"), true);
  const decoded = decodeURIComponent(url.replace(/\+/g, " "));
  for (const forbidden of ["tok_8f21", "203.0.113.10", "PowerAutomate", "ops@example.invalid", "/api/v2/tickets"]) {
    assert.equal(decoded.includes(forbidden), false);
  }
  assert.equal(decoded.includes("Tokens flagged VERIFY_NOW"), true);
  assert.equal(decoded.includes("not a purchase"), true);
  assert.equal(decoded.includes("no checkout"), true);
  assert.equal(decoded.includes("purchase-intent question"), true);
  assert.equal(decoded.includes("one-time €19"), false);
  assert.equal(decoded.includes("would buy"), false);
});

test("ledger request URL requires a repository URL", () => {
  assert.throws(
    () => buildLedgerRequestUrl({ token_count: 1, imported_history_days: 1 }, ""),
    (error) => error instanceof ReportError && error.code === "MISSING_REPO_URL",
  );
});
