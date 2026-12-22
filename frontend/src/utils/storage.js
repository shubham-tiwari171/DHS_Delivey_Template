import { calcTotalStorage } from "../constants/defaults";

export function simpleHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export function encodePayload(payload, prefix = "DHS1:") {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  const b64 = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${prefix}${b64}`;
}

export function decodePayload(rawInput) {
  try {
    let text = String(rawInput || "").trim();
    if (!text) return null;

    if (text.includes("share=")) {
      const m = text.match(/[?&]share=([^&#\s]+)/);
      if (m) text = decodeURIComponent(m[1]);
    }
    if (text.startsWith("DHS1:") || text.startsWith("DHSR:")) {
      text = text.slice(5);
    }

    const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

export function downloadDhsFile(content, filename = "DHS-Share.dhs") {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function mergeSalesPatch(currentReport, patchPayload) {
  const incoming = patchPayload.report || patchPayload;
  const allowed = patchPayload.editableSections || { customer: true };
  const merged = { ...currentReport };

  if (allowed.customer && incoming.customer) {
    const nextCust = { ...currentReport.customer };
    Object.keys(incoming.customer).forEach((k) => {
      const val = incoming.customer[k];
      if (Array.isArray(val)) {
        if (val.length > 0) nextCust[k] = val;
      } else if (String(val || "").trim()) {
        nextCust[k] = val;
      }
    });
    merged.customer = nextCust;
  }

  if (allowed.vms && Array.isArray(incoming.vms)) {
    merged.vms = incoming.vms;
  }

  if (allowed.security && incoming.security) {
    merged.security = { ...currentReport.security, ...incoming.security };
  }

  if (allowed.acceptance && incoming.acceptance) {
    merged.acceptance = { ...currentReport.acceptance, ...incoming.acceptance };
  }

  merged.status = "SUBMITTED";
  return merged;
}

export function exportRecordsToCsv(records) {
  const headers = [
    "Record ID",
    "Status",
    "Delivery Date",
    "Customer Name",
    "Customer Contact",
    "Customer Email",
    "Account Manager",
    "Account Manager Email",
    "Order / Ref No.",
    "Ticket ID",
    "VM / Host Name",
    "Operating System",
    "Public IP",
    "Private IP",
    "CPU / RAM / Storage",
    "DHS Representative",
  ];

  const escapeCsv = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
  const rows = [headers.map(escapeCsv).join(",")];

  records.forEach((rec) => {
    const c = rec.customer || {};
    const am = c.accountManager === "Other" ? c.accountManagerOther : c.accountManager;
    const amEmail =
      c.accountManagerEmail === "Other" ? c.accountManagerEmailOther : c.accountManagerEmail;
    const vms = rec.vms?.length ? rec.vms : [{}];

    vms.forEach((vm) => {
      const os = vm.os === "Other" ? vm.osOther : vm.os;
      const cpu = vm.cpu === "Other" ? vm.cpuOther : vm.cpu;
      const ram = vm.ram === "Other" ? vm.ramOther : vm.ram;
      const storage = calcTotalStorage(vm.drives);
      rows.push(
        [
          rec.id || rec.recordId,
          rec.status || "DRAFT",
          c.deliveryDate || "",
          `${c.title || ""} ${c.name || ""}`.trim(),
          c.contact || "",
          c.email || "",
          am || "",
          amEmail || "",
          c.orderRef || "",
          c.ticketId || "",
          vm.hostName || "",
          os || "",
          vm.publicIp || "",
          vm.privateIp || "",
          [cpu, ram, storage].filter(Boolean).join(" / "),
          rec.acceptance?.representativeName || "",
        ]
          .map(escapeCsv)
          .join(",")
      );
    });
  });

  const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `DHS-VM-Delivery-Records-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
