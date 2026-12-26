import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RECORD_STATUSES } from "../constants/defaults";
import { validateReport } from "../utils/validation";
import { exportRecordsToExcel } from "../utils/storage";
import { getFirstMobilePassword } from "../utils/exportPdf";
import { vmApi } from "../api/vmApi";
import { CloseIcon } from "./UiIcons";

function formatMissingFieldLabel(key) {
  const map = {
    "customer.name": "Customer Name",
    "customer.accountManager": "Account Manager",
    "customer.accountManagerEmail": "Account Manager Email",
    "customer.contact": "Customer Contact",
    "customer.email": "Customer Email",
    "customer.orderRef": "Order / Ref No.",
    "customer.ticketId": "Ticket ID",
    "customer.serviceType": "Service Type",
    "customer.deliveryDate": "Date of Delivery",
    "security.antivirus": "Antivirus / Security",
    "security.monitoring": "Monitoring",
    "security.firewallProtection": "Firewall Protection",
    "security.rdpSshAccess": "RDP / SSH Access",
    "security.serviceTenure": "Service Tenure",
  };
  if (map[key]) return map[key];
  const vmMatch = /^vm\.(\d+)\.(.+)$/.exec(key);
  if (vmMatch) {
    const vmNum = Number(vmMatch[1]) + 1;
    const fMap = {
      hostName: "VM / Host Name",
      os: "Operating System",
      publicIp: "Public IP",
      privateIp: "Private IP",
      cpu: "CPU / vCPU",
      ram: "RAM",
      storage: "Storage / Drives",
      customerId: "Customer ID",
      countriesAllowed: "Countries Allowed",
      username: "Username",
      password: "Password",
      remoteAccess: "Remote Access",
      rdpPort: "RDP Port",
      controlPanel: "Control Panel",
      sqlUser: "SQL User",
      sqlPassword: "SQL Password",
    };
    return `VM ${vmNum}: ${fMap[vmMatch[2]] || vmMatch[2]}`;
  }
  return key;
}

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

const MULTI_VM_PALETTES = [
  {
    card: "border-sky-300/90 bg-sky-50/75",
    headerBorder: "border-sky-200/80",
    badge: "bg-sky-600 text-white",
    vmChip: "bg-sky-100 text-sky-900 border-sky-200",
    dot: "bg-sky-500",
  },
  {
    card: "border-emerald-300/90 bg-emerald-50/75",
    headerBorder: "border-emerald-200/80",
    badge: "bg-emerald-600 text-white",
    vmChip: "bg-emerald-100 text-emerald-900 border-emerald-200",
    dot: "bg-emerald-500",
  },
  {
    card: "border-violet-300/90 bg-violet-50/75",
    headerBorder: "border-violet-200/80",
    badge: "bg-violet-600 text-white",
    vmChip: "bg-violet-100 text-violet-900 border-violet-200",
    dot: "bg-violet-500",
  },
  {
    card: "border-amber-300/90 bg-amber-50/75",
    headerBorder: "border-amber-200/80",
    badge: "bg-amber-600 text-white",
    vmChip: "bg-amber-100 text-amber-900 border-amber-200",
    dot: "bg-amber-500",
  },
  {
    card: "border-rose-300/90 bg-rose-50/75",
    headerBorder: "border-rose-200/80",
    badge: "bg-rose-600 text-white",
    vmChip: "bg-rose-100 text-rose-900 border-rose-200",
    dot: "bg-rose-500",
  },
  {
    card: "border-cyan-300/90 bg-cyan-50/75",
    headerBorder: "border-cyan-200/80",
    badge: "bg-cyan-600 text-white",
    vmChip: "bg-cyan-100 text-cyan-900 border-cyan-200",
    dot: "bg-cyan-500",
  },
  {
    card: "border-indigo-300/90 bg-indigo-50/75",
    headerBorder: "border-indigo-200/80",
    badge: "bg-indigo-600 text-white",
    vmChip: "bg-indigo-100 text-indigo-900 border-indigo-200",
    dot: "bg-indigo-500",
  },
  {
    card: "border-orange-300/90 bg-orange-50/75",
    headerBorder: "border-orange-200/80",
    badge: "bg-orange-600 text-white",
    vmChip: "bg-orange-100 text-orange-900 border-orange-200",
    dot: "bg-orange-500",
  },
];

const Spinner = ({ className = "h-3.5 w-3.5" }) => (
  <svg
    className={`animate-spin shrink-0 ${className}`}
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <circle
      className="opacity-25"
      cx="12"
      cy="12"
      r="10"
      stroke="currentColor"
      strokeWidth="4"
    />
    <path
      className="opacity-85"
      fill="currentColor"
      d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z"
    />
  </svg>
);

const MIN_LOADER_MS = 900;
const waitMinLoader = async (startedAt, minMs = MIN_LOADER_MS) => {
  const remaining = minMs - (Date.now() - startedAt);
  if (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }
};

const STATUS_STYLE_MAP = {
  ALL: {
    btn: "border-slate-300 bg-white text-slate-800 hover:border-slate-400 hover:bg-slate-50",
    item: "text-slate-700 hover:bg-slate-100",
    activeItem: "bg-slate-100 text-slate-950 font-extrabold",
    dot: "bg-slate-500",
  },
  VM_REQUESTED: {
    btn: "border-purple-300 bg-purple-50 text-purple-900 hover:bg-purple-100",
    item: "text-purple-900 hover:bg-purple-50",
    activeItem: "bg-purple-100/90 text-purple-950 font-extrabold",
    dot: "bg-purple-500",
  },
  SAVED: {
    btn: "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100",
    item: "text-amber-900 hover:bg-amber-50",
    activeItem: "bg-amber-100/90 text-amber-950 font-extrabold",
    dot: "bg-amber-500",
  },
  DELIVERED: {
    btn: "border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100",
    item: "text-emerald-900 hover:bg-emerald-50",
    activeItem: "bg-emerald-100/90 text-emerald-950 font-extrabold",
    dot: "bg-emerald-500",
  },
};

function computeSmartDropdownPos(
  triggerEl,
  {
    estimatedHeight = 140,
    maxHeight = 240,
    minWidth = 152,
    gap = 4,
    scrollSelector = '[data-dhs-admin-scroll="true"]',
  } = {}
) {
  if (!triggerEl) return null;
  const rect = triggerEl.getBoundingClientRect();
  const scrollContainer = scrollSelector ? triggerEl.closest(scrollSelector) : null;
  const scRect = scrollContainer ? scrollContainer.getBoundingClientRect() : null;

  const topBound = scRect ? Math.max(8, scRect.top + 4) : 8;
  const bottomBound = scRect
    ? Math.min(window.innerHeight - 10, scRect.bottom - 4)
    : window.innerHeight - 10;

  const outOfView = scRect
    ? rect.bottom < scRect.top + 2 || rect.top > scRect.bottom - 2
    : rect.bottom < 0 || rect.top > window.innerHeight;

  const width = Math.max(minWidth, Math.round(rect.width));
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));

  const spaceBelow = Math.max(0, bottomBound - rect.bottom);
  const spaceAbove = Math.max(0, rect.top - topBound);
  const openUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
  const available = openUp ? spaceAbove : spaceBelow;
  const clampedMaxHeight = Math.max(96, Math.min(maxHeight, Math.floor(available - gap - 2)));

  return {
    openUp,
    top: openUp ? undefined : Math.round(rect.bottom + gap),
    bottom: openUp ? Math.round(window.innerHeight - rect.top + gap) : undefined,
    left: Math.round(left),
    width,
    maxHeight: clampedMaxHeight,
    hidden: outOfView,
  };
}

