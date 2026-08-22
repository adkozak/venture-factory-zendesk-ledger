import {
  PRODUCT_VERSION,
  ReportError,
  buildEvidenceReceipt,
  buildLedgerRequestUrl,
  countVerifyNowTokens,
  ledgerToCsv,
  mergeReports,
  parseReport,
} from "./ledger.mjs";

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_TOTAL_BYTES = 100 * 1024 * 1024;
// Public source repository for this tool. Used only to build an opt-in,
// user-initiated "request a ledger" link; never fetched or beaconed to.
const REPO_URL = "https://github.com/adkozak/venture-factory-zendesk-ledger";

const elements = {
  fileInput: document.querySelector("#report-files"),
  dropZone: document.querySelector("#drop-zone"),
  analyzeButton: document.querySelector("#analyze-button"),
  sampleButton: document.querySelector("#sample-button"),
  clearButton: document.querySelector("#clear-button"),
  fileList: document.querySelector("#file-list"),
  status: document.querySelector("#status"),
  results: document.querySelector("#results"),
  summary: document.querySelector("#summary"),
  warnings: document.querySelector("#warnings"),
  tokenRows: document.querySelector("#token-rows"),
  downloadLedger: document.querySelector("#download-ledger"),
  downloadReceipt: document.querySelector("#download-receipt"),
  requestLedger: document.querySelector("#request-ledger"),
  version: document.querySelector("#version"),
};

let selectedFiles = [];
let latestResult = null;
elements.version.textContent = `v${PRODUCT_VERSION}`;

