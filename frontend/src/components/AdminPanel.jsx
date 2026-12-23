import { useEffect, useState } from "react";
import { RECORD_STATUSES } from "../constants/defaults";
import { exportRecordsToExcel } from "../utils/storage";
import { getFirstMobilePassword } from "../utils/exportPdf";
import { verifySuperUserCredentials } from "./Login";

function getLinkState(rec) {
  if (!rec.shareToken) return "NONE";
  if (rec.shareRevoked) return "REVOKED";
  if (rec.shareExpiresAt && Date.now() > rec.shareExpiresAt) return "EXPIRED";
  return "ACTIVE";
}

function getEffectiveVmStatus(rec, vm) {
  const raw = vm?.status || rec?.status || "SAVED";
  return raw === "DRAFT" ? "SAVED" : raw;
}

function getStatusLabel(statusVal) {
  const match = RECORD_STATUSES.find((s) => s.value === statusVal);
  return match ? match.label : statusVal || "Saved";
}

function getStatusBadgeClasses(statusVal) {
  if (statusVal === "DELIVERED") {
    return "border-green-300 bg-green-50 text-green-800 hover:border-green-500 hover:bg-green-100";
  }
  if (statusVal === "SUBMITTED") {
    return "border-blue-300 bg-blue-50 text-blue-800 hover:border-blue-500 hover:bg-blue-100";
  }
  if (statusVal === "PENDING_SALES") {
    return "border-amber-300 bg-amber-50 text-amber-800 hover:border-amber-500 hover:bg-amber-100";
  }
  return "border-gray-300 bg-gray-100 text-gray-800 hover:border-gray-400 hover:bg-gray-200";
}

