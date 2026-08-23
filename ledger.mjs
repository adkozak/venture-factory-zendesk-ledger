export const PRODUCT_VERSION = "0.2.0";

export const REQUIRED_FIELDS = ["timestamp", "tokenIdentifier", "method", "url"];

const FIELD_ALIASES = {
  timestamp: ["timestamp", "time", "requesttimestamp", "requestedat", "createdat"],
  tokenIdentifier: [
    "tokenidentifier",
    "tokenid",
    "truncatedtokenid",
    "truncatedtokenidentifier",
    "apitokenid",
    "apitokenidentifier",
  ],
  tokenDescription: ["tokendescription", "apitokendescription", "description"],
  ipAddress: ["ip", "ipaddress", "sourceip", "sourceipaddress"],
  userAgent: ["useragent", "client", "clientapplication"],
  method: ["method", "httpmethod", "requestmethod"],
  url: ["url", "requesturl", "endpoint", "apiendpoint"],
  statusCode: ["status", "statuscode", "httpstatus", "httpstatuscode", "responsecode"],
  userId: ["userid", "zendeskuserid"],
  userEmail: ["useremail", "email", "emailaddress"],
  userIdentity: ["useridemail", "useridandemail", "useridentity", "user"],
};

const ALIAS_TO_FIELD = new Map(
  Object.entries(FIELD_ALIASES).flatMap(([field, aliases]) => aliases.map((alias) => [alias, field])),
);

const DAY_MS = 86_400_000;

export class ReportError extends Error {
  constructor(message, code = "INVALID_REPORT") {
    super(message);
    this.name = "ReportError";
    this.code = code;
  }
}

export function normalizeHeader(value) {
  return String(value ?? "")
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "");
}