function setStatus(message, kind = "neutral") {
  elements.status.textContent = message;
  elements.status.dataset.kind = kind;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

function setFiles(files) {
  selectedFiles = [...files];
  latestResult = null;
  elements.results.hidden = true;
  elements.fileList.replaceChildren();
  for (const file of selectedFiles) {
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = file.name;
    const size = document.createElement("span");
    size.textContent = formatBytes(file.size);
    item.append(name, size);
    elements.fileList.append(item);
  }
  elements.analyzeButton.disabled = selectedFiles.length === 0;
  setStatus(
    selectedFiles.length
      ? `${selectedFiles.length} report file${selectedFiles.length === 1 ? "" : "s"} ready. Nothing has left this browser.`
      : "Select one or more official Zendesk usage-report CSV files.",
  );
}

function validateFileSizes(files) {
  const oversized = files.find((file) => file.size > MAX_FILE_BYTES);
  if (oversized) throw new ReportError(`${oversized.name} exceeds the prototype's 50 MB per-file limit.`, "FILE_TOO_LARGE");
  const total = files.reduce((sum, file) => sum + file.size, 0);
  if (total > MAX_TOTAL_BYTES) throw new ReportError("The selected files exceed the 100 MB combined limit.", "FILES_TOO_LARGE");
}

function addMetric(label, value) {
  const card = document.createElement("div");
  card.className = "metric";
  const number = document.createElement("strong");
  number.textContent = String(value);
  const caption = document.createElement("span");
  caption.textContent = label;
  card.append(number, caption);
  elements.summary.append(card);
}

function formatDate(value) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function renderResults(result) {
  elements.summary.replaceChildren();
  addMetric("Reports", result.reportCount);
  addMetric("Unique requests", result.validRequestCount.toLocaleString());
  addMetric("Tokens observed", result.tokenCount);
  addMetric("History span", `${result.historyDays} day${result.historyDays === 1 ? "" : "s"}`);

  elements.warnings.replaceChildren();
  for (const warning of result.warnings) {
    const item = document.createElement("li");
    item.textContent = warning;
    elements.warnings.append(item);
  }

  elements.tokenRows.replaceChildren();
  for (const token of result.tokens) {
    const row = document.createElement("tr");
    const identity = document.createElement("td");
    const id = document.createElement("strong");
    id.textContent = token.tokenIdentifier;
    const description = document.createElement("span");
    description.textContent = token.tokenDescription || "No description in report";
    identity.append(id, description);

    const activity = document.createElement("td");
    activity.textContent = `${formatDate(token.firstSeen)} → ${formatDate(token.lastSeen)}`;

    const requests = document.createElement("td");
    requests.textContent = token.requestCount.toLocaleString();

    const methods = document.createElement("td");
    methods.textContent = token.methods.join(", ");

    const endpoints = document.createElement("td");
    const shownEndpoints = token.endpoints.slice(0, 3);
    endpoints.textContent = shownEndpoints.join(", ");
    if (token.endpoints.length > shownEndpoints.length) {
      endpoints.textContent += ` +${token.endpoints.length - shownEndpoints.length} more`;
    }

    const integrations = document.createElement("td");
    integrations.textContent = String(token.integrationFingerprints.length);

    const risk = document.createElement("td");
    const badge = document.createElement("span");
    badge.className = `badge badge--${token.risk.level.toLowerCase()}`;
    badge.textContent = token.risk.level.replaceAll("_", " ");
    const riskDetail = document.createElement("span");
    riskDetail.textContent = token.risk.message;
    risk.append(badge, riskDetail);

    row.append(identity, activity, requests, methods, endpoints, integrations, risk);
    elements.tokenRows.append(row);
  }

  elements.results.hidden = false;
  setStatus(
    `Analysis complete: ${result.validRequestCount.toLocaleString()} unique requests across ${result.tokenCount} token${result.tokenCount === 1 ? "" : "s"}.`,
    "success",
  );
  elements.results.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function analyzeFiles() {
  try {
    validateFileSizes(selectedFiles);
    elements.analyzeButton.disabled = true;
    setStatus("Reading and analyzing locally…");
    const reports = [];
    for (const file of selectedFiles) {
      reports.push(parseReport(await file.text(), file.name));
    }
    latestResult = mergeReports(reports);
    renderResults(latestResult);
  } catch (error) {
    latestResult = null;
    elements.results.hidden = true;
    setStatus(error instanceof Error ? error.message : "The reports could not be analyzed.", "error");
  } finally {
    elements.analyzeButton.disabled = selectedFiles.length === 0;
  }
}

function download(name, contents, type) {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

async function loadSample() {
  try {
    setStatus("Loading bundled synthetic reports…");
    const names = ["sample-report-week-1.csv", "sample-report-week-2.csv"];
    const files = await Promise.all(
      names.map(async (name) => {
        const response = await fetch(`./fixtures/${name}`);
        if (!response.ok) throw new Error(`Could not load ${name}. Serve this directory over HTTP to use the sample.`);
        return new File([await response.text()], name, { type: "text/csv" });
      }),
    );
    setFiles(files);
    await analyzeFiles();
  } catch (error) {
    setStatus(error instanceof Error ? error.message : "The sample could not be loaded.", "error");
  }
}

elements.fileInput.addEventListener("change", () => setFiles(elements.fileInput.files));
elements.analyzeButton.addEventListener("click", analyzeFiles);
elements.sampleButton.addEventListener("click", loadSample);
elements.clearButton.addEventListener("click", () => {
  elements.fileInput.value = "";
  setFiles([]);
});
elements.downloadLedger.addEventListener("click", () => {
  if (latestResult) download("zendesk-token-dependency-ledger.csv", ledgerToCsv(latestResult), "text/csv;charset=utf-8");
});
elements.downloadReceipt.addEventListener("click", () => {
  if (latestResult) {
    download(
      "zendesk-token-ledger-evidence-receipt.json",
      `${JSON.stringify(buildEvidenceReceipt(latestResult), null, 2)}\n`,
      "application/json",
    );
  }
});
elements.requestLedger.addEventListener("click", () => {
  if (!latestResult) return;
  const receipt = buildEvidenceReceipt(latestResult);
  const url = buildLedgerRequestUrl(receipt, REPO_URL, countVerifyNowTokens(latestResult));
  window.open(url, "_blank", "noopener");
});

for (const eventName of ["dragenter", "dragover"]) {
  elements.dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    elements.dropZone.classList.add("drop-zone--active");
  });
}
for (const eventName of ["dragleave", "drop"]) {
  elements.dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    elements.dropZone.classList.remove("drop-zone--active");
  });
}
elements.dropZone.addEventListener("drop", (event) => {
  const files = [...event.dataTransfer.files].filter((file) => file.name.toLowerCase().endsWith(".csv"));
  setFiles(files);
});

setFiles([]);
