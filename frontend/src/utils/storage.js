import JSZip from "jszip";
import { calcTotalStorage } from "../constants/defaults";

export function simpleHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export const EXCEL_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const EXCEL_PICKER_TYPES = [
  {
    description: "Microsoft Excel Workbook (.xlsx)",
    accept: {
      [EXCEL_MIME]: [".xlsx"],
    },
  },
];

export const DELETED_VM_STATUS_LABEL = "DELETED (IP Free)";

export const MASTER_EXCEL_HEADERS = [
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
  "Delivered At",
];

const COL_RECORD_ID = 0;
const COL_STATUS = 1;
const COL_CUSTOMER_NAME = 2;
const COL_HOST_NAME = 11;
const COL_PUBLIC_IP = 13;
const COL_PRIVATE_IP = 14;

function formatDrivesList(drives = []) {
  return (drives || [])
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

function recordToExcelRows(rec) {
  const c = rec?.customer || {};
  const am = c.accountManager === "Other" ? c.accountManagerOther : c.accountManager;
  const amEmail =
    c.accountManagerEmail === "Other" ? c.accountManagerEmailOther : c.accountManagerEmail;
  const vms = rec?.vms?.length ? rec.vms : [{}];
  const recId = String(rec?.id || rec?.recordId || "").trim();
  const fallbackStatus = rec?.status === "DRAFT" ? "SAVED" : rec?.status || "SAVED";

  return vms.map((vm) => {
    const rawVmStatus = vm?.status || fallbackStatus;
    const status = rawVmStatus === "DRAFT" ? "SAVED" : rawVmStatus;
    const deliveredAt = formatTimestamp(
      status === "DELIVERED"
        ? vm?.deliveredAt || rec?.deliveredAt || rec?.updatedAt || new Date().toISOString()
        : vm?.updatedAt || rec?.updatedAt || new Date().toISOString()
    );
    const os = vm.os === "Other" ? vm.osOther : vm.os;
    const cpu = vm.cpu === "Other" ? vm.cpuOther : vm.cpu;
    const ram = vm.ram === "Other" ? vm.ramOther : vm.ram;
    const storage = calcTotalStorage(vm.drives);
    const drivesText = formatDrivesList(vm.drives);

    return [
      recId,
      status,
      `${c.title || ""} ${c.name || ""}`.trim(),
      am || "",
      amEmail || "",
      formatContacts(c),
      c.email || "",
      c.orderRef || "",
      c.ticketId || "",
      c.serviceType || "",
      c.deliveryDate || "",
      vm.hostName || "",
      os || "",
      vm.publicIp || "",
      vm.privateIp || "",
      cpu || "",
      ram || "",
      storage || "",
      vm.customerId || "",
      drivesText || "",
      vm.username || "",
      vm.password || "",
      rec?.acceptance?.representativeName || rec?.dhsRepresentative || "",
      deliveredAt,
    ];
  });
}

function normVal(v) {
  return String(v ?? "").trim().toLowerCase();
}

function normalizeRowLen(row) {
  const out = new Array(MASTER_EXCEL_HEADERS.length).fill("");
  if (Array.isArray(row)) {
    for (let i = 0; i < MASTER_EXCEL_HEADERS.length; i++) {
      out[i] = row[i] !== undefined && row[i] !== null ? String(row[i]) : "";
    }
  }
  return out;
}

// Key by (Record ID + Public IP / Hostname / Private IP) so reusing a freed IP for a new Record ID
// keeps the old "DELETED (IP Free)" history row AND adds the new "DELIVERED" row cleanly.
function makeRowIdentityKey(row, fallbackIdx = 0) {
  const recId = normVal(row[COL_RECORD_ID]);
  const pubIp = normVal(row[COL_PUBLIC_IP]);
  const host = normVal(row[COL_HOST_NAME]);
  const privIp = normVal(row[COL_PRIVATE_IP]);
  if (recId) {
    return `${recId}::${pubIp || host || privIp || `vm${fallbackIdx}`}`;
  }
  if (pubIp) return `ip::${pubIp}`;
  return `row::${fallbackIdx}`;
}

function buildDeduplicatedRows(records = [], { existingRows = [], removeDeletedRows = false } = {}) {
  const activeRows = [];
  const activeKeyMap = new Map();

  const upsertActive = (arr, vmIdx) => {
    const clean = normalizeRowLen(arr);
    const key = makeRowIdentityKey(clean, vmIdx);
    if (activeKeyMap.has(key)) {
      activeRows[activeKeyMap.get(key)] = clean;
    } else {
      activeKeyMap.set(key, activeRows.length);
      activeRows.push(clean);
    }
  };

  (records || []).forEach((rec) => {
    const recId = String(rec?.id || rec?.recordId || "").trim();
    if (!recId || recId.startsWith("LOCAL-")) return;
    recordToExcelRows(rec).forEach((row, vmIdx) => {
      const hasAnyData = row[COL_CUSTOMER_NAME] || row[COL_HOST_NAME] || row[COL_PUBLIC_IP];
      if (hasAnyData) upsertActive(row, vmIdx);
    });
  });

  // If toggle is ON (removeDeletedRows = true) or no previous rows exist, strictly mirror active records
  if (removeDeletedRows || !Array.isArray(existingRows) || existingRows.length === 0) {
    return activeRows;
  }

  // Default behavior (removeDeletedRows = false):
  // Preserve existing Excel rows order, update active rows in-place, append new active rows,
  // and mark any DHS row missing from active MongoDB records as "DELETED (IP Free)" so IP history is never lost.
  const merged = [];
  const seenKeys = new Set();

  // Build secondary map by (recordId + hostName) in case Public IP was edited on the same active VM
  const activeByRecHost = new Map();
  activeRows.forEach((row, idx) => {
    const rid = normVal(row[COL_RECORD_ID]);
    const host = normVal(row[COL_HOST_NAME]);
    if (rid && host) activeByRecHost.set(`${rid}::${host}`, idx);
  });

  existingRows.forEach((rawEx, exIdx) => {
    const ex = normalizeRowLen(rawEx);
    const hasAnyData = ex[COL_RECORD_ID] || ex[COL_CUSTOMER_NAME] || ex[COL_HOST_NAME] || ex[COL_PUBLIC_IP];
    if (!hasAnyData) return;

    const exKey = makeRowIdentityKey(ex, exIdx);
    if (activeKeyMap.has(exKey)) {
      const freshRow = activeRows[activeKeyMap.get(exKey)];
      merged.push(freshRow);
      seenKeys.add(exKey);
      return;
    }

    const exRid = normVal(ex[COL_RECORD_ID]);
    const exHost = normVal(ex[COL_HOST_NAME]);
    if (exRid && exHost && activeByRecHost.has(`${exRid}::${exHost}`)) {
      const matchedActive = activeRows[activeByRecHost.get(`${exRid}::${exHost}`)];
      const matchedKey = makeRowIdentityKey(matchedActive, 0);
      if (!seenKeys.has(matchedKey)) {
        merged.push(matchedActive);
        seenKeys.add(matchedKey);
        return;
      }
    }

    // Row was deleted from MongoDB: keep it in Excel and mark Status as "DELETED (IP Free)"
    const isPortalRow = exRid.startsWith("dhs-");
    const curStatusUpper = String(ex[COL_STATUS] || "").trim().toUpperCase();
    if (isPortalRow && !curStatusUpper.startsWith("DELETED")) {
      ex[COL_STATUS] = DELETED_VM_STATUS_LABEL;
    }
    merged.push(ex);
    seenKeys.add(exKey);
  });

  // Append newly delivered VMs that weren't in the Excel file yet
  activeRows.forEach((row, idx) => {
    const key = makeRowIdentityKey(row, idx);
    if (!seenKeys.has(key)) {
      merged.push(row);
      seenKeys.add(key);
    }
  });

  return merged;
}

function escapeXml(val) {
  const cleaned = String(val ?? "").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "");
  return cleaned
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function colIndexToLetter(idx) {
  let out = "";
  let n = idx + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function colLetterToIndex(letters) {
  let idx = 0;
  const clean = String(letters || "").toUpperCase();
  for (let i = 0; i < clean.length; i++) {
    idx = idx * 26 + (clean.charCodeAt(i) - 64);
  }
  return idx - 1;
}

// Read existing data rows (excluding header row 1) from a linked local .xlsx file
export async function readExcelRowsFromFile(file) {
  if (!file || file.size === 0) return [];
  try {
    const buffer = await file.arrayBuffer();
    if (!buffer || buffer.byteLength === 0) return [];

    const zip = await JSZip.loadAsync(buffer);
    const parser = new DOMParser();

    const sharedStrings = [];
    const ssEntry = zip.file("xl/sharedStrings.xml");
    if (ssEntry) {
      const ssXml = await ssEntry.async("string");
      const ssDoc = parser.parseFromString(ssXml, "application/xml");
      const siNodes = ssDoc.getElementsByTagName("si");
      for (let i = 0; i < siNodes.length; i++) {
        sharedStrings.push(String(siNodes[i].textContent || ""));
      }
    }

    const sheetEntry = zip.file("xl/worksheets/sheet1.xml");
    if (!sheetEntry) return [];

    const xml = await sheetEntry.async("string");
    const doc = parser.parseFromString(xml, "application/xml");
    const rowNodes = doc.getElementsByTagName("row");
    const dataRows = [];

    for (let r = 0; r < rowNodes.length; r++) {
      const rowEl = rowNodes[r];
      const rAttr = Number(rowEl.getAttribute("r") || r + 1);
      if (rAttr === 1) continue; // Skip header row

      const rowArr = new Array(MASTER_EXCEL_HEADERS.length).fill("");
      const cells = rowEl.getElementsByTagName("c");
      let hasContent = false;

      for (let c = 0; c < cells.length; c++) {
        const cell = cells[c];
        const ref = cell.getAttribute("r") || "";
        const m = /^([A-Z]+)\d+$/i.exec(ref);
        const colIdx = m ? colLetterToIndex(m[1]) : c;
        if (colIdx < 0 || colIdx >= MASTER_EXCEL_HEADERS.length) continue;

        const cellType = cell.getAttribute("t") || "";
        let val = "";
        const isNodes = cell.getElementsByTagName("is");
        if (isNodes.length > 0) {
          val = String(isNodes[0].textContent || "");
        } else {
          const vNodes = cell.getElementsByTagName("v");
          if (vNodes.length > 0) {
            const rawV = String(vNodes[0].textContent || "");
            if (cellType === "s") {
              const sIdx = Number(rawV);
              val = Number.isInteger(sIdx) ? sharedStrings[sIdx] || "" : "";
            } else {
              val = rawV;
            }
          }
        }
        if (String(val).trim()) hasContent = true;
        rowArr[colIdx] = val;
      }

      if (hasContent) {
        dataRows.push(rowArr);
      }
    }

    return dataRows;
  } catch {
    return [];
  }
}

// Build a genuine, styled Microsoft Excel (.xlsx) workbook.
// When existingRows is passed and removeDeletedRows is false (default), deleted VMs remain in the sheet with Status "DELETED (IP Free)".
export async function buildMasterExcelBlob(
  records = [],
  { existingRows = [], removeDeletedRows = false } = {}
) {
  const dataRows = buildDeduplicatedRows(records, { existingRows, removeDeletedRows });
  const allRows = [MASTER_EXCEL_HEADERS, ...dataRows];
  const colCount = MASTER_EXCEL_HEADERS.length;
  const rowCount = allRows.length;
  const lastCol = colIndexToLetter(colCount - 1);

  const colWidths = MASTER_EXCEL_HEADERS.map((_, ci) => {
    let maxLen = 10;
    for (let r = 0; r < allRows.length; r++) {
      const len = String(allRows[r][ci] ?? "").length;
      if (len > maxLen) maxLen = len;
    }
    return Math.max(13, Math.min(44, maxLen + 4));
  });

  const colsXml = colWidths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join("");

  const rowsXml = allRows
    .map((row, rIdx) => {
      const rNum = rIdx + 1;
      const ht = rIdx === 0 ? 26 : 21;
      const isDeletedRow =
        rIdx > 0 && String(row[COL_STATUS] || "").trim().toUpperCase().startsWith("DELETED");
      const baseStyleId = rIdx === 0 ? 1 : isDeletedRow ? 4 : rIdx % 2 === 1 ? 2 : 3;
      const cellsXml = row
        .map((val, cIdx) => {
          const ref = `${colIndexToLetter(cIdx)}${rNum}`;
          const cellStyleId = isDeletedRow && cIdx === COL_STATUS ? 5 : baseStyleId;
          return `<c r="${ref}" s="${cellStyleId}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(val)}</t></is></c>`;
        })
        .join("");
      return `<row r="${rNum}" ht="${ht}" customHeight="1">${cellsXml}</row>`;
    })
    .join("");

  const sheet1Xml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<dimension ref="A1:${lastCol}${rowCount}"/>` +
    '<sheetViews><sheetView tabSelected="1" workbookViewId="0">' +
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
    "</sheetView></sheetViews>" +
    '<sheetFormatPr defaultRowHeight="20"/>' +
    `<cols>${colsXml}</cols>` +
    `<sheetData>${rowsXml}</sheetData>` +
    `<autoFilter ref="A1:${lastCol}${rowCount}"/>` +
    "</worksheet>";

  // Style IDs:
  // 0: default | 1: dark header | 2: white row | 3: light alt row
  // 4: soft red row (DELETED IP Free) | 5: bold dark red Status cell (DELETED IP Free)
  const stylesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="4">' +
    '<font><sz val="10.5"/><color rgb="FF141414"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
    '<font><sz val="10.5"/><color rgb="FF991B1B"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="10.5"/><color rgb="FF991B1B"/><name val="Calibri"/></font>' +
    "</fonts>" +
    '<fills count="5">' +
    '<fill><patternFill patternType="none"/></fill>' +
    '<fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF141414"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFAF8F7"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/><bgColor indexed="64"/></patternFill></fill>' +
    "</fills>" +
    '<borders count="2">' +
    "<border><left/><right/><top/><bottom/><diagonal/></border>" +
    "<border>" +
    '<left style="thin"><color rgb="FFE2DCDA"/></left>' +
    '<right style="thin"><color rgb="FFE2DCDA"/></right>' +
    '<top style="thin"><color rgb="FFE2DCDA"/></top>' +
    '<bottom style="thin"><color rgb="FFE2DCDA"/></bottom>' +
    "<diagonal/>" +
    "</border>" +
    "</borders>" +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="6">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="2" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
    '<xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
    "</cellXfs>" +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    "</styleSheet>";

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    "</Types>";

  const relsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    "</Relationships>";

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets><sheet name="VM Delivery Records" sheetId="1" r:id="rId1"/></sheets>' +
    "</workbook>";

  const workbookRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    "</Relationships>";

  const zip = new JSZip();
  zip.file("[Content_Types].xml", contentTypesXml);
  zip.file("_rels/.rels", relsXml);
  zip.file("xl/workbook.xml", workbookXml);
  zip.file("xl/_rels/workbook.xml.rels", workbookRelsXml);
  zip.file("xl/styles.xml", stylesXml);
  zip.file("xl/worksheets/sheet1.xml", sheet1Xml);

  const blob = await zip.generateAsync({
    type: "blob",
    mimeType: EXCEL_MIME,
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  return { blob, count: dataRows.length };
}

// Verify whether an existing local .xlsx file is completely BLANK (0 bytes or zero non-empty cells across all worksheets)
export async function isExcelFileBlank(file) {
  if (!file) return false;
  if (file.size === 0) return true; // Windows "New -> Microsoft Excel Worksheet" creates a 0-byte .xlsx

  try {
    const buffer = await file.arrayBuffer();
    if (!buffer || buffer.byteLength === 0) return true;

    const zip = await JSZip.loadAsync(buffer);
    const parser = new DOMParser();

    // Parse shared strings table if present
    const sharedStrings = [];
    const ssEntry = zip.file("xl/sharedStrings.xml");
    if (ssEntry) {
      const ssXml = await ssEntry.async("string");
      const ssDoc = parser.parseFromString(ssXml, "application/xml");
      const siNodes = ssDoc.getElementsByTagName("si");
      for (let i = 0; i < siNodes.length; i++) {
        sharedStrings.push(String(siNodes[i].textContent || "").trim());
      }
    }

    // Check every worksheet in xl/worksheets/
    const sheetPaths = Object.keys(zip.files).filter((p) =>
      /^xl\/worksheets\/sheet\d+\.xml$/i.test(p)
    );
    if (sheetPaths.length === 0) return false;

    for (const sp of sheetPaths) {
      const xml = await zip.file(sp).async("string");
      const doc = parser.parseFromString(xml, "application/xml");
      const cells = doc.getElementsByTagName("c");
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        const cellType = cell.getAttribute("t") || "";
        const fNodes = cell.getElementsByTagName("f");
        if (fNodes.length > 0 && String(fNodes[0].textContent || "").trim()) {
          return false;
        }
        const isNodes = cell.getElementsByTagName("is");
        if (isNodes.length > 0 && String(isNodes[0].textContent || "").trim()) {
          return false;
        }
        const vNodes = cell.getElementsByTagName("v");
        if (vNodes.length > 0) {
          const rawVal = String(vNodes[0].textContent || "").trim();
          if (!rawVal) continue;
          if (cellType === "s") {
            const idx = Number(rawVal);
            const resolved = Number.isInteger(idx) ? sharedStrings[idx] || "" : "";
            if (resolved.length > 0) return false;
          } else {
            return false;
          }
        }
      }
    }

    return true;
  } catch {
    // Non-empty unreadable file — treat as non-blank to protect user data
    return false;
  }
}

export async function exportRecordsToExcel(records, filename = "", opts = {}) {
  const { blob, count } = await buildMasterExcelBlob(records, opts);
  const outName =
    filename || `DHS-VM-Delivery-Records-${new Date().toISOString().slice(0, 10)}.xlsx`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = outName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return { filename: outName, count };
}

// Backwards-compatible alias
export const exportRecordsToCsv = exportRecordsToExcel;

// === IndexedDB Persistence for Linked Local Excel (.xlsx) File Handle ===
const EXCEL_DB_NAME = "dhs_excel_handle_db_v1";
const EXCEL_STORE = "handles";
const EXCEL_KEY = "master_xlsx_handle";

function openHandleDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(EXCEL_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(EXCEL_STORE)) {
        db.createObjectStore(EXCEL_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveExcelHandleToDb(handle) {
  try {
    const db = await openHandleDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(EXCEL_STORE, "readwrite");
      tx.objectStore(EXCEL_STORE).put(handle, EXCEL_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // non-fatal
  }
}

export async function loadExcelHandleFromDb() {
  try {
    const db = await openHandleDb();
    const handle = await new Promise((resolve, reject) => {
      const tx = db.transaction(EXCEL_STORE, "readonly");
      const req = tx.objectStore(EXCEL_STORE).get(EXCEL_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (handle && handle.name && !handle.name.toLowerCase().endsWith(".xlsx")) {
      return null;
    }
    return handle;
  } catch {
    return null;
  }
}

export async function clearExcelHandleFromDb() {
  try {
    const db = await openHandleDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(EXCEL_STORE, "readwrite");
      tx.objectStore(EXCEL_STORE).delete(EXCEL_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // non-fatal
  }
}
