/**
 * DHS Portal - Centralized Google Sheet Sync (Apps Script Web App)
 * Exact 24-column match with backend/src/utils/googleSheetSync.js
 * & frontend/src/utils/storage.js MASTER_EXCEL_HEADERS
 *
 * Replace the entire contents of Code.gs in your Google Sheet's Apps Script editor,
 * save (Ctrl + S), then deploy a NEW VERSION:
 *   Deploy -> Manage deployments -> Edit (pencil) -> Version: New version -> Deploy
 */

const SECRET_TOKEN = "gvAN^exBMfb,P_U.T,N3";
const DEFAULT_TAB_NAME = "VM Delivery Records";
const DELETED_STATUS_LABEL = "DELETED (IP Free)";

const HEADER_BG = "#141414";
const HEADER_FG = "#FFFFFF";
const DELETED_CELL_BG = "#FFF59D";
const DELETED_CELL_FG = "#5C4700";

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
  "Public IP Address",
  "Private IP Address",
  "CPU / vCPU",
  "RAM",
  "Storage",
  "Customer ID",
  "Drives",
  "Username",
  "Password",
  "DHS Representative",
  "Delivered At"
];

const COL_RECORD_ID = 0;
const COL_STATUS = 1;
const COL_HOST_NAME = 11;
const COL_PUBLIC_IP = 13;

