import { calcTotalStorage } from "../constants/defaults";

export function simpleHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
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
