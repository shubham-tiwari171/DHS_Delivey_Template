import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import logoImg from "../assets/logo.png";
import watermarkImg from "../assets/watermark.png";
import {
  BACKUP_COPIES_PER_DAY,
  BACKUP_RETENTION_DAYS,
  BACKUP_START_HOURS,
  CPU_OPTIONS,
  DEFAULT_FIREWALL_PORTS,
  DRIVE_LETTERS,
  ESCALATION_MATRIX,
  OS_GROUPS,
  RAM_OPTIONS,
  ALL_COUNTRIES,
  VM_HOST_PREFIXES,
  calcTotalStorage,
  createEmptyVm,
  createInitialReport,
  formatBackupPolicy,
  formatHourWindow,
  getBestBackupInterval,
  getValidBackupIntervals,
} from "../constants/defaults";
import { vmApi } from "../api/vmApi";
import AdminPanel from "./AdminPanel";
import DatePicker, { formatIsoToDisplay } from "./DatePicker";
import { ArrowDownIcon, ArrowUpIcon, CloseIcon } from "./UiIcons";
import {
  EXCEL_PICKER_TYPES,
  buildMasterExcelBlob,
  clearExcelHandleFromDb,
  exportRecordsToExcel,
  isExcelFileBlank,
  loadExcelHandleFromDb,
  readExcelRowsFromFile,
  saveExcelHandleToDb,
} from "../utils/storage";
import { validateReport, validateSalesRequest } from "../utils/validation";
import { exportReport, getFirstMobilePassword } from "../utils/exportPdf";
import TEST_DATA from "../constants/testData.json";

const DOS_LIST = [
  "Keep your OS and software updated regularly.",
  "Enable Windows/Linux Firewall and allow only required ports.",
  "Use strong, unique passwords and change them every 30 days.",
  "Enable and monitor logs and audit trails.",
  "Take regular backups and verify them periodically.",
  "Use an antivirus/antimalware solution and keep it updated.",
  "Restrict RDP/SSH access to known IP addresses only.",
  "Use a VPN for remote access where possible.",
  "Notify DHS Cloud before making major configuration changes.",
  "Contact DHS support immediately if you suspect a security breach.",
];

const DONTS_LIST = [
  "Do not open unnecessary ports on the firewall.",
  "Do not install unlicensed or unverified software.",
  "Do not share server credentials with unauthorized users.",
  "Do not disable antivirus or security tools.",
  "Do not ignore system alerts or security warnings.",
  "Do not allow remote access from unknown or public networks without VPN.",
  "Do not store sensitive data without encryption.",
  "Do not use the server for activities outside the agreed scope.",
  "Do not delete system logs or audit records.",
  "Do not attempt unauthorized access to other systems from this server.",
];

const PASSWORD_POLICY_ITEMS = [
  ["Change Frequency:", "Change your password every 30 days."],
  ["Minimum Length:", "Use a minimum of 20 characters."],
  [
    "Complexity:",
    "Include uppercase (A–Z), lowercase (a–z), numbers (0–9), and special characters (e.g. @, #, $, !, %, ^, &, *).",
  ],
  ["No Reuse:", "Avoid reusing any of your last 10 passwords."],
  [
    "Avoid Common Patterns:",
    'Do not use dictionary words, names, dates, or sequential patterns (e.g. "Password123").',
  ],
  [
    "Use a Password Manager:",
    "Store passwords securely using a trusted password manager.",
  ],
  [
    "Never Share Passwords:",
    "Do not share your password via email, chat, or any unsecured channel.",
  ],
];

// Reusable Tailwind class strings for consistent, crisp form styling
const CLS_LABEL =
  "flex items-center bg-dhs-label px-3.5 py-2 text-xs font-bold text-dhs-dark border-b border-[#eee7e5] md:border-b-0";
const CLS_VAL =
  "flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium text-dhs-dark min-w-0 bg-white";
const CLS_INPUT =
  "w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-[13px] font-medium text-dhs-dark outline-none transition hover:bg-[#fff8cc] focus:border-dhs-border focus:bg-[#fff3a6] disabled:cursor-not-allowed disabled:hover:bg-transparent";
const CLS_SELECT =
  "ctl-input max-w-full cursor-pointer rounded-md border border-dhs-border bg-white px-2 py-1 text-[13px] font-medium text-dhs-dark outline-none focus:border-dhs-red disabled:cursor-not-allowed disabled:bg-[#f3f0ef]";

