import { useEffect, useState } from "react";
import { RECORD_STATUSES } from "../constants/defaults";
import { exportRecordsToExcel } from "../utils/storage";
import { getFirstMobilePassword } from "../utils/exportPdf";
import { vmApi } from "../api/vmApi";

function getEffectiveVmStatus(rec, vm) {
  const raw = vm?.status || rec?.status || "SAVED";
  if (raw === "DRAFT" || raw === "PENDING_SALES" || raw === "SUBMITTED") return "SAVED";
  return raw;
}

function getStatusLabel(statusVal) {
  const match = RECORD_STATUSES.find((s) => s.value === statusVal);
  return match ? match.label : statusVal || "Saved";
}

function formatStorageBytes(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return "0 KB";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function getStatusBadgeClasses(statusVal) {
  if (statusVal === "VM_REQUESTED") {
    return "border-purple-300 bg-purple-50 text-purple-900 hover:border-purple-500 hover:bg-purple-100";
  }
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
  dbStorage = null,
  onRefreshStorage = null,
  isSuperUser = false,
  currentUserEmail = "",
  initialTab = "records",
  portalUsers = [],
  onRefreshUsers = null,
  onPreApproveUser = null,
  onUpdateUserAccess = null,
  onDeleteUser = null,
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
  onDeleteRecord,
  onDeleteAll,
}) {
  const [activeTab, setActiveTab] = useState(
    isSuperUser && initialTab === "users" ? "users" : "records"
  );
  const [userSearch, setUserSearch] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserName, setNewUserName] = useState("");
  const [newUserUsername, setNewUserUsername] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserRole, setNewUserRole] = useState("SALES");
  const [pwModalUser, setPwModalUser] = useState(null);
  const [pwModalInput, setPwModalInput] = useState("");
  const [pwModalUsername, setPwModalUsername] = useState("");
  const [pwModalErr, setPwModalErr] = useState("");
  const [pwModalSaving, setPwModalSaving] = useState(false);
  const [addingUser, setAddingUser] = useState(false);
  const [superSubmitting, setSuperSubmitting] = useState(false);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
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
  const vmRequestedCount = allVmRows.filter(({ rowStatus }) => rowStatus === "VM_REQUESTED").length;
  const savedCount = allVmRows.filter(({ rowStatus }) => rowStatus === "SAVED").length;
  const deliveredCount = allVmRows.filter(({ rowStatus }) => rowStatus === "DELIVERED").length;

  const filteredRows = allVmRows.filter(({ rec, vm, rowStatus }) => {
    if (statusFilter !== "ALL" && rowStatus !== statusFilter) return false;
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
      rec.acceptance?.representativeName,
      rec.dhsRepresentative,
    ]
      .join(" ")
      .toLowerCase();
    return text.includes(q);
  });

  const modalRec = exportModalRow?.rec || null;
  const modalVm = exportModalRow?.vm || null;
  const modalVmCount = exportModalRow?.vmCount || 1;

  const pendingUsersList = (portalUsers || []).filter((u) => u.status === "PENDING");
  const managedUsersList = (portalUsers || []).filter((u) => {
    if (u.status === "PENDING") return false;
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return [u.name, u.email, u.role, u.status].join(" ").toLowerCase().includes(q);
  });

  const handlePreApproveSubmit = async (e) => {
    e.preventDefault();
    if (!onPreApproveUser || !newUserEmail.trim()) return;
    setAddingUser(true);
    try {
      const ok = await onPreApproveUser({
        email: newUserEmail.trim(),
        name: newUserName.trim(),
        username: newUserUsername.trim(),
        password: newUserPassword.trim(),
        role: newUserRole,
      });
      if (ok) {
        setNewUserEmail("");
        setNewUserName("");
        setNewUserUsername("");
        setNewUserPassword("");
        setNewUserRole("SALES");
      }
    } finally {
      setAddingUser(false);
    }
  };

  const handleSuperAuthorizeSubmit = async (e) => {
    e.preventDefault();
    setSuperErr("");
    const u = superUserInput.trim();
    const p = superPassInput.trim();
    if (!u || !p) {
      setSuperErr("Enter both Super Admin username and password.");
      return;
    }
    const target = superUnlockRow;
    const nextSt = superTargetStatus;
    setSuperSubmitting(true);
    try {
      await onStatusChange(target.rec.id, nextSt, target.vmIdx, { username: u, password: p });
      setSuperUnlockRow(null);
      setSuperUserInput("");
      setSuperPassInput("");
      setSuperErr("");
    } catch (err) {
      setSuperErr(
        err?.message || "Invalid Super Admin credentials. Only Super Admin can manually change status."
      );
    } finally {
      setSuperSubmitting(false);
    }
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

          {/* Super Admin Only Tab Bar (System Admins never see Users & Approvals) */}
          {isSuperUser && (
            <div className="flex flex-none items-center gap-2 border-b border-dhs-border bg-[#faf8f7] px-5 py-2.5">
              <button
                type="button"
                onClick={() => setActiveTab("records")}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition ${
                  activeTab === "records"
                    ? "bg-dhs-dark text-white shadow-xs"
                    : "border border-dhs-border bg-white text-dhs-dark hover:bg-gray-50"
                }`}
              >
                VM Records ({totalVms})
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("users");
                  if (onRefreshUsers) onRefreshUsers();
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-extrabold transition ${
                  activeTab === "users"
                    ? "bg-dhs-red text-white shadow-xs"
                    : "border border-dhs-border bg-white text-dhs-dark hover:bg-gray-50"
                }`}
              >
                <span>Users &amp; Access Approvals</span>
                {pendingUsersList.length > 0 && (
                  <span
                    className={`inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-extrabold leading-none ${
                      activeTab === "users"
                        ? "bg-white text-dhs-red"
                        : "bg-dhs-red text-white animate-pulse"
                    }`}
                  >
                    {pendingUsersList.length} pending
                  </span>
                )}
              </button>
            </div>
          )}

          {/* Scrollable Modal Body */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            {isSuperUser && activeTab === "users" ? (
              <div className="space-y-5">
                {/* Pending Google Access Requests Queue */}
                <div className="rounded-xl border border-amber-300 bg-amber-50/60 p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="m-0 text-sm font-extrabold text-amber-950">
                        Pending Super Admin Approvals ({pendingUsersList.length})
                      </h3>
                      <p className="mt-0.5 mb-0 text-[11px] text-amber-800">
                        First-time Google Sign-In users stay blocked until you assign them Sales View or System Admin View.
                      </p>
                    </div>
                    {onRefreshUsers && (
                      <button
                        type="button"
                        onClick={onRefreshUsers}
                        className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-amber-950 hover:bg-amber-100"
                      >
                        ↻ Refresh Users
                      </button>
                    )}
                  </div>

                  {pendingUsersList.length === 0 ? (
                    <div className="rounded-lg border border-amber-200 bg-white px-4 py-4 text-center text-xs font-medium text-[#6b6b6b]">
                      No pending access requests right now.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {pendingUsersList.map((u) => (
                        <div
                          key={u.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3.5 shadow-xs"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 select-none items-center justify-center rounded-full bg-dhs-red text-xs font-extrabold text-white">
                              {String(u.name || u.fullName || u.username || u.email || "U").trim().slice(0, 1).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-extrabold text-dhs-dark">{u.name || u.fullName || u.username}</span>
                                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-gray-700">
                                  {u.authProvider === "local" ? "Normal Signup" : "Google"}
                                </span>
                                {u.requestedTeam && u.requestedTeam !== "None" && (
                                  <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-900">
                                    {u.requestedTeam}
                                  </span>
                                )}
                                {u.requestedRole && (
                                  <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-900">
                                    Requested: {u.requestedRole === "SALES" ? "Sales Team" : "System Admin"}
                                  </span>
                                )}
                              </div>
                              <div className="truncate font-mono text-[11px] text-[#555]">{u.email}</div>
                              <div className="text-[10.5px] text-[#777]">
                                Requested: {u.createdAt ? new Date(u.createdAt).toLocaleString() : "Just now"}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              className="rounded-lg bg-green-600 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-green-700"
                              onClick={() =>
                                onUpdateUserAccess &&
                                onUpdateUserAccess(u.id, { role: "SALES", status: "APPROVED" })
                              }
                            >
                              ✓ Approve as Sales
                            </button>
                            <button
                              type="button"
                              className="rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-blue-700"
                              onClick={() =>
                                onUpdateUserAccess &&
                                onUpdateUserAccess(u.id, { role: "USER", status: "APPROVED" })
                              }
                            >
                              ✓ Approve as System Admin
                            </button>
                            <button
                              type="button"
                              className="rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-[11px] font-bold text-red-700 hover:bg-red-100"
                              onClick={() =>
                                onUpdateUserAccess &&
                                onUpdateUserAccess(u.id, { status: "DISABLED" })
                              }
                            >
                              Reject / Disable
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Pre-Approve / Direct Create Employee Account */}
                <form
                  onSubmit={handlePreApproveSubmit}
                  className="rounded-xl border border-dhs-border bg-[#faf8f7] p-4"
                >
                  <div className="mb-2.5 text-xs font-extrabold text-dhs-dark">
                    Pre-Approve / Direct Add Employee (Google Sign-In or Username &amp; Password)
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
                    <input
                      type="email"
                      required
                      placeholder="Employee email (required)"
                      className="rounded-lg border border-[#d9d2d0] bg-white px-3 py-2 text-xs outline-none focus:border-dhs-red"
                      value={newUserEmail}
                      onChange={(e) => setNewUserEmail(e.target.value)}
                    />
                    <input
                      type="text"
                      placeholder="Full Name (optional)"
                      className="rounded-lg border border-[#d9d2d0] bg-white px-3 py-2 text-xs outline-none focus:border-dhs-red"
                      value={newUserName}
                      onChange={(e) => setNewUserName(e.target.value)}
                    />
                    <input
                      type="text"
                      placeholder="Username (optional)"
                      className="rounded-lg border border-[#d9d2d0] bg-white px-3 py-2 text-xs outline-none focus:border-dhs-red"
                      value={newUserUsername}
                      onChange={(e) => setNewUserUsername(e.target.value)}
                    />
                    <input
                      type="password"
                      placeholder="Password (optional)"
                      className="rounded-lg border border-[#d9d2d0] bg-white px-3 py-2 text-xs outline-none focus:border-dhs-red"
                      value={newUserPassword}
                      onChange={(e) => setNewUserPassword(e.target.value)}
                    />
                    <select
                      className="rounded-lg border border-[#d9d2d0] bg-white px-2.5 py-2 text-xs font-bold text-dhs-dark outline-none focus:border-dhs-red"
                      value={newUserRole}
                      onChange={(e) => setNewUserRole(e.target.value)}
                    >
                      <option value="SALES">Sales View</option>
                      <option value="USER">System Admin View</option>
                      <option value="SUPER_USER">Super Admin</option>
                    </select>
                    <button
                      type="submit"
                      disabled={addingUser}
                      className="whitespace-nowrap rounded-lg bg-dhs-dark px-4 py-2 text-xs font-extrabold text-white hover:bg-black disabled:opacity-60"
                    >
                      {addingUser ? "Saving..." : "+ Pre-Approve"}
                    </button>
                  </div>
                </form>

                {/* Approved & Disabled Users Table */}
                <div>
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="m-0 text-sm font-extrabold text-dhs-dark">
                      Registered Google Users ({managedUsersList.length})
                    </h3>
                    <input
                      type="text"
                      placeholder="Search user name, email, role..."
                      className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-1.5 text-xs outline-none focus:border-dhs-red focus:bg-white sm:max-w-xs"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                    />
                  </div>

                  {managedUsersList.length === 0 ? (
                    <div className="rounded-xl border border-dhs-border bg-[#faf8f7] px-4 py-6 text-center text-xs text-[#6b6b6b]">
                      No approved or disabled Google users yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-dhs-border">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="bg-[#1e2028] text-white">
                            <th className="whitespace-nowrap px-3.5 py-2.5 font-bold">User</th>
                            <th className="whitespace-nowrap px-3.5 py-2.5 font-bold">Assigned View / Role</th>
                            <th className="whitespace-nowrap px-3.5 py-2.5 font-bold">Status</th>
                            <th className="whitespace-nowrap px-3.5 py-2.5 font-bold">Last Login</th>
                            <th className="whitespace-nowrap px-3.5 py-2.5 font-bold">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {managedUsersList.map((u) => {
                            const isSelf =
                              currentUserEmail &&
                              u.email.toLowerCase() === currentUserEmail.toLowerCase();
                            return (
                              <tr key={u.id} className="border-t border-[#eee7e5] bg-white hover:bg-[#faf8f7]">
                                <td className="px-3.5 py-2.5">
                                  <div className="font-bold text-dhs-dark">
                                    {u.name}
                                    {isSelf && (
                                      <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[9.5px] font-extrabold text-amber-900">
                                        YOU
                                      </span>
                                    )}
                                  </div>
                                  <div className="font-mono text-[11px] text-[#6b6b6b]">{u.email}</div>
                                </td>
                                <td className="whitespace-nowrap px-3.5 py-2.5">
                                  <select
                                    disabled={isSelf}
                                    value={u.role}
                                    onChange={(e) =>
                                      onUpdateUserAccess &&
                                      onUpdateUserAccess(u.id, { role: e.target.value })
                                    }
                                    className="rounded-md border border-dhs-border bg-white px-2 py-1 text-xs font-bold text-dhs-dark disabled:cursor-not-allowed disabled:bg-gray-100"
                                  >
                                    <option value="SALES">Sales View</option>
                                    <option value="USER">System Admin</option>
                                    <option value="SUPER_USER">Super Admin</option>
                                  </select>
                                </td>
                                <td className="whitespace-nowrap px-3.5 py-2.5">
                                  <span
                                    className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                                      u.status === "APPROVED"
                                        ? "bg-green-100 text-green-800"
                                        : "bg-red-100 text-red-800"
                                    }`}
                                  >
                                    {u.status}
                                  </span>
                                </td>
                                <td className="whitespace-nowrap px-3.5 py-2.5 text-[11px] text-[#6b6b6b]">
                                  {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : "Never"}
                                </td>
                                <td className="whitespace-nowrap px-3.5 py-2.5">
                                  <div className="flex items-center gap-1.5">
                                    {!isSelf && (
                                      <>
                                        <button
                                          type="button"
                                          className="rounded-md border border-blue-300 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-800 hover:bg-blue-100"
                                          onClick={() => {
                                            setPwModalUser(u);
                                            setPwModalUsername(u.username || "");
                                            setPwModalInput("");
                                            setPwModalErr("");
                                          }}
                                        >
                                          Change Password
                                        </button>
                                        <button
                                          type="button"
                                          className={`rounded-md border px-2.5 py-1 text-[11px] font-bold ${
                                            u.status === "APPROVED"
                                              ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                                              : "border-green-300 bg-green-50 text-green-800 hover:bg-green-100"
                                          }`}
                                          onClick={() =>
                                            onUpdateUserAccess &&
                                            onUpdateUserAccess(u.id, {
                                              status: u.status === "APPROVED" ? "DISABLED" : "APPROVED",
                                            })
                                          }
                                        >
                                          {u.status === "APPROVED" ? "Disable" : "Re-Enable"}
                                        </button>
                                        <button
                                          type="button"
                                          className="rounded-md border border-red-300 bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-700 hover:bg-red-100"
                                          onClick={() =>
                                            setSubConfirm({
                                              title: "Remove User Account",
                                              message: `Remove ${u.name} (${u.email}) from portal users? If they sign in with Google again, they will be placed back into Pending Approval.`,
                                              confirmLabel: "Yes, Remove",
                                              danger: true,
                                              onConfirm: () => onDeleteUser && onDeleteUser(u.id),
                                            })
                                          }
                                        >
                                          Delete
                                        </button>
                                      </>
                                    )}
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
            ) : (
            <>
            {/* Pending Sales VM Creation Alert Banner */}
            {vmRequestedCount > 0 && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-300 bg-purple-50 px-4 py-3 text-xs text-purple-950">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-purple-600 text-[11px] font-extrabold text-white">
                    {vmRequestedCount}
                  </span>
                  <span>
                    <b>New VM Creation Request{vmRequestedCount > 1 ? "s" : ""} from Sales!</b>{" "}
                    Click <b>Edit</b> on a requested row to fill Hostname, IPs &amp; Credentials and deliver.
                  </span>
                </div>
                <button
                  type="button"
                  className="rounded-lg bg-purple-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-purple-800"
                  onClick={() => setStatusFilter(statusFilter === "VM_REQUESTED" ? "ALL" : "VM_REQUESTED")}
                >
                  {statusFilter === "VM_REQUESTED" ? "Show All" : `Filter Requests (${vmRequestedCount})`}
                </button>
              </div>
            )}

            {/* KPI Cards */}
            <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="rounded-xl border border-dhs-border bg-dhs-label px-4 py-3">
                <div className="text-2xl font-extrabold text-dhs-dark">{totalVms}</div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-[#6b6b6b]">
                  Total VMs ({records.length} sheets)
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === "VM_REQUESTED" ? "ALL" : "VM_REQUESTED")}
                className="rounded-xl border border-purple-200 bg-purple-50/80 px-4 py-3 text-left transition hover:border-purple-400"
              >
                <div className="text-2xl font-extrabold text-purple-900">{vmRequestedCount}</div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-purple-700">
                  VM Requests (Sales)
                </div>
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === "SAVED" ? "ALL" : "SAVED")}
                className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-left transition hover:border-amber-400"
              >
                <div className="text-2xl font-extrabold text-amber-900">{savedCount}</div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-amber-700">
                  In Progress / Saved
                </div>
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === "DELIVERED" ? "ALL" : "DELIVERED")}
                className="rounded-xl border border-green-200 bg-green-50/70 px-4 py-3 text-left transition hover:border-green-400"
              >
                <div className="text-2xl font-extrabold text-green-900">{deliveredCount}</div>
                <div className="text-[11px] font-bold uppercase tracking-wide text-green-700">
                  Delivered
                </div>
              </button>
            </div>

            {/* Live MongoDB Storage Usage Meter (512 MB Atlas M0 Free Tier) */}
            {dbStorage && (() => {
              const pct = Math.min(100, Math.max(0, Number(dbStorage.usedPercent || 0)));
              const barWidth = pct > 0 ? Math.max(pct, 1) : 0;
              const isDanger = pct >= 85;
              const isWarn = pct >= 70 && pct < 85;
              const barColor = isDanger
                ? "bg-red-600"
                : isWarn
                ? "bg-amber-500"
                : "bg-green-600";
              const boxBorder = isDanger
                ? "border-red-300 bg-red-50/60"
                : isWarn
                ? "border-amber-300 bg-amber-50/60"
                : "border-dhs-border bg-[#faf8f7]";
              return (
                <div className={`mb-4 rounded-xl border px-4 py-3 ${boxBorder}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-extrabold text-dhs-dark">
                        MongoDB Storage ({dbStorage.dbName || "DHS_Project"})
                      </span>
                      <span className="rounded-full border border-dhs-border bg-white px-2.5 py-0.5 text-[11px] font-bold text-dhs-dark shadow-xs">
                        Used: <b>{formatStorageBytes(dbStorage.totalUsedBytes)}</b> / {dbStorage.limitMb || 512} MB ({pct.toFixed(2)}%)
                      </span>
                      <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-[11px] font-bold text-green-900">
                        Free: {formatStorageBytes(dbStorage.remainingBytes)}
                      </span>
                    </div>
                    {onRefreshStorage && (
                      <button
                        type="button"
                        className="rounded-md border border-[#d9d2d0] bg-white px-2.5 py-1 text-[11px] font-bold text-dhs-dark hover:bg-gray-50"
                        onClick={onRefreshStorage}
                      >
                        ↻ Check Storage
                      </button>
                    )}
                  </div>

                  <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-gray-200">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#555]">
                    <span>
                      {dbStorage.dbName || "DHS_Project"}: <b>{formatStorageBytes(dbStorage.dataSizeBytes)}</b> data +{" "}
                      <b>{formatStorageBytes(dbStorage.indexSizeBytes)}</b> indexes
                      {dbStorage.avgRecordBytes > 0
                        ? ` · Avg ~${formatStorageBytes(dbStorage.avgRecordBytes)} / sheet`
                        : ""}
                    </span>
                    <span className="font-semibold text-dhs-dark">
                      Est. capacity left: ~{Number(dbStorage.estimatedRemainingRecords || 0).toLocaleString("en-IN")} more sheets
                    </span>
                  </div>

                  {dbStorage.otherDbsUsedBytes > 0 && (
                    <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-950">
                      <b>Extra DBs detected ({formatStorageBytes(dbStorage.otherDbsUsedBytes)}):</b>{" "}
                      {(dbStorage.otherDbNames || []).join(", ")} &mdash; Drop unused sample databases in Atlas/Compass to reclaim full 512 MB.
                    </div>
                  )}

                  {(isWarn || isDanger) && (
                    <div className={`mt-2 rounded-lg px-3 py-1.5 text-[11px] font-bold ${
                      isDanger ? "bg-red-100 text-red-900" : "bg-amber-100 text-amber-900"
                    }`}>
                      {isDanger
                        ? "⚠ Storage almost full (85%+). Click Export Excel (.xlsx) first to backup, then delete old delivered records."
                        : "⚠ Storage above 70%. Export Excel (.xlsx) backup and clear old records soon."}
                    </div>
                  )}
                </div>
              );
            })()}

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
                      <th className="whitespace-nowrap px-3.5 py-3 font-bold">Account Manager</th>
                      <th className="whitespace-nowrap px-3.5 py-3 font-bold">DHS Representative</th>
                      <th className="whitespace-nowrap px-3.5 py-3 font-bold">Updated</th>
                      <th className="whitespace-nowrap px-3.5 py-3 font-bold">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const multiGroupPalette = [
                        { bg: "bg-blue-50/75 hover:bg-blue-50", border: "border-l-4 border-l-blue-500", badge: "bg-blue-100 text-blue-800 border-blue-200" },
                        { bg: "bg-emerald-50/75 hover:bg-emerald-50", border: "border-l-4 border-l-emerald-500", badge: "bg-emerald-100 text-emerald-800 border-emerald-200" },
                        { bg: "bg-purple-50/75 hover:bg-purple-50", border: "border-l-4 border-l-purple-500", badge: "bg-purple-100 text-purple-800 border-purple-200" },
                        { bg: "bg-amber-50/75 hover:bg-amber-50", border: "border-l-4 border-l-amber-500", badge: "bg-amber-100 text-amber-800 border-amber-200" },
                        { bg: "bg-rose-50/75 hover:bg-rose-50", border: "border-l-4 border-l-rose-500", badge: "bg-rose-100 text-rose-800 border-rose-200" },
                      ];
                      const multiGroupColorMap = new Map();
                      let colorIdx = 0;
                      filteredRows.forEach(({ rec, vmCount }) => {
                        if (vmCount > 1 && !multiGroupColorMap.has(rec.id)) {
                          multiGroupColorMap.set(rec.id, multiGroupPalette[colorIdx % multiGroupPalette.length]);
                          colorIdx += 1;
                        }
                      });
                      return filteredRows.map(({ rowKey, rec, vm, vmIdx, vmCount, rowStatus }) => {
                        const isStatusLocked = !isSuperUser;
                        const isMulti = vmCount > 1;
                        const grpStyle = isMulti ? multiGroupColorMap.get(rec.id) : null;
                        return (
                          <tr
                            key={rowKey}
                            className={`border-t transition ${
                              isMulti
                                ? `${grpStyle.bg} ${grpStyle.border} ${
                                    vmIdx === 0 ? "border-t-2 border-t-gray-300" : "border-t-white/80"
                                  }`
                                : rec.id === activeId
                                ? "border-[#eee7e5] bg-[#fff5f3] hover:bg-[#faf8f7]"
                                : "border-[#eee7e5] bg-white hover:bg-[#faf8f7]"
                            }`}
                          >
                            <td className="whitespace-nowrap px-3.5 py-3 font-extrabold text-dhs-dark">
                              <div className="flex flex-col gap-1">
                                <span>{rec.id}</span>
                                {isMulti && (
                                  <span
                                    className={`inline-flex w-fit items-center rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${grpStyle.badge}`}
                                  >
                                    VM {vmIdx + 1} of {vmCount}
                                  </span>
                                )}
                              </div>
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
                                  rowStatus === "VM_REQUESTED"
                                    ? "border-purple-400 bg-purple-50 text-purple-900"
                                    : rowStatus === "DELIVERED"
                                    ? "border-green-400 bg-green-50 text-green-900"
                                    : rowStatus === "PENDING_SALES"
                                    ? "border-amber-300 bg-amber-50 text-amber-900"
                                    : rowStatus === "SUBMITTED"
                                    ? "border-blue-300 bg-blue-50 text-blue-900"
                                    : "border-dhs-border bg-white text-dhs-dark"
                                }`}
                                value={rowStatus}
                                onChange={(e) =>
                                  onStatusChange(rec.id, e.target.value, vmIdx, null)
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
                            <div className="font-semibold text-dhs-dark">
                              {rec.customer?.accountManager === "Other"
                                ? rec.customer?.accountManagerOther || "—"
                                : rec.customer?.accountManager || rec.salesSubmittedBy || "—"}
                            </div>
                            <div className="text-[11px] text-[#6b6b6b]">
                              {rec.customer?.ticketId ? `TKT: ${rec.customer.ticketId}` : ""}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-3 font-semibold text-dhs-dark">
                            {rec.acceptance?.representativeName || rec.dhsRepresentative || "—"}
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
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            )}
            </>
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
               disabled={superSubmitting}>
                {superSubmitting ? "Verifying..." : "Authorize & Change Status"}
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
      {/* === Stacked Super Admin Change User Password Modal === */}
      {pwModalUser && (
        <div
          role="dialog"
          aria-modal="true"
          className="nocap fixed inset-0 z-[10020] flex items-center justify-center bg-black/70 p-3 backdrop-blur-[2px]"
          onClick={() => setPwModalUser(null)}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setPwModalErr("");
              if (!pwModalInput.trim() || pwModalInput.trim().length < 4) {
                setPwModalErr("New password must be at least 4 characters.");
                return;
              }
              setPwModalSaving(true);
              try {
                await vmApi.changeUserPassword(pwModalUser.id || pwModalUser._id, {
                  newPassword: pwModalInput.trim(),
                  username: pwModalUsername.trim(),
                });
                setPwModalUser(null);
                if (onRefreshUsers) onRefreshUsers();
              } catch (err) {
                setPwModalErr(err?.message || "Failed to update password.");
              } finally {
                setPwModalSaving(false);
              }
            }}
            className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-blue-600 bg-dhs-dark px-5 py-3.5 text-white">
              <div className="min-w-0">
                <h3 className="m-0 text-sm font-extrabold">Change User Password</h3>
                <p className="mt-0.5 truncate text-[11px] text-gray-300">
                  {pwModalUser.name || pwModalUser.fullName || pwModalUser.email} ({pwModalUser.email})
                </p>
              </div>
              <button
                type="button"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-white/15 text-lg text-white hover:bg-dhs-red"
                onClick={() => setPwModalUser(null)}
              >
                ×
              </button>
            </div>
            <div className="space-y-3 p-5 text-xs">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-[#4a4a4a]">
                  Username (optional)
                </label>
                <input
                  type="text"
                  className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 text-xs outline-none focus:border-dhs-red focus:bg-white"
                  placeholder="Set or update username"
                  value={pwModalUsername}
                  onChange={(e) => setPwModalUsername(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-[#4a4a4a]">
                  New Password
                </label>
                <input
                  type="password"
                  required
                  autoFocus
                  className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 text-xs outline-none focus:border-dhs-red focus:bg-white"
                  placeholder="Enter new password"
                  value={pwModalInput}
                  onChange={(e) => setPwModalInput(e.target.value)}
                />
              </div>
              {pwModalErr && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                  {pwModalErr}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-dhs-border bg-dhs-label px-5 py-3">
              <button
                type="button"
                className="rounded-lg border border-[#d9d2d0] bg-white px-4 py-1.5 text-xs font-bold text-dhs-dark hover:bg-gray-50"
                onClick={() => setPwModalUser(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={pwModalSaving}
                className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {pwModalSaving ? "Saving..." : "Save New Password"}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