export default function AdminPanel({
  records,
  activeId,
  dbStatus,
  isSuperUser = false,
  excelFileName = "",
  onSyncExcel = null,
  onLinkExcel = null,
  exporting = false,
  onClose,
  onRefresh,
  onNewSheet,
  onEditRecord,
  onExportRecord,
  onStatusChange,
  onCopyLink,
  onRevokeRecord,
  onDeleteRecord,
  onDeleteAll,
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [linkFilter, setLinkFilter] = useState("ALL");
  const [exportModalRow, setExportModalRow] = useState(null);
  const [rowExportScope, setRowExportScope] = useState("single"); // "single" | "separate" | "combined"
  const [subConfirm, setSubConfirm] = useState(null);
  const [superUnlockRow, setSuperUnlockRow] = useState(null);
  const [superUserInput, setSuperUserInput] = useState("");
  const [superPassInput, setSuperPassInput] = useState("");
  const [superTargetStatus, setSuperTargetStatus] = useState("SAVED");
  const [superErr, setSuperErr] = useState("");

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (superUnlockRow) {
        e.stopPropagation();
        setSuperUnlockRow(null);
      } else if (subConfirm) {
        e.stopPropagation();
        setSubConfirm(null);
      } else if (exportModalRow) {
        e.stopPropagation();
        setExportModalRow(null);
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [exportModalRow, subConfirm, superUnlockRow]);

  // Flatten records into 1 complete row per VM so every VM appears on its own row with full details
  const allVmRows = records.flatMap((rec) => {
    const vms = rec.vms?.length ? rec.vms : [{}];
    return vms.map((vm, vmIdx) => ({
      rowKey: `${rec.id}_${vm.id || vmIdx}`,
      rec,
      vm,
      vmIdx,
      vmCount: vms.length,
      rowStatus: getEffectiveVmStatus(rec, vm),
    }));
  });

  const totalVms = allVmRows.length;
  const pendingCount = allVmRows.filter(({ rowStatus }) => rowStatus === "PENDING_SALES").length;
  const completedCount = allVmRows.filter(
    ({ rowStatus }) => rowStatus === "DELIVERED" || rowStatus === "SUBMITTED"
  ).length;

  const filteredRows = allVmRows.filter(({ rec, vm, rowStatus }) => {
    if (statusFilter !== "ALL" && rowStatus !== statusFilter) return false;
    const ls = getLinkState(rec);
    if (linkFilter !== "ALL" && ls !== linkFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const text = [
      rec.id,
      rec.customer?.name,
      rec.customer?.email,
      rec.customer?.ticketId,
      rec.customer?.orderRef,
      vm.hostName,
      vm.publicIp,
      vm.privateIp,
    ]
      .join(" ")
      .toLowerCase();
    return text.includes(q);
  });

  const modalRec = exportModalRow?.rec || null;
  const modalVm = exportModalRow?.vm || null;
  const modalVmCount = exportModalRow?.vmCount || 1;

  const handleSuperAuthorizeSubmit = async (e) => {
    e.preventDefault();
    setSuperErr("");
    if (!verifySuperUserCredentials(superUserInput, superPassInput)) {
      setSuperErr("Invalid Super Admin credentials. Only Super Admin can manually change status.");
      return;
    }
    const target = superUnlockRow;
    const nextSt = superTargetStatus;
    setSuperUnlockRow(null);
    setSuperUserInput("");
    setSuperPassInput("");
    setSuperErr("");
    await onStatusChange(target.rec.id, nextSt, target.vmIdx, true);
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Admin Panel"
        className="nocap fixed inset-0 z-[9998] flex items-center justify-center bg-black/65 p-2.5 backdrop-blur-[2px] sm:p-5"
        onClick={onClose}
      >
        <div
          className="flex max-h-[92vh] w-full max-w-[1160px] flex-col overflow-hidden rounded-2xl border border-dhs-border bg-white shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Modal Header */}
          <div className="flex flex-none flex-wrap items-center justify-between gap-3 border-b-[3px] border-dhs-red bg-dhs-dark px-5 py-3.5 text-white">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="m-0 text-base font-extrabold tracking-tight sm:text-lg">
                  Admin Panel &mdash; VM Delivery Records
                </h2>
                {isSuperUser ? (
                  <span className="rounded-full border border-amber-400/50 bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-300">
                    ★ Super User
                  </span>
                ) : (
                  <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gray-300">
                    Standard User
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-gray-400">
                MongoDB Status:{" "}
                <span
                  className={
                    dbStatus === "online"
                      ? "font-bold text-green-400"
                      : dbStatus === "offline"
                      ? "font-bold text-red-400"
                      : "font-bold text-amber-300"
                  }
                >
                  {dbStatus.toUpperCase()}
                </span>{" "}
                &middot; {totalVms} total VM{totalVms === 1 ? "" : "s"} ({records.length} sheet
                {records.length === 1 ? "" : "s"})
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="rounded-lg bg-dhs-red px-3.5 py-2 text-xs font-bold text-white hover:bg-dhs-redHover"
                onClick={() => {
                  setExportModalRow(null);
                  setSubConfirm(null);
                  setSuperUnlockRow(null);
                  onNewSheet();
                }}
              >
                + New Delivery Sheet
              </button>
              <button
                type="button"
                title="Close Admin Panel"
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 text-lg font-bold text-white transition hover:bg-dhs-red"
                onClick={() => {
                  setExportModalRow(null);
                  setSubConfirm(null);
                  setSuperUnlockRow(null);
                  onClose();
                }}
              >
                ×
              </button>
            </div>
          </div>

          {/* Scrollable Modal Body */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            {/* KPI Cards */}
            <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="rounded-xl border border-dhs-border bg-dhs-label px-4 py-3">
                <div className="text-2xl font-extrabold text-dhs-dark">{totalVms}</div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-[#6b6b6b]">
                  Total VMs
                </div>
              </div>
              <div className="rounded-xl border border-dhs-border bg-dhs-label px-4 py-3">
                <div className="text-2xl font-extrabold text-dhs-dark">{records.length}</div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-[#6b6b6b]">
                  Total Sheets
                </div>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
                <div className="text-2xl font-extrabold text-amber-900">{pendingCount}</div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-amber-700">
                  Pending Sales
                </div>
              </div>
              <div className="rounded-xl border border-green-200 bg-green-50/70 px-4 py-3">
                <div className="text-2xl font-extrabold text-green-900">{completedCount}</div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-green-700">
                  Submitted / Delivered
                </div>
              </div>
            </div>

            {/* Filter & Action Toolbar */}
            <div className="mb-4 flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center">
              <input
                className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 text-[13px] outline-none focus:border-dhs-red focus:bg-white md:max-w-xs"
                placeholder="Search ID, Customer, Ticket, Public IP..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select
                className="w-full rounded-lg border border-[#d9d2d0] bg-white px-3 py-2 text-[13px] md:w-44"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="ALL">All Statuses</option>
                {RECORD_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
              <select
                className="w-full rounded-lg border border-[#d9d2d0] bg-white px-3 py-2 text-[13px] md:w-40"
                value={linkFilter}
                onChange={(e) => setLinkFilter(e.target.value)}
              >
                <option value="ALL">All Share Links</option>
                <option value="ACTIVE">Active Link</option>
                <option value="REVOKED">Revoked</option>
                <option value="EXPIRED">Expired</option>
                <option value="NONE">No Link</option>
              </select>

              <div className="flex flex-wrap items-center gap-2 md:ml-auto">
                {excelFileName ? (
                  onSyncExcel && (
                    <button
                      type="button"
                      title={`Linked Excel: ${excelFileName} (auto-syncs on status change & download)`}
                      className="rounded-lg border border-green-300 bg-green-50 px-3 py-2 text-xs font-bold text-green-900 hover:bg-green-100"
                      onClick={onSyncExcel}
                    >
                      ✓ Sync Excel
                    </button>
                  )
                ) : (
                  onLinkExcel && (
                    <button
                      type="button"
                      title="Link a blank .xlsx workbook so status changes & downloads auto-sync"
                      className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
                      onClick={onLinkExcel}
                    >
                      Link Excel (.xlsx)
                    </button>
                  )
                )}
                <button
                  type="button"
                  className="rounded-lg border border-[#d9d2d0] bg-white px-3.5 py-2 text-xs font-bold text-dhs-dark hover:bg-gray-50"
                  onClick={onRefresh}
                >
                  Refresh DB
                </button>
                <button
                  type="button"
                  className="rounded-lg bg-green-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-green-700 disabled:opacity-50"
                  disabled={records.length === 0}
                  onClick={() => exportRecordsToExcel(records)}
                >
                  Export Excel (.xlsx)
                </button>
                <button
                  type="button"
                  className="rounded-lg border border-red-300 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-50"
                  disabled={records.length === 0}
                  onClick={onDeleteAll}
                >
                  Delete All
                </button>
              </div>
            </div>

            {/* Records Table (1 Complete Row Per VM) */}
            {filteredRows.length === 0 ? (
              <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-8 text-center text-sm font-medium text-blue-900">
                No matching VM records found in MongoDB.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-dhs-border">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="bg-[#1e2028] text-white">
                      <th className="whitespace-nowrap px-3.5 py-3 font-bold">Record ID</th>
                      <th className="whitespace-nowrap px-3.5 py-3 font-bold">Status</th>
                      <th className="whitespace-nowrap px-3.5 py-3 font-bold">Customer</th>
                      <th className="whitespace-nowrap px-3.5 py-3 font-bold">Public IP</th>
                      <th className="whitespace-nowrap px-3.5 py-3 font-bold">Share Link</th>
                      <th className="whitespace-nowrap px-3.5 py-3 font-bold">Updated</th>
                      <th className="whitespace-nowrap px-3.5 py-3 font-bold">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRows.map(({ rowKey, rec, vm, vmIdx, vmCount, rowStatus }) => {
                      const ls = getLinkState(rec);
                      const isStatusLocked = !isSuperUser;
                      return (
                        <tr
                          key={rowKey}
                          className={`border-t border-[#eee7e5] transition hover:bg-[#faf8f7] ${
                            rec.id === activeId ? "bg-[#fff5f3]" : "bg-white"
                          }`}
                        >
                          <td className="whitespace-nowrap px-3.5 py-3 font-extrabold text-dhs-dark">
                            {rec.id}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-3">
                            {isStatusLocked ? (
                              <button
                                type="button"
                                title="Status is locked for normal users. Download PDF/Word/Image to mark Delivered, or click to authorize as Super Admin."
                                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-bold transition ${getStatusBadgeClasses(
                                  rowStatus
                                )}`}
                                onClick={() => {
                                  setSuperUserInput("");
                                  setSuperPassInput("");
                                  setSuperTargetStatus(rowStatus);
                                  setSuperErr("");
                                  setSuperUnlockRow({ rec, vm, vmIdx, rowStatus });
                                }}
                              >
                                <span>🔒</span>
                                <span>{getStatusLabel(rowStatus)}</span>
                              </button>
                            ) : (
                              <select
                                className={`rounded-md border px-2 py-1 text-xs font-semibold ${
                                  rowStatus === "DELIVERED"
                                    ? "border-green-400 bg-green-50 text-green-900"
                                    : rowStatus === "PENDING_SALES"
                                    ? "border-amber-300 bg-amber-50 text-amber-900"
                                    : rowStatus === "SUBMITTED"
                                    ? "border-blue-300 bg-blue-50 text-blue-900"
                                    : "border-dhs-border bg-white text-dhs-dark"
                                }`}
                                value={rowStatus}
                                onChange={(e) =>
                                  onStatusChange(rec.id, e.target.value, vmIdx, isSuperUser)
                                }
                              >
                                {RECORD_STATUSES.map((s) => (
                                  <option key={s.value} value={s.value}>
                                    {s.label}
                                  </option>
                                ))}
                              </select>
                            )}
                          </td>
                          <td className="px-3.5 py-3">
                            <div className="font-bold text-dhs-dark">{rec.customer?.name || "—"}</div>
                            <div className="text-[11px] text-[#6b6b6b]">{rec.customer?.email || ""}</div>
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-3">
                            <code className="inline-block rounded bg-[#f6f1f0] px-2 py-0.5 font-mono text-[11px] font-bold text-dhs-dark">
                              {vm.publicIp || "No IP"}
                            </code>
                          </td>
                          <td className="px-3.5 py-3">
                            <span
                              className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                                ls === "ACTIVE"
                                  ? "bg-green-100 text-green-800"
                                  : ls === "REVOKED" || ls === "EXPIRED"
                                  ? "bg-red-100 text-red-800"
                                  : "bg-gray-100 text-gray-600"
                              }`}
                            >
                              {ls}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-3 text-[11px] text-[#6b6b6b]">
                            {vm.deliveredAt
                              ? new Date(vm.deliveredAt).toLocaleString()
                              : rec.updatedAt
                              ? new Date(rec.updatedAt).toLocaleString()
                              : "—"}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-3">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                className="rounded-md bg-dhs-dark px-2.5 py-1 text-[11px] font-bold text-white hover:bg-black"
                                onClick={() => {
                                  setExportModalRow(null);
                                  setSubConfirm(null);
                                  setSuperUnlockRow(null);
                                  onEditRecord(rec, vm.id || null);
                                }}
                              >
                                Edit
                              </button>

                              {onExportRecord && (
                                <button
                                  type="button"
                                  disabled={exporting}
                                  className="rounded-md bg-dhs-red px-2.5 py-1 text-[11px] font-bold text-white hover:bg-dhs-redHover disabled:opacity-50"
                                  onClick={() => {
                                    setRowExportScope("single");
                                    setExportModalRow({ rec, vm, vmIdx, vmCount });
                                  }}
                                >
                                  {exporting ? "..." : "Download"}
                                </button>
                              )}

                              <button
                                type="button"
                                className="rounded-md border border-[#d9d2d0] bg-white px-2.5 py-1 text-[11px] font-bold text-dhs-dark hover:bg-gray-50"
                                onClick={() => onCopyLink(rec)}
                              >
                                Copy Link
                              </button>
                              {ls === "ACTIVE" && (
                                <button
                                  type="button"
                                  className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                                  onClick={() =>
                                    setSubConfirm({
                                      title: "Revoke Share Link",
                                      message: `Are you sure you want to revoke the active Sales share link for ${rec.id}? Anyone opening it will no longer have access.`,
                                      confirmLabel: "Yes, Revoke Link",
                                      danger: true,
                                      onConfirm: () => onRevokeRecord(rec.id),
                                    })
                                  }
                                >
                                  Revoke
                                </button>
                              )}
                              <button
                                type="button"
                                className="rounded-md border border-red-300 bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-700 hover:bg-red-100"
                                onClick={() =>
                                  setSubConfirm({
                                    title: vmCount > 1 ? "Delete VM From Record" : "Delete Record",
                                    message:
                                      vmCount > 1
                                        ? `Remove VM ${vm.publicIp || `#${vmIdx + 1}`} from record ${rec.id} (${rec.customer?.name || "Customer"})? Other VMs in this sheet will stay saved.`
                                        : `Permanently delete record ${rec.id} (${rec.customer?.name || "Customer"} — ${vm.publicIp || "No IP"}) from MongoDB? This cannot be undone.`,
                                    confirmLabel: vmCount > 1 ? "Yes, Delete VM" : "Yes, Delete",
                                    danger: true,
                                    onConfirm: () => onDeleteRecord(rec.id, vmIdx),
                                  })
                                }
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Modal Footer */}
          <div className="flex flex-none items-center justify-between border-t border-dhs-border bg-dhs-label px-5 py-3">
            <span className="text-[11px] font-semibold text-[#6b6b6b]">
              Showing {filteredRows.length} of {totalVms} VM{totalVms === 1 ? "" : "s"} ({records.length} sheet{records.length === 1 ? "" : "s"})
            </span>
            <button
              type="button"
              className="rounded-lg border border-[#d9d2d0] bg-white px-4 py-1.5 text-xs font-bold text-dhs-dark hover:bg-gray-50"
              onClick={onClose}
            >
              Close
            </button>
          </div>
        </div>
      </div>

      {/* === Stacked Admin Record Download Modal === */}
      {modalRec && modalVm && onExportRecord && (
        <div
          className="nocap fixed inset-0 z-[10010] flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px]"
          onClick={() => setExportModalRow(null)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-dhs-red bg-dhs-dark px-4 py-3.5 text-white">
              <div className="min-w-0">
                <h3 className="m-0 truncate text-sm font-extrabold">
                  Download Delivery Sheet &mdash; {modalRec.id}
                </h3>
                <p className="mt-0.5 truncate text-[11px] text-gray-300">
                  {modalRec.customer?.name || "Customer"} &middot; {modalVm.publicIp || "No IP"}
                </p>
              </div>
              <button
                type="button"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-white/15 text-lg text-white hover:bg-dhs-red"
                onClick={() => setExportModalRow(null)}
              >
                ×
              </button>
            </div>

            <div className="space-y-3 p-4 text-xs">
              {modalVmCount > 1 && (
                <div className="rounded-lg border border-dhs-border bg-[#faf8f7] p-2.5">
                  <div className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wide text-[#6b6b6b]">
                    Download Scope ({modalVmCount} VMs in sheet)
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      className={`rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${
                        rowExportScope === "single"
                          ? "bg-dhs-red text-white shadow-sm"
                          : "border border-dhs-border bg-white text-dhs-dark hover:bg-gray-50"
                      }`}
                      onClick={() => setRowExportScope("single")}
                    >
                      This VM Only
                    </button>
                    <button
                      type="button"
                      className={`rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${
                        rowExportScope === "separate"
                          ? "bg-dhs-red text-white shadow-sm"
                          : "border border-dhs-border bg-white text-dhs-dark hover:bg-gray-50"
                      }`}
                      onClick={() => setRowExportScope("separate")}
                    >
                      All Separate ({modalVmCount})
                    </button>
                    <button
                      type="button"
                      className={`rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${
                        rowExportScope === "combined"
                          ? "bg-dhs-red text-white shadow-sm"
                          : "border border-dhs-border bg-white text-dhs-dark hover:bg-gray-50"
                      }`}
                      onClick={() => setRowExportScope("combined")}
                    >
                      All in 1 File
                    </button>
                  </div>
                </div>
              )}

              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] text-amber-950">
                <span className="font-bold">Open Password (1st Mobile):</span>{" "}
                <span className="font-mono font-bold">{getFirstMobilePassword(modalRec)}</span>
              </div>

              <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-[11px] text-green-900">
                Downloading will automatically mark status as <b>Delivered</b> in MongoDB and update the linked Excel sheet.
              </div>

              <div className="grid grid-cols-1 gap-1.5">
                {[
                  ["PDF (Password Protected)", "pdf", true, true],
                  ["PDF (No Password)", "pdf", false, false],
                  ["Word .docx (Password Protected ZIP)", "word", true, false],
                  ["Word .docx (No Password)", "word", false, false],
                  ["Image PNG (Password Protected ZIP)", "image", true, false],
                  ["Image PNG (No Password)", "image", false, false],
                ].map(([label, fmt, pw, primary]) => (
                  <button
                    key={label}
                    type="button"
                    disabled={exporting}
                    className={`w-full rounded-lg px-3.5 py-2.5 text-left text-xs font-bold transition disabled:opacity-50 ${
                      primary
                        ? "bg-dhs-red text-white shadow-sm hover:bg-dhs-redHover"
                        : "border border-dhs-border bg-[#faf8f7] text-dhs-dark hover:border-dhs-red hover:bg-white"
                    }`}
                    onClick={() => {
                      const singleVmOnly = modalVmCount > 1 && rowExportScope === "single";
                      const targetRec = singleVmOnly
                        ? { ...modalRec, vms: [modalVm] }
                        : modalRec;
                      const splitPerVm = modalVmCount > 1 && rowExportScope === "separate";
                      const srcRec = modalRec;
                      const clickedVmIdx = exportModalRow.vmIdx;
                      setExportModalRow(null);
                      onExportRecord(targetRec, {
                        format: fmt,
                        passwordProtected: pw,
                        splitPerVm,
                        sourceRecord: srcRec,
                        vmIdx: singleVmOnly ? clickedVmIdx : null,
                      });
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end border-t border-dhs-border bg-dhs-label px-4 py-2.5">
              <button
                type="button"
                className="rounded-lg border border-[#d9d2d0] bg-white px-3.5 py-1.5 text-xs font-bold text-dhs-dark hover:bg-gray-50"
                onClick={() => setExportModalRow(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === Stacked Super User Authorization Modal (Change Locked Delivered Status) === */}
      {superUnlockRow && (
        <div
          role="dialog"
          aria-modal="true"
          className="nocap fixed inset-0 z-[10018] flex items-center justify-center bg-black/70 p-3 backdrop-blur-[2px]"
          onClick={() => setSuperUnlockRow(null)}
        >
          <form
            onSubmit={handleSuperAuthorizeSubmit}
            className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-amber-500 bg-dhs-dark px-5 py-3.5 text-white">
              <div className="min-w-0">
                <h3 className="m-0 text-sm font-extrabold">
                  🔒 Status Change Restricted &mdash; Super Admin Only
                </h3>
                <p className="mt-0.5 truncate text-[11px] text-gray-300">
                  {superUnlockRow.rec.id} &middot; {superUnlockRow.vm.publicIp || "No IP"}
                </p>
              </div>
              <button
                type="button"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-white/15 text-lg text-white hover:bg-dhs-red"
                onClick={() => setSuperUnlockRow(null)}
              >
                ×
              </button>
            </div>

            <div className="space-y-3 p-5 text-xs text-[#2e2e2e]">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 leading-relaxed text-amber-950">
                Normal users cannot manually change VM status (current:{" "}
                <b>{getStatusLabel(superUnlockRow.rowStatus)}</b>). Status updates to{" "}
                <b>Delivered</b> automatically only after downloading the PDF / Word / Image report.
                Enter <b>Super Admin</b> credentials below to manually override status &mdash;
                MongoDB and your linked Excel sheet will auto-sync immediately.
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-[#4a4a4a]">
                  New Status
                </label>
                <select
                  className="w-full rounded-lg border border-[#d9d2d0] bg-white px-3 py-2 text-xs font-bold text-dhs-dark outline-none focus:border-dhs-red"
                  value={superTargetStatus}
                  onChange={(e) => setSuperTargetStatus(e.target.value)}
                >
                  {RECORD_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-[#4a4a4a]">
                  Super User Username
                </label>
                <input
                  type="text"
                  autoComplete="username"
                  className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 text-xs outline-none focus:border-dhs-red focus:bg-white"
                  placeholder="Enter Super User username"
                  value={superUserInput}
                  onChange={(e) => setSuperUserInput(e.target.value)}
                  autoFocus
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-[#4a4a4a]">
                  Super User Password
                </label>
                <input
                  type="password"
                  autoComplete="current-password"
                  className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 text-xs outline-none focus:border-dhs-red focus:bg-white"
                  placeholder="Enter Super User password"
                  value={superPassInput}
                  onChange={(e) => setSuperPassInput(e.target.value)}
                />
              </div>

              {superErr && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                  {superErr}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-dhs-border bg-dhs-label px-5 py-3">
              <button
                type="button"
                className="rounded-lg border border-[#d9d2d0] bg-white px-4 py-1.5 text-xs font-bold text-dhs-dark hover:bg-gray-50"
                onClick={() => setSuperUnlockRow(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-dhs-red px-4 py-1.5 text-xs font-bold text-white hover:bg-dhs-redHover"
              >
                Authorize &amp; Change Status
              </button>
            </div>
          </form>
        </div>
      )}

      {/* === Stacked Admin Row Confirm Sub-Modal (Delete / Revoke) === */}
      {subConfirm && (
        <div
          className="nocap fixed inset-0 z-[10015] flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px]"
          onClick={() => setSubConfirm(null)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-dhs-red bg-dhs-dark px-5 py-3.5 text-white">
              <h3 className="m-0 text-base font-extrabold">{subConfirm.title}</h3>
              <button
                type="button"
                className="flex h-7 w-7 items-center justify-center rounded bg-white/15 text-lg text-white hover:bg-dhs-red"
                onClick={() => setSubConfirm(null)}
              >
                ×
              </button>
            </div>
            <div className="p-5 text-[13px] leading-relaxed text-[#2e2e2e]">
              {subConfirm.message}
            </div>
            <div className="flex justify-end gap-2 border-t border-dhs-border bg-dhs-label px-5 py-3">
              <button
                type="button"
                className="rounded-lg border border-[#d9d2d0] bg-white px-4 py-1.5 text-xs font-bold text-dhs-dark hover:bg-gray-50"
                onClick={() => setSubConfirm(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`rounded-lg px-4 py-1.5 text-xs font-bold text-white ${
                  subConfirm.danger
                    ? "bg-red-600 hover:bg-red-700"
                    : "bg-dhs-red hover:bg-dhs-redHover"
                }`}
                onClick={async () => {
                  const fn = subConfirm.onConfirm;
                  setSubConfirm(null);
                  if (fn) await fn();
                }}
              >
                {subConfirm.confirmLabel || "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