function SmartPortalSelect({
  value,
  onChange,
  disabled = false,
  className = "",
  style,
  children,
  placeholder = "Select...",
}) {
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [pos, setPos] = useState(null);
  const [hovered, setHovered] = useState(null);
  const wrapRef = useRef(null);
  const btnRef = useRef(null);
  const menuRef = useRef(null);
  const closeTimerRef = useRef(null);

  // Flatten React children arrays (e.g. [7, " ", "days"]) into clean text without commas
  const toText = (node) => {
    if (node === null || node === undefined || typeof node === "boolean")
      return "";
    if (Array.isArray(node)) return node.map(toText).join("");
    if (typeof node === "object" && node.props?.children !== undefined) {
      return toText(node.props.children);
    }
    return String(node);
  };

  // Parse <option> and <optgroup> children cleanly into groups
  const groups = useMemo(() => {
    const out = [];
    let defaultItems = [];
    const walk = (nodes) => {
      const arr = Array.isArray(nodes) ? nodes : nodes ? [nodes] : [];
      arr.forEach((node) => {
        if (!node || typeof node !== "object") return;
        if (Array.isArray(node)) {
          walk(node);
          return;
        }
        const t = node.type;
        if (t === "optgroup") {
          const gLabel = node.props?.label || "";
          const gItems = [];
          const gc = Array.isArray(node.props?.children)
            ? node.props.children
            : node.props?.children
              ? [node.props.children]
              : [];
          gc.forEach((opt) => {
            if (opt && opt.type === "option") {
              const optVal =
                opt.props?.value !== undefined
                  ? opt.props.value
                  : opt.props?.children;
              const optLabel = opt.props?.children ?? optVal;
              gItems.push({
                value: toText(optVal),
                label: toText(optLabel).replace(/\s+/g, " ").trim(),
                disabled: Boolean(opt.props?.disabled),
              });
            }
          });
          if (gItems.length) out.push({ label: gLabel, items: gItems });
        } else if (t === "option") {
          const optVal =
            node.props?.value !== undefined
              ? node.props.value
              : node.props?.children;
          const optLabel = node.props?.children ?? optVal;
          defaultItems.push({
            value: toText(optVal),
            label: toText(optLabel).replace(/\s+/g, " ").trim(),
            disabled: Boolean(node.props?.disabled),
          });
        } else if (node.props?.children) {
          walk(node.props.children);
        }
      });
    };
    walk(children);
    if (defaultItems.length) {
      out.push({ label: "", items: defaultItems });
    }
    return out;
  }, [children]);

  const flatItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  const selectedItem = useMemo(
    () => flatItems.find((it) => it.value === String(value ?? "")) || null,
    [flatItems, value],
  );

  const computePos = () => {
    const el = btnRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const headerEl = document.getElementById("dhsUnifiedHeader");
    const headerBottom = headerEl
      ? Math.max(8, headerEl.getBoundingClientRect().bottom + 4)
      : 8;
    const vw = Math.round(window.visualViewport?.width || window.innerWidth);
    const vh = Math.round(window.visualViewport?.height || window.innerHeight);
    const hidden = rect.top < headerBottom || rect.bottom > vh;
    if (hidden) return { hidden: true };
    const minW = Math.min(Math.max(rect.width, 100), vw - 16);
    const left = Math.max(8, Math.min(rect.left, vw - minW - 8));
    const spaceBelow = Math.max(0, vh - rect.bottom - 10);
    const spaceAbove = Math.max(0, rect.top - headerBottom);
    const estimated = Math.min(
      260,
      flatItems.length * 32 + groups.length * 22 + 12,
    );
    const openUp = spaceBelow < estimated && spaceAbove > spaceBelow;
    const avail = openUp ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(110, Math.min(280, Math.floor(avail - 6)));
    return {
      hidden: false,
      openUp,
      top: openUp ? undefined : Math.round(rect.bottom + 4),
      bottom: openUp ? Math.round(vh - rect.top + 4) : undefined,
      left: Math.round(left),
      minWidth: Math.round(minW),
      maxHeight,
    };
  };

  const closeMenu = () => {
    if (!open || closing) return;
    setClosing(true);
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      setOpen(false);
      setClosing(false);
      setHovered(null);
      closeTimerRef.current = null;
    }, 150);
  };

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (wrapRef.current?.contains(e.target)) return;
      if (menuRef.current?.contains(e.target)) return;
      closeMenu();
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeMenu();
      }
    };
    const onReposition = () => {
      const p = computePos();
      if (!p || p.hidden) {
        closeMenu();
        return;
      }
      setPos(p);
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onReposition, true);
    window.addEventListener("resize", onReposition);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onReposition, true);
      window.removeEventListener("resize", onReposition);
    };
  }, [open, closing, flatItems.length, groups.length]);

  const isFullWidth = className.split(/\s+/).includes("w-full");
  return (
    <div
      ref={wrapRef}
      style={{
        display: "inline-flex",
        position: "relative",
        maxWidth: "100%",
        flexShrink: isFullWidth ? undefined : 0,
        ...style,
      }}
      className={isFullWidth ? "w-full" : ""}
    >
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          if (!open || closing) {
            if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
            setClosing(false);
            setPos(computePos());
            setOpen(true);
          } else {
            closeMenu();
          }
        }}
        className={`ctl-input inline-flex ${isFullWidth ? "w-full" : "w-auto"} items-center justify-between gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-[13px] font-semibold outline-none transition ${
          disabled
            ? "cursor-not-allowed border-slate-200 bg-[#f3f0ef] text-slate-500"
            : open
              ? "cursor-pointer border-dhs-red bg-white text-slate-900 ring-2 ring-dhs-red/15 shadow-xs"
              : "cursor-pointer border-slate-300/90 bg-white text-slate-800 shadow-2xs hover:border-slate-400 hover:bg-slate-50/70"
        } ${className}`}
      >
        <span className="min-w-0 flex-1 truncate">
          {selectedItem ? selectedItem.label : placeholder}
        </span>
        <svg
          className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform duration-150 ${
            open ? "rotate-180 text-dhs-red" : ""
          }`}
          viewBox="0 0 20 20"
          fill="currentColor"
          aria-hidden="true"
        >
          <path
            fillRule="evenodd"
            d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
            clipRule="evenodd"
          />
        </svg>
      </button>

      {open &&
        pos &&
        !pos.hidden &&
        createPortal(
          <div
            ref={menuRef}
            className="nocap"
            style={{
              position: "fixed",
              ...(pos.openUp ? { bottom: pos.bottom } : { top: pos.top }),
              left: pos.left,
              minWidth: pos.minWidth,
              maxHeight: pos.maxHeight,
              overflowY: "auto",
              zIndex: 10090,
              backgroundColor: "#ffffff",
              border: "1px solid #cbd5e1",
              borderRadius: "12px",
              padding: "5px",
              boxShadow: "0 16px 36px rgba(15, 23, 42, 0.22)",
              opacity: closing ? 0 : 1,
              transform: closing
                ? pos.openUp
                  ? "translateY(6px) scale(0.97)"
                  : "translateY(-6px) scale(0.97)"
                : "translateY(0) scale(1)",
              transformOrigin: pos.openUp ? "bottom left" : "top left",
              transition:
                "opacity 150ms cubic-bezier(0.19, 1, 0.22, 1), transform 170ms cubic-bezier(0.19, 1, 0.22, 1)",
            }}
          >
            {groups.map((grp, gi) => (
              <div
                key={grp.label || `g_${gi}`}
                className={
                  gi > 0 ? "mt-1.5 border-t border-slate-100 pt-1.5" : ""
                }
              >
                {grp.label && (
                  <div className="px-2.5 pb-1 pt-0.5 text-[10px] font-black uppercase tracking-wider text-slate-400">
                    {grp.label}
                  </div>
                )}
                {grp.items.map((it) => {
                  const isActive = it.value === String(value ?? "");
                  const isHov = hovered === `${gi}_${it.value}`;
                  return (
                    <button
                      key={`${gi}_${it.value}`}
                      type="button"
                      disabled={it.disabled}
                      onMouseEnter={() => setHovered(`${gi}_${it.value}`)}
                      onMouseLeave={() => setHovered(null)}
                      onClick={() => {
                        if (it.disabled) return;
                        closeMenu();
                        if (onChange) {
                          onChange({ target: { value: it.value } });
                        }
                      }}
                      style={{
                        display: "flex",
                        width: "100%",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "8px",
                        borderRadius: "8px",
                        padding: "7px 10px",
                        textAlign: "left",
                        fontSize: "12.5px",
                        fontWeight: isActive ? 700 : 500,
                        border: "none",
                        cursor: it.disabled ? "not-allowed" : "pointer",
                        opacity: it.disabled ? 0.45 : 1,
                        backgroundColor: isActive
                          ? "#151822"
                          : isHov
                            ? "#fdecec"
                            : "transparent",
                        color: isActive
                          ? "#ffffff"
                          : isHov
                            ? "#c82315"
                            : "#1e293b",
                        transition:
                          "background-color 100ms ease, color 100ms ease",
                      }}
                    >
                      <span className="truncate">{it.label}</span>
                      {isActive && (
                        <span style={{ fontSize: "11px", flexShrink: 0 }}>
                          ✓
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
const CLS_TEXTAREA =
  "w-full resize-none overflow-hidden rounded border border-transparent bg-transparent px-1.5 py-1 text-[13px] font-medium leading-snug text-dhs-dark outline-none transition hover:bg-[#fff8cc] focus:border-dhs-border focus:bg-[#fff3a6] disabled:cursor-not-allowed disabled:hover:bg-transparent";
const CLS_SMALL_BTN =
  "nocap shrink-0 rounded border border-[#d9d2d0] bg-white px-2.5 py-1 text-xs font-semibold text-dhs-dark hover:bg-gray-50";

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

function FieldError({ msg }) {
  if (!msg) return null;
  return (
    <div className="nocap mt-1.5 flex w-full items-start">
      <span className="inline-flex items-center gap-1.5 rounded-md border border-rose-200/90 bg-rose-50 px-2 py-[3px] text-[11px] font-semibold leading-snug text-rose-700 shadow-2xs">
        <svg
          className="h-3.5 w-3.5 shrink-0 text-rose-500"
          viewBox="0 0 20 20"
          fill="currentColor"
          aria-hidden="true"
        >
          <path
            fillRule="evenodd"
            d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-8-5a.75.75 0 01.75.75v4.5a.75.75 0 01-1.5 0v-4.5A.75.75 0 0110 5zm0 10a1 1 0 100-2 1 1 0 000 2z"
            clipRule="evenodd"
          />
        </svg>
        <span>{msg}</span>
      </span>
    </div>
  );
}

function formatValidationFieldLabel(key) {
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
    "security.backupPolicy": "Backup Policy",
    "security.sslAddons": "SSL / Add-ons",
    "security.serviceTenure": "Service Tenure",
    "security.specialNotes": "Special Notes",
    "acceptance.representativeName": "DHS Representative Name",
    "acceptance.signatureDataUrl": "DHS Representative Signature",
    "acceptance.date": "Acceptance Date",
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
    return `VM ${vmNum} · ${fMap[vmMatch[2]] || vmMatch[2]}`;
  }
  return key;
}

export default function VmPortal({
  adminUser = null,
  isAuthenticated = true,
  onLogout = null,
}) {
  // === Core Report & Workflow State ===
  const isSalesCreateMode = adminUser?.role === "SALES";
  const isSuperUser = ["SUPER_USER", "SUPER_ADMIN"].includes(
    String(adminUser?.role || "").toUpperCase(),
  );

  const createCleanInitialReport = () => {
    const r = createInitialReport();
    return {
      ...r,
      customer: {
        ...(r.customer || {}),
        accountManager: "",
        accountManagerOther: "",
        accountManagerEmail: "",
        accountManagerEmailOther: "",
      },
    };
  };
  const [report, setReport] = useState(() => createCleanInitialReport());

  // Dynamic Account Managers (100% MongoDB-backed — no hardcoded fallback or auto-seed)
  const [accountManagersList, setAccountManagersList] = useState([]);
  const [allowNormalUsersAddAm, setAllowNormalUsersAddAm] = useState(true);
  const [addAmModalOpen, setAddAmModalOpen] = useState(false);
  const [addAmName, setAddAmName] = useState("");
  const [addAmEmail, setAddAmEmail] = useState("");

  const refreshAccountManagers = async () => {
    try {
      const data = await vmApi.getAccountManagers();
      if (Array.isArray(data?.managers)) setAccountManagersList(data.managers);
      if (typeof data?.allowNormalUsersAdd === "boolean") {
        setAllowNormalUsersAddAm(data.allowNormalUsersAdd);
      }
    } catch {
      // leave current state unchanged if server is temporarily unreachable
    }
  };

  useEffect(() => {
    try {
      localStorage.removeItem("dhs_account_managers_v2");
      localStorage.removeItem("dhs_custom_account_managers_v1");
      localStorage.removeItem("dhs_allow_normal_add_am_v1");
      localStorage.removeItem("dhs_user_delete_perms_v1");
    } catch {}
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    refreshAccountManagers();
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated || typeof onLogout !== "function") return;
    const handleUnauthorized = () => {
      onLogout();
    };
    window.addEventListener("dhs:unauthorized", handleUnauthorized);
    return () =>
      window.removeEventListener("dhs:unauthorized", handleUnauthorized);
  }, [isAuthenticated, onLogout]);

  const allAccountManagers = accountManagersList;
  const canAddAccountManager = isSuperUser || allowNormalUsersAddAm;

  const handleAddAccountManager = async (
    { name, email },
    autoSelect = false,
  ) => {
    const cleanName = String(name || "").trim();
    const cleanEmail = String(email || "").trim();
    if (!cleanName || !cleanEmail) return;
    try {
      const res = await vmApi.addAccountManager({
        name: cleanName,
        email: cleanEmail,
      });
      if (Array.isArray(res?.managers)) setAccountManagersList(res.managers);
      if (typeof res?.allowNormalUsersAdd === "boolean") {
        setAllowNormalUsersAddAm(res.allowNormalUsersAdd);
      }
      if (autoSelect) {
        setReport((r) => ({
          ...r,
          customer: {
            ...r.customer,
            accountManager: cleanName,
            accountManagerEmail: cleanEmail,
          },
        }));
      }
      notify(`Added manager: ${cleanName}.`);
    } catch (err) {
      notify(err.message || "Failed to add manager.", "err");
    }
  };

  const handleDeleteAccountManager = async (email) => {
    const target = String(email || "").trim();
    if (!target) return;
    try {
      const res = await vmApi.deleteAccountManager(target);
      if (Array.isArray(res?.managers)) setAccountManagersList(res.managers);
      if (typeof res?.allowNormalUsersAdd === "boolean") {
        setAllowNormalUsersAddAm(res.allowNormalUsersAdd);
      }
      notify("Manager removed.", "warn");
    } catch (err) {
      notify(err.message || "Failed to remove manager.", "err");
    }
  };

  const handleToggleAllowNormalUsersAddAm = async (val) => {
    try {
      const res = await vmApi.setAccountManagerPermission(Boolean(val));
      if (typeof res?.allowNormalUsersAdd === "boolean") {
        setAllowNormalUsersAddAm(res.allowNormalUsersAdd);
      } else {
        setAllowNormalUsersAddAm(Boolean(val));
      }
      notify(
        val
          ? "Account Managers directory: System Admins can now add & remove managers."
          : "Account Managers directory: Restricted to Super Admins only.",
      );
    } catch (err) {
      notify(err.message || "Failed to update permission.", "err");
    }
  };
  const [records, setRecords] = useState([]);
  const [portalUsers, setPortalUsers] = useState([]);
  const [adminInitialTab, setAdminInitialTab] = useState("records");
  const [dbStorage, setDbStorage] = useState(null);
  const localExcelEnabled = dbStorage?.localExcelEnabled !== false;
  const [googleSheetConfig, setGoogleSheetConfig] = useState(null);
  const [gsSyncingQuick, setGsSyncingQuick] = useState(false);
  const seenPendingUserIdsRef = useRef(new Set());
  const [salesSubmittedResult, setSalesSubmittedResult] = useState(null);
  const [validationAlert, setValidationAlert] = useState(null);
  const [salesSubmitting, setSalesSubmitting] = useState(false);
  const seenNotifIdsRef = useRef(new Set());
  const mutatingRef = useRef(false);
  const mutationSeqRef = useRef(0);
  const recentlyDeletedIdsRef = useRef(new Map());

  const applyDeletionFilter = (list) => {
    const now = Date.now();
    for (const [delId, ts] of recentlyDeletedIdsRef.current.entries()) {
      if (now - ts > 20000) recentlyDeletedIdsRef.current.delete(delId);
    }
    if (!Array.isArray(list)) return [];
    if (recentlyDeletedIdsRef.current.size === 0) return list;
    return list.filter((r) => {
      const rid = String(r?.id || r?.recordId || r?._id || "");
      return !recentlyDeletedIdsRef.current.has(rid);
    });
  };

  // Excel Sheet MUST only contain DELIVERED VMs (never SAVED or VM_REQUESTED)
  const filterDeliveredForExcel = (list) => {
    if (!Array.isArray(list)) return [];
    return list
      .filter((r) => {
        const rid = String(r?.id || r?.recordId || "").trim();
        return rid && !rid.startsWith("LOCAL-");
      })
      .map((r) => {
        const vms = Array.isArray(r.vms) ? r.vms : [];
        const deliveredVms = vms.filter(
          (v) =>
            v?.status === "DELIVERED" ||
            (!v?.status && r.status === "DELIVERED"),
        );
        if (deliveredVms.length === 0) return null;
        return { ...r, vms: deliveredVms };
      })
      .filter(Boolean);
  };
  const initialLoadDoneRef = useRef(false);
  const [dbStatus, setDbStatus] = useState("connecting"); // "connecting" | "online" | "offline"

  const [isDirty, setIsDirty] = useState(false);
  const [errors, setErrors] = useState({});
  const [hasValidated, setHasValidated] = useState(false);
  // Temporary flag: when Test Fill is used, "+ Add VM" also auto-fills unique random VM data keeping same customer
  const [testFillActive, setTestFillActive] = useState(false);
  const [testButtonsEnabled, setTestButtonsEnabled] = useState(() => {
    try {
      return localStorage.getItem("dhs_test_buttons_enabled_v1") === "true";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const syncTestMode = (e) => {
      if (e?.type === "storage" && e.key !== "dhs_test_buttons_enabled_v1")
        return;
      try {
        const enabled =
          localStorage.getItem("dhs_test_buttons_enabled_v1") === "true";
        setTestButtonsEnabled(enabled);
        if (!enabled) setTestFillActive(false);
      } catch {}
    };
    window.addEventListener("storage", syncTestMode);
    window.addEventListener("dhs:test-buttons-changed", syncTestMode);
    return () => {
      window.removeEventListener("storage", syncTestMode);
      window.removeEventListener("dhs:test-buttons-changed", syncTestMode);
    };
  }, []);

  const handleToggleTestButtons = (val) => {
    const next = Boolean(val);
    setTestButtonsEnabled(next);
    if (!next) setTestFillActive(false);
    try {
      localStorage.setItem(
        "dhs_test_buttons_enabled_v1",
        next ? "true" : "false",
      );
      window.dispatchEvent(new Event("dhs:test-buttons-changed"));
    } catch {}
    notify(
      next
        ? "Test buttons enabled across Sales View, Admin & Super Admin."
        : "Test buttons disabled and hidden everywhere.",
      next ? "ok" : "warn",
    );
  };
  const [exporting, setExporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [dbChecking, setDbChecking] = useState(false);
  const [exportLabel, setExportLabel] = useState("Generating report...");
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [toast, setToast] = useState(null);

  // === Display & Export Options ===
  const [options, setOptions] = useState({
    autoExcelOnPdf: true,
    autoResetAfterDownload: true,
    hidePasswords: false,
    hideRepIfEmpty: true,
    showWatermark: true,
    watermarkOpacity: 8,
  });
  const [multiVmDownloadMode, setMultiVmDownloadMode] = useState("separate"); // "separate" | "combined"
  const [lastDownloadInfo, setLastDownloadInfo] = useState(null);
  const [adminExportReport, setAdminExportReport] = useState(null);
  const adminExportStageRef = useRef(null);

  // === Unified Single-Active Modal State (100% Modal-Based UI — zero stuck menus/overlays) ===
  // null | "admin" | "share" | "features" | "mobile-menu" | "countries" | "excel-setup" | "excel-nonblank" | "confirm" | "db-error"
  const [activeModal, setActiveModal] = useState(null);

  useEffect(() => {
    if (isAuthenticated && activeModal === "admin") {
      refreshAccountManagers();
      refreshGoogleSheetConfig();
    }
  }, [isAuthenticated, activeModal]);
  const [isClosingModal, setIsClosingModal] = useState(false);
  const [modalOrigin, setModalOrigin] = useState({ x: 0, y: -220 });
  const closeTimerRef = useRef(null);

  const captureModalOrigin = (e) => {
    try {
      const target = e?.currentTarget;
      let cx = window.innerWidth / 2;
      let cy = 36;
      if (target && typeof target.getBoundingClientRect === "function") {
        const rect = target.getBoundingClientRect();
        cx = rect.left + rect.width / 2;
        cy = rect.top + rect.height / 2;
      } else if (
        typeof e?.clientX === "number" &&
        typeof e?.clientY === "number"
      ) {
        cx = e.clientX;
        cy = e.clientY;
      }
      const rawX = cx - window.innerWidth / 2;
      const rawY = cy - window.innerHeight / 2;
      setModalOrigin({
        x: Math.round(Math.max(-340, Math.min(340, rawX * 0.72))),
        y: Math.round(Math.max(-240, Math.min(240, rawY * 0.72))),
      });
    } catch {
      setModalOrigin({ x: 0, y: -220 });
    }
  };

  const modalGenieStyle = {
    "--genie-x": `${modalOrigin.x}px`,
    "--genie-y": `${modalOrigin.y}px`,
  };
  const [excelFileName, setExcelFileName] = useState("");
  const [excelActionBusy, setExcelActionBusy] = useState(""); // "" | "sync" | "unlink"
  const [nonBlankFileName, setNonBlankFileName] = useState("");
  const [pendingDownload, setPendingDownload] = useState(null);
  const [confirmModal, setConfirmModal] = useState(null);
  const [dbErrorModal, setDbErrorModal] = useState(null);
  const excelHandleRef = useRef(null);
  const headerRef = useRef(null);

  // === Countries Multi-Select Modal State ===
  const [countryModalVmIdx, setCountryModalVmIdx] = useState(null);
  const [countrySearch, setCountrySearch] = useState("");
  const [openFieldMenu, setOpenFieldMenu] = useState(null);
  const [fieldMenuPos, setFieldMenuPos] = useState(null);
  const fieldTriggerRef = useRef(null);
  const [hoveredFieldOpt, setHoveredFieldOpt] = useState(null);

  const computeFieldMenuPos = (triggerEl, itemCount = 6) => {
    if (!triggerEl) return null;
    const rect = triggerEl.getBoundingClientRect();
    const headerEl = document.getElementById("dhsUnifiedHeader");
    const headerBottom = headerEl
      ? Math.max(8, headerEl.getBoundingClientRect().bottom + 4)
      : 8;
    const vw = Math.round(window.visualViewport?.width || window.innerWidth);
    const vh = Math.round(window.visualViewport?.height || window.innerHeight);
    const bottomBound = vh - 10;
    const estimatedHeight = Math.min(240, Math.max(96, itemCount * 35 + 14));
    const width = Math.min(Math.max(180, Math.round(rect.width)), vw - 16);
    const left = Math.max(8, Math.min(rect.left, vw - width - 8));
    const spaceBelow = Math.max(0, bottomBound - rect.bottom);
    const spaceAbove = Math.max(0, rect.top - headerBottom);
    const openUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
    const available = openUp ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(100, Math.min(240, Math.floor(available - 6)));
    const hidden = rect.bottom < headerBottom || rect.top > vh;
    return {
      openUp,
      top: openUp ? undefined : Math.round(rect.bottom + 4),
      bottom: openUp ? Math.round(vh - rect.top + 4) : undefined,
      left: Math.round(left),
      width,
      maxHeight,
      hidden,
    };
  };

  useEffect(() => {
    if (!openFieldMenu) return;
    const closeFieldMenu = () => {
      fieldTriggerRef.current = null;
      setOpenFieldMenu(null);
      setFieldMenuPos(null);
      setHoveredFieldOpt(null);
    };
    const repositionFieldMenu = () => {
      if (!fieldTriggerRef.current) return;
      const count =
        openFieldMenu === "amEmail"
          ? allAccountManagers.filter((m) => m.email).length + 1
          : allAccountManagers.length + 1;
      const pos = computeFieldMenuPos(fieldTriggerRef.current, count);
      if (pos) setFieldMenuPos(pos);
    };
    const onPointerDown = (e) => {
      const targetEl = e.target instanceof Element ? e.target : null;
      if (
        targetEl?.closest(`[data-dhs-field-menu="${openFieldMenu}"]`) ||
        targetEl?.closest('[data-dhs-dropdown-panel="true"]')
      ) {
        return;
      }
      closeFieldMenu();
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeFieldMenu();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", repositionFieldMenu, true);
    window.addEventListener("resize", repositionFieldMenu);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", repositionFieldMenu, true);
      window.removeEventListener("resize", repositionFieldMenu);
    };
  }, [openFieldMenu, allAccountManagers]);

  const showAdminModal = activeModal === "admin";

  const closeAllModals = (immediate = false) => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (immediate === true || !activeModal) {
      setIsClosingModal(false);
      setActiveModal(null);
      setCountryModalVmIdx(null);
      setConfirmModal(null);
      setDbErrorModal(null);
      setSalesSubmittedResult(null);
      setValidationAlert(null);
      return;
    }
    setIsClosingModal(true);
    closeTimerRef.current = setTimeout(() => {
      setIsClosingModal(false);
      setActiveModal(null);
      setCountryModalVmIdx(null);
      setConfirmModal(null);
      setDbErrorModal(null);
      setSalesSubmittedResult(null);
      setValidationAlert(null);
      closeTimerRef.current = null;
    }, 220);
  };

  const dismissSalesSubmittedModal = () => {
    setReport(createCleanInitialReport());
    setErrors({});
    setHasValidated(false);
    setSalesSubmittedResult(null);
    setActiveModal(null);
  };

  // === Signature Canvas Refs ===
  const sigCanvasRef = useRef(null);
  const sigDrawingRef = useRef(false);
  const sigFileRef = useRef(null);

  const [scrollToVmId, setScrollToVmId] = useState(null);
  const [focusedVmId, setFocusedVmId] = useState(null);

  const scrollToErrorKey = (fieldKey) => {
    if (!fieldKey) return;
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-err-key="${fieldKey}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        const focusable = el.querySelector(
          "input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])",
        );
        if (focusable) {
          setTimeout(() => focusable.focus({ preventScroll: true }), 250);
        }
      }
    });
  };

  const scrollToFirstError = (vErrs) => {
    const firstKey = Object.keys(vErrs)[0];
    if (firstKey) scrollToErrorKey(firstKey);
  };

  useEffect(() => {
    if (!lastDownloadInfo) return;
    const timer = setTimeout(() => setLastDownloadInfo(null), 5000);
    return () => clearTimeout(timer);
  }, [lastDownloadInfo]);

  useEffect(() => {
    if (activeModal !== "sales-submitted" || !salesSubmittedResult) return;
    const timer = setTimeout(() => {
      dismissSalesSubmittedModal();
    }, 5000);
    return () => clearTimeout(timer);
  }, [activeModal, salesSubmittedResult]);

  useEffect(() => {
    if (!scrollToVmId) return;
    const timer = setTimeout(() => {
      const el = document.querySelector(`[data-vm-id="${scrollToVmId}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      setScrollToVmId(null);
    }, 80);
    return () => clearTimeout(timer);
  }, [scrollToVmId, report.vms.length]);

  // Live validation: use Sales-only rules in Sales VM Request mode, full rules in Admin mode
  useEffect(() => {
    const rawErrs = isSalesCreateMode
      ? validateSalesRequest(report, { strict: hasValidated })
      : validateReport(report, records, { strict: hasValidated });
    if (isSalesCreateMode && rawErrs["customer.deliveryDate"]) {
      const { "customer.deliveryDate": _omit, ...rest } = rawErrs;
      setErrors(rest);
    } else if (hasValidated) {
      const acc = report?.acceptance || {};
      const nextErrs = { ...rawErrs };
      if (!String(acc.representativeName || "").trim()) {
        nextErrs["acceptance.representativeName"] =
          "DHS Representative Name is required.";
      }
      if (!String(acc.signatureDataUrl || "").trim()) {
        nextErrs["acceptance.signatureDataUrl"] =
          "DHS Representative Signature is required.";
      }
      if (!String(acc.date || "").trim()) {
        nextErrs["acceptance.date"] = "Acceptance Date is required.";
      }
      setErrors(nextErrs);
    } else {
      setErrors(rawErrs);
    }
  }, [report, records, hasValidated, isSalesCreateMode]);

  const runStrictValidation = ({ showDialog = false } = {}) => {
    setHasValidated(true);
    const rawErrs = isSalesCreateMode
      ? validateSalesRequest(report, { strict: true })
      : validateReport(report, records, { strict: true });
    const vErrs = isSalesCreateMode
      ? Object.fromEntries(
          Object.entries(rawErrs).filter(
            ([k]) => k !== "customer.deliveryDate",
          ),
        )
      : rawErrs;
    setErrors(vErrs);
    const mergedErrs = { ...vErrs };
    if (!isSalesCreateMode) {
      const acc = report?.acceptance || {};
      if (!String(acc.representativeName || "").trim()) {
        mergedErrs["acceptance.representativeName"] =
          "DHS Representative Name is required.";
      }
      if (!String(acc.signatureDataUrl || "").trim()) {
        mergedErrs["acceptance.signatureDataUrl"] =
          "DHS Representative Signature is required.";
      }
      if (!String(acc.date || "").trim()) {
        mergedErrs["acceptance.date"] = "Acceptance Date is required.";
      }
    }
    setErrors(mergedErrs);
    const entries = Object.entries(mergedErrs);
    if (entries.length > 0) {
      if (showDialog) {
        setValidationAlert({
          mode: isSalesCreateMode ? "sales" : "export",
          count: entries.length,
          items: entries.map(([key, message]) => ({
            key,
            label: formatValidationFieldLabel(key),
            message,
          })),
        });
        setActiveModal("validation-warning");
      } else {
        scrollToFirstError(vErrs);
      }
      return false;
    }
    setValidationAlert(null);
    return true;
  };

  const notify = (msg, type = "ok") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const refreshStorage = async () => {
    try {
      const stats = await vmApi.getStorage();
      setDbStorage(stats || null);
      return stats;
    } catch {
      return null;
    }
  };

  const refreshGoogleSheetConfig = async () => {
    if (isSalesCreateMode) return null;
    try {
      const cfg = await vmApi.getGoogleSheetSettings();
      setGoogleSheetConfig(cfg || null);
      return cfg;
    } catch {
      return null;
    }
  };

  const handleUpdateGoogleSheetSettings = async (payload) => {
    const updated = await vmApi.updateGoogleSheetSettings(payload);
    if (updated) {
      setGoogleSheetConfig(updated);
      if (typeof updated.removeDeletedFromSheets === "boolean") {
        setDbStorage((prev) =>
          prev ? { ...prev, removeDeletedFromSheets: updated.removeDeletedFromSheets } : prev
        );
      }
    }
    if (
      typeof payload?.removeDeletedFromSheets === "boolean" &&
      payload.enabled === undefined &&
      payload.webhookUrl === undefined &&
      payload.secret === undefined &&
      payload.tabName === undefined
    ) {
      notify(
        payload.removeDeletedFromSheets
          ? "Sheet delete mode ON: Deleted VMs will also be removed from Excel & Google Sheet."
          : "Sheet delete mode OFF (default): Deleted VMs stay in Excel & Google Sheet as 'DELETED (IP Free)'.",
        payload.removeDeletedFromSheets ? "warn" : "ok"
      );
    } else if (typeof payload?.enabled === "boolean" && payload.webhookUrl === undefined && payload.secret === undefined) {
      notify(
        payload.enabled
          ? "Centralized Google Sheet Auto-Sync turned ON."
          : "Centralized Google Sheet Auto-Sync turned OFF.",
        payload.enabled ? "ok" : "warn"
      );
    } else {
      notify("Centralized Google Sheet settings saved.");
    }
    return updated;
  };

  const handleTestGoogleSheet = async (payload = {}) => {
    const res = await vmApi.testGoogleSheetConnection(payload);
    if (res) setGoogleSheetConfig(res);
    notify(
      `Connected to Google Sheet tab "${res?.ping?.sheetName || res?.tabName || "VM Delivery Records"}" (${res?.ping?.rowCount ?? 0} rows).`
    );
    return res;
  };

  const handleSyncGoogleSheetNow = async () => {
    if (gsSyncingQuick) return null;
    const startedAt = Date.now();
    setGsSyncingQuick(true);
    try {
      const res = await vmApi.syncGoogleSheetNow();
      await waitMinLoader(startedAt, 550);
      if (res) setGoogleSheetConfig(res);
      const count = res?.sync?.rowCount ?? res?.lastRowCount ?? 0;
      notify(`Centralized Google Sheet synced (${count} rows).`);
      return res;
    } catch (err) {
      notify(err.message || "Google Sheet sync failed.", "err");
      throw err;
    } finally {
      setGsSyncingQuick(false);
    }
  };

  const handleUpdateStorageSettings = async (payload) => {
    const updated = await vmApi.updateStorageSettings(payload);
    if (updated) setDbStorage(updated);
    const isSyncToggleOnly =
      typeof payload?.liveStorageSyncEnabled === "boolean" &&
      !payload?.reset &&
      payload?.limitMb === undefined &&
      payload?.alertThresholdPercent === undefined &&
      payload?.warningMessage === undefined;
    const isGoogleToggleOnly =
      typeof payload?.googleSignInEnabled === "boolean" &&
      !payload?.reset &&
      payload?.limitMb === undefined &&
      payload?.alertThresholdPercent === undefined &&
      payload?.warningMessage === undefined;
    const isLocalExcelToggleOnly =
      typeof payload?.localExcelEnabled === "boolean" &&
      !payload?.reset &&
      payload?.limitMb === undefined &&
      payload?.alertThresholdPercent === undefined &&
      payload?.warningMessage === undefined;

    if (payload?.reset) {
      const resetMb = updated?.limitMb || updated?.defaultLimitMb || 512;
      notify(
        updated?.liveStorageSyncEnabled !== false &&
          updated?.syncMode === "auto" &&
          updated?.syncConfigured &&
          updated?.syncStatus === "synced"
          ? `Reset to Live Sync (${resetMb} MB · ${updated?.alertThresholdPercent || 85}%).`
          : `Storage alert settings reset to default (${resetMb} MB · ${updated?.alertThresholdPercent || 85}%).`,
      );
    } else if (isSyncToggleOnly) {
      notify(
        payload.liveStorageSyncEnabled
          ? "MongoDB Atlas Live Sync turned ON."
          : "Local MongoDB Mode enabled — Atlas Live Sync is OFF.",
        payload.liveStorageSyncEnabled ? "ok" : "warn",
      );
    } else if (isGoogleToggleOnly) {
      notify(
        payload.googleSignInEnabled
          ? "Google Sign-In enabled on Login screen."
          : "Google Sign-In hidden from Login screen.",
      );
    } else if (isLocalExcelToggleOnly) {
      notify(
        payload.localExcelEnabled
          ? "Local Excel Auto-Log turned ON."
          : "Local Excel Auto-Log turned OFF & hidden.",
        payload.localExcelEnabled ? "ok" : "warn",
      );
    } else {
      notify(
        updated?.isStorageFull
          ? `Storage settings saved — Critical Alert is now ACTIVE (${updated.usedPercent}% >= ${updated.alertThresholdPercent}%).`
          : `Storage settings saved (${updated?.limitMb} MB · Alert at ${updated?.alertThresholdPercent}%).`,
      );
    }
    return updated;
  };

  const handleSyncStorageCapacity = async (payload = {}) => {
    const updated = await vmApi.syncStorageCapacity(payload);
    if (updated) setDbStorage(updated);
    if (
      updated?.syncStatus === "disabled" ||
      updated?.liveStorageSyncEnabled === false
    ) {
      notify(
        "Atlas Live Sync is OFF (Local MongoDB Mode). Turn it ON in Permissions & Controls to sync.",
        "warn",
      );
    } else if (updated?.syncStatus === "synced") {
      const tierLabel = updated.syncedTier ? ` (${updated.syncedTier})` : "";
      notify(
        `Live DB capacity synced: ${updated.syncedLimitMb ?? updated.limitMb} MB${tierLabel}.`,
      );
    } else if (updated?.syncStatus === "error") {
      notify(updated.syncError || "Atlas live sync failed.", "err");
    } else if (
      updated?.syncStatus === "manual-override" &&
      updated?.syncedLimitMb
    ) {
      notify(
        `Atlas live quota checked: ${updated.syncedLimitMb} MB (manual override still active).`,
      );
    } else {
      notify(
        "Add MongoDB Atlas API keys in backend/.env to enable live capacity sync (or turn Atlas OFF for local MongoDB).",
        "warn",
      );
    }
    return updated;
  };

  const handleBulkDeleteVms = async (items = []) => {
    if (!Array.isArray(items) || items.length === 0) return null;
    mutationSeqRef.current += 1;
    mutatingRef.current = true;
    try {
      const res = await vmApi.bulkDeleteVms(items);
      if (res?.storage) {
        setDbStorage(res.storage);
      }
      const deletedCount = Number(res?.deletedVmsCount || items.length);
      mutatingRef.current = false;
      const fresh = await refreshRecords();
      if (report.id) {
        const stillExists = (fresh || []).find(
          (r) => String(r.id || r.recordId || "") === String(report.id),
        );
        if (!stillExists) {
          setReport(createCleanInitialReport());
          setIsDirty(false);
        } else {
          setReport(normalizeReport(stillExists));
        }
      }
      if (excelHandleRef.current && Array.isArray(fresh)) {
        writeExcelToLinkedFile(fresh, { requestPerm: true }).catch(() => {});
      }
      notify(
        res?.storage && !res.storage.isStorageFull
          ? `Deleted ${deletedCount} selected VM${deletedCount === 1 ? "" : "s"}. Storage updated.`
          : `Deleted ${deletedCount} selected VM${deletedCount === 1 ? "" : "s"}.`,
        "warn",
      );
      return res;
    } catch (err) {
      notify(err.message || "Failed to delete selected VMs.", "err");
      throw err;
    } finally {
      mutatingRef.current = false;
    }
  };

  const showStorageDeliveryBlockedModal = (storageSnap) => {
    const st = storageSnap || dbStorage || {};
    const usedMb = (Number(st.totalUsedBytes || 0) / (1024 * 1024)).toFixed(2);
    const limitMb = st.limitMb || 512;
    const pct = Number(st.usedPercent || 0).toFixed(2);
    const threshold = st.alertThresholdPercent || 85;
    setDbErrorModal({
      locked: false,
      title: "VM Delivery Locked — Database Storage Full",
      message:
        st.warningMessage ||
        "Database storage has reached its critical alert limit. Please export all VM records to Excel (.xlsx) and delete old or selected VMs to free up storage before delivering any new VM.",
      hint: `Current usage: ${usedMb} MB / ${limitMb} MB (${pct}% — alert threshold is ${threshold}%). Open Admin Panel to export your VM list (.xlsx) and delete selected or all VMs to unlock new VM deliveries.`,
      actionLabel: "Open Admin Panel to Clear Storage →",
      onAction: (e) => {
        if (e) captureModalOrigin(e);
        setAdminInitialTab("records");
        setActiveModal("admin");
        refreshRecords().catch(() => {});
        refreshStorage().catch(() => {});
        if (isSuperUser) refreshUsers().catch(() => {});
      },
    });
    setActiveModal("db-error");
  };

  const refreshUsers = async () => {
    if (!isSuperUser) return [];
    try {
      const list = await vmApi.listUsers();
      const arr = Array.isArray(list) ? list : [];
      setPortalUsers(arr);
      return arr;
    } catch {
      return [];
    }
  };

  const refreshRecords = async () => {
    const seq = mutationSeqRef.current;
    const startedAt = Date.now();
    setLoadingRecords(true);
    try {
      const list = await vmApi.listVms();
      const filtered = applyDeletionFilter(Array.isArray(list) ? list : []);
      if (!mutatingRef.current && seq === mutationSeqRef.current) {
        setRecords(filtered);
      }
      setDbStatus("online");
      refreshStorage();
      return filtered;
    } catch (err) {
      if (err?.isNetworkError !== false) {
        setDbStatus("offline");
      }
      throw err;
    } finally {
      await waitMinLoader(startedAt, 450);
      setLoadingRecords(false);
    }
  };

  // Restore linked local Excel (.xlsx) file handle from IndexedDB across reloads
  useEffect(() => {
    loadExcelHandleFromDb().then((handle) => {
      if (handle) {
        excelHandleRef.current = handle;
        setExcelFileName(handle.name || "Linked Master.xlsx");
      }
    });
  }, []);

  // Lock page background scroll without shifting sticky header or page layout
  useEffect(() => {
    if (!activeModal) return;
    const prevOverflow = document.body.style.overflow;
    const prevPaddingRight = document.body.style.paddingRight;
    const scrollbarW = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (scrollbarW > 0) {
      document.body.style.paddingRight = `${scrollbarW}px`;
    }
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.paddingRight = prevPaddingRight;
    };
  }, [activeModal]);

  // Close active modal on Escape key
  useEffect(() => {
    if (!activeModal) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        if (activeModal === "db-error" && dbErrorModal?.locked) {
          return;
        }

        if (activeModal === "sales-submitted") {
          dismissSalesSubmittedModal();
          return;
        }
        if (activeModal === "excel-setup" || activeModal === "excel-nonblank") {
          setPendingDownload(null);
        }
        if (activeModal === "confirm" && confirmModal?.returnTo) {
          const back = confirmModal.returnTo;
          setConfirmModal(null);
          setActiveModal(back);
          return;
        }
        closeAllModals();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [activeModal, confirmModal, dbErrorModal, dbStorage?.isStorageFull]);

  // Sync signature canvas when signatureDataUrl changes
  useEffect(() => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (report.acceptance?.signatureDataUrl) {
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      };
      img.src = report.acceptance.signatureDataUrl;
    }
  }, [report.acceptance?.signatureDataUrl]);

  // Keep firewallPorts fixed to DEFAULT_FIREWALL_PORTS and drive letters strictly A:–Z:
  const normalizeReport = (rec) => {
    if (!rec) return createCleanInitialReport();
    const base = createCleanInitialReport();
    const legacyDriveMap = { "/ (Root)": "C:", "/data": "D:" };
    const safeVms = (rec.vms?.length ? rec.vms : [createEmptyVm()]).map(
      (vm, i) => {
        const used = new Set();
        const drives = (
          vm.drives?.length
            ? vm.drives
            : [{ letter: "C:", size: "", unit: "GB" }]
        ).map((d) => {
          let ltr = legacyDriveMap[d.letter] || d.letter || "C:";
          if (!DRIVE_LETTERS.includes(ltr) || used.has(ltr)) {
            ltr = DRIVE_LETTERS.find((l) => !used.has(l)) || "C:";
          }
          used.add(ltr);
          return {
            letter: ltr,
            size: d.size ?? "",
            unit: d.unit === "TB" ? "TB" : "GB",
          };
        });
        const pref = vm.hostPrefix || "WIN-DHSCS";
        const sfx = String(vm.hostSuffix ?? "").replace(/^-+/, "");
        let cleanHost = String(vm.hostName || "").trim();
        if (pref !== "Custom") {
          if (sfx) {
            cleanHost = `${pref}${sfx}`;
          } else if (cleanHost.startsWith(`${pref}-`)) {
            cleanHost = `${pref}${cleanHost.slice(pref.length + 1)}`;
          }
        }
        return {
          ...createEmptyVm(),
          ...vm,
          id: vm.id || `vm_${Date.now()}_${i}`,
          hostPrefix: pref,
          hostSuffix: sfx,
          hostName: cleanHost,
          drives,
          firewallPorts: DEFAULT_FIREWALL_PORTS,
        };
      },
    );
    return {
      ...base,
      ...rec,
      customer: { ...base.customer, ...(rec.customer || {}) },
      vms: safeVms,
      security: { ...base.security, ...(rec.security || {}) },
      acceptance: { ...base.acceptance, ...(rec.acceptance || {}) },
    };
  };

  // Always start at the very top of the form whenever any user logs in or switches role
  useEffect(() => {
    if (!isAuthenticated) return;
    const resetScrollTop = () => {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    };
    resetScrollTop();
    const rafId = requestAnimationFrame(resetScrollTop);
    const timerId = setTimeout(resetScrollTop, 120);
    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
    };
  }, [isAuthenticated, adminUser?.id, adminUser?.email, adminUser?.role]);

  // Load Sales VM Request Mode health check or Admin records from MongoDB
  useEffect(() => {
    if (!isAuthenticated) return;
    if (isSalesCreateMode) {
      vmApi
        .health()
        .then((h) => setDbStatus(h?.ok ? "online" : "offline"))
        .catch(() => setDbStatus("offline"));
      refreshStorage().catch(() => {});
      return;
    }

    refreshRecords()
      .then((list) => {
        const arr = Array.isArray(list) ? list : [];
        arr.forEach((r) => {
          if (r.notificationRead === false || r.status === "VM_REQUESTED") {
            seenNotifIdsRef.current.add(
              `${r.id}_${r.salesSubmittedAt || r.updatedAt || ""}`,
            );
          }
        });
        initialLoadDoneRef.current = true;
      })
      .catch((err) => {
        notify(`Connection error: ${err.message}`, "err");
      });

    refreshGoogleSheetConfig().catch(() => {});

    if (isSuperUser) {
      refreshUsers().then((uList) => {
        uList.forEach((u) => {
          if (u.status === "PENDING") seenPendingUserIdsRef.current.add(u.id);
        });
      });
    }
  }, [isAuthenticated, isSalesCreateMode, isSuperUser]);

  // Silent 15-second live polling in Admin mode to catch new Sales VM Creation Requests immediately
  useEffect(() => {
    if (!isAuthenticated || isSalesCreateMode) return;

    const intervalId = setInterval(async () => {
      if (mutatingRef.current) return;
      const seq = mutationSeqRef.current;
      try {
        const list = await vmApi.listVms();
        if (mutatingRef.current || seq !== mutationSeqRef.current) return;
        const arr = applyDeletionFilter(Array.isArray(list) ? list : []);
        setRecords(arr);
        setDbStatus("online");

        if (initialLoadDoneRef.current) {
          const freshNotifs = arr.filter((r) => {
            const isAlert = r.notificationRead === false;
            const key = `${r.id}_${r.salesSubmittedAt || r.updatedAt || ""}`;
            return isAlert && !seenNotifIdsRef.current.has(key);
          });
          if (freshNotifs.length > 0) {
            freshNotifs.forEach((r) => {
              seenNotifIdsRef.current.add(
                `${r.id}_${r.salesSubmittedAt || r.updatedAt || ""}`,
              );
            });
            const top = freshNotifs[0];
            notify(
              `🔔 ${top.notificationMessage || `New VM Request: ${top.customer?.name || top.id}`}`,
              "warn",
            );
          }
        }

        if (isSuperUser) {
          const uList = await vmApi.listUsers();
          const uArr = Array.isArray(uList) ? uList : [];
          setPortalUsers(uArr);
          const freshPendingUsers = uArr.filter(
            (u) =>
              u.status === "PENDING" &&
              !seenPendingUserIdsRef.current.has(u.id),
          );
          if (freshPendingUsers.length > 0) {
            freshPendingUsers.forEach((u) =>
              seenPendingUserIdsRef.current.add(u.id),
            );
            const firstU = freshPendingUsers[0];
            notify(
              `👤 New Google access request: ${firstU.name || firstU.email} (${firstU.email})`,
              "warn",
            );
          }
        }
      } catch (err) {
        if (err?.status === 401) {
          clearInterval(intervalId);
          if (typeof onLogout === "function") onLogout();
        }
        // silent poll failure — don't spam user
      }
    }, 15000);

    return () => clearInterval(intervalId);
  }, [isAuthenticated, isSalesCreateMode, isSuperUser]);

  const isSalesMode = false;
  const totalPages = useMemo(() => 4 + report.vms.length, [report.vms.length]);
  const totalSavedVms = useMemo(
    () => records.reduce((acc, r) => acc + (r.vms?.length || 1), 0),
    [records],
  );

  // Keep every Sales VM request visible in ALL Support & Super Admin panels until DELIVERED or cleared by Super Admin (Mark All Read).
  // Note: Mark All Read only clears notifications (notificationRead = true); pending deliveries stay in Admin Panel until actually DELIVERED.
  const adminNotifications = useMemo(() => {
    return (records || [])
      .filter((r) => {
        const isSalesReq = Boolean(
          r.status === "VM_REQUESTED" ||
          r.salesSubmittedAt ||
          r.salesSubmittedBy,
        );
        if (!isSalesReq) return false;
        const vms = Array.isArray(r.vms) && r.vms.length ? r.vms : [{}];
        const allDelivered =
          r.status === "DELIVERED" ||
          vms.every((v) => v?.status === "DELIVERED");
        return !allDelivered;
      })
      .sort(
        (a, b) =>
          new Date(b.salesSubmittedAt || b.updatedAt || 0).getTime() -
          new Date(a.salesSubmittedAt || a.updatedAt || 0).getTime(),
      );
  }, [records]);

  // Count total undelivered VMs across active requests so count drops as each VM is delivered and disappears at 0
  const pendingVmAlertCount = useMemo(() => {
    return adminNotifications.reduce((sum, r) => {
      const vms = Array.isArray(r.vms) && r.vms.length ? r.vms : [{}];
      const undelivered = vms.filter((v) => v?.status !== "DELIVERED").length;
      return sum + Math.max(undelivered, 0);
    }, 0);
  }, [adminNotifications]);

  const pendingAccessUsers = useMemo(
    () =>
      isSuperUser
        ? (portalUsers || []).filter((u) => u.status === "PENDING")
        : [],
    [portalUsers, isSuperUser],
  );

  const unreadNotificationCount = useMemo(
    () => pendingVmAlertCount + pendingAccessUsers.length,
    [pendingVmAlertCount, pendingAccessUsers],
  );

  const totalAlertCount = pendingVmAlertCount + pendingAccessUsers.length;

  const handlePreApproveUser = async ({
    email,
    name,
    username = "",
    password = "",
    role,
  }) => {
    try {
      const saved = await vmApi.preApproveUser({
        email,
        name,
        username,
        password,
        role,
      });
      await refreshUsers();
      notify(
        `Pre-approved ${saved.email} as ${role === "SALES" ? "Sales" : role === "SUPER_USER" ? "Super Admin" : "System Admin"}!`,
      );
      return true;
    } catch (err) {
      notify(err.message || "Failed to add user.", "err");
      return false;
    }
  };

  const OWNER_EMAIL = String(
    import.meta.env.VITE_OWNER_EMAIL || "tshubhamucem@gmail.com",
  )
    .trim()
    .toLowerCase();

  const isCurrentUserOwner = Boolean(
    adminUser?.isPrimarySuperAdmin ||
    String(adminUser?.email || "")
      .trim()
      .toLowerCase() === OWNER_EMAIL,
  );

  const handleUpdateUserAccess = async (id, patch) => {
    const target = (portalUsers || []).find((u) => u.id === id || u._id === id);
    const targetEmail = String(target?.email || "")
      .trim()
      .toLowerCase();
    const targetIsOwner = Boolean(
      target?.isPrimarySuperAdmin || targetEmail === OWNER_EMAIL,
    );
    if (targetIsOwner) {
      notify(
        "Project Owner account is protected and cannot be modified.",
        "err",
      );
      return;
    }
    if (!isCurrentUserOwner && target?.role === "SUPER_USER") {
      notify("Only the Project Owner can modify another Super Admin.", "err");
      return;
    }
    try {
      const updated = await vmApi.updateUserAccess(id, patch);
      await refreshUsers();
      const roleLabel =
        updated.role === "SALES"
          ? "Sales View"
          : updated.role === "SUPER_USER"
            ? "Super Admin"
            : updated.role === "USER"
              ? "System Admin"
              : "Pending";
      const isDeletePermOnly =
        patch &&
        (typeof patch.canDeleteAll === "boolean" ||
          typeof patch.canDeleteDelivered === "boolean") &&
        patch.role === undefined &&
        patch.status === undefined;
      notify(
        isDeletePermOnly
          ? patch.canDeleteAll || patch.canDeleteDelivered
            ? `Full VM delete access enabled for ${updated.name || updated.email} (Delivered VMs & Delete All).`
            : `Restricted ${updated.name || updated.email} to Saved / Draft VM deletion only.`
          : updated.status === "DISABLED"
            ? `Disabled access for ${updated.email}`
            : `Updated ${updated.email} → ${roleLabel} (${updated.status})`,
      );
    } catch (err) {
      notify(err.message || "Failed to update user access.", "err");
    }
  };

  const handleDeleteUser = async (id) => {
    const target = (portalUsers || []).find((u) => u.id === id || u._id === id);
    const targetEmail = String(target?.email || "")
      .trim()
      .toLowerCase();
    const targetIsOwner = Boolean(
      target?.isPrimarySuperAdmin || targetEmail === OWNER_EMAIL,
    );
    if (targetIsOwner) {
      notify("Project Owner account cannot be removed.", "err");
      return;
    }
    if (!isCurrentUserOwner && target?.role === "SUPER_USER") {
      notify("Only the Project Owner can remove another Super Admin.", "err");
      return;
    }
    try {
      const res = await vmApi.deleteUser(id);
      await refreshUsers();
      notify(`Removed user ${res?.email || ""}`, "warn");
    } catch (err) {
      notify(err.message || "Failed to delete user.", "err");
    }
  };

  const handleOpenNotificationRecord = async (rec) => {
    const norm = normalizeReport(rec);
    setReport(norm);
    setTestFillActive(false);
    setErrors({});
    setHasValidated(false);
    setIsDirty(false);
    closeAllModals();
    window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    notify(`Loaded ${rec.id}.`);
  };

  const handleMarkAllNotificationsRead = async () => {
    if (!isSuperUser) return;
    const prevRecords = records;
    // Instant UI clear of notifications (does NOT change VM delivery status in Admin Panel)
    setRecords((cur) => cur.map((r) => ({ ...r, notificationRead: true })));
    try {
      await vmApi.markAllNotificationsRead();
      await refreshRecords();
      notify("All alerts cleared.");
    } catch (err) {
      setRecords(prevRecords);
      notify(err.message, "err");
    } finally {
      mutatingRef.current = false;
    }
  };

  const isSectionShared = () => true;
  const isSectionLocked = () => false;
  const isFieldLocked = () => false;

  // === Customer Helpers ===
  const customer = report.customer;
  const updateCustomer = (key, val) =>
    setReport((r) => ({ ...r, customer: { ...r.customer, [key]: val } }));

  const handleAmChange = (val) => {
    const match = allAccountManagers.find((m) => m.name === val);
    setReport((r) => ({
      ...r,
      customer: {
        ...r.customer,
        accountManager: val,
        accountManagerEmail: match
          ? match.email
          : val === "Other"
            ? "Other"
            : "",
      },
    }));
  };

  const handleAmEmailChange = (val) => {
    const match = allAccountManagers.find((m) => m.email === val);
    setReport((r) => ({
      ...r,
      customer: {
        ...r.customer,
        accountManagerEmail: val,
        accountManager: match
          ? match.name
          : val === "Other"
            ? "Other"
            : r.customer.accountManager,
      },
    }));
  };

  const extraContacts = customer.extraContacts || [];
  const addExtraContact = () =>
    updateCustomer("extraContacts", [
      ...extraContacts,
      { label: "Alt Contact", phone: "", email: "" },
    ]);
  const updateExtraContact = (idx, key, val) =>
    updateCustomer(
      "extraContacts",
      extraContacts.map((item, i) =>
        i === idx ? { ...item, [key]: val } : item,
      ),
    );
  const removeExtraContact = (idx) =>
    updateCustomer(
      "extraContacts",
      extraContacts.filter((_, i) => i !== idx),
    );

  // === VM Helpers ===
  const updateVm = (vmIndex, key, val) => {
    if (key === "firewallPorts") return; // Fixed non-editable field
    setReport((r) => ({
      ...r,
      vms: r.vms.map((item, i) =>
        i === vmIndex ? { ...item, [key]: val } : item,
      ),
    }));
  };

  const updateVmDrive = (vmIndex, driveIdx, key, val) => {
    setReport((r) => ({
      ...r,
      vms: r.vms.map((item, i) =>
        i === vmIndex
          ? {
              ...item,
              drives: item.drives.map((d, di) =>
                di === driveIdx ? { ...d, [key]: val } : d,
              ),
            }
          : item,
      ),
    }));
  };

  const addVmDrive = (vmIndex) => {
    const vm = report.vms[vmIndex];
    const used = new Set(vm.drives.map((d) => d.letter));
    const nextLetter = DRIVE_LETTERS.find((l) => !used.has(l));
    if (!nextLetter) {
      notify("All drive letters (A: to Z:) are already added.", "warn");
      return;
    }
    updateVm(vmIndex, "drives", [
      ...vm.drives,
      { letter: nextLetter, size: "", unit: "GB" },
    ]);
  };

  const removeVmDrive = (vmIndex, driveIdx) => {
    const vm = report.vms[vmIndex];
    if (vm.drives.length <= 1) return;
    updateVm(
      vmIndex,
      "drives",
      vm.drives.filter((_, di) => di !== driveIdx),
    );
  };

  const addCountryPreset = (vmIndex, country) => {
    if (!country) return;
    const vm = report.vms[vmIndex];
    const current = String(vm.countriesAllowed || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!current.includes(country)) {
      updateVm(vmIndex, "countriesAllowed", [...current, country].join(", "));
    }
  };

  // === Security & Acceptance Helpers ===
  const security = report.security;
  const updateSecurity = (key, val) =>
    setReport((r) => ({ ...r, security: { ...r.security, [key]: val } }));

  const backupSchedule = security.backupSchedule || {
    retentionDays: 7,
    copiesPerDay: 3,
    startHour: 0,
    intervalHours: 6,
  };

  const updateBackupSchedule = (patch) => {
    const merged = { ...backupSchedule, ...patch };
    if (merged.copiesPerDay <= 1) {
      merged.intervalHours = 0;
    } else {
      const valid = getValidBackupIntervals(merged.copiesPerDay);
      if (!valid.includes(merged.intervalHours)) {
        merged.intervalHours = getBestBackupInterval(merged.copiesPerDay);
      }
    }
    const policyText = formatBackupPolicy(merged);
    setReport((r) => ({
      ...r,
      security: {
        ...r.security,
        backupSchedule: merged,
        backupPolicy: policyText,
      },
    }));
  };

  const acceptance = report.acceptance;
  const updateAcceptance = (key, val) =>
    setReport((r) => ({ ...r, acceptance: { ...r.acceptance, [key]: val } }));

  // === Signature Canvas Handlers ===
  const getSigPos = (e) => {
    const rect = sigCanvasRef.current.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: ((clientX - rect.left) / rect.width) * sigCanvasRef.current.width,
      y: ((clientY - rect.top) / rect.height) * sigCanvasRef.current.height,
    };
  };

  const startSigDraw = (e) => {
    if (
      isSectionLocked("acceptance") ||
      isFieldLocked("acceptance.signatureDataUrl")
    )
      return;
    if (e.pointerId !== undefined && sigCanvasRef.current?.setPointerCapture) {
      try {
        sigCanvasRef.current.setPointerCapture(e.pointerId);
      } catch {}
    }
    sigDrawingRef.current = true;
    const ctx = sigCanvasRef.current.getContext("2d");
    const { x, y } = getSigPos(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const moveSigDraw = (e) => {
    if (
      !sigDrawingRef.current ||
      isSectionLocked("acceptance") ||
      isFieldLocked("acceptance.signatureDataUrl")
    )
      return;
    const ctx = sigCanvasRef.current.getContext("2d");
    const { x, y } = getSigPos(e);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#141414";
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const endSigDraw = () => {
    if (!sigDrawingRef.current) return;
    sigDrawingRef.current = false;
    updateAcceptance(
      "signatureDataUrl",
      sigCanvasRef.current.toDataURL("image/png"),
    );
  };

  const clearSig = () => {
    const ctx = sigCanvasRef.current.getContext("2d");
    ctx.clearRect(
      0,
      0,
      sigCanvasRef.current.width,
      sigCanvasRef.current.height,
    );
    updateAcceptance("signatureDataUrl", "");
  };

  const handleSigUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () =>
      updateAcceptance("signatureDataUrl", String(reader.result || ""));
    reader.readAsDataURL(file);
  };

  const buildMongoPayload = (rawReport, extraMeta = {}) => {
    const normalized = normalizeReport(rawReport);
    const c = normalized.customer || {};
    const { signatureDataUrl: _omitSig, ...acceptanceWithoutSignature } =
      normalized.acceptance || {};
    const resolvedDhsRep =
      normalized.dhsRepresentative ||
      normalized.acceptance?.dhsRep ||
      normalized.acceptance?.representativeName ||
      c.dhsRepresentative ||
      "";
    return {
      ...normalized,
      ...extraMeta,
      dhsRepresentative: resolvedDhsRep,
      salesSubmittedBy:
        rawReport?.salesSubmittedBy || normalized.salesSubmittedBy || "",
      salesSubmittedAt:
        rawReport?.salesSubmittedAt || normalized.salesSubmittedAt || null,
      notificationRead:
        typeof rawReport?.notificationRead === "boolean"
          ? rawReport.notificationRead
          : normalized.notificationRead,
      customer: {
        ...c,
        fullName: `${c.title || ""} ${c.name || ""}`.trim(),
        resolvedAccountManager:
          c.accountManager === "Other"
            ? c.accountManagerOther
            : c.accountManager,
        resolvedAccountManagerEmail:
          c.accountManagerEmail === "Other"
            ? c.accountManagerEmailOther
            : c.accountManagerEmail,
      },
      vms: (normalized.vms || []).map((vm) => ({
        ...vm,
        resolvedOs: vm.os === "Other" ? vm.osOther : vm.os,
        resolvedCpu: vm.cpu === "Other" ? vm.cpuOther : vm.cpu,
        resolvedRam: vm.ram === "Other" ? vm.ramOther : vm.ram,
        totalStorage: calcTotalStorage(vm.drives),
      })),
      acceptance: acceptanceWithoutSignature,
    };
  };

  const handleSalesCreateSubmit = async () => {
    if (!runStrictValidation({ showDialog: true })) return;
    const startedAt = Date.now();
    setSalesSubmitting(true);
    try {
      const payload = buildMongoPayload(report);
      const submittedBy = adminUser?.email
        ? `${adminUser.name || adminUser.email} (${adminUser.email})`
        : adminUser?.name ||
          adminUser?.username ||
          payload.customer?.resolvedAccountManager ||
          payload.customer?.accountManager ||
          "Sales Team";
      const created = await vmApi.createSalesRequest(payload, submittedBy);
      await waitMinLoader(startedAt, 900);
      setDbStatus("online");
      setSalesSubmittedResult(created);
      setActiveModal("sales-submitted");
      notify(`Request ${created.id} submitted.`);
    } catch (err) {
      if (err?.isNetworkError !== false) setDbStatus("offline");
      notify(`Failed to submit request: ${err.message}`, "err");
    } finally {
      await waitMinLoader(startedAt, 550);
      setSalesSubmitting(false);
    }
  };

  // Helper: preserve all non-empty local/Sales details when merging server response or test fill
  const mergeKeepFilled = (baseObj = {}, incomingObj = {}) => {
    const out = { ...(baseObj || {}) };
    Object.entries(incomingObj || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") {
        out[k] = v;
      } else if (out[k] === undefined) {
        out[k] = v;
      }
    });
    return out;
  };

  const handleSave = async () => {
    if (isSalesCreateMode) {
      await handleSalesCreateSubmit();
      return;
    }
    if (saving) return;
    // Partial Save enabled: save whatever fields are filled to MongoDB without blocking on required fields
    setErrors({});
    setHasValidated(false);
    const startedAt = Date.now();
    setSaving(true);

    const payloadToSave = buildMongoPayload(report);
    console.log("DHS MONGODB SAVE PAYLOAD:", payloadToSave);

    try {
      const existingRec = report.id
        ? records.find((r) => (r.id || r.recordId) === report.id)
        : null;
      const effectiveSaveStatus =
        existingRec?.status === "DELIVERED" && !isSuperUser
          ? "DELIVERED"
          : payloadToSave.status === "VM_REQUESTED"
            ? "SAVED"
            : payloadToSave.status || "SAVED";
      mutationSeqRef.current += 1;
      mutatingRef.current = true;
      const saved = await vmApi.saveVm(payloadToSave, effectiveSaveStatus);
      const localSig = report.acceptance?.signatureDataUrl || "";
      const mergedVms =
        Array.isArray(saved?.vms) && saved.vms.length
          ? saved.vms.map((sv, idx) => {
              const localVm = payloadToSave.vms?.[idx] || {};
              const mergedVm = mergeKeepFilled(localVm, sv);
              const localDrivesHasSize =
                Array.isArray(localVm.drives) &&
                localVm.drives.some((d) => String(d?.size || "").trim() !== "");
              const serverDrivesHasSize =
                Array.isArray(sv?.drives) &&
                sv.drives.some((d) => String(d?.size || "").trim() !== "");
              mergedVm.drives = serverDrivesHasSize
                ? sv.drives
                : localDrivesHasSize
                  ? localVm.drives
                  : sv?.drives || localVm.drives;
              return mergedVm;
            })
          : payloadToSave.vms;

      const mergedSaved = normalizeReport({
        ...payloadToSave,
        ...(saved || {}),
        customer: mergeKeepFilled(payloadToSave.customer, saved?.customer),
        security: mergeKeepFilled(payloadToSave.security, saved?.security),
        acceptance: {
          ...mergeKeepFilled(payloadToSave.acceptance, saved?.acceptance),
          signatureDataUrl: localSig,
        },
        vms: mergedVms,
        dhsRepresentative:
          saved?.dhsRepresentative || payloadToSave.dhsRepresentative || "",
        salesSubmittedBy:
          saved?.salesSubmittedBy || payloadToSave.salesSubmittedBy || "",
        salesSubmittedAt:
          saved?.salesSubmittedAt || payloadToSave.salesSubmittedAt || null,
      });
      await waitMinLoader(startedAt, 900);
      setReport(mergedSaved);
      mutatingRef.current = false;
      await refreshRecords();
      setIsDirty(false);
      setDbStatus("online");
      notify(`Saved ${saved.id}.`, "ok");
    } catch (err) {
      if (err?.isNetworkError !== false) {
        setDbStatus("offline");
      }
      console.error("MongoDB save error:", err);
      setDbErrorModal({
        title: "Save Failed",
        message: err?.message || "Server not reachable.",
        hint:
          err?.isNetworkError !== false
            ? "Server is offline. Please start the backend service and retry."
            : "Could not save this record. Please check the error above and try again.",
      });
      setActiveModal("db-error");
    } finally {
      await waitMinLoader(startedAt, 500);
      mutatingRef.current = false;
      setSaving(false);
    }
  };

  // === TEMPORARY TEST AUTO-FILL HELPERS (Remove after testing) ===
  const lastTestIdxRef = useRef(-1);

  const buildUniqueRandomVm = (
    existingVms = [],
    savedRecords = [],
    preferredIdx = null,
  ) => {
    const usedPubIps = new Set();
    const usedPrivIps = new Set();
    const usedHosts = new Set();
    const usedCustIds = new Set();

    existingVms.forEach((v) => {
      if (v.publicIp) usedPubIps.add(String(v.publicIp).trim().toLowerCase());
      if (v.privateIp)
        usedPrivIps.add(String(v.privateIp).trim().toLowerCase());
      if (v.hostName) usedHosts.add(String(v.hostName).trim().toLowerCase());
      if (v.customerId)
        usedCustIds.add(String(v.customerId).trim().toLowerCase());
    });
    savedRecords.forEach((rec) => {
      (rec.vms || []).forEach((v) => {
        if (v.publicIp) usedPubIps.add(String(v.publicIp).trim().toLowerCase());
      });
    });

    let poolIdx =
      typeof preferredIdx === "number" &&
      preferredIdx >= 0 &&
      preferredIdx < TEST_DATA.length
        ? preferredIdx
        : Math.floor(Math.random() * TEST_DATA.length);
    if (preferredIdx === null && TEST_DATA.length > 1) {
      const usedOs = new Set(existingVms.map((v) => String(v.os || "")));
      for (let tries = 0; tries < 10; tries++) {
        if (!usedOs.has(TEST_DATA[poolIdx].vms[0].os)) break;
        poolIdx = Math.floor(Math.random() * TEST_DATA.length);
      }
    }
    const tpl = JSON.parse(JSON.stringify(TEST_DATA[poolIdx].vms[0]));

    // Guarantee unique Public IP
    let pubIp = tpl.publicIp;
    let guard = 0;
    while (usedPubIps.has(pubIp.toLowerCase()) && guard < 200) {
      const oct3 = 65 + Math.floor(Math.random() * 140);
      const oct4 = 15 + Math.floor(Math.random() * 225);
      pubIp = `103.255.${oct3}.${oct4}`;
      guard++;
    }

    // Guarantee unique Private IP
    let privIp = tpl.privateIp;
    guard = 0;
    while (usedPrivIps.has(privIp.toLowerCase()) && guard < 200) {
      const oct3 = 20 + Math.floor(Math.random() * 180);
      const oct4 = 15 + Math.floor(Math.random() * 225);
      privIp = `10.10.${oct3}.${oct4}`;
      guard++;
    }

    // Guarantee unique Hostname (format: WIN-DHSCS6789 / LNX-DHSCS8902 / DHS-VM1234 — no hyphen before suffix)
    const prefix = tpl.hostPrefix || "WIN-DHSCS";
    let suffix = String(Math.floor(1000 + Math.random() * 9000));
    let hostName =
      prefix === "Custom" ? `${tpl.hostName}${suffix}` : `${prefix}${suffix}`;
    guard = 0;
    while (usedHosts.has(hostName.toLowerCase()) && guard < 200) {
      suffix = String(Math.floor(1000 + Math.random() * 9000));
      hostName =
        prefix === "Custom" ? `${tpl.hostName}${suffix}` : `${prefix}${suffix}`;
      guard++;
    }

    // Guarantee unique Customer ID
    let custId =
      tpl.customerId || `CUST-${1000 + Math.floor(Math.random() * 8999)}`;
    guard = 0;
    while (usedCustIds.has(custId.toLowerCase()) && guard < 200) {
      custId = `CUST-${1000 + Math.floor(Math.random() * 8999)}`;
      guard++;
    }

    // Ensure drive letters strictly A:–Z:
    const usedLetters = new Set();
    const cleanDrives = (tpl.drives || []).map((d) => {
      let ltr = d.letter;
      if (!DRIVE_LETTERS.includes(ltr) || usedLetters.has(ltr)) {
        ltr = DRIVE_LETTERS.find((l) => !usedLetters.has(l)) || "C:";
      }
      usedLetters.add(ltr);
      return { letter: ltr, size: d.size, unit: d.unit === "TB" ? "TB" : "GB" };
    });

    return {
      ...createEmptyVm(),
      ...tpl,
      id: `vm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      hostPrefix: prefix,
      hostSuffix: suffix,
      hostName,
      publicIp: pubIp,
      privateIp: privIp,
      customerId: custId,
      drives: cleanDrives,
      firewallPorts: DEFAULT_FIREWALL_PORTS, // Always fixed
    };
  };

  const handleAddVm = () => {
    closeAllModals();
    const rawNextVm =
      testButtonsEnabled && testFillActive
        ? buildUniqueRandomVm(report.vms, records)
        : createEmptyVm();
    const nextVm =
      testButtonsEnabled && testFillActive && isSalesCreateMode
        ? {
            ...rawNextVm,
            hostName: "",
            hostSuffix: "",
            publicIp: "",
            privateIp: "",
            customerId: "",
            username: "",
            password: "",
            adminUser: "",
            adminPassword: "",
          }
        : rawNextVm;
    setReport((prev) => ({ ...prev, vms: [...prev.vms, nextVm] }));
    setScrollToVmId(nextVm.id);
    notify("Added new VM.");
  };

  const mergeFillEmptyOnly = (existing = {}, fillData = {}) => {
    const out = { ...(existing || {}) };
    Object.entries(fillData || {}).forEach(([k, v]) => {
      if (k === "drives") {
        const hasExistingSize =
          Array.isArray(existing?.drives) &&
          existing.drives.some((d) => String(d?.size || "").trim() !== "");
        if (!hasExistingSize) out.drives = v;
        return;
      }
      const cur = existing?.[k];
      const isEmpty =
        cur === undefined ||
        cur === null ||
        (typeof cur === "string" && cur.trim() === "");
      if (isEmpty) {
        out[k] = v;
      }
    });
    return out;
  };

  const handleFillSingleVmTest = (vmIndex) => {
    if (!testButtonsEnabled) return;
    if (!Array.isArray(TEST_DATA) || TEST_DATA.length === 0) return;
    const others = report.vms.filter((_, i) => i !== vmIndex);
    const rawVm = buildUniqueRandomVm(others, records);
    const freshVm = isSalesCreateMode
      ? {
          ...rawVm,
          hostName: "",
          hostSuffix: "",
          publicIp: "",
          privateIp: "",
          customerId: "",
          username: "",
          password: "",
          adminUser: "",
          adminPassword: "",
        }
      : rawVm;
    setReport((prev) => ({
      ...prev,
      vms: prev.vms.map((item, i) =>
        i === vmIndex
          ? { ...mergeFillEmptyOnly(item, freshVm), id: item.id }
          : item,
      ),
    }));
    notify(`VM ${vmIndex + 1} empty fields filled.`);
  };

  const handleRemoveVm = (idx) => {
    if (report.vms.length <= 1) return;
    setReport((prev) => ({
      ...prev,
      vms: prev.vms.filter((_, i) => i !== idx),
    }));
  };

  const executeReset = async () => {
    setReport(createCleanInitialReport());
    setFocusedVmId(null);
    setErrors({});
    setHasValidated(false);
    setTestFillActive(false);
    setIsDirty(false);
    notify("Form reset to blank.", "warn");
  };

  const handleReset = () => {
    closeAllModals(true);
    setConfirmModal({
      title: "Reset Delivery Sheet",
      message:
        "Are you sure you want to clear all fields back to blank? Unsaved edits will be discarded.",
      confirmLabel: "Yes, Reset Form",
      danger: true,
      onConfirm: executeReset,
    });
    setActiveModal("confirm");
  };

  const handleAutoFillTest = () => {
    if (!testButtonsEnabled) return;
    if (!Array.isArray(TEST_DATA) || TEST_DATA.length === 0) return;
    let idx = Math.floor(Math.random() * TEST_DATA.length);
    if (TEST_DATA.length > 1 && idx === lastTestIdxRef.current) {
      idx = (idx + 1) % TEST_DATA.length;
    }
    lastTestIdxRef.current = idx;
    const sample = JSON.parse(JSON.stringify(TEST_DATA[idx]));

    // Fill every existing VM slot with distinct unique VM data under this SAME customer
    const targetVmCount = Math.max(1, report.vms.length);
    const builtVms = [];
    for (let i = 0; i < targetVmCount; i++) {
      builtVms.push(
        buildUniqueRandomVm(builtVms, records, i === 0 ? idx : null),
      );
    }

    const base = createCleanInitialReport();
    const finalCustomer = isSalesCreateMode
      ? { ...base.customer, ...sample.customer, deliveryDate: "" }
      : { ...base.customer, ...sample.customer };
    const finalVms = isSalesCreateMode
      ? builtVms.map((v) => ({
          ...v,
          hostName: "",
          hostSuffix: "",
          publicIp: "",
          privateIp: "",
          customerId: "",
          username: "",
          password: "",
          adminUser: "",
          adminPassword: "",
        }))
      : builtVms;

    const isExistingSalesOrSaved = Boolean(
      !isSalesCreateMode &&
      (report.id || report.salesSubmittedAt || report.salesSubmittedBy),
    );
    if (isExistingSalesOrSaved) {
      setReport((prev) => ({
        ...prev,
        customer: mergeFillEmptyOnly(prev.customer, finalCustomer),
        vms: (prev.vms || []).map((item, i) => ({
          ...mergeFillEmptyOnly(item, finalVms[i] || finalVms[0]),
          id: item.id,
        })),
        security: mergeFillEmptyOnly(prev.security, sample.security),
        acceptance: mergeFillEmptyOnly(prev.acceptance, sample.acceptance),
      }));
    } else {
      setReport({
        ...base,
        customer: finalCustomer,
        vms: finalVms,
        security: { ...base.security, ...sample.security },
        acceptance: isSalesCreateMode
          ? base.acceptance
          : { ...base.acceptance, ...sample.acceptance },
      });
    }
    setErrors({});
    setHasValidated(false);
    setTestFillActive(true);
    closeAllModals();
    notify(
      `Auto-filled Test Data #${idx + 1}/${TEST_DATA.length} (${sample.customer.name}) — ${builtVms.length} unique VM${builtVms.length > 1 ? "s" : ""}`,
    );
  };

  const executeDeleteAll = async () => {
    mutationSeqRef.current += 1;
    mutatingRef.current = true;
    const prevRecords = records;
    prevRecords.forEach((r) => {
      const rid = String(r?.id || r?.recordId || r?._id || "");
      if (rid) recentlyDeletedIdsRef.current.set(rid, Date.now());
    });
    // Instant UI removal (optimistic update)
    setRecords([]);
    seenNotifIdsRef.current.clear();
    setReport(createCleanInitialReport());
    setErrors({});
    setHasValidated(false);
    setTestFillActive(false);
    setIsDirty(false);

    if (excelHandleRef.current) {
      await ensureExcelWritePermission();
    }
    let dbDeleted = false;
    try {
      await vmApi.deleteAllVms();
      dbDeleted = true;
      refreshStorage();
      if (excelHandleRef.current) {
        writeExcelToLinkedFile([], { requestPerm: true }).catch(() => {});
      }
      notify("All records deleted.", "warn");
    } catch (err) {
      if (!dbDeleted) {
        recentlyDeletedIdsRef.current.clear();
        setRecords(prevRecords);
      }
      notify(err.message, "err");
    } finally {
      mutatingRef.current = false;
    }
  };

  const handleDeleteAll = () => {
    const cameFromAdmin = activeModal === "admin";
    closeAllModals(true);
    setConfirmModal({
      title: "Delete All Saved Records",
      message: "This will permanently delete all saved VM records. Continue?",
      confirmLabel: "Yes, Delete All",
      danger: true,
      returnTo: cameFromAdmin ? "admin" : null,
      onConfirm: executeDeleteAll,
    });
    setActiveModal("confirm");
  };

  const handleRequestLogout = () => {
    if (!onLogout) return;
    closeAllModals(true);
    setConfirmModal({
      title: "Sign Out of DHS Portal",
      message:
        "Are you sure you want to sign out? You will need to sign in again to access Admin features.",
      confirmLabel: "Yes, Logout",
      danger: true,
      onConfirm: () => onLogout(),
    });
    setActiveModal("confirm");
  };

  const mergeRecordIntoList = (list, rec) => {
    const base = Array.isArray(list) ? list.slice() : [];
    if (!rec) return base;
    const id = rec.id || rec.recordId;
    const idx = id ? base.findIndex((r) => (r.id || r.recordId) === id) : -1;
    if (idx >= 0) base[idx] = rec;
    else base.push(rec);
    return base;
  };

  // Call inside a user click/change gesture BEFORE async API calls so Chrome/Edge keeps permission prompt alive
  const ensureExcelWritePermission = async () => {
    const handle = excelHandleRef.current;
    if (!handle) return false;
    try {
      if (typeof handle.queryPermission === "function") {
        let perm = await handle.queryPermission({ mode: "readwrite" });
        if (
          perm !== "granted" &&
          typeof handle.requestPermission === "function"
        ) {
          perm = await handle.requestPermission({ mode: "readwrite" });
        }
        return perm === "granted";
      }
      return true;
    } catch {
      return false;
    }
  };

  const writeExcelToLinkedFile = async (list, { requestPerm = false } = {}) => {
    if (!localExcelEnabled) return { ok: false, reason: "disabled" };
    const handle = excelHandleRef.current;
    if (!handle) return { ok: false, reason: "no-handle" };
    try {
      let perm = "granted";
      if (typeof handle.queryPermission === "function") {
        perm = await handle.queryPermission({ mode: "readwrite" });
        if (
          perm !== "granted" &&
          requestPerm &&
          typeof handle.requestPermission === "function"
        ) {
          perm = await handle.requestPermission({ mode: "readwrite" });
        }
      }
      if (perm !== "granted") {
        return { ok: false, reason: "permission" };
      }

      const deliveredOnly = filterDeliveredForExcel(list);
      const removeDeletedRows = Boolean(
        dbStorage?.removeDeletedFromSheets ?? googleSheetConfig?.removeDeletedFromSheets
      );
      let existingRows = [];
      if (!removeDeletedRows && typeof handle.getFile === "function") {
        try {
          const currentFile = await handle.getFile();
          existingRows = await readExcelRowsFromFile(currentFile);
        } catch {
          existingRows = [];
        }
      }
      const { blob, count } = await buildMasterExcelBlob(deliveredOnly, {
        existingRows,
        removeDeletedRows,
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return { ok: true, count, name: handle.name || excelFileName };
    } catch (err) {
      return {
        ok: false,
        reason: "locked",
        error: err?.message || "File write failed",
      };
    }
  };

  // Return ONLY real MongoDB-saved records (with valid DHS-YYYY-XXXXXX IDs — NEVER unsaved LOCAL- IDs)
  const getSavedDbRecordsForExcel = async () => {
    try {
      const fresh = await refreshRecords();
      if (Array.isArray(fresh)) {
        return filterDeliveredForExcel(fresh);
      }
    } catch {
      // fall back to cached MongoDB records already loaded in state
    }
    return (records || []).filter((r) => {
      const id = String(r?.id || r?.recordId || "").trim();
      return id && !id.startsWith("LOCAL-");
    });
  };

  // Link an existing local Excel (.xlsx) — strictly verifies that the workbook is completely BLANK before linking
  const handleLinkExistingExcel = async ({ resumePending = false } = {}) => {
    if (!window.showOpenFilePicker) {
      notify(
        "Direct local Excel linking requires Chrome or Edge on PC.",
        "warn",
      );
      return false;
    }
    try {
      const [handle] = await window.showOpenFilePicker({
        types: EXCEL_PICKER_TYPES,
        multiple: false,
      });

      const selectedFile = await handle.getFile();
      const blank = await isExcelFileBlank(selectedFile);

      if (!blank) {
        setNonBlankFileName(handle.name || "selected workbook");
        setActiveModal("excel-nonblank");
        return false;
      }

      let granted = true;
      if (typeof handle.requestPermission === "function") {
        granted =
          (await handle.requestPermission({ mode: "readwrite" })) === "granted";
      }
      if (!granted) {
        notify(`Write permission was denied for ${handle.name}.`, "warn");
        return false;
      }

      excelHandleRef.current = handle;
      setExcelFileName(handle.name);
      await saveExcelHandleToDb(handle);

      if (resumePending && pendingDownload) {
        const nextJob = pendingDownload;
        setPendingDownload(null);
        if (nextJob.source === "admin") {
          setActiveModal("admin");
        } else {
          closeAllModals();
        }
        notify(`Linked ${handle.name}. Starting download...`);
        await resumePendingDownloadJob(nextJob, { skipExcel: false });
        return true;
      }

      const savedDbList = await getSavedDbRecordsForExcel();
      const syncRes = await writeExcelToLinkedFile(savedDbList, {
        requestPerm: true,
      });
      if (syncRes.ok) {
        notify(`Linked & synced ${handle.name} (${syncRes.count} rows).`);
      } else if (syncRes.reason === "locked") {
        notify(`Close ${handle.name} in Excel, then click Sync.`, "warn");
      } else {
        notify(`Linked blank local Excel: ${handle.name}`);
      }
      return true;
    } catch {
      // user cancelled picker
      return false;
    }
  };

  const handleSyncLinkedExcelNow = async () => {
    if (excelActionBusy) return;
    if (!excelHandleRef.current) {
      notify("Link an existing blank Excel (.xlsx) workbook first.", "warn");
      return;
    }
    setExcelActionBusy("sync");
    const startedAt = Date.now();
    try {
      const savedDbList = await getSavedDbRecordsForExcel();
      const res = await writeExcelToLinkedFile(savedDbList, {
        requestPerm: true,
      });
      const elapsed = Date.now() - startedAt;
      if (elapsed < 550) await new Promise((r) => setTimeout(r, 550 - elapsed));
      if (res.ok) {
        notify(`Excel synced (${res.count} rows).`);
      } else if (res.reason === "locked") {
        notify(
          `Close ${excelFileName || "Excel file"} first, then click Sync.`,
          "warn",
        );
      } else {
        notify(
          "Write permission denied. Click Link Existing Excel (.xlsx) again.",
          "warn",
        );
      }
    } catch (err) {
      notify(err?.message || "Failed to sync Excel file.", "err");
    } finally {
      setExcelActionBusy("");
    }
  };

  const handleCreateMasterExcel = async ({ resumePending = false } = {}) => {
    if (window.showSaveFilePicker) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: `DHS-Master-VM-Log-${new Date().toISOString().slice(0, 10)}.xlsx`,
          types: EXCEL_PICKER_TYPES,
        });
        if (typeof handle.requestPermission === "function") {
          await handle.requestPermission({ mode: "readwrite" });
        }
        excelHandleRef.current = handle;
        setExcelFileName(handle.name);
        await saveExcelHandleToDb(handle);

        if (resumePending && pendingDownload) {
          const nextJob = pendingDownload;
          setPendingDownload(null);
          if (nextJob.source === "admin") {
            setActiveModal("admin");
          } else {
            closeAllModals();
          }
          notify(`Created ${handle.name}. Starting download...`);
          await resumePendingDownloadJob(nextJob, { skipExcel: false });
          return true;
        }

        const savedDbList = await getSavedDbRecordsForExcel();
        const { blob, count } = await buildMasterExcelBlob(savedDbList);
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        notify(`Created ${handle.name} (${count} rows).`);
        return true;
      } catch {
        return false;
      }
    }
    const savedDbList = await getSavedDbRecordsForExcel();
    await exportRecordsToExcel(savedDbList);
    notify("Downloaded Master Excel (.xlsx)!");
    if (resumePending && pendingDownload) {
      const nextJob = pendingDownload;
      setPendingDownload(null);
      if (nextJob.source === "admin") {
        setActiveModal("admin");
      } else {
        closeAllModals();
      }
      await resumePendingDownloadJob(nextJob, { skipExcel: true });
    }
    return true;
  };

  const handleUnlinkExcel = async () => {
    if (excelActionBusy) return;
    setExcelActionBusy("unlink");
    const startedAt = Date.now();
    try {
      await clearExcelHandleFromDb();
      const elapsed = Date.now() - startedAt;
      if (elapsed < 450) await new Promise((r) => setTimeout(r, 450 - elapsed));
      excelHandleRef.current = null;
      setExcelFileName("");
      notify("Unlinked local Excel file.", "warn");
    } finally {
      setExcelActionBusy("");
    }
  };

  const postExportActions = async (
    downloadSummaryMsg = "",
    downloadMeta = {},
    { skipExcel = false, reportSnapshot = null } = {},
  ) => {
    const nowIso = new Date().toISOString();
    const baseSnapshot = reportSnapshot || report;
    const todayStr = new Date().toISOString().slice(0, 10);
    const stampedSnapshot = {
      ...baseSnapshot,
      customer: {
        ...(baseSnapshot.customer || {}),
        deliveryDate: baseSnapshot.customer?.deliveryDate || todayStr,
      },
      vms: (baseSnapshot.vms || []).map((v) => ({
        ...v,
        status: "DELIVERED",
        deliveredAt: nowIso,
      })),
    };
    const payloadToSave = buildMongoPayload(stampedSnapshot, {
      status: "DELIVERED",
      deliveredAt: nowIso,
      lastDownloadedFormat: downloadMeta.format || "pdf",
      lastDownloadedFiles: downloadMeta.files || [],
    });

    console.log("DHS DOWNLOAD → MONGODB SAVE PAYLOAD:", payloadToSave);

    let dbSavedRecord = null;
    let updatedList = [];

    try {
      const saved = await vmApi.saveVm(payloadToSave, "DELIVERED");
      if (!saved?.id) {
        throw new Error("Server did not return a Record ID.");
      }
      dbSavedRecord = saved;
      setDbStatus("online");
      const localSig =
        (reportSnapshot || report)?.acceptance?.signatureDataUrl || "";
      setReport({
        ...saved,
        acceptance: { ...(saved.acceptance || {}), signatureDataUrl: localSig },
      });
      const fresh = await refreshRecords();
      updatedList =
        Array.isArray(fresh) && fresh.length
          ? fresh
          : mergeRecordIntoList(records, saved);
      setIsDirty(false);
      console.log("DHS SAVED IN MONGODB:", saved);
    } catch (err) {
      if (err?.isNetworkError !== false) {
        setDbStatus("offline");
      }
      const dbSaveError = err?.message || "Server connection failed";
      console.error("MongoDB auto-save on download failed:", err);
      setDbErrorModal({
        title: "Save Failed",
        message: dbSaveError,
        hint:
          err?.isNetworkError !== false
            ? "Server is offline. Your form data is safe — click Retry Save once connected."
            : "Save failed. Your form data has been kept intact.",
      });
      setActiveModal("db-error");
      return;
    }

    // Only write to Excel AFTER MongoDB confirms the real DHS-YYYY-XXXXXX Record ID
    let excelStatusNote = "";
    if (options.autoExcelOnPdf && !skipExcel) {
      if (excelHandleRef.current) {
        const res = await writeExcelToLinkedFile(updatedList, {
          requestPerm: false,
        });
        if (res.ok) {
          excelStatusNote = `Updated SAME Excel: ${res.name} (${res.count} VM rows)`;
        } else if (res.reason === "permission") {
          excelStatusNote = `Excel permission needed: open Features → click Sync Now to update ${excelFileName || "linked file"}.`;
        } else if (res.reason === "locked") {
          excelStatusNote = `Close ${excelFileName || "Excel file"} in Excel first, then click Features → Sync Now.`;
        }
      } else {
        await exportRecordsToExcel(filterDeliveredForExcel(updatedList));
        excelStatusNote = "Downloaded Master Excel (.xlsx)";
      }
    }

    const dbNote = "";
    const combinedMsg =
      excelStatusNote.includes("Close ") ||
      excelStatusNote.includes("permission")
        ? `${downloadSummaryMsg} (${excelStatusNote})`
        : downloadSummaryMsg;
    const toastType =
      excelStatusNote.includes("Close ") ||
      excelStatusNote.includes("permission")
        ? "warn"
        : "ok";
    if (combinedMsg) {
      notify(combinedMsg, toastType);
    }

    if (options.autoResetAfterDownload) {
      setReport(createCleanInitialReport());
      setErrors({});
      setHasValidated(false);
      setTestFillActive(false);
      setIsDirty(false);
    }
  };

  const executeDownloadExport = async (
    format,
    passwordProtected,
    { skipExcel = false } = {},
  ) => {
    const firstMobileClean = getFirstMobilePassword(report);

    if (options.autoExcelOnPdf && !skipExcel && excelHandleRef.current) {
      try {
        const perm = await excelHandleRef.current.queryPermission?.({
          mode: "readwrite",
        });
        if (perm !== "granted") {
          await excelHandleRef.current.requestPermission?.({
            mode: "readwrite",
          });
        }
      } catch {
        // handled cleanly in postExportActions
      }
    }

    const startedAt = Date.now();
    setExportLabel(
      format === "pdf" ? "Generating PDF..." : "Generating PNG...",
    );
    setExporting(true);
    try {
      const splitPerVm =
        report.vms.length > 1 && multiVmDownloadMode === "separate";
      const normalized = normalizeReport(report);
      let exportContainer = undefined;
      if (focusedVmId && normalized.vms.length > 1) {
        setAdminExportReport(normalized);
        await new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        );
        await new Promise((r) => setTimeout(r, 120));
        if (adminExportStageRef.current) {
          exportContainer = adminExportStageRef.current;
        }
      }
      // Keep loader visibly spinning BEFORE triggering browser download
      await waitMinLoader(startedAt, 1000);
      const result = await exportReport({
        report: normalized,
        format,
        passwordProtected,
        splitPerVm,
        ...(exportContainer ? { container: exportContainer } : {}),
      });

      const fileSummary =
        result.files.length > 1
          ? `${result.files.length} separate files (${result.files.join(", ")})`
          : result.files[0];

      setLastDownloadInfo({
        files: result.files,
        format,
        passwordProtected,
        userPassword: result.userPassword || firstMobileClean,
      });

      const msg = passwordProtected
        ? `${format === "pdf" ? "PDF" : "PNG"} downloaded. Password: ${result.userPassword}`
        : `${format === "pdf" ? "PDF" : "PNG"} downloaded.`;

      await postExportActions(
        msg,
        { format, files: result.files },
        { skipExcel, reportSnapshot: normalized },
      );
    } catch (err) {
      notify(`Export failed: ${err.message}`, "err");
    } finally {
      setAdminExportReport(null);
      setExporting(false);
    }
  };

  const runDownloadExport = async (format, passwordProtected) => {
    closeAllModals(true);
    if (!runStrictValidation({ showDialog: true })) {
      return;
    }

    // Check DB storage alert before delivering any new/non-delivered VM
    const currentRec = report.id
      ? records.find(
          (r) => String(r.id || r.recordId || "") === String(report.id),
        )
      : null;
    const alreadyFullyDelivered =
      Boolean(currentRec) &&
      String(currentRec.status || "").toUpperCase() === "DELIVERED" &&
      (Array.isArray(currentRec.vms) && currentRec.vms.length > 0
        ? currentRec.vms.every(
            (v) => String(v?.status || "").toUpperCase() === "DELIVERED",
          )
        : true);

    if (!alreadyFullyDelivered) {
      const latestStorage = (await refreshStorage()) || dbStorage;
      if (latestStorage?.isStorageFull || dbStorage?.isStorageFull) {
        showStorageDeliveryBlockedModal(latestStorage || dbStorage);
        return;
      }
    }

    const rawFirstMobile = String(report.customer?.contact || "").trim();
    if (passwordProtected && !rawFirstMobile) {
      notify(
        "Enter the Customer's first contact number — it is used as the open password.",
        "err",
      );
      scrollToFirstError({ "customer.contact": "This field is required" });
      return;
    }

    // First-time / Unlinked Excel Prompt Modal: only when Local Excel feature is ON
    if (localExcelEnabled && options.autoExcelOnPdf && !excelHandleRef.current) {
      setPendingDownload({ source: "sheet", format, passwordProtected });
      setActiveModal("excel-setup");
      return;
    }

    await executeDownloadExport(format, passwordProtected, {
      skipExcel: false,
    });
  };

  // Unified helper to resume either Sheet or Admin Panel download after Excel Setup modal
  const resumePendingDownloadJob = async (
    nextJob,
    { skipExcel = false } = {},
  ) => {
    if (!nextJob) return;
    if (nextJob.source === "admin") {
      await executeAdminRecordExport(nextJob.rec, {
        format: nextJob.format,
        passwordProtected: nextJob.passwordProtected,
        splitPerVm: nextJob.splitPerVm,
        sourceRecord: nextJob.sourceRecord,
        vmIdx: nextJob.vmIdx,
        skipExcel,
      });
    } else {
      await executeDownloadExport(nextJob.format, nextJob.passwordProtected, {
        skipExcel,
      });
    }
  };

  // Execute Admin Panel download with FULL parity: exports exact Sheet UI -> updates status to DELIVERED in MongoDB -> updates Admin Panel -> syncs linked Excel (.xlsx)
  const executeAdminRecordExport = async (
    rec,
    {
      format = "pdf",
      passwordProtected = true,
      splitPerVm = false,
      sourceRecord = null,
      vmIdx = null,
      skipExcel = false,
    } = {},
  ) => {
    const normalizedExportRec = normalizeReport(rec);
    const fullSourceRec = normalizeReport(sourceRecord || rec);
    const firstMobileClean = getFirstMobilePassword(normalizedExportRec);

    // Request linked Excel write permission immediately inside click gesture
    if (options.autoExcelOnPdf && !skipExcel && excelHandleRef.current) {
      try {
        const perm = await excelHandleRef.current.queryPermission?.({
          mode: "readwrite",
        });
        if (perm !== "granted") {
          await excelHandleRef.current.requestPermission?.({
            mode: "readwrite",
          });
        }
      } catch {
        // handled gracefully below
      }
    }

    const startedAt = Date.now();
    setExportLabel(
      format === "pdf" ? "Generating PDF..." : "Generating PNG...",
    );
    setExporting(true);
    setAdminExportReport(normalizedExportRec);
    try {
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      );
      await new Promise((r) => setTimeout(r, 120));
      const stageEl = adminExportStageRef.current;
      if (!stageEl) throw new Error("Export stage could not mount.");

      // Keep loader visibly spinning BEFORE triggering browser download
      await waitMinLoader(startedAt, 1000);
      const result = await exportReport({
        report: normalizedExportRec,
        format,
        passwordProtected,
        splitPerVm,
        container: stageEl,
      });

      const fileSummary =
        result.files.length > 1
          ? `${result.files.length} separate files (${result.files.join(", ")})`
          : result.files[0];

      setLastDownloadInfo({
        files: result.files,
        format,
        passwordProtected,
        userPassword: result.userPassword || firstMobileClean,
      });

      const downloadSummaryMsg = passwordProtected
        ? `${format === "pdf" ? "PDF" : "PNG"} downloaded. Password: ${result.userPassword}`
        : `${format === "pdf" ? "PDF" : "PNG"} downloaded.`;

      // Update status to DELIVERED in MongoDB (per-VM if single VM downloaded from multi-VM sheet, else whole record)
      const nowIso = new Date().toISOString();
      const updatedVms = (fullSourceRec.vms || []).map((v, i) => {
        if (typeof vmIdx === "number" && fullSourceRec.vms.length > 1) {
          return i === vmIdx
            ? { ...v, status: "DELIVERED", deliveredAt: nowIso }
            : { ...v, status: v.status || fullSourceRec.status || "SAVED" };
        }
        return { ...v, status: "DELIVERED", deliveredAt: nowIso };
      });

      const allVmsDelivered = updatedVms.every((v) => v.status === "DELIVERED");
      const nextRecordStatus = allVmsDelivered
        ? "DELIVERED"
        : fullSourceRec.status || "SAVED";

      const payloadToSave = buildMongoPayload(
        { ...fullSourceRec, vms: updatedVms },
        {
          status: nextRecordStatus,
          deliveredAt: nowIso,
          lastDownloadedFormat: format,
          lastDownloadedFiles: result.files || [],
        },
      );

      let updatedList = [];
      let dbSavedRecord = null;
      try {
        const saved = await vmApi.saveVm(payloadToSave, nextRecordStatus);
        dbSavedRecord = saved;
        setDbStatus("online");
        if (report.id && report.id === saved.id) {
          setReport(normalizeReport(saved));
        }
        const fresh = await refreshRecords();
        updatedList =
          Array.isArray(fresh) && fresh.length
            ? fresh
            : mergeRecordIntoList(records, saved);
      } catch (dbErr) {
        if (dbErr?.isNetworkError !== false) {
          setDbStatus("offline");
        }
        console.error(
          "MongoDB status update after Admin download failed:",
          dbErr,
        );
        notify(
          `${downloadSummaryMsg} | Status update failed: ${dbErr.message}`,
          "warn",
        );
        return;
      }

      // Auto-update linked Excel (.xlsx) workbook with new DELIVERED status
      let excelStatusNote = "";
      if (options.autoExcelOnPdf && !skipExcel) {
        if (excelHandleRef.current) {
          const res = await writeExcelToLinkedFile(updatedList, {
            requestPerm: false,
          });
          if (res.ok) {
            excelStatusNote = `Updated SAME Excel: ${res.name} (${res.count} VM rows)`;
          } else if (res.reason === "permission") {
            excelStatusNote = `Excel permission needed: open Features → click Sync Now to update ${excelFileName || "linked file"}.`;
          } else if (res.reason === "locked") {
            excelStatusNote = `Close ${excelFileName || "Excel file"} in Excel first, then click Features → Sync Now.`;
          }
        } else {
          await exportRecordsToExcel(filterDeliveredForExcel(updatedList));
          excelStatusNote = "Downloaded Master Excel (.xlsx)";
        }
      }

      const dbNote = "";
      const combinedMsg =
        excelStatusNote.includes("Close ") ||
        excelStatusNote.includes("permission")
          ? `${downloadSummaryMsg} (${excelStatusNote})`
          : downloadSummaryMsg;
      const toastType =
        excelStatusNote.includes("Close ") ||
        excelStatusNote.includes("permission")
          ? "warn"
          : "ok";
      notify(combinedMsg, toastType);
    } catch (err) {
      notify(`Admin export failed: ${err.message}`, "err");
    } finally {
      setAdminExportReport(null);
      setExporting(false);
    }
  };

  // Entry point when user clicks Download inside Admin Panel
  const handleExportAdminRecord = async (
    rec,
    {
      format = "pdf",
      passwordProtected = true,
      splitPerVm = false,
      sourceRecord = null,
      vmIdx = null,
    } = {},
  ) => {
    const targetVmsList =
      typeof vmIdx === "number" && sourceRecord?.vms?.[vmIdx]
        ? [sourceRecord.vms[vmIdx]]
        : Array.isArray(rec?.vms) && rec.vms.length > 0
          ? rec.vms
          : [{}];
    const targetIsAlreadyDelivered = targetVmsList.every(
      (v) =>
        String(v?.status || rec?.status || "").toUpperCase() === "DELIVERED",
    );

    if (!targetIsAlreadyDelivered) {
      const latestStorage = (await refreshStorage()) || dbStorage;
      if (latestStorage?.isStorageFull || dbStorage?.isStorageFull) {
        notify(
          "New VM delivery is blocked because DB storage is full. Export & delete VMs or increase storage limit first.",
          "err",
        );
        return;
      }
    }

    if (passwordProtected && !String(rec?.customer?.contact || "").trim()) {
      notify(
        "Customer's 1st Contact Number is missing — Edit the record to add it, or use the No Password download option.",
        "err",
      );
      return;
    }
    if (localExcelEnabled && options.autoExcelOnPdf && !excelHandleRef.current) {
      setPendingDownload({
        source: "admin",
        rec,
        format,
        passwordProtected,
        splitPerVm,
        sourceRecord: sourceRecord || rec,
        vmIdx,
      });
      setActiveModal("excel-setup");
      return;
    }
    await executeAdminRecordExport(rec, {
      format,
      passwordProtected,
      splitPerVm,
      sourceRecord: sourceRecord || rec,
      vmIdx,
      skipExcel: false,
    });
  };

  // === Copy Unified Portal Login Link ===
  const copySalesRequestFormLink = async () => {
    const url = `${window.location.origin}${window.location.pathname}`;
    try {
      await navigator.clipboard.writeText(url);
      notify("Portal URL copied.");
    } catch {
      notify("Copy failed — copy URL from address bar.", "err");
    }
  };

  // === Helper: Status Chip Tailwind Classes ===
  const statusChipCls = (st) => {
    if (st === "VM_REQUESTED") return "bg-purple-100 text-purple-900";
    if (st === "PENDING_SALES") return "bg-amber-100 text-amber-800";
    if (st === "SUBMITTED" || st === "DELIVERED")
      return "bg-green-100 text-green-800";
    return "bg-gray-700 text-gray-100";
  };

  // === Helper: Section Wrapper Classes ===
  const sectionWrapCls = (secKey, vmId = null) => {
    const base = "rounded-xl border border-dhs-border bg-white";
    if (!isSalesMode) return base;
    return isSectionLocked(secKey, vmId)
      ? `${base} opacity-75 pointer-events-none select-none`
      : `${base} ring-2 ring-dashed ring-green-600 ring-offset-2`;
  };

  // === Render Helper: Section Bar Controls ===
  const renderSectionControls = ({ onResetSec, extraBtn = null }) => {
    if (isSalesCreateMode) {
      return (
        <div className="nocap ml-auto flex shrink-0 items-center gap-1.5">
          {extraBtn}
          <span className="inline-flex h-6 items-center rounded bg-green-100 px-2.5 text-[11px] font-bold text-green-800">
            ✎ Sales Input
          </span>
        </div>
      );
    }
    return (
      <div className="nocap ml-auto flex shrink-0 items-center gap-1.5">
        {extraBtn}
        <button
          type="button"
          className="h-6 rounded border border-green-500 bg-green-600 px-2 text-[11px] font-bold text-white hover:bg-green-700"
          disabled={saving}
          onClick={handleSave}
        >
          <span className="inline-flex items-center gap-1">
            {saving && <Spinner className="h-3 w-3" />}
            <span>{saving ? "Saving..." : "Save"}</span>
          </span>
        </button>
        {onResetSec && (
          <button
            type="button"
            className="h-6 rounded border border-zinc-600 bg-zinc-700 px-2 text-[11px] font-bold text-white hover:bg-zinc-600"
            onClick={onResetSec}
          >
            Reset
          </button>
        )}
      </div>
    );
  };

  // === Render Helper: A4 Page Frame ===
  const renderPage = ({
    key,
    vmId = null,
    vmIp = "",
    pageRole = "trailing",
    isFirstPage = false,
    pageNumber,
    pageTotal = totalPages,
    content,
  }) => (
    <div
      key={key}
      data-vm-id={vmId || undefined}
      data-vm-ip={vmIp || undefined}
      data-page-role={pageRole}
      className="page relative mx-auto mb-6 flex min-h-0 w-[calc(100%-16px)] max-w-[800px] scroll-mt-20 flex-col bg-white shadow-md lg:min-h-[1131px] lg:w-[800px]"
    >
      {isFirstPage ? (
        <div className="relative flex-none overflow-hidden bg-white px-4 py-4 md:h-[214px] md:px-[30px] md:pt-8 md:pb-0">
          <svg
            width="800"
            height="214"
            viewBox="0 0 800 214"
            className="pointer-events-none absolute left-0 top-0 hidden md:block"
            aria-hidden="true"
          >
            <polygon points="700,0 800,0 800,96" fill="#141414" />
            <polygon points="650,0 690,0 800,110 800,150" fill="#D2462A" />
            <polygon
              points="610,0 628,0 800,172 800,194"
              fill="#141414"
              opacity="0.9"
            />
          </svg>
          <div className="relative z-10 flex flex-col items-center gap-2 text-center md:flex-row md:gap-5 md:text-left">
            <img
              src={logoImg}
              alt="DHS Cloud Services logo"
              className="block h-12 w-auto md:h-[62px] md:w-[290px]"
            />
            <div className="hidden h-[62px] w-0.5 bg-dhs-dark md:block" />
            <div className="text-base font-bold italic leading-snug text-dhs-dark md:text-[19px]">
              Secure Cloud.
              <br />
              <span className="text-dhs-red">Trusted Delivery.</span>
            </div>
          </div>
          <div className="relative z-10 mt-4 flex items-center gap-3 rounded-2xl border-b-[5px] border-dhs-red bg-dhs-dark px-4 py-3 md:mt-6 md:h-[84px] md:gap-[18px] md:px-[26px] md:py-0">
            <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-dhs-red md:h-12 md:w-12">
              <svg
                width="26"
                height="26"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#fff"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 13l4 4L19 7" />
              </svg>
            </span>
            <div className="flex-1 text-center">
              <div className="text-lg font-extrabold leading-tight tracking-wide text-white md:text-[32px]">
                SERVER DELIVERY REPORT
              </div>
              <div className="mt-1 flex items-center justify-center gap-3 text-xs italic text-[#e9e9e9] md:text-[15px]">
                <span className="hidden h-0.5 w-[90px] bg-dhs-red sm:inline-block" />
                <span>Your Service is Ready!</span>
                <span className="hidden h-0.5 w-[90px] bg-dhs-red sm:inline-block" />
              </div>
            </div>
            <span className="hidden w-12 flex-none md:block" />
          </div>
        </div>
      ) : (
        <div className="relative flex flex-none flex-col items-center justify-between gap-2 overflow-hidden border-b-[5px] border-dhs-red bg-white px-4 py-3 text-center md:h-24 md:flex-row md:pl-[30px] md:pr-[110px] md:py-0 md:text-right">
          <svg
            width="800"
            height="96"
            viewBox="0 0 800 96"
            className="pointer-events-none absolute left-0 top-0 hidden md:block"
            aria-hidden="true"
          >
            <polygon points="740,0 800,0 800,60" fill="#141414" />
            <polygon points="712,0 734,0 800,66 800,92" fill="#D2462A" />
          </svg>
          <img
            src={logoImg}
            alt="DHS Cloud Services logo"
            className="relative z-10 h-11 w-auto md:h-[49px] md:w-[230px]"
          />
          <div className="relative z-10">
            <div className="text-lg font-extrabold text-dhs-dark md:text-xl">
              SERVER DELIVERY REPORT
            </div>
            <div className="mt-0.5 text-xs text-[#6b6b6b]">
              Customer Delivery Sheet &middot; Virtual Machine (VM) Hosting
              Services
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-4 px-3.5 py-4 md:gap-[18px] md:px-6 md:pt-5 md:pb-4">
        {content}
      </div>

      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-dhs-border bg-white px-4 py-3 text-[11px] text-[#6b6b6b] md:px-[30px]">
        <span>
          DHS CLOUD SERVICES &nbsp;|&nbsp; CUSTOMER DELIVERY SHEET &nbsp;|&nbsp;
          CONFIDENTIAL
        </span>
        <span className="font-semibold">
          Page <span className="pn">{pageNumber}</span> of{" "}
          <span className="pt">{pageTotal}</span>
        </span>
      </div>

      {options.showWatermark && (
        <div
          className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center overflow-hidden"
          style={{ opacity: options.watermarkOpacity / 100 }}
        >
          <img
            src={watermarkImg}
            alt=""
            className="h-auto w-[420px] -rotate-[35deg] md:w-[640px]"
          />
        </div>
      )}
    </div>
  );

  const isRepEmpty =
    !String(acceptance.representativeName || "").trim() &&
    !acceptance.signatureDataUrl &&
    !acceptance.date;

  const renderSheetPages = (activeRep, isOffscreen = false) => {
    const customer = activeRep.customer || {};
    const extraContacts = customer.extraContacts || [];
    const security = activeRep.security || {};
    const backupSchedule = security.backupSchedule || {
      retentionDays: 7,
      copiesPerDay: 3,
      startHour: 0,
      intervalHours: 6,
    };
    const acceptance = activeRep.acceptance || {};
    const salesFilterActive = isSalesMode && !isOffscreen;
    const salesCreateView = isSalesCreateMode && !isOffscreen;
    const activeEditable = {};
    const isRepEmpty =
      !String(acceptance.representativeName || "").trim() &&
      !acceptance.signatureDataUrl &&
      !acceptance.date;

    const visiblePages = [];

    // Page 1: Customer & Service Details (visible in Admin/Export, or in Sales View ONLY if Customer section is shared)
    if (!salesFilterActive || isSectionShared(activeEditable, "customer")) {
      visiblePages.push({
        key: "page-customer",
        pageRole: "customer",
        content: (
          <>
            <div className="text-sm leading-relaxed text-[#2e2e2e]">
              <p className="mt-0 mb-2 text-lg font-bold text-dhs-dark">
                Dear Sir/Madam,
              </p>
              <p className="mb-2">
                Thank you for choosing <b>DHS Cloud Services</b> as your hosting
                partner. We are pleased to inform you that your server has been
                successfully provisioned and is ready for use as per your
                requirements.
              </p>
              <p className="mb-0">
                Please find below the service details and access credentials for
                your reference.
              </p>
            </div>

            <div
              className={sectionWrapCls("customer")}
              style={{ position: "relative", zIndex: openFieldMenu ? 80 : 10 }}
            >
              <div className="dhs-sec-bar flex min-h-[46px] flex-wrap items-center gap-2 rounded-t-[11px] bg-dhs-dark px-3 py-2 text-white md:h-[46px] md:flex-nowrap md:gap-2.5 md:px-3.5 md:py-0">
                <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth="2"
                  >
                    <circle cx="12" cy="8" r="4" />
                    <path d="M4 21a8 8 0 0 1 16 0" />
                  </svg>
                </span>
                <h2 className="m-0 text-[15px] font-bold">
                  1. Customer &amp; service details
                </h2>
                {renderSectionControls({
                  secKey: "customer",
                  onResetSec: () =>
                    setReport((r) => ({
                      ...r,
                      customer: createCleanInitialReport().customer,
                    })),
                })}
              </div>

              <div className="divide-y divide-[#eee7e5]">
                {/* Customer name */}
                <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                  <div className={CLS_LABEL}>
                    Customer name{" "}
                    <span className="nocap ml-1 text-red-600">*</span>
                  </div>
                  <div
                    data-err-key="customer.name"
                    className={`${CLS_VAL} flex-wrap md:col-span-3 ${
                      errors["customer.name"]
                        ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                        : ""
                    } ${isFieldLocked("customer.name") ? "bg-[#f3f0ef] opacity-75" : ""}`}
                  >
                    <SmartPortalSelect
                      className={CLS_SELECT}
                      value={customer.title}
                      disabled={
                        isSectionLocked("customer") ||
                        isFieldLocked("customer.title")
                      }
                      onChange={(e) => updateCustomer("title", e.target.value)}
                    >
                      <option>Mr.</option>
                      <option>Ms.</option>
                      <option>Mrs.</option>
                    </SmartPortalSelect>
                    <span className="ctl-print hidden font-semibold">
                      {customer.title}
                    </span>
                    <input
                      className={`${CLS_INPUT} flex-1 font-bold`}
                      placeholder="Customer Name"
                      value={customer.name}
                      disabled={
                        isSectionLocked("customer") ||
                        isFieldLocked("customer.name")
                      }
                      onChange={(e) => updateCustomer("name", e.target.value)}
                    />
                    {errors["customer.name"] && (
                      <FieldError msg={errors["customer.name"]} />
                    )}
                  </div>
                </div>

                {/* Account manager */}
                <div
                  className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]"
                  style={{
                    position: "relative",
                    zIndex: openFieldMenu === "am" ? 500 : 10,
                  }}
                >
                  <div className={CLS_LABEL}>
                    Account manager
                    <span className="nocap ml-0.5 text-red-600">*</span>
                  </div>
                  <div
                    data-err-key="customer.accountManager"
                    className={`${CLS_VAL} flex-col items-stretch justify-center md:col-span-3 ${
                      errors["customer.accountManager"]
                        ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                        : ""
                    } ${
                      isFieldLocked("customer.accountManager")
                        ? "bg-[#f3f0ef] opacity-75"
                        : ""
                    }`}
                  >
                    <div
                      data-dhs-field-menu="am"
                      style={{
                        position: "relative",
                        width: "100%",
                        boxSizing: "border-box",
                      }}
                    >
                      <button
                        type="button"
                        disabled={
                          isSectionLocked("customer") ||
                          isFieldLocked("customer.accountManager")
                        }
                        onClick={(e) => {
                          if (openFieldMenu === "am") {
                            fieldTriggerRef.current = null;
                            setOpenFieldMenu(null);
                            setFieldMenuPos(null);
                          } else {
                            fieldTriggerRef.current = e.currentTarget;
                            setFieldMenuPos(
                              computeFieldMenuPos(
                                e.currentTarget,
                                allAccountManagers.length + 1,
                              ),
                            );
                            setOpenFieldMenu("am");
                          }
                        }}
                        className={`${CLS_SELECT} text-left disabled:cursor-not-allowed disabled:opacity-60`}
                        style={{
                          width: "100%",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "8px",
                          backgroundColor: "#ffffff",
                          boxSizing: "border-box",
                        }}
                      >
                        <span
                          style={{
                            color: customer.accountManager
                              ? "#141414"
                              : "#94a3b8",
                            fontWeight: customer.accountManager ? 600 : 500,
                          }}
                        >
                          {customer.accountManager === "Other"
                            ? "Other (type)"
                            : customer.accountManager ||
                              "Select account manager"}
                        </span>
                        <svg
                          width="14"
                          height="14"
                          style={{
                            flexShrink: 0,
                            opacity: 0.7,
                            transform:
                              openFieldMenu === "am"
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
                      {openFieldMenu === "am" &&
                        fieldMenuPos &&
                        createPortal(
                          <div
                            data-dhs-dropdown-panel="true"
                            style={{
                              position: "fixed",
                              ...(fieldMenuPos.openUp
                                ? { bottom: fieldMenuPos.bottom }
                                : { top: fieldMenuPos.top }),
                              left: fieldMenuPos.left,
                              width: fieldMenuPos.width,
                              boxSizing: "border-box",
                              zIndex: 10095,
                              backgroundColor: "#ffffff",
                              opacity: 1,
                              border: "1px solid #cbd5e1",
                              borderRadius: "10px",
                              padding: "5px",
                              maxHeight: `${fieldMenuPos.maxHeight || 240}px`,
                              overflowY: "auto",
                              boxShadow: "0 16px 36px rgba(15, 23, 42, 0.24)",
                              ...(fieldMenuPos.hidden
                                ? {
                                    visibility: "hidden",
                                    pointerEvents: "none",
                                  }
                                : {}),
                            }}
                          >
                            {[
                              ...allAccountManagers.map((m) => ({
                                value: m.name,
                                label: m.name,
                              })),
                              { value: "Other", label: "Other (type)" },
                            ].map((opt) => {
                              const active =
                                Boolean(customer.accountManager) &&
                                customer.accountManager === opt.value;
                              const isHov =
                                hoveredFieldOpt === `am_${opt.value}`;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onMouseEnter={() =>
                                    setHoveredFieldOpt(`am_${opt.value}`)
                                  }
                                  onMouseLeave={() => setHoveredFieldOpt(null)}
                                  onClick={() => {
                                    fieldTriggerRef.current = null;
                                    setOpenFieldMenu(null);
                                    setFieldMenuPos(null);
                                    setHoveredFieldOpt(null);
                                    handleAmChange(opt.value);
                                  }}
                                  style={{
                                    display: "flex",
                                    width: "100%",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    borderRadius: "7px",
                                    padding: "7px 10px",
                                    textAlign: "left",
                                    fontSize: "12.5px",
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
                                        : "#1f2937",
                                  }}
                                >
                                  <span>{opt.label}</span>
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
                    <span className="ctl-print hidden font-semibold">
                      {customer.accountManager === "Other"
                        ? customer.accountManagerOther
                        : customer.accountManager}
                    </span>
                    {customer.accountManager === "Other" && (
                      <input
                        className={`ctl-input ${CLS_INPUT}`}
                        placeholder="Type account manager name"
                        value={customer.accountManagerOther}
                        disabled={
                          isSectionLocked("customer") ||
                          isFieldLocked("customer.accountManagerOther")
                        }
                        onChange={(e) =>
                          updateCustomer("accountManagerOther", e.target.value)
                        }
                      />
                    )}
                    {errors["customer.accountManager"] && (
                      <FieldError msg={errors["customer.accountManager"]} />
                    )}
                  </div>
                </div>

                {/* Account manager email */}
                <div
                  className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]"
                  style={{
                    position: "relative",
                    zIndex: openFieldMenu === "amEmail" ? 500 : 10,
                  }}
                >
                  <div className={CLS_LABEL}>
                    Account manager email
                    <span className="nocap ml-0.5 text-red-600">*</span>
                  </div>
                  <div
                    data-err-key="customer.accountManagerEmail"
                    className={`${CLS_VAL} flex-col items-stretch justify-center md:col-span-3 ${
                      errors["customer.accountManagerEmail"]
                        ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                        : ""
                    } ${
                      isFieldLocked("customer.accountManagerEmail")
                        ? "bg-[#f3f0ef] opacity-75"
                        : ""
                    }`}
                  >
                    <div
                      data-dhs-field-menu="amEmail"
                      style={{
                        position: "relative",
                        width: "100%",
                        boxSizing: "border-box",
                      }}
                    >
                      <button
                        type="button"
                        disabled={
                          isSectionLocked("customer") ||
                          isFieldLocked("customer.accountManagerEmail")
                        }
                        onClick={(e) => {
                          if (openFieldMenu === "amEmail") {
                            fieldTriggerRef.current = null;
                            setOpenFieldMenu(null);
                            setFieldMenuPos(null);
                          } else {
                            fieldTriggerRef.current = e.currentTarget;
                            const emailCount =
                              allAccountManagers.filter((m) => m.email).length +
                              1;
                            setFieldMenuPos(
                              computeFieldMenuPos(e.currentTarget, emailCount),
                            );
                            setOpenFieldMenu("amEmail");
                          }
                        }}
                        className={`${CLS_SELECT} text-left disabled:cursor-not-allowed disabled:opacity-60`}
                        style={{
                          width: "100%",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "8px",
                          backgroundColor: "#ffffff",
                          boxSizing: "border-box",
                        }}
                      >
                        <span
                          style={{
                            color: customer.accountManagerEmail
                              ? "#141414"
                              : "#94a3b8",
                            fontWeight: customer.accountManagerEmail
                              ? 600
                              : 500,
                          }}
                        >
                          {customer.accountManagerEmail === "Other"
                            ? "Other (type)"
                            : customer.accountManagerEmail ||
                              "Select account manager email"}
                        </span>
                        <svg
                          width="14"
                          height="14"
                          style={{
                            flexShrink: 0,
                            opacity: 0.7,
                            transform:
                              openFieldMenu === "amEmail"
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
                      {openFieldMenu === "amEmail" &&
                        fieldMenuPos &&
                        createPortal(
                          <div
                            data-dhs-dropdown-panel="true"
                            style={{
                              position: "fixed",
                              ...(fieldMenuPos.openUp
                                ? { bottom: fieldMenuPos.bottom }
                                : { top: fieldMenuPos.top }),
                              left: fieldMenuPos.left,
                              width: fieldMenuPos.width,
                              boxSizing: "border-box",
                              zIndex: 10095,
                              backgroundColor: "#ffffff",
                              opacity: 1,
                              border: "1px solid #cbd5e1",
                              borderRadius: "10px",
                              padding: "5px",
                              maxHeight: `${fieldMenuPos.maxHeight || 240}px`,
                              overflowY: "auto",
                              boxShadow: "0 16px 36px rgba(15, 23, 42, 0.24)",
                              ...(fieldMenuPos.hidden
                                ? {
                                    visibility: "hidden",
                                    pointerEvents: "none",
                                  }
                                : {}),
                            }}
                          >
                            {[
                              ...allAccountManagers
                                .filter((m) => m.email)
                                .map((m) => ({
                                  value: m.email,
                                  label: m.email,
                                })),
                              { value: "Other", label: "Other (type)" },
                            ].map((opt) => {
                              const active =
                                Boolean(customer.accountManagerEmail) &&
                                customer.accountManagerEmail === opt.value;
                              const isHov =
                                hoveredFieldOpt === `em_${opt.value}`;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onMouseEnter={() =>
                                    setHoveredFieldOpt(`em_${opt.value}`)
                                  }
                                  onMouseLeave={() => setHoveredFieldOpt(null)}
                                  onClick={() => {
                                    fieldTriggerRef.current = null;
                                    setOpenFieldMenu(null);
                                    setFieldMenuPos(null);
                                    setHoveredFieldOpt(null);
                                    handleAmEmailChange(opt.value);
                                  }}
                                  style={{
                                    display: "flex",
                                    width: "100%",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    borderRadius: "7px",
                                    padding: "7px 10px",
                                    textAlign: "left",
                                    fontSize: "12.5px",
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
                                        : "#1f2937",
                                  }}
                                >
                                  <span>{opt.label}</span>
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
                    <span className="ctl-print hidden font-semibold">
                      {customer.accountManagerEmail === "Other"
                        ? customer.accountManagerEmailOther
                        : customer.accountManagerEmail}
                    </span>
                    {customer.accountManagerEmail === "Other" && (
                      <input
                        className={`ctl-input ${CLS_INPUT}`}
                        placeholder="Type email address"
                        value={customer.accountManagerEmailOther}
                        disabled={
                          isSectionLocked("customer") ||
                          isFieldLocked("customer.accountManagerEmailOther")
                        }
                        onChange={(e) =>
                          updateCustomer(
                            "accountManagerEmailOther",
                            e.target.value,
                          )
                        }
                      />
                    )}
                    {errors["customer.accountManagerEmail"] && (
                      <FieldError
                        msg={errors["customer.accountManagerEmail"]}
                      />
                    )}
                  </div>
                </div>

                {/* Customer contact (side-by-side extra contacts) */}
                <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                  <div className={CLS_LABEL}>
                    Customer contact
                    <span className="nocap ml-0.5 text-red-600">*</span>
                  </div>
                  <div
                    data-err-key="customer.contact"
                    className={`${CLS_VAL} flex-wrap items-center gap-2 md:col-span-3 ${
                      errors["customer.contact"]
                        ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                        : ""
                    } ${
                      isFieldLocked("customer.contact")
                        ? "bg-[#f3f0ef] opacity-75"
                        : ""
                    }`}
                  >
                    <input
                      className={`ctl-input ${CLS_INPUT} min-w-[160px] flex-1`}
                      placeholder="Primary Contact Number"
                      value={customer.contact}
                      disabled={
                        isSectionLocked("customer") ||
                        isFieldLocked("customer.contact")
                      }
                      onChange={(e) =>
                        updateCustomer("contact", e.target.value)
                      }
                    />
                    {extraContacts.map((ec, idx) => {
                      const ecLocked =
                        isSectionLocked("customer") ||
                        isFieldLocked(`customer.extraContacts.${idx}`);
                      return (
                        <div
                          key={idx}
                          className={`ctl-input flex min-w-[165px] flex-1 items-center gap-1 rounded-md border border-dhs-border px-2 py-0.5 ${
                            ecLocked
                              ? "bg-[#f3f0ef] opacity-75"
                              : "bg-[#faf8f7]"
                          }`}
                        >
                          <input
                            className="w-full bg-transparent py-0.5 text-[13px] text-dhs-dark outline-none disabled:cursor-not-allowed"
                            placeholder={`Contact ${idx + 2}`}
                            value={ec.phone}
                            disabled={ecLocked}
                            onChange={(e) =>
                              updateExtraContact(idx, "phone", e.target.value)
                            }
                          />
                          {!ecLocked && (
                            <button
                              type="button"
                              aria-label="Remove contact"
                              className="nocap flex h-5 w-5 shrink-0 items-center justify-center rounded text-red-600 transition hover:bg-red-100"
                              onClick={() => removeExtraContact(idx)}
                              title="Remove contact"
                            >
                              <CloseIcon className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                    <span className="ctl-print hidden text-[13.5px] font-medium text-dhs-dark">
                      {[
                        customer.contact,
                        ...extraContacts.map((ec) => ec.phone),
                      ]
                        .map((s) => String(s || "").trim())
                        .filter(Boolean)
                        .join(", ")}
                    </span>
                    {!isSectionLocked("customer") &&
                      !isFieldLocked("customer.contact") && (
                        <button
                          type="button"
                          className="nocap shrink-0 rounded-md border border-dhs-red/40 bg-dhs-red/10 px-2.5 py-1 text-xs font-bold text-dhs-red transition hover:bg-dhs-red hover:text-white"
                          onClick={addExtraContact}
                        >
                          + Add More Contact
                        </button>
                      )}
                    {errors["customer.contact"] && (
                      <FieldError msg={errors["customer.contact"]} />
                    )}
                  </div>
                </div>

                {/* Customer email */}
                <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                  <div className={CLS_LABEL}>
                    Customer email
                    <span className="nocap ml-0.5 text-red-600">*</span>
                  </div>
                  <div
                    data-err-key="customer.email"
                    className={`${CLS_VAL} flex-wrap md:col-span-3 ${
                      errors["customer.email"]
                        ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                        : ""
                    } ${isFieldLocked("customer.email") ? "bg-[#f3f0ef] opacity-75" : ""}`}
                  >
                    <input
                      type="email"
                      className={CLS_INPUT}
                      placeholder="Customer Email"
                      value={customer.email}
                      disabled={
                        isSectionLocked("customer") ||
                        isFieldLocked("customer.email")
                      }
                      onChange={(e) => updateCustomer("email", e.target.value)}
                    />
                    {errors["customer.email"] && (
                      <FieldError msg={errors["customer.email"]} />
                    )}
                  </div>
                </div>

                {/* Order Ref + Ticket ID */}
                <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                  <div className={CLS_LABEL}>
                    Order / Ref No.
                    <span className="nocap ml-0.5 text-red-600">*</span>
                  </div>
                  <div
                    data-err-key="customer.orderRef"
                    className={`${CLS_VAL} flex-wrap ${
                      errors["customer.orderRef"]
                        ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                        : ""
                    } ${
                      isFieldLocked("customer.orderRef")
                        ? "bg-[#f3f0ef] opacity-75"
                        : ""
                    }`}
                  >
                    <input
                      className={CLS_INPUT}
                      placeholder="Order / Reference No."
                      value={customer.orderRef}
                      disabled={
                        isSectionLocked("customer") ||
                        isFieldLocked("customer.orderRef")
                      }
                      onChange={(e) =>
                        updateCustomer("orderRef", e.target.value)
                      }
                    />
                    {errors["customer.orderRef"] && (
                      <FieldError msg={errors["customer.orderRef"]} />
                    )}
                  </div>
                  <div className={CLS_LABEL}>
                    Ticket ID
                    <span className="nocap ml-0.5 text-red-600">*</span>
                  </div>
                  <div
                    data-err-key="customer.ticketId"
                    className={`${CLS_VAL} flex-wrap ${
                      errors["customer.ticketId"]
                        ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                        : ""
                    } ${
                      isFieldLocked("customer.ticketId")
                        ? "bg-[#f3f0ef] opacity-75"
                        : ""
                    }`}
                  >
                    <input
                      className={CLS_INPUT}
                      placeholder="Ticket No."
                      value={customer.ticketId}
                      disabled={
                        isSectionLocked("customer") ||
                        isFieldLocked("customer.ticketId")
                      }
                      onChange={(e) =>
                        updateCustomer("ticketId", e.target.value)
                      }
                    />
                    {errors["customer.ticketId"] && (
                      <FieldError msg={errors["customer.ticketId"]} />
                    )}
                  </div>
                </div>

                {/* Service type */}
                <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                  <div className={CLS_LABEL}>
                    Service type
                    <span className="nocap ml-0.5 text-red-600">*</span>
                  </div>
                  <div
                    data-err-key="customer.serviceType"
                    className={`${CLS_VAL} flex-wrap md:col-span-3 ${
                      errors["customer.serviceType"]
                        ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                        : ""
                    } ${
                      isFieldLocked("customer.serviceType")
                        ? "bg-[#f3f0ef] opacity-75"
                        : ""
                    }`}
                  >
                    <input
                      className={CLS_INPUT}
                      placeholder="Service Type"
                      value={customer.serviceType}
                      disabled={
                        isSectionLocked("customer") ||
                        isFieldLocked("customer.serviceType")
                      }
                      onChange={(e) =>
                        updateCustomer("serviceType", e.target.value)
                      }
                    />
                    {errors["customer.serviceType"] && (
                      <FieldError msg={errors["customer.serviceType"]} />
                    )}
                  </div>
                </div>

                {/* Date of delivery: optional/non-required in Sales view; filled by Support / Admin team */}
                <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                  <div className={CLS_LABEL}>
                    Date of delivery
                    {!salesCreateView && (
                      <span className="nocap ml-0.5 text-red-600">*</span>
                    )}
                  </div>
                  <div
                    data-err-key={
                      salesCreateView ? undefined : "customer.deliveryDate"
                    }
                    className={`${CLS_VAL} flex-wrap md:col-span-3 ${
                      !salesCreateView && errors["customer.deliveryDate"]
                        ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                        : ""
                    } ${
                      salesCreateView || isFieldLocked("customer.deliveryDate")
                        ? "bg-[#f3f0ef] opacity-80"
                        : ""
                    }`}
                  >
                    <DatePicker
                      value={salesCreateView ? "" : customer.deliveryDate}
                      placeholder={
                        salesCreateView
                          ? "Support Team"
                          : "Select delivery date"
                      }
                      disabled={
                        salesCreateView ||
                        isSectionLocked("customer") ||
                        isFieldLocked("customer.deliveryDate")
                      }
                      onChange={(val) => updateCustomer("deliveryDate", val)}
                    />
                    {salesCreateView && (
                      <span className="nocap rounded bg-gray-200 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-gray-600">
                        Filled by Support Team
                      </span>
                    )}
                    <span className="ctl-print hidden font-semibold">
                      {formatIsoToDisplay(customer.deliveryDate)}
                    </span>
                    {!salesCreateView && errors["customer.deliveryDate"] && (
                      <FieldError msg={errors["customer.deliveryDate"]} />
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Important Notes + Service Handover */}
            {!salesFilterActive && !salesCreateView && (
              <div className="flex flex-col gap-4 md:flex-row">
                <div className="flex-[1.2] rounded-xl border border-dhs-border bg-[#f6f1f0] p-4">
                  <div className="flex items-center gap-2.5 border-b border-dhs-border pb-2.5">
                    <svg
                      width="22"
                      height="22"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#D2462A"
                      strokeWidth="2"
                    >
                      <circle cx="12" cy="12" r="10" />
                      <path d="M12 16v-4M12 8h.01" />
                    </svg>
                    <h2 className="m-0 text-[15px] font-bold text-dhs-dark">
                      Important notes
                    </h2>
                  </div>
                  {[
                    "Keep your login credentials secure and do not share them with unauthorized users.",
                    "For any issue, please raise a support ticket with our 24×7 Support Team.",
                    "Ensure proper backup of your data for added security.",
                  ].map((txt) => (
                    <div key={txt} className="mt-3 flex items-start gap-2.5">
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="#141414"
                        strokeWidth="2"
                        className="mt-0.5 shrink-0"
                      >
                        <circle cx="12" cy="12" r="10" />
                        <path d="m9 12 2 2 4-4" />
                      </svg>
                      <span className="text-[13px] leading-relaxed">{txt}</span>
                    </div>
                  ))}
                </div>

                <div className="flex-1 rounded-xl border border-[#dddddd] bg-[#f3f3f3] p-4">
                  <div className="flex items-center gap-2.5 border-b border-dhs-border pb-2.5">
                    <svg
                      width="24"
                      height="24"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#D2462A"
                      strokeWidth="2"
                    >
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                      <path d="m9 12 2 2 4-4" />
                    </svg>
                    <h2 className="m-0 text-[15px] font-bold text-dhs-dark">
                      Service handover
                    </h2>
                  </div>
                  <p className="mt-3 mb-0 text-[13px] leading-relaxed">
                    Your service has now been handed over to our Technical
                    Support Team. We are available 24×7 to assist you with any
                    technical queries.
                  </p>
                </div>
              </div>
            )}
          </>
        ),
      });
    }

    // Page 2+: VM Configuration & Credentials (per-VM granular sharing & single-VM Edit Focus Mode)
    const activeFocusVmId =
      !isOffscreen &&
      !salesCreateView &&
      focusedVmId &&
      (activeRep.vms || []).some((v) => v.id === focusedVmId)
        ? focusedVmId
        : null;
    (activeRep.vms || []).forEach((vm, index) => {
      if (activeFocusVmId && vm.id !== activeFocusVmId) return;
      const vmConfigShared = isSectionShared(activeEditable, "vmConfig", vm.id);
      const vmCredsShared = isSectionShared(activeEditable, "vmCreds", vm.id);
      const showVmConfigCard = !salesFilterActive || vmConfigShared;
      const showVmCredsCard =
        !salesCreateView && (!salesFilterActive || vmCredsShared);
      if (!showVmConfigCard && !showVmCredsCard) return;

      const vmConfigLocked = isSectionLocked("vmConfig", vm.id);
      const vmCredsLocked = isSectionLocked("vmCreds", vm.id);
      const isVmCfgFieldLocked = (field) =>
        vmConfigLocked || isFieldLocked(`vm.${vm.id}.${field}`);
      const isVmCredFieldLocked = (field) =>
        vmCredsLocked || isFieldLocked(`vm.${vm.id}.${field}`);
      const totalStorage = calcTotalStorage(vm.drives);
      const hostErr = errors[`vm.${index}.hostName`];
      const osErr = errors[`vm.${index}.os`];
      const pubIpErr = errors[`vm.${index}.publicIp`];
      const privIpErr = errors[`vm.${index}.privateIp`];
      const cpuErr = errors[`vm.${index}.cpu`];
      const ramErr = errors[`vm.${index}.ram`];
      const storageErr = errors[`vm.${index}.storage`];
      const countriesErr = errors[`vm.${index}.countriesAllowed`];

      visiblePages.push({
        key: vm.id,
        vmId: vm.id,
        vmIp: vm.publicIp || "",
        pageRole: "vm",
        content: (
          <>
            {showVmConfigCard && (
              <div className={sectionWrapCls("vmConfig", vm.id)}>
                <div className="dhs-sec-bar flex min-h-[46px] flex-wrap items-center gap-2 rounded-t-[11px] bg-dhs-dark px-3.5 py-2 text-white">
                  <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    >
                      <rect x="3" y="4" width="18" height="6" rx="1.5" />
                      <rect x="3" y="14" width="18" height="6" rx="1.5" />
                      <path d="M7 7h.01M7 17h.01" />
                    </svg>
                  </span>
                  <h2 className="m-0 text-[14px] font-bold sm:text-[15px]">
                    2. VM configuration &amp; network details
                  </h2>
                  <span className="dhs-badge-vm inline-flex items-center justify-center rounded-full bg-dhs-red px-2.5 py-1 text-[11px] font-bold leading-none text-white">
                    VM {index + 1}
                  </span>
                  {renderSectionControls({
                    secKey: "vmConfig",
                    vmId: vm.id,
                    showShareToggle: true,
                    onResetSec: () =>
                      setReport((r) => ({
                        ...r,
                        vms: r.vms.map((item, i) =>
                          i === index ? createEmptyVm() : item,
                        ),
                      })),
                    extraBtn: (
                      <>
                        {testButtonsEnabled && !vmConfigLocked && (
                          <button
                            type="button"
                            title="Fill only this VM with unique random test data (keeps same customer)"
                            className="h-6 rounded border border-amber-400/60 bg-amber-500/20 px-2 text-[11px] font-bold text-amber-300 hover:bg-amber-500 hover:text-black"
                            onClick={() => handleFillSingleVmTest(index)}
                          >
                            ⚡ Fill VM
                          </button>
                        )}
                        {!vmConfigLocked && (
                          <button
                            type="button"
                            className="h-6 rounded border border-dhs-red bg-dhs-red px-2 text-[11px] font-bold text-white hover:bg-dhs-redHover"
                            onClick={handleAddVm}
                          >
                            + Add VM
                          </button>
                        )}
                        {activeRep.vms.length > 1 && !vmConfigLocked && (
                          <button
                            type="button"
                            className="h-6 rounded border border-red-500 bg-red-600 px-2 text-[11px] font-bold text-white hover:bg-red-700"
                            onClick={() => handleRemoveVm(index)}
                          >
                            Delete
                          </button>
                        )}
                      </>
                    ),
                  })}
                </div>

                <div className="divide-y divide-[#eee7e5]">
                  {salesCreateView && (
                    <div className="bg-purple-50/70 px-3.5 py-2 text-[11.5px] font-medium text-purple-900">
                      Fill requested <b>OS, CPU, RAM, Drives &amp; Countries</b>{" "}
                      below. Hostname, Public/Private IPs &amp; Access
                      Credentials will be filled by the Technical Team after VM
                      creation.
                    </div>
                  )}

                  {/* Hostname + OS */}
                  <div
                    className={`grid min-h-[44px] grid-cols-1 ${salesCreateView ? "md:grid-cols-[150px_1fr]" : "md:grid-cols-[150px_1fr_150px_1fr]"}`}
                  >
                    {!salesCreateView && (
                      <>
                        <div className={CLS_LABEL}>
                          VM / Host name
                          <span className="nocap ml-0.5 text-red-600">*</span>
                        </div>
                        <div
                          data-err-key={`vm.${index}.hostName`}
                          className={`${CLS_VAL} flex-col items-stretch justify-center gap-1 ${
                            hostErr
                              ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                              : ""
                          } ${isFieldLocked(`vm.${vm.id}.hostName`) ? "bg-[#f3f0ef] opacity-75" : ""}`}
                        >
                          <div className="ctl-input flex w-full items-center gap-1.5">
                            <SmartPortalSelect
                              className={`${CLS_SELECT} shrink-0`}
                              value={vm.hostPrefix || "WIN-DHSCS"}
                              disabled={isVmCfgFieldLocked("hostName")}
                              onChange={(e) => {
                                const prefix = e.target.value;
                                const suffix = vm.hostSuffix || "";
                                const cleanSuffix = String(suffix).replace(
                                  /^-+/,
                                  "",
                                );
                                const combined =
                                  prefix === "Custom"
                                    ? cleanSuffix
                                    : cleanSuffix
                                      ? `${prefix}${cleanSuffix}`
                                      : prefix;
                                setReport((r) => ({
                                  ...r,
                                  vms: r.vms.map((item, i) =>
                                    i === index
                                      ? {
                                          ...item,
                                          hostPrefix: prefix,
                                          hostName: combined,
                                        }
                                      : item,
                                  ),
                                }));
                              }}
                            >
                              {VM_HOST_PREFIXES.map((p) => (
                                <option key={p} value={p}>
                                  {p}
                                </option>
                              ))}
                            </SmartPortalSelect>

                            {(vm.hostPrefix || "WIN-DHSCS") !== "Custom" && (
                              <input
                                className={`ctl-input ${CLS_INPUT} min-w-[64px] flex-1`}
                                placeholder="e.g. 6789"
                                value={vm.hostSuffix ?? ""}
                                disabled={isVmCfgFieldLocked("hostName")}
                                onChange={(e) => {
                                  const suffix = e.target.value.replace(
                                    /^-+/,
                                    "",
                                  );
                                  const prefix = vm.hostPrefix || "WIN-DHSCS";
                                  const combined = suffix
                                    ? `${prefix}${suffix}`
                                    : prefix;
                                  setReport((r) => ({
                                    ...r,
                                    vms: r.vms.map((item, i) =>
                                      i === index
                                        ? {
                                            ...item,
                                            hostSuffix: suffix,
                                            hostName: combined,
                                          }
                                        : item,
                                    ),
                                  }));
                                }}
                              />
                            )}
                          </div>

                          {(vm.hostPrefix || "WIN-DHSCS") === "Custom" && (
                            <input
                              className={`ctl-input ${CLS_INPUT} w-full`}
                              placeholder="Enter full PC / Host name"
                              value={vm.hostSuffix ?? ""}
                              disabled={isVmCfgFieldLocked("hostName")}
                              onChange={(e) => {
                                const val = e.target.value;
                                setReport((r) => ({
                                  ...r,
                                  vms: r.vms.map((item, i) =>
                                    i === index
                                      ? {
                                          ...item,
                                          hostSuffix: val,
                                          hostName: val,
                                        }
                                      : item,
                                  ),
                                }));
                              }}
                            />
                          )}

                          <span className="ctl-print hidden font-semibold">
                            {vm.hostName}
                          </span>
                          {hostErr && <FieldError msg={hostErr} />}
                        </div>
                      </>
                    )}

                    <div className={CLS_LABEL}>
                      Operating system
                      <span className="nocap ml-0.5 text-red-600">*</span>
                    </div>
                    <div
                      data-err-key={`vm.${index}.os`}
                      className={`${CLS_VAL} flex-col items-stretch justify-center ${
                        osErr
                          ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                          : ""
                      } ${isFieldLocked(`vm.${vm.id}.os`) ? "bg-[#f3f0ef] opacity-75" : ""}`}
                    >
                      <SmartPortalSelect
                        className={CLS_SELECT}
                        value={vm.os}
                        disabled={isVmCfgFieldLocked("os")}
                        onChange={(e) => updateVm(index, "os", e.target.value)}
                      >
                        <option value="">Select OS</option>
                        {OS_GROUPS.map((g) => (
                          <optgroup key={g.label} label={g.label}>
                            {g.options.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                        <option value="Other">Other (type name)</option>
                      </SmartPortalSelect>
                      <span className="ctl-print hidden font-semibold">
                        {vm.os === "Other" ? vm.osOther : vm.os}
                      </span>
                      {vm.os === "Other" && (
                        <input
                          className={`ctl-input ${CLS_INPUT}`}
                          placeholder="OS name and version"
                          value={vm.osOther}
                          disabled={isVmCfgFieldLocked("osOther")}
                          onChange={(e) =>
                            updateVm(index, "osOther", e.target.value)
                          }
                        />
                      )}
                      {osErr && <FieldError msg={osErr} />}
                    </div>
                  </div>

                  {/* Public IP + Private IP */}
                  {!salesCreateView && (
                    <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                      <div className={CLS_LABEL}>
                        Public IP address
                        <span className="nocap ml-0.5 text-red-600">*</span>
                      </div>
                      <div
                        data-err-key={`vm.${index}.publicIp`}
                        className={`${CLS_VAL} flex-wrap ${pubIpErr ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]" : ""} ${isFieldLocked(`vm.${vm.id}.publicIp`) ? "bg-[#f3f0ef] opacity-75" : ""}`}
                      >
                        <input
                          className={CLS_INPUT}
                          placeholder="Public IP Address"
                          value={vm.publicIp}
                          disabled={isVmCfgFieldLocked("publicIp")}
                          onChange={(e) =>
                            updateVm(index, "publicIp", e.target.value)
                          }
                        />
                        {pubIpErr && <FieldError msg={pubIpErr} />}
                      </div>

                      <div className={CLS_LABEL}>
                        Private IP address
                        <span className="nocap ml-0.5 text-red-600">*</span>
                      </div>
                      <div
                        data-err-key={`vm.${index}.privateIp`}
                        className={`${CLS_VAL} flex-wrap ${privIpErr ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]" : ""} ${isFieldLocked(`vm.${vm.id}.privateIp`) ? "bg-[#f3f0ef] opacity-75" : ""}`}
                      >
                        <input
                          className={CLS_INPUT}
                          placeholder="Private IP Address"
                          value={vm.privateIp}
                          disabled={isVmCfgFieldLocked("privateIp")}
                          onChange={(e) =>
                            updateVm(index, "privateIp", e.target.value)
                          }
                        />
                        {privIpErr && <FieldError msg={privIpErr} />}
                      </div>
                    </div>
                  )}

                  {/* CPU + RAM */}
                  <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                    <div className={CLS_LABEL}>
                      CPU / vCPU
                      <span className="nocap ml-0.5 text-red-600">*</span>
                    </div>
                    <div
                      data-err-key={`vm.${index}.cpu`}
                      className={`${CLS_VAL} flex-col items-stretch justify-center ${
                        cpuErr
                          ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                          : ""
                      } ${isFieldLocked(`vm.${vm.id}.cpu`) ? "bg-[#f3f0ef] opacity-75" : ""}`}
                    >
                      <SmartPortalSelect
                        className={CLS_SELECT}
                        value={vm.cpu}
                        disabled={isVmCfgFieldLocked("cpu")}
                        onChange={(e) => updateVm(index, "cpu", e.target.value)}
                      >
                        <option value="">Select CPU</option>
                        {CPU_OPTIONS.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                        <option value="Other">Other (type)</option>
                      </SmartPortalSelect>
                      <span className="ctl-print hidden font-semibold">
                        {vm.cpu === "Other" ? vm.cpuOther : vm.cpu}
                      </span>
                      {vm.cpu === "Other" && (
                        <input
                          className={`ctl-input ${CLS_INPUT}`}
                          placeholder="e.g. 3 vCPU"
                          value={vm.cpuOther}
                          disabled={isVmCfgFieldLocked("cpuOther")}
                          onChange={(e) =>
                            updateVm(index, "cpuOther", e.target.value)
                          }
                        />
                      )}
                      {cpuErr && <FieldError msg={cpuErr} />}
                    </div>

                    <div className={CLS_LABEL}>
                      RAM<span className="nocap ml-0.5 text-red-600">*</span>
                    </div>
                    <div
                      data-err-key={`vm.${index}.ram`}
                      className={`${CLS_VAL} flex-col items-stretch justify-center ${
                        ramErr
                          ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                          : ""
                      } ${isFieldLocked(`vm.${vm.id}.ram`) ? "bg-[#f3f0ef] opacity-75" : ""}`}
                    >
                      <SmartPortalSelect
                        className={CLS_SELECT}
                        value={vm.ram}
                        disabled={isVmCfgFieldLocked("ram")}
                        onChange={(e) => updateVm(index, "ram", e.target.value)}
                      >
                        <option value="">Select RAM</option>
                        {RAM_OPTIONS.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                        <option value="Other">Other (type)</option>
                      </SmartPortalSelect>
                      <span className="ctl-print hidden font-semibold">
                        {vm.ram === "Other" ? vm.ramOther : vm.ram}
                      </span>
                      {vm.ram === "Other" && (
                        <input
                          className={`ctl-input ${CLS_INPUT}`}
                          placeholder="e.g. 6 GB"
                          value={vm.ramOther}
                          disabled={isVmCfgFieldLocked("ramOther")}
                          onChange={(e) =>
                            updateVm(index, "ramOther", e.target.value)
                          }
                        />
                      )}
                      {ramErr && <FieldError msg={ramErr} />}
                    </div>
                  </div>

                  {/* Storage + Customer ID (Storage ABOVE Drives like v56) */}
                  <div
                    className={`grid min-h-[44px] grid-cols-1 ${salesCreateView ? "md:grid-cols-[150px_1fr]" : "md:grid-cols-[150px_1fr_150px_1fr]"}`}
                  >
                    <div className={CLS_LABEL}>
                      Storage
                      <span className="nocap ml-0.5 text-red-600">*</span>
                    </div>
                    <div
                      data-err-key={`vm.${index}.storage`}
                      className={`${CLS_VAL} flex-wrap ${
                        storageErr
                          ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                          : ""
                      }`}
                    >
                      <span
                        className={`text-[13px] ${
                          totalStorage
                            ? "font-bold text-dhs-dark"
                            : "text-gray-400"
                        }`}
                      >
                        {totalStorage || "Auto-calculated from Drives"}
                      </span>
                      {storageErr && <FieldError msg={storageErr} />}
                    </div>
                    {!salesCreateView && (
                      <>
                        <div className={CLS_LABEL}>
                          Customer ID
                          <span className="nocap ml-0.5 text-red-600">*</span>
                        </div>
                        <div
                          data-err-key={`vm.${index}.customerId`}
                          className={`${CLS_VAL} flex-wrap ${
                            errors[`vm.${index}.customerId`]
                              ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                              : ""
                          } ${isFieldLocked(`vm.${vm.id}.customerId`) ? "bg-[#f3f0ef] opacity-75" : ""}`}
                        >
                          <input
                            className={CLS_INPUT}
                            placeholder="Customer Code"
                            value={vm.customerId}
                            disabled={isVmCfgFieldLocked("customerId")}
                            onChange={(e) =>
                              updateVm(index, "customerId", e.target.value)
                            }
                          />
                          {errors[`vm.${index}.customerId`] && (
                            <FieldError
                              msg={errors[`vm.${index}.customerId`]}
                            />
                          )}
                        </div>
                      </>
                    )}
                  </div>

                  {/* Drives (Compact v56 Card Row, A–Z Letters, Left-Aligned Red "+ Add" Button) */}
                  <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                    <div className={CLS_LABEL}>Drives</div>
                    <div className="flex min-w-0 flex-col items-start justify-center gap-2.5 bg-white px-3 py-2 text-[13.5px] md:col-span-3">
                      <div className="ctl-print-block hidden w-full text-[13.5px] font-medium leading-relaxed text-dhs-dark">
                        {vm.drives
                          .filter((d) => String(d.size || "").trim())
                          .map((d) => `${d.letter} ${d.size} ${d.unit}`)
                          .join("   |   ") || "—"}
                      </div>
                      <div className="ctl-input grid w-full grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                        {vm.drives.map((d, dIdx) => {
                          const driveLocked = isVmCfgFieldLocked(
                            `drives.${dIdx}`,
                          );
                          return (
                            <div
                              key={dIdx}
                              className={`flex min-w-0 items-center gap-1 rounded-lg border border-dhs-border px-1.5 py-1 shadow-xs ${
                                driveLocked
                                  ? "bg-[#f3f0ef] opacity-75"
                                  : "bg-white"
                              }`}
                            >
                              <SmartPortalSelect
                                className="ctl-input w-[50px] shrink-0 rounded border border-[#d9d2d0] bg-white px-0.5 py-1 text-xs font-bold text-dhs-dark outline-none focus:border-dhs-red disabled:cursor-not-allowed disabled:bg-[#f3f0ef]"
                                value={d.letter}
                                disabled={driveLocked}
                                onChange={(e) =>
                                  updateVmDrive(
                                    index,
                                    dIdx,
                                    "letter",
                                    e.target.value,
                                  )
                                }
                              >
                                {DRIVE_LETTERS.map((l) => (
                                  <option key={l} value={l}>
                                    {l}
                                  </option>
                                ))}
                              </SmartPortalSelect>
                              <input
                                className="ctl-input min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-1 text-xs font-semibold text-dhs-dark outline-none hover:bg-[#fff8cc] focus:border-dhs-border focus:bg-[#fff3a6] disabled:cursor-not-allowed disabled:hover:bg-transparent"
                                type="text"
                                inputMode="numeric"
                                placeholder="Size"
                                value={d.size}
                                disabled={driveLocked}
                                onChange={(e) =>
                                  updateVmDrive(
                                    index,
                                    dIdx,
                                    "size",
                                    e.target.value.replace(/[^0-9]/g, ""),
                                  )
                                }
                              />
                              <SmartPortalSelect
                                className="ctl-input w-[50px] shrink-0 rounded border border-[#d9d2d0] bg-white px-0.5 py-1 text-xs font-bold text-dhs-dark outline-none focus:border-dhs-red disabled:cursor-not-allowed disabled:bg-[#f3f0ef]"
                                value={d.unit}
                                disabled={driveLocked}
                                onChange={(e) =>
                                  updateVmDrive(
                                    index,
                                    dIdx,
                                    "unit",
                                    e.target.value,
                                  )
                                }
                              >
                                <option>GB</option>
                                <option>TB</option>
                              </SmartPortalSelect>
                              <span className="ctl-print hidden text-xs font-semibold">
                                {d.size
                                  ? `${d.letter} ${d.size} ${d.unit}`
                                  : ""}
                              </span>
                              {vm.drives.length > 1 && !driveLocked && (
                                <button
                                  type="button"
                                  aria-label="Remove drive"
                                  className="nocap flex h-5 w-5 shrink-0 items-center justify-center rounded text-red-600 transition hover:bg-red-100"
                                  onClick={() => removeVmDrive(index, dIdx)}
                                  title="Remove drive"
                                >
                                  <CloseIcon className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {!isVmCfgFieldLocked("drivesAdd") && (
                        <button
                          type="button"
                          disabled={vm.drives.length >= DRIVE_LETTERS.length}
                          className="nocap rounded-lg bg-dhs-red px-5 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-dhs-redHover disabled:cursor-not-allowed disabled:opacity-40"
                          onClick={() => addVmDrive(index)}
                        >
                          + Add
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Firewall Ports (Fixed / Non-Editable) */}
                  <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                    <div className={CLS_LABEL}>Firewall ports / access</div>
                    <div className="flex min-w-0 items-start justify-between gap-2 bg-[#faf8f7] px-3 py-2 text-[13.5px] md:col-span-3">
                      <div className="whitespace-pre-line font-medium leading-relaxed text-dhs-dark">
                        {DEFAULT_FIREWALL_PORTS}
                      </div>
                      <span className="nocap shrink-0 rounded bg-gray-200 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-gray-600">
                        Fixed
                      </span>
                    </div>
                  </div>

                  {/* Countries Allowed (All World Countries Multi-Select) */}
                  <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                    <div className={CLS_LABEL}>
                      Countries allowed
                      <span className="nocap ml-0.5 text-red-600">*</span>
                    </div>
                    <div
                      data-err-key={`vm.${index}.countriesAllowed`}
                      className={`relative flex min-w-0 flex-col items-start justify-center gap-1.5 px-3 py-2 text-[13.5px] md:col-span-3 ${
                        countriesErr
                          ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                          : isFieldLocked(`vm.${vm.id}.countriesAllowed`)
                            ? "bg-[#f3f0ef] opacity-75"
                            : "bg-white"
                      }`}
                    >
                      {(() => {
                        const selectedCountries = String(
                          vm.countriesAllowed || "",
                        )
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean);

                        return (
                          <>
                            {!isVmCfgFieldLocked("countriesAllowed") && (
                              <button
                                type="button"
                                className="nocap inline-flex items-center gap-2 rounded-md border border-[#d9d2d0] bg-white px-3 py-1.5 text-xs font-semibold text-dhs-dark transition hover:border-dhs-red hover:bg-[#faf8f7]"
                                onClick={() => {
                                  closeAllModals(true);
                                  setCountrySearch("");
                                  setCountryModalVmIdx(index);
                                  setActiveModal("countries");
                                }}
                              >
                                <span>
                                  {selectedCountries.length === 0
                                    ? "Select countries"
                                    : `${selectedCountries.length} selected — Edit`}
                                </span>
                                <span className="text-[10px]">▾</span>
                              </button>
                            )}

                            <div className="text-[13.5px] font-medium text-dhs-dark">
                              {vm.countriesAllowed || "—"}
                            </div>
                            {countriesErr && <FieldError msg={countriesErr} />}
                          </>
                        );
                      })()}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Access Credentials */}
            {showVmCredsCard && (
              <div className={sectionWrapCls("vmCreds", vm.id)}>
                <div className="dhs-sec-bar flex min-h-[46px] flex-wrap items-center gap-2 rounded-t-[11px] bg-dhs-dark px-3.5 py-2 text-white">
                  <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    >
                      <circle cx="7.5" cy="15.5" r="4.5" />
                      <path d="m10.7 12.3 9.8-9.8M16 7l3 3" />
                    </svg>
                  </span>
                  <h2 className="m-0 text-[15px] font-bold">
                    Access credentials
                  </h2>
                  <span className="dhs-badge-vm inline-flex items-center justify-center rounded-full bg-dhs-red px-2.5 py-1 text-[11px] font-bold leading-none text-white">
                    VM {index + 1}
                  </span>
                  {renderSectionControls({
                    secKey: "vmCreds",
                    vmId: vm.id,
                    showShareToggle: true,
                    onResetSec: () =>
                      setReport((r) => ({
                        ...r,
                        vms: r.vms.map((item, i) =>
                          i === index
                            ? {
                                ...item,
                                username: "",
                                password: "",
                                remoteAccess: "RDP",
                                rdpPort: "18526",
                                controlPanel: "N/A",
                                sqlUser: "N/A",
                                sqlPassword: "N/A",
                              }
                            : item,
                        ),
                      })),
                  })}
                </div>

                <div className="divide-y divide-[#eee7e5]">
                  <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                    <div className={CLS_LABEL}>
                      Username
                      <span className="nocap ml-0.5 text-red-600">*</span>
                    </div>
                    <div
                      data-err-key={`vm.${index}.username`}
                      className={`${CLS_VAL} flex-wrap ${
                        errors[`vm.${index}.username`]
                          ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                          : ""
                      } ${isFieldLocked(`vm.${vm.id}.username`) ? "bg-[#f3f0ef] opacity-75" : ""}`}
                    >
                      <input
                        className={CLS_INPUT}
                        placeholder="Username"
                        value={vm.username}
                        disabled={isVmCredFieldLocked("username")}
                        onChange={(e) =>
                          updateVm(index, "username", e.target.value)
                        }
                      />
                      {errors[`vm.${index}.username`] && (
                        <FieldError msg={errors[`vm.${index}.username`]} />
                      )}
                    </div>
                    <div className={CLS_LABEL}>
                      Password
                      <span className="nocap ml-0.5 text-red-600">*</span>
                    </div>
                    <div
                      data-err-key={`vm.${index}.password`}
                      className={`${CLS_VAL} flex-wrap ${
                        errors[`vm.${index}.password`]
                          ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                          : ""
                      } ${isFieldLocked(`vm.${vm.id}.password`) ? "bg-[#f3f0ef] opacity-75" : ""}`}
                    >
                      <input
                        className={CLS_INPUT}
                        placeholder="Password"
                        value={
                          options.hidePasswords ? "••••••••••••" : vm.password
                        }
                        disabled={
                          isVmCredFieldLocked("password") ||
                          options.hidePasswords
                        }
                        onChange={(e) =>
                          updateVm(index, "password", e.target.value)
                        }
                      />
                      {errors[`vm.${index}.password`] && (
                        <FieldError msg={errors[`vm.${index}.password`]} />
                      )}
                    </div>
                  </div>

                  <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                    <div className={CLS_LABEL}>
                      Remote access
                      <span className="nocap ml-0.5 text-red-600">*</span>
                    </div>
                    <div
                      data-err-key={`vm.${index}.remoteAccess`}
                      className={`${CLS_VAL} flex-wrap ${
                        errors[`vm.${index}.remoteAccess`]
                          ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                          : ""
                      } ${isFieldLocked(`vm.${vm.id}.remoteAccess`) ? "bg-[#f3f0ef] opacity-75" : ""}`}
                    >
                      <SmartPortalSelect
                        className={CLS_SELECT}
                        value={vm.remoteAccess}
                        disabled={isVmCredFieldLocked("remoteAccess")}
                        onChange={(e) =>
                          updateVm(index, "remoteAccess", e.target.value)
                        }
                      >
                        <option value="">Select</option>
                        <option>RDP</option>
                        <option>SSH</option>
                        <option>RDP and SSH</option>
                      </SmartPortalSelect>
                      <span className="ctl-print hidden font-semibold">
                        {vm.remoteAccess}
                      </span>
                      {errors[`vm.${index}.remoteAccess`] && (
                        <FieldError msg={errors[`vm.${index}.remoteAccess`]} />
                      )}
                    </div>
                    <div className={CLS_LABEL}>
                      RDP port
                      <span className="nocap ml-0.5 text-red-600">*</span>
                    </div>
                    <div
                      data-err-key={`vm.${index}.rdpPort`}
                      className={`${CLS_VAL} flex-wrap ${
                        errors[`vm.${index}.rdpPort`]
                          ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                          : ""
                      } ${isFieldLocked(`vm.${vm.id}.rdpPort`) ? "bg-[#f3f0ef] opacity-75" : ""}`}
                    >
                      <input
                        className={CLS_INPUT}
                        placeholder="18526"
                        value={vm.rdpPort}
                        disabled={isVmCredFieldLocked("rdpPort")}
                        onChange={(e) =>
                          updateVm(index, "rdpPort", e.target.value)
                        }
                      />
                      {errors[`vm.${index}.rdpPort`] && (
                        <FieldError msg={errors[`vm.${index}.rdpPort`]} />
                      )}
                    </div>
                  </div>

                  <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                    <div className={CLS_LABEL}>
                      Control panel
                      <span className="nocap ml-0.5 text-red-600">*</span>
                    </div>
                    <div
                      data-err-key={`vm.${index}.controlPanel`}
                      className={`${CLS_VAL} flex-wrap ${
                        errors[`vm.${index}.controlPanel`]
                          ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                          : ""
                      } ${isFieldLocked(`vm.${vm.id}.controlPanel`) ? "bg-[#f3f0ef] opacity-75" : ""}`}
                    >
                      <input
                        className={CLS_INPUT}
                        placeholder="Panel name / N/A"
                        value={vm.controlPanel}
                        disabled={isVmCredFieldLocked("controlPanel")}
                        onChange={(e) =>
                          updateVm(index, "controlPanel", e.target.value)
                        }
                      />
                      {errors[`vm.${index}.controlPanel`] && (
                        <FieldError msg={errors[`vm.${index}.controlPanel`]} />
                      )}
                    </div>
                    <div className={CLS_LABEL}>
                      SQL user
                      <span className="nocap ml-0.5 text-red-600">*</span>
                    </div>
                    <div
                      data-err-key={`vm.${index}.sqlUser`}
                      className={`${CLS_VAL} flex-wrap ${
                        errors[`vm.${index}.sqlUser`]
                          ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                          : ""
                      } ${isFieldLocked(`vm.${vm.id}.sqlUser`) ? "bg-[#f3f0ef] opacity-75" : ""}`}
                    >
                      <input
                        className={CLS_INPUT}
                        placeholder="SQL User / N/A"
                        value={vm.sqlUser}
                        disabled={isVmCredFieldLocked("sqlUser")}
                        onChange={(e) =>
                          updateVm(index, "sqlUser", e.target.value)
                        }
                      />
                      {errors[`vm.${index}.sqlUser`] && (
                        <FieldError msg={errors[`vm.${index}.sqlUser`]} />
                      )}
                    </div>
                  </div>

                  <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                    <div className={CLS_LABEL}>
                      SQL password
                      <span className="nocap ml-0.5 text-red-600">*</span>
                    </div>
                    <div
                      data-err-key={`vm.${index}.sqlPassword`}
                      className={`${CLS_VAL} flex-wrap ${
                        errors[`vm.${index}.sqlPassword`]
                          ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                          : ""
                      } ${isFieldLocked(`vm.${vm.id}.sqlPassword`) ? "bg-[#f3f0ef] opacity-75" : ""}`}
                    >
                      <input
                        className={CLS_INPUT}
                        placeholder="SQL Password / N/A"
                        value={
                          options.hidePasswords && vm.sqlPassword !== "N/A"
                            ? "••••••••"
                            : vm.sqlPassword
                        }
                        disabled={
                          isVmCredFieldLocked("sqlPassword") ||
                          options.hidePasswords
                        }
                        onChange={(e) =>
                          updateVm(index, "sqlPassword", e.target.value)
                        }
                      />
                      {errors[`vm.${index}.sqlPassword`] && (
                        <FieldError msg={errors[`vm.${index}.sqlPassword`]} />
                      )}
                    </div>
                    <div className={CLS_LABEL}>Server status</div>
                    <div className={CLS_VAL}>
                      <span className="dhs-badge-ready inline-flex items-center justify-center gap-1 rounded-full bg-green-100 px-3 py-1 text-xs font-bold leading-none text-green-800">
                        &#10003; Ready
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        ),
      });
    });

    // Page 3: Security, Backup & Support
    if (!salesFilterActive || isSectionShared(activeEditable, "security")) {
      visiblePages.push({
        key: "page-security",
        content: (
          <>
            <div className={sectionWrapCls("security")}>
              <div className="dhs-sec-bar flex min-h-[46px] flex-wrap items-center gap-2 rounded-t-[11px] bg-dhs-dark px-3 py-2 text-white md:h-[46px] md:flex-nowrap md:gap-2.5 md:px-3.5 md:py-0">
                <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth="2"
                  >
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                    <path d="m9 12 2 2 4-4" />
                  </svg>
                </span>
                <h2 className="m-0 text-[15px] font-bold">
                  3. Security, backup &amp; support
                </h2>
                {renderSectionControls({
                  secKey: "security",
                  onResetSec: () =>
                    setReport((r) => ({
                      ...r,
                      security: createInitialReport().security,
                    })),
                })}
              </div>

              <div className="divide-y divide-[#eee7e5]">
                <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                  <div className={CLS_LABEL}>
                    Antivirus / Security
                    <span className="nocap ml-1 text-red-600">*</span>
                  </div>
                  <div
                    data-err-key="security.antivirus"
                    className={`${CLS_VAL} flex-wrap ${
                      errors["security.antivirus"]
                        ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                        : ""
                    } ${isFieldLocked("security.antivirus") ? "bg-[#f3f0ef] opacity-75" : ""}`}
                  >
                    <SmartPortalSelect
                      className={CLS_SELECT}
                      value={security.antivirus}
                      disabled={
                        isSectionLocked("security") ||
                        isFieldLocked("security.antivirus")
                      }
                      onChange={(e) =>
                        updateSecurity("antivirus", e.target.value)
                      }
                    >
                      <option value="">Select</option>
                      <option>Yes</option>
                      <option>No</option>
                    </SmartPortalSelect>
                    <span className="ctl-print hidden font-semibold">
                      {security.antivirus}
                    </span>
                    {errors["security.antivirus"] && (
                      <FieldError msg={errors["security.antivirus"]} />
                    )}
                  </div>
                  <div className={CLS_LABEL}>
                    Monitoring
                    <span className="nocap ml-0.5 text-red-600">*</span>
                  </div>
                  <div
                    data-err-key="security.monitoring"
                    className={`${CLS_VAL} flex-wrap ${
                      errors["security.monitoring"]
                        ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                        : ""
                    } ${isFieldLocked("security.monitoring") ? "bg-[#f3f0ef] opacity-75" : ""}`}
                  >
                    <SmartPortalSelect
                      className={CLS_SELECT}
                      value={security.monitoring}
                      disabled={
                        isSectionLocked("security") ||
                        isFieldLocked("security.monitoring")
                      }
                      onChange={(e) =>
                        updateSecurity("monitoring", e.target.value)
                      }
                    >
                      <option value="">Select</option>
                      <option>Enabled</option>
                      <option>Disabled</option>
                    </SmartPortalSelect>
                    <span className="ctl-print hidden font-semibold">
                      {security.monitoring}
                    </span>
                    {errors["security.monitoring"] && (
                      <FieldError msg={errors["security.monitoring"]} />
                    )}
                  </div>
                </div>

                {/* Row 2: Firewall protection | RDP / SSH access */}
                <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                  <div className={CLS_LABEL}>
                    Firewall protection
                    <span className="nocap ml-1 text-red-600">*</span>
                  </div>
                  <div
                    data-err-key="security.firewallProtection"
                    className={`${CLS_VAL} flex-wrap ${
                      errors["security.firewallProtection"]
                        ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                        : ""
                    } ${isFieldLocked("security.firewallProtection") ? "bg-[#f3f0ef] opacity-75" : ""}`}
                  >
                    <SmartPortalSelect
                      className={CLS_SELECT}
                      value={security.firewallProtection}
                      disabled={
                        isSectionLocked("security") ||
                        isFieldLocked("security.firewallProtection")
                      }
                      onChange={(e) =>
                        updateSecurity("firewallProtection", e.target.value)
                      }
                    >
                      <option value="">Select</option>
                      <option>Shared Firewall</option>
                      <option>Dedicated Firewall</option>
                      <option>None</option>
                    </SmartPortalSelect>
                    <span className="ctl-print hidden font-semibold">
                      {security.firewallProtection}
                    </span>
                    {errors["security.firewallProtection"] && (
                      <FieldError msg={errors["security.firewallProtection"]} />
                    )}
                  </div>
                  <div className={CLS_LABEL}>
                    RDP / SSH access
                    <span className="nocap ml-0.5 text-red-600">*</span>
                  </div>
                  <div
                    data-err-key="security.rdpSshAccess"
                    className={`${CLS_VAL} flex-wrap ${
                      errors["security.rdpSshAccess"]
                        ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                        : ""
                    } ${isFieldLocked("security.rdpSshAccess") ? "bg-[#f3f0ef] opacity-75" : ""}`}
                  >
                    <SmartPortalSelect
                      className={CLS_SELECT}
                      value={security.rdpSshAccess}
                      disabled={
                        isSectionLocked("security") ||
                        isFieldLocked("security.rdpSshAccess")
                      }
                      onChange={(e) =>
                        updateSecurity("rdpSshAccess", e.target.value)
                      }
                    >
                      <option value="">Select</option>
                      <option>Enabled</option>
                      <option>Disabled</option>
                    </SmartPortalSelect>
                    <span className="ctl-print hidden font-semibold">
                      {security.rdpSshAccess}
                    </span>
                    {errors["security.rdpSshAccess"] && (
                      <FieldError msg={errors["security.rdpSshAccess"]} />
                    )}
                  </div>
                </div>

                {/* Row 3: Backup schedule (ABOVE Backup policy) */}
                <div className="nocap grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                  <div className={CLS_LABEL}>Backup schedule</div>
                  <div
                    className={`${CLS_VAL} flex-col items-stretch gap-2.5 py-2.5 md:col-span-3 ${
                      isFieldLocked("security.backupPolicy")
                        ? "bg-[#f3f0ef] opacity-75"
                        : ""
                    }`}
                  >
                    <div className="grid grid-cols-1 gap-x-3.5 gap-y-2.5 sm:grid-cols-2 md:flex md:flex-wrap md:items-end">
                      <label className="flex flex-col gap-1 text-[11px] font-bold text-[#6b6b6b]">
                        <span>Retention (days kept)</span>
                        <SmartPortalSelect
                          className={`${CLS_SELECT} h-[34px] min-w-[115px]`}
                          value={backupSchedule.retentionDays}
                          disabled={
                            isSectionLocked("security") ||
                            isFieldLocked("security.backupPolicy")
                          }
                          onChange={(e) =>
                            updateBackupSchedule({
                              retentionDays: Number(e.target.value),
                            })
                          }
                        >
                          {BACKUP_RETENTION_DAYS.map((d) => (
                            <option key={d} value={d}>
                              {d} {d === 1 ? "day" : "days"}
                            </option>
                          ))}
                        </SmartPortalSelect>
                      </label>

                      <label className="flex flex-col gap-1 text-[11px] font-bold text-[#6b6b6b]">
                        <span>Copies per day</span>
                        <SmartPortalSelect
                          className={`${CLS_SELECT} h-[34px] min-w-[115px]`}
                          value={backupSchedule.copiesPerDay}
                          disabled={
                            isSectionLocked("security") ||
                            isFieldLocked("security.backupPolicy")
                          }
                          onChange={(e) =>
                            updateBackupSchedule({
                              copiesPerDay: Number(e.target.value),
                            })
                          }
                        >
                          {BACKUP_COPIES_PER_DAY.map((c) => (
                            <option key={c} value={c}>
                              {c} {c === 1 ? "copy" : "copies"}
                            </option>
                          ))}
                        </SmartPortalSelect>
                      </label>

                      <label className="flex flex-col gap-1 text-[11px] font-bold text-[#6b6b6b]">
                        <span>First backup starts between</span>
                        <SmartPortalSelect
                          className={`${CLS_SELECT} h-[34px] min-w-[140px]`}
                          value={backupSchedule.startHour}
                          disabled={
                            isSectionLocked("security") ||
                            isFieldLocked("security.backupPolicy")
                          }
                          onChange={(e) =>
                            updateBackupSchedule({
                              startHour: Number(e.target.value),
                            })
                          }
                        >
                          {BACKUP_START_HOURS.map((h) => (
                            <option key={h} value={h}>
                              {formatHourWindow(h)}
                            </option>
                          ))}
                        </SmartPortalSelect>
                      </label>

                      <label className="flex flex-col gap-1 text-[11px] font-bold text-[#6b6b6b]">
                        <span>Interval between copies</span>
                        <SmartPortalSelect
                          className={`${CLS_SELECT} h-[34px] min-w-[130px]`}
                          value={
                            backupSchedule.copiesPerDay <= 1
                              ? 0
                              : backupSchedule.intervalHours
                          }
                          disabled={
                            isSectionLocked("security") ||
                            isFieldLocked("security.backupPolicy") ||
                            backupSchedule.copiesPerDay <= 1
                          }
                          onChange={(e) =>
                            updateBackupSchedule({
                              intervalHours: Number(e.target.value),
                            })
                          }
                        >
                          {backupSchedule.copiesPerDay <= 1 ? (
                            <option value={0}>Not needed</option>
                          ) : (
                            getValidBackupIntervals(
                              backupSchedule.copiesPerDay,
                            ).map((h) => (
                              <option key={h} value={h}>
                                Every {h} {h === 1 ? "hour" : "hours"}
                              </option>
                            ))
                          )}
                        </SmartPortalSelect>
                      </label>
                    </div>

                    <span className="text-[11.5px] leading-snug text-[#6b6b6b]">
                      {backupSchedule.copiesPerDay > 1
                        ? `Suggestion: ${backupSchedule.copiesPerDay} copies a day fit best every ${getBestBackupInterval(
                            backupSchedule.copiesPerDay,
                          )} hours. ${backupSchedule.copiesPerDay} copies × ${
                            backupSchedule.retentionDays
                          } days = ${
                            backupSchedule.copiesPerDay *
                            backupSchedule.retentionDays
                          } restore points.`
                        : `${
                            backupSchedule.copiesPerDay *
                            backupSchedule.retentionDays
                          } restore points are kept (${backupSchedule.retentionDays} days, 1 copy per day).`}
                    </span>
                  </div>
                </div>

                {/* Row 4: Backup policy (Full Width, Clean Auto-Height) */}
                <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                  <div className={CLS_LABEL}>Backup policy</div>
                  <div
                    className={`${CLS_VAL} items-start py-2 md:col-span-3 ${
                      isFieldLocked("security.backupPolicy")
                        ? "bg-[#f3f0ef] opacity-75"
                        : ""
                    }`}
                  >
                    <textarea
                      className={`${CLS_TEXTAREA} whitespace-pre-wrap`}
                      rows={Math.max(
                        3,
                        String(security.backupPolicy || "").split("\n").length,
                      )}
                      placeholder="e.g. Daily Backup, Retention: 7 days"
                      value={security.backupPolicy}
                      disabled={
                        isSectionLocked("security") ||
                        isFieldLocked("security.backupPolicy")
                      }
                      onChange={(e) =>
                        updateSecurity("backupPolicy", e.target.value)
                      }
                    />
                  </div>
                </div>

                {/* Row 5: SSL / other add-ons | Service tenure + Required checkbox */}
                <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                  <div className={CLS_LABEL}>SSL / other add-ons</div>
                  <div
                    className={`${CLS_VAL} ${isFieldLocked("security.sslAddons") ? "bg-[#f3f0ef] opacity-75" : ""}`}
                  >
                    <input
                      className={CLS_INPUT}
                      value={security.sslAddons}
                      disabled={
                        isSectionLocked("security") ||
                        isFieldLocked("security.sslAddons")
                      }
                      onChange={(e) =>
                        updateSecurity("sslAddons", e.target.value)
                      }
                    />
                  </div>
                  <div className={CLS_LABEL}>
                    Service tenure
                    {security.serviceTenureRequired !== false && (
                      <span className="nocap ml-0.5 text-red-600">*</span>
                    )}
                  </div>
                  <div
                    data-err-key="security.serviceTenure"
                    className={`${CLS_VAL} flex-wrap gap-2 ${
                      errors["security.serviceTenure"]
                        ? "bg-rose-50/45 shadow-[inset_3px_0_0_#e11d48]"
                        : ""
                    } ${isFieldLocked("security.serviceTenure") ? "bg-[#f3f0ef] opacity-75" : ""}`}
                  >
                    <SmartPortalSelect
                      className={CLS_SELECT}
                      value={security.serviceTenure}
                      disabled={
                        isSectionLocked("security") ||
                        isFieldLocked("security.serviceTenure")
                      }
                      onChange={(e) =>
                        updateSecurity("serviceTenure", e.target.value)
                      }
                    >
                      <option value="">Select</option>
                      <option>Demo</option>
                      <option>Monthly</option>
                      <option>Quarterly</option>
                      <option>Half-yearly</option>
                      <option>Yearly</option>
                    </SmartPortalSelect>
                    <span className="ctl-print hidden font-semibold">
                      {security.serviceTenure}
                    </span>
                    {!isSalesMode &&
                      !salesCreateView &&
                      !isSectionLocked("security") && (
                        <label className="nocap inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#4a4a4a]">
                          <input
                            type="checkbox"
                            className="h-3.5 w-3.5 accent-dhs-red"
                            checked={security.serviceTenureRequired !== false}
                            onChange={(e) =>
                              updateSecurity(
                                "serviceTenureRequired",
                                e.target.checked,
                              )
                            }
                          />
                          <span>Required</span>
                        </label>
                      )}
                    {errors["security.serviceTenure"] && (
                      <FieldError msg={errors["security.serviceTenure"]} />
                    )}
                  </div>
                </div>

                {/* Row 6: Special notes */}
                <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                  <div className={CLS_LABEL}>Special notes</div>
                  <div
                    className={`${CLS_VAL} md:col-span-3 ${isFieldLocked("security.specialNotes") ? "bg-[#f3f0ef] opacity-75" : ""}`}
                  >
                    <textarea
                      className={CLS_TEXTAREA}
                      rows={Math.max(
                        1,
                        String(security.specialNotes || "").split("\n").length,
                      )}
                      value={security.specialNotes}
                      disabled={
                        isSectionLocked("security") ||
                        isFieldLocked("security.specialNotes")
                      }
                      onChange={(e) =>
                        updateSecurity("specialNotes", e.target.value)
                      }
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Support Information */}
            {!salesFilterActive && !salesCreateView && (
              <>
                <div className="overflow-hidden rounded-xl border border-dhs-border bg-white">
                  <div className="dhs-sec-bar flex min-h-[46px] flex-wrap items-center gap-2 rounded-t-[11px] bg-dhs-dark px-3 py-2 text-white md:h-[46px] md:flex-nowrap md:gap-2.5 md:px-3.5 md:py-0">
                    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="2"
                      >
                        <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
                        <path d="M21 19a2 2 0 0 1-2 2h-1v-7h3zM3 19a2 2 0 0 0 2 2h1v-7H3z" />
                      </svg>
                    </span>
                    <h2 className="m-0 text-[15px] font-bold">
                      Support information
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 divide-y divide-dhs-border py-2 md:grid-cols-3 md:divide-x md:divide-y-0">
                    <div className="px-4 py-2">
                      <div className="text-xs font-bold text-[#6b6b6b]">
                        24×7 Support helpline
                      </div>
                      <div className="mt-0.5 text-sm font-bold text-dhs-dark">
                        +91 8069880300
                      </div>
                    </div>
                    <div className="px-4 py-2">
                      <div className="text-xs font-bold text-[#6b6b6b]">
                        Support email
                      </div>
                      <div className="mt-0.5 text-sm font-bold text-dhs-dark">
                        helpdesk@dhscloudservices.com
                      </div>
                    </div>
                    <div className="px-4 py-2">
                      <div className="text-xs font-bold text-[#6b6b6b]">
                        Support process
                      </div>
                      <div className="mt-0.5 text-sm font-bold text-dhs-dark">
                        Raise a support ticket
                      </div>
                    </div>
                  </div>
                </div>

                {/* Steps to Raise a Support Ticket */}
                <div className="overflow-hidden rounded-xl border border-dhs-border bg-white">
                  <div className="dhs-sec-bar flex min-h-[46px] flex-wrap items-center gap-2 rounded-t-[11px] bg-dhs-dark px-3 py-2 text-white md:h-[46px] md:flex-nowrap md:gap-2.5 md:px-3.5 md:py-0">
                    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="2"
                      >
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <path d="M14 2v6h6M8 13h8M8 17h8" />
                      </svg>
                    </span>
                    <h2 className="m-0 text-[15px] font-bold">
                      4. Steps to raise a support ticket
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 divide-y divide-dhs-border p-2 md:grid-cols-4 md:divide-x md:divide-y-0">
                    {[
                      [
                        "1",
                        "Contact us",
                        "Call or email our 24×7 Support Team.",
                      ],
                      [
                        "2",
                        "Share details",
                        "Note the ticket number we send you for reference.",
                      ],
                      [
                        "3",
                        "Get ticket number",
                        "Give your ticket ID / server IP and a short description of the issue.",
                      ],
                      [
                        "4",
                        "Track and escalate",
                        "If not resolved in time, use the escalation matrix below.",
                      ],
                    ].map(([num, title, desc]) => (
                      <div key={num} className="p-3">
                        <div className="mb-1.5 flex items-center gap-2">
                          <span className="dhs-step-num flex h-6 w-6 flex-none items-center justify-center rounded-full bg-dhs-red text-xs font-extrabold leading-none text-white">
                            {num}
                          </span>
                          <b className="text-[13px] text-dhs-dark">{title}</b>
                        </div>
                        <div className="text-xs leading-relaxed text-[#4a4a4a]">
                          {desc}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Escalation Matrix */}
                <div className="overflow-hidden rounded-xl border border-dhs-border bg-white">
                  <div className="dhs-sec-bar flex min-h-[46px] flex-wrap items-center gap-2 rounded-t-[11px] bg-dhs-dark px-3 py-2 text-white md:h-[46px] md:flex-nowrap md:gap-2.5 md:px-3.5 md:py-0">
                    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="2"
                      >
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        <path d="m9 12 2 2 4-4" />
                      </svg>
                    </span>
                    <h2 className="m-0 text-[15px] font-bold">
                      5. Escalation matrix
                    </h2>
                  </div>
                  <div className="dhs-scroll-x overflow-x-auto">
                    <div className="min-w-[540px]">
                      <div className="grid grid-cols-[68px_1.15fr_1fr_1.45fr] bg-[#2a2a2a] px-3 py-2.5 text-xs font-bold text-white">
                        <div>Level</div>
                        <div>Name</div>
                        <div>Phone</div>
                        <div>Email</div>
                      </div>
                      {ESCALATION_MATRIX.map((row, i) => (
                        <div
                          key={row.level}
                          className={`grid grid-cols-[68px_1.15fr_1fr_1.45fr] items-center px-3 py-2.5 text-[13px] ${
                            i % 2 === 0 ? "bg-dhs-label" : "bg-white"
                          }`}
                        >
                          <div className="font-extrabold text-dhs-red">
                            {row.level}
                          </div>
                          <div>
                            <div className="font-medium text-dhs-dark">
                              {row.name}
                            </div>
                            {row.telegram && (
                              <a
                                href={row.telegram}
                                data-link={row.telegram}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[11.5px] font-bold text-blue-600 hover:underline"
                              >
                                Telegram
                              </a>
                            )}
                          </div>
                          <div>{row.phone}</div>
                          <div>{row.email}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}
          </>
        ),
      });
    }

    // Page 4: Customer Acceptance & Password Policy
    if (
      !salesCreateView &&
      (!salesFilterActive || isSectionShared(activeEditable, "acceptance"))
    ) {
      visiblePages.push({
        key: "page-acceptance",
        content: (
          <>
            <div className={sectionWrapCls("acceptance")}>
              <div className="dhs-sec-bar flex min-h-[46px] flex-wrap items-center gap-2 rounded-t-[11px] bg-dhs-dark px-3 py-2 text-white md:h-[46px] md:flex-nowrap md:gap-2.5 md:px-3.5 md:py-0">
                <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth="2"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <path d="m9 12 2 2 4-4" />
                  </svg>
                </span>
                <h2 className="m-0 text-[15px] font-bold">
                  6. Customer acceptance
                </h2>
                {renderSectionControls({
                  secKey: "acceptance",
                  onResetSec: () =>
                    setReport((r) => ({
                      ...r,
                      acceptance: createInitialReport().acceptance,
                    })),
                })}
              </div>

              <div className="flex flex-col gap-3.5 p-3.5">
                <div className="rounded-xl border border-dhs-border bg-[#f6f1f0] px-4 py-3.5 text-[13px] italic leading-relaxed text-[#4a4a4a]">
                  The above Virtual Machine and associated services have been
                  delivered as per the agreed configuration. The customer
                  confirms that the delivered service has been received and the
                  access/connectivity has been checked to the extent applicable
                  at the time of delivery.
                </div>

                <div className="flex flex-col items-start gap-4 md:flex-row">
                  <div
                    className={`w-full flex-none md:w-[380px] ${
                      options.hideRepIfEmpty && isRepEmpty ? "dhs-rep-hide" : ""
                    }`}
                  >
                    <div className="flex h-[38px] items-center justify-center gap-1.5 rounded-t-[10px] bg-dhs-dark text-white">
                      <h2 className="m-0 text-[13px] font-bold tracking-wide">
                        DHS REPRESENTATIVE
                      </h2>
                      <span className="nocap rounded bg-rose-500/25 px-1.5 py-0.5 text-[10px] font-extrabold text-rose-200 ring-1 ring-rose-400/40">
                        REQUIRED *
                      </span>
                    </div>
                    <div className="space-y-3 rounded-b-[10px] border border-t-0 border-dhs-border bg-white p-3.5">
                      <div data-err-key="acceptance.representativeName">
                        <label className="mb-1 block text-xs font-bold text-[#6b6b6b]">
                          DHS Representative:
                          <span className="nocap ml-0.5 text-red-600">*</span>
                        </label>
                        <div
                          className={`rounded-lg border px-2.5 py-1.5 transition ${
                            errors["acceptance.representativeName"]
                              ? "border-rose-500 bg-rose-50/45"
                              : isFieldLocked("acceptance.representativeName")
                                ? "border-[#d9d2d0] bg-[#f3f0ef] opacity-75"
                                : "border-[#d9d2d0] bg-[#faf8f7] focus-within:border-dhs-red focus-within:bg-white"
                          }`}
                        >
                          <input
                            className="w-full bg-transparent text-[13px] font-medium text-dhs-dark outline-none disabled:cursor-not-allowed"
                            placeholder="Representative Name"
                            value={acceptance.representativeName}
                            disabled={
                              isSectionLocked("acceptance") ||
                              isFieldLocked("acceptance.representativeName")
                            }
                            onChange={(e) =>
                              updateAcceptance(
                                "representativeName",
                                e.target.value,
                              )
                            }
                          />
                        </div>
                        {errors["acceptance.representativeName"] && (
                          <FieldError
                            msg={errors["acceptance.representativeName"]}
                          />
                        )}
                      </div>

                      <div data-err-key="acceptance.signatureDataUrl">
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#6b6b6b]">
                            Signature:
                            <span className="nocap ml-0.5 text-red-600">*</span>
                          </span>
                          {!isSectionLocked("acceptance") &&
                            !isFieldLocked("acceptance.signatureDataUrl") && (
                              <span className="nocap flex shrink-0 gap-1.5">
                                <button
                                  type="button"
                                  className={CLS_SMALL_BTN}
                                  onClick={clearSig}
                                >
                                  Clear
                                </button>
                                <button
                                  type="button"
                                  className={CLS_SMALL_BTN}
                                  onClick={() => sigFileRef.current?.click()}
                                >
                                  Upload image
                                </button>
                                <input
                                  ref={sigFileRef}
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={handleSigUpload}
                                />
                              </span>
                            )}
                        </div>

                        <div
                          className={`h-[130px] w-full overflow-hidden rounded-lg border ${
                            errors["acceptance.signatureDataUrl"]
                              ? "border-rose-500 bg-rose-50/30"
                              : isFieldLocked("acceptance.signatureDataUrl")
                                ? "border-[#d9d2d0] bg-[#f3f0ef] opacity-75"
                                : "border-[#d9d2d0] bg-white"
                          }`}
                        >
                          {isOffscreen ? (
                            acceptance.signatureDataUrl ? (
                              <img
                                src={acceptance.signatureDataUrl}
                                alt="DHS Representative Signature"
                                className="block h-[130px] w-full object-contain"
                              />
                            ) : null
                          ) : (
                            <canvas
                              ref={sigCanvasRef}
                              width={360}
                              height={130}
                              className={`block h-[130px] w-full touch-none ${
                                isSectionLocked("acceptance") ||
                                isFieldLocked("acceptance.signatureDataUrl")
                                  ? "cursor-not-allowed"
                                  : "cursor-crosshair"
                              }`}
                              onPointerDown={startSigDraw}
                              onPointerMove={moveSigDraw}
                              onPointerUp={endSigDraw}
                              onPointerCancel={endSigDraw}
                              onPointerLeave={endSigDraw}
                            />
                          )}
                        </div>
                        {errors["acceptance.signatureDataUrl"] && (
                          <FieldError
                            msg={errors["acceptance.signatureDataUrl"]}
                          />
                        )}
                      </div>

                      <div data-err-key="acceptance.date">
                        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                          <span className="shrink-0 text-xs font-bold text-[#6b6b6b]">
                            Date:
                            <span className="nocap ml-0.5 text-red-600">*</span>
                          </span>
                          <div
                            className={`min-w-0 flex-1 rounded-lg ${
                              errors["acceptance.date"]
                                ? "ring-1 ring-rose-500 bg-rose-50/45"
                                : ""
                            }`}
                          >
                            <DatePicker
                              value={acceptance.date}
                              placeholder="Select acceptance date"
                              disabled={
                                isSectionLocked("acceptance") ||
                                isFieldLocked("acceptance.date")
                              }
                              onChange={(val) => updateAcceptance("date", val)}
                            />
                          </div>
                        </div>
                        <span className="ctl-print hidden font-semibold">
                          {formatIsoToDisplay(acceptance.date)}
                        </span>
                        {errors["acceptance.date"] && (
                          <FieldError msg={errors["acceptance.date"]} />
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-1 items-center gap-3.5 rounded-xl border border-[#f3b9b2] bg-[#fdecea] p-4 text-[13px] leading-relaxed text-[#4a1d18]">
                    <svg
                      width="32"
                      height="32"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#B42318"
                      strokeWidth="1.8"
                      className="shrink-0"
                    >
                      <circle cx="12" cy="12" r="10" />
                      <path d="M12 6v6l4 2" />
                    </svg>
                    <div className="w-px self-stretch bg-[#eba79f]" />
                    <div>
                      <b className="text-sm text-[#b42318]">Important note</b>
                      <br />
                      If we do not receive any concerns or discrepancies from
                      your end within{" "}
                      <b className="text-[15px] text-[#b42318]">24 hours</b> of
                      this email, the service delivery will be considered
                      accepted and completed.
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Password Policy Recommendation */}
            {!salesFilterActive && (
              <>
                <div className="overflow-hidden rounded-xl border border-dhs-border bg-white">
                  <div className="dhs-sec-bar flex min-h-[46px] flex-wrap items-center gap-2 rounded-t-[11px] bg-dhs-dark px-3 py-2 text-white md:h-[46px] md:flex-nowrap md:gap-2.5 md:px-3.5 md:py-0">
                    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="2"
                      >
                        <rect x="4" y="11" width="16" height="10" rx="2" />
                        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                      </svg>
                    </span>
                    <h2 className="m-0 text-[15px] font-bold">
                      7. Password policy recommendation
                    </h2>
                  </div>
                  <div className="bg-[#fff8e8] px-4 py-3.5 text-[13px]">
                    <b className="text-dhs-dark">
                      To maintain strong security on your server, we recommend
                      the following password policy:
                    </b>
                    <div className="mt-2 space-y-2">
                      {PASSWORD_POLICY_ITEMS.map(([k, v]) => (
                        <div
                          key={k}
                          className="flex flex-col gap-0.5 leading-snug sm:flex-row sm:gap-2.5"
                        >
                          <b className="shrink-0 text-dhs-dark sm:w-[175px]">
                            &bull; {k}
                          </b>
                          <span>{v}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="-mt-2 text-xs italic text-[#6b6b6b]">
                  DHS Cloud is not responsible for any security breach resulting
                  from weak or improperly managed passwords.
                </div>
              </>
            )}
          </>
        ),
      });
    }

    // Page 5: Do's & Don'ts + Closing Footer (Hidden in Sales View — only shared editable sections appear)
    if (!salesFilterActive && !salesCreateView) {
      visiblePages.push({
        key: "page-dosdonts",
        content: (
          <>
            <div className="overflow-hidden rounded-xl border border-dhs-border bg-white">
              <div className="dhs-sec-bar flex min-h-[46px] flex-wrap items-center gap-2 rounded-t-[11px] bg-dhs-dark px-3 py-2 text-white md:h-[46px] md:flex-nowrap md:gap-2.5 md:px-3.5 md:py-0">
                <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth="2"
                  >
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                    <path d="m9 12 2 2 4-4" />
                  </svg>
                </span>
                <h2 className="m-0 text-[15px] font-bold">
                  8. Do&apos;s &amp; Don&apos;ts for improved server security
                  health
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-3.5 p-3.5 md:grid-cols-2">
                <div className="rounded-[10px] border border-[#a8dfc0] bg-[#f0faf4] p-4 text-[13px] leading-snug text-[#14532d]">
                  <b className="text-sm tracking-[2px]">&#10003; DO&apos;S</b>
                  <div className="mt-2.5 space-y-2">
                    {DOS_LIST.map((item) => (
                      <div key={item} className="flex gap-2">
                        <span>&bull;</span>
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-[10px] border border-[#f3b9b2] bg-[#fff1f0] p-4 text-[13px] leading-snug text-[#7f1d1d]">
                  <b className="text-sm tracking-[2px]">&#10007; DON&apos;TS</b>
                  <div className="mt-2.5 space-y-2">
                    {DONTS_LIST.map((item) => (
                      <div key={item} className="flex gap-2">
                        <span>&bull;</span>
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="-mt-2 text-xs italic text-[#6b6b6b]">
              Following these practices significantly reduces the risk of
              security incidents. DHS Cloud recommends periodic security audits
              for all hosted VMs.
            </div>

            <div className="px-1 text-sm italic text-dhs-dark">
              Thank you once again for trusting DHS Cloud Services. We look
              forward to providing you with a reliable and seamless hosting
              experience.
            </div>

            <div className="relative flex min-h-[140px] flex-col items-start gap-4 overflow-hidden rounded-xl bg-dhs-dark px-6 py-5 text-white md:flex-row md:items-center md:gap-6">
              <svg
                width="752"
                height="140"
                viewBox="0 0 752 140"
                className="pointer-events-none absolute left-0 top-0 hidden md:block"
                aria-hidden="true"
              >
                <polygon points="640,140 700,0 752,0 752,140" fill="#D2462A" />
                <polygon
                  points="626,140 640,140 700,0 686,0"
                  fill="#fff"
                  opacity="0.18"
                />
              </svg>

              <div className="relative z-10">
                <span className="text-xs text-[#bdbdbd]">Best Regards,</span>
                <br />
                <b className="text-xl">DHS Cloud Services</b>
              </div>

              <div className="relative z-10 hidden h-[84px] w-px bg-[#555555] md:block" />

              <div className="relative z-10 flex flex-col gap-1.5 text-[13px]">
                <span>helpdesk@dhscloudservices.com</span>
                <span>+91 8069880300</span>
                <a
                  href="https://web.telegram.org/k/#@dhscloudsupportbot"
                  data-link="https://web.telegram.org/k/#@dhscloudsupportbot"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-white hover:underline"
                >
                  Telegram: @dhscloudsupportbot
                </a>
              </div>

              <div className="relative z-10 md:ml-auto md:text-right">
                <div className="text-xl font-bold italic">Happy Hosting!</div>
                <div className="mt-1.5 text-[11px] tracking-[2px]">
                  — DHS CLOUD SERVICES —
                </div>
              </div>
            </div>
          </>
        ),
      });
    }

    if (salesFilterActive && visiblePages.length === 0) {
      return (
        <div className="mx-auto my-8 w-[calc(100%-16px)] max-w-[640px] rounded-2xl border border-amber-300 bg-amber-50 p-6 text-center shadow-sm">
          <h3 className="m-0 text-base font-extrabold text-amber-900">
            No Sections Shared on This Link
          </h3>
          <p className="mt-2 mb-0 text-xs leading-relaxed text-amber-800">
            Admin has not enabled any section or VM for editing on this Sales
            link. Please contact the Admin to share the required section(s).
          </p>
        </div>
      );
    }

    const dynamicTotal = visiblePages.length;
    return (
      <>
        {visiblePages.map((pg, idx) =>
          renderPage({
            ...pg,
            isFirstPage: idx === 0,
            pageNumber: idx + 1,
            pageTotal: dynamicTotal,
          }),
        )}
      </>
    );
  };

  return (
    <div className="min-h-[100dvh] overflow-x-clip pb-[max(2rem,env(safe-area-inset-bottom))]">
      <style>{`
        /* Keep scrollbar gutter stable & isolate sticky header on its own GPU layer */
        html {
          scrollbar-gutter: stable;
          -webkit-text-size-adjust: 100%;
        }
        * {
          -webkit-tap-highlight-color: transparent;
        }
        button, a, input, select, textarea, label {
          touch-action: manipulation;
        }
        .dhs-scroll-x {
          -webkit-overflow-scrolling: touch;
          scrollbar-width: thin;
        }
        .dhs-scroll-x::-webkit-scrollbar {
          height: 4px;
        }
        .dhs-scroll-x::-webkit-scrollbar-thumb {
          background: rgba(148, 163, 184, 0.45);
          border-radius: 9999px;
        }
        /* Prevent iOS Safari zoom when focusing inputs on phones/tablets without affecting PDF/desktop */
        @media (max-width: 767px) {
          input:not([type="checkbox"]):not([type="radio"]):not([type="range"]),
          textarea,
          select {
            font-size: 16px;
          }
        }
        #dhsUnifiedHeader {
          transform: translateZ(0);
          backface-visibility: hidden;
          contain: layout style;
        }

        /* Pure GPU Compositor-Only macOS Motion (transform + opacity only = zero jitter) */
        @keyframes dhsBackdropIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes dhsBackdropOut {
          from { opacity: 1; }
          to { opacity: 0; }
        }
        @keyframes dhsGenieIn {
          0% {
            opacity: 0;
            transform: translate3d(var(--genie-x, 0px), var(--genie-y, -120px), 0) scale(0.16);
          }
          100% {
            opacity: 1;
            transform: translate3d(0, 0, 0) scale(1);
          }
        }
        @keyframes dhsGenieOut {
          0% {
            opacity: 1;
            transform: translate3d(0, 0, 0) scale(1);
          }
          100% {
            opacity: 0;
            transform: translate3d(var(--genie-x, 0px), var(--genie-y, -120px), 0) scale(0.14);
          }
        }
        @keyframes dhsMacModalIn {
          0% {
            opacity: 0;
            transform: translate3d(0, 12px, 0) scale(0.96);
          }
          100% {
            opacity: 1;
            transform: translate3d(0, 0, 0) scale(1);
          }
        }
        @keyframes dhsMacMenuIn {
          0% {
            opacity: 0;
            transform: translate3d(0, -4px, 0) scale(0.96);
          }
          100% {
            opacity: 1;
            transform: translate3d(0, 0, 0) scale(1);
          }
        }
        @keyframes dhsToastSlideIn {
          0% {
            opacity: 0;
            transform: translate3d(0, 14px, 0) scale(0.96);
          }
          100% {
            opacity: 1;
            transform: translate3d(0, 0, 0) scale(1);
          }
        }
        @keyframes dhsBarSlide {
          0% { transform: translate3d(-100%, 0, 0); }
          100% { transform: translate3d(300%, 0, 0); }
        }
        .dhs-backdrop-anim {
          animation: dhsBackdropIn 200ms cubic-bezier(0.22, 1, 0.36, 1) both;
          will-change: opacity;
        }
        .dhs-backdrop-out {
          animation: dhsBackdropOut 200ms cubic-bezier(0.4, 0, 1, 1) forwards;
          will-change: opacity;
          pointer-events: none;
        }
        .dhs-genie-in {
          animation: dhsGenieIn 300ms cubic-bezier(0.19, 1, 0.22, 1) both;
          will-change: transform, opacity;
          backface-visibility: hidden;
        }
        .dhs-genie-out {
          animation: dhsGenieOut 220ms cubic-bezier(0.4, 0, 0.2, 1) forwards;
          will-change: transform, opacity;
          backface-visibility: hidden;
          pointer-events: none;
        }
        .dhs-modal-anim {
          animation: dhsMacModalIn 240ms cubic-bezier(0.19, 1, 0.22, 1) both;
          will-change: transform, opacity;
          backface-visibility: hidden;
        }
        .dhs-menu-anim {
          animation: dhsMacMenuIn 160ms cubic-bezier(0.19, 1, 0.22, 1) both;
          will-change: transform, opacity;
          backface-visibility: hidden;
        }
        .dhs-toast-anim {
          animation: dhsToastSlideIn 240ms cubic-bezier(0.19, 1, 0.22, 1) both;
          will-change: transform, opacity;
        }
        .dhs-mac-bar {
          animation: dhsBarSlide 1.1s cubic-bezier(0.4, 0, 0.2, 1) infinite;
          will-change: transform;
        }
        button:not(:disabled) {
          transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1), background-color 160ms ease, border-color 160ms ease, box-shadow 160ms ease, color 160ms ease;
        }
        button:not(:disabled):active {
          transform: scale(0.97);
        }
      `}</style>
      {/* === Unified Single-Line Enterprise Header (Admin, Super Admin & Redesigned Sales View) === */}
      <header
        ref={headerRef}
        id="dhsUnifiedHeader"
        className={`nocap sticky top-0 z-[200] mb-5 w-full border-b text-white shadow-[0_4px_24px_rgba(0,0,0,0.22)] backdrop-blur-xl transition-colors ${
          isSalesMode || isSalesCreateMode
            ? "border-emerald-500/20 bg-gradient-to-r from-[#0a1411]/95 via-[#0d1915]/95 to-[#0a1411]/95"
            : "border-white/[0.08] bg-gradient-to-r from-[#0f1117]/95 via-[#131722]/95 to-[#0f1117]/95"
        }`}
      >
        <div className="mx-auto flex min-h-[56px] w-full max-w-[1440px] items-center justify-between gap-2 px-2.5 py-1.5 sm:min-h-[60px] sm:gap-3 sm:px-5 sm:py-0">
          {/* LEFT: Brand Identity + Role Badge + Live DB Status + Active Sheet Context */}
          <div className="flex min-w-0 shrink-0 items-center gap-2.5">
            <div className="flex items-center gap-2.5">
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-black tracking-tight text-white shadow-inner ${
                  isSalesMode || isSalesCreateMode
                    ? "bg-gradient-to-br from-emerald-500 to-teal-700 ring-1 ring-emerald-300/30"
                    : "bg-gradient-to-br from-dhs-red to-[#b32400] ring-1 ring-white/20"
                }`}
              >
                DC
              </div>
              <div className="flex flex-col leading-tight">
                <div className="flex items-center gap-1.5">
                  <span className="text-[13px] font-extrabold tracking-wide text-white whitespace-nowrap">
                    {isSalesCreateMode
                      ? "DHS Sales"
                      : isSalesMode
                        ? "DHS Sales View"
                        : "DHS Portal"}
                  </span>
                  <span
                    className={`hidden rounded-md px-1.5 py-[1px] text-[9.5px] font-bold uppercase tracking-wider sm:inline-flex lg:hidden xl:inline-flex ${
                      isSalesCreateMode || isSalesMode
                        ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/25"
                        : isSuperUser
                          ? "bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/25"
                          : "bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/25"
                    }`}
                  >
                    {isSalesCreateMode || isSalesMode
                      ? "VM Request"
                      : isSuperUser
                        ? "Super Admin"
                        : "Admin"}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={dbChecking}
                    onClick={async () => {
                      if (dbChecking) return;
                      const startedAt = Date.now();
                      setDbChecking(true);
                      try {
                        if (isSalesCreateMode) {
                          const h = await vmApi.health();
                          setDbStatus(h?.ok ? "online" : "offline");
                          notify(
                            h?.ok ? "System online." : "System offline.",
                            h?.ok ? "ok" : "err",
                          );
                        } else {
                          await refreshRecords();
                          notify("System online & synced.");
                        }
                      } catch (err) {
                        notify(`DB check failed: ${err.message}`, "err");
                      } finally {
                        await waitMinLoader(startedAt, 500);
                        setDbChecking(false);
                      }
                    }}
                    className="group inline-flex cursor-pointer items-center gap-1 text-[10px] font-semibold text-gray-400 transition hover:text-white"
                    title={`System status: ${dbStatus} (click to refresh)`}
                  >
                    {dbChecking ? (
                      <Spinner className="h-2.5 w-2.5 text-amber-300" />
                    ) : (
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          dbStatus === "online"
                            ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]"
                            : dbStatus === "offline"
                              ? "bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.8)]"
                              : "bg-amber-400 animate-pulse"
                        }`}
                      />
                    )}
                    <span>
                      {dbChecking
                        ? "Checking DB..."
                        : dbStatus === "online"
                          ? "DB Connected"
                          : dbStatus === "offline"
                            ? "DB Offline"
                            : "Connecting..."}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {/* Active Sheet Context Pill (Desktop Wide) */}
            {!isSalesMode && !isSalesCreateMode && (
              <div className="hidden items-center gap-1.5 border-l border-white/10 pl-2.5 2xl:flex">
                <span
                  title="Active Delivery Sheet"
                  className="max-w-[135px] truncate rounded-lg bg-white/[0.06] px-2 py-1 text-[10.5px] font-bold text-gray-200 ring-1 ring-white/[0.08]"
                >
                  {report.id || "New Sheet"}
                </span>
                {report.id && report.status && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[9.5px] font-extrabold uppercase tracking-wide ${statusChipCls(
                      report.status,
                    )}`}
                  >
                    {report.status.replace("_", " ")}
                  </span>
                )}
                {isDirty && (
                  <span
                    title="Unsaved changes"
                    className="h-2 w-2 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.7)]"
                  />
                )}
              </div>
            )}
          </div>

          {/* CENTER: Redesigned Sales View Action Bar (Tablet/Desktop) */}
          {isSalesCreateMode ? (
            <div className="hidden shrink-0 items-center gap-2 rounded-2xl border border-emerald-400/25 bg-[#0f1f1a]/90 px-2 py-1.5 shadow-[0_4px_20px_rgba(0,0,0,0.35)] backdrop-blur-md md:flex">
              <div className="hidden items-center gap-1.5 border-r border-white/10 pr-2.5 md:flex">
                <span className="inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                <span className="text-[11px] font-bold tracking-wide text-emerald-200">
                  {report.vms.length} {report.vms.length === 1 ? "VM" : "VMs"}{" "}
                  Ready
                </span>
              </div>
              <button
                type="button"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-100 transition hover:bg-emerald-500 hover:text-white"
                onClick={handleAddVm}
              >
                <span>+ Add VM</span>
              </button>
              {testButtonsEnabled && (
                <button
                  type="button"
                  title="Auto-fill random test data for Sales request testing"
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-amber-400/35 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-200 transition hover:bg-amber-500 hover:text-black"
                  onClick={handleAutoFillTest}
                >
                  <span>⚡ Test Fill</span>
                </button>
              )}
              <button
                type="button"
                title="Reset form"
                className="hidden shrink-0 whitespace-nowrap rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-gray-300 transition hover:bg-white/10 hover:text-white sm:inline-flex"
                onClick={handleReset}
              >
                Reset
              </button>
              <button
                type="button"
                disabled={salesSubmitting}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-1.5 text-xs font-extrabold text-white shadow-[0_2px_12px_rgba(16,185,129,0.4)] transition hover:from-emerald-400 hover:to-teal-400 disabled:opacity-60"
                onClick={handleSalesCreateSubmit}
              >
                {salesSubmitting ? (
                  <>
                    <Spinner className="h-3.5 w-3.5" />
                    <span>Submitting...</span>
                  </>
                ) : (
                  <span>Submit Request →</span>
                )}
              </button>
            </div>
          ) : (
            <nav className="hidden shrink-0 items-center gap-1.5 lg:flex xl:gap-2">
              {/* Primary Workspace Switcher Pill */}
              <div className="flex items-center gap-0.5 rounded-xl border border-white/[0.08] bg-white/[0.04] p-1">
                <button
                  type="button"
                  className={`whitespace-nowrap rounded-lg px-3 py-1 text-xs font-bold transition ${
                    !showAdminModal && activeModal !== "notifications"
                      ? "bg-white/15 text-white shadow-xs"
                      : "text-gray-400 hover:bg-white/[0.07] hover:text-white"
                  }`}
                  onClick={closeAllModals}
                >
                  Sheet
                </button>
                <button
                  type="button"
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1 text-xs font-bold transition ${
                    showAdminModal && adminInitialTab !== "users"
                      ? "bg-dhs-red text-white shadow-xs"
                      : "text-gray-400 hover:bg-white/[0.07] hover:text-white"
                  }`}
                  onClick={(e) => {
                    const opening = !(
                      showAdminModal && adminInitialTab !== "users"
                    );
                    if (opening) {
                      captureModalOrigin(e);
                      closeAllModals(true);
                      setAdminInitialTab("records");
                      setActiveModal("admin");
                      refreshRecords().catch(() => {});
                      if (isSuperUser) refreshUsers().catch(() => {});
                    } else {
                      closeAllModals(false);
                    }
                  }}
                >
                  <span>Admin</span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold leading-none ${
                      showAdminModal && adminInitialTab !== "users"
                        ? "bg-black/25 text-white"
                        : "bg-white/10 text-gray-200"
                    }`}
                  >
                    {totalSavedVms}
                  </span>
                </button>
                {isSuperUser && (
                  <button
                    type="button"
                    title="Super Admin: Approve users & manage roles"
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1 text-xs font-bold transition ${
                      showAdminModal && adminInitialTab === "users"
                        ? "bg-blue-600 text-white shadow-xs"
                        : "text-gray-400 hover:bg-white/[0.07] hover:text-white"
                    }`}
                    onClick={(e) => {
                      captureModalOrigin(e);
                      closeAllModals(true);
                      setAdminInitialTab("users");
                      setActiveModal("admin");
                      refreshUsers().catch(() => {});
                    }}
                  >
                    <span>Users</span>
                    {pendingAccessUsers.length > 0 && (
                      <span className="inline-flex min-w-[16px] items-center justify-center rounded-full bg-dhs-red px-1 py-0.5 text-[9.5px] font-extrabold leading-none text-white animate-pulse">
                        {pendingAccessUsers.length}
                      </span>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  title="VM Creation Requests & Sales Updates"
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1 text-xs font-bold transition ${
                    activeModal === "notifications"
                      ? "bg-purple-600 text-white shadow-xs"
                      : unreadNotificationCount > 0
                        ? "bg-purple-500/20 text-purple-200 hover:bg-purple-600 hover:text-white"
                        : "text-gray-400 hover:bg-white/[0.07] hover:text-white"
                  }`}
                  onClick={(e) => {
                    const opening = activeModal !== "notifications";
                    if (opening) {
                      captureModalOrigin(e);
                      closeAllModals(true);
                      setActiveModal("notifications");
                      refreshRecords().catch(() => {});
                    } else {
                      closeAllModals(false);
                    }
                  }}
                >
                  <span>🔔</span>
                  <span>Alerts</span>
                  {totalAlertCount > 0 && (
                    <span
                      className={`inline-flex min-w-[16px] items-center justify-center rounded-full px-1 py-0.5 text-[9.5px] font-extrabold leading-none text-white ${
                        unreadNotificationCount > 0
                          ? "bg-dhs-red animate-pulse"
                          : "bg-purple-600"
                      }`}
                    >
                      {unreadNotificationCount > 0
                        ? unreadNotificationCount
                        : totalAlertCount}
                    </span>
                  )}
                </button>
              </div>

              {/* Primary Sheet Actions */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="whitespace-nowrap rounded-xl bg-white/[0.07] px-3 py-1.5 text-xs font-bold text-gray-100 ring-1 ring-white/10 transition hover:bg-dhs-red hover:text-white hover:ring-dhs-red"
                  onClick={handleAddVm}
                >
                  + Add VM
                </button>
                <button
                  type="button"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-[0_2px_10px_rgba(16,185,129,0.28)] transition hover:from-emerald-500 hover:to-green-500 disabled:opacity-65"
                  onClick={() => {
                    closeAllModals();
                    handleSave();
                  }}
                >
                  {saving && <Spinner className="h-3.5 w-3.5" />}
                  <span>{saving ? "Saving..." : "Save"}</span>
                </button>
              </div>

              {/* Compact Secondary Tools Capsule */}
              <div className="flex items-center gap-0.5 rounded-xl border border-white/[0.08] bg-white/[0.03] p-0.5">
                <button
                  type="button"
                  title="Copy Portal Login URL"
                  className="whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-semibold text-gray-300 transition hover:bg-white/10 hover:text-white"
                  onClick={copySalesRequestFormLink}
                >
                  🔗 URL
                </button>
                {testButtonsEnabled && (
                  <button
                    type="button"
                    title="Auto-fill random test data"
                    className="whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-semibold text-amber-300/90 transition hover:bg-amber-500/15 hover:text-amber-200"
                    onClick={handleAutoFillTest}
                  >
                    ⚡ Test
                  </button>
                )}
                <button
                  type="button"
                  title="Reset Delivery Sheet"
                  className="whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-semibold text-gray-400 transition hover:bg-red-500/15 hover:text-red-300"
                  onClick={handleReset}
                >
                  Reset
                </button>
              </div>
            </nav>
          )}

          {/* RIGHT: Export + Mobile Controls + Clean Profile Pill + Logout */}
          <div className="flex shrink-0 items-center gap-2">
            {!isSalesMode && !isSalesCreateMode && (
              <button
                type="button"
                title="VM Creation Alerts"
                className="relative inline-flex shrink-0 items-center whitespace-nowrap rounded-xl border border-white/10 bg-white/[0.06] px-2.5 py-1.5 text-xs font-bold text-white lg:hidden"
                onClick={() => {
                  const opening = activeModal !== "notifications";
                  closeAllModals(opening);
                  if (opening) {
                    setActiveModal("notifications");
                    refreshRecords().catch(() => {});
                    if (isSuperUser) refreshUsers().catch(() => {});
                  }
                }}
              >
                <span>🔔</span>
                {totalAlertCount > 0 && (
                  <span className="ml-1 inline-flex min-w-[16px] items-center justify-center rounded-full bg-dhs-red px-1 text-[10px] font-extrabold text-white">
                    {unreadNotificationCount > 0
                      ? unreadNotificationCount
                      : totalAlertCount}
                  </span>
                )}
              </button>
            )}

            {!isSalesMode && !isSalesCreateMode && (
              <button
                type="button"
                className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-xl border px-2.5 py-1.5 text-xs font-bold text-white lg:hidden ${
                  activeModal === "mobile-menu"
                    ? "border-dhs-red bg-dhs-red"
                    : "border-white/10 bg-white/[0.06]"
                }`}
                onClick={() =>
                  setActiveModal((cur) =>
                    cur === "mobile-menu" ? null : "mobile-menu",
                  )
                }
              >
                Menu ☰
              </button>
            )}

            {!isSalesMode && !isSalesCreateMode && (
              <button
                type="button"
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-bold text-white transition ${
                  activeModal === "features"
                    ? "bg-dhs-red shadow-[0_2px_10px_rgba(229,57,53,0.35)]"
                    : "bg-white/[0.08] ring-1 ring-white/10 hover:bg-white/15"
                }`}
                onClick={(e) => {
                  if (activeModal === "features") {
                    closeAllModals(false);
                  } else {
                    captureModalOrigin(e);
                    closeAllModals(true);
                    setActiveModal("features");
                  }
                }}
              >
                {exporting ? (
                  <Spinner className="h-3.5 w-3.5" />
                ) : (
                  <span>⚙</span>
                )}
                <span className="hidden sm:inline">
                  {exporting ? "Exporting..." : "Export"}
                </span>
              </button>
            )}

            {!isSalesMode &&
              adminUser &&
              (() => {
                const ownerEmail = String(
                  import.meta.env.VITE_OWNER_EMAIL || "tshubhamucem@gmail.com",
                )
                  .trim()
                  .toLowerCase();
                const isOwnerUser = Boolean(
                  adminUser?.isPrimarySuperAdmin ||
                  String(adminUser?.email || "")
                    .trim()
                    .toLowerCase() === ownerEmail,
                );
                const genericOwnerSet = new Set([
                  "project owner",
                  "project_owner",
                  "owner",
                  "super admin",
                  "super_admin",
                  "super_user",
                  "admin",
                ]);
                const envOwnerName = String(
                  import.meta.env.VITE_OWNER_NAME || "",
                ).trim();
                const rawCandidates = [
                  adminUser?.name,
                  adminUser?.fullName,
                  adminUser?.username,
                ];
                let headerDisplayName = "";
                for (const c of rawCandidates) {
                  const clean = String(c || "").trim();
                  if (!clean) continue;
                  if (isOwnerUser && genericOwnerSet.has(clean.toLowerCase()))
                    continue;
                  headerDisplayName = clean;
                  break;
                }
                if (!headerDisplayName) {
                  headerDisplayName = isOwnerUser
                    ? envOwnerName &&
                      !genericOwnerSet.has(envOwnerName.toLowerCase())
                      ? envOwnerName
                      : "Shubham"
                    : adminUser?.email || "User";
                }
                const headerInitial =
                  headerDisplayName.trim().slice(0, 1).toUpperCase() || "U";
                const roleLabel = isOwnerUser
                  ? "Owner · Primary Super Admin"
                  : isSuperUser
                    ? "Super Admin"
                    : isSalesCreateMode
                      ? "Sales Team"
                      : "System Admin";

                return (
                  <div
                    className={`flex items-center gap-2 rounded-full border py-1 pl-1 pr-2 transition ${
                      isOwnerUser
                        ? "border-amber-400/55 bg-gradient-to-r from-[#1c1508] via-[#2b1f0b] to-[#171209] shadow-[0_0_16px_rgba(245,158,11,0.22)] ring-1 ring-amber-300/20"
                        : isSalesCreateMode
                          ? "border-emerald-400/25 bg-emerald-500/10"
                          : isSuperUser
                            ? "border-amber-400/30 bg-white/[0.06]"
                            : "border-white/10 bg-white/[0.05]"
                    }`}
                    title={`${headerDisplayName} (${roleLabel})`}
                  >
                    <div
                      className={`relative flex h-7 w-7 shrink-0 select-none items-center justify-center rounded-full text-[11px] font-black leading-none shadow-xs ${
                        isOwnerUser
                          ? "bg-gradient-to-br from-amber-200 via-amber-400 to-orange-500 text-[#1b1102] ring-2 ring-amber-300/70 shadow-[0_0_10px_rgba(251,191,36,0.45)]"
                          : isSalesCreateMode
                            ? "bg-emerald-600 text-white"
                            : isSuperUser
                              ? "bg-gradient-to-br from-dhs-red to-amber-500 text-white ring-1 ring-amber-300/40"
                              : "bg-dhs-red text-white"
                      }`}
                    >
                      <span>{headerInitial}</span>
                      {isOwnerUser && (
                        <span
                          aria-hidden="true"
                          className="absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#18130a] ring-1 ring-amber-300/80 shadow-xs"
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
                    <div className="hidden items-center gap-1.5 xl:flex">
                      <span
                        className={`max-w-[115px] truncate text-[11.5px] font-extrabold ${
                          isOwnerUser ? "text-amber-50" : "text-gray-100"
                        }`}
                      >
                        {headerDisplayName}
                      </span>
                      {isOwnerUser ? (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-gradient-to-r from-amber-300 via-yellow-400 to-amber-500 px-1.5 py-[1.5px] text-[8.5px] font-black uppercase tracking-[0.08em] text-[#1c1204] shadow-xs">
                          <svg
                            className="h-2.5 w-2.5"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                            aria-hidden="true"
                          >
                            <path d="M5 16L3 6l5.5 4L12 4l3.5 6L21 6l-2 10H5zm14 3a1 1 0 01-1 1H6a1 1 0 01-1-1v-1h14v1z" />
                          </svg>
                          OWNER
                        </span>
                      ) : isSuperUser ? (
                        <span className="rounded-full border border-amber-400/40 bg-amber-400/15 px-1.5 py-[1px] text-[8.5px] font-extrabold uppercase tracking-wider text-amber-200">
                          SUPER
                        </span>
                      ) : null}
                    </div>
                    {onLogout && (
                      <button
                        type="button"
                        title="Logout"
                        className={`ml-0.5 rounded-full px-2 py-0.5 text-[10.5px] font-bold transition ${
                          isOwnerUser
                            ? "border border-amber-400/25 bg-amber-500/15 text-amber-100 hover:border-red-400/40 hover:bg-red-500/25 hover:text-red-100"
                            : "bg-white/[0.08] text-gray-300 hover:bg-red-500/25 hover:text-red-200"
                        }`}
                        onClick={handleRequestLogout}
                      >
                        Logout
                      </button>
                    )}
                  </div>
                );
              })()}

            {!isSalesMode && !adminUser && onLogout && (
              <button
                type="button"
                className="shrink-0 whitespace-nowrap rounded-xl border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs font-bold text-gray-200 transition hover:border-red-400/50 hover:bg-red-500/20 hover:text-white"
                onClick={handleRequestLogout}
              >
                Logout
              </button>
            )}
          </div>
        </div>
        {/* Mobile Sales View Compact Action Strip (< md screens so phones never overflow) */}
        {isSalesCreateMode && (
          <div className="flex items-center justify-between gap-1.5 border-t border-emerald-500/20 bg-[#0c1a16]/95 px-2.5 py-2 md:hidden">
            <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto dhs-scroll-x">
              <button
                type="button"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1.5 text-[11.5px] font-bold text-emerald-100"
                onClick={handleAddVm}
              >
                <span>+ Add VM ({report.vms.length})</span>
              </button>
              {testButtonsEnabled && (
                <button
                  type="button"
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-amber-400/35 bg-amber-500/15 px-2.5 py-1.5 text-[11.5px] font-bold text-amber-200"
                  onClick={handleAutoFillTest}
                >
                  <span>⚡ Test</span>
                </button>
              )}
              <button
                type="button"
                className="inline-flex shrink-0 whitespace-nowrap rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-[11.5px] font-semibold text-gray-200"
                onClick={handleReset}
              >
                Reset
              </button>
            </div>
            <button
              type="button"
              disabled={salesSubmitting}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-gradient-to-r from-emerald-500 to-teal-500 px-3 py-1.5 text-[11.5px] font-extrabold text-white shadow-sm disabled:opacity-60"
              onClick={handleSalesCreateSubmit}
            >
              {salesSubmitting ? (
                <>
                  <Spinner className="h-3 w-3" />
                  <span>Sending...</span>
                </>
              ) : (
                <span>Submit →</span>
              )}
            </button>
          </div>
        )}
        {/* Slim Live Activity Bar when saving, exporting, submitting, or syncing */}
        {(saving || salesSubmitting || exporting || loadingRecords) && (
          <div className="h-[2px] w-full overflow-hidden bg-white/10">
            <div
              className={`dhs-mac-bar h-full w-1/3 ${
                isSalesCreateMode
                  ? "bg-gradient-to-r from-transparent via-emerald-400 to-transparent"
                  : "bg-gradient-to-r from-transparent via-dhs-red to-transparent"
              }`}
            />
          </div>
        )}
      </header>

      {/* Non-intrusive Floating Status Pill for Heavy Actions (Exporting / Submitting) */}
      {(exporting || salesSubmitting) && (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[10050] flex justify-center px-3">
          <div className="dhs-toast-anim nocap pointer-events-auto flex items-center gap-2.5 rounded-full border border-white/15 bg-[#12151f]/95 px-4 py-2.5 text-xs font-bold text-white shadow-2xl backdrop-blur-md">
            <Spinner className="h-4 w-4 text-dhs-red" />
            <span>{exporting ? exportLabel : "Submitting request..."}</span>
          </div>
        </div>
      )}

      {/* === Last Downloaded File & Password Banner (stays visible even after auto-reset) === */}
      {lastDownloadInfo && !isSalesMode && (
        <div className="nocap mx-auto mb-4 flex w-[calc(100%-16px)] max-w-[800px] flex-wrap items-center gap-3 rounded-xl border border-green-200 bg-white px-4 py-3 text-xs shadow-md">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-green-100 text-green-700">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M5 13l4 4L19 7" />
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-green-700">
                Download Ready
              </span>
              <span className="truncate rounded bg-[#f6f1f0] px-2 py-0.5 text-[11.5px] font-bold text-dhs-dark">
                {lastDownloadInfo.files.join(", ")}
              </span>
            </div>
            {lastDownloadInfo.passwordProtected ? (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#4a4a4a]">
                <span>
                  {lastDownloadInfo.format === "pdf"
                    ? "Open Password:"
                    : "ZIP Password:"}{" "}
                  <b className="rounded bg-green-50 px-1.5 py-0.5 text-green-900">
                    {lastDownloadInfo.userPassword}
                  </b>
                </span>
              </div>
            ) : (
              <div className="mt-1 text-[11.5px] text-[#6b6b6b]">
                No password protection
              </div>
            )}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {lastDownloadInfo.passwordProtected && (
              <button
                type="button"
                className="rounded-lg bg-green-700 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-green-800"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(
                      lastDownloadInfo.userPassword,
                    );
                    notify(`Copied password: ${lastDownloadInfo.userPassword}`);
                  } catch {
                    notify("Copy failed", "err");
                  }
                }}
              >
                Copy Password
              </button>
            )}
            <button
              type="button"
              aria-label="Dismiss"
              title="Dismiss"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-dhs-border bg-[#faf8f7] text-dhs-dark transition hover:border-red-200 hover:bg-red-50 hover:text-dhs-red"
              onClick={() => setLastDownloadInfo(null)}
            >
              <CloseIcon className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* === Persistent Critical Storage Alert Banner (Visible to ALL Roles including Non-Super Admin) === */}
      {dbStorage?.isStorageFull && (
        <div
          role="alert"
          className="nocap mx-auto mb-4 flex w-[calc(100%-16px)] max-w-[800px] flex-wrap items-center justify-between gap-2.5 rounded-xl border-2 border-red-500 bg-red-50 px-4 py-3 text-xs text-red-950 shadow-sm"
        >
          <div className="min-w-0 flex-1">
            <div className="font-extrabold uppercase tracking-wide text-red-700">
              ⚠ Critical Storage Alert — New VM Delivery Blocked
            </div>
            <div className="mt-0.5 font-semibold text-red-900">
              {dbStorage.warningMessage ||
                "Database storage has reached its critical alert limit. Please delete old VMs or increase storage limit before delivering any new VM."}
            </div>
            <div className="mt-1 text-[11px] font-bold text-red-700/90 tabular-nums">
              Usage: {Number(dbStorage.usedPercent || 0).toFixed(2)}% / Alert
              threshold: {dbStorage.alertThresholdPercent || 85}% (
              {dbStorage.limitMb || 512} MB limit)
            </div>
          </div>
          {!isSalesCreateMode && (
            <button
              type="button"
              onClick={(e) => {
                captureModalOrigin(e);
                setAdminInitialTab("records");
                setActiveModal("admin");
                refreshRecords().catch(() => {});
                refreshStorage().catch(() => {});
              }}
              className="shrink-0 rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-extrabold text-white shadow-xs transition hover:bg-red-700"
            >
              Open Admin Panel →
            </button>
          )}
        </div>
      )}

      {/* === Sales VM Creation Request Banner === */}
      {isSalesCreateMode && (
        <div className="nocap mx-auto mb-4 flex w-[calc(100%-16px)] max-w-[800px] flex-wrap items-center justify-between gap-2 rounded-xl border border-green-300 bg-green-50 px-4 py-3 text-xs text-green-950 shadow-sm">
          <div>
            <b>Sales VM Creation Request Form</b>
            {adminUser?.email && (
              <span className="ml-2 rounded-full bg-green-200/80 px-2 py-0.5 text-[10.5px] font-bold text-green-950">
                Signed in: {adminUser.name} ({adminUser.email})
              </span>
            )}
            <div className="mt-1">
              Fill Customer Details, Requested VM Specs &amp; Security/Backup
              requirements, then click <b>Submit VM Request</b>. The System
              Admin team will receive an instant alert to create and deliver the
              VM.
            </div>
          </div>
        </div>
      )}

      {/* === Admin Pending Sales Request Notification Banner (Quick 1-Click) === */}
      {!isSalesMode && !isSalesCreateMode && unreadNotificationCount > 0 && (
        <div className="nocap mx-auto mb-4 flex w-[calc(100%-16px)] max-w-[800px] flex-wrap items-center justify-between gap-2.5 rounded-xl border border-purple-300 bg-purple-50 px-4 py-3 text-xs text-purple-950 shadow-sm">
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-purple-600 text-xs font-extrabold text-white">
              🔔
            </span>
            <div>
              <div className="font-extrabold text-purple-950">
                {unreadNotificationCount} New Alert
                {unreadNotificationCount > 1 ? "s" : ""}{" "}
                {pendingAccessUsers.length > 0 && adminNotifications.length > 0
                  ? `(${pendingAccessUsers.length} Access Approval, ${adminNotifications.length} VM Request)`
                  : pendingAccessUsers.length > 0
                    ? "(Pending Google Access Approval)"
                    : "(Sales VM Creation Request)"}
              </div>
              <div className="text-[11px] text-purple-800">
                {pendingAccessUsers.length > 0
                  ? `User waiting for approval: ${pendingAccessUsers[0]?.name} (${pendingAccessUsers[0]?.email})`
                  : adminNotifications[0]?.notificationMessage ||
                    `Customer: ${adminNotifications[0]?.customer?.name || adminNotifications[0]?.id}`}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="rounded-lg bg-purple-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-purple-800"
              onClick={() => {
                closeAllModals(true);
                setActiveModal("notifications");
              }}
            >
              View Alerts ({totalAlertCount})
            </button>
          </div>
        </div>
      )}

      {/* === Single-VM Edit Focus Banner (Multi-VM Customer Record) === */}
      {!isSalesCreateMode && focusedVmId && report.vms.length > 1 && (
        <div className="nocap mx-auto mb-3 flex w-full max-w-[210mm] items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-900 shadow-xs">
          <div className="flex items-center gap-2 font-bold">
            <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
              SINGLE VM EDIT
            </span>
            <span>
              Showing only VM{" "}
              {Math.max(
                1,
                report.vms.findIndex((v) => v.id === focusedVmId) + 1,
              )}{" "}
              of {report.vms.length} for {report.customer?.name || report.id}.
              Other VMs remain untouched.
            </span>
          </div>
          <button
            type="button"
            className="shrink-0 rounded-lg border border-blue-300 bg-white px-3 py-1 text-[11px] font-extrabold text-blue-700 hover:bg-blue-600 hover:text-white"
            onClick={() => setFocusedVmId(null)}
          >
            Show All {report.vms.length} VMs
          </button>
        </div>
      )}

      {/* === Always-Mounted A4 Delivery Sheet === */}
      <div id="pages">{renderSheetPages(report, false)}</div>

      {/* === Bottom Submit Bar in Sales VM Request Mode === */}
      {isSalesCreateMode && (
        <div className="nocap mx-auto mt-2 mb-8 flex w-[calc(100%-16px)] max-w-[800px] flex-wrap items-center justify-between gap-3 rounded-2xl border border-green-300 bg-white px-5 py-4 shadow-md">
          <div className="text-xs text-[#4a4a4a]">
            <b>Ready to send?</b> Submitting will send this request to the Admin
            team immediately.
          </div>
          <button
            type="button"
            disabled={salesSubmitting}
            className="rounded-xl bg-green-600 px-5 py-2.5 text-xs font-extrabold text-white shadow transition hover:bg-green-700 disabled:opacity-60"
            onClick={handleSalesCreateSubmit}
          >
            {salesSubmitting ? "Submitting..." : "✓ Submit VM Creation Request"}
          </button>
        </div>
      )}

      {/* === Admin Panel Modal === */}
      {showAdminModal && !isSalesMode && (
        <AdminPanel
          records={records}
          activeId={report.id}
          dbStatus={dbStatus}
          dbStorage={dbStorage}
          onRefreshStorage={refreshStorage}
          onUpdateStorageSettings={handleUpdateStorageSettings}
          onSyncStorageCapacity={handleSyncStorageCapacity}
          onBulkDeleteVms={handleBulkDeleteVms}
          isSuperUser={isSuperUser}
          currentUserEmail={adminUser?.email || ""}
          initialTab={adminInitialTab}
          portalUsers={portalUsers}
          onRefreshUsers={refreshUsers}
          onPreApproveUser={handlePreApproveUser}
          onUpdateUserAccess={handleUpdateUserAccess}
          onDeleteUser={handleDeleteUser}
          customAccountManagers={accountManagersList}
          allowNormalUsersAddAm={allowNormalUsersAddAm}
          onRefreshAccountManagers={refreshAccountManagers}
          onToggleAllowNormalUsersAddAm={handleToggleAllowNormalUsersAddAm}
          testButtonsEnabled={testButtonsEnabled}
          onToggleTestButtons={handleToggleTestButtons}
          onAddAccountManager={(m) => handleAddAccountManager(m, false)}
          onDeleteAccountManager={handleDeleteAccountManager}
          excelFileName={excelFileName}
          onSyncExcel={handleSyncLinkedExcelNow}
          onLinkExcel={() => handleLinkExistingExcel({ resumePending: false })}
          googleSheetConfig={googleSheetConfig}
          onRefreshGoogleSheet={refreshGoogleSheetConfig}
          onUpdateGoogleSheetSettings={handleUpdateGoogleSheetSettings}
          onTestGoogleSheet={handleTestGoogleSheet}
          onSyncGoogleSheetNow={handleSyncGoogleSheetNow}
          exporting={exporting}
          loadingRecords={loadingRecords}
          isClosing={isClosingModal}
          genieStyle={modalGenieStyle}
          onExportRecord={handleExportAdminRecord}
          onClose={closeAllModals}
          onLogout={onLogout}
          onRefresh={async () => {
            try {
              await refreshRecords();
              notify("Records refreshed.");
            } catch (err) {
              notify(err.message, "err");
            }
          }}
          onNewSheet={() => {
            setReport(createCleanInitialReport());
            setFocusedVmId(null);
            setTestFillActive(false);
            setErrors({});
            setHasValidated(false);
            setIsDirty(false);
            closeAllModals();
            notify("Started a new blank sheet.");
          }}
          onEditRecord={(rec, focusVmId = null) => {
            const norm = normalizeReport(rec);
            setReport(norm);
            setTestFillActive(false);
            setErrors({});
            setHasValidated(false);
            setIsDirty(false);
            closeAllModals();
            if (focusVmId && norm.vms.length > 1) {
              const matchedIdx = norm.vms.findIndex((v) => v.id === focusVmId);
              setFocusedVmId(focusVmId);
              setScrollToVmId(focusVmId);
              notify(
                `Editing VM ${matchedIdx >= 0 ? matchedIdx + 1 : 1} of ${norm.vms.length} (${rec.id})`,
              );
            } else {
              setFocusedVmId(null);
              if (focusVmId) setScrollToVmId(focusVmId);
              notify(`Loaded record ${rec.id}`);
            }
          }}
          onStatusChange={async (
            id,
            nextStatus,
            vmIdx = null,
            superOverride = null,
          ) => {
            if (!isSuperUser && !superOverride) {
              notify(
                "Only Super Admin can manually change status. Download the PDF/report to mark as Delivered.",
                "err",
              );
              return;
            }
            // Request Excel write permission IMMEDIATELY inside click/change gesture before async API calls
            if (excelHandleRef.current) {
              await ensureExcelWritePermission();
            }
            try {
              const updated = await vmApi.updateStatus(id, nextStatus, {
                vmIndex: vmIdx,
                superOverride:
                  superOverride && typeof superOverride === "object"
                    ? superOverride
                    : null,
              });
              const fresh = await refreshRecords();
              const listForExcel =
                Array.isArray(fresh) && fresh.length
                  ? fresh
                  : mergeRecordIntoList(records, updated);

              if (report.id === id && updated) {
                setReport(normalizeReport(updated));
              }

              const prevRec = records.find(
                (r) => (r.id || r.recordId || r._id) === id,
              );
              const prevVmStatus =
                typeof vmIdx === "number" && prevRec?.vms?.[vmIdx]
                  ? prevRec.vms[vmIdx].status || prevRec.status
                  : prevRec?.status;
              const touchesDelivered =
                nextStatus === "DELIVERED" || prevVmStatus === "DELIVERED";

              if (touchesDelivered && excelHandleRef.current) {
                const syncRes = await writeExcelToLinkedFile(listForExcel, {
                  requestPerm: true,
                });
                if (syncRes.ok) {
                  notify(`Status updated to ${nextStatus}.`);
                } else if (syncRes.reason === "locked") {
                  notify(
                    `Status updated. Close Excel file & click Sync.`,
                    "warn",
                  );
                } else {
                  notify(
                    `Status updated. Click Sync Excel to update file.`,
                    "warn",
                  );
                }
              } else {
                notify(`Status updated to ${nextStatus}.`);
              }
              refreshStorage();
            } catch (err) {
              notify(err.message, "err");
              if (superOverride) throw err;
            }
          }}
          onDeleteRecord={async (id, vmIdx = null) => {
            const targetId = String(id || "");
            mutationSeqRef.current += 1;
            mutatingRef.current = true;
            const prevRecords = records;
            const targetRec = prevRecords.find(
              (r) => String(r.id || r.recordId || r._id || "") === targetId,
            );
            const hasMultipleVms =
              targetRec &&
              Array.isArray(targetRec.vms) &&
              targetRec.vms.length > 1 &&
              typeof vmIdx === "number" &&
              vmIdx >= 0 &&
              vmIdx < targetRec.vms.length;

            const wasDelivered = hasMultipleVms
              ? targetRec.vms[vmIdx]?.status === "DELIVERED" ||
                targetRec.status === "DELIVERED"
              : targetRec?.status === "DELIVERED" ||
                (Array.isArray(targetRec?.vms) &&
                  targetRec.vms.some((v) => v?.status === "DELIVERED"));

            // Instant UI removal (functional update so rapid deletes never conflict)
            let optimisticList = prevRecords;
            if (hasMultipleVms) {
              const nextVms = targetRec.vms.filter((_, i) => i !== vmIdx);
              optimisticList = prevRecords.map((r) =>
                String(r.id || r.recordId || r._id || "") === targetId
                  ? { ...r, vms: nextVms }
                  : r,
              );
              setRecords((cur) =>
                cur.map((r) =>
                  String(r.id || r.recordId || r._id || "") === targetId
                    ? { ...r, vms: (r.vms || []).filter((_, i) => i !== vmIdx) }
                    : r,
                ),
              );
              if (String(report.id || report.recordId || "") === targetId) {
                setReport((cur) => ({ ...cur, vms: nextVms }));
              }
            } else {
              recentlyDeletedIdsRef.current.set(targetId, Date.now());
              optimisticList = prevRecords.filter(
                (r) => String(r.id || r.recordId || r._id || "") !== targetId,
              );
              setRecords((cur) =>
                cur.filter(
                  (r) => String(r.id || r.recordId || r._id || "") !== targetId,
                ),
              );
              if (String(report.id || report.recordId || "") === targetId) {
                setReport(createCleanInitialReport());
                setIsDirty(false);
              }
            }

            if (wasDelivered && excelHandleRef.current) {
              await ensureExcelWritePermission();
            }

            let dbMutated = false;
            try {
              if (hasMultipleVms) {
                const removedIp =
                  targetRec.vms[vmIdx]?.publicIp || `VM ${vmIdx + 1}`;
                const nextVms = targetRec.vms.filter((_, i) => i !== vmIdx);
                const delRes = await vmApi.deleteVm(targetId, vmIdx);
                dbMutated = true;
                const finalRec =
                  delRes?.record && Array.isArray(delRes.record.vms)
                    ? delRes.record
                    : { ...targetRec, vms: nextVms };
                setRecords((cur) =>
                  cur.map((r) =>
                    String(r.id || r.recordId || r._id || "") === targetId
                      ? finalRec
                      : r,
                  ),
                );
                if (String(report.id || report.recordId || "") === targetId) {
                  setReport(normalizeReport(finalRec));
                }
                refreshStorage();
                if (wasDelivered && excelHandleRef.current) {
                  writeExcelToLinkedFile(optimisticList, {
                    requestPerm: true,
                  }).catch(() => {});
                }
                notify(`VM removed from ${targetId}.`, "warn");
              } else {
                await vmApi.deleteVm(targetId);
                dbMutated = true;
                refreshStorage();
                if (wasDelivered && excelHandleRef.current) {
                  writeExcelToLinkedFile(optimisticList, {
                    requestPerm: true,
                  }).catch(() => {});
                }
                notify(`Deleted ${targetId}.`, "warn");
              }
            } catch (err) {
              // ONLY restore UI if the MongoDB delete/update itself failed
              if (!dbMutated) {
                recentlyDeletedIdsRef.current.delete(targetId);
                setRecords(prevRecords);
              }
              notify(err.message, "err");
            } finally {
              mutatingRef.current = false;
            }
          }}
          canDeleteAll={Boolean(
            isSuperUser ||
            adminUser?.canDeleteAll ||
            adminUser?.canDeleteDelivered,
          )}
          onDeleteAll={executeDeleteAll}
        />
      )}

      {/* === Hidden Offscreen Exact-Sheet Stage for Admin Panel PDF/Word/Image Export === */}
      {adminExportReport && (
        <div
          ref={adminExportStageRef}
          aria-hidden="true"
          style={{
            position: "fixed",
            left: "-12000px",
            top: 0,
            width: "800px",
            pointerEvents: "none",
            zIndex: -1,
            background: "#ffffff",
          }}
        >
          {renderSheetPages(adminExportReport, true)}
        </div>
      )}

      {/* === Floating Quick Scroll Nav === */}
      <div className="nocap fixed right-3 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[150] flex flex-col gap-1.5 sm:right-4 sm:bottom-5">
        <button
          type="button"
          aria-label="Scroll to top"
          title="Scroll to top"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#2b2d38] bg-[#16171d]/90 text-white shadow-lg transition hover:border-dhs-red hover:bg-dhs-red"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        >
          <ArrowUpIcon className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Scroll to bottom"
          title="Scroll to bottom"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#2b2d38] bg-[#16171d]/90 text-white shadow-lg transition hover:border-dhs-red hover:bg-dhs-red"
          onClick={() =>
            window.scrollTo({
              top: document.body.scrollHeight,
              behavior: "smooth",
            })
          }
        >
          <ArrowDownIcon className="h-4 w-4" />
        </button>
      </div>

      {/* === Features & Download Modal === */}
      {activeModal === "features" && !isSalesMode && (
        <div
          className={`${isClosingModal ? "dhs-backdrop-out" : "dhs-backdrop-anim"} nocap fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-3 backdrop-blur-[1px]`}
          onClick={() => closeAllModals(false)}
        >
          <div
            style={modalGenieStyle}
            className={`${isClosingModal ? "dhs-genie-out" : "dhs-genie-in"} flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-dhs-red bg-dhs-dark px-5 py-3.5 text-white">
              <div className="flex items-center gap-2">
                <span className="text-base">⚙</span>
                <h3 className="m-0 text-base font-extrabold">
                  Features &amp; Export Options
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-dhs-red"
                onClick={closeAllModals}
              >
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-5 overflow-y-auto p-5 text-[13px] text-[#2e2e2e]">
              {/* EXPORT / DOWNLOAD SECTION */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#6b6b6b]">
                    Export / Download
                  </span>
                  <span className="rounded bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                    Open Password:{" "}
                    {report.customer?.contact
                      ? getFirstMobilePassword(report)
                      : "Enter 1st Mobile No"}
                  </span>
                </div>

                {report.vms.length > 1 && (
                  <div className="mb-3 rounded-xl border border-dhs-border bg-[#faf8f7] p-2.5">
                    <div className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#6b6b6b]">
                      Multi-VM Mode ({report.vms.length} VMs)
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        className={`rounded-lg px-3 py-2 text-xs font-bold transition ${
                          multiVmDownloadMode === "separate"
                            ? "bg-dhs-red text-white shadow-sm"
                            : "border border-dhs-border bg-white text-dhs-dark hover:bg-gray-50"
                        }`}
                        onClick={() => setMultiVmDownloadMode("separate")}
                      >
                        Separate Files ({report.vms.length})
                      </button>
                      <button
                        type="button"
                        className={`rounded-lg px-3 py-2 text-xs font-bold transition ${
                          multiVmDownloadMode === "combined"
                            ? "bg-dhs-red text-white shadow-sm"
                            : "border border-dhs-border bg-white text-dhs-dark hover:bg-gray-50"
                        }`}
                        onClick={() => setMultiVmDownloadMode("combined")}
                      >
                        All VMs in 1 File
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {[
                    [
                      "PDF (Password Protected)",
                      () => runDownloadExport("pdf", true),
                      true,
                    ],
                    [
                      "PDF (No Password)",
                      () => runDownloadExport("pdf", false),
                      false,
                    ],
                    [
                      "Image PNG (Protected ZIP)",
                      () => runDownloadExport("image", true),
                      false,
                    ],
                    [
                      "Image PNG (No Password)",
                      () => runDownloadExport("image", false),
                      false,
                    ],
                  ].map(([label, fn, primary]) => (
                    <button
                      key={label}
                      type="button"
                      disabled={exporting}
                      className={`w-full rounded-lg px-3.5 py-2.5 text-left text-xs font-bold transition disabled:opacity-50 ${
                        primary
                          ? "bg-dhs-red text-white shadow-sm hover:bg-dhs-redHover"
                          : "border border-dhs-border bg-[#faf8f7] text-dhs-dark hover:border-dhs-red hover:bg-white"
                      }`}
                      onClick={fn}
                    >
                      {exporting ? "Exporting..." : label}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={exporting}
                    className="w-full rounded-lg border border-dhs-border bg-white px-3.5 py-2 text-center text-xs font-bold text-dhs-dark transition hover:border-dhs-dark hover:bg-gray-50 sm:col-span-2"
                    onClick={() => {
                      closeAllModals();
                      if (runStrictValidation()) window.print();
                    }}
                  >
                    Print / Save as PDF
                  </button>
                </div>
              </div>

              <div className="h-px bg-dhs-border" />

              {/* REPORT FEATURES SECTION */}
              <div>
                <div className="mb-2.5 text-[11px] font-extrabold uppercase tracking-wider text-[#6b6b6b]">
                  Report Features
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {[
                    [
                      "autoResetAfterDownload",
                      "Reset automatically after download",
                    ],
                    ["hidePasswords", "Hide passwords in downloaded file"],
                    ["showWatermark", "Show logo watermark"],
                    ["hideRepIfEmpty", "Hide DHS Rep box if empty in export"],
                  ].map(([key, label]) => (
                    <label
                      key={key}
                      className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-dhs-border bg-[#faf8f7] px-3 py-2 text-xs font-semibold text-dhs-dark"
                    >
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-dhs-red"
                        checked={options[key]}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, [key]: e.target.checked }))
                        }
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>

                <label className="mt-3 flex items-center gap-3 rounded-lg border border-dhs-border bg-[#faf8f7] px-3 py-2 text-xs font-semibold text-dhs-dark">
                  <span className="shrink-0">Watermark transparency</span>
                  <input
                    type="range"
                    min="0"
                    max="30"
                    className="flex-1 accent-dhs-red"
                    value={options.watermarkOpacity}
                    onChange={(e) =>
                      setOptions((o) => ({
                        ...o,
                        watermarkOpacity: Number(e.target.value),
                      }))
                    }
                  />
                  <span className="w-9 text-right font-extrabold text-dhs-red">
                    {options.watermarkOpacity}%
                  </span>
                </label>
              </div>

              <div className="h-px bg-dhs-border" />

              {/* LOCAL EXCEL AUTO-LOG SECTION */}
              {localExcelEnabled && (
              <div>
                <div className="mb-2.5 text-[11px] font-extrabold uppercase tracking-wider text-[#6b6b6b]">
                  Local Excel Auto-Log
                </div>

                <label className="mb-3 flex cursor-pointer items-center gap-2.5 rounded-lg border border-dhs-border bg-[#faf8f7] px-3 py-2.5 text-xs font-semibold text-dhs-dark">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-dhs-red"
                    checked={options.autoExcelOnPdf}
                    onChange={(e) =>
                      setOptions((o) => ({
                        ...o,
                        autoExcelOnPdf: e.target.checked,
                      }))
                    }
                  />
                  <span>Auto-update local Excel after download</span>
                </label>

                {excelFileName && (
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-green-300 bg-green-50 px-3 py-2 text-xs font-semibold text-green-900">
                    <span className="truncate" title={excelFileName}>
                      Linked: <b>{excelFileName}</b>
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={Boolean(excelActionBusy)}
                        className="inline-flex items-center gap-1.5 rounded-md bg-green-700 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-70"
                        onClick={handleSyncLinkedExcelNow}
                      >
                        {excelActionBusy === "sync" && (
                          <Spinner className="h-3 w-3" />
                        )}
                        <span>
                          {excelActionBusy === "sync"
                            ? "Syncing..."
                            : "Sync Now"}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(excelActionBusy)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-70"
                        onClick={handleUnlinkExcel}
                      >
                        {excelActionBusy === "unlink" && (
                          <Spinner className="h-3 w-3" />
                        )}
                        <span>
                          {excelActionBusy === "unlink"
                            ? "Unlinking..."
                            : "Unlink"}
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    className="w-full rounded-lg bg-[#16a34a] px-3.5 py-2.5 text-xs font-extrabold text-white transition hover:bg-[#15803d]"
                    onClick={() =>
                      handleLinkExistingExcel({ resumePending: false })
                    }
                  >
                    Link Existing Excel (.xlsx)
                  </button>
                  <button
                    type="button"
                    className="w-full rounded-lg bg-dhs-dark px-3.5 py-2.5 text-xs font-extrabold text-white transition hover:bg-black"
                    onClick={() =>
                      handleCreateMasterExcel({ resumePending: false })
                    }
                  >
                    Create Master Excel (.xlsx)
                  </button>
                </div>

              </div>
              )}

              {/* Centralized Google Sheet Quick Status (Team-Wide) */}
              {googleSheetConfig?.configured && (
                  <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 font-extrabold text-emerald-950">
                          <span
                            className={`h-2 w-2 rounded-full ${
                              googleSheetConfig.enabled ? "bg-emerald-500" : "bg-slate-400"
                            }`}
                          />
                          <span>
                            Centralized Google Sheet ({googleSheetConfig.enabled ? "Auto-Sync ON" : "Paused"})
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-emerald-800">
                          Tab: <b>{googleSheetConfig.tabName || "VM Delivery Records"}</b>
                          {googleSheetConfig.lastSyncedAt
                            ? ` · Last synced ${new Date(googleSheetConfig.lastSyncedAt).toLocaleTimeString()}`
                            : ""}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={gsSyncingQuick}
                          onClick={() => handleSyncGoogleSheetNow().catch(() => {})}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                        >
                          {gsSyncingQuick && <Spinner className="h-3 w-3" />}
                          <span>{gsSyncingQuick ? "Syncing..." : "Sync Sheet"}</span>
                        </button>
                        {googleSheetConfig.sheetUrl && (
                          <a
                            href={googleSheetConfig.sheetUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-md border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100"
                          >
                            Open ↗
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                )}
            </div>

            <div className="flex justify-end border-t border-dhs-border bg-dhs-label px-5 py-3">
              <button
                type="button"
                className="rounded-lg border border-[#d9d2d0] bg-white px-4 py-1.5 text-xs font-bold text-dhs-dark hover:bg-gray-50"
                onClick={closeAllModals}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === First-Time / Unlinked Local Excel Setup Modal (Shown Before Download) === */}
      {activeModal === "excel-setup" && !isSalesMode && (
        <div
          className="dhs-backdrop-anim nocap fixed inset-0 z-[10000] flex items-center justify-center bg-black/65 p-3 backdrop-blur-[1px]"
          onClick={() => {
            setPendingDownload(null);
            closeAllModals();
          }}
        >
          <div
            className="dhs-modal-anim flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-dhs-red bg-dhs-dark px-5 py-3.5 text-white">
              <h3 className="m-0 text-base font-extrabold">
                Set Up Local Excel Auto-Log
              </h3>
              <button
                type="button"
                aria-label="Close"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-dhs-red"
                onClick={() => {
                  setPendingDownload(null);
                  closeAllModals();
                }}
              >
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-3 p-4 sm:p-5 text-[13px] leading-relaxed text-[#2e2e2e]">
              <p className="m-0">
                <b>Auto-update local Excel after download</b> is enabled, but no
                local Excel (<code>.xlsx</code>) sheet is currently linked.
              </p>
              <div className="rounded-xl border border-blue-200 bg-blue-50 p-3.5 text-xs text-blue-950">
                <ul className="m-0 list-disc space-y-1.5 pl-4">
                  <li>
                    If you already have a <b>blank</b> <code>.xlsx</code> sheet
                    and want to link it, click{" "}
                    <b>Link Existing Excel (.xlsx)</b>.
                  </li>
                  <li>
                    If you do not have a blank sheet yet, click{" "}
                    <b>Create Master Excel (.xlsx)</b> to automatically create
                    and link a new master log file.
                  </li>
                </ul>
              </div>
              <p className="m-0 text-xs text-[#6b6b6b]">
                Once linked or created, your selected report will download
                immediately and automatically log this VM delivery.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-dhs-border bg-dhs-label px-5 py-3">
              <button
                type="button"
                className="mr-auto rounded-lg border border-[#d9d2d0] bg-white px-3 py-2 text-xs font-bold text-[#6b6b6b] hover:bg-gray-50"
                onClick={async () => {
                  const nextJob = pendingDownload;
                  setPendingDownload(null);
                  if (nextJob?.source === "admin") {
                    setActiveModal("admin");
                  } else {
                    closeAllModals();
                  }
                  if (nextJob) {
                    await resumePendingDownloadJob(nextJob, {
                      skipExcel: true,
                    });
                  }
                }}
              >
                Skip Excel &amp; Download
              </button>
              <button
                type="button"
                className="rounded-lg bg-[#16a34a] px-3.5 py-2 text-xs font-extrabold text-white transition hover:bg-[#15803d]"
                onClick={() => handleLinkExistingExcel({ resumePending: true })}
              >
                Link Existing Excel (.xlsx)
              </button>
              <button
                type="button"
                className="rounded-lg bg-dhs-red px-3.5 py-2 text-xs font-extrabold text-white transition hover:bg-dhs-redHover"
                onClick={() => handleCreateMasterExcel({ resumePending: true })}
              >
                Create Master Excel (.xlsx)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === Non-Blank Sheet Rejection Modal === */}
      {activeModal === "excel-nonblank" && !isSalesMode && (
        <div
          className="dhs-backdrop-anim nocap fixed inset-0 z-[10001] flex items-center justify-center bg-black/65 p-3 backdrop-blur-[1px]"
          onClick={() => {
            setPendingDownload(null);
            closeAllModals();
          }}
        >
          <div
            className="dhs-modal-anim flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-red-600 bg-dhs-dark px-5 py-3.5 text-white">
              <h3 className="m-0 text-base font-extrabold">
                Unable to Link Selected Sheet
              </h3>
              <button
                type="button"
                aria-label="Close"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-dhs-red"
                onClick={() => {
                  setPendingDownload(null);
                  closeAllModals();
                }}
              >
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-3 p-4 sm:p-5 text-[13px] leading-relaxed text-[#2e2e2e]">
              <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-900">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-600 text-xs font-extrabold text-white">
                  !
                </span>
                <div>
                  <div className="font-bold">
                    The file &ldquo;{nonBlankFileName}&rdquo; cannot be linked
                    because it already contains existing data.
                  </div>
                  <p className="mt-1 mb-0 leading-relaxed text-red-800">
                    To protect your existing records and prevent formatting
                    conflicts, only a completely blank <code>.xlsx</code> sheet
                    can be linked.
                  </p>
                </div>
              </div>

              <p className="m-0 text-xs text-[#4a4a4a]">
                Please use the <b>Create Master Excel (.xlsx)</b> option below
                to generate a fresh master sheet automatically, or create a
                brand-new blank <code>.xlsx</code> file on your computer and
                link it.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-dhs-border bg-dhs-label px-5 py-3">
              <button
                type="button"
                className="rounded-lg border border-[#d9d2d0] bg-white px-3.5 py-2 text-xs font-bold text-dhs-dark hover:bg-gray-50"
                onClick={() => {
                  setPendingDownload(null);
                  closeAllModals();
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="rounded-lg border border-green-600 bg-green-50 px-3.5 py-2 text-xs font-extrabold text-green-900 hover:bg-green-100"
                onClick={() =>
                  handleLinkExistingExcel({
                    resumePending: Boolean(pendingDownload),
                  })
                }
              >
                Select Another Blank Sheet
              </button>
              <button
                type="button"
                className="rounded-lg bg-dhs-red px-3.5 py-2 text-xs font-extrabold text-white transition hover:bg-dhs-redHover"
                onClick={() =>
                  handleCreateMasterExcel({
                    resumePending: Boolean(pendingDownload),
                  })
                }
              >
                Create Master Excel (.xlsx)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === Countries Multi-Select Modal === */}
      {activeModal === "countries" &&
        countryModalVmIdx !== null &&
        report.vms[countryModalVmIdx] && (
          <div
            className="dhs-backdrop-anim nocap fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-3 backdrop-blur-[1px]"
            onClick={closeAllModals}
          >
            {(() => {
              const vm = report.vms[countryModalVmIdx];
              const selectedCountries = String(vm.countriesAllowed || "")
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean);
              const filteredCountries = ALL_COUNTRIES.filter((c) =>
                c.toLowerCase().includes(countrySearch.trim().toLowerCase()),
              );
              const toggleCountry = (country) => {
                const exists = selectedCountries.includes(country);
                const next = exists
                  ? selectedCountries.filter((c) => c !== country)
                  : [...selectedCountries, country];
                updateVm(
                  countryModalVmIdx,
                  "countriesAllowed",
                  next.join(", "),
                );
              };

              return (
                <div
                  className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between border-b-[3px] border-dhs-red bg-dhs-dark px-4 py-3 text-white">
                    <div>
                      <h3 className="m-0 text-sm font-extrabold">
                        Countries Allowed &mdash; VM {countryModalVmIdx + 1}
                      </h3>
                      <p className="mt-0.5 text-[11px] text-gray-300">
                        {selectedCountries.length} selected
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label="Close"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-dhs-red"
                      onClick={closeAllModals}
                    >
                      <CloseIcon className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="border-b border-dhs-border bg-[#faf8f7] p-3">
                    <input
                      type="text"
                      className="mb-2 w-full rounded-lg border border-[#d9d2d0] bg-white px-3 py-2 text-xs outline-none focus:border-dhs-red"
                      placeholder="Search country..."
                      value={countrySearch}
                      onChange={(e) => setCountrySearch(e.target.value)}
                      autoFocus
                    />
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        className="rounded-md bg-dhs-dark px-2.5 py-1 text-[11px] font-bold text-white hover:bg-black"
                        onClick={() =>
                          updateVm(
                            countryModalVmIdx,
                            "countriesAllowed",
                            ALL_COUNTRIES.join(", "),
                          )
                        }
                      >
                        Select All Countries ({ALL_COUNTRIES.length})
                      </button>
                      <button
                        type="button"
                        className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-700 hover:bg-red-100"
                        onClick={() =>
                          updateVm(countryModalVmIdx, "countriesAllowed", "")
                        }
                      >
                        Clear All
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 space-y-1 overflow-y-auto p-3">
                    {filteredCountries.map((c) => {
                      const checked = selectedCountries.includes(c);
                      return (
                        <label
                          key={c}
                          className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs transition ${
                            checked
                              ? "bg-green-50 font-bold text-green-900"
                              : "hover:bg-gray-100"
                          }`}
                        >
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-dhs-red"
                            checked={checked}
                            onChange={() => toggleCountry(c)}
                          />
                          <span>{c}</span>
                        </label>
                      );
                    })}
                  </div>

                  <div className="flex justify-end border-t border-dhs-border bg-dhs-label px-4 py-3">
                    <button
                      type="button"
                      className="rounded-lg bg-dhs-red px-4 py-1.5 text-xs font-bold text-white hover:bg-dhs-redHover"
                      onClick={closeAllModals}
                    >
                      Done
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

      {/* === Mobile Navigation Modal === */}
      {activeModal === "mobile-menu" && !isSalesMode && (
        <div
          role="dialog"
          aria-modal="true"
          className="dhs-backdrop-anim nocap fixed inset-0 z-[9999] flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px] lg:hidden"
          onClick={closeAllModals}
        >
          <div
            className="w-full max-w-sm overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-dhs-red bg-dhs-dark px-4 py-3.5 text-white">
              <h3 className="m-0 text-sm font-extrabold tracking-wide">
                PORTAL MENU
              </h3>
              <button
                type="button"
                aria-label="Close"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-dhs-red"
                onClick={closeAllModals}
              >
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="max-h-[75dvh] overflow-y-auto grid grid-cols-2 gap-2 p-4">
              <button
                type="button"
                className="rounded-xl border border-dhs-border bg-[#faf8f7] px-3 py-2.5 text-left text-xs font-bold text-dhs-dark hover:border-dhs-red"
                onClick={closeAllModals}
              >
                📄 Sheet View
              </button>
              <button
                type="button"
                className="rounded-xl border border-dhs-border bg-[#faf8f7] px-3 py-2.5 text-left text-xs font-bold text-dhs-dark hover:border-dhs-red"
                onClick={() => {
                  closeAllModals(true);
                  setAdminInitialTab("records");
                  setActiveModal("admin");
                  refreshRecords().catch(() => {});
                  if (isSuperUser) refreshUsers().catch(() => {});
                }}
              >
                🗂 Admin ({totalSavedVms})
              </button>
              {isSuperUser && (
                <button
                  type="button"
                  className="col-span-2 flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5 text-left text-xs font-bold text-blue-900 hover:bg-blue-100"
                  onClick={() => {
                    closeAllModals(true);
                    setAdminInitialTab("users");
                    setActiveModal("admin");
                    refreshUsers().catch(() => {});
                  }}
                >
                  <span>👥 Users &amp; Approvals</span>
                  {pendingAccessUsers.length > 0 && (
                    <span className="rounded-full bg-dhs-red px-2 py-0.5 text-[10px] font-extrabold text-white">
                      {pendingAccessUsers.length} pending
                    </span>
                  )}
                </button>
              )}
              <button
                type="button"
                className="rounded-xl border border-dhs-red/40 bg-dhs-red/10 px-3 py-2.5 text-left text-xs font-bold text-dhs-red"
                onClick={handleAddVm}
              >
                + Add VM
              </button>
              <button
                type="button"
                className="rounded-xl bg-green-600 px-3 py-2.5 text-left text-xs font-bold text-white"
                onClick={() => {
                  closeAllModals();
                  handleSave();
                }}
              >
                ✓ Save Sheet
              </button>
              <button
                type="button"
                className="col-span-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-center text-xs font-bold text-slate-800 hover:bg-slate-100"
                onClick={() => {
                  closeAllModals(true);
                  setActiveModal("features");
                }}
              >
                ⚙ Export / PDF / Features
              </button>
              <button
                type="button"
                className="col-span-2 rounded-xl border border-purple-200 bg-purple-50 px-3 py-2.5 text-center text-xs font-bold text-purple-900"
                onClick={() => {
                  closeAllModals();
                  copySalesRequestFormLink();
                }}
              >
                🔗 Copy Portal Login URL
              </button>
              {testButtonsEnabled && (
                <button
                  type="button"
                  className="col-span-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-center text-xs font-bold text-amber-900"
                  onClick={handleAutoFillTest}
                >
                  ⚡ Auto-Fill Random Test Data
                </button>
              )}
              <button
                type="button"
                className="col-span-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-center text-xs font-bold text-red-700"
                onClick={handleReset}
              >
                Reset Form
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === Reusable Confirmation Modal (Reset Form / Delete All / Logout) === */}
      {activeModal === "confirm" && confirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="dhs-backdrop-anim nocap fixed inset-0 z-[10002] flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px]"
          onClick={() => {
            const back = confirmModal.returnTo;
            setConfirmModal(null);
            setActiveModal(back || null);
          }}
        >
          <div
            className="dhs-modal-anim flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-dhs-red bg-dhs-dark px-5 py-3.5 text-white">
              <h3 className="m-0 text-base font-extrabold">
                {confirmModal.title}
              </h3>
              <button
                type="button"
                aria-label="Close"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-dhs-red"
                onClick={() => {
                  const back = confirmModal.returnTo;
                  setConfirmModal(null);
                  setActiveModal(back || null);
                }}
              >
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="p-5 text-[13px] leading-relaxed text-[#2e2e2e]">
              {confirmModal.message}
            </div>
            <div className="flex justify-end gap-2 border-t border-dhs-border bg-dhs-label px-5 py-3">
              <button
                type="button"
                className="rounded-lg border border-[#d9d2d0] bg-white px-4 py-1.5 text-xs font-bold text-dhs-dark hover:bg-gray-50"
                onClick={() => {
                  const back = confirmModal.returnTo;
                  setConfirmModal(null);
                  setActiveModal(back || null);
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                className={`rounded-lg px-4 py-1.5 text-xs font-bold text-white disabled:opacity-60 ${
                  confirmModal.danger
                    ? "bg-red-600 hover:bg-red-700"
                    : "bg-dhs-red hover:bg-dhs-redHover"
                }`}
                onClick={async () => {
                  const fn = confirmModal.onConfirm;
                  const back = confirmModal.returnTo;
                  if (!fn) {
                    setConfirmModal(null);
                    setActiveModal(back || null);
                    return;
                  }
                  const startedAt = Date.now();
                  setConfirmBusy(true);
                  try {
                    await waitMinLoader(startedAt, 900);
                    await fn();
                  } finally {
                    setConfirmBusy(false);
                    setConfirmModal(null);
                    setActiveModal(back || null);
                  }
                }}
              >
                <span className="inline-flex items-center gap-1.5">
                  {confirmBusy && <Spinner className="h-3.5 w-3.5" />}
                  <span>
                    {confirmBusy
                      ? "Processing..."
                      : confirmModal.confirmLabel || "Confirm"}
                  </span>
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === MongoDB Save Error / Storage Lock Modal === */}
      {activeModal === "db-error" && dbErrorModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="dhs-backdrop-anim nocap fixed inset-0 z-[10005] flex items-center justify-center bg-black/75 p-3 backdrop-blur-[2px]"
          onClick={() => {
            if (!dbErrorModal.locked) closeAllModals();
          }}
        >
          <div
            className="dhs-modal-anim flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-red-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b-[3px] border-red-600 bg-dhs-dark px-5 py-3.5 text-white">
              <div className="flex items-center gap-2">
                {dbErrorModal.locked && (
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-red-600/25 text-red-300 ring-1 ring-red-400/40">
                    <svg
                      className="h-3.5 w-3.5"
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
                  </span>
                )}
                <h3 className="m-0 text-base font-extrabold">
                  {dbErrorModal.title}
                </h3>
              </div>
              {!dbErrorModal.locked && (
                <button
                  type="button"
                  aria-label="Close"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-dhs-red"
                  onClick={closeAllModals}
                >
                  <CloseIcon className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="overflow-y-auto space-y-3 p-4 sm:p-5 text-[13px] leading-relaxed text-[#2e2e2e]">
              <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs font-bold text-red-900">
                {dbErrorModal.message}
              </div>
              <p className="m-0 text-xs text-[#4a4a4a]">{dbErrorModal.hint}</p>
              {dbErrorModal.locked && (
                <p className="m-0 text-[11px] font-bold text-red-700">
                  This alert cannot be closed until storage is cleared below the
                  threshold.
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-dhs-border bg-dhs-label px-5 py-3">
              {!dbErrorModal.locked && (
                <button
                  type="button"
                  className="rounded-lg border border-[#d9d2d0] bg-white px-4 py-1.5 text-xs font-bold text-dhs-dark hover:bg-gray-50"
                  onClick={closeAllModals}
                >
                  Close
                </button>
              )}
              <button
                type="button"
                className="rounded-lg bg-dhs-red px-4 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-dhs-redHover"
                onClick={(e) => {
                  const customAction = dbErrorModal?.onAction;
                  closeAllModals(true);
                  if (typeof customAction === "function") {
                    customAction(e);
                  } else {
                    handleSave();
                  }
                }}
              >
                {dbErrorModal.actionLabel || "Retry Save"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === Admin Notifications Modal (Sales VM Creation Requests & Updates) === */}
      {activeModal === "notifications" &&
        !isSalesMode &&
        !isSalesCreateMode && (
          <div
            role="dialog"
            aria-modal="true"
            className={`${isClosingModal ? "dhs-backdrop-out" : "dhs-backdrop-anim"} nocap fixed inset-0 z-[9999] flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px]`}
            onClick={() => closeAllModals(false)}
          >
            <div
              style={modalGenieStyle}
              className={`${isClosingModal ? "dhs-genie-out" : "dhs-genie-in"} flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b-[3px] border-purple-600 bg-dhs-dark px-5 py-3.5 text-white">
                <div>
                  <h3 className="m-0 text-base font-extrabold">
                    🔔 VM Creation Requests &amp; Sales Alerts
                  </h3>
                  <p className="mt-0.5 text-[11px] text-gray-300">
                    {unreadNotificationCount} unread &middot;{" "}
                    {adminNotifications.length} VM request
                    {adminNotifications.length === 1 ? "" : "s"}
                    {isSuperUser
                      ? ` · ${pendingAccessUsers.length} user approval${pendingAccessUsers.length === 1 ? "" : "s"}`
                      : ""}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-dhs-red"
                  onClick={closeAllModals}
                >
                  <CloseIcon className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex-1 space-y-2.5 overflow-y-auto p-4 text-xs">
                {/* Super Admin Only: Pending Google Access Requests */}
                {isSuperUser && pendingAccessUsers.length > 0 && (
                  <div className="mb-3 space-y-2 rounded-xl border border-amber-300 bg-amber-50/70 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-amber-950">
                        👤 Pending Google Sign-In Approvals (
                        {pendingAccessUsers.length})
                      </span>
                      <button
                        type="button"
                        className="rounded-md bg-dhs-dark px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-black"
                        onClick={() => {
                          closeAllModals(true);
                          setAdminInitialTab("users");
                          setActiveModal("admin");
                          refreshUsers().catch(() => {});
                        }}
                      >
                        Manage All Users →
                      </button>
                    </div>
                    {pendingAccessUsers.map((u) => (
                      <div
                        key={u.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white p-2.5"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-dhs-dark">
                            {u.name}
                            {u.requestedRole && (
                              <span className="ml-1.5 rounded bg-blue-100 px-1.5 py-0.5 text-[9.5px] font-bold text-blue-900">
                                Requested:{" "}
                                {u.requestedRole === "SALES"
                                  ? "Sales"
                                  : "System Admin"}
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[11px] text-[#6b6b6b]">
                            {u.email}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            className="rounded-md bg-green-600 px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-green-700"
                            onClick={() =>
                              handleUpdateUserAccess(u.id, {
                                role: "SALES",
                                status: "APPROVED",
                              })
                            }
                          >
                            Approve Sales
                          </button>
                          <button
                            type="button"
                            className="rounded-md bg-blue-600 px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-blue-700"
                            onClick={() =>
                              handleUpdateUserAccess(u.id, {
                                role: "USER",
                                status: "APPROVED",
                              })
                            }
                          >
                            Approve Admin
                          </button>
                          <button
                            type="button"
                            className="rounded-md border border-red-300 bg-red-50 px-2 py-1 text-[10.5px] font-bold text-red-700 hover:bg-red-100"
                            onClick={() =>
                              handleUpdateUserAccess(u.id, {
                                status: "DISABLED",
                              })
                            }
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {adminNotifications.length === 0 ? (
                  <div className="rounded-xl border border-dhs-border bg-[#faf8f7] px-4 py-8 text-center text-sm text-[#6b6b6b]">
                    No pending VM creation requests from Sales right now.
                  </div>
                ) : (
                  adminNotifications.map((rec) => {
                    const isNewReq = rec.status === "VM_REQUESTED";
                    const vms = rec.vms || [];
                    const specsPreview = vms
                      .map((v, i) => {
                        const os = v.os === "Other" ? v.osOther : v.os;
                        const cpu = v.cpu === "Other" ? v.cpuOther : v.cpu;
                        const ram = v.ram === "Other" ? v.ramOther : v.ram;
                        const stor = calcTotalStorage(v.drives);
                        return `VM${i + 1}: ${[os, cpu, ram, stor].filter(Boolean).join(" / ") || "Specs pending"}`;
                      })
                      .join(" · ");
                    return (
                      <div
                        key={rec.id}
                        className={`rounded-xl border p-3.5 transition ${
                          rec.notificationRead === false
                            ? "border-purple-300 bg-purple-50/70"
                            : "border-dhs-border bg-white"
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                                  isNewReq
                                    ? "bg-purple-600 text-white"
                                    : "bg-amber-500 text-white"
                                }`}
                              >
                                {isNewReq
                                  ? "New VM Request"
                                  : "In Progress (Pending Delivery)"}
                              </span>
                              <span className="rounded-full bg-dhs-dark px-2 py-0.5 text-[10px] font-extrabold text-white">
                                {vms.length} VM{vms.length > 1 ? "s" : ""}
                              </span>
                              <span className="font-extrabold text-dhs-dark">
                                {rec.id}
                              </span>
                            </div>
                            <div className="mt-1.5 text-[13px] font-bold text-dhs-dark">
                              {rec.customer?.name || "Unnamed Customer"}{" "}
                              <span className="font-normal text-[#6b6b6b]">
                                (
                                {rec.customer?.accountManager === "Other"
                                  ? rec.customer?.accountManagerOther
                                  : rec.customer?.accountManager ||
                                    rec.salesSubmittedBy ||
                                    "Sales"}
                                )
                              </span>
                            </div>
                            <div className="mt-1 text-[11px] text-[#4a4a4a]">
                              {specsPreview}
                            </div>
                            <div className="mt-1 text-[10.5px] text-[#6b6b6b]">
                              Ticket: <b>{rec.customer?.ticketId || "—"}</b>{" "}
                              &middot; Order:{" "}
                              <b>{rec.customer?.orderRef || "—"}</b> &middot;
                              Received:{" "}
                              {rec.salesSubmittedAt || rec.updatedAt
                                ? new Date(
                                    rec.salesSubmittedAt || rec.updatedAt,
                                  ).toLocaleString()
                                : "Just now"}
                            </div>
                          </div>

                          <button
                            type="button"
                            className="shrink-0 rounded-lg bg-dhs-red px-3.5 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-dhs-redHover"
                            onClick={() => handleOpenNotificationRecord(rec)}
                          >
                            {isNewReq ? "Edit & Create VM →" : "Open Sheet →"}
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dhs-border bg-dhs-label px-5 py-3">
                <button
                  type="button"
                  className="rounded-lg border border-purple-300 bg-purple-50 px-3 py-1.5 text-xs font-bold text-purple-900 hover:bg-purple-100"
                  onClick={copySalesRequestFormLink}
                >
                  Copy Portal Login URL
                </button>
                <div className="flex items-center gap-2">
                  {isSuperUser && adminNotifications.length > 0 && (
                    <button
                      type="button"
                      className="rounded-lg border border-[#d9d2d0] bg-white px-3 py-1.5 text-xs font-bold text-dhs-dark hover:bg-gray-50"
                      onClick={handleMarkAllNotificationsRead}
                    >
                      Mark All Read
                    </button>
                  )}
                  <button
                    type="button"
                    className="rounded-lg bg-dhs-dark px-4 py-1.5 text-xs font-bold text-white hover:bg-black"
                    onClick={closeAllModals}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

      {/* === Sales Request Submitted Success Modal === */}
      {activeModal === "sales-submitted" && salesSubmittedResult && (
        <div
          role="dialog"
          aria-modal="true"
          className="dhs-backdrop-anim nocap fixed inset-0 z-[10010] flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px]"
          onClick={dismissSalesSubmittedModal}
        >
          <div
            className="dhs-modal-anim flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-green-500 bg-dhs-dark px-5 py-3.5 text-white">
              <h3 className="m-0 text-base font-extrabold">
                ✓ VM Creation Request Submitted
              </h3>
              <button
                type="button"
                aria-label="Close"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-dhs-red"
                onClick={dismissSalesSubmittedModal}
              >
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="overflow-y-auto space-y-3 p-4 sm:p-5 text-xs leading-relaxed text-[#2e2e2e]">
              <p className="m-0 text-[13px]">
                Your request for{" "}
                <b>{salesSubmittedResult.customer?.name || "Customer"}</b> (
                <b>
                  {(salesSubmittedResult.vms || []).length} VM
                  {(salesSubmittedResult.vms || []).length > 1 ? "s" : ""}
                </b>
                ) has been submitted and sent to the Admin team.
              </p>
              <div className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-center">
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-green-700">
                  Request Reference ID
                </div>
                <div className="mt-0.5 flex items-center justify-center gap-2">
                  <span className="text-lg font-extrabold text-green-950">
                    {salesSubmittedResult.id}
                  </span>
                  <button
                    type="button"
                    className="rounded border border-green-300 bg-white px-2 py-0.5 text-[10.5px] font-bold text-green-800 hover:bg-green-100"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          salesSubmittedResult.id,
                        );
                        notify(`Copied ${salesSubmittedResult.id}`);
                      } catch {
                        notify("Copy failed", "err");
                      }
                    }}
                  >
                    Copy
                  </button>
                </div>
              </div>
              <p className="m-0 text-[11.5px] text-[#6b6b6b]">
                Once the VM is created, the delivery team will complete the
                technical details (Hostname, IPs &amp; Credentials) on this
                exact sheet and deliver the report.
                <span className="mt-1 block text-[10.5px] text-gray-400">
                  This popup closes automatically in 5 seconds.
                </span>
              </p>
            </div>
            <div className="flex justify-end gap-2 border-t border-dhs-border bg-dhs-label px-5 py-3">
              <button
                type="button"
                className="rounded-lg border border-[#d9d2d0] bg-white px-3.5 py-2 text-xs font-bold text-dhs-dark hover:bg-gray-50"
                onClick={dismissSalesSubmittedModal}
              >
                Close
              </button>
              <button
                type="button"
                className="rounded-lg bg-dhs-red px-4 py-2 text-xs font-extrabold text-white hover:bg-dhs-redHover"
                onClick={dismissSalesSubmittedModal}
              >
                + Submit Another VM Request
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === Required Fields Validation Warning Dialog === */}
      {activeModal === "validation-warning" && validationAlert && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dhsValidationAlertTitle"
          className="dhs-backdrop-anim nocap fixed inset-0 z-[10020] flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px]"
          onClick={() => {
            const firstKey = validationAlert.items?.[0]?.key;
            closeAllModals(true);
            if (firstKey) scrollToErrorKey(firstKey);
          }}
        >
          <div
            className="dhs-modal-anim flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-rose-200/80 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b-[3px] border-rose-500 bg-gradient-to-r from-[#181922] via-[#26161b] to-[#181922] px-5 py-4 text-white">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/20 text-rose-300 ring-1 ring-rose-400/40">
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
                    id="dhsValidationAlertTitle"
                    className="m-0 text-[15px] font-extrabold tracking-tight text-white"
                  >
                    {validationAlert.mode === "sales"
                      ? "Required Fields Missing — Cannot Submit"
                      : "Incomplete Form — Required Fields Missing"}
                  </h3>
                  <p className="mt-0.5 text-[11px] text-rose-200/90">
                    {validationAlert.count}{" "}
                    {validationAlert.count === 1
                      ? "required field needs"
                      : "required fields need"}{" "}
                    your attention
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white transition hover:bg-rose-500"
                onClick={() => {
                  const firstKey = validationAlert.items?.[0]?.key;
                  closeAllModals(true);
                  if (firstKey) scrollToErrorKey(firstKey);
                }}
              >
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-3.5 p-4 sm:p-5">
              <div className="rounded-xl border border-rose-200/80 bg-rose-50/75 px-3.5 py-2.5 text-xs leading-relaxed text-rose-950">
                {validationAlert.mode === "sales" ? (
                  <>
                    Please fill in all mandatory fields marked with{" "}
                    <span className="font-extrabold text-rose-600">(*)</span>{" "}
                    before submitting your VM request.{" "}
                    <span className="font-bold">
                      This form will not be submitted until every required
                      detail is completed.
                    </span>
                  </>
                ) : (
                  <>
                    Please complete all mandatory fields marked with{" "}
                    <span className="font-extrabold text-rose-600">(*)</span>{" "}
                    before downloading or exporting the report.
                  </>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  <span>Pending Required Fields</span>
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-extrabold text-rose-700">
                    Click any field to jump
                  </span>
                </div>
                <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                  {validationAlert.items.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        closeAllModals(true);
                        scrollToErrorKey(item.key);
                      }}
                      className="group flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200/90 bg-slate-50/70 px-3 py-2 text-left transition hover:border-rose-300 hover:bg-rose-50/70"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-extrabold text-dhs-dark">
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
                          <span className="truncate">{item.label}</span>
                        </div>
                        <div className="mt-0.5 pl-3 text-[11px] font-medium text-rose-700">
                          {item.message}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10.5px] font-bold text-slate-600 transition group-hover:border-rose-300 group-hover:text-rose-700">
                        Fill →
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-dhs-border bg-dhs-label px-5 py-3">
              <button
                type="button"
                className="rounded-lg border border-[#d9d2d0] bg-white px-3.5 py-2 text-xs font-bold text-dhs-dark transition hover:bg-gray-50"
                onClick={() => closeAllModals(true)}
              >
                Close
              </button>
              <button
                type="button"
                className="rounded-lg bg-gradient-to-r from-rose-600 to-dhs-red px-4 py-2 text-xs font-extrabold text-white shadow-sm transition hover:from-rose-700 hover:to-dhs-redHover"
                onClick={() => {
                  const firstKey = validationAlert.items?.[0]?.key;
                  closeAllModals(true);
                  if (firstKey) scrollToErrorKey(firstKey);
                }}
              >
                Fill Required Fields →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === Add New Organization Account Manager Modal (Name <-> Email Linked) === */}
      {addAmModalOpen && canAddAccountManager && (
        <div
          role="dialog"
          aria-modal="true"
          className="dhs-backdrop-anim nocap fixed inset-0 z-[10025] flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px]"
          onClick={() => setAddAmModalOpen(false)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!addAmName.trim() || !addAmEmail.trim()) return;
              handleAddAccountManager(
                { name: addAmName.trim(), email: addAmEmail.trim() },
                true,
              );
              setAddAmModalOpen(false);
            }}
            className="dhs-modal-anim flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-dhs-red bg-dhs-dark px-5 py-3.5 text-white">
              <div>
                <h3 className="m-0 text-sm font-extrabold">
                  Add New Account Manager
                </h3>
                <p className="mt-0.5 text-[11px] text-gray-300">
                  Name &amp; Email will stay linked for instant auto-fill.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-dhs-red"
                onClick={() => setAddAmModalOpen(false)}
              >
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-3 p-4 sm:p-5 text-xs">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-[#4a4a4a]">
                  Manager Full Name
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="e.g. Rahul Sharma"
                  className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 text-xs outline-none focus:border-dhs-red focus:bg-white"
                  value={addAmName}
                  onChange={(e) => setAddAmName(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-[#4a4a4a]">
                  Manager Email ID
                </label>
                <input
                  type="email"
                  required
                  placeholder="e.g. rahul@dhscloudservices.com"
                  className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 text-xs outline-none focus:border-dhs-red focus:bg-white"
                  value={addAmEmail}
                  onChange={(e) => setAddAmEmail(e.target.value)}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-dhs-border bg-dhs-label px-5 py-3">
              <button
                type="button"
                className="rounded-lg border border-[#d9d2d0] bg-white px-4 py-1.5 text-xs font-bold text-dhs-dark hover:bg-gray-50"
                onClick={() => setAddAmModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-dhs-red px-4 py-1.5 text-xs font-extrabold text-white hover:bg-dhs-redHover"
              >
                Save &amp; Select
              </button>
            </div>
          </form>
        </div>
      )}

      {/* === Toast Notification === */}
      {toast && (
        <div
          id="dhsToast"
          className="dhs-toast-anim nocap fixed inset-x-3 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[10000] sm:inset-x-auto sm:right-5 sm:bottom-5"
        >
          <div
            className={`rounded-lg border-l-4 bg-dhs-dark px-4 py-2.5 text-[13px] font-semibold text-white shadow-xl ${
              toast.type === "err"
                ? "border-red-500"
                : toast.type === "warn"
                  ? "border-amber-500"
                  : "border-green-500"
            }`}
          >
            {toast.msg}
          </div>
        </div>
      )}
    </div>
  );
}
