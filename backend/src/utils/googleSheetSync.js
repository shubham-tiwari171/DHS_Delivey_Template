import PortalSettings from "../models/PortalSettings.js";

export const GOOGLE_SHEET_SETTINGS_KEY = "google_sheet_config";
export const FEATURE_FLAGS_SETTINGS_KEY = "portal_feature_flags";
export const DEFAULT_GOOGLE_SHEET_TAB = "VM Delivery Records";

function calcTotalStorageBackend(drives = []) {
  if (!Array.isArray(drives) || drives.length === 0) return "";
  let totalGb = 0;
  let hasAny = false;
  for (const d of drives) {
    const num = parseFloat(d?.size);
    if (!Number.isFinite(num) || num <= 0) continue;
    hasAny = true;
    totalGb += String(d?.unit || "GB").toUpperCase() === "TB" ? num * 1024 : num;
  }
  if (!hasAny) return "";
  if (totalGb >= 1024) {
    const tb = totalGb / 1024;
    const tbLabel = Number.isInteger(tb) ? `${tb} TB` : `${Number(tb.toFixed(2))} TB`;
    return `${tbLabel} (${Math.round(totalGb)} GB)`;
  }
  return `${Math.round(totalGb)} GB`;
}

function formatDrivesList(drives = []) {
  return (Array.isArray(drives) ? drives : [])
    .filter((d) => String(d?.size || "").trim())
    .map((d) => `${d.letter || "C:"} ${d.size} ${d.unit || "GB"}`)
    .join(" | ");
}

function formatContacts(customer = {}) {
  const list = [
    customer.contact,
    ...(Array.isArray(customer.extraContacts)
      ? customer.extraContacts.map((ec) => ec?.phone)
      : []),
  ]
    .map((s) => String(s || "").trim())
    .filter(Boolean);
  return list.join(", ");
}

