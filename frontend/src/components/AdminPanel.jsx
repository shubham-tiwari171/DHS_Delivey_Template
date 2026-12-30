import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RECORD_STATUSES, calcTotalStorage } from "../constants/defaults";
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
  if (raw === "DRAFT" || raw === "PENDING_SALES" || raw === "SUBMITTED")
    return "SAVED";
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

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

function resolveVmSpecs(vm = {}) {
  const cpu =
    vm?.cpu === "Other"
      ? String(vm?.cpuOther || "").trim()
      : String(vm?.cpu || "").trim();
  const ram =
    vm?.ram === "Other"
      ? String(vm?.ramOther || "").trim()
      : String(vm?.ram || "").trim();
  const storage =
    calcTotalStorage(vm?.drives) ||
    String(vm?.totalStorage || vm?.storage || "").trim();
  const os =
    vm?.os === "Other"
      ? String(vm?.osOther || "").trim()
      : String(vm?.os || "").trim();
  return { cpu, ram, storage, os };
}

function getVisiblePageNumbers(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  if (start > 2) pages.push("ellipsis-left");
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < totalPages - 1) pages.push("ellipsis-right");
  pages.push(totalPages);
  return pages;
}

function computeSmartDropdownPos(
  triggerEl,
  {
    estimatedHeight = 140,
    maxHeight = 240,
    minWidth = 152,
    gap = 4,
    scrollSelector = '[data-dhs-admin-scroll="true"]',
  } = {},
) {
  if (!triggerEl) return null;
  const rect = triggerEl.getBoundingClientRect();
  const scrollContainer = scrollSelector
    ? triggerEl.closest(scrollSelector)
    : null;
  const scRect = scrollContainer
    ? scrollContainer.getBoundingClientRect()
    : null;

  const topBound = scRect ? Math.max(8, scRect.top + 4) : 8;
  const vw = Math.round(window.visualViewport?.width || window.innerWidth);
  const vh = Math.round(window.visualViewport?.height || window.innerHeight);
  const bottomBound = scRect ? Math.min(vh - 10, scRect.bottom - 4) : vh - 10;

  const outOfView = scRect
    ? rect.bottom < scRect.top + 2 || rect.top > scRect.bottom - 2
    : rect.bottom < 0 || rect.top > vh;

  const width = Math.min(Math.max(minWidth, Math.round(rect.width)), vw - 16);
  const left = Math.max(8, Math.min(rect.left, vw - width - 8));

  const spaceBelow = Math.max(0, bottomBound - rect.bottom);
  const spaceAbove = Math.max(0, rect.top - topBound);
  const openUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
  const available = openUp ? spaceAbove : spaceBelow;
  const clampedMaxHeight = Math.max(
    96,
    Math.min(maxHeight, Math.floor(available - gap - 2)),
  );

  return {
    openUp,
    top: openUp ? undefined : Math.round(rect.bottom + gap),
    bottom: openUp
      ? Math.round(window.innerHeight - rect.top + gap)
      : undefined,
    left: Math.round(left),
    width,
    maxHeight: clampedMaxHeight,
    hidden: outOfView,
  };
}