function StatusDropdown({ value, onChange, includeAll = false, fullWidth = false }) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0, width: 196, openUp: false, maxHeight: 220, hidden: false });
  const wrapRef = useRef(null);
  const btnRef = useRef(null);
  const menuRef = useRef(null);

  const items = includeAll
    ? [{ value: "ALL", label: "All Statuses" }, ...RECORD_STATUSES]
    : RECORD_STATUSES;

  const computePos = () => {
    const pos = computeSmartDropdownPos(btnRef.current, {
      estimatedHeight: includeAll ? 190 : 150,
      maxHeight: 240,
      minWidth: 196,
      gap: 6,
    });
    if (pos) setMenuPos(pos);
  };

  useEffect(() => {
    if (!open) return;
    const onDocPointerDown = (e) => {
      const inTrigger = wrapRef.current && wrapRef.current.contains(e.target);
      const inMenu = menuRef.current && menuRef.current.contains(e.target);
      if (!inTrigger && !inMenu) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    const onReposition = () => computePos();
    document.addEventListener("pointerdown", onDocPointerDown, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onReposition, true);
    window.addEventListener("resize", onReposition);
    return () => {
      document.removeEventListener("pointerdown", onDocPointerDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onReposition, true);
      window.removeEventListener("resize", onReposition);
    };
  }, [open]);

  const currentStyle = STATUS_STYLE_MAP[value] || STATUS_STYLE_MAP.SAVED;
  const currentLabel = value === "ALL" ? "All Statuses" : getStatusLabel(value);

  return (
    <div ref={wrapRef} className={fullWidth ? "relative w-full md:w-48" : "relative inline-block"}>
      <button
        ref={btnRef}
        type="button"
        onClick={() => {
          if (!open) computePos();
          setOpen((o) => !o);
        }}
        className={`inline-flex items-center gap-2 rounded-lg border font-bold shadow-2xs transition ${
          fullWidth
            ? "w-full justify-between px-3 py-2 text-[13px]"
            : "px-2.5 py-1 text-[11.5px]"
        } ${currentStyle.btn}`}
      >
        <span className="inline-flex min-w-0 items-center gap-2 truncate">
          <span className={`h-2 w-2 shrink-0 rounded-full ${currentStyle.dot}`} />
          <span className="truncate">{currentLabel}</span>
        </span>
        <svg
          className={`h-3.5 w-3.5 shrink-0 opacity-70 transition-transform duration-150 ${open ? "rotate-180" : ""}`}
          viewBox="0 0 20 20"
          fill="currentColor"
        >
          <path
            fillRule="evenodd"
            d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
            clipRule="evenodd"
          />
        </svg>
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: "fixed",
              ...(menuPos.openUp ? { bottom: menuPos.bottom } : { top: menuPos.top }),
              left: menuPos.left,
              width: menuPos.width,
              maxHeight: menuPos.maxHeight || 240,
              overflowY: "auto",
              transformOrigin: menuPos.openUp ? "bottom left" : "top left",
              ...(menuPos.hidden ? { visibility: "hidden", pointerEvents: "none" } : {}),
            }}
            className="dhs-menu-anim z-[10090] rounded-xl border border-slate-200/90 bg-white/95 p-1 shadow-2xl backdrop-blur-md"
          >
            {items.map((s) => {
              const st = STATUS_STYLE_MAP[s.value] || STATUS_STYLE_MAP.SAVED;
              const isSelected = s.value === value;
              return (
                <button
                  key={s.value}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    if (s.value !== value) onChange(s.value);
                  }}
                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11.5px] font-semibold transition ${
                    isSelected ? st.activeItem : st.item
                  }`}
                >
                  <span className={`h-2 w-2 shrink-0 rounded-full ${st.dot}`} />
                  <span className="flex-1">{s.label}</span>
                  {isSelected && <span className="text-[11px]">✓</span>}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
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
  customAccountManagers = [],
  allowNormalUsersAddAm = true,
  onToggleAllowNormalUsersAddAm = null,
  testButtonsEnabled = false,
  onToggleTestButtons = null,
  onRefreshAccountManagers = null,
  onAddAccountManager = null,
  onDeleteAccountManager = null,
  excelFileName = "",
  onSyncExcel = null,
  onLinkExcel = null,
  exporting = false,
  loadingRecords = false,
  isClosing = false,
  genieStyle = null,
  onClose,
  onRefresh,
  onNewSheet,
  onEditRecord,
  onExportRecord,
  onStatusChange,
  canDeleteAll = false,
  onDeleteRecord,
  onDeleteAll,
}) {
  const [activeTab, setActiveTab] = useState(
    isSuperUser && initialTab === "users" ? "users" : "records"
  );
  const [userSearch, setUserSearch] = useState("");
  const [refreshingDb, setRefreshingDb] = useState(false);
  const [refreshingUsers, setRefreshingUsers] = useState(false);
  const [refreshingStorage, setRefreshingStorage] = useState(false);
  const [syncingExcel, setSyncingExcel] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [openRoleMenuId, setOpenRoleMenuId] = useState(null);
  const [roleMenuPos, setRoleMenuPos] = useState(null);
  const roleTriggerRef = useRef(null);
  const [preApproveMenuOpen, setPreApproveMenuOpen] = useState(false);
  const [preApproveMenuPos, setPreApproveMenuPos] = useState(null);
  const preApproveTriggerRef = useRef(null);

  useEffect(() => {
    if (!openRoleMenuId && !preApproveMenuOpen) return;
    const closeMenus = () => {
      setOpenRoleMenuId(null);
      setRoleMenuPos(null);
      setPreApproveMenuOpen(false);
      setPreApproveMenuPos(null);
      setHoveredOpt(null);
    };
    const repositionOpenMenus = () => {
      if (openRoleMenuId && roleTriggerRef.current) {
        const pos = computeSmartDropdownPos(roleTriggerRef.current, {
          estimatedHeight: 132,
          maxHeight: 200,
          minWidth: 152,
          gap: 4,
        });
        if (pos) setRoleMenuPos(pos);
      }
      if (preApproveMenuOpen && preApproveTriggerRef.current) {
        const pos = computeSmartDropdownPos(preApproveTriggerRef.current, {
          estimatedHeight: 136,
          maxHeight: 200,
          minWidth: 152,
          gap: 4,
        });
        if (pos) setPreApproveMenuPos(pos);
      }
    };
    const onPointerDown = (e) => {
      const targetEl = e.target instanceof Element ? e.target : null;
      if (targetEl?.closest('[data-dhs-dropdown-panel="true"]')) {
        return;
      }
      if (openRoleMenuId && targetEl?.closest(`[data-dhs-role-menu="${openRoleMenuId}"]`)) {
        return;
      }
      if (preApproveMenuOpen && targetEl?.closest('[data-dhs-preapprove-menu="true"]')) {
        return;
      }
      closeMenus();
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeMenus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", repositionOpenMenus, true);
    window.addEventListener("resize", repositionOpenMenus);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", repositionOpenMenus, true);
      window.removeEventListener("resize", repositionOpenMenus);
    };
  }, [openRoleMenuId, preApproveMenuOpen]);
  const effectiveCanDeleteAll = Boolean(isSuperUser || canDeleteAll);
  const toggleUserDeletePerm = (userObj) => {
    const currentVal = Boolean(userObj?.canDeleteAll || userObj?.canDeleteDelivered);
    const nextVal = !currentVal;
    if (onUpdateUserAccess) {
      onUpdateUserAccess(userObj.id, { canDeleteAll: nextVal, canDeleteDelivered: nextVal });
    }
  };
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserName, setNewUserName] = useState("");
  const [newUserUsername, setNewUserUsername] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserRole, setNewUserRole] = useState("SALES");
  const [newAmName, setNewAmName] = useState("");
  const [newAmEmail, setNewAmEmail] = useState("");
  const [pwModalUser, setPwModalUser] = useState(null);
  const [pwModalInput, setPwModalInput] = useState("");
  const [pwModalUsername, setPwModalUsername] = useState("");
  const [pwModalErr, setPwModalErr] = useState("");
  const [pwModalSaving, setPwModalSaving] = useState(false);
  const [showNewUserPw, setShowNewUserPw] = useState(false);
  const [showModalPw, setShowModalPw] = useState(false);
  const [hoveredOpt, setHoveredOpt] = useState(null);
  const [localTestEnabled, setLocalTestEnabled] = useState(() => {
    try {
      return localStorage.getItem("dhs_test_buttons_enabled_v1") === "true";
    } catch {
      return Boolean(testButtonsEnabled);
    }
  });
  useEffect(() => {
    setLocalTestEnabled(Boolean(testButtonsEnabled));
  }, [testButtonsEnabled]);
  const effectiveTestEnabled =
    typeof onToggleTestButtons === "function" ? Boolean(testButtonsEnabled) : localTestEnabled;
  const triggerTestButtonsToggle = () => {
    const next = !effectiveTestEnabled;
    setLocalTestEnabled(next);
    if (typeof onToggleTestButtons === "function") {
      onToggleTestButtons(next);
    } else {
      try {
        localStorage.setItem("dhs_test_buttons_enabled_v1", next ? "true" : "false");
        window.dispatchEvent(new Event("dhs:test-buttons-changed"));
      } catch {}
    }
  };
  const [addingUser, setAddingUser] = useState(false);
  const [superSubmitting, setSuperSubmitting] = useState(false);

  const [search, setSearch] = useState("");
  const multiColorMapRef = useRef(new Map());
  const getGroupPalette = (recId) => {
    const key = String(recId || "");
    if (!multiColorMapRef.current.has(key)) {
      const usedCount = multiColorMapRef.current.size;
      const randIdx =
        usedCount === 0
          ? Math.floor(Math.random() * MULTI_VM_PALETTES.length)
          : (Math.floor(Math.random() * MULTI_VM_PALETTES.length) + usedCount) %
            MULTI_VM_PALETTES.length;
      multiColorMapRef.current.set(key, MULTI_VM_PALETTES[randIdx]);
    }
    return multiColorMapRef.current.get(key);
  };
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [exportModalRow, setExportModalRow] = useState(null);
  const [incompleteModal, setIncompleteModal] = useState(null);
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
  const allLinkedManagers = Array.isArray(customAccountManagers)
    ? customAccountManagers
    : [];
  const canAddManagersHere = isSuperUser || Boolean(allowNormalUsersAddAm);
  const managedUsersList = (portalUsers || []).filter((u) => {
    if (u.status === "PENDING") return false;
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return [u.name, u.email, u.role, u.status].join(" ").toLowerCase().includes(q);
  });

  const handlePreApproveSubmit = async (e) => {
    e.preventDefault();
    if (!onPreApproveUser || !newUserEmail.trim()) return;
    const startedAt = Date.now();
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
      await waitMinLoader(startedAt);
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
    const startedAt = Date.now();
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
      await waitMinLoader(startedAt);
      setSuperSubmitting(false);
    }
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Admin Panel"
        className={`${isClosing ? "dhs-backdrop-out" : "dhs-backdrop-anim"} nocap fixed inset-0 z-[9998] flex items-center justify-center bg-black/65 p-2.5 backdrop-blur-[2px] sm:p-5`}
        onClick={onClose}
      >
        <div
          style={genieStyle || undefined}
          className={`${isClosing ? "dhs-genie-out" : "dhs-genie-in"} flex max-h-[92vh] w-full max-w-[1200px] flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-[#f8f9fb] shadow-[0_24px_70px_rgba(0,0,0,0.35)]`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Modal Header */}
          <div className="flex flex-none flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-gradient-to-r from-[#0f1117] via-[#161a26] to-[#0f1117] px-6 py-4 text-white">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-dhs-red to-[#b32400] text-sm font-black tracking-tight text-white shadow-inner ring-1 ring-white/20">
                DC
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="m-0 text-base font-extrabold tracking-tight text-white sm:text-[17px]">
                    Admin Panel
                  </h2>
                  {isSuperUser ? (
                    <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-300 ring-1 ring-amber-400/30">
                      ★ Super Admin
                    </span>
                  ) : (
                    <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sky-300 ring-1 ring-sky-400/30">
                      Admin
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11.5px] text-gray-400">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        dbStatus === "online"
                          ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]"
                          : dbStatus === "offline"
                          ? "bg-red-500"
                          : "bg-amber-400 animate-pulse"
                      }`}
                    />
                    <span className="font-semibold text-gray-200">
                      {dbStatus === "online" ? "Online" : dbStatus === "offline" ? "Offline" : "Connecting"}
                    </span>
                  </span>
                  <span className="text-white/20">&bull;</span>
                  <span>
                    <b className="text-white">{totalVms}</b> VM{totalVms === 1 ? "" : "s"} across{" "}
                    <b className="text-white">{records.length}</b> sheet{records.length === 1 ? "" : "s"}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isSuperUser && (
                <button
                  type="button"
                  title="Enable or disable Test Fill buttons across Sales View, Admin & Super Admin panels"
                  onClick={triggerTestButtonsToggle}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "8px",
                    borderRadius: "12px",
                    padding: "7px 12px",
                    fontSize: "12px",
                    fontWeight: 800,
                    cursor: "pointer",
                    border: effectiveTestEnabled ? "1px solid #fbbf24" : "1px solid rgba(255,255,255,0.22)",
                    backgroundColor: effectiveTestEnabled ? "rgba(245, 158, 11, 0.22)" : "rgba(255,255,255,0.08)",
                    color: effectiveTestEnabled ? "#fde68a" : "#e2e8f0",
                    transition: "all 0.15s ease",
                  }}
                >
                  <span
                    style={{
                      position: "relative",
                      display: "inline-flex",
                      alignItems: "center",
                      width: "30px",
                      height: "17px",
                      borderRadius: "9999px",
                      backgroundColor: effectiveTestEnabled ? "#f59e0b" : "#64748b",
                      padding: "2px",
                      transition: "background-color 0.15s ease",
                      flexShrink: 0,
                    }}
                  >
                    <span
                      style={{
                        width: "13px",
                        height: "13px",
                        borderRadius: "9999px",
                        backgroundColor: "#ffffff",
                        boxShadow: "0 1px 2px rgba(0,0,0,0.3)",
                        transform: effectiveTestEnabled ? "translateX(13px)" : "translateX(0px)",
                        transition: "transform 0.15s ease",
                      }}
                    />
                  </span>
                  <span>
                    ⚡ Test Mode: {effectiveTestEnabled ? "ON" : "OFF"}
                  </span>
                </button>
              )}
              <button
                type="button"
                className="rounded-xl bg-gradient-to-r from-dhs-red to-[#c23318] px-4 py-2 text-xs font-extrabold text-white shadow-sm transition hover:brightness-110"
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
                aria-label="Close Admin Panel"
                title="Close Admin Panel"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-gray-200 transition hover:bg-dhs-red hover:text-white"
                onClick={() => {
                  setExportModalRow(null);
                  setSubConfirm(null);
                  setSuperUnlockRow(null);
                  onClose();
                }}
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Slim Live Activity Bar inside Admin Panel */}
          {(refreshingDb || loadingRecords || refreshingUsers || refreshingStorage || syncingExcel || exportingExcel || exporting || confirmBusy) && (
            <div className="h-[3px] w-full flex-none overflow-hidden bg-gray-200">
              <div className="dhs-mac-bar h-full w-1/3 bg-gradient-to-r from-transparent via-dhs-red to-transparent" />
            </div>
          )}

          {/* Navigation Tab Bar */}
          <div className="flex flex-none flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-5 py-2.5">
            <button
              type="button"
              onClick={() => setActiveTab("records")}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition ${
                activeTab === "records"
                  ? "bg-slate-900 text-white shadow-xs"
                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              VM Records ({totalVms})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("managers");
                if (onRefreshAccountManagers) onRefreshAccountManagers();
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition ${
                activeTab === "managers"
                  ? "bg-slate-900 text-white shadow-xs"
                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              <span>Account Managers</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold leading-none ${
                  activeTab === "managers"
                    ? "bg-white/20 text-white"
                    : "bg-slate-200 text-slate-700"
                }`}
              >
                {allLinkedManagers.length}
              </span>
            </button>
            {isSuperUser && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab("users");
                  if (onRefreshUsers) onRefreshUsers();
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition ${
                  activeTab === "users"
                    ? "bg-dhs-red text-white shadow-xs"
                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                <span>Users &amp; Approvals</span>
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
            )}
          </div>

          {/* Scrollable Modal Body */}
          <div data-dhs-admin-scroll="true" className="flex-1 overflow-y-auto p-4 sm:p-5">
            {activeTab === "managers" ? (
              <div className="space-y-4">
                <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="m-0 text-base font-extrabold text-slate-900">
                        Account Managers &mdash; Linked Directory ({allLinkedManagers.length})
                      </h3>
                      <p className="mt-0.5 mb-0 text-xs text-slate-500">
                        Every manager&apos;s Name and Email are 2-way linked for instant auto-fill on the delivery sheet.
                      </p>
                    </div>
                    {isSuperUser && onToggleAllowNormalUsersAddAm && (
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-800 transition hover:border-slate-300">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-dhs-red"
                          checked={Boolean(allowNormalUsersAddAm)}
                          onChange={(e) => onToggleAllowNormalUsersAddAm(e.target.checked)}
                        />
                        <span>
                          Normal Users Can Add:{" "}
                          <b className={allowNormalUsersAddAm ? "text-emerald-700" : "text-red-600"}>
                            {allowNormalUsersAddAm ? "ON" : "OFF"}
                          </b>
                        </span>
                      </label>
                    )}
                  </div>

                  {canAddManagersHere && onAddAccountManager ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!newAmName.trim() || !newAmEmail.trim()) return;
                        onAddAccountManager({ name: newAmName.trim(), email: newAmEmail.trim() });
                        setNewAmName("");
                        setNewAmEmail("");
                      }}
                      className="mb-5 grid grid-cols-1 gap-2.5 rounded-2xl border border-slate-200/80 bg-[#f8f9fb] p-3.5 sm:grid-cols-[1fr_1fr_auto]"
                    >
                      <input
                        type="text"
                        required
                        placeholder="Manager Full Name (e.g. Rahul Sharma)"
                        className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-900 outline-none focus:border-dhs-red"
                        value={newAmName}
                        onChange={(e) => setNewAmName(e.target.value)}
                      />
                      <input
                        type="email"
                        required
                        placeholder="Manager Email ID (e.g. rahul@dhscloudservices.com)"
                        className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-900 outline-none focus:border-dhs-red"
                        value={newAmEmail}
                        onChange={(e) => setNewAmEmail(e.target.value)}
                      />
                      <button
                        type="submit"
                        className="whitespace-nowrap rounded-xl bg-slate-900 px-4 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-black"
                      >
                        + Link New Manager
                      </button>
                    </form>
                  ) : (
                    <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
                      Adding new managers is currently restricted by the Super Admin.
                    </div>
                  )}

                  {/* Linked Name <─── 🔗 ───> Email Cards for ALL Account Managers */}
                  {allLinkedManagers.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 px-5 py-8 text-center">
                      <div className="text-sm font-extrabold text-slate-800">
                        No Account Managers Found
                      </div>
                      <p className="mt-1 mb-0 text-xs text-slate-500">
                        Add a manager&apos;s Name and Email above to save and sync live across all users.
                      </p>
                    </div>
                  ) : (
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    {allLinkedManagers.map((m) => (
                      <div
                        key={`${m.name}_${m.email}`}
                        className="group flex items-center justify-between gap-2 rounded-2xl border border-slate-200/90 bg-gradient-to-r from-white via-[#fafbfd] to-white px-3.5 py-2.5 shadow-2xs transition hover:border-slate-300 hover:shadow-xs"
                      >
                        {/* Left: Name */}
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-extrabold text-white">
                            {String(m.name || "M").trim().slice(0, 1).toUpperCase()}
                          </div>
                          <span className="truncate text-xs font-extrabold text-slate-900">
                            {m.name}
                          </span>
                        </div>

                        {/* Center: <──── 🔗 ────> Visual Link Connector */}
                        <div className="flex shrink-0 items-center gap-1 px-1 text-slate-400">
                          <span className="text-[10px] font-bold">◀</span>
                          <span className="h-px w-4 border-t border-dashed border-slate-400 sm:w-6" />
                          <span className="flex h-5 w-5 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700 shadow-2xs">
                            🔗
                          </span>
                          <span className="h-px w-4 border-t border-dashed border-slate-400 sm:w-6" />
                          <span className="text-[10px] font-bold">▶</span>
                        </div>

                        {/* Right: Email + Action */}
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            title={m.email}
                            className="truncate rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                          >
                            {m.email}
                          </span>
                          {(isSuperUser || canAddManagersHere) && onDeleteAccountManager && (
                            <button
                              type="button"
                              aria-label="Remove manager"
                              title="Remove manager"
                              onClick={() => onDeleteAccountManager(m.email)}
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-600 transition hover:bg-red-600 hover:text-white"
                            >
                              <CloseIcon className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  )}
                </div>
              </div>
            ) : isSuperUser && activeTab === "users" ? (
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
                        disabled={refreshingUsers}
                        onClick={async () => {
                          if (!onRefreshUsers || refreshingUsers) return;
                          const startedAt = Date.now();
                          setRefreshingUsers(true);
                          try {
                            await onRefreshUsers();
                          } finally {
                            await waitMinLoader(startedAt);
                            setRefreshingUsers(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-amber-950 hover:bg-amber-100 disabled:opacity-60"
                      >
                        {refreshingUsers && <Spinner className="h-3 w-3" />}
                        <span>{refreshingUsers ? "Refreshing..." : "↻ Refresh Users"}</span>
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
                            <div className="flex h-9 w-9 shrink-0 select-none items-center justify-center rounded-full bg-dhs-red text-xs font-extrabold leading-none text-white">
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
                              <div className="truncate text-[11px] text-[#555]">{u.email}</div>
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
                    <div style={{ position: "relative", width: "100%" }}>
                      <input
                        type={showNewUserPw ? "text" : "password"}
                        placeholder="Password (optional)"
                        className="h-full w-full rounded-lg border border-[#d9d2d0] bg-white px-3 py-2 text-xs outline-none focus:border-dhs-red"
                        style={{ width: "100%", paddingRight: "34px", boxSizing: "border-box" }}
                        value={newUserPassword}
                        onChange={(e) => setNewUserPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        tabIndex={-1}
                        title={showNewUserPw ? "Hide password" : "Show password"}
                        onClick={() => setShowNewUserPw((v) => !v)}
                        style={{
                          position: "absolute",
                          right: "4px",
                          top: 0,
                          bottom: 0,
                          height: "100%",
                          width: "28px",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          padding: 0,
                          margin: 0,
                          transform: "none",
                          border: "none",
                          background: "transparent",
                          cursor: "pointer",
                          lineHeight: 1,
                          zIndex: 2,
                        }}
                        className="text-slate-500 transition hover:text-dhs-red"
                      >
                        {showNewUserPw ? (
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M3 3l18 18" />
                          </svg>
                        ) : (
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                            <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                          </svg>
                        )}
                      </button>
                    </div>
                    <div data-dhs-preapprove-menu="true" style={{ position: "relative", width: "100%" }}>
                      <button
                        ref={preApproveTriggerRef}
                        type="button"
                        onClick={(e) => {
                          if (preApproveMenuOpen) {
                            setPreApproveMenuOpen(false);
                            setPreApproveMenuPos(null);
                          } else {
                            setOpenRoleMenuId(null);
                            setRoleMenuPos(null);
                            const pos = computeSmartDropdownPos(e.currentTarget, {
                              estimatedHeight: 136,
                              maxHeight: 200,
                              minWidth: 152,
                              gap: 4,
                            });
                            setPreApproveMenuPos(pos);
                            setPreApproveMenuOpen(true);
                          }
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#d9d2d0] bg-white px-3 py-2 text-xs font-bold text-dhs-dark transition hover:border-slate-400 focus:border-dhs-red"
                        style={{ width: "100%", backgroundColor: "#ffffff", boxSizing: "border-box" }}
                      >
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {newUserRole === "SALES"
                            ? "Sales View"
                            : newUserRole === "SUPER_USER"
                            ? "Super Admin"
                            : "System Admin View"}
                        </span>
                        <svg
                          width="14"
                          height="14"
                          style={{
                            flexShrink: 0,
                            opacity: 0.7,
                            transform: preApproveMenuOpen ? "rotate(180deg)" : "none",
                            transition: "transform 150ms ease",
                          }}
                          viewBox="0 0 20 20"
                          fill="currentColor"
                        >
                          <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
                        </svg>
                      </button>
                      {preApproveMenuOpen &&
                        preApproveMenuPos &&
                        createPortal(
                          <div
                            data-dhs-dropdown-panel="true"
                            style={{
                              position: "fixed",
                              ...(preApproveMenuPos.openUp
                                ? { bottom: preApproveMenuPos.bottom }
                                : { top: preApproveMenuPos.top }),
                              left: preApproveMenuPos.left,
                              width: preApproveMenuPos.width,
                              maxHeight: preApproveMenuPos.maxHeight || 200,
                              overflowY: "auto",
                              boxSizing: "border-box",
                              zIndex: 10095,
                              backgroundColor: "#ffffff",
                              opacity: 1,
                              border: "1px solid #cbd5e1",
                              borderRadius: "10px",
                              padding: "4px",
                              boxShadow: "0 14px 30px rgba(15, 23, 42, 0.24)",
                              ...(preApproveMenuPos.hidden
                                ? { visibility: "hidden", pointerEvents: "none" }
                                : {}),
                            }}
                          >
                            {[
                              { value: "SALES", label: "Sales View", dot: "#10b981" },
                              { value: "USER", label: "System Admin View", dot: "#0ea5e9" },
                              { value: "SUPER_USER", label: "Super Admin", dot: "#f59e0b" },
                            ].map((opt) => {
                              const active = newUserRole === opt.value;
                              const isHov = hoveredOpt === `pre_${opt.value}`;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onMouseEnter={() => setHoveredOpt(`pre_${opt.value}`)}
                                  onMouseLeave={() => setHoveredOpt(null)}
                                  onClick={() => {
                                    setNewUserRole(opt.value);
                                    setPreApproveMenuOpen(false);
                                    setPreApproveMenuPos(null);
                                    setHoveredOpt(null);
                                  }}
                                  style={{
                                    display: "flex",
                                    width: "100%",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    borderRadius: "7px",
                                    padding: "7px 10px",
                                    textAlign: "left",
                                    fontSize: "12px",
                                    fontWeight: 600,
                                    border: "none",
                                    cursor: "pointer",
                                    backgroundColor: active ? "#151822" : isHov ? "#fdecec" : "#ffffff",
                                    color: active ? "#ffffff" : isHov ? "#c82315" : "#334155",
                                  }}
                                >
                                  <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                                    <span style={{ width: "6px", height: "6px", borderRadius: "9999px", backgroundColor: opt.dot, flexShrink: 0 }} />
                                    <span>{opt.label}</span>
                                  </span>
                                  {active && <span style={{ fontSize: "11px" }}>✓</span>}
                                </button>
                              );
                            })}
                          </div>,
                          document.body
                        )}
                    </div>
                    <button
                      type="submit"
                      disabled={addingUser}
                      className="whitespace-nowrap rounded-lg bg-dhs-dark px-4 py-2 text-xs font-extrabold text-white hover:bg-black disabled:opacity-60"
                    >
                      {addingUser ? (
                        <span className="inline-flex items-center justify-center gap-1.5">
                          <Spinner className="h-3 w-3" />
                          <span>Saving...</span>
                        </span>
                      ) : (
                        "+ Pre-Approve"
                      )}
                    </button>
                  </div>
                </form>

                {/* Approved & Disabled Users Table */}
                <div>
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="m-0 text-sm font-extrabold text-dhs-dark">
                      Registered Portal Users ({managedUsersList.length})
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
                      No approved or disabled portal users yet.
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
                          {(() => {
                            const OWNER_EMAIL = String(
                              import.meta.env.VITE_OWNER_EMAIL || "tshubhamucem@gmail.com"
                            )
                              .trim()
                              .toLowerCase();
                            const GENERIC_OWNER_NAMES = new Set([
                              "project owner",
                              "project_owner",
                              "owner",
                              "super admin",
                              "super_admin",
                              "super_user",
                              "admin",
                            ]);
                            const ENV_OWNER_NAME = String(
                              import.meta.env.VITE_OWNER_NAME || ""
                            ).trim();
                            const resolveRowDisplayName = (usr, isOwner) => {
                              const cands = [usr?.name, usr?.fullName, usr?.username];
                              for (const c of cands) {
                                const clean = String(c || "").trim();
                                if (!clean) continue;
                                if (isOwner && GENERIC_OWNER_NAMES.has(clean.toLowerCase())) continue;
                                return clean;
                              }
                              if (isOwner) {
                                return ENV_OWNER_NAME &&
                                  !GENERIC_OWNER_NAMES.has(ENV_OWNER_NAME.toLowerCase())
                                  ? ENV_OWNER_NAME
                                  : "Shubham";
                              }
                              return usr?.email || "User";
                            };
                            const normalizedCurrentEmail = String(currentUserEmail || "")
                              .trim()
                              .toLowerCase();
                            const isCurrentUserOwner = Boolean(
                              normalizedCurrentEmail &&
                                (normalizedCurrentEmail === OWNER_EMAIL ||
                                  managedUsersList.some(
                                    (usr) =>
                                      String(usr.email || "").trim().toLowerCase() ===
                                        normalizedCurrentEmail && Boolean(usr.isPrimarySuperAdmin)
                                  ))
                            );
                            return managedUsersList.map((u) => {
                              const rowEmail = String(u.email || "").trim().toLowerCase();
                              const isSelf = Boolean(
                                normalizedCurrentEmail && rowEmail === normalizedCurrentEmail
                              );
                              const isOwnerRow = Boolean(
                                u.isPrimarySuperAdmin || rowEmail === OWNER_EMAIL
                              );
                              const displayName = resolveRowDisplayName(u, isOwnerRow);
                              const avatarInitial = displayName.trim().slice(0, 1).toUpperCase() || "U";
                              // Owner (tshubhamucem@gmail.com) is ALWAYS protected from everyone.
                              // Owner can edit EVERYONE else (including other Super Admins).
                              // Non-owner Super Admins cannot edit Owner, themselves, or other Super Admins.
                              const isOtherSuperLocked = Boolean(
                                !isCurrentUserOwner && u.role === "SUPER_USER" && !isSelf
                              );
                              const isRoleLocked = Boolean(
                                isOwnerRow || isSelf || isOtherSuperLocked
                              );
                              const isDisabledUser = u.status === "DISABLED";
                              const avatarClasses = isOwnerRow
                                ? "bg-gradient-to-br from-amber-300 via-amber-500 to-orange-600 text-[#1c1204] ring-2 ring-amber-300/80 shadow-sm"
                                : isDisabledUser
                                ? "bg-slate-200 text-slate-500"
                                : u.role === "SUPER_USER"
                                ? "bg-gradient-to-br from-dhs-red to-amber-500 text-white ring-1 ring-amber-300/60"
                                : u.role === "SALES"
                                ? "bg-gradient-to-br from-emerald-500 to-teal-600 text-white"
                                : "bg-gradient-to-br from-sky-500 to-indigo-600 text-white";
                              const roleDotColor =
                                u.role === "SUPER_USER"
                                  ? "#f59e0b"
                                  : u.role === "SALES"
                                  ? "#10b981"
                                  : "#0ea5e9";

                              return (
                                <tr
                                  key={u.id}
                                  className={`border-t border-[#eee7e5] transition-colors ${
                                    isOwnerRow
                                      ? "bg-gradient-to-r from-amber-50/75 via-[#fffdf7] to-white shadow-[inset_3px_0_0_#f59e0b]"
                                      : isDisabledUser
                                      ? "bg-slate-50/60 hover:bg-slate-50"
                                      : "bg-white hover:bg-[#faf8f7]"
                                  }`}
                                  style={{ position: "relative", zIndex: openRoleMenuId === u.id ? 60 : "auto" }}
                                >
                                  <td className="px-3.5 py-3">
                                    <div className="flex items-center gap-2.5">
                                      <div
                                        className={`relative flex h-8 w-8 shrink-0 select-none items-center justify-center rounded-full text-xs font-black leading-none ${avatarClasses}`}
                                      >
                                        <span>{avatarInitial}</span>
                                        {isOwnerRow && (
                                          <span
                                            aria-hidden="true"
                                            className="absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#161822] ring-1 ring-amber-300 shadow-xs"
                                          >
                                            <svg className="h-2.5 w-2.5 text-amber-300" viewBox="0 0 24 24" fill="currentColor">
                                              <path d="M5 16L3 6l5.5 4L12 4l3.5 6L21 6l-2 10H5zm14 3a1 1 0 01-1 1H6a1 1 0 01-1-1v-1h14v1z" />
                                            </svg>
                                          </span>
                                        )}
                                      </div>
                                      <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="font-extrabold text-dhs-dark">
                                            {displayName}
                                          </span>
                                          {isSelf && (
                                            <span className="inline-flex items-center rounded-full border border-amber-300/90 bg-gradient-to-r from-amber-100 to-yellow-50 px-2 py-[1.5px] text-[9px] font-black uppercase tracking-wider text-amber-900 shadow-2xs">
                                              YOU
                                            </span>
                                          )}
                                          {isOwnerRow && (
                                            <span
                                              title="Primary Owner Account — protected from edits, role changes, password reset, and deletion"
                                              className="inline-flex items-center gap-1 rounded-full border border-amber-400/65 bg-gradient-to-r from-[#141722] via-[#282012] to-[#141722] px-2.5 py-[2px] text-[9px] font-black uppercase tracking-[0.07em] text-amber-300 shadow-xs"
                                            >
                                              <svg className="h-2.5 w-2.5 text-amber-400" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                                <path d="M5 16L3 6l5.5 4L12 4l3.5 6L21 6l-2 10H5zm14 3a1 1 0 01-1 1H6a1 1 0 01-1-1v-1h14v1z" />
                                              </svg>
                                              <span>OWNER · PROTECTED</span>
                                            </span>
                                          )}
                                        </div>
                                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#6b6b6b]">
                                          <span className="truncate">{u.email}</span>
                                          <span
                                            className={`inline-flex items-center rounded-full border px-1.5 py-[0.5px] text-[9px] font-bold ${
                                              u.authProvider === "local"
                                                ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                                                : "border-sky-200 bg-sky-50 text-sky-700"
                                            }`}
                                          >
                                            {u.authProvider === "local" ? "Password" : "Google"}
                                          </span>
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="whitespace-nowrap px-3.5 py-3">
                                    <div className="inline-flex items-center gap-2">
                                      <div data-dhs-role-menu={u.id} style={{ position: "relative", width: "152px", flexShrink: 0, zIndex: openRoleMenuId === u.id ? 90 : "auto" }}>
                                        {isOwnerRow ? (
                                          <div
                                            title="Owner — Super Admin role is permanently locked"
                                            style={{ width: "100%", boxSizing: "border-box" }}
                                            className="inline-flex items-center justify-between gap-2 rounded-lg border border-amber-300/90 bg-gradient-to-r from-amber-50 via-yellow-50/80 to-amber-100/60 px-2.5 py-1.5 text-xs font-extrabold text-amber-950 shadow-2xs"
                                          >
                                            <span className="inline-flex items-center gap-1.5">
                                              <span className="h-2 w-2 rounded-full bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.7)]" />
                                              <span>Super Admin</span>
                                            </span>
                                            <svg className="h-3.5 w-3.5 shrink-0 text-amber-600" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                                              <path fillRule="evenodd" d="M10 1a4.5 4.5 0 00-4.5 4.5V9H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-.5V5.5A4.5 4.5 0 0010 1zm3 8V5.5a3 3 0 10-6 0V9h6z" clipRule="evenodd" />
                                            </svg>
                                          </div>
                                        ) : (
                                          <>
                                            <button
                                              type="button"
                                              disabled={isRoleLocked}
                                              title={
                                                isOtherSuperLocked
                                                  ? "Only the Owner can change another Super Admin's role"
                                                  : isSelf
                                                  ? "You cannot demote your own Super Admin role"
                                                  : undefined
                                              }
                                              onClick={(e) => {
                                                if (openRoleMenuId === u.id) {
                                                  roleTriggerRef.current = null;
                                                  setOpenRoleMenuId(null);
                                                  setRoleMenuPos(null);
                                                } else {
                                                  setPreApproveMenuOpen(false);
                                                  setPreApproveMenuPos(null);
                                                  roleTriggerRef.current = e.currentTarget;
                                                  const pos = computeSmartDropdownPos(e.currentTarget, {
                                                    estimatedHeight: 132,
                                                    maxHeight: 200,
                                                    minWidth: 152,
                                                    gap: 4,
                                                  });
                                                  setRoleMenuPos(pos);
                                                  setOpenRoleMenuId(u.id);
                                                }
                                              }}
                                              style={{ width: "100%", boxSizing: "border-box" }}
                                              className={`inline-flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                                                isRoleLocked
                                                  ? "cursor-not-allowed border-slate-200 bg-slate-100/90 text-slate-600"
                                                  : u.role === "SUPER_USER"
                                                  ? "border-amber-300 bg-amber-50/75 text-amber-900 hover:bg-amber-100/80"
                                                  : u.role === "SALES"
                                                  ? "border-emerald-300 bg-emerald-50/75 text-emerald-900 hover:bg-emerald-100/80"
                                                  : "border-sky-200 bg-sky-50/60 text-sky-950 hover:border-sky-300 hover:bg-sky-100/60"
                                              }`}
                                            >
                                              <span className="inline-flex items-center gap-1.5">
                                                <span
                                                  style={{
                                                    width: "7px",
                                                    height: "7px",
                                                    borderRadius: "9999px",
                                                    backgroundColor: roleDotColor,
                                                    flexShrink: 0,
                                                  }}
                                                />
                                                <span>
                                                  {u.role === "SALES"
                                                    ? "Sales View"
                                                    : u.role === "SUPER_USER"
                                                    ? "Super Admin"
                                                    : "System Admin"}
                                                </span>
                                              </span>
                                              {isRoleLocked ? (
                                                <svg className="h-3.5 w-3.5 shrink-0 text-slate-400" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                                                  <path fillRule="evenodd" d="M10 1a4.5 4.5 0 00-4.5 4.5V9H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-.5V5.5A4.5 4.5 0 0010 1zm3 8V5.5a3 3 0 10-6 0V9h6z" clipRule="evenodd" />
                                                </svg>
                                              ) : (
                                                <svg
                                                  width="14"
                                                  height="14"
                                                  style={{
                                                    flexShrink: 0,
                                                    opacity: 0.7,
                                                    transform: openRoleMenuId === u.id ? "rotate(180deg)" : "none",
                                                    transition: "transform 150ms ease",
                                                  }}
                                                  viewBox="0 0 20 20"
                                                  fill="currentColor"
                                                >
                                                  <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
                                                </svg>
                                              )}
                                            </button>
                                            {openRoleMenuId === u.id &&
                                              !isRoleLocked &&
                                              roleMenuPos &&
                                              createPortal(
                                                <div
                                                  data-dhs-dropdown-panel="true"
                                                  style={{
                                                    position: "fixed",
                                                    ...(roleMenuPos.openUp
                                                      ? { bottom: roleMenuPos.bottom }
                                                      : { top: roleMenuPos.top }),
                                                    left: roleMenuPos.left,
                                                    width: roleMenuPos.width,
                                                    maxHeight: roleMenuPos.maxHeight || 200,
                                                    overflowY: "auto",
                                                    boxSizing: "border-box",
                                                    zIndex: 10095,
                                                    backgroundColor: "#ffffff",
                                                    opacity: 1,
                                                    border: "1px solid #cbd5e1",
                                                    borderRadius: "10px",
                                                    padding: "4px",
                                                    boxShadow: "0 14px 30px rgba(15, 23, 42, 0.24)",
                                                    ...(roleMenuPos.hidden
                                                      ? { visibility: "hidden", pointerEvents: "none" }
                                                      : {}),
                                                  }}
                                                  onClick={(e) => e.stopPropagation()}
                                                >
                                                  {[
                                                    { value: "SALES", label: "Sales View", dot: "#10b981" },
                                                    { value: "USER", label: "System Admin", dot: "#0ea5e9" },
                                                    { value: "SUPER_USER", label: "Super Admin", dot: "#f59e0b" },
                                                  ].map((opt) => {
                                                    const active = u.role === opt.value;
                                                    const isHov = hoveredOpt === `${u.id}_${opt.value}`;
                                                    return (
                                                      <button
                                                        key={opt.value}
                                                        type="button"
                                                        onMouseEnter={() => setHoveredOpt(`${u.id}_${opt.value}`)}
                                                        onMouseLeave={() => setHoveredOpt(null)}
                                                        onClick={() => {
                                                          roleTriggerRef.current = null;
                                                          setOpenRoleMenuId(null);
                                                          setRoleMenuPos(null);
                                                          setHoveredOpt(null);
                                                          if (u.role !== opt.value && onUpdateUserAccess) {
                                                            onUpdateUserAccess(u.id, { role: opt.value });
                                                          }
                                                        }}
                                                        style={{
                                                          display: "flex",
                                                          width: "100%",
                                                          alignItems: "center",
                                                          justifyContent: "space-between",
                                                          borderRadius: "7px",
                                                          padding: "6px 8px",
                                                          textAlign: "left",
                                                          fontSize: "12px",
                                                          fontWeight: 600,
                                                          border: "none",
                                                          cursor: "pointer",
                                                          backgroundColor: active ? "#151822" : isHov ? "#fdecec" : "#ffffff",
                                                          color: active ? "#ffffff" : isHov ? "#c82315" : "#334155",
                                                        }}
                                                      >
                                                        <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
                                                          <span style={{ width: "6px", height: "6px", borderRadius: "9999px", backgroundColor: opt.dot, flexShrink: 0 }} />
                                                          <span>{opt.label}</span>
                                                        </span>
                                                        {active && <span style={{ fontSize: "11px" }}>✓</span>}
                                                      </button>
                                                    );
                                                  })}
                                                </div>,
                                                document.body
                                              )}
                                          </>
                                        )}
                                      </div>
                                      {u.role !== "SUPER_USER" && !isSelf && (
                                        <button
                                          type="button"
                                          title="Grant or revoke permission to Delete All & delete Delivered VMs"
                                          onClick={() => toggleUserDeletePerm(u)}
                                          className={`rounded-lg border px-2 py-1 text-[10.5px] font-bold transition ${
                                            u.canDeleteAll || u.canDeleteDelivered
                                              ? "border-red-300 bg-red-50 text-red-700 hover:bg-red-100"
                                              : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                                          }`}
                                        >
                                          {u.canDeleteAll || u.canDeleteDelivered
                                            ? "✓ Can Delete All/Delivered"
                                            : "Saved Delete Only"}
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                  <td className="whitespace-nowrap px-3.5 py-3">
                                    <span
                                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${
                                        u.status === "APPROVED"
                                          ? "border-emerald-200/90 bg-emerald-50 text-emerald-800"
                                          : u.status === "PENDING"
                                          ? "border-amber-200/90 bg-amber-50 text-amber-800"
                                          : "border-rose-200/90 bg-rose-50 text-rose-700"
                                      }`}
                                    >
                                      <span
                                        className={`h-1.5 w-1.5 rounded-full ${
                                          u.status === "APPROVED"
                                            ? "bg-emerald-500 shadow-[0_0_5px_rgba(16,185,129,0.8)]"
                                            : u.status === "PENDING"
                                            ? "bg-amber-500"
                                            : "bg-rose-500"
                                        }`}
                                      />
                                      <span>{u.status}</span>
                                    </span>
                                  </td>
                                  <td className="whitespace-nowrap px-3.5 py-3 text-[11px] text-[#6b6b6b]">
                                    {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : "Never"}
                                  </td>
                                  <td className="whitespace-nowrap px-3.5 py-3">
                                    <div className="flex items-center gap-1.5">
                                      {isOwnerRow ? (
                                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/80 bg-amber-50/90 px-2.5 py-1 text-[10.5px] font-extrabold text-amber-900">
                                          <svg className="h-3 w-3 text-amber-600" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                                            <path fillRule="evenodd" d="M10 1a4.5 4.5 0 00-4.5 4.5V9H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-.5V5.5A4.5 4.5 0 0010 1zm3 8V5.5a3 3 0 10-6 0V9h6z" clipRule="evenodd" />
                                          </svg>
                                          <span>Protected Account</span>
                                        </span>
                                      ) : isOtherSuperLocked ? (
                                        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-[10.5px] font-bold text-slate-600">
                                          <svg className="h-3 w-3 text-slate-500" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                                            <path fillRule="evenodd" d="M10 1a4.5 4.5 0 00-4.5 4.5V9H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-.5V5.5A4.5 4.5 0 0010 1zm3 8V5.5a3 3 0 10-6 0V9h6z" clipRule="evenodd" />
                                          </svg>
                                          <span>Owner Only</span>
                                        </span>
                                      ) : isSelf ? (
                                        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10.5px] font-bold text-slate-500">
                                          Current Session
                                        </span>
                                      ) : (
                                        <>
                                          <button
                                            type="button"
                                            className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-800 transition hover:border-blue-300 hover:bg-blue-100"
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
                                            className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                                              u.status === "APPROVED"
                                                ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                                                : "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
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
                                            className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 transition hover:border-rose-300 hover:bg-rose-100"
                                            onClick={() =>
                                              setSubConfirm({
                                                title: "Remove User Account",
                                                message: `Remove ${displayName} (${u.email}) from portal users? If they sign in again, they will be placed back into Pending Approval.`,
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
                            });
                          })()}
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
            <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
              <button
                type="button"
                onClick={() => setStatusFilter("ALL")}
                className={`rounded-2xl border bg-white px-4 py-3.5 text-left shadow-2xs transition hover:shadow-sm ${
                  statusFilter === "ALL"
                    ? "border-slate-800 ring-2 ring-slate-800/15"
                    : "border-slate-200/90 hover:border-slate-300"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Total VMs
                  </span>
                  <span className="h-2.5 w-2.5 rounded-full bg-slate-800" />
                </div>
                <div className="mt-1.5 text-2xl font-black text-slate-900">{totalVms}</div>
                <div className="mt-0.5 text-[11px] font-medium text-slate-500">
                  {records.length} customer sheet{records.length === 1 ? "" : "s"}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === "VM_REQUESTED" ? "ALL" : "VM_REQUESTED")}
                className={`rounded-2xl border bg-white px-4 py-3.5 text-left shadow-2xs transition hover:shadow-sm ${
                  statusFilter === "VM_REQUESTED"
                    ? "border-purple-500 ring-2 ring-purple-500/20"
                    : "border-slate-200/90 hover:border-purple-300"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-purple-700">
                    VM Requests
                  </span>
                  <span className="h-2.5 w-2.5 rounded-full bg-purple-500" />
                </div>
                <div className="mt-1.5 text-2xl font-black text-purple-950">{vmRequestedCount}</div>
                <div className="mt-0.5 text-[11px] font-medium text-purple-700/80">
                  From Sales Team
                </div>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === "SAVED" ? "ALL" : "SAVED")}
                className={`rounded-2xl border bg-white px-4 py-3.5 text-left shadow-2xs transition hover:shadow-sm ${
                  statusFilter === "SAVED"
                    ? "border-amber-500 ring-2 ring-amber-500/20"
                    : "border-slate-200/90 hover:border-amber-300"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
                    In Progress
                  </span>
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                </div>
                <div className="mt-1.5 text-2xl font-black text-amber-950">{savedCount}</div>
                <div className="mt-0.5 text-[11px] font-medium text-amber-700/80">
                  Saved drafts
                </div>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === "DELIVERED" ? "ALL" : "DELIVERED")}
                className={`rounded-2xl border bg-white px-4 py-3.5 text-left shadow-2xs transition hover:shadow-sm ${
                  statusFilter === "DELIVERED"
                    ? "border-emerald-500 ring-2 ring-emerald-500/20"
                    : "border-slate-200/90 hover:border-emerald-300"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                    Delivered
                  </span>
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                </div>
                <div className="mt-1.5 text-2xl font-black text-emerald-950">{deliveredCount}</div>
                <div className="mt-0.5 text-[11px] font-medium text-emerald-700/80">
                  Completed VMs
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
                        Storage Usage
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
                        disabled={refreshingStorage}
                        onClick={async () => {
                          if (!onRefreshStorage || refreshingStorage) return;
                          const startedAt = Date.now();
                          setRefreshingStorage(true);
                          try {
                            await onRefreshStorage();
                          } finally {
                            await waitMinLoader(startedAt);
                            setRefreshingStorage(false);
                          }
                        }}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          {refreshingStorage && <Spinner className="h-3 w-3" />}
                          <span>{refreshingStorage ? "Checking..." : "↻ Check Storage"}</span>
                        </span>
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
              <StatusDropdown
                value={statusFilter}
                onChange={(nextVal) => setStatusFilter(nextVal)}
                includeAll
                fullWidth
              />


              <div className="flex flex-wrap items-center gap-2 md:ml-auto">
                {excelFileName ? (
                  onSyncExcel && (
                    <button
                      type="button"
                      disabled={syncingExcel}
                      title={`Linked Excel: ${excelFileName}`}
                      className="rounded-lg border border-green-300 bg-green-50 px-3 py-2 text-xs font-bold text-green-900 hover:bg-green-100 disabled:opacity-60"
                      onClick={async () => {
                        if (!onSyncExcel || syncingExcel) return;
                        const startedAt = Date.now();
                        setSyncingExcel(true);
                        try {
                          await waitMinLoader(startedAt, 900);
                          await onSyncExcel();
                        } finally {
                          setSyncingExcel(false);
                        }
                      }}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {syncingExcel && <Spinner className="h-3 w-3" />}
                        <span>{syncingExcel ? "Syncing..." : "✓ Sync Excel"}</span>
                      </span>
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
                  disabled={refreshingDb || loadingRecords}
                  onClick={async () => {
                    if (!onRefresh || refreshingDb) return;
                    const startedAt = Date.now();
                    setRefreshingDb(true);
                    try {
                      await onRefresh();
                    } finally {
                      await waitMinLoader(startedAt);
                      setRefreshingDb(false);
                    }
                  }}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {(refreshingDb || loadingRecords) && <Spinner className="h-3 w-3" />}
                    <span>{refreshingDb || loadingRecords ? "Refreshing..." : "Refresh"}</span>
                  </span>
                </button>
                <button
                  type="button"
                  title="Exports delivered VMs to Excel (.xlsx)"
                  className="rounded-lg bg-green-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-green-700 disabled:opacity-50"
                  disabled={deliveredCount === 0 || exportingExcel}
                  onClick={async () => {
                    if (exportingExcel) return;
                    const startedAt = Date.now();
                    setExportingExcel(true);
                    try {
                      const deliveredOnly = records
                        .map((r) => {
                          const vms = Array.isArray(r.vms) ? r.vms : [];
                          const dVms = vms.filter(
                            (v) => v?.status === "DELIVERED" || (!v?.status && r.status === "DELIVERED")
                          );
                          return dVms.length ? { ...r, vms: dVms } : null;
                        })
                        .filter(Boolean);
                      await waitMinLoader(startedAt, 900);
                      await exportRecordsToExcel(deliveredOnly);
                    } finally {
                      setExportingExcel(false);
                    }
                  }}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {exportingExcel && <Spinner className="h-3 w-3" />}
                    <span>{exportingExcel ? "Exporting..." : "Export Excel (.xlsx)"}</span>
                  </span>
                </button>
                {effectiveCanDeleteAll && (
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-700 transition hover:bg-red-100 disabled:opacity-50"
                    disabled={records.length === 0 || deletingAll}
                    onClick={() =>
                      setSubConfirm({
                        title: "Delete All Saved Records",
                        message:
                          "This will permanently delete all saved & delivered VM records. Continue?",
                        confirmLabel: "Yes, Delete All",
                        danger: true,
                        closeImmediately: true,
                        onConfirm: async () => {
                          const startedAt = Date.now();
                          setDeletingAll(true);
                          try {
                            await waitMinLoader(startedAt, 900);
                            if (onDeleteAll) await onDeleteAll();
                          } finally {
                            setDeletingAll(false);
                          }
                        },
                      })
                    }
                  >
                    {deletingAll && <Spinner className="h-3.5 w-3.5 text-red-600" />}
                    <span>{deletingAll ? "Deleting..." : "Delete All"}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Records List (Clean Rounded Cards Inside Parent Container — Random Colors for Multi-VM Customers) */}
            {(loadingRecords || refreshingDb) && filteredRows.length === 0 ? (
              <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
                <div className="flex items-center gap-2 border-b border-slate-100 bg-[#151822] px-4 py-3 text-xs font-bold text-white">
                  <Spinner className="h-3.5 w-3.5 text-dhs-red" />
                  <span>Loading VM records...</span>
                </div>
                <div className="space-y-2.5 bg-[#f4f5f8] p-3">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="flex animate-pulse items-center gap-4 rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5"
                    >
                      <div className="h-4 w-28 rounded bg-slate-200" />
                      <div className="h-6 w-28 rounded-full bg-slate-200" />
                      <div className="h-4 w-36 rounded bg-slate-200" />
                      <div className="h-4 w-24 rounded bg-slate-100" />
                      <div className="ml-auto flex gap-1.5">
                        <div className="h-7 w-14 rounded-lg bg-slate-200" />
                        <div className="h-7 w-20 rounded-lg bg-slate-200" />
                        <div className="h-7 w-16 rounded-lg bg-slate-200" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : filteredRows.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white px-4 py-10 text-center text-sm font-semibold text-slate-600 shadow-2xs">
                No matching VM records found.
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200/90 bg-[#eef0f4] p-2.5 shadow-inner sm:p-3.5">
                <div className="space-y-3">
                  {(() => {
                    // Group filtered rows by record ID while keeping exact order
                    const groupedMap = new Map();
                    filteredRows.forEach((item) => {
                      const key = item.rec.id;
                      if (!groupedMap.has(key)) {
                        groupedMap.set(key, { rec: item.rec, vmCount: item.vmCount, items: [] });
                      }
                      groupedMap.get(key).items.push(item);
                    });

                    const renderStatusControl = ({ rec, vm, vmIdx, rowStatus }) => {
                      const isStatusLocked = !isSuperUser;
                      return isStatusLocked ? (
                        <button
                          type="button"
                          title="Status is locked for normal users. Download PDF/Image to mark Delivered, or click to authorize as Super Admin."
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-bold transition ${getStatusBadgeClasses(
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
                        <StatusDropdown
                          value={rowStatus}
                          onChange={(nextVal) => onStatusChange(rec.id, nextVal, vmIdx, null)}
                        />
                      );
                    };

                    const renderActionButtons = ({ rec, vm, vmIdx, vmCount }) => (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white shadow-2xs transition hover:bg-black"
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
                            className="rounded-lg bg-dhs-red px-3 py-1.5 text-[11px] font-bold text-white shadow-2xs transition hover:bg-dhs-redHover disabled:opacity-50"
                            onClick={() => {
                              const errs = validateReport(rec, records, { strict: true });
                              const missingKeys = Object.keys(errs || {});
                              if (missingKeys.length > 0) {
                                setIncompleteModal({
                                  rec,
                                  vm,
                                  missingLabels: missingKeys.map(formatMissingFieldLabel),
                                });
                                return;
                              }
                              setRowExportScope("single");
                              setExportModalRow({ rec, vm, vmIdx, vmCount });
                            }}
                          >
                            {exporting ? "..." : "Download"}
                          </button>
                        )}

                        {(effectiveCanDeleteAll ||
                          String(vm?.status || rec?.status || "").toUpperCase() !== "DELIVERED") && (
                          <button
                            type="button"
                            className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-bold text-red-700 transition hover:border-red-300 hover:bg-red-100"
                            onClick={() =>
                              setSubConfirm({
                                title: vmCount > 1 ? "Delete VM From Record" : "Delete Record",
                                message:
                                  vmCount > 1
                                    ? `Remove VM ${vm.publicIp || `#${vmIdx + 1}`} from record ${rec.id} (${rec.customer?.name || "Customer"})? Other VMs in this sheet will stay saved.`
                                    : `Permanently delete ${rec.id} (${rec.customer?.name || "Customer"})? This cannot be undone.`,
                                confirmLabel: vmCount > 1 ? "Yes, Delete VM" : "Yes, Delete",
                                danger: true,
                                onConfirm: () => onDeleteRecord(rec.id, vmIdx),
                              })
                            }
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    );

                    return Array.from(groupedMap.values()).map(({ rec, vmCount, items }) => {
                      const isMulti = vmCount > 1;
                      const accountMgr =
                        rec.customer?.accountManager === "Other"
                          ? rec.customer?.accountManagerOther || "—"
                          : rec.customer?.accountManager || rec.salesSubmittedBy || "—";
                      const dhsRep =
                        rec.acceptance?.representativeName || rec.dhsRepresentative || "—";

                      if (!isMulti) {
                        const row = items[0];
                        const { rowKey, vm, vmIdx, rowStatus } = row;
                        return (
                          <div
                            key={rowKey}
                            className={`rounded-2xl border p-3.5 shadow-2xs transition hover:shadow-sm ${
                              rec.id === activeId
                                ? "border-dhs-red/50 bg-[#fff8f6] ring-1 ring-dhs-red/20"
                                : "border-slate-200/90 bg-white hover:border-slate-300"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              {/* Left: ID + Status + Customer */}
                              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
                                <div className="min-w-[125px]">
                                  <div className="text-xs font-extrabold text-slate-900">
                                    {rec.id}
                                  </div>
                                  <div className="mt-1">{renderStatusControl(row)}</div>
                                </div>

                                <div className="min-w-[170px] flex-1">
                                  <div className="truncate text-[13px] font-extrabold text-slate-900">
                                    {rec.customer?.name || "—"}
                                  </div>
                                  <div className="truncate text-[11px] text-slate-500">
                                    {rec.customer?.email || "No email"}
                                  </div>
                                </div>

                                <div className="min-w-[115px]">
                                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                    Public IP
                                  </div>
                                  <code className="mt-0.5 inline-block rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-800">
                                    {vm.publicIp || "No IP"}
                                  </code>
                                </div>

                                <div className="min-w-[130px]">
                                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                    Account Manager
                                  </div>
                                  <div className="text-xs font-semibold text-slate-800">
                                    {accountMgr}
                                  </div>
                                  {rec.customer?.ticketId && (
                                    <div className="text-[10.5px] font-medium text-slate-500">
                                      TKT: {rec.customer.ticketId}
                                    </div>
                                  )}
                                </div>

                                <div className="hidden min-w-[110px] xl:block">
                                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                    DHS Rep
                                  </div>
                                  <div className="text-xs font-semibold text-slate-800">
                                    {dhsRep}
                                  </div>
                                </div>

                                <div className="min-w-[125px]">
                                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                    Updated
                                  </div>
                                  <div className="text-[11px] font-medium text-slate-600">
                                    {vm.deliveredAt
                                      ? new Date(vm.deliveredAt).toLocaleString()
                                      : rec.updatedAt
                                      ? new Date(rec.updatedAt).toLocaleString()
                                      : "—"}
                                  </div>
                                </div>
                              </div>

                              {/* Right: Actions */}
                              {renderActionButtons(row)}
                            </div>
                          </div>
                        );
                      }

                      // Multi-VM Customer Group: Proper Rounded Container with Random Pastel Theme
                      const palette = getGroupPalette(rec.id);
                      return (
                        <div
                          key={`grp_${rec.id}`}
                          className={`rounded-2xl border-2 p-3 shadow-xs transition ${palette.card} ${
                            rec.id === activeId ? "ring-2 ring-dhs-red/30" : ""
                          }`}
                        >
                          {/* Multi-VM Customer Group Header */}
                          <div
                            className={`mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b pb-2.5 ${palette.headerBorder}`}
                          >
                            <div className="flex flex-wrap items-center gap-2.5">
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold shadow-2xs ${palette.badge}`}
                              >
                                <span>{vmCount} VMs</span>
                              </span>
                              <span className="text-xs font-extrabold text-slate-900">
                                {rec.id}
                              </span>
                              <span className="text-slate-300">|</span>
                              <div>
                                <span className="text-[13px] font-extrabold text-slate-900">
                                  {rec.customer?.name || "—"}
                                </span>
                                {rec.customer?.email && (
                                  <span className="ml-2 text-[11px] font-medium text-slate-600">
                                    {rec.customer.email}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                              <span>
                                AM: <b className="text-slate-800">{accountMgr}</b>
                              </span>
                              {rec.customer?.ticketId && (
                                <span>
                                  TKT: <b className="text-slate-800">{rec.customer.ticketId}</b>
                                </span>
                              )}
                              {dhsRep !== "—" && (
                                <span>
                                  Rep: <b className="text-slate-800">{dhsRep}</b>
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Individual VM Sub-Cards Inside Rounded Group Container */}
                          <div className="space-y-2">
                            {items.map((row) => {
                              const { rowKey, vm, vmIdx } = row;
                              return (
                                <div
                                  key={rowKey}
                                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/90 bg-white/95 px-3.5 py-2.5 shadow-2xs transition hover:bg-white hover:shadow-xs"
                                >
                                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
                                    <span
                                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-extrabold ${palette.vmChip}`}
                                    >
                                      <span className={`h-1.5 w-1.5 rounded-full ${palette.dot}`} />
                                      VM {vmIdx + 1} of {vmCount}
                                    </span>

                                    <div>{renderStatusControl(row)}</div>

                                    <div className="min-w-[115px]">
                                      <code className="inline-block rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-800">
                                        {vm.publicIp || "No IP"}
                                      </code>
                                      {vm.hostName && (
                                        <span className="ml-2 text-[11px] font-semibold text-slate-500">
                                          {vm.hostName}
                                        </span>
                                      )}
                                    </div>

                                    <div className="text-[11px] font-medium text-slate-500">
                                      {vm.deliveredAt
                                        ? new Date(vm.deliveredAt).toLocaleString()
                                        : rec.updatedAt
                                        ? new Date(rec.updatedAt).toLocaleString()
                                        : "—"}
                                    </div>
                                  </div>

                                  {renderActionButtons(row)}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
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

      {/* === Incomplete Form Validation Dialog (Blocks Download Until Complete) === */}
      {incompleteModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="dhs-backdrop-anim nocap fixed inset-0 z-[10012] flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px]"
          onClick={() => setIncompleteModal(null)}
        >
          <div
            className="dhs-modal-anim w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-amber-500 bg-dhs-dark px-5 py-3.5 text-white">
              <div className="min-w-0">
                <h3 className="m-0 text-sm font-extrabold">
                  ⚠ Complete Form Before Downloading
                </h3>
                <p className="mt-0.5 truncate text-[11px] text-gray-300">
                  {incompleteModal.rec.id} &middot; {incompleteModal.rec.customer?.name || "Unnamed Customer"}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-dhs-red"
                onClick={() => setIncompleteModal(null)}
              >
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-3 p-5 text-xs text-slate-700">
              <p className="m-0 leading-relaxed">
                This delivery sheet is incomplete (<b>{incompleteModal.missingLabels.length}</b> required field{incompleteModal.missingLabels.length === 1 ? "" : "s"} missing). Please fill all required details before downloading the report.
              </p>
              <div className="max-h-44 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                <div className="mb-1.5 text-[10.5px] font-extrabold uppercase tracking-wider text-amber-900">
                  Missing Required Fields
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {incompleteModal.missingLabels.map((lbl) => (
                    <span
                      key={lbl}
                      className="rounded-lg border border-amber-300/80 bg-white px-2 py-0.5 text-[11px] font-bold text-amber-950"
                    >
                      {lbl}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                className="rounded-xl border border-slate-300 bg-white px-4 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                onClick={() => setIncompleteModal(null)}
              >
                Close
              </button>
              <button
                type="button"
                className="rounded-xl bg-dhs-red px-4 py-1.5 text-xs font-extrabold text-white shadow-xs hover:bg-dhs-redHover"
                onClick={() => {
                  const targetRec = incompleteModal.rec;
                  const targetVmId = incompleteModal.vm?.id || null;
                  setIncompleteModal(null);
                  onEditRecord(targetRec, targetVmId);
                }}
              >
                Edit &amp; Complete Form →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === Stacked Admin Record Download Modal === */}
      {modalRec && modalVm && onExportRecord && (
        <div
          className="dhs-backdrop-anim nocap fixed inset-0 z-[10010] flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px]"
          onClick={() => setExportModalRow(null)}
        >
          <div
            className="dhs-modal-anim w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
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
                aria-label="Close"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-dhs-red"
                onClick={() => setExportModalRow(null)}
              >
                <CloseIcon className="h-3.5 w-3.5" />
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
                <span className="font-bold">{getFirstMobilePassword(modalRec)}</span>
              </div>

              <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-[11px] text-green-900">
                Downloading marks this VM as <b>Delivered</b> and syncs your linked Excel sheet.
              </div>

              <div className="grid grid-cols-1 gap-1.5">
                {[
                  ["PDF (Password Protected)", "pdf", true, true],
                  ["PDF (No Password)", "pdf", false, false],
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
          className="dhs-backdrop-anim nocap fixed inset-0 z-[10018] flex items-center justify-center bg-black/70 p-3 backdrop-blur-[2px]"
          onClick={() => setSuperUnlockRow(null)}
        >
          <form
            onSubmit={handleSuperAuthorizeSubmit}
            className="dhs-modal-anim w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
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
                aria-label="Close"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-dhs-red"
                onClick={() => setSuperUnlockRow(null)}
              >
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-3 p-5 text-xs text-[#2e2e2e]">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 leading-relaxed text-amber-950">
                Normal users cannot manually change VM status (current:{" "}
                <b>{getStatusLabel(superUnlockRow.rowStatus)}</b>). Status updates to{" "}
                <b>Delivered</b> automatically only after downloading the PDF / Image report.
                Enter <b>Super Admin</b> credentials below to manually override status &mdash;
                Records and linked Excel sheet will sync immediately.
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
                {superSubmitting ? (
                  <span className="inline-flex items-center justify-center gap-1.5">
                    <Spinner className="h-3.5 w-3.5" />
                    <span>Verifying...</span>
                  </span>
                ) : (
                  "Authorize & Change Status"
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* === Stacked Admin Row Confirm Sub-Modal (Delete / Revoke) === */}
      {subConfirm && (
        <div
          className="dhs-backdrop-anim nocap fixed inset-0 z-[10015] flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px]"
          onClick={() => setSubConfirm(null)}
        >
          <div
            className="dhs-modal-anim w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-dhs-red bg-dhs-dark px-5 py-3.5 text-white">
              <h3 className="m-0 text-base font-extrabold">{subConfirm.title}</h3>
              <button
                type="button"
                aria-label="Close"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-dhs-red"
                onClick={() => setSubConfirm(null)}
              >
                <CloseIcon className="h-3.5 w-3.5" />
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
                disabled={confirmBusy}
                onClick={async () => {
                  const fn = subConfirm.onConfirm;
                  const immediateClose = Boolean(subConfirm.closeImmediately);
                  if (!fn) {
                    setSubConfirm(null);
                    return;
                  }
                  if (immediateClose) {
                    setSubConfirm(null);
                    await fn();
                    return;
                  }
                  const startedAt = Date.now();
                  setConfirmBusy(true);
                  try {
                    await waitMinLoader(startedAt, 900);
                    await fn();
                  } finally {
                    setConfirmBusy(false);
                    setSubConfirm(null);
                  }
                }}
              >
                <span className="inline-flex items-center gap-1.5">
                  {confirmBusy && <Spinner className="h-3.5 w-3.5" />}
                  <span>{confirmBusy ? "Processing..." : subConfirm.confirmLabel || "Confirm"}</span>
                </span>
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
          className="dhs-backdrop-anim nocap fixed inset-0 z-[10020] flex items-center justify-center bg-black/70 p-3 backdrop-blur-[2px]"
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
              const startedAt = Date.now();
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
                await waitMinLoader(startedAt);
                setPwModalSaving(false);
              }
            }}
            className="dhs-modal-anim w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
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
                aria-label="Close"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-dhs-red"
                onClick={() => setPwModalUser(null)}
              >
                <CloseIcon className="h-3.5 w-3.5" />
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
                <div style={{ position: "relative", width: "100%", display: "flex", alignItems: "center" }}>
                  <input
                    type={showModalPw ? "text" : "password"}
                    required
                    autoFocus
                    className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 text-xs outline-none focus:border-dhs-red focus:bg-white"
                    style={{ width: "100%", paddingRight: "34px", boxSizing: "border-box" }}
                    placeholder="Enter new password"
                    value={pwModalInput}
                    onChange={(e) => setPwModalInput(e.target.value)}
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    title={showModalPw ? "Hide password" : "Show password"}
                    onClick={() => setShowModalPw((v) => !v)}
                    style={{
                      position: "absolute",
                      right: "4px",
                      top: 0,
                      bottom: 0,
                      height: "100%",
                      width: "28px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      padding: 0,
                      margin: 0,
                      transform: "none",
                      border: "none",
                      background: "transparent",
                      cursor: "pointer",
                      lineHeight: 1,
                      zIndex: 2,
                    }}
                    className="text-slate-500 transition hover:text-dhs-red"
                  >
                    {showModalPw ? (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M3 3l18 18" />
                      </svg>
                    ) : (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                      </svg>
                    )}
                  </button>
                </div>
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
                {pwModalSaving ? (
                  <span className="inline-flex items-center justify-center gap-1.5">
                    <Spinner className="h-3.5 w-3.5" />
                    <span>Saving...</span>
                  </span>
                ) : (
                  "Save New Password"
                )}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