function formatTimestamp(val) {
  if (!val) return "";
  try {
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toLocaleString("en-IN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    });
  } catch {
    return String(val);
  }
}

// Exact 24-column row builder matching frontend/src/utils/storage.js MASTER_EXCEL_HEADERS
export function buildDeliveredSheetRowsFromRecords(records = []) {
  const rows = [];
  for (const rec of Array.isArray(records) ? records : []) {
    if (!rec) continue;
    const recId = String(rec.recordId || rec.id || "").trim();
    if (!recId || recId.startsWith("LOCAL-")) continue;

    const c = rec.customer || {};
    const am =
      c.accountManager === "Other"
        ? c.accountManagerOther
        : c.accountManager || c.resolvedAccountManager || "";
    const amEmail =
      c.accountManagerEmail === "Other"
        ? c.accountManagerEmailOther
        : c.accountManagerEmail || c.resolvedAccountManagerEmail || "";
    const dhsRep =
      rec.dhsRepresentative ||
      rec.acceptance?.representativeName ||
      rec.acceptance?.dhsRep ||
      "";
    const fallbackStatus = rec.status === "DRAFT" ? "SAVED" : rec.status || "SAVED";
    const vms = Array.isArray(rec.vms) && rec.vms.length > 0 ? rec.vms : [{}];

    for (const vm of vms) {
      const rawSt = vm?.status || fallbackStatus;
      const status = rawSt === "DRAFT" ? "SAVED" : rawSt;
      if (String(status).toUpperCase() !== "DELIVERED") continue;

      const deliveredAt = formatTimestamp(
        vm?.deliveredAt || rec?.deliveredAt || rec?.updatedAt || new Date().toISOString()
      );
      const os = vm?.os === "Other" ? vm?.osOther : vm?.os || vm?.resolvedOs || "";
      const cpu = vm?.cpu === "Other" ? vm?.cpuOther : vm?.cpu || vm?.resolvedCpu || "";
      const ram = vm?.ram === "Other" ? vm?.ramOther : vm?.ram || vm?.resolvedRam || "";
      const storage =
        calcTotalStorageBackend(vm?.drives) || String(vm?.totalStorage || vm?.storage || "");
      const drivesText = formatDrivesList(vm?.drives);

      const custName = `${c.title || ""} ${c.name || ""}`.trim();
      const hasAnyData = custName || vm?.hostName || vm?.publicIp;
      if (!hasAnyData) continue;

      rows.push([
        recId,
        "DELIVERED",
        custName,
        am || "",
        amEmail || "",
        formatContacts(c),
        c.email || "",
        c.orderRef || "",
        c.ticketId || "",
        c.serviceType || "",
        c.deliveryDate || "",
        vm?.hostName || "",
        os || "",
        vm?.publicIp || "",
        vm?.privateIp || "",
        cpu || "",
        ram || "",
        storage || "",
        vm?.customerId || "",
        drivesText || "",
        vm?.username || "",
        vm?.password || "",
        dhsRep || "",
        deliveredAt,
      ]);
    }
  }
  return rows;
}

export function buildAllStatusSheetRowsFromRecord(rec) {
  if (!rec) return [];
  const recId = String(rec.recordId || rec.id || "").trim();
  if (!recId || recId.startsWith("LOCAL-")) return [];
  const c = rec.customer || {};
  const am =
    c.accountManager === "Other"
      ? c.accountManagerOther
      : c.accountManager || c.resolvedAccountManager || "";
  const amEmail =
    c.accountManagerEmail === "Other"
      ? c.accountManagerEmailOther
      : c.accountManagerEmail || c.resolvedAccountManagerEmail || "";
  const dhsRep =
    rec.dhsRepresentative ||
    rec.acceptance?.representativeName ||
    rec.acceptance?.dhsRep ||
    "";
  const fallbackStatus = rec.status === "DRAFT" ? "SAVED" : rec.status || "SAVED";
  const vms = Array.isArray(rec.vms) && rec.vms.length > 0 ? rec.vms : [{}];

  return vms.map((vm) => {
    const rawSt = vm?.status || fallbackStatus;
    const status = rawSt === "DRAFT" ? "SAVED" : rawSt;
    const deliveredAt = formatTimestamp(
      status === "DELIVERED"
        ? vm?.deliveredAt || rec?.deliveredAt || rec?.updatedAt || new Date().toISOString()
        : vm?.updatedAt || rec?.updatedAt || new Date().toISOString()
    );
    const os = vm?.os === "Other" ? vm?.osOther : vm?.os || vm?.resolvedOs || "";
    const cpu = vm?.cpu === "Other" ? vm?.cpuOther : vm?.cpu || vm?.resolvedCpu || "";
    const ram = vm?.ram === "Other" ? vm?.ramOther : vm?.ram || vm?.resolvedRam || "";
    const storage =
      calcTotalStorageBackend(vm?.drives) || String(vm?.totalStorage || vm?.storage || "");
    const drivesText = formatDrivesList(vm?.drives);
    const custName = `${c.title || ""} ${c.name || ""}`.trim();

    return [
      recId,
      status,
      custName,
      am || "",
      amEmail || "",
      formatContacts(c),
      c.email || "",
      c.orderRef || "",
      c.ticketId || "",
      c.serviceType || "",
      c.deliveryDate || "",
      vm?.hostName || "",
      os || "",
      vm?.publicIp || "",
      vm?.privateIp || "",
      cpu || "",
      ram || "",
      storage || "",
      vm?.customerId || "",
      drivesText || "",
      vm?.username || "",
      vm?.password || "",
      dhsRep || "",
      deliveredAt,
    ];
  });
}

export async function getSheetDeletionFlag() {
  const doc = await PortalSettings.findOne({ key: FEATURE_FLAGS_SETTINGS_KEY }).lean();
  // Explicitly defaults to FALSE (keep deleted rows & mark "DELETED (IP Free)")
  return doc?.removeDeletedFromSheets === true;
}

export async function getGoogleSheetConfig({ includeSecret = false } = {}) {
  const [doc, flagsDoc] = await Promise.all([
    PortalSettings.findOne({ key: GOOGLE_SHEET_SETTINGS_KEY }).lean(),
    PortalSettings.findOne({ key: FEATURE_FLAGS_SETTINGS_KEY }).lean(),
  ]);
  const webhookUrl = String(doc?.googleSheetWebhookUrl || process.env.GOOGLE_SHEET_WEBHOOK_URL || "").trim();
  const secret = String(doc?.googleSheetSecret || process.env.GOOGLE_SHEET_SECRET || "").trim();
  const sheetUrl = String(doc?.googleSheetUrl || process.env.GOOGLE_SHEET_URL || "").trim();
  const tabName = String(doc?.googleSheetTabName || DEFAULT_GOOGLE_SHEET_TAB).trim() || DEFAULT_GOOGLE_SHEET_TAB;
  const enabled = Boolean(doc?.googleSheetEnabled);
  const configured = Boolean(webhookUrl && secret);
  const removeDeletedFromSheets = flagsDoc?.removeDeletedFromSheets === true;

  const base = {
    enabled,
    configured,
    webhookUrl,
    hasSecret: Boolean(secret),
    sheetUrl,
    tabName,
    removeDeletedFromSheets,
    lastSyncedAt: doc?.googleSheetLastSyncedAt
      ? new Date(doc.googleSheetLastSyncedAt).toISOString()
      : null,
    lastError: String(doc?.googleSheetLastError || ""),
    lastRowCount: Number(doc?.googleSheetLastRowCount || 0),
  };
  if (includeSecret) {
    return { ...base, secret };
  }
  return base;
}

async function postToAppsScript(webhookUrl, payload, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      redirect: "follow",
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(
        res.ok
          ? "Google Apps Script returned non-JSON response. Make sure Web App access is set to 'Anyone'."
          : `Google Sheet webhook HTTP ${res.status}`
      );
    }
    if (!parsed || parsed.ok !== true) {
      throw new Error(parsed?.error || "Google Sheet sync returned an error.");
    }
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

async function persistSyncOutcome({ ok, error = "", rowCount = null, spreadsheetUrl = "" }) {
  const patch = {
    googleSheetLastError: ok ? "" : String(error || "Sync failed"),
  };
  if (ok) {
    patch.googleSheetLastSyncedAt = new Date();
  }
  if (typeof rowCount === "number" && Number.isFinite(rowCount)) {
    patch.googleSheetLastRowCount = rowCount;
  }
  if (spreadsheetUrl && String(spreadsheetUrl).trim()) {
    patch.googleSheetUrl = String(spreadsheetUrl).trim();
  }
  await PortalSettings.findOneAndUpdate(
    { key: GOOGLE_SHEET_SETTINGS_KEY },
    { $set: patch },
    { upsert: true }
  ).catch(() => {});
}

export async function pingGoogleSheet({ webhookUrl = "", secret = "", tabName = "" } = {}) {
  const cfg = await getGoogleSheetConfig({ includeSecret: true });
  const targetUrl = String(webhookUrl || cfg.webhookUrl || "").trim();
  const targetSecret = String(secret || cfg.secret || "").trim();
  const targetTab = String(tabName || cfg.tabName || DEFAULT_GOOGLE_SHEET_TAB).trim();

  if (!targetUrl) {
    throw new Error("Enter the Google Apps Script Web App URL first.");
  }
  if (!targetSecret) {
    throw new Error("Enter the Secret Token matching your Apps Script.");
  }

  const res = await postToAppsScript(targetUrl, {
    action: "ping",
    secret: targetSecret,
    tabName: targetTab,
  });

  await persistSyncOutcome({
    ok: true,
    rowCount: typeof res.rowCount === "number" ? res.rowCount : null,
    spreadsheetUrl: res.spreadsheetUrl || "",
  });

  return res;
}

export async function syncDeliveredRecordToGoogleSheet(record) {
  try {
    const cfg = await getGoogleSheetConfig({ includeSecret: true });
    if (!cfg.enabled || !cfg.configured) return { skipped: true };

    const rows = buildDeliveredSheetRowsFromRecords([record]);
    if (rows.length === 0) return { skipped: true };

    const res = await postToAppsScript(cfg.webhookUrl, {
      action: "upsert",
      secret: cfg.secret,
      tabName: cfg.tabName,
      rows,
    });

    await persistSyncOutcome({
      ok: true,
      rowCount: typeof res.rowCount === "number" ? res.rowCount : null,
      spreadsheetUrl: res.spreadsheetUrl || "",
    });
    return { ok: true, ...res };
  } catch (err) {
    await persistSyncOutcome({ ok: false, error: err.message });
    console.warn("[GoogleSheetSync] upsert warning:", err.message);
    return { ok: false, error: err.message };
  }
}

export async function syncRevertedVmStatusToGoogleSheet(record, vmIndex = null) {
  try {
    const cfg = await getGoogleSheetConfig({ includeSecret: true });
    if (!cfg.enabled || !cfg.configured) return { skipped: true };

    const allRows = buildAllStatusSheetRowsFromRecord(record);
    const rows =
      typeof vmIndex === "number" && vmIndex >= 0 && vmIndex < allRows.length
        ? [allRows[vmIndex]]
        : allRows;
    if (rows.length === 0) return { skipped: true };

    const res = await postToAppsScript(cfg.webhookUrl, {
      action: "upsert",
      secret: cfg.secret,
      tabName: cfg.tabName,
      rows,
    });
    await persistSyncOutcome({
      ok: true,
      rowCount: typeof res.rowCount === "number" ? res.rowCount : null,
      spreadsheetUrl: res.spreadsheetUrl || "",
    });
    return { ok: true, ...res };
  } catch (err) {
    await persistSyncOutcome({ ok: false, error: err.message });
    console.warn("[GoogleSheetSync] status update warning:", err.message);
    return { ok: false, error: err.message };
  }
}

export async function syncDeletedVmsToGoogleSheet({ targets = [], deleteAll = false } = {}) {
  try {
    const cfg = await getGoogleSheetConfig({ includeSecret: true });
    if (!cfg.enabled || !cfg.configured) return { skipped: true };
    if (!deleteAll && (!Array.isArray(targets) || targets.length === 0)) {
      return { skipped: true };
    }

    const res = await postToAppsScript(cfg.webhookUrl, {
      action: "delete",
      secret: cfg.secret,
      tabName: cfg.tabName,
      targets,
      deleteAll: Boolean(deleteAll),
      removeDeletedRows: Boolean(cfg.removeDeletedFromSheets),
    });

    await persistSyncOutcome({
      ok: true,
      rowCount: typeof res.rowCount === "number" ? res.rowCount : null,
      spreadsheetUrl: res.spreadsheetUrl || "",
    });
    return { ok: true, ...res };
  } catch (err) {
    await persistSyncOutcome({ ok: false, error: err.message });
    console.warn("[GoogleSheetSync] delete warning:", err.message);
    return { ok: false, error: err.message };
  }
}

export async function syncAllDeliveredToGoogleSheet(records = []) {
  const cfg = await getGoogleSheetConfig({ includeSecret: true });
  if (!cfg.configured) {
    throw new Error("Configure Google Sheet Web App URL and Secret Token first.");
  }
  const rows = buildDeliveredSheetRowsFromRecords(records);
  try {
    const res = await postToAppsScript(
      cfg.webhookUrl,
      {
        action: "fullSync",
        secret: cfg.secret,
        tabName: cfg.tabName,
        rows,
        removeDeletedRows: Boolean(cfg.removeDeletedFromSheets),
      },
      35000
    );
    await persistSyncOutcome({
      ok: true,
      rowCount: typeof res.rowCount === "number" ? res.rowCount : rows.length,
      spreadsheetUrl: res.spreadsheetUrl || "",
    });
    return res;
  } catch (err) {
    await persistSyncOutcome({ ok: false, error: err.message });
    throw err;
  }
}