function doGet(e) {
  try {
    assertAuthorized(e, null);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const tabName = (e && e.parameter && (e.parameter.tabName || e.parameter.sheetName)) || DEFAULT_TAB_NAME;
    const sheet = getOrCreateSheet(ss, tabName);
    return jsonResponse({
      ok: true,
      message: "Connected",
      spreadsheetTitle: ss.getName(),
      sheetName: sheet.getName(),
      spreadsheetUrl: ss.getUrl(),
      rowCount: Math.max(0, sheet.getLastRow() - 1)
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
    const tabName = (body && (body.tabName || body.sheetName)) || DEFAULT_TAB_NAME;
    const sheet = getOrCreateSheet(ss, tabName);

    const action = String((body && body.action) || "").toLowerCase().trim();
    const removeDeletedRows = Boolean(body && (body.removeDeletedRows || body.removeDeleted));

    if (action === "ping" || action === "test") {
      styleHeader(sheet);
      return jsonResponse({
        ok: true,
        message: "Connected",
        spreadsheetTitle: ss.getName(),
        sheetName: sheet.getName(),
        spreadsheetUrl: ss.getUrl(),
        rowCount: Math.max(0, sheet.getLastRow() - 1)
      });
    }

    if (action === "delete") {
      const targets = Array.isArray(body.targets) ? body.targets : [];
      const deleteAll = Boolean(body.deleteAll);
      const res = handleDeleteTargets(sheet, targets, deleteAll, removeDeletedRows);
      return jsonResponse({
        ok: true,
        ...res,
        spreadsheetUrl: ss.getUrl(),
        rowCount: Math.max(0, sheet.getLastRow() - 1)
      });
    }

    if (action === "upsert") {
      const rows = Array.isArray(body.rows) ? body.rows : [];
      const res = upsertRowsByIp(sheet, rows);
      return jsonResponse({
        ok: true,
        ...res,
        spreadsheetUrl: ss.getUrl(),
        rowCount: Math.max(0, sheet.getLastRow() - 1)
      });
    }

    if (action === "fullsync") {
      const rows = Array.isArray(body.rows) ? body.rows : [];
      const res = fullSyncByIp(sheet, rows, removeDeletedRows);
      return jsonResponse({
        ok: true,
        ...res,
        spreadsheetUrl: ss.getUrl(),
        rowCount: Math.max(0, sheet.getLastRow() - 1)
      });
    }

    return jsonResponse({ ok: false, error: "Unknown action: " + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || String(err) });
  }
}

function getOrCreateSheet(ss, name) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  styleHeader(sheet);
  return sheet;
}

function styleHeader(sheet) {
  sheet.getRange(1, 1, 1, HEADERS.length)
    .setValues([HEADERS])
    .setBackground(HEADER_BG)
    .setFontColor(HEADER_FG)
    .setFontWeight("bold")
    .setVerticalAlignment("middle");
  sheet.setFrozenRows(1);
  sheet.setRowHeight(1, 28);
}

function styleStatusCellOnly(sheet, rowIndex, isDeleted) {
  const numCols = HEADERS.length;
  // Keep full row background clean; color ONLY the Status cell
  sheet.getRange(rowIndex, 1, 1, numCols).setBackground(null);

  const statusCell = sheet.getRange(rowIndex, COL_STATUS + 1);
  if (isDeleted) {
    statusCell
      .setValue(DELETED_STATUS_LABEL)
      .setBackground(DELETED_CELL_BG)
      .setFontColor(DELETED_CELL_FG)
      .setFontWeight("bold");
  } else {
    statusCell
      .setBackground(null)
      .setFontColor("#141414")
      .setFontWeight("normal");
  }
}

function normalizeRow(raw) {
  const out = new Array(HEADERS.length).fill("");
  if (Array.isArray(raw)) {
    for (let i = 0; i < HEADERS.length; i++) {
      out[i] = raw[i] === undefined || raw[i] === null ? "" : String(raw[i]);
    }
  }
  return out;
}

function norm(v) {
  return String(v || "").trim().toLowerCase();
}

function readExistingRows(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  return sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues().map(normalizeRow);
}

// Match row strictly by Public IP first so re-delivering a freed IP updates the SAME row without duplicates
function findExistingIndex(existingRows, incomingRow) {
  const pubIp = norm(incomingRow[COL_PUBLIC_IP]);
  const recId = norm(incomingRow[COL_RECORD_ID]);
  const host = norm(incomingRow[COL_HOST_NAME]);

  if (pubIp) {
    for (let i = 0; i < existingRows.length; i++) {
      if (norm(existingRows[i][COL_PUBLIC_IP]) === pubIp) return i;
    }
  }
  if (recId && host) {
    for (let i = 0; i < existingRows.length; i++) {
      if (norm(existingRows[i][COL_RECORD_ID]) === recId && norm(existingRows[i][COL_HOST_NAME]) === host) {
        return i;
      }
    }
  }
  return -1;
}

function upsertRowsByIp(sheet, incomingList) {
  const existingRows = readExistingRows(sheet);
  let inserted = 0;
  let updated = 0;

  for (let i = 0; i < incomingList.length; i++) {
    const row = normalizeRow(incomingList[i]);
    const idx = findExistingIndex(existingRows, row);
    const isDeleted = norm(row[COL_STATUS]).indexOf("deleted") !== -1;

    if (idx >= 0) {
      const sheetRowNum = idx + 2;
      existingRows[idx] = row;
      sheet.getRange(sheetRowNum, 1, 1, HEADERS.length).setValues([row]);
      styleStatusCellOnly(sheet, sheetRowNum, isDeleted);
      updated++;
    } else {
      existingRows.push(row);
      const sheetRowNum = existingRows.length + 1;
      sheet.getRange(sheetRowNum, 1, 1, HEADERS.length).setValues([row]);
      styleStatusCellOnly(sheet, sheetRowNum, isDeleted);
      inserted++;
    }
  }
  return { inserted, updated };
}

function handleDeleteTargets(sheet, targets, deleteAll, removeDeletedRows) {
  const existingRows = readExistingRows(sheet);
  if (existingRows.length === 0) return { markedDeleted: 0, removed: 0 };

  let markedDeleted = 0;
  let removed = 0;
  const rowsToDeleteBottomUp = [];

  for (let i = 0; i < existingRows.length; i++) {
    const row = existingRows[i];
    const rId = norm(row[COL_RECORD_ID]);
    const rIp = norm(row[COL_PUBLIC_IP]);
    const rHost = norm(row[COL_HOST_NAME]);

    let matched = Boolean(deleteAll);
    if (!matched) {
      for (let t = 0; t < targets.length; t++) {
        const tgt = targets[t] || {};
        const tIp = norm(tgt.publicIp);
        const tId = norm(tgt.recordId);
        const tHost = norm(tgt.hostName);

        if (tgt.matchWholeRecord && tId && rId === tId) {
          matched = true;
          break;
        }
        if (tIp && rIp === tIp) {
          matched = true;
          break;
        }
        if (tId && rId === tId && (!tHost || rHost === tHost)) {
          matched = true;
          break;
        }
      }
    }

    if (matched) {
      const sheetRowNum = i + 2;
      if (removeDeletedRows) {
        rowsToDeleteBottomUp.push(sheetRowNum);
      } else {
        styleStatusCellOnly(sheet, sheetRowNum, true);
        markedDeleted++;
      }
    }
  }

  for (let i = rowsToDeleteBottomUp.length - 1; i >= 0; i--) {
    sheet.deleteRow(rowsToDeleteBottomUp[i]);
    removed++;
  }

  return { markedDeleted, removed };
}

function fullSyncByIp(sheet, incomingList, removeDeletedRows) {
  const existingRows = readExistingRows(sheet);
  const incomingRows = incomingList.map(normalizeRow);
  const matchedExistingIdx = {};
  let inserted = 0;
  let updated = 0;
  let markedDeleted = 0;

  for (let i = 0; i < incomingRows.length; i++) {
    const row = incomingRows[i];
    const idx = findExistingIndex(existingRows, row);
    if (idx >= 0) {
      existingRows[idx] = row;
      matchedExistingIdx[idx] = true;
      updated++;
    } else {
      existingRows.push(row);
      matchedExistingIdx[existingRows.length - 1] = true;
      inserted++;
    }
  }

  const finalRows = [];
  for (let i = 0; i < existingRows.length; i++) {
    const row = existingRows[i];
    if (matchedExistingIdx[i]) {
      finalRows.push(row);
    } else if (!removeDeletedRows) {
      if (norm(row[COL_STATUS]).indexOf("deleted") === -1) {
        row[COL_STATUS] = DELETED_STATUS_LABEL;
        markedDeleted++;
      }
      finalRows.push(row);
    }
  }

  if (sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.max(sheet.getLastColumn(), HEADERS.length))
      .clearContent()
      .setBackground(null);
  }

  if (finalRows.length > 0) {
    sheet.getRange(2, 1, finalRows.length, HEADERS.length).setValues(finalRows);
    for (let i = 0; i < finalRows.length; i++) {
      const isDeleted = norm(finalRows[i][COL_STATUS]).indexOf("deleted") !== -1;
      styleStatusCellOnly(sheet, i + 2, isDeleted);
    }
  }

  styleHeader(sheet);
  return { inserted, updated, markedDeleted };
}

function parseBody(e) {
  if (!e || !e.postData || !e.postData.contents) {
    return (e && e.parameter) ? Object.assign({}, e.parameter) : {};
  }
  try {
    return JSON.parse(e.postData.contents) || {};
  } catch (_) {
    return (e && e.parameter) ? Object.assign({}, e.parameter) : {};
  }
}

function assertAuthorized(e, body) {
  const expected = String(SECRET_TOKEN || "").trim();
  const params = Object.assign(
    {},
    (e && e.parameter) || {},
    (body && typeof body === "object" && !Array.isArray(body)) ? body : {}
  );
  const keys = ["secret", "token", "secretToken", "apiKey", "key", "authToken"];
  let received = "";
  for (let i = 0; i < keys.length; i++) {
    const val = params[keys[i]];
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      received = String(val).trim();
      break;
    }
  }
  if (received !== expected) {
    throw new Error("Unauthorized: invalid SECRET_TOKEN");
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
