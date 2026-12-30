/**
 * DHS Portal - Centralized Google Sheet Sync (Apps Script Web App)
 *
 * Replace the entire contents of Code.gs in your Google Sheet's Apps Script editor,
 * save (Ctrl + S), then deploy a NEW VERSION:
 *   Deploy -> Manage deployments -> Edit (pencil) -> Version: New version -> Deploy
 *
 * Includes:
 * - Strict SECRET_TOKEN verification
 * - Status normalization: converts any "DELIVERED DELETED (IP Free)" / "DELETED" variant
 *   to exact "DELETED (IP Free)"
 * - Soft yellow highlight (#FFF59D) on deleted rows + bold dark-amber status text (#5C4700)
 * - Automatic cleanup helper: run fixExistingDeletedRows() once to fix existing rows
 * - Real-time upsert, delete, and fullSync handlers
 */

const SECRET_TOKEN = "gvAN^exBMfb,P_U.T,N3";
const DEFAULT_TAB_NAME = "VM Delivery Records";
const DELETED_STATUS_LABEL = "DELETED (IP Free)";
const DELETED_ROW_BG = "#FFF59D";
const DELETED_TEXT_COLOR = "#5C4700";

// Exact 24 columns matching DHS Portal's Local Excel (.xlsx) workbook
const HEADERS = [
  "Record ID",
  "Status",
  "Customer Name",
  "Account Manager",
  "Account Manager Email",
  "Customer Contact",
  "Customer Email",
  "Order / Ref No.",
  "Ticket ID",
  "Service Type",
  "Date of Delivery",
  "VM / Host Name",
  "Operating System",
  "vCPU",
  "RAM (GB)",
  "Storage (GB)",
  "Public IP",
  "Private IP",
  "VLAN / Subnet",
  "Gateway / DNS",
  "Backup / Snapshot",
  "Billing Cycle",
  "Expiry Date",
  "Notes / Remarks",
];

function doGet(e) {
  try {
    assertAuthorized(e);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = getOrCreateSheet(ss, DEFAULT_TAB_NAME);
    return jsonResponse({
      ok: true,
      message: "Connected",
      sheetName: sheet.getName(),
      spreadsheetUrl: ss.getUrl(),
      rows: Math.max(0, sheet.getLastRow() - 1),
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || String(err) });
  }
}

function doPost(e) {
  try {
    const body = parseBody(e);
    assertAuthorized(e, body);

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const tabName = (body && body.tabName) || DEFAULT_TAB_NAME;
    const sheet = getOrCreateSheet(ss, tabName);

    const action = String((body && body.action) || "upsert").toLowerCase();
    const removeDeleted = Boolean(body && body.removeDeleted);

    if (action === "ping" || action === "test") {
      return jsonResponse({
        ok: true,
        message: "Connected",
        sheetName: sheet.getName(),
        spreadsheetUrl: ss.getUrl(),
      });
    }

    if (action === "fullsync" && Array.isArray(body.records)) {
      syncAllRecords(sheet, body.records, removeDeleted);
      return jsonResponse({ ok: true, synced: body.records.length });
    }

    if (action === "delete") {
      const record = body.record || body;
      handleDeleteRecord(sheet, record, removeDeleted);
      return jsonResponse({ ok: true, action: "delete" });
    }

    // Default: single upsert / status update
    const record = body.record || body;
    upsertSingleRecord(sheet, record, removeDeleted);
    return jsonResponse({ ok: true, action: "upsert" });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || String(err) });
  }
}

/**
 * Run this function manually once from the Apps Script editor (Run button)
 * to fix any existing rows that show "DELIVERED DELETED (IP Free)" and highlight them yellow.
 */
function fixExistingDeletedRows() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(DEFAULT_TAB_NAME);
  if (!sheet || sheet.getLastRow() < 2) return;

  const lastRow = sheet.getLastRow();
  const statusCol = HEADERS.indexOf("Status") + 1;
  const values = sheet.getRange(2, statusCol, lastRow - 1, 1).getValues();

  for (let i = 0; i < values.length; i++) {
    const st = String(values[i][0] || "").toUpperCase();
    if (st.includes("DELETED") || st.includes("IP FREE")) {
      styleDeletedRow(sheet, i + 2);
    }
  }
}

