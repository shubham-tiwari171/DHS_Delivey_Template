import { useState } from "react";
import { RECORD_STATUSES } from "../constants/defaults";
import { exportRecordsToCsv } from "../utils/storage";

function getLinkState(rec) {
  if (!rec.shareToken) return "NONE";
  if (rec.shareRevoked) return "REVOKED";
  if (rec.shareExpiresAt && Date.now() > rec.shareExpiresAt) return "EXPIRED";
  return "ACTIVE";
}

export default function AdminPanel({
  records,
  activeId,
  dbStatus,
  onClose,
  onRefresh,
  onNewSheet,
  onEditRecord,
  onStatusChange,
  onCopyLink,
  onRevokeRecord,
  onDeleteRecord,
  onDeleteAll,
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [linkFilter, setLinkFilter] = useState("ALL");

  const totalVms = records.reduce((acc, r) => acc + (r.vms?.length || 1), 0);
  const pendingCount = records.filter((r) => r.status === "PENDING_SALES").length;
  const completedCount = records.filter(
    (r) => r.status === "DELIVERED" || r.status === "SUBMITTED"
  ).length;

  const filtered = records.filter((r) => {
    if (statusFilter !== "ALL" && (r.status || "DRAFT") !== statusFilter) return false;
    const ls = getLinkState(r);
    if (linkFilter !== "ALL" && ls !== linkFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const text = [
      r.id,
      r.customer?.name,
      r.customer?.email,
      r.customer?.ticketId,
      r.customer?.orderRef,
      ...(r.vms || []).flatMap((v) => [v.hostName, v.publicIp, v.privateIp]),
    ]
      .join(" ")
      .toLowerCase();
    return text.includes(q);
  });

  return (
    <div className="mx-auto my-4 w-[1120px] max-w-[calc(100%-24px)] overflow-hidden rounded-2xl border border-dhs-border bg-white shadow-xl">
      {/* Top Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-[3px] border-dhs-red bg-dhs-dark px-5 py-4 text-white">
        <div>
          <h2 className="m-0 text-lg font-extrabold tracking-tight">
            Admin Panel &mdash; VM Delivery Records
          </h2>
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
            &middot; {records.length} total sheets
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="rounded-lg bg-dhs-red px-3.5 py-2 text-xs font-bold text-white hover:bg-dhs-redHover"
            onClick={onNewSheet}
          >
            + New Delivery Sheet
          </button>
          <button
            type="button"
            className="rounded-lg border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/20"
            onClick={onClose}
          >
            Back to Sheet
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-5">
        {/* KPI Cards */}
        <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="rounded-xl border border-dhs-border bg-dhs-label px-4 py-3">
            <div className="text-2xl font-extrabold text-dhs-dark">{records.length}</div>
            <div className="text-[11px] font-bold uppercase tracking-wide text-[#6b6b6b]">
              Total Sheets
            </div>
          </div>
          <div className="rounded-xl border border-dhs-border bg-dhs-label px-4 py-3">
            <div className="text-2xl font-extrabold text-dhs-dark">{totalVms}</div>
            <div className="text-[11px] font-bold uppercase tracking-wide text-[#6b6b6b]">
              Total VMs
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
            placeholder="Search ID, Customer, Ticket, Host, IP..."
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

          <div className="flex flex-wrap gap-2 md:ml-auto">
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
              onClick={() => exportRecordsToCsv(records)}
            >
              Export Excel / CSV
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

        {/* Records Table */}
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-6 text-center text-sm font-medium text-blue-900">
            No matching records found in MongoDB.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-dhs-border">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="bg-[#1e2028] text-white">
                  <th className="whitespace-nowrap px-3.5 py-3 font-bold">Record ID</th>
                  <th className="whitespace-nowrap px-3.5 py-3 font-bold">Status</th>
                  <th className="whitespace-nowrap px-3.5 py-3 font-bold">Customer</th>
                  <th className="whitespace-nowrap px-3.5 py-3 font-bold">VM / Public IP</th>
                  <th className="whitespace-nowrap px-3.5 py-3 font-bold">Share Link</th>
                  <th className="whitespace-nowrap px-3.5 py-3 font-bold">Updated</th>
                  <th className="whitespace-nowrap px-3.5 py-3 font-bold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((rec) => {
                  const ls = getLinkState(rec);
                  return (
                    <tr
                      key={rec.id}
                      className={`border-t border-[#eee7e5] transition hover:bg-[#faf8f7] ${
                        rec.id === activeId ? "bg-[#fff5f3]" : "bg-white"
                      }`}
                    >
                      <td className="whitespace-nowrap px-3.5 py-3 font-extrabold text-dhs-dark">
                        {rec.id}
                      </td>
                      <td className="px-3.5 py-3">
                        <select
                          className="rounded-md border border-dhs-border bg-white px-2 py-1 text-xs font-semibold"
                          value={rec.status || "DRAFT"}
                          onChange={(e) => onStatusChange(rec.id, e.target.value)}
                        >
                          {RECORD_STATUSES.map((s) => (
                            <option key={s.value} value={s.value}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3.5 py-3">
                        <div className="font-bold text-dhs-dark">{rec.customer?.name || "—"}</div>
                        <div className="text-[11px] text-[#6b6b6b]">{rec.customer?.email || ""}</div>
                      </td>
                      <td className="px-3.5 py-3">
                        <div className="font-medium">{rec.vms?.[0]?.hostName || "—"}</div>
                        <code className="mt-0.5 inline-block rounded bg-[#f6f1f0] px-1.5 py-0.5 font-mono text-[11px] font-bold text-dhs-dark">
                          {rec.vms?.[0]?.publicIp || "No IP"}
                        </code>
                        {(rec.vms?.length || 1) > 1 && (
                          <span className="ml-1 rounded bg-gray-200 px-1.5 py-0.5 text-[10px] font-bold">
                            +{rec.vms.length - 1} VM
                          </span>
                        )}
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
                        {rec.updatedAt ? new Date(rec.updatedAt).toLocaleString() : "—"}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            className="rounded-md bg-dhs-dark px-2.5 py-1 text-[11px] font-bold text-white hover:bg-black"
                            onClick={() => onEditRecord(rec)}
                          >
                            Edit
                          </button>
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
                              onClick={() => onRevokeRecord(rec.id)}
                            >
                              Revoke
                            </button>
                          )}
                          <button
                            type="button"
                            className="rounded-md border border-red-300 bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-700 hover:bg-red-100"
                            onClick={() => onDeleteRecord(rec.id)}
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
    </div>
  );
}