export function parseCsv(text) {
  const input = String(text ?? "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];

    if (inQuotes) {
      if (character === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += character;
      }
      continue;
    }

    if (character === '"' && field.length === 0) {
      inQuotes = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && input[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }

  if (inQuotes) throw new ReportError("The CSV ends inside a quoted field.", "MALFORMED_CSV");
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }

  while (rows.length && rows.at(-1).every((cell) => cell.trim() === "")) rows.pop();
  return rows;
}

export function mapHeaders(headers) {
  const mapping = new Map();
  const unknownHeaders = [];
  const duplicateFields = [];

  headers.forEach((header, index) => {
    const canonical = ALIAS_TO_FIELD.get(normalizeHeader(header));
    if (!canonical) {
      if (String(header).trim()) unknownHeaders.push(String(header).trim());
      return;
    }
    if (mapping.has(canonical)) {
      duplicateFields.push(canonical);
      return;
    }
    mapping.set(canonical, index);
  });

  return {
    mapping,
    unknownHeaders,
    duplicateFields,
    missingRequired: REQUIRED_FIELDS.filter((field) => !mapping.has(field)),
  };
}

function cell(row, mapping, field) {
  const index = mapping.get(field);
  return index === undefined ? "" : String(row[index] ?? "").trim();
}

function recordFingerprint(record) {
  return JSON.stringify([
    record.timestamp,
    record.tokenIdentifier,
    record.tokenDescription,
    record.ipAddress,
    record.userAgent,
    record.method,
    record.url,
    record.statusCode,
    record.userId,
    record.userEmail,
    record.userIdentity,
  ]);
}

export function parseReport(text, sourceName = "report.csv") {
  const rows = parseCsv(text);
  const headerRowIndex = rows.findIndex((candidate) => candidate.some((value) => value.trim() !== ""));
  if (headerRowIndex === -1) throw new ReportError(`${sourceName} is empty.`, "EMPTY_REPORT");

  const headers = rows[headerRowIndex].map((header) => header.trim());
  const headerMap = mapHeaders(headers);
  if (headerMap.duplicateFields.length) {
    throw new ReportError(
      `${sourceName} maps more than one column to: ${headerMap.duplicateFields.join(", ")}.`,
      "DUPLICATE_HEADERS",
    );
  }
  if (headerMap.missingRequired.length) {
    throw new ReportError(
      `${sourceName} is missing required columns: ${headerMap.missingRequired.join(", ")}.`,
      "MISSING_HEADERS",
    );
  }

  const records = [];
  const invalidRows = [];
  rows.slice(headerRowIndex + 1).forEach((row, offset) => {
    if (row.every((value) => String(value).trim() === "")) return;
    const rowNumber = headerRowIndex + offset + 2;
    const timestampRaw = cell(row, headerMap.mapping, "timestamp");
    const timestampMs = Date.parse(timestampRaw);
    const tokenIdentifier = cell(row, headerMap.mapping, "tokenIdentifier");
    const method = cell(row, headerMap.mapping, "method").toUpperCase();
    const url = cell(row, headerMap.mapping, "url");
    const reasons = [];
    if (!Number.isFinite(timestampMs)) reasons.push("invalid timestamp");
    if (!tokenIdentifier) reasons.push("missing token identifier");
    if (!method) reasons.push("missing method");
    if (!url) reasons.push("missing URL");
    if (reasons.length) {
      invalidRows.push({ rowNumber, reasons });
      return;
    }

    const statusRaw = cell(row, headerMap.mapping, "statusCode");
    const statusCode = /^\d{3}$/.test(statusRaw) ? Number(statusRaw) : null;
    const record = {
      timestamp: new Date(timestampMs).toISOString(),
      timestampMs,
      tokenIdentifier,
      tokenDescription: cell(row, headerMap.mapping, "tokenDescription"),
      ipAddress: cell(row, headerMap.mapping, "ipAddress"),
      userAgent: cell(row, headerMap.mapping, "userAgent"),
      method,
      url,
      statusCode,
      userId: cell(row, headerMap.mapping, "userId"),
      userEmail: cell(row, headerMap.mapping, "userEmail"),
      userIdentity: cell(row, headerMap.mapping, "userIdentity"),
      sourceName,
    };
    record.fingerprint = recordFingerprint(record);
    records.push(record);
  });

  if (!records.length) {
    throw new ReportError(`${sourceName} contains no usable request rows.`, "NO_USABLE_ROWS");
  }

  return {
    sourceName,
    records,
    invalidRows,
    unknownHeaders: headerMap.unknownHeaders,
  };
}

export function endpointPattern(value) {
  try {
    const url = new URL(value, "https://local.invalid");
    const path = url.pathname
      .split("/")
      .map((segment) => {
        if (/^\d+(?:\.json)?$/.test(segment)) return segment.endsWith(".json") ? ":id.json" : ":id";
        if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(segment)) return ":uuid";
        return segment;
      })
      .join("/");
    return path || "/";
  } catch {
    return String(value).split(/[?#]/, 1)[0];
  }
}

function distinct(values) {
  return [...new Set(values.filter(Boolean))].sort();
}

function dayDifference(laterMs, earlierMs) {
  return Math.max(0, Math.floor((laterMs - earlierMs) / DAY_MS));
}

function riskFor(daysSinceLastSeen, historyDays) {
  if (daysSinceLastSeen >= 30) {
    return {
      level: "VERIFY_NOW",
      message: "No imported activity for 30+ days. Verify status in Zendesk; unimported activity may exist.",
    };
  }
  if (daysSinceLastSeen >= 25) {
    return {
      level: "REVIEW_SOON",
      message: "Last imported activity is 25–29 days old. Verify before the 30-day inactivity threshold.",
    };
  }
  if (historyDays < 30) {
    return {
      level: "INCOMPLETE_HISTORY",
      message: "Imported request history spans fewer than 30 days; infrequent workflows can be absent.",
    };
  }
  return { level: "OBSERVED_ACTIVE", message: "Activity appears in the imported rolling history." };
}

export function mergeReports(reports, now = new Date()) {
  if (!reports.length) throw new ReportError("Select at least one report.", "NO_REPORTS");
  const unique = new Map();
  let totalRows = 0;
  let invalidRows = 0;
  for (const report of reports) {
    invalidRows += report.invalidRows.length;
    for (const record of report.records) {
      totalRows += 1;
      if (!unique.has(record.fingerprint)) unique.set(record.fingerprint, record);
    }
  }

  const records = [...unique.values()].sort((a, b) => a.timestampMs - b.timestampMs);
  if (!records.length) throw new ReportError("The selected reports contain no usable requests.");
  const earliestMs = records[0].timestampMs;
  const latestMs = records.at(-1).timestampMs;
  const historyDays = dayDifference(latestMs, earliestMs) + 1;
  const nowMs = Number.isFinite(now?.getTime?.()) ? now.getTime() : Date.now();

  const tokenGroups = new Map();
  for (const record of records) {
    if (!tokenGroups.has(record.tokenIdentifier)) tokenGroups.set(record.tokenIdentifier, []);
    tokenGroups.get(record.tokenIdentifier).push(record);
  }

  const tokens = [...tokenGroups.entries()].map(([tokenIdentifier, items]) => {
    const firstSeenMs = items[0].timestampMs;
    const lastSeenMs = items.at(-1).timestampMs;
    const daysSinceLastSeen = dayDifference(nowMs, lastSeenMs);
    const integrationFingerprints = distinct(
      items.map((item) => [item.ipAddress || "unknown-ip", item.userAgent || "unknown-agent"].join(" | ")),
    );
    const endpoints = distinct(items.map((item) => endpointPattern(item.url)));
    const statusCodes = items.map((item) => item.statusCode).filter(Number.isFinite);
    return {
      tokenIdentifier,
      tokenDescription: items.map((item) => item.tokenDescription).find(Boolean) || "",
      firstSeen: new Date(firstSeenMs).toISOString(),
      lastSeen: new Date(lastSeenMs).toISOString(),
      daysSinceLastSeen,
      requestCount: items.length,
      successfulRequests: statusCodes.filter((code) => code >= 200 && code < 400).length,
      failedRequests: statusCodes.filter((code) => code >= 400).length,
      unknownStatusRequests: items.length - statusCodes.length,
      methods: distinct(items.map((item) => item.method)),
      endpoints,
      ipAddresses: distinct(items.map((item) => item.ipAddress)),
      userAgents: distinct(items.map((item) => item.userAgent)),
      userIdentities: distinct(
        items.map((item) => item.userIdentity || [item.userId, item.userEmail].filter(Boolean).join(" | ")),
      ),
      integrationFingerprints,
      risk: riskFor(daysSinceLastSeen, historyDays),
    };
  });

  const riskOrder = { VERIFY_NOW: 0, REVIEW_SOON: 1, INCOMPLETE_HISTORY: 2, OBSERVED_ACTIVE: 3 };
  tokens.sort((a, b) =>
    (riskOrder[a.risk.level] ?? 9) - (riskOrder[b.risk.level] ?? 9)
    || b.requestCount - a.requestCount
    || a.tokenIdentifier.localeCompare(b.tokenIdentifier),
  );

  const warnings = [];
  if (historyDays < 30) {
    warnings.push(
      `Imported request activity spans ${historyDays} day${historyDays === 1 ? "" : "s"}; Zendesk recommends building 30–60 days of rolling history.`,
    );
  }
  if (invalidRows) warnings.push(`${invalidRows} malformed row${invalidRows === 1 ? " was" : "s were"} skipped.`);
  const duplicatesRemoved = totalRows - records.length;
  if (duplicatesRemoved) {
    warnings.push(`${duplicatesRemoved} duplicate request row${duplicatesRemoved === 1 ? " was" : "s were"} removed.`);
  }
  warnings.push("This ledger shows imported evidence only. Confirm token state, ownership, and unobserved workflows in Zendesk before changing authentication.");

  return {
    generatedAt: new Date(nowMs).toISOString(),
    reportCount: reports.length,
    sourceNames: reports.map((report) => report.sourceName),
    totalRows,
    validRequestCount: records.length,
    invalidRows,
    duplicatesRemoved,
    tokenCount: tokens.length,
    earliestRequest: new Date(earliestMs).toISOString(),
    latestRequest: new Date(latestMs).toISOString(),
    historyDays,
    tokens,
    warnings,
  };
}

function spreadsheetSafe(value) {
  const text = Array.isArray(value) ? value.join(" | ") : String(value ?? "");
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

function csvCell(value) {
  const safe = spreadsheetSafe(value).replace(/"/g, '""');
  return `"${safe}"`;
}

export function ledgerToCsv(result) {
  const headers = [
    "token_identifier",
    "token_description",
    "first_seen_utc",
    "last_seen_utc",
    "days_since_last_seen",
    "request_count",
    "successful_requests",
    "failed_requests",
    "unknown_status_requests",
    "risk_level",
    "risk_message",
    "methods",
    "endpoint_patterns",
    "ip_addresses",
    "user_agents",
    "user_identities",
    "likely_integration_fingerprints",
  ];
  const rows = result.tokens.map((token) => [
    token.tokenIdentifier,
    token.tokenDescription,
    token.firstSeen,
    token.lastSeen,
    token.daysSinceLastSeen,
    token.requestCount,
    token.successfulRequests,
    token.failedRequests,
    token.unknownStatusRequests,
    token.risk.level,
    token.risk.message,
    token.methods,
    token.endpoints,
    token.ipAddresses,
    token.userAgents,
    token.userIdentities,
    token.integrationFingerprints,
  ]);
  return [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
}

export function buildEvidenceReceipt(result) {
  return {
    product: "zendesk-token-dependency-ledger",
    version: PRODUCT_VERSION,
    completed_at: result.generatedAt,
    privacy: "Contains aggregate counts only; no token IDs, URLs, IP addresses, user agents, or user identities.",
    report_count: result.reportCount,
    valid_request_count: result.validRequestCount,
    duplicate_rows_removed: result.duplicatesRemoved,
    invalid_rows_skipped: result.invalidRows,
    token_count: result.tokenCount,
    imported_history_days: result.historyDays,
  };
}

export function countVerifyNowTokens(result) {
  return result.tokens.filter((token) => token.risk.level === "VERIFY_NOW").length;
}

/**
 * Build a prefilled "new issue" URL on the tool's own public GitHub repository
 * so an admin can optionally and visibly request a persisted ledger or the
 * paid cutover pack. This is the completion-evidence path: it is entirely
 * opt-in, it only ever carries the aggregate evidence receipt (never token
 * IDs, URLs, IP addresses, user agents, or identities), and it is a normal
 * browser navigation the user initiates, not a background beacon.
 */
export function buildLedgerRequestUrl(receipt, repoUrl, verifyNowCount = 0) {
  if (!repoUrl) throw new ReportError("A repository URL is required to build a request link.", "MISSING_REPO_URL");
  const title = `Ledger request: ${receipt.token_count} tokens, ${receipt.imported_history_days}-day history`;
  const bodyLines = [
    "Filed from the Zendesk Token Dependency Ledger tool. This is an early-interest request, not a purchase:",
    "there is no checkout and no payment is collected by opening this issue.",
    "",
    "The proposed one-time €19 cutover pack would add a reopenable browser-local project; owner, migration-status,",
    "and verification tracking; cutover and rollback checklists; before/after report comparison; and an audit-ready export.",
    "It would not accept credentials, perform the OAuth migration, or certify that a token is safe to deactivate.",
    "",
    "This issue intentionally contains only the aggregate evidence receipt below (no token IDs, URLs, IP addresses,",
    "user agents, or identities).",
    "",
    "```json",
    JSON.stringify(receipt, null, 2),
    "```",
    "",
    `Tokens flagged VERIFY_NOW (30+ days without imported activity): ${verifyNowCount}`,
    "",
    "- [ ] I would like a persisted, cross-session dependency ledger.",
    "- [ ] I would buy the proposed cutover pack for a one-time €19 when checkout and delivery are ready.",
    "",
    "(Delete this line if you prefer not to share it: my rough team size / number of Zendesk integrations is ___.)",
  ];
  const params = new URLSearchParams({ title, body: bodyLines.join("\n") });
  return `${repoUrl.replace(/\/$/, "")}/issues/new?${params.toString()}`;
}