function parseBody(e) {
  if (!e || !e.postData || !e.postData.contents) return {};
  return JSON.parse(e.postData.contents);
}

function assertAuthorized(e, body) {
  const token =
    (body && (body.token || body.secretToken)) ||
    (e && e.parameter && (e.parameter.token || e.parameter.secretToken)) ||
    "";
  if (!SECRET_TOKEN || token !== SECRET_TOKEN) {
    throw new Error("Unauthorized: invalid SECRET_TOKEN");
  }
}

function getOrCreateSheet(ss, name) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight("bold");
  }
  return sheet;
}

function normalizeStatus(rawStatus, isDeleted) {
  const val = String(rawStatus || "").trim();
  const upper = val.toUpperCase();
  if (isDeleted || upper.includes("DELETED") || upper.includes("IP FREE")) {
    return DELETED_STATUS_LABEL;
  }
  return val || "DELIVERED";
}

function buildKey(rowObj) {
  const recordId = String(rowObj["Record ID"] || rowObj.recordId || "").trim();
  const publicIp = String(rowObj["Public IP"] || rowObj.publicIp || "").trim();
  return recordId + "||" + publicIp;
}

function recordToRow(rec, forceDeleted) {
  const isDeleted = Boolean(forceDeleted || rec.deleted || rec.isDeleted);
  const status = normalizeStatus(rec["Status"] || rec.status, isDeleted);

  const map = {
    "Record ID": rec["Record ID"] ?? rec.recordId ?? "",
    Status: status,
    "Customer Name": rec["Customer Name"] ?? rec.customerName ?? "",
    "Account Manager": rec["Account Manager"] ?? rec.accountManager ?? "",
    "Account Manager Email":
      rec["Account Manager Email"] ?? rec.accountManagerEmail ?? "",
    "Customer Contact": rec["Customer Contact"] ?? rec.customerContact ?? "",
    "Customer Email": rec["Customer Email"] ?? rec.customerEmail ?? "",
    "Order / Ref No.": rec["Order / Ref No."] ?? rec.orderRef ?? "",
    "Ticket ID": rec["Ticket ID"] ?? rec.ticketId ?? "",
    "Service Type": rec["Service Type"] ?? rec.serviceType ?? "",
    "Date of Delivery": rec["Date of Delivery"] ?? rec.dateOfDelivery ?? "",
    "VM / Host Name": rec["VM / Host Name"] ?? rec.vmName ?? rec.hostName ?? "",
    "Operating System": rec["Operating System"] ?? rec.os ?? "",
    vCPU: rec["vCPU"] ?? rec.vcpu ?? "",
    "RAM (GB)": rec["RAM (GB)"] ?? rec.ramGb ?? "",
    "Storage (GB)": rec["Storage (GB)"] ?? rec.storageGb ?? "",
    "Public IP": rec["Public IP"] ?? rec.publicIp ?? "",
    "Private IP": rec["Private IP"] ?? rec.privateIp ?? "",
    "VLAN / Subnet": rec["VLAN / Subnet"] ?? rec.vlanSubnet ?? "",
    "Gateway / DNS": rec["Gateway / DNS"] ?? rec.gatewayDns ?? "",
    "Backup / Snapshot": rec["Backup / Snapshot"] ?? rec.backupSnapshot ?? "",
    "Billing Cycle": rec["Billing Cycle"] ?? rec.billingCycle ?? "",
    "Expiry Date": rec["Expiry Date"] ?? rec.expiryDate ?? "",
    "Notes / Remarks": rec["Notes / Remarks"] ?? rec.notes ?? "",
  };

  return HEADERS.map((h) => map[h] ?? "");
}

function findRowIndexByKey(sheet, key) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  const recCol = HEADERS.indexOf("Record ID") + 1;
  const ipCol = HEADERS.indexOf("Public IP") + 1;
  const recIds = sheet.getRange(2, recCol, lastRow - 1, 1).getValues();
  const ips = sheet.getRange(2, ipCol, lastRow - 1, 1).getValues();

  for (let i = 0; i < recIds.length; i++) {
    const existingKey =
      String(recIds[i][0] || "").trim() + "||" + String(ips[i][0] || "").trim();
    if (existingKey === key) return i + 2;
  }
  return -1;
}