function StatusDropdown({
  value,
  onChange,
  includeAll = false,
  fullWidth = false,
}) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({
    top: 0,
    left: 0,
    width: 196,
    openUp: false,
    maxHeight: 220,
    hidden: false,
  });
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
    <div
      ref={wrapRef}
      className={
        fullWidth ? "relative w-full md:w-48" : "relative inline-block"
      }
    >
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
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${currentStyle.dot}`}
          />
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
              ...(menuPos.openUp
                ? { bottom: menuPos.bottom }
                : { top: menuPos.top }),
              left: menuPos.left,
              width: menuPos.width,
              maxHeight: menuPos.maxHeight || 240,
              overflowY: "auto",
              transformOrigin: menuPos.openUp ? "bottom left" : "top left",
              ...(menuPos.hidden
                ? { visibility: "hidden", pointerEvents: "none" }
                : {}),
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
          document.body,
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
  onUpdateStorageSettings = null,
  onSyncStorageCapacity = null,
  onBulkDeleteVms = null,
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
  googleSheetConfig = null,
  onRefreshGoogleSheet = null,
  onUpdateGoogleSheetSettings = null,
  onTestGoogleSheet = null,
  onSyncGoogleSheetNow = null,
  exporting = false,
  loadingRecords = false,
  isClosing = false,
  genieStyle = null,
  onClose,
  onLogout = null,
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
    isSuperUser && initialTab === "users" ? "users" : "records",
  );
  const [userSearch, setUserSearch] = useState("");
  const [permSearch, setPermSearch] = useState("");
  const [refreshingDb, setRefreshingDb] = useState(false);
  const [refreshingUsers, setRefreshingUsers] = useState(false);
  const [refreshingStorage, setRefreshingStorage] = useState(false);
  const [syncingExcel, setSyncingExcel] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [deleteAllModalOpen, setDeleteAllModalOpen] = useState(false);
  const [deleteAllAction, setDeleteAllAction] = useState(""); // "" | "export-delete" | "direct-delete"
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [jumpPageInput, setJumpPageInput] = useState("");
  const scrollBodyRef = useRef(null);

  // Multi-Select VM Deletion state
  const [selectedVmKeys, setSelectedVmKeys] = useState(() => new Set());
  const [bulkDeleteModalOpen, setBulkDeleteModalOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkDeleteAction, setBulkDeleteAction] = useState(""); // "" | "export-delete" | "direct-delete"
  const [exportingSelectedExcel, setExportingSelectedExcel] = useState(false);

  // Configurable DB Storage Alert & Testing Controls state (Super Admin -> Permissions & Controls)
  const [storageLimitInput, setStorageLimitInput] = useState("512");
  const [storageThresholdInput, setStorageThresholdInput] = useState(85);
  const [storageMsgInput, setStorageMsgInput] = useState("");
  const [savingStorageCfg, setSavingStorageCfg] = useState(false);
  const [togglingFlag, setTogglingFlag] = useState(""); // "" | "google" | "atlas" | "excel"
  const [syncingCapacity, setSyncingCapacity] = useState(false);
  const [copiedAtlasEnv, setCopiedAtlasEnv] = useState(false);
  const [storageCfgFeedback, setStorageCfgFeedback] = useState("");

  // Centralized Google Sheet Auto-Sync & Sheet Deletion Behavior state
  const [gsWebhookInput, setGsWebhookInput] = useState("");
  const [gsSecretInput, setGsSecretInput] = useState("");
  const [showGsSecret, setShowGsSecret] = useState(false);
  const [gsTabInput, setGsTabInput] = useState("VM Delivery Records");
  const [gsUrlInput, setGsUrlInput] = useState("");
  const [savingGsCfg, setSavingGsCfg] = useState(false);
  const [testingGs, setTestingGs] = useState(false);
  const [syncingGs, setSyncingGs] = useState(false);
  const [gsFeedback, setGsFeedback] = useState("");

  useEffect(() => {
    if (!googleSheetConfig) return;
    setGsWebhookInput(String(googleSheetConfig.webhookUrl || ""));
    setGsTabInput(String(googleSheetConfig.tabName || "VM Delivery Records"));
    setGsUrlInput(String(googleSheetConfig.sheetUrl || ""));
  }, [googleSheetConfig?.webhookUrl, googleSheetConfig?.tabName, googleSheetConfig?.sheetUrl]);

  const removeDeletedFromSheets = Boolean(
    googleSheetConfig?.removeDeletedFromSheets ?? dbStorage?.removeDeletedFromSheets ?? false
  );

  useEffect(() => {
    if (!dbStorage) return;
    setStorageLimitInput(String(dbStorage.limitMb ?? 512));
    setStorageThresholdInput(Number(dbStorage.alertThresholdPercent ?? 85));
    setStorageMsgInput(String(dbStorage.warningMessage || ""));
  }, [
    dbStorage?.limitMb,
    dbStorage?.alertThresholdPercent,
    dbStorage?.warningMessage,
  ]);

  const isStorageFull = Boolean(dbStorage?.isStorageFull);
  const storageAlertThreshold = Number(dbStorage?.alertThresholdPercent || 85);
  const [storageLockNotice, setStorageLockNotice] = useState(false);
  const [unsavedStorageNav, setUnsavedStorageNav] = useState(null);
  const vmListSectionRef = useRef(null);
  const lockNoticeTimerRef = useRef(null);

  // Live capacity sync metadata (from Atlas Admin API v2 or local disk fsTotalSize)
  const isAtlasSyncDisabled = Boolean(
    dbStorage?.liveStorageSyncEnabled === false ||
    dbStorage?.syncStatus === "disabled",
  );
  const isLocalMongoProvider = Boolean(
    dbStorage?.syncProvider === "local-disk",
  );
  const isLiveSyncConfigured = Boolean(
    !isAtlasSyncDisabled && dbStorage?.syncConfigured,
  );
  const isLiveAutoMode = Boolean(
    !isAtlasSyncDisabled && dbStorage?.syncMode === "auto",
  );
  const isLiveSyncActive = Boolean(
    isLiveSyncConfigured &&
    isLiveAutoMode &&
    dbStorage?.syncStatus === "synced",
  );
  const isManualOverrideWithSync = Boolean(
    isLiveSyncConfigured && dbStorage?.syncMode === "manual",
  );
  const liveSyncedLimitMb = Number(dbStorage?.syncedLimitMb || 0) || null;
  const resetTargetLimitMb = Number(
    (isLiveSyncConfigured && liveSyncedLimitMb) ||
      dbStorage?.defaultLimitMb ||
      512,
  );
  const resetBtnLabel = isLiveSyncConfigured
    ? `Reset to Live Sync (${resetTargetLimitMb} MB · 85%)`
    : `Reset Default (${resetTargetLimitMb} MB · 85%)`;

  // Live storage threshold calculations (updates instantly while dragging slider or editing MB limit)
  const savedLimitMb = Number(dbStorage?.limitMb ?? 512);
  const savedThresholdPct = Number(dbStorage?.alertThresholdPercent ?? 85);
  const savedWarningMsg = String(dbStorage?.warningMessage || "").trim();

  const parsedPreviewLimitMb = Number(storageLimitInput);
  const hasValidPreviewLimit =
    String(storageLimitInput).trim() !== "" &&
    Number.isFinite(parsedPreviewLimitMb) &&
    parsedPreviewLimitMb >= 0.001;
  const previewLimitMbSafe = hasValidPreviewLimit
    ? parsedPreviewLimitMb
    : savedLimitMb;
  const previewThresholdPct = Math.max(
    1,
    Math.min(99, Number(storageThresholdInput) || 1),
  );
  const previewLimitBytes = Math.round(previewLimitMbSafe * 1024 * 1024);
  const previewAlertBytes = Math.max(
    1,
    Math.round(previewLimitBytes * (previewThresholdPct / 100)),
  );
  const currentDbUsedBytes = Number(dbStorage?.totalUsedBytes || 0);
  const previewRemainingBeforeAlertBytes = Math.max(
    0,
    previewAlertBytes - currentDbUsedBytes,
  );
  const previewUsedPct =
    previewLimitBytes > 0
      ? Number(((currentDbUsedBytes / previewLimitBytes) * 100).toFixed(2))
      : 0;
  const previewWillTriggerAlert =
    hasValidPreviewLimit &&
    Number(dbStorage?.recordCount || 0) > 0 &&
    currentDbUsedBytes >= previewAlertBytes;

  const isStorageCfgDirty = Boolean(
    isSuperUser &&
    dbStorage &&
    (!hasValidPreviewLimit ||
      Math.abs(parsedPreviewLimitMb - savedLimitMb) > 0.00005 ||
      previewThresholdPct !== savedThresholdPct ||
      String(storageMsgInput || "").trim() !== savedWarningMsg),
  );

  const resetStorageCfgInputs = () => {
    if (!dbStorage) return;
    setStorageLimitInput(String(dbStorage.limitMb ?? 512));
    setStorageThresholdInput(Number(dbStorage.alertThresholdPercent ?? 85));
    setStorageMsgInput(String(dbStorage.warningMessage || ""));
    setStorageCfgFeedback("");
  };

  const saveStorageCfgNow = async () => {
    if (!onUpdateStorageSettings)
      return { ok: false, error: "Storage settings handler unavailable." };
    const parsedLimit = Number(storageLimitInput);
    if (!Number.isFinite(parsedLimit) || parsedLimit < 0.001) {
      const errMsg = "Enter a valid Storage Capacity Limit (minimum 0.001 MB).";
      setStorageCfgFeedback(errMsg);
      return { ok: false, error: errMsg };
    }
    const limitChanged = Math.abs(parsedLimit - savedLimitMb) > 0.00005;
    const preserveAutoSync =
      isLiveSyncConfigured && isLiveAutoMode && !limitChanged;
    const payload = preserveAutoSync
      ? {
          keepAutoSync: true,
          alertThresholdPercent: previewThresholdPct,
          warningMessage: storageMsgInput,
        }
      : {
          limitMb: parsedLimit,
          syncMode: "manual",
          alertThresholdPercent: previewThresholdPct,
          warningMessage: storageMsgInput,
        };
    setSavingStorageCfg(true);
    setStorageCfgFeedback("");
    try {
      const updated = await onUpdateStorageSettings(payload);
      setStorageCfgFeedback(
        updated?.isStorageFull
          ? `Saved! Alert is now ACTIVE (${updated.usedPercent}% >= ${updated.alertThresholdPercent}%). Open VM Records tab to test.`
          : `Saved! Current usage is ${updated?.usedPercent ?? 0}% (below ${updated?.alertThresholdPercent ?? previewThresholdPct}% threshold).`,
      );
      return { ok: true, updated };
    } catch (err) {
      const errMsg = err?.message || "Failed to save storage settings.";
      setStorageCfgFeedback(errMsg);
      return { ok: false, error: errMsg };
    } finally {
      setSavingStorageCfg(false);
    }
  };

  const handleToggleAtlasSync = async (enableAtlas) => {
    if (!onUpdateStorageSettings || togglingFlag === "atlas") return;
    setTogglingFlag("atlas");
    setStorageCfgFeedback("");
    try {
      await onUpdateStorageSettings({
        liveStorageSyncEnabled: Boolean(enableAtlas),
        syncMode: enableAtlas ? "auto" : "manual",
      });
      setStorageCfgFeedback(
        enableAtlas
          ? "MongoDB Atlas Live Sync turned ON. Add ATLAS_* keys in backend/.env if using Atlas Cloud."
          : "Local / Self-Hosted MongoDB Mode enabled — Atlas API sync is OFF. Your manual MB limit is now active.",
      );
    } catch (err) {
      setStorageCfgFeedback(
        err?.message || "Failed to update Atlas sync mode.",
      );
    } finally {
      setTogglingFlag("");
    }
  };

  const focusStorageAlert = () => {
    if (activeTab !== "records") setActiveTab("records");
    setStorageLockNotice(true);
    if (lockNoticeTimerRef.current) clearTimeout(lockNoticeTimerRef.current);
    lockNoticeTimerRef.current = setTimeout(
      () => setStorageLockNotice(false),
      3200,
    );
    requestAnimationFrame(() => {
      if (scrollBodyRef.current) {
        scrollBodyRef.current.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  };

  const guardStorageExit = (
    proceedFn,
    { label = "leave this page", isCloseAction = false } = {},
  ) => {
    if (activeTab === "permissions" && isStorageCfgDirty) {
      setUnsavedStorageNav({
        label,
        isCloseAction,
        proceed: proceedFn,
      });
      return false;
    }
    if (typeof proceedFn === "function") proceedFn();
    return true;
  };

  useEffect(() => {
    if (!isStorageFull) setStorageLockNotice(false);
    return () => {
      if (lockNoticeTimerRef.current) clearTimeout(lockNoticeTimerRef.current);
    };
  }, [isStorageFull]);

  // Browser close/refresh protection when Storage Settings have unsaved edits
  useEffect(() => {
    if (activeTab !== "permissions" || !isStorageCfgDirty) return;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [activeTab, isStorageCfgDirty]);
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
      if (
        openRoleMenuId &&
        targetEl?.closest(`[data-dhs-role-menu="${openRoleMenuId}"]`)
      ) {
        return;
      }
      if (
        preApproveMenuOpen &&
        targetEl?.closest('[data-dhs-preapprove-menu="true"]')
      ) {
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
    const currentVal = Boolean(
      userObj?.canDeleteAll || userObj?.canDeleteDelivered,
    );
    const nextVal = !currentVal;
    if (onUpdateUserAccess) {
      onUpdateUserAccess(userObj.id, {
        canDeleteAll: nextVal,
        canDeleteDelivered: nextVal,
      });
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
    typeof onToggleTestButtons === "function"
      ? Boolean(testButtonsEnabled)
      : localTestEnabled;
  const triggerTestButtonsToggle = () => {
    const next = !effectiveTestEnabled;
    setLocalTestEnabled(next);
    if (typeof onToggleTestButtons === "function") {
      onToggleTestButtons(next);
    } else {
      try {
        localStorage.setItem(
          "dhs_test_buttons_enabled_v1",
          next ? "true" : "false",
        );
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
      if (unsavedStorageNav) {
        if (!savingStorageCfg) {
          e.stopPropagation();
          setUnsavedStorageNav(null);
        }
      } else if (bulkDeleteModalOpen) {
        if (!bulkDeleting) {
          e.stopPropagation();
          setBulkDeleteModalOpen(false);
        }
      } else if (deleteAllModalOpen) {
        if (!deletingAll) {
          e.stopPropagation();
          setDeleteAllModalOpen(false);
        }
      } else if (superUnlockRow) {
        e.stopPropagation();
        setSuperUnlockRow(null);
      } else if (subConfirm) {
        e.stopPropagation();
        setSubConfirm(null);
      } else if (exportModalRow) {
        e.stopPropagation();
        setExportModalRow(null);
      } else if (activeTab === "permissions" && isStorageCfgDirty) {
        e.stopPropagation();
        setUnsavedStorageNav({
          label: "close Admin Panel",
          isCloseAction: true,
          proceed: () => onClose(),
        });
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [
    activeTab,
    bulkDeleteModalOpen,
    bulkDeleting,
    deleteAllModalOpen,
    deletingAll,
    exportModalRow,
    isStorageCfgDirty,
    onClose,
    savingStorageCfg,
    subConfirm,
    superUnlockRow,
    unsavedStorageNav,
  ]);

  // Flatten records into 1 complete row per VM (memoized for 100,000+ VM scalability)
  const allVmRows = useMemo(
    () =>
      (records || []).flatMap((rec) => {
        const vms = rec.vms?.length ? rec.vms : [{}];
        return vms.map((vm, vmIdx) => ({
          rowKey: `${rec.id}_${vm.id || vmIdx}`,
          rec,
          vm,
          vmIdx,
          vmCount: vms.length,
          rowStatus: getEffectiveVmStatus(rec, vm),
          specs: resolveVmSpecs(vm),
        }));
      }),
    [records],
  );

  const { totalVms, vmRequestedCount, savedCount, deliveredCount } =
    useMemo(() => {
      let reqC = 0;
      let savC = 0;
      let delC = 0;
      for (let i = 0; i < allVmRows.length; i++) {
        const st = allVmRows[i].rowStatus;
        if (st === "VM_REQUESTED") reqC++;
        else if (st === "SAVED") savC++;
        else if (st === "DELIVERED") delC++;
      }
      return {
        totalVms: allVmRows.length,
        vmRequestedCount: reqC,
        savedCount: savC,
        deliveredCount: delC,
      };
    }, [allVmRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allVmRows.filter(({ rec, vm, rowStatus, specs }) => {
      if (statusFilter !== "ALL" && rowStatus !== statusFilter) return false;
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
        specs?.cpu,
        specs?.ram,
        specs?.storage,
        specs?.os,
        rec.acceptance?.representativeName,
        rec.dhsRepresentative,
      ]
        .join(" ")
        .toLowerCase();
      return text.includes(q);
    });
  }, [allVmRows, statusFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pageStartIdx =
    filteredRows.length === 0 ? 0 : (safePage - 1) * pageSize;
  const pageEndIdx = Math.min(filteredRows.length, pageStartIdx + pageSize);
  const paginatedRows = useMemo(
    () => filteredRows.slice(pageStartIdx, pageEndIdx),
    [filteredRows, pageStartIdx, pageEndIdx],
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, pageSize]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const goToPage = (targetPage) => {
    const clamped = Math.max(1, Math.min(totalPages, Number(targetPage) || 1));
    setCurrentPage(clamped);
    setJumpPageInput("");
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  // Multi-select helpers (respects per-user Delivered VM delete permission)
  const isRowDeletable = (row) =>
    effectiveCanDeleteAll ||
    String(
      row?.vm?.status || row?.rec?.status || row?.rowStatus || "",
    ).toUpperCase() !== "DELIVERED";

  // Automatically remove any stale selection keys after deletes/refreshes
  useEffect(() => {
    setSelectedVmKeys((prev) => {
      if (prev.size === 0) return prev;
      const validKeys = new Set(
        allVmRows.filter(isRowDeletable).map((r) => r.rowKey),
      );
      let changed = false;
      const next = new Set();
      prev.forEach((k) => {
        if (validKeys.has(k)) next.add(k);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [allVmRows, effectiveCanDeleteAll]);

  const deletableFilteredRows = useMemo(
    () => filteredRows.filter(isRowDeletable),
    [filteredRows, effectiveCanDeleteAll],
  );

  const deletablePageRows = useMemo(
    () => paginatedRows.filter(isRowDeletable),
    [paginatedRows, effectiveCanDeleteAll],
  );

  const selectedRows = useMemo(
    () =>
      allVmRows.filter(
        (r) => selectedVmKeys.has(r.rowKey) && isRowDeletable(r),
      ),
    [allVmRows, selectedVmKeys, effectiveCanDeleteAll],
  );

  const allPageSelected =
    deletablePageRows.length > 0 &&
    deletablePageRows.every((r) => selectedVmKeys.has(r.rowKey));

  const toggleSelectRow = (rowKey) => {
    setSelectedVmKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  };

  const toggleSelectCurrentPage = () => {
    setSelectedVmKeys((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        deletablePageRows.forEach((r) => next.delete(r.rowKey));
      } else {
        deletablePageRows.forEach((r) => next.add(r.rowKey));
      }
      return next;
    });
  };

  const selectAllFilteredDeletable = () => {
    setSelectedVmKeys((prev) => {
      const next = new Set(prev);
      deletableFilteredRows.forEach((r) => next.add(r.rowKey));
      return next;
    });
  };

  const clearSelectedVms = () => setSelectedVmKeys(new Set());

  // Build grouped record array containing ONLY selected VMs for .xlsx backup export
  const buildSelectedExportRecords = (rowsToExport) => {
    const grouped = new Map();
    (rowsToExport || []).forEach(({ rec, vm }) => {
      const key = rec.id;
      if (!grouped.has(key)) {
        grouped.set(key, { ...rec, vms: [] });
      }
      grouped.get(key).vms.push(vm);
    });
    return Array.from(grouped.values());
  };

  const executeSelectedBulkDelete = async ({ exportFirst = false } = {}) => {
    if (bulkDeleting || selectedRows.length === 0) return;
    const startedAt = Date.now();
    setBulkDeleting(true);
    setBulkDeleteAction(exportFirst ? "export-delete" : "direct-delete");
    try {
      if (exportFirst) {
        const exportPayload = buildSelectedExportRecords(selectedRows);
        const stamp = new Date().toISOString().slice(0, 10);
        await exportRecordsToExcel(
          exportPayload,
          `DHS-Selected-VMs-Backup-${selectedRows.length}-${stamp}.xlsx`,
        );
        await new Promise((r) => setTimeout(r, 550));
      }
      const items = selectedRows.map(({ rec, vm, vmIdx }) => ({
        recordId: rec.id,
        vmId: vm?.id || "",
        vmIndex: vmIdx,
      }));
      await waitMinLoader(startedAt, 750);
      if (onBulkDeleteVms) {
        await onBulkDeleteVms(items);
      }
      clearSelectedVms();
      setBulkDeleteModalOpen(false);
    } finally {
      setBulkDeleting(false);
      setBulkDeleteAction("");
    }
  };

  const modalRec = exportModalRow?.rec || null;
  const modalVm = exportModalRow?.vm || null;
  const modalVmCount = exportModalRow?.vmCount || 1;

  const pendingUsersList = (portalUsers || []).filter(
    (u) => u.status === "PENDING",
  );
  const allLinkedManagers = Array.isArray(customAccountManagers)
    ? customAccountManagers
    : [];
  const canAddManagersHere = isSuperUser || Boolean(allowNormalUsersAddAm);
  const managedUsersList = (portalUsers || []).filter((u) => {
    if (u.status === "PENDING") return false;
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return [u.name, u.email, u.role, u.status]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });
  const deletePermEligibleUsers = (portalUsers || []).filter((u) => {
    if (u.status === "PENDING") return false;
    if (u.role === "SUPER_USER" || u.isPrimarySuperAdmin) return false;
    const hasElevated = Boolean(u.canDeleteAll || u.canDeleteDelivered);
    // Show all System Admins (USER) plus any non-Super user who still has elevated delete flag enabled
    return u.role === "USER" || hasElevated;
  });
  const elevatedDeleteCount = deletePermEligibleUsers.filter((u) =>
    Boolean(u.canDeleteAll || u.canDeleteDelivered),
  ).length;
  const filteredPermUsers = deletePermEligibleUsers.filter((u) => {
    const q = permSearch.trim().toLowerCase();
    if (!q) return true;
    return [u.name, u.fullName, u.email, u.role, u.status]
      .join(" ")
      .toLowerCase()
      .includes(q);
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
      await onStatusChange(target.rec.id, nextSt, target.vmIdx, {
        username: u,
        password: p,
      });
      setSuperUnlockRow(null);
      setSuperUserInput("");
      setSuperPassInput("");
      setSuperErr("");
    } catch (err) {
      setSuperErr(
        err?.message ||
          "Invalid Super Admin credentials. Only Super Admin can manually change status.",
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
        className={`${isClosing ? "dhs-backdrop-out" : "dhs-backdrop-anim"} nocap fixed inset-0 z-[9998] flex items-center justify-center bg-black/70 p-1.5 backdrop-blur-[2px] sm:p-4 lg:p-5`}
        onClick={() => {
          guardStorageExit(onClose, {
            label: "close Admin Panel",
            isCloseAction: true,
          });
        }}
      >
        <div
          style={genieStyle || undefined}
          className={`${isClosing ? "dhs-genie-out" : "dhs-genie-in"} flex max-h-[96dvh] w-full max-w-[1200px] flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-[#f8f9fb] shadow-[0_24px_70px_rgba(0,0,0,0.35)] sm:max-h-[92dvh] sm:rounded-3xl`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Modal Header */}
          <div className="flex flex-none flex-wrap items-center justify-between gap-2.5 border-b border-white/10 bg-gradient-to-r from-[#0f1117] via-[#161a26] to-[#0f1117] px-3.5 py-3 text-white sm:gap-3 sm:px-6 sm:py-4">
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
                      {dbStatus === "online"
                        ? "Online"
                        : dbStatus === "offline"
                          ? "Offline"
                          : "Connecting"}
                    </span>
                  </span>
                  <span className="text-white/20">&bull;</span>
                  <span>
                    <b className="text-white">{totalVms}</b> VM
                    {totalVms === 1 ? "" : "s"} across{" "}
                    <b className="text-white">{records.length}</b> sheet
                    {records.length === 1 ? "" : "s"}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isSuperUser && (
                <button
                  type="button"
                  title="Enable or disable Test Fill & Storage Alert Test buttons across Sales View, Admin & Super Admin panels"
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
                    border: effectiveTestEnabled
                      ? "1px solid #fbbf24"
                      : "1px solid rgba(255,255,255,0.22)",
                    backgroundColor: effectiveTestEnabled
                      ? "rgba(245, 158, 11, 0.22)"
                      : "rgba(255,255,255,0.08)",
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
                      backgroundColor: effectiveTestEnabled
                        ? "#f59e0b"
                        : "#64748b",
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
                        transform: effectiveTestEnabled
                          ? "translateX(13px)"
                          : "translateX(0px)",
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
                title="Create a new blank VM delivery sheet"
                className="rounded-xl bg-gradient-to-r from-dhs-red to-[#c23318] px-4 py-2 text-xs font-extrabold text-white shadow-sm transition hover:brightness-110"
                onClick={() => {
                  guardStorageExit(
                    () => {
                      setExportModalRow(null);
                      setSubConfirm(null);
                      setSuperUnlockRow(null);
                      onNewSheet();
                    },
                    {
                      label: "start a new delivery sheet",
                      isCloseAction: true,
                    },
                  );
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
                  guardStorageExit(
                    () => {
                      setExportModalRow(null);
                      setSubConfirm(null);
                      setSuperUnlockRow(null);
                      onClose();
                    },
                    { label: "close Admin Panel", isCloseAction: true },
                  );
                }}
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Slim Live Activity Bar inside Admin Panel */}
          {(refreshingDb ||
            loadingRecords ||
            refreshingUsers ||
            refreshingStorage ||
            syncingExcel ||
            exportingExcel ||
            exporting ||
            confirmBusy) && (
            <div className="h-[3px] w-full flex-none overflow-hidden bg-gray-200">
              <div className="dhs-mac-bar h-full w-1/3 bg-gradient-to-r from-transparent via-dhs-red to-transparent" />
            </div>
          )}

          {/* Navigation Tab Bar */}
          <div className="dhs-scroll-x flex flex-none flex-nowrap items-center gap-2 overflow-x-auto border-b border-slate-200 bg-white px-3.5 py-2 sm:flex-wrap sm:px-5 sm:py-2.5">
            <button
              type="button"
              onClick={() =>
                guardStorageExit(() => setActiveTab("records"), {
                  label: "switch to VM Records",
                })
              }
              className={`shrink-0 whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition ${
                activeTab === "records"
                  ? "bg-slate-900 text-white shadow-xs"
                  : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <span>VM Records ({totalVms})</span>
                {isStorageFull && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-1.5 py-0.5 text-[9.5px] font-black uppercase tracking-wide text-white animate-pulse">
                    Storage Full
                  </span>
                )}
              </span>
            </button>
            <button
              type="button"
              onClick={() =>
                guardStorageExit(
                  () => {
                    setActiveTab("managers");
                    if (onRefreshAccountManagers) onRefreshAccountManagers();
                  },
                  { label: "switch to Account Managers" },
                )
              }
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition ${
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
                onClick={() =>
                  guardStorageExit(
                    () => {
                      setActiveTab("users");
                      if (onRefreshUsers) onRefreshUsers();
                    },
                    { label: "switch to Users & Approvals" },
                  )
                }
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition ${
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
            {isSuperUser && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab("permissions");
                  if (onRefreshUsers) onRefreshUsers();
                  if (onRefreshAccountManagers) onRefreshAccountManagers();
                  if (onRefreshGoogleSheet) onRefreshGoogleSheet();
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition ${
                  activeTab === "permissions"
                    ? "bg-slate-900 text-white shadow-xs"
                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                <svg
                  className={`h-3.5 w-3.5 shrink-0 ${
                    activeTab === "permissions"
                      ? "text-amber-300"
                      : "text-slate-500"
                  }`}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                </svg>
                <span>Permissions &amp; Controls</span>
                {elevatedDeleteCount > 0 && (
                  <span
                    title={`${elevatedDeleteCount} System Admin(s) have full VM delete access`}
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold leading-none ${
                      activeTab === "permissions"
                        ? "bg-amber-400/20 text-amber-200"
                        : "bg-rose-100 text-rose-700"
                    }`}
                  >
                    {elevatedDeleteCount} elevated
                  </span>
                )}
              </button>
            )}
          </div>

          {/* Scrollable Modal Body */}
          {isStorageFull && activeTab !== "records" && (
            <div className="flex flex-none flex-wrap items-center justify-between gap-2 border-b border-red-300 bg-red-600 px-5 py-2 text-xs font-bold text-white">
              <div className="flex items-center gap-2">
                <span>
                  ⚠ Storage Alert Active (
                  {Number(dbStorage?.usedPercent || 0).toFixed(2)}% / threshold{" "}
                  {storageAlertThreshold}%) — New VM delivery is blocked until
                  cleared.
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  guardStorageExit(() => setActiveTab("records"), {
                    label: "switch to VM Records",
                  })
                }
                className="rounded-lg bg-white px-3 py-1 text-[11px] font-extrabold text-red-700 shadow-2xs transition hover:bg-red-50"
              >
                Go to VM Records →
              </button>
            </div>
          )}

          <div
            ref={scrollBodyRef}
            data-dhs-admin-scroll="true"
            className="flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4 lg:p-5"
          >
            {activeTab === "managers" ? (
              <div className="space-y-4">
                <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="m-0 text-base font-extrabold text-slate-900">
                        Account Managers &mdash; Linked Directory (
                        {allLinkedManagers.length})
                      </h3>
                      <p className="mt-0.5 mb-0 text-xs text-slate-500">
                        Every manager&apos;s Name and Email are 2-way linked for
                        instant auto-fill on the delivery sheet.
                      </p>
                    </div>
                    {isSuperUser && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab("permissions");
                          if (onRefreshUsers) onRefreshUsers();
                          if (onRefreshAccountManagers)
                            onRefreshAccountManagers();
                        }}
                        title="Change who can add or remove Account Managers in Permissions & Controls"
                        className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-[11.5px] font-bold transition ${
                          allowNormalUsersAddAm
                            ? "border-emerald-200 bg-emerald-50/80 text-emerald-900 hover:bg-emerald-100/80"
                            : "border-amber-200 bg-amber-50/80 text-amber-900 hover:bg-amber-100/80"
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${
                            allowNormalUsersAddAm
                              ? "bg-emerald-500"
                              : "bg-amber-500"
                          }`}
                        />
                        <span>
                          {allowNormalUsersAddAm
                            ? "System Admins can edit directory"
                            : "Directory locked to Super Admins"}
                        </span>
                        <span className="rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-700 shadow-2xs">
                          Manage →
                        </span>
                      </button>
                    )}
                  </div>

                  {canAddManagersHere && onAddAccountManager ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!newAmName.trim() || !newAmEmail.trim()) return;
                        onAddAccountManager({
                          name: newAmName.trim(),
                          email: newAmEmail.trim(),
                        });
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
                      Adding new managers is currently restricted by the Super
                      Admin.
                    </div>
                  )}

                  {/* Linked Name <─── 🔗 ───> Email Cards for ALL Account Managers */}
                  {allLinkedManagers.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 px-5 py-8 text-center">
                      <div className="text-sm font-extrabold text-slate-800">
                        No Account Managers Found
                      </div>
                      <p className="mt-1 mb-0 text-xs text-slate-500">
                        Add a manager&apos;s Name and Email above to save and
                        sync live across all users.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                      {allLinkedManagers.map((m) => (
                        <div
                          key={`${m.name}_${m.email}`}
                          className="group flex flex-col justify-between gap-2 rounded-2xl border border-slate-200/90 bg-gradient-to-r from-white via-[#fafbfd] to-white px-3.5 py-2.5 shadow-2xs transition hover:border-slate-300 hover:shadow-xs sm:flex-row sm:items-center"
                        >
                          {/* Left: Name */}
                          <div className="flex min-w-0 items-center gap-2.5">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-extrabold text-white">
                              {String(m.name || "M")
                                .trim()
                                .slice(0, 1)
                                .toUpperCase()}
                            </div>
                            <span className="truncate text-xs font-extrabold text-slate-900">
                              {m.name}
                            </span>
                          </div>

                          {/* Center: <──── 🔗 ────> Visual Link Connector */}
                          <div className="hidden shrink-0 items-center gap-1 px-1 text-slate-400 sm:flex">
                            <span className="text-[10px] font-bold">◀</span>
                            <span className="h-px w-4 border-t border-dashed border-slate-400 lg:w-6" />
                            <span className="flex h-5 w-5 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700 shadow-2xs">
                              🔗
                            </span>
                            <span className="h-px w-4 border-t border-dashed border-slate-400 lg:w-6" />
                            <span className="text-[10px] font-bold">▶</span>
                          </div>

                          {/* Right: Email + Action */}
                          <div className="flex min-w-0 items-center justify-between gap-2 sm:justify-end">
                            <span
                              title={m.email}
                              className="truncate rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                            >
                              {m.email}
                            </span>
                            {(isSuperUser || canAddManagersHere) &&
                              onDeleteAccountManager && (
                                <button
                                  type="button"
                                  aria-label="Remove manager"
                                  title="Remove manager"
                                  onClick={() =>
                                    onDeleteAccountManager(m.email)
                                  }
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
                        Pending Super Admin Approvals ({pendingUsersList.length}
                        )
                      </h3>
                      <p className="mt-0.5 mb-0 text-[11px] text-amber-800">
                        First-time Google Sign-In users stay blocked until you
                        assign them Sales View or System Admin View.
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
                        <span>
                          {refreshingUsers
                            ? "Refreshing..."
                            : "↻ Refresh Users"}
                        </span>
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
                              {String(
                                u.name ||
                                  u.fullName ||
                                  u.username ||
                                  u.email ||
                                  "U",
                              )
                                .trim()
                                .slice(0, 1)
                                .toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-extrabold text-dhs-dark">
                                  {u.name || u.fullName || u.username}
                                </span>
                                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-gray-700">
                                  {u.authProvider === "local"
                                    ? "Normal Signup"
                                    : "Google"}
                                </span>
                                {u.requestedTeam &&
                                  u.requestedTeam !== "None" && (
                                    <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-bold text-purple-900">
                                      {u.requestedTeam}
                                    </span>
                                  )}
                                {u.requestedRole && (
                                  <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-900">
                                    Requested:{" "}
                                    {u.requestedRole === "SALES"
                                      ? "Sales Team"
                                      : "System Admin"}
                                  </span>
                                )}
                              </div>
                              <div className="truncate text-[11px] text-[#555]">
                                {u.email}
                              </div>
                              <div className="text-[10.5px] text-[#777]">
                                Requested:{" "}
                                {u.createdAt
                                  ? new Date(u.createdAt).toLocaleString()
                                  : "Just now"}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              className="rounded-lg bg-green-600 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-green-700"
                              onClick={() =>
                                onUpdateUserAccess &&
                                onUpdateUserAccess(u.id, {
                                  role: "SALES",
                                  status: "APPROVED",
                                })
                              }
                            >
                              ✓ Approve as Sales
                            </button>
                            <button
                              type="button"
                              className="rounded-lg bg-blue-600 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-blue-700"
                              onClick={() =>
                                onUpdateUserAccess &&
                                onUpdateUserAccess(u.id, {
                                  role: "USER",
                                  status: "APPROVED",
                                })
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
                    Pre-Approve / Direct Add Employee (Google Sign-In or
                    Username &amp; Password)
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
                        style={{
                          width: "100%",
                          paddingRight: "34px",
                          boxSizing: "border-box",
                        }}
                        value={newUserPassword}
                        onChange={(e) => setNewUserPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        tabIndex={-1}
                        title={
                          showNewUserPw ? "Hide password" : "Show password"
                        }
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
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M3 3l18 18"
                            />
                          </svg>
                        ) : (
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                            />
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                            />
                          </svg>
                        )}
                      </button>
                    </div>
                    <div
                      data-dhs-preapprove-menu="true"
                      style={{ position: "relative", width: "100%" }}
                    >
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
                            const pos = computeSmartDropdownPos(
                              e.currentTarget,
                              {
                                estimatedHeight: 136,
                                maxHeight: 200,
                                minWidth: 152,
                                gap: 4,
                              },
                            );
                            setPreApproveMenuPos(pos);
                            setPreApproveMenuOpen(true);
                          }
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#d9d2d0] bg-white px-3 py-2 text-xs font-bold text-dhs-dark transition hover:border-slate-400 focus:border-dhs-red"
                        style={{
                          width: "100%",
                          backgroundColor: "#ffffff",
                          boxSizing: "border-box",
                        }}
                      >
                        <span
                          style={{
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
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
                            transform: preApproveMenuOpen
                              ? "rotate(180deg)"
                              : "none",
                            transition: "transform 150ms ease",
                          }}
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
                                ? {
                                    visibility: "hidden",
                                    pointerEvents: "none",
                                  }
                                : {}),
                            }}
                          >
                            {[
                              {
                                value: "SALES",
                                label: "Sales View",
                                dot: "#10b981",
                              },
                              {
                                value: "USER",
                                label: "System Admin View",
                                dot: "#0ea5e9",
                              },
                              {
                                value: "SUPER_USER",
                                label: "Super Admin",
                                dot: "#f59e0b",
                              },
                            ].map((opt) => {
                              const active = newUserRole === opt.value;
                              const isHov = hoveredOpt === `pre_${opt.value}`;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onMouseEnter={() =>
                                    setHoveredOpt(`pre_${opt.value}`)
                                  }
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
                                    backgroundColor: active
                                      ? "#151822"
                                      : isHov
                                        ? "#fdecec"
                                        : "#ffffff",
                                    color: active
                                      ? "#ffffff"
                                      : isHov
                                        ? "#c82315"
                                        : "#334155",
                                  }}
                                >
                                  <span
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: "8px",
                                    }}
                                  >
                                    <span
                                      style={{
                                        width: "6px",
                                        height: "6px",
                                        borderRadius: "9999px",
                                        backgroundColor: opt.dot,
                                        flexShrink: 0,
                                      }}
                                    />
                                    <span>{opt.label}</span>
                                  </span>
                                  {active && (
                                    <span style={{ fontSize: "11px" }}>✓</span>
                                  )}
                                </button>
                              );
                            })}
                          </div>,
                          document.body,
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
                            <th className="whitespace-nowrap px-3.5 py-2.5 font-bold">
                              User
                            </th>
                            <th className="whitespace-nowrap px-3.5 py-2.5 font-bold">
                              Assigned View / Role
                            </th>
                            <th className="whitespace-nowrap px-3.5 py-2.5 font-bold">
                              Status
                            </th>
                            <th className="whitespace-nowrap px-3.5 py-2.5 font-bold">
                              Last Login
                            </th>
                            <th className="whitespace-nowrap px-3.5 py-2.5 font-bold">
                              Actions
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(() => {
                            const OWNER_EMAIL = String(
                              import.meta.env.VITE_OWNER_EMAIL ||
                                "tshubhamucem@gmail.com",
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
                              import.meta.env.VITE_OWNER_NAME || "",
                            ).trim();
                            const resolveRowDisplayName = (usr, isOwner) => {
                              const cands = [
                                usr?.name,
                                usr?.fullName,
                                usr?.username,
                              ];
                              for (const c of cands) {
                                const clean = String(c || "").trim();
                                if (!clean) continue;
                                if (
                                  isOwner &&
                                  GENERIC_OWNER_NAMES.has(clean.toLowerCase())
                                )
                                  continue;
                                return clean;
                              }
                              if (isOwner) {
                                return ENV_OWNER_NAME &&
                                  !GENERIC_OWNER_NAMES.has(
                                    ENV_OWNER_NAME.toLowerCase(),
                                  )
                                  ? ENV_OWNER_NAME
                                  : "Shubham";
                              }
                              return usr?.email || "User";
                            };
                            const normalizedCurrentEmail = String(
                              currentUserEmail || "",
                            )
                              .trim()
                              .toLowerCase();
                            const isCurrentUserOwner = Boolean(
                              normalizedCurrentEmail &&
                              (normalizedCurrentEmail === OWNER_EMAIL ||
                                managedUsersList.some(
                                  (usr) =>
                                    String(usr.email || "")
                                      .trim()
                                      .toLowerCase() ===
                                      normalizedCurrentEmail &&
                                    Boolean(usr.isPrimarySuperAdmin),
                                )),
                            );
                            return managedUsersList.map((u) => {
                              const rowEmail = String(u.email || "")
                                .trim()
                                .toLowerCase();
                              const isSelf = Boolean(
                                normalizedCurrentEmail &&
                                rowEmail === normalizedCurrentEmail,
                              );
                              const isOwnerRow = Boolean(
                                u.isPrimarySuperAdmin ||
                                rowEmail === OWNER_EMAIL,
                              );
                              const displayName = resolveRowDisplayName(
                                u,
                                isOwnerRow,
                              );
                              const avatarInitial =
                                displayName.trim().slice(0, 1).toUpperCase() ||
                                "U";
                              // Owner (tshubhamucem@gmail.com) is ALWAYS protected from everyone.
                              // Owner can edit EVERYONE else (including other Super Admins).
                              // Non-owner Super Admins cannot edit Owner, themselves, or other Super Admins.
                              const isOtherSuperLocked = Boolean(
                                !isCurrentUserOwner &&
                                u.role === "SUPER_USER" &&
                                !isSelf,
                              );
                              const isRoleLocked = Boolean(
                                isOwnerRow || isSelf || isOtherSuperLocked,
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
                                  style={{
                                    position: "relative",
                                    zIndex:
                                      openRoleMenuId === u.id ? 60 : "auto",
                                  }}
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
                                            <svg
                                              className="h-2.5 w-2.5 text-amber-300"
                                              viewBox="0 0 24 24"
                                              fill="currentColor"
                                            >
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
                                              <svg
                                                className="h-2.5 w-2.5 text-amber-400"
                                                viewBox="0 0 24 24"
                                                fill="currentColor"
                                                aria-hidden="true"
                                              >
                                                <path d="M5 16L3 6l5.5 4L12 4l3.5 6L21 6l-2 10H5zm14 3a1 1 0 01-1 1H6a1 1 0 01-1-1v-1h14v1z" />
                                              </svg>
                                              <span>OWNER · PROTECTED</span>
                                            </span>
                                          )}
                                        </div>
                                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#6b6b6b]">
                                          <span className="truncate">
                                            {u.email}
                                          </span>
                                          <span
                                            className={`inline-flex items-center rounded-full border px-1.5 py-[0.5px] text-[9px] font-bold ${
                                              u.authProvider === "local"
                                                ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                                                : "border-sky-200 bg-sky-50 text-sky-700"
                                            }`}
                                          >
                                            {u.authProvider === "local"
                                              ? "Password"
                                              : "Google"}
                                          </span>
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="whitespace-nowrap px-3.5 py-3">
                                    <div className="inline-flex items-center gap-2">
                                      <div
                                        data-dhs-role-menu={u.id}
                                        style={{
                                          position: "relative",
                                          width: "152px",
                                          flexShrink: 0,
                                          zIndex:
                                            openRoleMenuId === u.id
                                              ? 90
                                              : "auto",
                                        }}
                                      >
                                        {isOwnerRow ? (
                                          <div
                                            title="Owner — Super Admin role is permanently locked"
                                            style={{
                                              width: "100%",
                                              boxSizing: "border-box",
                                            }}
                                            className="inline-flex items-center justify-between gap-2 rounded-lg border border-amber-300/90 bg-gradient-to-r from-amber-50 via-yellow-50/80 to-amber-100/60 px-2.5 py-1.5 text-xs font-extrabold text-amber-950 shadow-2xs"
                                          >
                                            <span className="inline-flex items-center gap-1.5">
                                              <span className="h-2 w-2 rounded-full bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.7)]" />
                                              <span>Super Admin</span>
                                            </span>
                                            <svg
                                              className="h-3.5 w-3.5 shrink-0 text-amber-600"
                                              viewBox="0 0 20 20"
                                              fill="currentColor"
                                              aria-hidden="true"
                                            >
                                              <path
                                                fillRule="evenodd"
                                                d="M10 1a4.5 4.5 0 00-4.5 4.5V9H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-.5V5.5A4.5 4.5 0 0010 1zm3 8V5.5a3 3 0 10-6 0V9h6z"
                                                clipRule="evenodd"
                                              />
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
                                                  roleTriggerRef.current =
                                                    e.currentTarget;
                                                  const pos =
                                                    computeSmartDropdownPos(
                                                      e.currentTarget,
                                                      {
                                                        estimatedHeight: 132,
                                                        maxHeight: 200,
                                                        minWidth: 152,
                                                        gap: 4,
                                                      },
                                                    );
                                                  setRoleMenuPos(pos);
                                                  setOpenRoleMenuId(u.id);
                                                }
                                              }}
                                              style={{
                                                width: "100%",
                                                boxSizing: "border-box",
                                              }}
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
                                                    backgroundColor:
                                                      roleDotColor,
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
                                                <svg
                                                  className="h-3.5 w-3.5 shrink-0 text-slate-400"
                                                  viewBox="0 0 20 20"
                                                  fill="currentColor"
                                                  aria-hidden="true"
                                                >
                                                  <path
                                                    fillRule="evenodd"
                                                    d="M10 1a4.5 4.5 0 00-4.5 4.5V9H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-.5V5.5A4.5 4.5 0 0010 1zm3 8V5.5a3 3 0 10-6 0V9h6z"
                                                    clipRule="evenodd"
                                                  />
                                                </svg>
                                              ) : (
                                                <svg
                                                  width="14"
                                                  height="14"
                                                  style={{
                                                    flexShrink: 0,
                                                    opacity: 0.7,
                                                    transform:
                                                      openRoleMenuId === u.id
                                                        ? "rotate(180deg)"
                                                        : "none",
                                                    transition:
                                                      "transform 150ms ease",
                                                  }}
                                                  viewBox="0 0 20 20"
                                                  fill="currentColor"
                                                >
                                                  <path
                                                    fillRule="evenodd"
                                                    d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                                                    clipRule="evenodd"
                                                  />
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
                                                      ? {
                                                          bottom:
                                                            roleMenuPos.bottom,
                                                        }
                                                      : {
                                                          top: roleMenuPos.top,
                                                        }),
                                                    left: roleMenuPos.left,
                                                    width: roleMenuPos.width,
                                                    maxHeight:
                                                      roleMenuPos.maxHeight ||
                                                      200,
                                                    overflowY: "auto",
                                                    boxSizing: "border-box",
                                                    zIndex: 10095,
                                                    backgroundColor: "#ffffff",
                                                    opacity: 1,
                                                    border: "1px solid #cbd5e1",
                                                    borderRadius: "10px",
                                                    padding: "4px",
                                                    boxShadow:
                                                      "0 14px 30px rgba(15, 23, 42, 0.24)",
                                                    ...(roleMenuPos.hidden
                                                      ? {
                                                          visibility: "hidden",
                                                          pointerEvents: "none",
                                                        }
                                                      : {}),
                                                  }}
                                                  onClick={(e) =>
                                                    e.stopPropagation()
                                                  }
                                                >
                                                  {[
                                                    {
                                                      value: "SALES",
                                                      label: "Sales View",
                                                      dot: "#10b981",
                                                    },
                                                    {
                                                      value: "USER",
                                                      label: "System Admin",
                                                      dot: "#0ea5e9",
                                                    },
                                                    {
                                                      value: "SUPER_USER",
                                                      label: "Super Admin",
                                                      dot: "#f59e0b",
                                                    },
                                                  ].map((opt) => {
                                                    const active =
                                                      u.role === opt.value;
                                                    const isHov =
                                                      hoveredOpt ===
                                                      `${u.id}_${opt.value}`;
                                                    return (
                                                      <button
                                                        key={opt.value}
                                                        type="button"
                                                        onMouseEnter={() =>
                                                          setHoveredOpt(
                                                            `${u.id}_${opt.value}`,
                                                          )
                                                        }
                                                        onMouseLeave={() =>
                                                          setHoveredOpt(null)
                                                        }
                                                        onClick={() => {
                                                          roleTriggerRef.current =
                                                            null;
                                                          setOpenRoleMenuId(
                                                            null,
                                                          );
                                                          setRoleMenuPos(null);
                                                          setHoveredOpt(null);
                                                          if (
                                                            u.role !==
                                                              opt.value &&
                                                            onUpdateUserAccess
                                                          ) {
                                                            onUpdateUserAccess(
                                                              u.id,
                                                              {
                                                                role: opt.value,
                                                              },
                                                            );
                                                          }
                                                        }}
                                                        style={{
                                                          display: "flex",
                                                          width: "100%",
                                                          alignItems: "center",
                                                          justifyContent:
                                                            "space-between",
                                                          borderRadius: "7px",
                                                          padding: "6px 8px",
                                                          textAlign: "left",
                                                          fontSize: "12px",
                                                          fontWeight: 600,
                                                          border: "none",
                                                          cursor: "pointer",
                                                          backgroundColor:
                                                            active
                                                              ? "#151822"
                                                              : isHov
                                                                ? "#fdecec"
                                                                : "#ffffff",
                                                          color: active
                                                            ? "#ffffff"
                                                            : isHov
                                                              ? "#c82315"
                                                              : "#334155",
                                                        }}
                                                      >
                                                        <span
                                                          style={{
                                                            display:
                                                              "inline-flex",
                                                            alignItems:
                                                              "center",
                                                            gap: "7px",
                                                          }}
                                                        >
                                                          <span
                                                            style={{
                                                              width: "6px",
                                                              height: "6px",
                                                              borderRadius:
                                                                "9999px",
                                                              backgroundColor:
                                                                opt.dot,
                                                              flexShrink: 0,
                                                            }}
                                                          />
                                                          <span>
                                                            {opt.label}
                                                          </span>
                                                        </span>
                                                        {active && (
                                                          <span
                                                            style={{
                                                              fontSize: "11px",
                                                            }}
                                                          >
                                                            ✓
                                                          </span>
                                                        )}
                                                      </button>
                                                    );
                                                  })}
                                                </div>,
                                                document.body,
                                              )}
                                          </>
                                        )}
                                      </div>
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
                                    {u.lastLoginAt
                                      ? new Date(u.lastLoginAt).toLocaleString()
                                      : "Never"}
                                  </td>
                                  <td className="whitespace-nowrap px-3.5 py-3">
                                    <div className="flex items-center gap-1.5">
                                      {isOwnerRow ? (
                                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/80 bg-amber-50/90 px-2.5 py-1 text-[10.5px] font-extrabold text-amber-900">
                                          <svg
                                            className="h-3 w-3 text-amber-600"
                                            viewBox="0 0 20 20"
                                            fill="currentColor"
                                            aria-hidden="true"
                                          >
                                            <path
                                              fillRule="evenodd"
                                              d="M10 1a4.5 4.5 0 00-4.5 4.5V9H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-.5V5.5A4.5 4.5 0 0010 1zm3 8V5.5a3 3 0 10-6 0V9h6z"
                                              clipRule="evenodd"
                                            />
                                          </svg>
                                          <span>Protected Account</span>
                                        </span>
                                      ) : isOtherSuperLocked ? (
                                        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-[10.5px] font-bold text-slate-600">
                                          <svg
                                            className="h-3 w-3 text-slate-500"
                                            viewBox="0 0 20 20"
                                            fill="currentColor"
                                            aria-hidden="true"
                                          >
                                            <path
                                              fillRule="evenodd"
                                              d="M10 1a4.5 4.5 0 00-4.5 4.5V9H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-.5V5.5A4.5 4.5 0 0010 1zm3 8V5.5a3 3 0 10-6 0V9h6z"
                                              clipRule="evenodd"
                                            />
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
                                              setPwModalUsername(
                                                u.username || "",
                                              );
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
                                                status:
                                                  u.status === "APPROVED"
                                                    ? "DISABLED"
                                                    : "APPROVED",
                                              })
                                            }
                                          >
                                            {u.status === "APPROVED"
                                              ? "Disable"
                                              : "Re-Enable"}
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
                                                onConfirm: () =>
                                                  onDeleteUser &&
                                                  onDeleteUser(u.id),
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
            ) : isSuperUser && activeTab === "permissions" ? (
              <div className="space-y-5">
                {/* Section 0: Database Storage Alert & Delivery Lock Configuration (Production + Testing) */}
                <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-[#faf8f7] px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white shadow-2xs ${
                          isStorageFull
                            ? "bg-red-600 animate-pulse"
                            : "bg-dhs-red"
                        }`}
                      >
                        <svg
                          className="h-4 w-4"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.1"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <ellipse cx="12" cy="5" rx="9" ry="3" />
                          <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
                          <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
                        </svg>
                      </span>
                      <div>
                        <h3 className="m-0 text-sm font-extrabold text-slate-900">
                          Database Storage Alert &amp; Delivery Lock
                        </h3>
                        <p className="mt-0.5 mb-0 text-[11.5px] text-slate-500">
                          Configure storage capacity limit, alert threshold %,
                          and custom warning message. When triggered, Admin
                          Panel shows a persistent alert and locks new VM
                          deliveries until storage is cleared.
                        </p>
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-extrabold uppercase tracking-wide ${
                        isStorageFull
                          ? "border-red-300 bg-red-100 text-red-800 animate-pulse"
                          : "border-emerald-200 bg-emerald-50 text-emerald-800"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          isStorageFull ? "bg-red-600" : "bg-emerald-500"
                        }`}
                      />
                      <span>
                        {isStorageFull
                          ? "Alert Active · Delivery Locked"
                          : "Healthy · Delivery Open"}
                      </span>
                    </span>
                  </div>

                  <div className="space-y-4 p-5">
                    {/* Live Capacity Auto-Sync Status Banner */}
                    {dbStorage &&
                      (isAtlasSyncDisabled ? (
                        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-xs text-slate-700">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="h-2 w-2 rounded-full bg-emerald-500" />
                            <span className="font-extrabold text-slate-900">
                              Local / Self-Hosted MongoDB Mode
                            </span>
                            <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10.5px] font-extrabold uppercase tracking-wide text-slate-600">
                              Atlas Sync OFF
                            </span>
                            <span className="text-[11px] text-slate-600">
                              No Atlas API calls are made. Storage alerts use
                              your manual limit (<b>{dbStorage.limitMb} MB</b> ·
                              alert at <b>{storageAlertThreshold}%</b>).
                            </span>
                          </div>
                          {onUpdateStorageSettings && (
                            <button
                              type="button"
                              disabled={savingStorageCfg}
                              onClick={() => handleToggleAtlasSync(true)}
                              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-800 transition hover:border-slate-400 hover:bg-slate-100 disabled:opacity-50"
                            >
                              {savingStorageCfg && (
                                <Spinner className="h-3 w-3" />
                              )}
                              <span>Turn On Atlas Sync</span>
                            </button>
                          )}
                        </div>
                      ) : isLiveSyncActive ? (
                        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/75 px-4 py-2.5 text-xs">
                          <div className="flex flex-wrap items-center gap-2 text-emerald-950">
                            <span className="inline-flex h-2 w-2 rounded-full bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.9)] animate-pulse" />
                            <span className="font-extrabold">
                              Live Capacity Sync Active
                            </span>
                            <span className="rounded-md border border-emerald-200 bg-white px-2 py-0.5 text-[11px] font-bold text-emerald-900 tabular-nums">
                              {isLocalMongoProvider
                                ? `Local Disk · ${dbStorage.syncedLimitMb ?? dbStorage.limitMb} MB`
                                : `${dbStorage.syncedClusterName || "Atlas Cluster"}${dbStorage.syncedTier ? ` (${dbStorage.syncedTier})` : ""} · ${dbStorage.syncedLimitMb ?? dbStorage.limitMb} MB`}
                            </span>
                            <span className="text-[11px] font-medium text-emerald-800/85">
                              {dbStorage.lastSyncedAt
                                ? `Synced ${new Date(dbStorage.lastSyncedAt).toLocaleTimeString()} · Auto-checks every ${dbStorage.syncIntervalMinutes || 5} min`
                                : `Auto-checks every ${dbStorage.syncIntervalMinutes || 5} min`}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {onSyncStorageCapacity && (
                              <button
                                type="button"
                                disabled={syncingCapacity}
                                onClick={async () => {
                                  if (syncingCapacity) return;
                                  setSyncingCapacity(true);
                                  setStorageCfgFeedback("");
                                  try {
                                    const res = await onSyncStorageCapacity({});
                                    if (res?.syncStatus === "synced") {
                                      setStorageCfgFeedback(
                                        `Live capacity synced from ${res.syncProvider === "local-disk" ? "Local Disk" : "MongoDB Atlas"}: ${res.syncedLimitMb ?? res.limitMb} MB${res.syncedTier ? ` (${res.syncedTier})` : ""}.`,
                                      );
                                    } else if (res?.syncError) {
                                      setStorageCfgFeedback(res.syncError);
                                    }
                                  } catch (err) {
                                    setStorageCfgFeedback(
                                      err.message || "Live sync failed.",
                                    );
                                  } finally {
                                    setSyncingCapacity(false);
                                  }
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-[11px] font-extrabold text-emerald-900 transition hover:bg-emerald-100 disabled:opacity-50"
                              >
                                {syncingCapacity && (
                                  <Spinner className="h-3 w-3" />
                                )}
                                <span>
                                  {syncingCapacity
                                    ? "Syncing..."
                                    : "↻ Sync Live Capacity"}
                                </span>
                              </button>
                            )}
                            {!isLocalMongoProvider &&
                              onUpdateStorageSettings && (
                                <button
                                  type="button"
                                  disabled={savingStorageCfg}
                                  onClick={() => handleToggleAtlasSync(false)}
                                  className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                                >
                                  Use Local Mode
                                </button>
                              )}
                          </div>
                        </div>
                      ) : isManualOverrideWithSync ? (
                        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-300 bg-amber-50/80 px-4 py-2.5 text-xs">
                          <div className="flex flex-wrap items-center gap-2 text-amber-950">
                            <span className="h-2 w-2 rounded-full bg-amber-500" />
                            <span className="font-extrabold">
                              Manual Limit Override Active
                            </span>
                            <span className="text-[11px] font-medium text-amber-900">
                              Live {isLocalMongoProvider ? "disk" : "Atlas"}{" "}
                              quota is{" "}
                              <b>
                                {liveSyncedLimitMb ?? dbStorage.defaultLimitMb}{" "}
                                MB
                              </b>
                              {dbStorage.syncedTier
                                ? ` (${dbStorage.syncedTier})`
                                : ""}
                              . Switch back to auto-sync or stay in Local Mode.
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {onSyncStorageCapacity && (
                              <button
                                type="button"
                                disabled={syncingCapacity}
                                onClick={async () => {
                                  if (syncingCapacity) return;
                                  setSyncingCapacity(true);
                                  setStorageCfgFeedback("");
                                  try {
                                    const res = await onSyncStorageCapacity({
                                      resumeAuto: true,
                                    });
                                    setStorageCfgFeedback(
                                      res?.syncStatus === "synced"
                                        ? `Resumed Live Auto-Sync: ${res.limitMb} MB${res.syncedTier ? ` (${res.syncedTier})` : ""}.`
                                        : "Switched back to Auto-Sync mode.",
                                    );
                                  } catch (err) {
                                    setStorageCfgFeedback(
                                      err.message ||
                                        "Failed to resume live sync.",
                                    );
                                  } finally {
                                    setSyncingCapacity(false);
                                  }
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-extrabold text-white shadow-2xs transition hover:bg-amber-700 disabled:opacity-50"
                              >
                                {syncingCapacity && (
                                  <Spinner className="h-3 w-3" />
                                )}
                                <span>
                                  {syncingCapacity
                                    ? "Resuming..."
                                    : "↻ Resume Live Sync"}
                                </span>
                              </button>
                            )}
                            {!isLocalMongoProvider &&
                              onUpdateStorageSettings && (
                                <button
                                  type="button"
                                  disabled={savingStorageCfg}
                                  onClick={() => handleToggleAtlasSync(false)}
                                  className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                                >
                                  Turn Off Atlas
                                </button>
                              )}
                          </div>
                        </div>
                      ) : dbStorage.syncStatus === "error" ? (
                        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-rose-300 bg-rose-50/85 px-4 py-2.5 text-xs">
                          <div className="min-w-0 flex-1 text-rose-950">
                            <div className="font-extrabold">
                              Atlas Live Sync Error — Using Fallback (
                              {dbStorage.limitMb} MB)
                            </div>
                            <div className="mt-0.5 text-[11px] text-rose-800">
                              {dbStorage.syncError ||
                                "Could not reach MongoDB Atlas Admin API."}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {onUpdateStorageSettings && (
                              <button
                                type="button"
                                disabled={savingStorageCfg}
                                onClick={() => handleToggleAtlasSync(false)}
                                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-extrabold text-white transition hover:bg-black disabled:opacity-50"
                              >
                                {savingStorageCfg && (
                                  <Spinner className="h-3 w-3" />
                                )}
                                <span>Use Local Mode (Turn Off Atlas)</span>
                              </button>
                            )}
                            {onSyncStorageCapacity && (
                              <button
                                type="button"
                                disabled={syncingCapacity}
                                onClick={async () => {
                                  if (syncingCapacity) return;
                                  setSyncingCapacity(true);
                                  setStorageCfgFeedback("");
                                  try {
                                    const res = await onSyncStorageCapacity({});
                                    if (res?.syncStatus === "synced") {
                                      setStorageCfgFeedback(
                                        `Atlas sync recovered: ${res.limitMb} MB.`,
                                      );
                                    } else if (res?.syncError) {
                                      setStorageCfgFeedback(res.syncError);
                                    }
                                  } finally {
                                    setSyncingCapacity(false);
                                  }
                                }}
                                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-[11px] font-extrabold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                              >
                                {syncingCapacity && (
                                  <Spinner className="h-3 w-3" />
                                )}
                                <span>
                                  {syncingCapacity
                                    ? "Retrying..."
                                    : "↻ Retry Sync"}
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-amber-200/90 bg-amber-50/65 px-4 py-3 text-xs text-amber-950">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="space-y-0.5">
                              <div className="font-extrabold">
                                Live Atlas Capacity Sync — Optional (Atlas Cloud
                                Only)
                              </div>
                              <div className="text-[11px] text-amber-900/90">
                                Using MongoDB on your own server? Turn Atlas OFF
                                in 1 click. Otherwise add Atlas Admin API keys
                                to <code>backend/.env</code> to auto-sync
                                cluster upgrades.
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {onUpdateStorageSettings && (
                                <button
                                  type="button"
                                  disabled={savingStorageCfg}
                                  onClick={() => handleToggleAtlasSync(false)}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-extrabold text-white transition hover:bg-black disabled:opacity-50"
                                >
                                  {savingStorageCfg && (
                                    <Spinner className="h-3 w-3" />
                                  )}
                                  <span>
                                    Use Local MongoDB (Turn Off Atlas)
                                  </span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={async () => {
                                  const tpl = [
                                    "ATLAS_PROJECT_ID=your_atlas_project_id",
                                    "ATLAS_CLUSTER_NAME=your_cluster_name",
                                    "ATLAS_PUBLIC_KEY=your_atlas_public_key",
                                    "ATLAS_PRIVATE_KEY=your_atlas_private_key",
                                  ].join("\n");
                                  try {
                                    await navigator.clipboard.writeText(tpl);
                                    setCopiedAtlasEnv(true);
                                    setTimeout(
                                      () => setCopiedAtlasEnv(false),
                                      2000,
                                    );
                                  } catch {
                                    setStorageCfgFeedback(
                                      "Copy ATLAS_PROJECT_ID, ATLAS_CLUSTER_NAME, ATLAS_PUBLIC_KEY, ATLAS_PRIVATE_KEY into backend/.env.",
                                    );
                                  }
                                }}
                                className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-amber-950 transition hover:bg-amber-100"
                              >
                                {copiedAtlasEnv
                                  ? "✓ Copied .env Keys"
                                  : "Copy .env Keys"}
                              </button>
                              {onSyncStorageCapacity && (
                                <button
                                  type="button"
                                  disabled={syncingCapacity}
                                  onClick={async () => {
                                    if (syncingCapacity) return;
                                    setSyncingCapacity(true);
                                    try {
                                      await onSyncStorageCapacity({});
                                    } finally {
                                      setSyncingCapacity(false);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-2.5 py-1.5 text-[11px] font-extrabold text-white hover:bg-amber-700 disabled:opacity-50"
                                >
                                  {syncingCapacity && (
                                    <Spinner className="h-3 w-3" />
                                  )}
                                  <span>
                                    {syncingCapacity
                                      ? "Checking..."
                                      : "↻ Check Sync"}
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}

                    {/* Live Storage Telemetry Summary */}
                    {dbStorage && (
                      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200/80 bg-[#f8f9fb] px-4 py-3 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-600">
                            Current DB Usage:
                          </span>
                          <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-0.5 font-extrabold text-slate-900 tabular-nums">
                            {formatStorageBytes(dbStorage.totalUsedBytes)} /{" "}
                            {dbStorage.limitMb} MB (
                            {Number(dbStorage.usedPercent || 0).toFixed(2)}%)
                          </span>
                          <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-0.5 font-bold text-slate-700 tabular-nums">
                            Saved Alert: {storageAlertThreshold}% (
                            {formatStorageBytes(dbStorage.thresholdBytes || 0)})
                          </span>
                          <span className="text-[11px] font-semibold text-slate-500">
                            ·{" "}
                            {Number(
                              dbStorage.recordCount || 0,
                            ).toLocaleString()}{" "}
                            VM sheet
                            {dbStorage.recordCount === 1 ? "" : "s"}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {effectiveTestEnabled && (
                            <button
                              type="button"
                              disabled={
                                savingStorageCfg || !onUpdateStorageSettings
                              }
                              title="Test Mode Tool: Sets a tight test limit right around current DB size so the Storage Full alert triggers immediately. Delete 1–2 selected VMs or Delete All to watch it clear!"
                              onClick={async () => {
                                if (!onUpdateStorageSettings || !dbStorage)
                                  return;
                                if ((dbStorage.recordCount || 0) === 0) {
                                  setStorageCfgFeedback(
                                    "Save at least 1 VM sheet first so you can test triggering and clearing the storage alert.",
                                  );
                                  return;
                                }
                                const totalUsed = Number(
                                  dbStorage.totalUsedBytes || 0,
                                );
                                const avgDoc = Math.max(
                                  512,
                                  Number(dbStorage.avgRecordBytes || 2048),
                                );
                                const targetPct = Math.max(
                                  1,
                                  Math.min(
                                    99,
                                    Number(storageThresholdInput) || 85,
                                  ),
                                );
                                const overMargin = Math.max(
                                  350,
                                  Math.min(2048, Math.round(avgDoc * 0.45)),
                                );
                                const targetThresholdBytes = Math.max(
                                  1024,
                                  totalUsed - overMargin,
                                );
                                const testLimitBytes =
                                  targetThresholdBytes / (targetPct / 100);
                                const testLimitMb = Number(
                                  Math.max(
                                    0.005,
                                    testLimitBytes / (1024 * 1024),
                                  ).toFixed(4),
                                );
                                setSavingStorageCfg(true);
                                setStorageCfgFeedback("");
                                try {
                                  await onUpdateStorageSettings({
                                    limitMb: testLimitMb,
                                    syncMode: "manual",
                                    alertThresholdPercent: targetPct,
                                    warningMessage: storageMsgInput,
                                  });
                                  setStorageCfgFeedback(
                                    `Test limit applied (${testLimitMb} MB · Alert at ${targetPct}%). Switch to VM Records tab to see the persistent Storage Full alert and test clearing selected VMs!`,
                                  );
                                } catch (err) {
                                  setStorageCfgFeedback(
                                    err.message ||
                                      "Failed to apply test limit.",
                                  );
                                } finally {
                                  setSavingStorageCfg(false);
                                }
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11px] font-extrabold text-amber-900 transition hover:bg-amber-100 disabled:opacity-50"
                            >
                              <span>⚡ Trigger Test Alert Now</span>
                            </button>
                          )}
                          {(effectiveTestEnabled ||
                            dbStorage.isCustomConfig ||
                            isStorageCfgDirty) && (
                            <button
                              type="button"
                              disabled={
                                savingStorageCfg || !onUpdateStorageSettings
                              }
                              onClick={async () => {
                                if (!onUpdateStorageSettings) return;
                                setSavingStorageCfg(true);
                                setStorageCfgFeedback("");
                                try {
                                  await onUpdateStorageSettings(
                                    isAtlasSyncDisabled
                                      ? {
                                          reset: true,
                                          liveStorageSyncEnabled: false,
                                          syncMode: "manual",
                                        }
                                      : { reset: true },
                                  );
                                  setStorageCfgFeedback(
                                    isLiveSyncConfigured
                                      ? "Switched back to Live Auto-Sync (85% alert threshold)."
                                      : isAtlasSyncDisabled
                                        ? `Restored defaults (${resetTargetLimitMb} MB · 85% alert). Local MongoDB Mode (Atlas OFF) kept.`
                                        : `Restored production defaults (${resetTargetLimitMb} MB limit · 85% alert threshold).`,
                                  );
                                } catch (err) {
                                  setStorageCfgFeedback(
                                    err.message || "Failed to reset settings.",
                                  );
                                } finally {
                                  setSavingStorageCfg(false);
                                }
                              }}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                            >
                              {resetBtnLabel}
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Controls Grid: Limit (MB) + Live-Calculated Threshold (%) */}
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                              Storage Capacity Limit (MB)
                            </label>
                            {isLiveSyncActive && (
                              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[9.5px] font-black uppercase tracking-wide text-emerald-700">
                                Auto-Synced
                              </span>
                            )}
                            {isManualOverrideWithSync && (
                              <span className="rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9.5px] font-black uppercase tracking-wide text-amber-800">
                                Override
                              </span>
                            )}
                            {isAtlasSyncDisabled && (
                              <span className="rounded-full border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-black uppercase tracking-wide text-slate-600">
                                Local Manual
                              </span>
                            )}
                          </div>
                          <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10.5px] font-extrabold text-slate-700 tabular-nums">
                            {hasValidPreviewLimit
                              ? `Alert @ ${formatStorageBytes(previewAlertBytes)}`
                              : "Enter valid MB"}
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-2">
                          <input
                            type="number"
                            step="any"
                            min="0.001"
                            max="1048576"
                            value={storageLimitInput}
                            onChange={(e) =>
                              setStorageLimitInput(e.target.value)
                            }
                            className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 text-xs font-bold text-slate-900 outline-none focus:border-dhs-red focus:bg-white"
                            placeholder="512"
                          />
                          <span className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-extrabold text-slate-600">
                            MB
                          </span>
                        </div>
                        <p className="mt-1.5 mb-0 text-[11px] text-slate-500">
                          {isAtlasSyncDisabled ? (
                            <>
                              Atlas Sync is <b>OFF</b> (Local / Self-Hosted
                              MongoDB Mode). Set your server&apos;s usable MB
                              limit here manually.{" "}
                            </>
                          ) : isLiveSyncActive ? (
                            <>
                              Automatically synced from{" "}
                              <b>
                                {isLocalMongoProvider
                                  ? "Local Disk"
                                  : dbStorage.syncedClusterName ||
                                    "MongoDB Atlas"}
                              </b>
                              . Editing this box manually sets a temporary
                              override.
                            </>
                          ) : (
                            <>
                              Current base limit is{" "}
                              <b>{resetTargetLimitMb} MB</b>.{" "}
                            </>
                          )}{" "}
                          {effectiveTestEnabled ? (
                            <>
                              Test Mode is <b>ON</b> — use{" "}
                              <b>⚡ Trigger Test Alert Now</b> above or enter a
                              custom MB limit.
                            </>
                          ) : (
                            !isLiveSyncActive && (
                              <>
                                Enable <b>⚡ Test Mode</b> in the header for
                                1-click alert testing.
                              </>
                            )
                          )}
                        </p>
                      </div>

                      <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                            Alert &amp; Delivery-Lock Threshold
                          </label>
                          <div className="flex items-center gap-1.5">
                            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-xs font-black text-rose-700 tabular-nums">
                              {previewThresholdPct}%
                            </span>
                            <span className="rounded-full border border-indigo-200/80 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-extrabold text-indigo-900 tabular-nums">
                              = {formatStorageBytes(previewAlertBytes)}
                            </span>
                          </div>
                        </div>
                        <div className="mt-2 flex items-center gap-3">
                          <input
                            type="range"
                            min={1}
                            max={99}
                            value={storageThresholdInput}
                            onChange={(e) =>
                              setStorageThresholdInput(Number(e.target.value))
                            }
                            className="h-2 flex-1 cursor-pointer accent-dhs-red"
                          />
                          <input
                            type="number"
                            min={1}
                            max={99}
                            value={storageThresholdInput}
                            onChange={(e) => {
                              const n = Math.max(
                                1,
                                Math.min(99, Number(e.target.value) || 1),
                              );
                              setStorageThresholdInput(n);
                            }}
                            className="w-16 rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-2 py-1.5 text-center text-xs font-extrabold text-slate-900 outline-none focus:border-dhs-red focus:bg-white"
                          />
                        </div>
                        {/* Live Calculated Storage Breakdown (updates smoothly on every drag step) */}
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-[#f8f9fb] px-2.5 py-1.5 text-[11px] tabular-nums">
                          <span className="font-semibold text-slate-600">
                            Triggers at{" "}
                            <b className="text-slate-900">
                              {formatStorageBytes(previewAlertBytes)}
                            </b>{" "}
                            of{" "}
                            <b className="text-slate-900">
                              {previewLimitMbSafe} MB
                            </b>
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-extrabold ${
                              previewWillTriggerAlert
                                ? "bg-red-100 text-red-800"
                                : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                previewWillTriggerAlert
                                  ? "bg-red-600"
                                  : "bg-emerald-600"
                              }`}
                            />
                            {previewWillTriggerAlert
                              ? `Will Trigger Alert (${previewUsedPct}% used)`
                              : `${formatStorageBytes(previewRemainingBeforeAlertBytes)} left before alert`}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                          Storage Full Warning Message (Shown in Admin Panel)
                        </label>
                        {dbStorage?.defaultWarningMessage &&
                          storageMsgInput !==
                            dbStorage.defaultWarningMessage && (
                            <button
                              type="button"
                              onClick={() =>
                                setStorageMsgInput(
                                  dbStorage.defaultWarningMessage,
                                )
                              }
                              className="text-[11px] font-bold text-dhs-red hover:underline"
                            >
                              Restore default message
                            </button>
                          )}
                      </div>
                      <textarea
                        rows={2}
                        value={storageMsgInput}
                        onChange={(e) => setStorageMsgInput(e.target.value)}
                        placeholder="Database storage is critically full. Please export all VM records to Excel (.xlsx) and delete old or selected VMs before delivering any new VM."
                        className="mt-1.5 w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 text-xs font-medium leading-relaxed text-slate-800 outline-none focus:border-dhs-red focus:bg-white"
                      />
                    </div>

                    {storageCfgFeedback && (
                      <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-[11.5px] font-semibold text-blue-900">
                        {storageCfgFeedback}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        {isStorageCfgDirty ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 font-extrabold text-amber-900">
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
                            <span>
                              Unsaved changes — click Save Storage Settings to
                              apply
                            </span>
                          </span>
                        ) : (
                          <span>
                            Alert only shows inside <b>Admin Panel</b> (never
                            cluttering the normal form), and blocks delivering
                            new VMs until space is freed.
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {isStorageCfgDirty && (
                          <button
                            type="button"
                            disabled={savingStorageCfg}
                            onClick={resetStorageCfgInputs}
                            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
                          >
                            Cancel
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={
                            savingStorageCfg || !onUpdateStorageSettings
                          }
                          onClick={saveStorageCfgNow}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold text-white shadow-xs transition disabled:opacity-50 ${
                            isStorageCfgDirty
                              ? "bg-gradient-to-r from-dhs-red to-[#b32400] ring-2 ring-dhs-red/25 hover:brightness-110"
                              : "bg-slate-900 hover:bg-black"
                          }`}
                        >
                          {savingStorageCfg && (
                            <Spinner className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {savingStorageCfg
                              ? "Saving..."
                              : "Save Storage Settings"}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Section 0.5: Portal Feature Controls (Google Sign-In & Live Storage Sync) */}
                <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-[#faf8f7] px-5 py-3.5">
                    <div>
                      <h3 className="m-0 text-sm font-extrabold text-slate-900">
                        Portal Feature Controls (Google Sign-In &amp; Live
                        Storage Sync)
                      </h3>
                      <p className="mt-0.5 mb-0 text-[11.5px] text-slate-500">
                        Turn Google Sign-In or MongoDB Atlas Live Sync ON/OFF
                        anytime (keep Atlas OFF when using MongoDB on your own
                        server).
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 p-5 md:grid-cols-2">
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[#f8f9fb] p-3.5">
                      <div>
                        <div className="text-xs font-extrabold text-slate-900">
                          Google Sign-In
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {dbStorage?.googleSignInEnabled !== false
                            ? "ON · Visible on Login screen"
                            : "OFF · Hidden on Login screen"}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={dbStorage?.googleSignInEnabled !== false}
                        disabled={!onUpdateStorageSettings || togglingFlag === "google"}
                        onClick={async () => {
                          if (!onUpdateStorageSettings || togglingFlag === "google") return;
                          setTogglingFlag("google");
                          try {
                            await onUpdateStorageSettings({
                              googleSignInEnabled: !(
                                dbStorage?.googleSignInEnabled !== false
                              ),
                            });
                          } finally {
                            setTogglingFlag("");
                          }
                        }}
                        className={`inline-flex shrink-0 items-center gap-2.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition disabled:opacity-50 ${
                          dbStorage?.googleSignInEnabled !== false
                            ? "border-emerald-300 bg-emerald-600 text-white shadow-xs hover:bg-emerald-700"
                            : "border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50"
                        }`}
                      >
                        <span
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                            dbStorage?.googleSignInEnabled !== false
                              ? "bg-white/30"
                              : "bg-slate-300"
                          }`}
                        >
                          <span
                            className={`h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                              dbStorage?.googleSignInEnabled !== false
                                ? "translate-x-4"
                                : "translate-x-0"
                            }`}
                          />
                        </span>
                        <span>
                          {dbStorage?.googleSignInEnabled !== false
                            ? "ON"
                            : "OFF"}
                        </span>
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[#f8f9fb] p-3.5">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold text-slate-900">
                          <span>MongoDB Atlas Live Sync</span>
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide ${
                              !isAtlasSyncDisabled
                                ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border border-slate-300 bg-white text-slate-600"
                            }`}
                          >
                            {!isAtlasSyncDisabled ? "Atlas" : "Local"}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {!isAtlasSyncDisabled
                            ? "ON · Syncs quota from Atlas API (turn OFF for local server)"
                            : "OFF · Local / Self-Hosted Mode (no Atlas API calls)"}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={!isAtlasSyncDisabled}
                        disabled={!onUpdateStorageSettings || togglingFlag === "atlas"}
                        onClick={() =>
                          handleToggleAtlasSync(isAtlasSyncDisabled)
                        }
                        className={`inline-flex shrink-0 items-center gap-2.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition disabled:opacity-50 ${
                          !isAtlasSyncDisabled
                            ? "border-emerald-300 bg-emerald-600 text-white shadow-xs hover:bg-emerald-700"
                            : "border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50"
                        }`}
                      >
                        <span
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                            !isAtlasSyncDisabled
                              ? "bg-white/30"
                              : "bg-slate-300"
                          }`}
                        >
                          <span
                            className={`h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                              !isAtlasSyncDisabled
                                ? "translate-x-4"
                                : "translate-x-0"
                            }`}
                          />
                        </span>
                        <span>{!isAtlasSyncDisabled ? "ON" : "OFF"}</span>
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[#f8f9fb] p-3.5 md:col-span-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold text-slate-900">
                          <span>Local Excel Auto-Log (.xlsx)</span>
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide ${
                              dbStorage?.localExcelEnabled !== false
                                ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border border-slate-300 bg-white text-slate-600"
                            }`}
                          >
                            {dbStorage?.localExcelEnabled !== false ? "Visible" : "Hidden"}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {dbStorage?.localExcelEnabled !== false
                            ? "ON · Local Excel sync & export buttons visible across portal"
                            : "OFF · Hidden from Export modal & Admin toolbar (no auto-write)"}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={dbStorage?.localExcelEnabled !== false}
                        disabled={!onUpdateStorageSettings || togglingFlag === "excel"}
                        onClick={async () => {
                          if (!onUpdateStorageSettings || togglingFlag === "excel") return;
                          setTogglingFlag("excel");
                          try {
                            await onUpdateStorageSettings({
                              localExcelEnabled: !(
                                dbStorage?.localExcelEnabled !== false
                              ),
                            });
                          } finally {
                            setTogglingFlag("");
                          }
                        }}
                        className={`inline-flex shrink-0 items-center gap-2.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition disabled:opacity-50 ${
                          dbStorage?.localExcelEnabled !== false
                            ? "border-emerald-300 bg-emerald-600 text-white shadow-xs hover:bg-emerald-700"
                            : "border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50"
                        }`}
                      >
                        <span
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                            dbStorage?.localExcelEnabled !== false
                              ? "bg-white/30"
                              : "bg-slate-300"
                          }`}
                        >
                          <span
                            className={`h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                              dbStorage?.localExcelEnabled !== false
                                ? "translate-x-4"
                                : "translate-x-0"
                            }`}
                          />
                        </span>
                        <span>
                          {dbStorage?.localExcelEnabled !== false ? "ON" : "OFF"}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Section 0.75: Centralized Google Sheet (100% Free) & Sheet Deletion Behavior */}
                <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-[#faf8f7] px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-2xs">
                        <svg
                          className="h-4 w-4"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.1"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <rect x="3" y="3" width="18" height="18" rx="2" />
                          <line x1="3" y1="9" x2="21" y2="9" />
                          <line x1="3" y1="15" x2="21" y2="15" />
                          <line x1="9" y1="3" x2="9" y2="21" />
                        </svg>
                      </span>
                      <div>
                        <h3 className="m-0 text-sm font-extrabold text-slate-900">
                          Centralized Google Sheet &amp; Sheet Delete Behavior
                        </h3>
                        <p className="mt-0.5 mb-0 text-[11.5px] text-slate-500">
                          Sync all team VM deliveries automatically to one free Google Sheet (new or existing) alongside Local Excel (.xlsx).
                        </p>
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-extrabold uppercase tracking-wide ${
                        googleSheetConfig?.enabled && googleSheetConfig?.configured
                          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                          : "border-slate-200 bg-slate-100 text-slate-600"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          googleSheetConfig?.enabled && googleSheetConfig?.configured
                            ? "bg-emerald-500"
                            : "bg-slate-400"
                        }`}
                      />
                      <span>
                        {googleSheetConfig?.enabled && googleSheetConfig?.configured
                          ? `Auto-Sync Active · ${Number(googleSheetConfig?.lastRowCount || 0)} rows`
                          : googleSheetConfig?.configured
                          ? "Connected · Paused"
                          : "Not Connected"}
                      </span>
                    </span>
                  </div>

                  <div className="space-y-4 p-5">
                    {/* Shared Deletion Behavior Toggle (Applies to BOTH Local Excel .xlsx & Centralized Google Sheet — Default OFF) */}
                    <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-[#f8f9fb] p-4 sm:flex-row sm:items-center">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[13px] font-extrabold text-slate-900">
                          <span>Remove Deleted VMs from Excel &amp; Google Sheet</span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[9.5px] font-black uppercase tracking-wide ${
                              removeDeletedFromSheets
                                ? "border-rose-200 bg-rose-50 text-rose-700"
                                : "border-emerald-200 bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {removeDeletedFromSheets ? "Remove Row" : "Keep · IP Free"}
                          </span>
                        </div>
                        <p className="m-0 text-xs leading-relaxed text-slate-600">
                          {removeDeletedFromSheets ? (
                            <>
                              <b className="text-rose-700">ON:</b> Deleting a VM removes it from MongoDB <b>and</b> deletes its row from Local Excel &amp; Google Sheet.
                            </>
                          ) : (
                            <>
                              <b className="text-emerald-700">OFF (Default &amp; Recommended):</b> Deleting a VM removes it from MongoDB (so you can immediately reuse the IP), while keeping its row in Local Excel &amp; Google Sheet marked{" "}
                              <b>DELETED (IP Free)</b>.
                            </>
                          )}
                        </p>
                      </div>

                      {onUpdateGoogleSheetSettings && (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={removeDeletedFromSheets}
                          disabled={savingGsCfg}
                          onClick={async () => {
                            setSavingGsCfg(true);
                            setGsFeedback("");
                            try {
                              await onUpdateGoogleSheetSettings({
                                removeDeletedFromSheets: !removeDeletedFromSheets,
                              });
                            } catch (err) {
                              setGsFeedback(err.message || "Failed to update sheet delete setting.");
                            } finally {
                              setSavingGsCfg(false);
                            }
                          }}
                          className={`inline-flex shrink-0 items-center gap-2.5 self-start rounded-xl border px-3.5 py-2 text-xs font-extrabold transition disabled:opacity-50 sm:self-center ${
                            removeDeletedFromSheets
                              ? "border-rose-300 bg-rose-600 text-white shadow-xs hover:bg-rose-700"
                              : "border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50"
                          }`}
                        >
                          <span
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                              removeDeletedFromSheets ? "bg-white/30" : "bg-slate-300"
                            }`}
                          >
                            <span
                              className={`h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                                removeDeletedFromSheets ? "translate-x-4" : "translate-x-0"
                              }`}
                            />
                          </span>
                          <span>{removeDeletedFromSheets ? "ON · Delete Row" : "OFF · Mark Status"}</span>
                        </button>
                      )}
                    </div>

                    {/* Centralized Google Sheet Enable Toggle */}
                    <div className="flex flex-col justify-between gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-4 sm:flex-row sm:items-center">
                      <div className="min-w-0 space-y-1">
                        <div className="text-[13px] font-extrabold text-slate-900">
                          Centralized Google Sheet Auto-Sync (100% Free · Team-Wide)
                        </div>
                        <p className="m-0 text-xs leading-relaxed text-slate-600">
                          When ON, every VM delivery or deletion by any team member automatically updates your central Google Sheet with the exact same 24 columns as Excel. Your existing Local Excel (.xlsx) feature continues working untouched.
                        </p>
                      </div>

                      {onUpdateGoogleSheetSettings && (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(googleSheetConfig?.enabled)}
                          disabled={savingGsCfg}
                          onClick={async () => {
                            setSavingGsCfg(true);
                            setGsFeedback("");
                            try {
                              await onUpdateGoogleSheetSettings({
                                enabled: !googleSheetConfig?.enabled,
                              });
                            } catch (err) {
                              setGsFeedback(err.message || "Failed to toggle Google Sheet sync.");
                            } finally {
                              setSavingGsCfg(false);
                            }
                          }}
                          className={`inline-flex shrink-0 items-center gap-2.5 self-start rounded-xl border px-3.5 py-2 text-xs font-extrabold transition disabled:opacity-50 sm:self-center ${
                            googleSheetConfig?.enabled
                              ? "border-emerald-300 bg-emerald-600 text-white shadow-xs hover:bg-emerald-700"
                              : "border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50"
                          }`}
                        >
                          <span
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                              googleSheetConfig?.enabled ? "bg-white/30" : "bg-slate-300"
                            }`}
                          >
                            <span
                              className={`h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                                googleSheetConfig?.enabled ? "translate-x-4" : "translate-x-0"
                              }`}
                            />
                          </span>
                          <span>{googleSheetConfig?.enabled ? "ON · Live" : "OFF"}</span>
                        </button>
                      )}
                    </div>

                    {/* Configuration Inputs */}
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 md:col-span-2">
                        <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                          Google Apps Script Web App URL (ends with /exec)
                        </label>
                        <input
                          type="url"
                          value={gsWebhookInput}
                          onChange={(e) => setGsWebhookInput(e.target.value)}
                          placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                          className="mt-1.5 w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-dhs-red focus:bg-white"
                        />
                      </div>

                      <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                        <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                          Secret Token (Matches SECRET_TOKEN in Apps Script)
                        </label>
                        <div className="relative mt-1.5 flex items-center">
                          <input
                            type={showGsSecret ? "text" : "password"}
                            value={gsSecretInput}
                            onChange={(e) => setGsSecretInput(e.target.value)}
                            placeholder={
                              googleSheetConfig?.hasSecret
                                ? "•••••••• (saved — leave blank to keep)"
                                : "Enter secret token"
                            }
                            className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 pr-14 text-xs font-semibold text-slate-900 outline-none focus:border-dhs-red focus:bg-white"
                          />
                          <button
                            type="button"
                            onClick={() => setShowGsSecret((v) => !v)}
                            className="absolute right-2 rounded px-1.5 py-0.5 text-[10.5px] font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            {showGsSecret ? "Hide" : "Show"}
                          </button>
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                        <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                          Sheet Tab Name (Safe for Existing Sheets)
                        </label>
                        <input
                          type="text"
                          value={gsTabInput}
                          onChange={(e) => setGsTabInput(e.target.value)}
                          placeholder="VM Delivery Records"
                          className="mt-1.5 w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 text-xs font-semibold text-slate-900 outline-none focus:border-dhs-red focus:bg-white"
                        />
                        <p className="mt-1 mb-0 text-[10.5px] text-slate-500">
                          Uses this tab inside your existing Google Sheet — other tabs &amp; manual rows stay untouched.
                        </p>
                      </div>
                    </div>

                    {/* Last Sync Telemetry / Error */}
                    {(googleSheetConfig?.lastSyncedAt || googleSheetConfig?.lastError || gsFeedback) && (
                      <div
                        className={`rounded-xl border px-3.5 py-2 text-[11.5px] font-semibold ${
                          googleSheetConfig?.lastError && !gsFeedback
                            ? "border-rose-200 bg-rose-50 text-rose-800"
                            : "border-emerald-200 bg-emerald-50/80 text-emerald-900"
                        }`}
                      >
                        {gsFeedback ? (
                          <div>{gsFeedback}</div>
                        ) : googleSheetConfig?.lastError ? (
                          <div>Last Sync Error: {googleSheetConfig.lastError}</div>
                        ) : (
                          <div>
                            Last Synced: {new Date(googleSheetConfig.lastSyncedAt).toLocaleString()} ·{" "}
                            <b>{Number(googleSheetConfig.lastRowCount || 0)}</b> rows in tab{" "}
                            <b>{googleSheetConfig.tabName || "VM Delivery Records"}</b>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Action Buttons */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {onTestGoogleSheet && (
                          <button
                            type="button"
                            disabled={testingGs || savingGsCfg}
                            onClick={async () => {
                              setTestingGs(true);
                              setGsFeedback("");
                              try {
                                const res = await onTestGoogleSheet({
                                  webhookUrl: gsWebhookInput.trim(),
                                  secret: gsSecretInput.trim(),
                                  tabName: gsTabInput.trim() || "VM Delivery Records",
                                });
                                setGsFeedback(
                                  `Connected! Spreadsheet "${res?.ping?.spreadsheetTitle || "Google Sheet"}" · Tab "${res?.ping?.sheetName || gsTabInput}" (${res?.ping?.rowCount ?? 0} rows).`
                                );
                              } catch (err) {
                                setGsFeedback(`Connection failed: ${err.message}`);
                              } finally {
                                setTestingGs(false);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-extrabold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50"
                          >
                            {testingGs && <Spinner className="h-3.5 w-3.5" />}
                            <span>{testingGs ? "Testing..." : "Test Connection"}</span>
                          </button>
                        )}
                        {onSyncGoogleSheetNow && (
                          <button
                            type="button"
                            disabled={syncingGs || !googleSheetConfig?.configured}
                            onClick={async () => {
                              setSyncingGs(true);
                              setGsFeedback("");
                              try {
                                const res = await onSyncGoogleSheetNow();
                                setGsFeedback(
                                  `Full sync complete! ${res?.sync?.inserted ?? 0} added, ${res?.sync?.updated ?? 0} updated${
                                    res?.sync?.markedDeleted ? `, ${res.sync.markedDeleted} marked DELETED (IP Free)` : ""
                                  }${res?.sync?.removed ? `, ${res.sync.removed} removed` : ""}.`
                                );
                              } catch (err) {
                                setGsFeedback(`Sync failed: ${err.message}`);
                              } finally {
                                setSyncingGs(false);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-extrabold text-emerald-900 transition hover:bg-emerald-100 disabled:opacity-50"
                          >
                            {syncingGs && <Spinner className="h-3.5 w-3.5" />}
                            <span>{syncingGs ? "Syncing..." : "↻ Sync Google Sheet Now"}</span>
                          </button>
                        )}
                        {(gsUrlInput || googleSheetConfig?.sheetUrl) && (
                          <a
                            href={gsUrlInput || googleSheetConfig?.sheetUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-extrabold text-blue-800 transition hover:bg-blue-100"
                          >
                            <span>Open Google Sheet ↗</span>
                          </a>
                        )}
                      </div>

                      {onUpdateGoogleSheetSettings && (
                        <button
                          type="button"
                          disabled={savingGsCfg}
                          onClick={async () => {
                            setSavingGsCfg(true);
                            setGsFeedback("");
                            try {
                              await onUpdateGoogleSheetSettings({
                                webhookUrl: gsWebhookInput.trim(),
                                ...(gsSecretInput.trim() ? { secret: gsSecretInput.trim() } : {}),
                                tabName: gsTabInput.trim() || "VM Delivery Records",
                                sheetUrl: gsUrlInput.trim(),
                              });
                              setGsSecretInput("");
                              setGsFeedback("Google Sheet settings saved! Click Test Connection to verify.");
                            } catch (err) {
                              setGsFeedback(err.message || "Failed to save Google Sheet settings.");
                            } finally {
                              setSavingGsCfg(false);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-black disabled:opacity-50"
                        >
                          {savingGsCfg && <Spinner className="h-3.5 w-3.5" />}
                          <span>{savingGsCfg ? "Saving..." : "Save Google Sheet Settings"}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Section 1: Account Manager Directory Access */}
                <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-[#faf8f7] px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-amber-300 shadow-2xs">
                        <svg
                          className="h-4 w-4"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.1"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                          <circle cx="9" cy="7" r="4" />
                          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                        </svg>
                      </span>
                      <div>
                        <h3 className="m-0 text-sm font-extrabold text-slate-900">
                          Account Manager Directory Access
                        </h3>
                        <p className="mt-0.5 mb-0 text-[11.5px] text-slate-500">
                          Control who can add new Account Managers or remove
                          entries in the Account Managers tab.
                        </p>
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-extrabold uppercase tracking-wide ${
                        allowNormalUsersAddAm
                          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                          : "border-amber-200 bg-amber-50 text-amber-900"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          allowNormalUsersAddAm
                            ? "bg-emerald-500"
                            : "bg-amber-500"
                        }`}
                      />
                      <span>
                        {allowNormalUsersAddAm
                          ? "System Admins Allowed"
                          : "Super Admin Only"}
                      </span>
                    </span>
                  </div>

                  <div className="p-5">
                    <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200/80 bg-[#f8f9fb] p-4 sm:flex-row sm:items-center">
                      <div className="min-w-0 space-y-1.5">
                        <div className="text-[13px] font-extrabold text-slate-900">
                          Allow System Admins to Add &amp; Remove Account
                          Managers
                        </div>
                        <p className="m-0 text-xs leading-relaxed text-slate-600">
                          {allowNormalUsersAddAm ? (
                            <>
                              <b className="text-emerald-700">Currently ON:</b>{" "}
                              Both <b>Super Admins</b> and <b>System Admins</b>{" "}
                              can link new Account Managers and remove managers
                              from the shared directory.
                            </>
                          ) : (
                            <>
                              <b className="text-amber-800">
                                Currently OFF (Restricted):
                              </b>{" "}
                              Only <b>Super Admins</b> can add or remove Account
                              Managers. System Admins and Sales users can still
                              pick existing managers on delivery sheets.
                            </>
                          )}
                        </p>
                      </div>

                      {onToggleAllowNormalUsersAddAm && (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(allowNormalUsersAddAm)}
                          onClick={() =>
                            onToggleAllowNormalUsersAddAm(
                              !allowNormalUsersAddAm,
                            )
                          }
                          className={`inline-flex shrink-0 items-center gap-2.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition ${
                            allowNormalUsersAddAm
                              ? "border-emerald-300 bg-emerald-600 text-white shadow-xs hover:bg-emerald-700"
                              : "border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50"
                          }`}
                        >
                          <span
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                              allowNormalUsersAddAm
                                ? "bg-white/30"
                                : "bg-slate-300"
                            }`}
                          >
                            <span
                              className={`h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                                allowNormalUsersAddAm
                                  ? "translate-x-4"
                                  : "translate-x-0"
                              }`}
                            />
                          </span>
                          <span>
                            {allowNormalUsersAddAm
                              ? "ON · Allowed"
                              : "OFF · Restricted"}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Section 2: Per-User VM Record Deletion Permissions */}
                <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-[#faf8f7] px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white shadow-2xs">
                        <svg
                          className="h-4 w-4"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.1"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                          <path d="M9 12l2 2 4-4" />
                        </svg>
                      </span>
                      <div>
                        <h3 className="m-0 text-sm font-extrabold text-slate-900">
                          VM Record Deletion Permissions (
                          {deletePermEligibleUsers.length})
                        </h3>
                        <p className="mt-0.5 mb-0 text-[11.5px] text-slate-500">
                          Decide which System Admins are allowed to delete
                          finalized Delivered VMs or clear all records.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {deletePermEligibleUsers.length > 0 && (
                        <input
                          type="text"
                          placeholder="Search System Admin..."
                          className="w-full rounded-lg border border-[#d9d2d0] bg-white px-3 py-1.5 text-xs outline-none focus:border-dhs-red sm:w-48"
                          value={permSearch}
                          onChange={(e) => setPermSearch(e.target.value)}
                        />
                      )}
                      {onRefreshUsers && (
                        <button
                          type="button"
                          disabled={refreshingUsers}
                          onClick={async () => {
                            const startedAt = Date.now();
                            setRefreshingUsers(true);
                            try {
                              await onRefreshUsers();
                            } finally {
                              await waitMinLoader(startedAt);
                              setRefreshingUsers(false);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                        >
                          {refreshingUsers && <Spinner className="h-3 w-3" />}
                          <span>
                            {refreshingUsers ? "Refreshing..." : "↻ Refresh"}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-4 p-5">
                    {/* Clear 2-State Explanation Cards */}
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
                        <div className="flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-slate-500" />
                          <span className="text-xs font-extrabold text-slate-800">
                            OFF · Saved / Draft Only (Default &amp; Recommended)
                          </span>
                        </div>
                        <p className="mt-1.5 mb-0 text-[11.5px] leading-relaxed text-slate-600">
                          User can only delete unfinished <b>Saved</b> VM
                          sheets. Finalized <b>Delivered</b> VM records and the{" "}
                          <b>Delete All</b> button stay locked to prevent
                          accidental data loss.
                        </p>
                      </div>
                      <div className="rounded-xl border border-rose-200 bg-rose-50/65 p-3.5">
                        <div className="flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.7)]" />
                          <span className="text-xs font-extrabold text-rose-900">
                            ON · Full Delete Access (Delivered VMs + Delete All)
                          </span>
                        </div>
                        <p className="mt-1.5 mb-0 text-[11.5px] leading-relaxed text-rose-900/85">
                          Grants elevated permission to permanently delete{" "}
                          <b>Delivered</b> VM records and use the{" "}
                          <b>Delete All</b> button inside VM Records. Enable
                          only for trusted admins.
                        </p>
                      </div>
                    </div>

                    {/* Per-User Toggle List */}
                    {filteredPermUsers.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-5 py-8 text-center">
                        <div className="text-xs font-extrabold text-slate-800">
                          {deletePermEligibleUsers.length === 0
                            ? "No System Admin Accounts Found"
                            : "No Matching System Admins"}
                        </div>
                        <p className="mx-auto mt-1 mb-0 max-w-md text-[11.5px] text-slate-500">
                          {deletePermEligibleUsers.length === 0
                            ? "Approve or assign a user as System Admin in the Users & Approvals tab to configure their VM record deletion access here."
                            : "Try clearing your search filter."}
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
                        {filteredPermUsers.map((u) => {
                          const hasFullDelete = Boolean(
                            u.canDeleteAll || u.canDeleteDelivered,
                          );
                          const displayName =
                            u.name ||
                            u.fullName ||
                            u.username ||
                            u.email ||
                            "User";
                          const initial =
                            String(displayName)
                              .trim()
                              .slice(0, 1)
                              .toUpperCase() || "U";
                          return (
                            <div
                              key={u.id}
                              className={`flex flex-col justify-between gap-3 p-4 transition sm:flex-row sm:items-center ${
                                hasFullDelete
                                  ? "bg-rose-50/35"
                                  : "bg-white hover:bg-slate-50/70"
                              }`}
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <div
                                  className={`flex h-9 w-9 shrink-0 select-none items-center justify-center rounded-full text-xs font-black leading-none text-white ${
                                    u.status === "DISABLED"
                                      ? "bg-slate-300 text-slate-600"
                                      : u.role === "SALES"
                                        ? "bg-gradient-to-br from-emerald-500 to-teal-600"
                                        : "bg-gradient-to-br from-sky-500 to-indigo-600"
                                  }`}
                                >
                                  {initial}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="truncate text-xs font-extrabold text-slate-900">
                                      {displayName}
                                    </span>
                                    <span
                                      className={`rounded-full border px-2 py-0.5 text-[9.5px] font-bold ${
                                        u.role === "SALES"
                                          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                          : "border-sky-200 bg-sky-50 text-sky-800"
                                      }`}
                                    >
                                      {u.role === "SALES"
                                        ? "Sales View"
                                        : "System Admin"}
                                    </span>
                                    {u.status === "DISABLED" && (
                                      <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[9.5px] font-extrabold uppercase text-rose-700">
                                        Disabled
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-0.5 truncate text-[11px] text-slate-500">
                                    {u.email}
                                  </div>
                                  <div
                                    className={`mt-1 text-[11px] font-semibold ${
                                      hasFullDelete
                                        ? "text-rose-700"
                                        : "text-slate-500"
                                    }`}
                                  >
                                    {hasFullDelete
                                      ? "Can delete Saved VMs, Delivered VMs, and use Delete All."
                                      : "Protected: can only delete unfinished Saved / Draft VM sheets."}
                                  </div>
                                </div>
                              </div>

                              <button
                                type="button"
                                role="switch"
                                aria-checked={hasFullDelete}
                                onClick={() => toggleUserDeletePerm(u)}
                                className={`inline-flex shrink-0 items-center gap-2.5 self-start rounded-xl border px-3.5 py-2 text-xs font-extrabold transition sm:self-center ${
                                  hasFullDelete
                                    ? "border-rose-300 bg-rose-600 text-white shadow-xs hover:bg-rose-700"
                                    : "border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100"
                                }`}
                              >
                                <span
                                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                                    hasFullDelete
                                      ? "bg-white/30"
                                      : "bg-slate-300"
                                  }`}
                                >
                                  <span
                                    className={`h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                                      hasFullDelete
                                        ? "translate-x-4"
                                        : "translate-x-0"
                                    }`}
                                  />
                                </span>
                                <span>
                                  {hasFullDelete
                                    ? "Full Delete · ON"
                                    : "Saved Only · OFF"}
                                </span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Helpful Policy Note */}
                    <div className="flex items-start gap-2 rounded-xl border border-slate-200/80 bg-[#faf8f7] px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-600">
                      <svg
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400"
                        viewBox="0 0 20 20"
                        fill="currentColor"
                        aria-hidden="true"
                      >
                        <path
                          fillRule="evenodd"
                          d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a.75.75 0 000 1.5h.253a.25.25 0 01.244.304l-.459 2.066A1.75 1.75 0 0010.747 15H11a.75.75 0 000-1.5h-.253a.25.25 0 01-.244-.304l.459-2.066A1.75 1.75 0 009.253 9H9z"
                          clipRule="evenodd"
                        />
                      </svg>
                      <span>
                        <b>Role Policy:</b> Primary Owner and Super Admins
                        automatically have full VM deletion permissions. Sales
                        Team users only submit new VM creation requests and do
                        not have access to delete VM records.
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* Persistent Non-Dismissible Critical DB Storage Full Alert (Admin Panel ONLY — Blocks New VM Delivery Until Cleared) */}
                {isStorageFull && dbStorage && (
                  <div
                    role="alert"
                    className={`mb-4 overflow-hidden rounded-2xl border-2 border-red-500 bg-gradient-to-r from-[#fff5f5] via-white to-[#fff1f2] transition-all ${
                      storageLockNotice
                        ? "ring-4 ring-red-500/45 shadow-[0_0_32px_rgba(220,38,38,0.35)]"
                        : "shadow-[0_10px_30px_rgba(220,38,38,0.16)]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-[#991b1b] via-[#dc2626] to-[#b91c1c] px-4 py-2.5 text-white">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/20 ring-1 ring-white/30">
                          <svg
                            className="h-4 w-4 text-white"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                            <line x1="12" y1="9" x2="12" y2="13" />
                            <line x1="12" y1="17" x2="12.01" y2="17" />
                          </svg>
                        </span>
                        <div>
                          <div className="text-xs font-black uppercase tracking-wider text-white">
                            Critical Storage Alert — New VM Delivery Locked
                          </div>
                          <div className="text-[11px] font-medium text-red-100">
                            New VM delivery is blocked until storage drops below{" "}
                            {storageAlertThreshold}% (delete VMs or increase
                            storage limit to clear this alert)
                          </div>
                        </div>
                      </div>
                      <span className="rounded-full border border-white/30 bg-black/25 px-3 py-1 text-[11px] font-extrabold text-white tabular-nums">
                        Used {formatStorageBytes(dbStorage.totalUsedBytes)} /{" "}
                        {dbStorage.limitMb} MB (
                        {Number(dbStorage.usedPercent || 0).toFixed(2)}%)
                      </span>
                    </div>

                    <div className="space-y-3 p-4">
                      <p className="m-0 text-[12.5px] font-bold leading-relaxed text-red-950">
                        {dbStorage.warningMessage ||
                          "Database storage has reached its critical alert limit. Please export all VM records to Excel (.xlsx) and delete old or selected VMs to free up storage before delivering any new VM."}
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-red-200/90 bg-red-50/70 px-3.5 py-2.5">
                        <div className="text-[11.5px] font-semibold text-red-900">
                          <b>Action Required:</b> Export your complete VM backup
                          to Excel (<code>.xlsx</code>), then select specific
                          VMs below and click <b>Delete Selected</b> — or use{" "}
                          <b>Delete All</b> — to unlock VM deliveries.
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={records.length === 0 || exportingExcel}
                            onClick={async () => {
                              if (exportingExcel) return;
                              const startedAt = Date.now();
                              setExportingExcel(true);
                              try {
                                const stamp = new Date()
                                  .toISOString()
                                  .slice(0, 10);
                                await waitMinLoader(startedAt, 650);
                                await exportRecordsToExcel(
                                  records,
                                  `DHS-Full-VM-Backup-${stamp}.xlsx`,
                                );
                              } finally {
                                setExportingExcel(false);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11.5px] font-extrabold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {exportingExcel && <Spinner className="h-3 w-3" />}
                            <span>Export All VMs (.xlsx)</span>
                          </button>
                          {deletableFilteredRows.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                if (vmListSectionRef.current) {
                                  vmListSectionRef.current.scrollIntoView({
                                    behavior: "smooth",
                                    block: "start",
                                  });
                                }
                              }}
                              className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11.5px] font-extrabold text-white shadow-xs transition hover:bg-black"
                            >
                              Select VMs to Delete ↓
                            </button>
                          )}
                          {effectiveCanDeleteAll && (
                            <button
                              type="button"
                              disabled={records.length === 0 || deletingAll}
                              onClick={() => setDeleteAllModalOpen(true)}
                              className="rounded-lg bg-red-600 px-3 py-1.5 text-[11.5px] font-extrabold text-white shadow-xs transition hover:bg-red-700 disabled:opacity-50"
                            >
                              Delete All VMs
                            </button>
                          )}
                          {isSuperUser && (
                            <button
                              type="button"
                              onClick={() => setActiveTab("permissions")}
                              className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-[11.5px] font-bold text-red-800 transition hover:bg-red-50"
                            >
                              Storage Settings →
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Pending Sales VM Creation Alert Banner */}
                {vmRequestedCount > 0 && (
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-300 bg-purple-50 px-4 py-3 text-xs text-purple-950">
                    <div className="flex items-center gap-2">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-purple-600 text-[11px] font-extrabold text-white">
                        {vmRequestedCount}
                      </span>
                      <span>
                        <b>
                          New VM Creation Request
                          {vmRequestedCount > 1 ? "s" : ""} from Sales!
                        </b>{" "}
                        Click <b>Edit</b> on a requested row to fill Hostname,
                        IPs &amp; Credentials and deliver.
                      </span>
                    </div>
                    <button
                      type="button"
                      className="rounded-lg bg-purple-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-purple-800"
                      onClick={() =>
                        setStatusFilter(
                          statusFilter === "VM_REQUESTED"
                            ? "ALL"
                            : "VM_REQUESTED",
                        )
                      }
                    >
                      {statusFilter === "VM_REQUESTED"
                        ? "Show All"
                        : `Filter Requests (${vmRequestedCount})`}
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
                    <div className="mt-1.5 text-2xl font-black text-slate-900">
                      {totalVms}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-slate-500">
                      {records.length} customer sheet
                      {records.length === 1 ? "" : "s"}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setStatusFilter(
                        statusFilter === "VM_REQUESTED"
                          ? "ALL"
                          : "VM_REQUESTED",
                      )
                    }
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
                    <div className="mt-1.5 text-2xl font-black text-purple-950">
                      {vmRequestedCount}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-purple-700/80">
                      From Sales Team
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setStatusFilter(
                        statusFilter === "SAVED" ? "ALL" : "SAVED",
                      )
                    }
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
                    <div className="mt-1.5 text-2xl font-black text-amber-950">
                      {savedCount}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-amber-700/80">
                      Saved drafts
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setStatusFilter(
                        statusFilter === "DELIVERED" ? "ALL" : "DELIVERED",
                      )
                    }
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
                    <div className="mt-1.5 text-2xl font-black text-emerald-950">
                      {deliveredCount}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-emerald-700/80">
                      Completed VMs
                    </div>
                  </button>
                </div>

                {/* Live MongoDB Storage Usage Meter */}
                {dbStorage &&
                  (() => {
                    const pct = Math.min(
                      100,
                      Math.max(0, Number(dbStorage.usedPercent || 0)),
                    );
                    const barWidth = pct > 0 ? Math.max(pct, 1) : 0;
                    const alertThreshold = Number(
                      dbStorage.alertThresholdPercent || 85,
                    );
                    const warnThreshold = Math.max(
                      1,
                      Math.min(
                        alertThreshold - 10,
                        Math.round(alertThreshold * 0.8),
                      ),
                    );
                    const isDanger =
                      Boolean(dbStorage.isStorageFull) || pct >= alertThreshold;
                    const isWarn = !isDanger && pct >= warnThreshold;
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
                      <div
                        className={`mb-4 rounded-xl border px-4 py-3 ${boxBorder}`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-extrabold text-dhs-dark">
                              Storage Usage
                            </span>
                            <span className="rounded-full border border-dhs-border bg-white px-2.5 py-0.5 text-[11px] font-bold text-dhs-dark shadow-xs tabular-nums">
                              Used:{" "}
                              <b>
                                {formatStorageBytes(dbStorage.totalUsedBytes)}
                              </b>{" "}
                              / {dbStorage.limitMb || 512} MB ({pct.toFixed(2)}
                              %)
                            </span>
                            {!isAtlasSyncDisabled &&
                            dbStorage.syncMode === "auto" &&
                            dbStorage.syncStatus === "synced" ? (
                              <span
                                title={`Live synced from ${dbStorage.syncedClusterName || "database"}${dbStorage.syncedTier ? ` (${dbStorage.syncedTier})` : ""}`}
                                className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800"
                              >
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                <span>
                                  Live
                                  {dbStorage.syncedTier
                                    ? ` · ${dbStorage.syncedTier}`
                                    : ""}
                                </span>
                              </span>
                            ) : isAtlasSyncDisabled ? (
                              <span
                                title="MongoDB Atlas Live Sync is OFF — using local/manual capacity limit"
                                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-extrabold text-slate-600"
                              >
                                <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
                                <span>Local · Manual</span>
                              </span>
                            ) : null}
                            <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-[11px] font-bold text-green-900">
                              Free:{" "}
                              {formatStorageBytes(dbStorage.remainingBytes)}
                            </span>
                          </div>
                          {onRefreshStorage && (
                            <button
                              type="button"
                              className="rounded-md border border-[#d9d2d0] bg-white px-2.5 py-1 text-[11px] font-bold text-dhs-dark hover:bg-gray-50"
                              disabled={refreshingStorage}
                              onClick={async () => {
                                if (!onRefreshStorage || refreshingStorage)
                                  return;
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
                                {refreshingStorage && (
                                  <Spinner className="h-3 w-3" />
                                )}
                                <span>
                                  {refreshingStorage
                                    ? "Checking..."
                                    : "↻ Check Storage"}
                                </span>
                              </span>
                            </button>
                          )}
                        </div>

                        <div className="relative mt-2 h-2.5 w-full overflow-hidden rounded-full bg-gray-200">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                            style={{ width: `${barWidth}%` }}
                          />
                          <div
                            title={`Alert & Delivery Lock Threshold: ${alertThreshold}%`}
                            className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-slate-900/75"
                            style={{
                              left: `${Math.min(99, Math.max(1, alertThreshold))}%`,
                            }}
                          />
                        </div>

                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#555]">
                          <span>
                            {dbStorage.dbName || "DHS_Project"}:{" "}
                            <b>{formatStorageBytes(dbStorage.dataSizeBytes)}</b>{" "}
                            data +{" "}
                            <b>
                              {formatStorageBytes(dbStorage.indexSizeBytes)}
                            </b>{" "}
                            indexes
                            {dbStorage.avgRecordBytes > 0
                              ? ` · Avg ~${formatStorageBytes(dbStorage.avgRecordBytes)} / sheet`
                              : ""}
                          </span>
                          <span className="font-semibold text-dhs-dark">
                            Est. capacity left: ~
                            {Number(
                              dbStorage.estimatedRemainingRecords || 0,
                            ).toLocaleString("en-IN")}{" "}
                            more sheets
                          </span>
                        </div>

                        {dbStorage.otherDbsUsedBytes > 0 && (
                          <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-950">
                            <b>
                              Extra DBs detected (
                              {formatStorageBytes(dbStorage.otherDbsUsedBytes)}
                              ):
                            </b>{" "}
                            {(dbStorage.otherDbNames || []).join(", ")} &mdash;
                            Drop unused sample databases in{" "}
                            {isAtlasSyncDisabled
                              ? "MongoDB Compass / shell"
                              : "Atlas / Compass"}{" "}
                            to reclaim full {dbStorage.limitMb || 512} MB.
                          </div>
                        )}

                        {(isWarn || isDanger) && (
                          <div
                            className={`mt-2 rounded-lg px-3 py-1.5 text-[11px] font-bold ${
                              isDanger
                                ? "bg-red-100 text-red-900"
                                : "bg-amber-100 text-amber-900"
                            }`}
                          >
                            {isDanger
                              ? `⚠ Storage reached ${pct.toFixed(2)}% (limit threshold: ${alertThreshold}%). ${dbStorage.warningMessage || "Export Excel (.xlsx) and delete old VMs to unlock new deliveries."}`
                              : `⚠ Storage approaching alert threshold (${pct.toFixed(2)}% of ${alertThreshold}% limit). Export Excel (.xlsx) backup and clear old records soon.`}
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
                    {dbStorage?.localExcelEnabled !== false && (excelFileName
                      ? onSyncExcel && (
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
                              <span>
                                {syncingExcel ? "Syncing..." : "✓ Sync Excel"}
                              </span>
                            </span>
                          </button>
                        )
                      : onLinkExcel && (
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
                    {googleSheetConfig?.enabled && googleSheetConfig?.configured && onSyncGoogleSheetNow && (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={syncingGs}
                          title={`Centralized Google Sheet (Tab: ${googleSheetConfig.tabName || "VM Delivery Records"})`}
                          className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-60"
                          onClick={async () => {
                            if (syncingGs) return;
                            const startedAt = Date.now();
                            setSyncingGs(true);
                            try {
                              await waitMinLoader(startedAt, 600);
                              await onSyncGoogleSheetNow();
                            } finally {
                              setSyncingGs(false);
                            }
                          }}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            {syncingGs && <Spinner className="h-3 w-3" />}
                            <span>{syncingGs ? "Syncing..." : "✓ Sync Google Sheet"}</span>
                          </span>
                        </button>
                        {googleSheetConfig.sheetUrl && (
                          <a
                            href={googleSheetConfig.sheetUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Open Centralized Google Sheet"
                            className="rounded-lg border border-emerald-200 bg-white px-2.5 py-2 text-xs font-extrabold text-emerald-800 hover:bg-emerald-50"
                          >
                            ↗
                          </a>
                        )}
                      </div>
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
                        {(refreshingDb || loadingRecords) && (
                          <Spinner className="h-3 w-3" />
                        )}
                        <span>
                          {refreshingDb || loadingRecords
                            ? "Refreshing..."
                            : "Refresh"}
                        </span>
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
                                (v) =>
                                  v?.status === "DELIVERED" ||
                                  (!v?.status && r.status === "DELIVERED"),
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
                        <span>
                          {exportingExcel
                            ? "Exporting..."
                            : "Export Excel (.xlsx)"}
                        </span>
                      </span>
                    </button>
                    {effectiveCanDeleteAll && (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-700 transition hover:bg-red-100 disabled:opacity-50"
                        disabled={records.length === 0 || deletingAll}
                        onClick={() => setDeleteAllModalOpen(true)}
                      >
                        {deletingAll && (
                          <Spinner className="h-3.5 w-3.5 text-red-600" />
                        )}
                        <span>
                          {deletingAll ? "Deleting..." : "Delete All"}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Records List (Clean Rounded Cards Inside Parent Container — Random Colors for Multi-VM Customers) */}
                {(loadingRecords || refreshingDb) &&
                filteredRows.length === 0 ? (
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
                  <div className="space-y-3">
                    {/* Top Pagination, Multi-Select & Rows-Per-Page Bar (Available to Everyone — Ready for 100,000+ VMs) */}
                    <div
                      ref={vmListSectionRef}
                      className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 shadow-2xs"
                    >
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <label
                          className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-[11.5px] font-bold transition ${
                            deletablePageRows.length === 0
                              ? "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400"
                              : allPageSelected
                                ? "cursor-pointer border-dhs-red/40 bg-rose-50 text-dhs-red"
                                : "cursor-pointer border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100"
                          }`}
                          title={
                            deletablePageRows.length === 0
                              ? "No deletable VMs on this page"
                              : "Select or deselect all deletable VMs on this page"
                          }
                        >
                          <input
                            type="checkbox"
                            disabled={deletablePageRows.length === 0}
                            checked={allPageSelected}
                            onChange={toggleSelectCurrentPage}
                            className="h-3.5 w-3.5 cursor-pointer accent-dhs-red disabled:cursor-not-allowed"
                          />
                          <span>Select Page ({deletablePageRows.length})</span>
                        </label>
                        <span className="hidden h-4 w-px bg-slate-200 sm:inline-block" />
                        <span className="font-bold text-slate-500">
                          Show VMs per page:
                        </span>
                        <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                          {PAGE_SIZE_OPTIONS.map((sz) => (
                            <button
                              key={sz}
                              type="button"
                              onClick={() => setPageSize(sz)}
                              className={`rounded-md px-2.5 py-1 text-[11px] font-extrabold tabular-nums transition ${
                                pageSize === sz
                                  ? "bg-slate-900 text-white shadow-2xs"
                                  : "text-slate-600 hover:bg-white hover:text-slate-900"
                              }`}
                            >
                              {sz}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11.5px] font-semibold text-slate-600 tabular-nums">
                        <span>
                          Showing{" "}
                          <b className="text-slate-900">
                            {(pageStartIdx + 1).toLocaleString()}–
                            {pageEndIdx.toLocaleString()}
                          </b>{" "}
                          of{" "}
                          <b className="text-slate-900">
                            {filteredRows.length.toLocaleString()}
                          </b>{" "}
                          VM
                          {filteredRows.length === 1 ? "" : "s"}
                        </span>
                        <span className="text-slate-300">&bull;</span>
                        <span>
                          Page{" "}
                          <b className="text-slate-900">
                            {safePage.toLocaleString()}
                          </b>{" "}
                          /{" "}
                          <b className="text-slate-900">
                            {totalPages.toLocaleString()}
                          </b>
                        </span>
                      </div>
                    </div>

                    {/* Contextual Bulk Selection Action Bar (Appears when 1+ VMs are checked) */}
                    {selectedRows.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-800 bg-gradient-to-r from-[#121520] via-[#1c2030] to-[#121520] px-4 py-2.5 text-white shadow-md">
                        <div className="flex flex-wrap items-center gap-2.5 text-xs">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-dhs-red px-2.5 py-0.5 text-[11px] font-black text-white shadow-2xs tabular-nums">
                            {selectedRows.length.toLocaleString()} VM
                            {selectedRows.length === 1 ? "" : "s"} selected
                          </span>
                          {deletableFilteredRows.length >
                            selectedRows.length && (
                            <button
                              type="button"
                              onClick={selectAllFilteredDeletable}
                              className="rounded-lg border border-white/15 bg-white/[0.08] px-2.5 py-1 text-[11px] font-bold text-amber-200 transition hover:bg-white/15"
                            >
                              Select all{" "}
                              {deletableFilteredRows.length.toLocaleString()}{" "}
                              filtered
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={clearSelectedVms}
                            className="rounded-lg px-2 py-1 text-[11px] font-bold text-slate-300 transition hover:bg-white/10 hover:text-white"
                          >
                            Clear
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={exportingSelectedExcel || bulkDeleting}
                            onClick={async () => {
                              if (
                                exportingSelectedExcel ||
                                selectedRows.length === 0
                              )
                                return;
                              const startedAt = Date.now();
                              setExportingSelectedExcel(true);
                              try {
                                const exportPayload =
                                  buildSelectedExportRecords(selectedRows);
                                const stamp = new Date()
                                  .toISOString()
                                  .slice(0, 10);
                                await waitMinLoader(startedAt, 550);
                                await exportRecordsToExcel(
                                  exportPayload,
                                  `DHS-Selected-VMs-${selectedRows.length}-${stamp}.xlsx`,
                                );
                              } finally {
                                setExportingSelectedExcel(false);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-3 py-1.5 text-[11.5px] font-extrabold text-emerald-100 transition hover:bg-emerald-600 hover:text-white disabled:opacity-50"
                          >
                            {exportingSelectedExcel && (
                              <Spinner className="h-3 w-3" />
                            )}
                            <span>
                              {exportingSelectedExcel
                                ? "Exporting..."
                                : "Export Selected (.xlsx)"}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={bulkDeleting}
                            onClick={() => setBulkDeleteModalOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-dhs-red px-3.5 py-1.5 text-[11.5px] font-extrabold text-white shadow-sm transition hover:bg-dhs-redHover disabled:opacity-50"
                          >
                            {bulkDeleting && <Spinner className="h-3 w-3" />}
                            <span>
                              {bulkDeleting
                                ? "Deleting..."
                                : `Delete Selected (${selectedRows.length.toLocaleString()})`}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="rounded-2xl border border-slate-200/90 bg-[#eef0f4] p-2.5 shadow-inner sm:p-3.5">
                      <div className="space-y-3">
                        {(() => {
                          // Group ONLY current page rows by record ID so rendering stays instant even at 100,000+ VMs
                          const groupedMap = new Map();
                          paginatedRows.forEach((item) => {
                            const key = item.rec.id;
                            if (!groupedMap.has(key)) {
                              groupedMap.set(key, {
                                rec: item.rec,
                                vmCount: item.vmCount,
                                items: [],
                              });
                            }
                            groupedMap.get(key).items.push(item);
                          });

                          const renderSpecsPills = (specs, compact = false) => {
                            const cpuVal = specs?.cpu || "—";
                            const ramVal = specs?.ram || "—";
                            const storVal = specs?.storage || "—";
                            return (
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  title={`CPU: ${cpuVal}`}
                                  className={`inline-flex items-center gap-1 rounded-md border border-indigo-200/80 sm:min-w-[114px] bg-indigo-50/75 font-bold text-indigo-900 tabular-nums ${
                                    compact
                                      ? "px-1.5 py-0.5 text-[10.5px]"
                                      : "px-2 py-0.5 text-[11px]"
                                  }`}
                                >
                                  <svg
                                    className="h-3 w-3 shrink-0 text-indigo-500"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.1"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    aria-hidden="true"
                                  >
                                    <rect
                                      x="4"
                                      y="4"
                                      width="16"
                                      height="16"
                                      rx="2"
                                    />
                                    <rect x="9" y="9" width="6" height="6" />
                                    <path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3" />
                                  </svg>
                                  <span className="font-semibold text-indigo-600/85">
                                    CPU
                                  </span>
                                  <span>{cpuVal}</span>
                                </span>
                                <span
                                  title={`RAM: ${ramVal}`}
                                  className={`inline-flex items-center gap-1 rounded-md border border-teal-200/80 sm:min-w-[100px] bg-teal-50/75 font-bold text-teal-900 tabular-nums ${
                                    compact
                                      ? "px-1.5 py-0.5 text-[10.5px]"
                                      : "px-2 py-0.5 text-[11px]"
                                  }`}
                                >
                                  <svg
                                    className="h-3 w-3 shrink-0 text-teal-600"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.1"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    aria-hidden="true"
                                  >
                                    <rect
                                      x="2"
                                      y="6"
                                      width="20"
                                      height="12"
                                      rx="2"
                                    />
                                    <path d="M6 12h.01M10 12h.01M14 12h.01M18 12h.01" />
                                  </svg>
                                  <span className="font-semibold text-teal-600/90">
                                    RAM
                                  </span>
                                  <span>{ramVal}</span>
                                </span>
                                <span
                                  title={`Storage: ${storVal}`}
                                  className={`inline-flex items-center gap-1 rounded-md border border-amber-200/90 bg-amber-50/80 font-bold text-amber-950 tabular-nums ${
                                    compact
                                      ? "px-1.5 py-0.5 text-[10.5px]"
                                      : "px-2 py-0.5 text-[11px]"
                                  }`}
                                >
                                  <svg
                                    className="h-3 w-3 shrink-0 text-amber-600"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.1"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    aria-hidden="true"
                                  >
                                    <ellipse cx="12" cy="5" rx="9" ry="3" />
                                    <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
                                    <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
                                  </svg>
                                  <span className="font-semibold text-amber-700/90">
                                    Storage
                                  </span>
                                  <span>{storVal}</span>
                                </span>
                              </div>
                            );
                          };

                          const renderStatusControl = ({
                            rec,
                            vm,
                            vmIdx,
                            rowStatus,
                          }) => {
                            const isStatusLocked = !isSuperUser;
                            return isStatusLocked ? (
                              <button
                                type="button"
                                title="Status is locked for normal users. Download PDF/Image to mark Delivered, or click to authorize as Super Admin."
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-bold transition ${getStatusBadgeClasses(
                                  rowStatus,
                                )}`}
                                onClick={() => {
                                  setSuperUserInput("");
                                  setSuperPassInput("");
                                  setSuperTargetStatus(rowStatus);
                                  setSuperErr("");
                                  setSuperUnlockRow({
                                    rec,
                                    vm,
                                    vmIdx,
                                    rowStatus,
                                  });
                                }}
                              >
                                <span>🔒</span>
                                <span>{getStatusLabel(rowStatus)}</span>
                              </button>
                            ) : (
                              <StatusDropdown
                                value={rowStatus}
                                onChange={(nextVal) => {
                                  if (
                                    nextVal === "DELIVERED" &&
                                    rowStatus !== "DELIVERED" &&
                                    isStorageFull
                                  ) {
                                    if (scrollBodyRef.current) {
                                      scrollBodyRef.current.scrollTo({
                                        top: 0,
                                        behavior: "smooth",
                                      });
                                    }
                                    return;
                                  }
                                  onStatusChange(rec.id, nextVal, vmIdx, null);
                                }}
                              />
                            );
                          };

                          const renderActionButtons = ({
                            rec,
                            vm,
                            vmIdx,
                            vmCount,
                          }) => (
                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                title="Open this VM in the delivery sheet"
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

                              {onExportRecord &&
                                (() => {
                                  const rowIsDelivered =
                                    String(
                                      vm?.status || rec?.status || "",
                                    ).toUpperCase() === "DELIVERED";
                                  const deliveryBlocked =
                                    isStorageFull && !rowIsDelivered;
                                  return (
                                    <button
                                      type="button"
                                      disabled={exporting}
                                      title={
                                        deliveryBlocked
                                          ? "Delivery locked: DB storage is full. Export & delete VMs first."
                                          : undefined
                                      }
                                      className={`rounded-lg px-3 py-1.5 text-[11px] font-bold shadow-2xs transition disabled:opacity-50 ${
                                        deliveryBlocked
                                          ? "cursor-not-allowed border border-red-300 bg-red-100 text-red-700 hover:bg-red-200/80"
                                          : "bg-dhs-red text-white hover:bg-dhs-redHover"
                                      }`}
                                      onClick={() => {
                                        if (deliveryBlocked) {
                                          if (scrollBodyRef.current) {
                                            scrollBodyRef.current.scrollTo({
                                              top: 0,
                                              behavior: "smooth",
                                            });
                                          }
                                          return;
                                        }
                                        const errs = validateReport(
                                          rec,
                                          records,
                                          { strict: true },
                                        );
                                        const missingKeys = Object.keys(
                                          errs || {},
                                        );
                                        if (missingKeys.length > 0) {
                                          setIncompleteModal({
                                            rec,
                                            vm,
                                            missingLabels: missingKeys.map(
                                              formatMissingFieldLabel,
                                            ),
                                          });
                                          return;
                                        }
                                        setRowExportScope("single");
                                        setExportModalRow({
                                          rec,
                                          vm,
                                          vmIdx,
                                          vmCount,
                                        });
                                      }}
                                    >
                                      {exporting
                                        ? "..."
                                        : deliveryBlocked
                                          ? "🔒 Locked"
                                          : "Download"}
                                    </button>
                                  );
                                })()}

                              {(effectiveCanDeleteAll ||
                                String(
                                  vm?.status || rec?.status || "",
                                ).toUpperCase() !== "DELIVERED") && (
                                <button
                                  type="button"
                                  className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-bold text-red-700 transition hover:border-red-300 hover:bg-red-100"
                                  onClick={() =>
                                    setSubConfirm({
                                      title:
                                        vmCount > 1
                                          ? "Delete VM From Record"
                                          : "Delete Record",
                                      message:
                                        vmCount > 1
                                          ? `Remove VM ${vm.publicIp || `#${vmIdx + 1}`} from record ${rec.id} (${rec.customer?.name || "Customer"})? Other VMs in this sheet will stay saved.`
                                          : `Permanently delete ${rec.id} (${rec.customer?.name || "Customer"})? This cannot be undone.`,
                                      confirmLabel:
                                        vmCount > 1
                                          ? "Yes, Delete VM"
                                          : "Yes, Delete",
                                      danger: true,
                                      onConfirm: () =>
                                        onDeleteRecord(rec.id, vmIdx),
                                    })
                                  }
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                          );

                          const SINGLE_VM_PALETTE = {
                            card: "border-slate-300/85 bg-slate-50/90 hover:border-slate-400/75",
                            headerBorder: "border-slate-200/90",
                            badge: "bg-slate-800 text-white",
                            vmChip:
                              "bg-slate-100 text-slate-800 border-slate-200/90",
                            dot: "bg-slate-500",
                          };

                          return Array.from(groupedMap.values()).map(
                            ({ rec, vmCount, items }) => {
                              const isMulti = vmCount > 1;
                              const accountMgr =
                                rec.customer?.accountManager === "Other"
                                  ? rec.customer?.accountManagerOther || "—"
                                  : rec.customer?.accountManager ||
                                    rec.salesSubmittedBy ||
                                    "—";
                              const dhsRep =
                                rec.acceptance?.representativeName ||
                                rec.dhsRepresentative ||
                                "—";
                              const palette = isMulti
                                ? getGroupPalette(rec.id)
                                : SINGLE_VM_PALETTE;
                              const singleRowSelected =
                                !isMulti &&
                                items[0] &&
                                isRowDeletable(items[0]) &&
                                selectedVmKeys.has(items[0].rowKey);

                              return (
                                <div
                                  key={`grp_${rec.id}`}
                                  className={`rounded-2xl border-2 p-2.5 shadow-xs transition sm:p-3 ${
                                    singleRowSelected
                                      ? "border-dhs-red/70 bg-rose-50/45 ring-2 ring-dhs-red/20"
                                      : palette.card
                                  } ${
                                    rec.id === activeId && !singleRowSelected
                                      ? "ring-2 ring-dhs-red/30"
                                      : ""
                                  }`}
                                >
                                  {/* Unified Customer Group Header (Identical for Single-VM & Multi-VM) */}
                                  <div
                                    className={`mb-2 grid grid-cols-3 items-center gap-x-2.5 gap-y-2 border-b pb-2 md:grid-cols-[minmax(0,1.75fr)_minmax(130px,1fr)_minmax(125px,0.95fr)_minmax(120px,0.9fr)] md:gap-x-3 md:gap-y-1.5 ${palette.headerBorder}`}
                                  >
                                    <div className="col-span-3 flex min-w-0 flex-wrap items-center gap-2 md:col-span-1">
                                      <span
                                        className={`inline-flex min-w-[54px] shrink-0 items-center justify-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold tabular-nums shadow-2xs ${palette.badge}`}
                                      >
                                        <span>
                                          {vmCount === 1
                                            ? "1 VM"
                                            : `${vmCount} VMs`}
                                        </span>
                                      </span>
                                      <span className="shrink-0 text-xs font-extrabold text-slate-900">
                                        {rec.id}
                                      </span>
                                      <span className="text-slate-300">|</span>
                                      <div className="min-w-0 flex-1">
                                        <div className="truncate text-[13px] font-extrabold text-slate-900">
                                          {rec.customer?.name || "—"}
                                        </div>
                                        {rec.customer?.email && (
                                          <div className="truncate text-[11px] font-medium text-slate-600">
                                            {rec.customer.email}
                                          </div>
                                        )}
                                      </div>
                                    </div>

                                    <div className="min-w-0">
                                      <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                                        Account Manager
                                      </div>
                                      <div className="truncate text-xs font-bold text-slate-800">
                                        {accountMgr}
                                      </div>
                                    </div>

                                    <div className="min-w-0">
                                      <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                                        Ticket ID
                                      </div>
                                      <div className="truncate text-xs font-bold text-slate-800">
                                        {rec.customer?.ticketId || "—"}
                                      </div>
                                    </div>

                                    <div className="min-w-0">
                                      <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                                        DHS Rep
                                      </div>
                                      <div className="truncate text-xs font-bold text-slate-800">
                                        {dhsRep}
                                      </div>
                                    </div>
                                  </div>

                                  {/* Unified VM Sub-Cards (Identical Clean Layout for Single-VM & Multi-VM) */}
                                  <div className="space-y-2">
                                    {items.map((row) => {
                                      const { rowKey, vm, vmIdx } = row;
                                      const rowDeletable = isRowDeletable(row);
                                      const rowSelected =
                                        rowDeletable &&
                                        selectedVmKeys.has(rowKey);
                                      const tsLabel = vm.deliveredAt
                                        ? "Delivered"
                                        : "Updated";
                                      const tsValue = vm.deliveredAt
                                        ? new Date(
                                            vm.deliveredAt,
                                          ).toLocaleString()
                                        : rec.updatedAt
                                          ? new Date(
                                              rec.updatedAt,
                                            ).toLocaleString()
                                          : "—";

                                      return (
                                        <div
                                          key={rowKey}
                                          className={`rounded-xl border px-3 py-2 shadow-2xs transition hover:shadow-xs ${
                                            rowSelected
                                              ? "border-dhs-red/65 bg-rose-50/75 ring-1 ring-dhs-red/20"
                                              : isMulti
                                                ? "border-white/90 bg-white/95 hover:bg-white"
                                                : "border-slate-200/90 bg-white hover:border-slate-300"
                                          }`}
                                        >
                                          {/* Top Row: 2-Col Mobile -> 3-Col iPad Portrait -> Fixed-Edge 6-Col Desktop/iPad Landscape */}
                                          <div className="grid grid-cols-2 items-start gap-x-3 gap-y-2.5 md:grid-cols-3 lg:grid-cols-[124px_minmax(112px,0.9fr)_minmax(116px,0.95fr)_minmax(135px,1.3fr)_minmax(110px,0.95fr)_188px] lg:gap-y-2">
                                            {/* Col 1: Checkbox + Fixed-Width VM Badge */}
                                            <div className="flex h-7 shrink-0 items-center gap-2 self-end lg:mt-[18px] lg:self-auto">
                                              <label
                                                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition ${
                                                  !rowDeletable
                                                    ? "cursor-not-allowed border-slate-200 bg-slate-100 opacity-50"
                                                    : rowSelected
                                                      ? "cursor-pointer border-dhs-red/50 bg-rose-100"
                                                      : "cursor-pointer border-slate-200 bg-slate-50 hover:border-slate-300"
                                                }`}
                                                title={
                                                  rowDeletable
                                                    ? rowSelected
                                                      ? "Deselect VM"
                                                      : "Select VM for bulk export or delete"
                                                    : "Full Delete permission required to select Delivered VMs"
                                                }
                                              >
                                                <input
                                                  type="checkbox"
                                                  disabled={!rowDeletable}
                                                  checked={rowSelected}
                                                  onChange={() =>
                                                    rowDeletable &&
                                                    toggleSelectRow(rowKey)
                                                  }
                                                  className="h-3.5 w-3.5 cursor-pointer accent-dhs-red disabled:cursor-not-allowed"
                                                />
                                              </label>
                                              <span
                                                className={`inline-flex h-7 w-[92px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-2 text-[11px] font-extrabold tabular-nums ${palette.vmChip}`}
                                              >
                                                <span
                                                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${palette.dot}`}
                                                />
                                                <span>
                                                  {isMulti
                                                    ? `VM ${vmIdx + 1} of ${vmCount}`
                                                    : "VM 1 of 1"}
                                                </span>
                                              </span>
                                            </div>

                                            {/* Col 2: Status */}
                                            <div className="min-w-0">
                                              <div className="mb-1 flex h-3.5 items-center text-[9.5px] font-bold uppercase leading-none tracking-wider text-slate-400">
                                                Status
                                              </div>
                                              <div className="flex h-7 items-center">
                                                {renderStatusControl(row)}
                                              </div>
                                            </div>

                                            {/* Col 3: Public IP */}
                                            <div className="min-w-0">
                                              <div className="mb-1 flex h-3.5 items-center text-[9.5px] font-bold uppercase leading-none tracking-wider text-slate-400">
                                                Public IP
                                              </div>
                                              <div className="flex h-7 items-center">
                                                <code className="inline-flex h-6 items-center rounded-md bg-slate-100 px-2 text-[11px] font-bold text-slate-800 tabular-nums">
                                                  {vm.publicIp || "No IP"}
                                                </code>
                                              </div>
                                            </div>

                                            {/* Col 4: Operating System / Windows Version */}
                                            <div className="min-w-0">
                                              <div className="mb-1 flex h-3.5 items-center text-[9.5px] font-bold uppercase leading-none tracking-wider text-slate-400">
                                                Operating System
                                              </div>
                                              <div className="flex h-7 items-center">
                                                <div
                                                  className="truncate text-xs font-bold text-slate-800"
                                                  title={
                                                    row.specs?.os || undefined
                                                  }
                                                >
                                                  {row.specs?.os || "—"}
                                                </div>
                                              </div>
                                            </div>

                                            {/* Col 5: Private IP */}
                                            <div className="min-w-0">
                                              <div className="mb-1 flex h-3.5 items-center text-[9.5px] font-bold uppercase leading-none tracking-wider text-slate-400">
                                                Private IP
                                              </div>
                                              <div className="flex h-7 items-center">
                                                <code className="inline-flex h-6 items-center rounded-md bg-slate-100 px-2 text-[11px] font-bold text-slate-800 tabular-nums">
                                                  {vm.privateIp || "—"}
                                                </code>
                                              </div>
                                            </div>

                                            {/* Col 6: Action Buttons */}
                                            <div className="col-span-2 flex h-7 items-center justify-end md:col-span-1 md:self-end lg:mt-[18px] lg:self-auto">
                                              {renderActionButtons(row)}
                                            </div>
                                          </div>

                                          {/* Bottom Strip: Hardware Specs Aligned Under VM Badge (sm+) + Delivered/Updated Timestamp on Right */}
                                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 sm:mt-1.5 sm:pt-1.5 sm:pl-8">
                                            {renderSpecsPills(row.specs, false)}

                                            <div className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-slate-200/80 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 tabular-nums">
                                              <svg
                                                className="h-3 w-3 shrink-0 text-slate-400"
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                stroke="currentColor"
                                                strokeWidth="2.1"
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                aria-hidden="true"
                                              >
                                                <circle cx="12" cy="12" r="9" />
                                                <path d="M12 7v5l3 2" />
                                              </svg>
                                              <span className="text-slate-400">
                                                {tsLabel}:
                                              </span>
                                              <span className="text-slate-700">
                                                {tsValue}
                                              </span>
                                            </div>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            },
                          );
                        })()}
                      </div>
                    </div>

                    {/* Bottom Full Pagination Bar (First / Prev / Page Numbers / Next / Last / Jump to Page) */}
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white px-4 py-2.5 shadow-2xs">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums">
                        <span>
                          Showing{" "}
                          <b className="text-slate-900">
                            {(pageStartIdx + 1).toLocaleString()}–
                            {pageEndIdx.toLocaleString()}
                          </b>{" "}
                          of{" "}
                          <b className="text-slate-900">
                            {filteredRows.length.toLocaleString()}
                          </b>{" "}
                          VM
                          {filteredRows.length === 1 ? "" : "s"}
                        </span>
                        <span className="hidden text-slate-300 sm:inline">
                          |
                        </span>
                        <div className="hidden items-center gap-1 sm:inline-flex">
                          <span className="text-[11px] font-semibold text-slate-500">
                            Per page:
                          </span>
                          {PAGE_SIZE_OPTIONS.map((sz) => (
                            <button
                              key={`btm_${sz}`}
                              type="button"
                              onClick={() => setPageSize(sz)}
                              className={`rounded-md px-2 py-0.5 text-[11px] font-extrabold transition ${
                                pageSize === sz
                                  ? "bg-slate-900 text-white"
                                  : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                              }`}
                            >
                              {sz}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={safePage <= 1}
                          onClick={() => goToPage(1)}
                          title="First page"
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          « First
                        </button>
                        <button
                          type="button"
                          disabled={safePage <= 1}
                          onClick={() => goToPage(safePage - 1)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          ‹ Prev
                        </button>

                        <div className="flex items-center gap-1">
                          {getVisiblePageNumbers(safePage, totalPages).map(
                            (item) =>
                              typeof item === "string" ? (
                                <span
                                  key={item}
                                  className="px-1 text-xs font-bold text-slate-400 select-none"
                                >
                                  …
                                </span>
                              ) : (
                                <button
                                  key={item}
                                  type="button"
                                  onClick={() => goToPage(item)}
                                  className={`min-w-[28px] rounded-lg px-2 py-1 text-[11px] font-extrabold tabular-nums transition ${
                                    item === safePage
                                      ? "bg-dhs-red text-white shadow-2xs"
                                      : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                                  }`}
                                >
                                  {item.toLocaleString()}
                                </button>
                              ),
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={safePage >= totalPages}
                          onClick={() => goToPage(safePage + 1)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Next ›
                        </button>
                        <button
                          type="button"
                          disabled={safePage >= totalPages}
                          onClick={() => goToPage(totalPages)}
                          title="Last page"
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Last »
                        </button>

                        {totalPages > 5 && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (jumpPageInput.trim()) goToPage(jumpPageInput);
                            }}
                            className="ml-1 inline-flex items-center gap-1"
                          >
                            <input
                              type="number"
                              min={1}
                              max={totalPages}
                              placeholder="Page #"
                              value={jumpPageInput}
                              onChange={(e) => setJumpPageInput(e.target.value)}
                              className="w-16 rounded-lg border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-800 outline-none focus:border-dhs-red focus:bg-white"
                            />
                            <button
                              type="submit"
                              className="rounded-lg bg-slate-900 px-2 py-1 text-[11px] font-bold text-white hover:bg-black"
                            >
                              Go
                            </button>
                          </form>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Modal Footer */}
          <div className="flex flex-none flex-wrap items-center justify-between gap-2 border-t border-dhs-border bg-dhs-label px-3.5 py-2.5 sm:px-5 sm:py-3">
            <span className="text-[11px] font-semibold text-[#6b6b6b] tabular-nums">
              {filteredRows.length > 0
                ? `Showing ${(pageStartIdx + 1).toLocaleString()}–${pageEndIdx.toLocaleString()} of ${filteredRows.length.toLocaleString()} filtered`
                : "Showing 0"}{" "}
              · Total {totalVms.toLocaleString()} VM{totalVms === 1 ? "" : "s"}{" "}
              ({records.length.toLocaleString()} sheet
              {records.length === 1 ? "" : "s"})
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {isStorageFull &&
                !isSuperUser &&
                deletableFilteredRows.length === 0 &&
                onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    title="Sign out so a Super Admin can clear Delivered VMs or adjust storage limits"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                  >
                    Sign Out
                  </button>
                )}
              <button
                type="button"
                title="Close Admin Panel"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d9d2d0] bg-white px-4 py-1.5 text-xs font-bold text-dhs-dark transition hover:bg-gray-50"
                onClick={() => {
                  guardStorageExit(onClose, {
                    label: "close Admin Panel",
                    isCloseAction: true,
                  });
                }}
              >
                <span>Close</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* === Unsaved Storage Settings Warning Dialog === */}
      {unsavedStorageNav && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dhsUnsavedStorageTitle"
          className="dhs-backdrop-anim nocap fixed inset-0 z-[10068] flex items-center justify-center bg-black/70 p-3 backdrop-blur-[2px]"
          onClick={() => {
            if (!savingStorageCfg) setUnsavedStorageNav(null);
          }}
        >
          <div
            className="dhs-modal-anim flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b-[3px] border-amber-500 bg-gradient-to-r from-[#141722] via-[#261f12] to-[#141722] px-5 py-4 text-white">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/40">
                  <svg
                    className="h-5 w-5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z" />
                    <polyline points="17 21 17 13 7 13 7 21" />
                    <polyline points="7 3 7 8 15 8" />
                  </svg>
                </span>
                <div>
                  <h3
                    id="dhsUnsavedStorageTitle"
                    className="m-0 text-[15px] font-extrabold tracking-tight text-white"
                  >
                    Save Storage Settings?
                  </h3>
                  <p className="mt-0.5 mb-0 text-[11px] text-amber-200/90">
                    You have unsaved changes before you{" "}
                    {unsavedStorageNav.label || "leave"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close"
                disabled={savingStorageCfg}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-dhs-red disabled:opacity-40"
                onClick={() => setUnsavedStorageNav(null)}
              >
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-3 p-4 sm:p-5 text-xs leading-relaxed text-[#2e2e2e]">
              <p className="m-0 text-[12.5px] font-medium text-slate-700">
                You modified the{" "}
                <b>Database Storage Alert &amp; Delivery Lock</b> settings but
                haven&apos;t saved them yet. Do you want to save your changes
                before leaving?
              </p>

              <div className="rounded-xl border border-slate-200 bg-[#f8f9fb] p-3 text-[11.5px] space-y-1.5 tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-500">
                    Storage Capacity Limit:
                  </span>
                  <span className="font-extrabold text-slate-900">
                    {hasValidPreviewLimit
                      ? `${parsedPreviewLimitMb} MB`
                      : "Invalid value"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-500">
                    Alert Threshold:
                  </span>
                  <span className="font-extrabold text-rose-700">
                    {previewThresholdPct}% (
                    {formatStorageBytes(previewAlertBytes)})
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-dhs-border bg-dhs-label px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                disabled={savingStorageCfg}
                className="rounded-lg border border-[#d9d2d0] bg-white px-3.5 py-2 text-xs font-bold text-dhs-dark transition hover:bg-gray-50 disabled:opacity-50"
                onClick={() => setUnsavedStorageNav(null)}
              >
                Stay Here
              </button>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <button
                  type="button"
                  disabled={savingStorageCfg}
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-extrabold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                  onClick={() => {
                    const nav = unsavedStorageNav;
                    resetStorageCfgInputs();
                    setUnsavedStorageNav(null);

                    if (typeof nav?.proceed === "function") nav.proceed();
                  }}
                >
                  Discard &amp; Leave
                </button>
                <button
                  type="button"
                  disabled={savingStorageCfg || !hasValidPreviewLimit}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm transition hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50"
                  onClick={async () => {
                    const nav = unsavedStorageNav;
                    const res = await saveStorageCfgNow();
                    if (!res?.ok) return;
                    setUnsavedStorageNav(null);

                    if (typeof nav?.proceed === "function") nav.proceed();
                  }}
                >
                  {savingStorageCfg && (
                    <Spinner className="h-3.5 w-3.5 text-white" />
                  )}
                  <span>
                    {savingStorageCfg
                      ? "Saving..."
                      : "Save Settings & Continue"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* === Delete Selected VMs Confirmation Modal (With Optional Excel .xlsx Export Backup) === */}
      {bulkDeleteModalOpen && selectedRows.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dhsBulkDeleteTitle"
          className="dhs-backdrop-anim nocap fixed inset-0 z-[10066] flex items-center justify-center bg-black/70 p-3 backdrop-blur-[2px]"
          onClick={() => {
            if (!bulkDeleting) setBulkDeleteModalOpen(false);
          }}
        >
          <div
            className="dhs-modal-anim flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b-[3px] border-dhs-red bg-gradient-to-r from-[#161822] via-[#2b1417] to-[#161822] px-5 py-4 text-white">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/20 text-rose-300 ring-1 ring-rose-400/40">
                  <svg
                    className="h-5 w-5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6" />
                    <path d="M10 11v6M14 11v6" />
                    <path d="M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2" />
                  </svg>
                </span>
                <div>
                  <h3
                    id="dhsBulkDeleteTitle"
                    className="m-0 text-[15px] font-extrabold tracking-tight text-white"
                  >
                    Delete {selectedRows.length.toLocaleString()} Selected VM
                    {selectedRows.length === 1 ? "" : "s"}?
                  </h3>
                  <p className="mt-0.5 mb-0 text-[11px] text-rose-200/90">
                    Only the checked VM{selectedRows.length === 1 ? "" : "s"}{" "}
                    will be permanently deleted
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close"
                disabled={bulkDeleting}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-dhs-red disabled:opacity-40"
                onClick={() => setBulkDeleteModalOpen(false)}
              >
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-3.5 p-4 sm:p-5 text-xs leading-relaxed text-[#2e2e2e]">
              <div className="rounded-xl border border-rose-200 bg-rose-50/75 p-3 text-rose-950">
                You are about to permanently remove{" "}
                <b>
                  {selectedRows.length.toLocaleString()} selected VM
                  {selectedRows.length === 1 ? "" : "s"}
                </b>{" "}
                from MongoDB. Unselected VMs (including other VMs inside
                multi-VM sheets) will stay untouched.
              </div>

              <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
                {selectedRows.slice(0, 20).map((row) => (
                  <div
                    key={`sel_preview_${row.rowKey}`}
                    className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 text-[11px] shadow-2xs"
                  >
                    <div className="min-w-0 truncate">
                      <b className="text-slate-900">{row.rec.id}</b>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span className="font-semibold text-slate-700">
                        {row.rec.customer?.name || "Customer"}
                      </span>
                    </div>
                    <code className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-bold text-slate-800">
                      {row.vm?.publicIp ||
                        row.vm?.hostName ||
                        `VM #${row.vmIdx + 1}`}
                    </code>
                  </div>
                ))}
                {selectedRows.length > 20 && (
                  <div className="pt-1 text-center text-[11px] font-bold text-slate-500">
                    + {(selectedRows.length - 20).toLocaleString()} more
                    selected VM(s)
                  </div>
                )}
              </div>

              <p className="m-0 text-[11.5px] font-semibold text-slate-700">
                Want to download an Excel (<code>.xlsx</code>) backup of these
                selected VMs before deleting?
              </p>
            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-dhs-border bg-dhs-label px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                disabled={bulkDeleting}
                className="rounded-lg border border-[#d9d2d0] bg-white px-3.5 py-2 text-xs font-bold text-dhs-dark transition hover:bg-gray-50 disabled:opacity-50"
                onClick={() => setBulkDeleteModalOpen(false)}
              >
                Cancel
              </button>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <button
                  type="button"
                  disabled={bulkDeleting}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-extrabold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                  onClick={() =>
                    executeSelectedBulkDelete({ exportFirst: false })
                  }
                >
                  {bulkDeleting && bulkDeleteAction === "direct-delete" && (
                    <Spinner className="h-3.5 w-3.5 text-rose-600" />
                  )}
                  <span>
                    {bulkDeleting && bulkDeleteAction === "direct-delete"
                      ? "Deleting Selected..."
                      : "Delete Selected Only"}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={bulkDeleting}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm transition hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50"
                  onClick={() =>
                    executeSelectedBulkDelete({ exportFirst: true })
                  }
                >
                  {bulkDeleting && bulkDeleteAction === "export-delete" && (
                    <Spinner className="h-3.5 w-3.5 text-white" />
                  )}
                  <span>
                    {bulkDeleting && bulkDeleteAction === "export-delete"
                      ? "Exporting & Deleting..."
                      : "Export Excel (.xlsx) & Delete"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* === Delete All Safety Warning Dialog (Always Offers Excel .xlsx Backup Before Deleting) === */}
      {deleteAllModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dhsDeleteAllTitle"
          className="dhs-backdrop-anim nocap fixed inset-0 z-[10065] flex items-center justify-center bg-black/70 p-3 backdrop-blur-[2px]"
          onClick={() => {
            if (!deletingAll) setDeleteAllModalOpen(false);
          }}
        >
          <div
            className="dhs-modal-anim flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b-[3px] border-dhs-red bg-gradient-to-r from-[#161822] via-[#2b1417] to-[#161822] px-5 py-4 text-white">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/20 text-rose-300 ring-1 ring-rose-400/40">
                  <svg
                    className="h-5 w-5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                    <line x1="12" y1="9" x2="12" y2="13" />
                    <line x1="12" y1="17" x2="12.01" y2="17" />
                  </svg>
                </span>
                <div>
                  <h3
                    id="dhsDeleteAllTitle"
                    className="m-0 text-[15px] font-extrabold tracking-tight text-white"
                  >
                    Delete All VM Records — Export Backup First?
                  </h3>
                  <p className="mt-0.5 mb-0 text-[11px] text-rose-200/90">
                    {totalVms.toLocaleString()} VM{totalVms === 1 ? "" : "s"}{" "}
                    across {records.length.toLocaleString()} sheet
                    {records.length === 1 ? "" : "s"} will be permanently erased
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close"
                disabled={deletingAll}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-dhs-red disabled:opacity-40"
                onClick={() => setDeleteAllModalOpen(false)}
              >
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-3.5 p-4 sm:p-5 text-xs leading-relaxed text-[#2e2e2e]">
              <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-3.5 text-rose-950">
                <div className="font-extrabold text-rose-900">
                  ⚠ Permanent Data Loss Warning
                </div>
                <p className="mt-1 mb-0 leading-relaxed">
                  Please export the <b>entire VM list</b> before deleting —
                  otherwise all <b>Saved</b>, <b>VM Requested</b>, and{" "}
                  <b>Delivered</b> records will be permanently lost and cannot
                  be recovered.
                </p>
              </div>

              <div className="rounded-xl border border-emerald-200/90 bg-emerald-50/70 p-3.5 text-emerald-950">
                <div className="flex items-center gap-1.5 font-extrabold text-emerald-900">
                  <span>
                    Recommended: Export Complete Excel Workbook (.xlsx)
                  </span>
                </div>
                <p className="mt-1 mb-0 text-[11.5px] leading-relaxed text-emerald-900/90">
                  Choosing <b>Yes, Export Excel (.xlsx) &amp; Delete All</b>{" "}
                  will first download the complete VM list as a genuine
                  Microsoft Excel (<code>.xlsx</code>) file (not CSV), and then
                  clear all VM records from the database.
                </p>
              </div>

              <p className="m-0 text-[12px] font-bold text-slate-800">
                Do you want to export the full Excel (.xlsx) backup before
                deleting everything?
              </p>
            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-dhs-border bg-dhs-label px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                disabled={deletingAll}
                className="rounded-lg border border-[#d9d2d0] bg-white px-3.5 py-2 text-xs font-bold text-dhs-dark transition hover:bg-gray-50 disabled:opacity-50"
                onClick={() => setDeleteAllModalOpen(false)}
              >
                Cancel
              </button>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <button
                  type="button"
                  disabled={deletingAll}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-extrabold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                  onClick={async () => {
                    if (deletingAll) return;
                    const startedAt = Date.now();
                    setDeletingAll(true);
                    setDeleteAllAction("direct-delete");
                    try {
                      await waitMinLoader(startedAt, 700);
                      if (onDeleteAll) await onDeleteAll();
                      setCurrentPage(1);
                      setDeleteAllModalOpen(false);
                    } finally {
                      setDeletingAll(false);
                      setDeleteAllAction("");
                    }
                  }}
                >
                  {deletingAll && deleteAllAction === "direct-delete" && (
                    <Spinner className="h-3.5 w-3.5 text-rose-600" />
                  )}
                  <span>
                    {deletingAll && deleteAllAction === "direct-delete"
                      ? "Deleting All..."
                      : "No, Delete Without Export"}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={deletingAll}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm transition hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50"
                  onClick={async () => {
                    if (deletingAll) return;
                    const startedAt = Date.now();
                    setDeletingAll(true);
                    setDeleteAllAction("export-delete");
                    try {
                      const stamp = new Date().toISOString().slice(0, 10);
                      await exportRecordsToExcel(
                        records,
                        `DHS-Full-VM-Backup-${stamp}.xlsx`,
                      );
                      // Allow browser download trigger to complete cleanly before clearing DB
                      await new Promise((r) => setTimeout(r, 650));
                      await waitMinLoader(startedAt, 900);
                      if (onDeleteAll) await onDeleteAll();
                      setCurrentPage(1);
                      setDeleteAllModalOpen(false);
                    } finally {
                      setDeletingAll(false);
                      setDeleteAllAction("");
                    }
                  }}
                >
                  {deletingAll && deleteAllAction === "export-delete" && (
                    <Spinner className="h-3.5 w-3.5 text-white" />
                  )}
                  <span>
                    {deletingAll && deleteAllAction === "export-delete"
                      ? "Exporting & Deleting..."
                      : "Yes, Export Excel (.xlsx) & Delete All"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* === Incomplete Form Validation Dialog (Blocks Download Until Complete) === */}
      {incompleteModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="dhs-backdrop-anim nocap fixed inset-0 z-[10012] flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px]"
          onClick={() => setIncompleteModal(null)}
        >
          <div
            className="dhs-modal-anim flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-amber-500 bg-dhs-dark px-5 py-3.5 text-white">
              <div className="min-w-0">
                <h3 className="m-0 text-sm font-extrabold">
                  ⚠ Complete Form Before Downloading
                </h3>
                <p className="mt-0.5 truncate text-[11px] text-gray-300">
                  {incompleteModal.rec.id} &middot;{" "}
                  {incompleteModal.rec.customer?.name || "Unnamed Customer"}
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

            <div className="overflow-y-auto space-y-3 p-4 sm:p-5 text-xs text-slate-700">
              <p className="m-0 leading-relaxed">
                This delivery sheet is incomplete (
                <b>{incompleteModal.missingLabels.length}</b> required field
                {incompleteModal.missingLabels.length === 1 ? "" : "s"}{" "}
                missing). Please fill all required details before downloading
                the report.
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
            className="dhs-modal-anim flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-dhs-red bg-dhs-dark px-4 py-3.5 text-white">
              <div className="min-w-0">
                <h3 className="m-0 truncate text-sm font-extrabold">
                  Download Delivery Sheet &mdash; {modalRec.id}
                </h3>
                <p className="mt-0.5 truncate text-[11px] text-gray-300">
                  {modalRec.customer?.name || "Customer"} &middot;{" "}
                  {modalVm.publicIp || "No IP"}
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

            <div className="overflow-y-auto space-y-3 p-4 text-xs">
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
                <span className="font-bold">
                  {getFirstMobilePassword(modalRec)}
                </span>
              </div>

              <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-[11px] text-green-900">
                Downloading marks this VM as <b>Delivered</b> and syncs your
                linked Excel sheet.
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
                      const singleVmOnly =
                        modalVmCount > 1 && rowExportScope === "single";
                      const targetRec = singleVmOnly
                        ? { ...modalRec, vms: [modalVm] }
                        : modalRec;
                      const splitPerVm =
                        modalVmCount > 1 && rowExportScope === "separate";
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
            className="dhs-modal-anim flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-amber-500 bg-dhs-dark px-5 py-3.5 text-white">
              <div className="min-w-0">
                <h3 className="m-0 text-sm font-extrabold">
                  🔒 Status Change Restricted &mdash; Super Admin Only
                </h3>
                <p className="mt-0.5 truncate text-[11px] text-gray-300">
                  {superUnlockRow.rec.id} &middot;{" "}
                  {superUnlockRow.vm.publicIp || "No IP"}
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

            <div className="overflow-y-auto space-y-3 p-4 sm:p-5 text-xs text-[#2e2e2e]">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 leading-relaxed text-amber-950">
                Normal users cannot manually change VM status (current:{" "}
                <b>{getStatusLabel(superUnlockRow.rowStatus)}</b>). Status
                updates to <b>Delivered</b> automatically only after downloading
                the PDF / Image report. Enter <b>Super Admin</b> credentials
                below to manually override status &mdash; Records and linked
                Excel sheet will sync immediately.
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
                disabled={superSubmitting}
              >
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
            className="dhs-modal-anim flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-dhs-red bg-dhs-dark px-5 py-3.5 text-white">
              <h3 className="m-0 text-base font-extrabold">
                {subConfirm.title}
              </h3>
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
                  <span>
                    {confirmBusy
                      ? "Processing..."
                      : subConfirm.confirmLabel || "Confirm"}
                  </span>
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
                await vmApi.changeUserPassword(
                  pwModalUser.id || pwModalUser._id,
                  {
                    newPassword: pwModalInput.trim(),
                    username: pwModalUsername.trim(),
                  },
                );
                setPwModalUser(null);
                if (onRefreshUsers) onRefreshUsers();
              } catch (err) {
                setPwModalErr(err?.message || "Failed to update password.");
              } finally {
                await waitMinLoader(startedAt);
                setPwModalSaving(false);
              }
            }}
            className="dhs-modal-anim flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-blue-600 bg-dhs-dark px-5 py-3.5 text-white">
              <div className="min-w-0">
                <h3 className="m-0 text-sm font-extrabold">
                  Change User Password
                </h3>
                <p className="mt-0.5 truncate text-[11px] text-gray-300">
                  {pwModalUser.name ||
                    pwModalUser.fullName ||
                    pwModalUser.email}{" "}
                  ({pwModalUser.email})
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
            <div className="overflow-y-auto space-y-3 p-4 sm:p-5 text-xs">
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
                <div
                  style={{
                    position: "relative",
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                  }}
                >
                  <input
                    type={showModalPw ? "text" : "password"}
                    required
                    autoFocus
                    className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 text-xs outline-none focus:border-dhs-red focus:bg-white"
                    style={{
                      width: "100%",
                      paddingRight: "34px",
                      boxSizing: "border-box",
                    }}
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
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M3 3l18 18"
                        />
                      </svg>
                    ) : (
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                        />
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                        />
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