function styleDeletedRow(sheet, rowIndex) {
  const statusCol = HEADERS.indexOf("Status") + 1;
  const rowRange = sheet.getRange(rowIndex, 1, 1, HEADERS.length);
  rowRange.setBackground(DELETED_ROW_BG);
  sheet
    .getRange(rowIndex, statusCol)
    .setValue(DELETED_STATUS_LABEL)
    .setBackground(DELETED_ROW_BG)
    .setFontColor(DELETED_TEXT_COLOR)
    .setFontWeight("bold");
}

function clearDeletedRowStyle(sheet, rowIndex) {
  const rowRange = sheet.getRange(rowIndex, 1, 1, HEADERS.length);
  rowRange.setBackground(null);
  const statusCol = HEADERS.indexOf("Status") + 1;
  sheet
    .getRange(rowIndex, statusCol)
    .setFontColor(null)
    .setFontWeight("normal");
}

function upsertSingleRecord(sheet, rec, removeDeleted) {
  const isDeleted =
    normalizeStatus(
      rec["Status"] || rec.status,
      rec.deleted || rec.isDeleted,
    ) === DELETED_STATUS_LABEL;
  const key = buildKey(rec);
  const rowIndex = findRowIndexByKey(sheet, key);

  if (isDeleted && removeDeleted) {
    if (rowIndex > 1) sheet.deleteRow(rowIndex);
    return;
  }

  const rowValues = recordToRow(rec, isDeleted);
  if (rowIndex > 1) {
    sheet.getRange(rowIndex, 1, 1, HEADERS.length).setValues([rowValues]);
    if (isDeleted) styleDeletedRow(sheet, rowIndex);
    else clearDeletedRowStyle(sheet, rowIndex);
  } else {
    const targetRow = sheet.getLastRow() + 1;
    sheet.getRange(targetRow, 1, 1, HEADERS.length).setValues([rowValues]);
    if (isDeleted) styleDeletedRow(sheet, targetRow);
  }
}

function handleDeleteRecord(sheet, rec, removeDeleted) {
  const key = buildKey(rec);
  const rowIndex = findRowIndexByKey(sheet, key);
  if (removeDeleted) {
    if (rowIndex > 1) sheet.deleteRow(rowIndex);
    return;
  }
  if (rowIndex > 1) {
    styleDeletedRow(sheet, rowIndex);
  } else {
    upsertSingleRecord(
      sheet,
      Object.assign({}, rec, { status: DELETED_STATUS_LABEL, deleted: true }),
      false,
    );
  }
}

function syncAllRecords(sheet, records, removeDeleted) {
  const existingRows =
    sheet.getLastRow() > 1
      ? sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS.length).getValues()
      : [];

  const recCol = HEADERS.indexOf("Record ID");
  const ipCol = HEADERS.indexOf("Public IP");
  const statusCol = HEADERS.indexOf("Status");

  const mapByKey = new Map();
  for (const r of existingRows) {
    const key =
      String(r[recCol] || "").trim() + "||" + String(r[ipCol] || "").trim();
    if (key !== "||") mapByKey.set(key, r);
  }

  for (const rec of records) {
    const isDeleted =
      normalizeStatus(
        rec["Status"] || rec.status,
        rec.deleted || rec.isDeleted,
      ) === DELETED_STATUS_LABEL;
    const key = buildKey(rec);
    if (isDeleted && removeDeleted) {
      mapByKey.delete(key);
      continue;
    }
    mapByKey.set(key, recordToRow(rec, isDeleted));
  }

  const finalRows = Array.from(mapByKey.values());
  if (sheet.getLastRow() > 1) {
    sheet
      .getRange(2, 1, sheet.getLastRow() - 1, HEADERS.length)
      .clearContent()
      .setBackground(null);
  }
  if (finalRows.length > 0) {
    sheet.getRange(2, 1, finalRows.length, HEADERS.length).setValues(finalRows);
    for (let i = 0; i < finalRows.length; i++) {
      const rowNum = i + 2;
      const st = String(finalRows[i][statusCol] || "");
      if (st === DELETED_STATUS_LABEL) {
        styleDeletedRow(sheet, rowNum);
      } else {
        clearDeletedRowStyle(sheet, rowNum);
      }
    }
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
