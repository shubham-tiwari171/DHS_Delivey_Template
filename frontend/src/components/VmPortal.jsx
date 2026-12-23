import { useEffect, useMemo, useRef, useState } from "react";
import logoImg from "../assets/logo.png";
import watermarkImg from "../assets/watermark.png";
import {
  ACCOUNT_MANAGERS,
  BACKUP_COPIES_PER_DAY,
  BACKUP_RETENTION_DAYS,
  BACKUP_START_HOURS,
  CPU_OPTIONS,
  DRIVE_LETTERS,
  ESCALATION_MATRIX,
  EXPIRY_OPTIONS,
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
import { exportRecordsToCsv, simpleHash } from "../utils/storage";
import { validateReport } from "../utils/validation";
import { exportPagesToPdf, exportPagesToPng, exportPagesToZip } from "../utils/exportPdf";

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
  ["Use a Password Manager:", "Store passwords securely using a trusted password manager."],
  [
    "Never Share Passwords:",
    "Do not share your password via email, chat, or any unsecured channel.",
  ],
];

// Reusable Tailwind class strings for consistent, crisp form styling
const CLS_LABEL =
  "flex items-center bg-dhs-label px-3.5 py-2 text-xs font-bold text-dhs-dark border-b border-[#eee7e5] md:border-b-0";
const CLS_VAL =
  "flex items-center gap-1.5 px-3 py-1.5 text-[13.5px] min-w-0 bg-white";
const CLS_INPUT =
  "w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-[13.5px] text-dhs-dark outline-none transition hover:bg-[#fff8cc] focus:border-dhs-border focus:bg-[#fff3a6] disabled:cursor-not-allowed disabled:hover:bg-transparent";
const CLS_SELECT =
  "ctl-input max-w-full cursor-pointer rounded-md border border-dhs-border bg-white px-2 py-1 text-[13px] font-semibold text-dhs-dark outline-none focus:border-dhs-red disabled:cursor-not-allowed disabled:bg-[#f3f0ef]";
const CLS_TEXTAREA =
  "w-full resize-none overflow-hidden rounded border border-transparent bg-transparent px-1.5 py-1 text-[13.5px] leading-snug text-dhs-dark outline-none transition hover:bg-[#fff8cc] focus:border-dhs-border focus:bg-[#fff3a6] disabled:cursor-not-allowed disabled:hover:bg-transparent";
const CLS_SMALL_BTN =
  "nocap shrink-0 rounded border border-[#d9d2d0] bg-white px-2.5 py-1 text-xs font-semibold text-dhs-dark hover:bg-gray-50";

export default function VmPortal({ adminUser = null, onLogout = null }) {
  // === Core Report & Workflow State ===
  const [report, setReport] = useState(() => createInitialReport());
  const [records, setRecords] = useState([]);
  const [dbStatus, setDbStatus] = useState("connecting"); // "connecting" | "online" | "offline"
  const [activeShareToken, setActiveShareToken] = useState("");
  const [salesConfig, setSalesConfig] = useState(null);
  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const [prefilledKeys, setPrefilledKeys] = useState(new Set());
  const [gateHash, setGateHash] = useState("");
  const [pendingShare, setPendingShare] = useState(null);
  const [draftBanner, setDraftBanner] = useState(null);
  const [isDirty, setIsDirty] = useState(false);
  const [errors, setErrors] = useState({});
  const [hasValidated, setHasValidated] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState(null);

  // === Display & Export Options ===
  const [options, setOptions] = useState({
    autoExcelOnPdf: true,
    autoResetAfterDownload: false,
    hidePasswords: false,
    hideRepIfEmpty: true,
    showWatermark: true,
    watermarkOpacity: 8,
  });

  // === Header Menu & Local Excel Auto-Log State ===
  const [menuOpen, setMenuOpen] = useState(false);
  const [dlSubOpen, setDlSubOpen] = useState(false);
  const [mobOpen, setMobOpen] = useState(false);
  const [excelFileName, setExcelFileName] = useState("");
  const excelHandleRef = useRef(null);
  const headerRef = useRef(null);

  // === Countries Multi-Select Dropdown State ===
  const [openCountryVmIdx, setOpenCountryVmIdx] = useState(null);
  const [countrySearch, setCountrySearch] = useState("");
  const countryDropdownRef = useRef(null);

  // === Modal Visibility ===
  const [showDashboard, setShowDashboard] = useState(false);
  const [showShare, setShowShare] = useState(false);

  // === Share Modal State (MongoDB Only) ===
  const [shareLockPrefilled, setShareLockPrefilled] = useState(true);
  const [shareExpiryHours, setShareExpiryHours] = useState(24);
  const [sharePassword, setSharePassword] = useState("");
  const [shareTokenSeed, setShareTokenSeed] = useState(() =>
    Math.random().toString(36).slice(2, 8)
  );

  // === Password Gate State ===
  const [gatePw, setGatePw] = useState("");
  const [gateErr, setGateErr] = useState("");

  // === Signature Canvas Refs ===
  const sigCanvasRef = useRef(null);
  const sigDrawingRef = useRef(false);
  const sigFileRef = useRef(null);

  const skipFirstDraft = useRef(true);
  const [scrollToVmId, setScrollToVmId] = useState(null);

  const scrollToFirstError = (vErrs) => {
    const firstKey = Object.keys(vErrs)[0];
    if (!firstKey) return;
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-err-key="${firstKey}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        const focusable = el.querySelector("input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])");
        if (focusable) {
          setTimeout(() => focusable.focus({ preventScroll: true }), 250);
        }
      }
    });
  };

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

  // Live validation: always check format/duplicate IP errors; after first submit attempt, re-check all required fields live
  useEffect(() => {
    const nextErrs = validateReport(report, records, { strict: hasValidated });
    setErrors(nextErrs);
  }, [report, records, hasValidated]);

  const runStrictValidation = () => {
    setHasValidated(true);
    const vErrs = validateReport(report, records, { strict: true });
    setErrors(vErrs);
    if (Object.keys(vErrs).length > 0) {
      scrollToFirstError(vErrs);
      return false;
    }
    return true;
  };

  const notify = (msg, type = "ok") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const refreshRecords = async () => {
    try {
      const list = await vmApi.listVms();
      setRecords(Array.isArray(list) ? list : []);
      setDbStatus("online");
      return list;
    } catch (err) {
      setDbStatus("offline");
      throw err;
    }
  };

  // Close header menus on outside click
  useEffect(() => {
    const handleOutside = (e) => {
      if (headerRef.current && !headerRef.current.contains(e.target)) {
        setMenuOpen(false);
        setMobOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  // Close Countries dropdown on page scroll or outside click
  useEffect(() => {
    if (openCountryVmIdx === null) return;
    const handlePageScroll = () => setOpenCountryVmIdx(null);
    const handleClickOutside = (e) => {
      if (countryDropdownRef.current && !countryDropdownRef.current.contains(e.target)) {
        setOpenCountryVmIdx(null);
      }
    };
    window.addEventListener("scroll", handlePageScroll, { passive: true });
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      window.removeEventListener("scroll", handlePageScroll);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [openCountryVmIdx]);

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

  const applyShareObject = (decoded) => {
    if (decoded.expiresAt && Date.now() > decoded.expiresAt) {
      notify("This share link has expired.", "err");
      return;
    }
    setReport(decoded.report);
    setSalesConfig({
      editableSections: decoded.editableSections || { customer: true },
      lockPrefilled: decoded.lockPrefilled !== false,
    });
    const locked = new Set();
    const cust = decoded.report.customer || {};
    Object.keys(cust).forEach((k) => {
      if (!Array.isArray(cust[k]) && String(cust[k] || "").trim()) locked.add(`customer.${k}`);
    });
    setPrefilledKeys(locked);
    setIsDirty(false);
  };

  // Load ?share= param or Admin records + draft from MongoDB
  useEffect(() => {
    const shareParam = new URLSearchParams(window.location.search).get("share");
    if (shareParam) {
      vmApi
        .getShare(shareParam)
        .then((decoded) => {
          setDbStatus("online");
          setActiveShareToken(shareParam);
          if (decoded.pwHash) {
            setGateHash(decoded.pwHash);
            setPendingShare(decoded);
          } else {
            applyShareObject(decoded);
          }
        })
        .catch((err) => {
          setDbStatus("offline");
          notify(err.message || "Failed to load share link from MongoDB.", "err");
        });
      return;
    }

    refreshRecords().catch((err) => {
      notify(`MongoDB connection error: ${err.message}`, "err");
    });

    vmApi
      .getDraft()
      .then((savedDraft) => {
        if (savedDraft?.report) {
          setDraftBanner(savedDraft);
        }
      })
      .catch(() => {});
  }, []);

  // Auto-save draft to MongoDB
  useEffect(() => {
    if (skipFirstDraft.current) {
      skipFirstDraft.current = false;
      return;
    }
    if (salesConfig && !isPreviewMode) return;
    setIsDirty(true);
    const t = setTimeout(() => {
      vmApi.saveDraft(report).catch(() => {});
    }, 1200);
    return () => clearTimeout(t);
  }, [report, salesConfig, isPreviewMode]);

  const isSalesMode = Boolean(salesConfig);
  const totalPages = useMemo(() => 4 + report.vms.length, [report.vms.length]);

  const isSectionLocked = (sec) => {
    if (!isSalesMode) return false;
    return !salesConfig.editableSections?.[sec];
  };

  const isFieldLocked = (path) => {
    if (!isSalesMode || !salesConfig?.lockPrefilled) return false;
    return prefilledKeys.has(path);
  };

  const toggleShareSection = (sec) => {
    setReport((prev) => ({
      ...prev,
      shareSections: {
        ...(prev.shareSections || {}),
        [sec]: !prev.shareSections?.[sec],
      },
    }));
  };

  // === Customer Helpers ===
  const customer = report.customer;
  const updateCustomer = (key, val) =>
    setReport((r) => ({ ...r, customer: { ...r.customer, [key]: val } }));

  const handleAmChange = (val) => {
    const match = ACCOUNT_MANAGERS.find((m) => m.name === val);
    setReport((r) => ({
      ...r,
      customer: {
        ...r.customer,
        accountManager: val,
        accountManagerEmail: match ? match.email : val === "Other" ? "Other" : "",
      },
    }));
  };

  const extraContacts = customer.extraContacts || [];
  const addExtraContact = () =>
    updateCustomer("extraContacts", [...extraContacts, { label: "Alt Contact", phone: "", email: "" }]);
  const updateExtraContact = (idx, key, val) =>
    updateCustomer(
      "extraContacts",
      extraContacts.map((item, i) => (i === idx ? { ...item, [key]: val } : item))
    );
  const removeExtraContact = (idx) =>
    updateCustomer(
      "extraContacts",
      extraContacts.filter((_, i) => i !== idx)
    );

  // === VM Helpers ===
  const updateVm = (vmIndex, key, val) => {
    setReport((r) => ({
      ...r,
      vms: r.vms.map((item, i) => (i === vmIndex ? { ...item, [key]: val } : item)),
    }));
  };

  const updateVmDrive = (vmIndex, driveIdx, key, val) => {
    setReport((r) => ({
      ...r,
      vms: r.vms.map((item, i) =>
        i === vmIndex
          ? {
              ...item,
              drives: item.drives.map((d, di) => (di === driveIdx ? { ...d, [key]: val } : d)),
            }
          : item
      ),
    }));
  };

  const addVmDrive = (vmIndex) => {
    const vm = report.vms[vmIndex];
    const used = new Set(vm.drives.map((d) => d.letter));
    const nextLetter = DRIVE_LETTERS.find((l) => !used.has(l)) || "E:";
    updateVm(vmIndex, "drives", [...vm.drives, { letter: nextLetter, size: "", unit: "GB" }]);
  };

  const removeVmDrive = (vmIndex, driveIdx) => {
    const vm = report.vms[vmIndex];
    if (vm.drives.length <= 1) return;
    updateVm(
      vmIndex,
      "drives",
      vm.drives.filter((_, di) => di !== driveIdx)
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
    if (isSectionLocked("acceptance")) return;
    sigDrawingRef.current = true;
    const ctx = sigCanvasRef.current.getContext("2d");
    const { x, y } = getSigPos(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const moveSigDraw = (e) => {
    if (!sigDrawingRef.current || isSectionLocked("acceptance")) return;
    const ctx = sigCanvasRef.current.getContext("2d");
    const { x, y } = getSigPos(e);
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#141414";
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const endSigDraw = () => {
    if (!sigDrawingRef.current) return;
    sigDrawingRef.current = false;
    updateAcceptance("signatureDataUrl", sigCanvasRef.current.toDataURL("image/png"));
  };

  const clearSig = () => {
    const ctx = sigCanvasRef.current.getContext("2d");
    ctx.clearRect(0, 0, sigCanvasRef.current.width, sigCanvasRef.current.height);
    updateAcceptance("signatureDataUrl", "");
  };

  const handleSigUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => updateAcceptance("signatureDataUrl", String(reader.result || ""));
    reader.readAsDataURL(file);
  };

  // === Save, Preview, Reset, Export Actions (MongoDB Only) ===
  const handleSave = async () => {
    if (isSalesMode) {
      if (isPreviewMode) {
        notify("Preview mode: actual Sales link submits directly to MongoDB.", "warn");
        return;
      }
      if (!activeShareToken) {
        notify("Missing MongoDB share token.", "err");
        return;
      }
      try {
        const updated = await vmApi.submitShare(activeShareToken, report);
        setReport(updated);
        notify("Details submitted directly to MongoDB!");
      } catch (err) {
        notify(`MongoDB submit failed: ${err.message}`, "err");
      }
      return;
    }

    if (!runStrictValidation()) return;

    try {
      const saved = await vmApi.saveVm(report);
      setReport(saved);
      await refreshRecords();
      await vmApi.clearDraft().catch(() => {});
      setIsDirty(false);
      notify(`Saved ${saved.id} to MongoDB!`);
    } catch (err) {
      notify(err.message, "err");
    }
  };

  const handleToggleSalesPreview = () => {
    if (isPreviewMode) {
      setSalesConfig(null);
      setIsPreviewMode(false);
      setPrefilledKeys(new Set());
      notify("Exited Sales Preview Mode.");
    } else {
      const locked = new Set();
      Object.keys(report.customer || {}).forEach((k) => {
        if (!Array.isArray(report.customer[k]) && String(report.customer[k] || "").trim()) {
          locked.add(`customer.${k}`);
        }
      });
      setPrefilledKeys(locked);
      setSalesConfig({
        editableSections: report.shareSections || { customer: false, vms: false, security: false, acceptance: false },
        lockPrefilled: true,
      });
      setIsPreviewMode(true);
      notify("Previewing Sales View (locked fields highlighted).", "warn");
    }
  };

  const handleAddVm = () => {
    const newVm = createEmptyVm();
    setShowDashboard(false);
    setReport((prev) => ({ ...prev, vms: [...prev.vms, newVm] }));
    setScrollToVmId(newVm.id);
    notify("Added another VM page.");
  };

  const handleRemoveVm = (idx) => {
    if (report.vms.length <= 1) return;
    setReport((prev) => ({
      ...prev,
      vms: prev.vms.filter((_, i) => i !== idx),
    }));
  };

  const handleReset = async () => {
    if (!window.confirm("Reset all fields to blank?")) return;
    setReport(createInitialReport());
    setErrors({});
    setHasValidated(false);
    await vmApi.clearDraft().catch(() => {});
    setIsDirty(false);
    notify("Form reset to blank.", "warn");
  };

  const handleDeleteAll = async () => {
    if (!window.confirm("Delete ALL saved records from MongoDB?")) return;
    try {
      await vmApi.deleteAllVms();
      setRecords([]);
      setDraftBanner(null);
      notify("All MongoDB records & drafts deleted.", "warn");
    } catch (err) {
      notify(err.message, "err");
    }
  };

  const buildCsvText = (list) => {
    const headers = [
      "Record ID", "Status", "Delivery Date", "Customer Name", "Customer Contact",
      "Customer Email", "Account Manager", "Account Manager Email", "Order / Ref No.",
      "Ticket ID", "VM / Host Name", "Operating System", "Public IP", "Private IP",
      "CPU / RAM / Storage", "DHS Representative",
    ];
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [headers.map(esc).join(",")];
    (list || []).forEach((rec) => {
      const c = rec.customer || {};
      const am = c.accountManager === "Other" ? c.accountManagerOther : c.accountManager;
      const amEmail = c.accountManagerEmail === "Other" ? c.accountManagerEmailOther : c.accountManagerEmail;
      (rec.vms?.length ? rec.vms : [{}]).forEach((vm) => {
        const os = vm.os === "Other" ? vm.osOther : vm.os;
        const cpu = vm.cpu === "Other" ? vm.cpuOther : vm.cpu;
        const ram = vm.ram === "Other" ? vm.ramOther : vm.ram;
        const storage = calcTotalStorage(vm.drives);
        rows.push([
          rec.id || rec.recordId, rec.status || "DRAFT", c.deliveryDate || "",
          `${c.title || ""} ${c.name || ""}`.trim(), c.contact || "", c.email || "",
          am || "", amEmail || "", c.orderRef || "", c.ticketId || "",
          vm.hostName || "", os || "", vm.publicIp || "", vm.privateIp || "",
          [cpu, ram, storage].filter(Boolean).join(" / "),
          rec.acceptance?.representativeName || "",
        ].map(esc).join(","));
      });
    });
    return rows.join("\n");
  };

  const writeCsvToLinkedFile = async (list) => {
    if (!excelHandleRef.current) return false;
    try {
      const writable = await excelHandleRef.current.createWritable();
      await writable.write(buildCsvText(list));
      await writable.close();
      notify(`Updated local Excel: ${excelFileName}`);
      return true;
    } catch {
      return false;
    }
  };

  const handleLinkExistingExcel = async () => {
    if (!window.showOpenFilePicker) {
      notify("Browser does not support direct local file linking. Use Chrome/Edge.", "warn");
      return;
    }
    try {
      const [handle] = await window.showOpenFilePicker({
        types: [{ description: "Excel CSV", accept: { "text/csv": [".csv"] } }],
        multiple: false,
      });
      excelHandleRef.current = handle;
      setExcelFileName(handle.name);
      notify(`Linked local Excel: ${handle.name}`);
    } catch {
      // user cancelled
    }
  };

  const handleCreateMasterExcel = async () => {
    if (window.showSaveFilePicker) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: `DHS-Master-VM-Log-${new Date().toISOString().slice(0, 10)}.csv`,
          types: [{ description: "Excel CSV", accept: { "text/csv": [".csv"] } }],
        });
        excelHandleRef.current = handle;
        setExcelFileName(handle.name);
        const writable = await handle.createWritable();
        await writable.write(buildCsvText(records));
        await writable.close();
        notify(`Created & linked master Excel: ${handle.name}`);
        return;
      } catch {
        // user cancelled
        return;
      }
    }
    exportRecordsToCsv(records);
    notify("Downloaded Master Excel (.csv)!");
  };

  const postExportActions = async (wasPdf) => {
    if (wasPdf) {
      try {
        const saved = await vmApi.saveVm(report, "DELIVERED");
        const updatedList = await refreshRecords();
        setReport(saved);
        await vmApi.clearDraft().catch(() => {});
        setIsDirty(false);
        if (options.autoExcelOnPdf) {
          const wroteLocal = await writeCsvToLinkedFile(updatedList);
          if (!wroteLocal) exportRecordsToCsv(updatedList);
        }
      } catch {
        // non-blocking
      }
    }
    if (options.autoResetAfterDownload) {
      setReport(createInitialReport());
      setErrors({});
    setHasValidated(false);
      await vmApi.clearDraft().catch(() => {});
      setIsDirty(false);
    }
  };

  const runPdfExport = async (withPassword) => {
    if (!runStrictValidation()) return;

    let password = "";
    if (withPassword) {
      const entered = window.prompt("Enter PDF password (default: DHS@1234):", "DHS@1234");
      if (entered === null) return;
      password = entered.trim() || "DHS@1234";
    }

    setExporting(true);
    try {
      const name = (report.customer.name || "Report").replace(/[^a-zA-Z0-9_-]/g, "_");
      await exportPagesToPdf({ filename: `DHS-Delivery-${name}.pdf`, password });
      await postExportActions(true);
      notify(withPassword ? "Password-protected PDF downloaded!" : "PDF downloaded!");
    } catch (err) {
      notify(`PDF export failed: ${err.message}`, "err");
    } finally {
      setExporting(false);
    }
  };

  const runZipExport = async () => {
    if (!runStrictValidation()) return;
    setExporting(true);
    try {
      const name = (report.customer.name || "Report").replace(/[^a-zA-Z0-9_-]/g, "_");
      await exportPagesToZip(`DHS-Delivery-${name}.zip`);
      await postExportActions(false);
      notify("PNG ZIP downloaded!");
    } catch (err) {
      notify(`ZIP export failed: ${err.message}`, "err");
    } finally {
      setExporting(false);
    }
  };

  const runPngExport = async () => {
    if (!runStrictValidation()) return;
    setExporting(true);
    try {
      await exportPagesToPng("DHS-Delivery-Page");
      await postExportActions(false);
      notify("PNG pages downloaded!");
    } catch (err) {
      notify(`PNG export failed: ${err.message}`, "err");
    } finally {
      setExporting(false);
    }
  };

  // === Share Modal Computed Values (MongoDB Only) ===
  const editableShareSections = report.shareSections || {
    customer: false,
    vms: false,
    security: false,
    acceptance: false,
  };
  const shareExpiresAt =
    shareExpiryHours > 0 ? Date.now() + shareExpiryHours * 3600 * 1000 : 0;
  const shareUrl = showShare
    ? `${window.location.origin}${window.location.pathname}?share=${encodeURIComponent(
        shareTokenSeed
      )}`
    : "";

  const markPendingSales = async (token, expiresAtVal) => {
    try {
      const saved = await vmApi.saveVm(
        {
          ...report,
          shareToken: token,
          shareRevoked: false,
          shareExpiresAt: expiresAtVal || 0,
          sharePasswordHash: sharePassword.trim() ? simpleHash(sharePassword.trim()) : "",
          shareLockPrefilled,
          shareSections: editableShareSections,
        },
        "PENDING_SALES"
      );
      setReport(saved);
      await refreshRecords();
    } catch (err) {
      notify(`MongoDB share save failed: ${err.message}`, "err");
    }
  };

  const copyDashboardRecordLink = async (rec) => {
    let token = rec.shareToken;
    if (!token) {
      token = Math.random().toString(36).slice(2, 10);
      try {
        await vmApi.updateShare(rec.id, { shareToken: token, shareRevoked: false });
        await refreshRecords();
      } catch (err) {
        notify(`Failed to create link in MongoDB: ${err.message}`, "err");
        return;
      }
    }
    const url = `${window.location.origin}${window.location.pathname}?share=${encodeURIComponent(
      token
    )}`;
    try {
      await navigator.clipboard.writeText(url);
      notify(`Copied MongoDB share link for ${rec.id}`);
    } catch {
      notify("Copy failed", "err");
    }
  };

  // === Helper: Status Chip Tailwind Classes ===
  const statusChipCls = (st) => {
    if (st === "PENDING_SALES") return "bg-amber-100 text-amber-800";
    if (st === "SUBMITTED" || st === "DELIVERED") return "bg-green-100 text-green-800";
    return "bg-gray-700 text-gray-100";
  };

  // === Helper: Section Wrapper Classes ===
  const sectionWrapCls = (secKey) => {
    const base = "rounded-xl border border-dhs-border bg-white";
    if (!isSalesMode) return base;
    return isSectionLocked(secKey)
      ? `${base} opacity-75 pointer-events-none select-none`
      : `${base} ring-2 ring-dashed ring-green-600 ring-offset-2`;
  };

  // === Render Helper: Section Bar Controls ===
  const renderSectionControls = ({
    secKey,
    showShareToggle = true,
    onResetSec,
    extraBtn = null,
  }) => {
    const locked = isSectionLocked(secKey);
    if (isSalesMode) {
      return (
        <span
          className={`nocap ml-auto inline-flex h-6 items-center rounded px-2.5 text-[11px] font-bold ${
            locked ? "bg-white/15 text-gray-300" : "bg-green-100 text-green-800"
          }`}
        >
          {locked ? "🔒 Locked" : "✎ Editable"}
        </span>
      );
    }
    return (
      <div className="nocap ml-auto flex shrink-0 items-center gap-1.5">
        {extraBtn}
        <button
          type="button"
          className="h-6 rounded border border-green-500 bg-green-600 px-2 text-[11px] font-bold text-white hover:bg-green-700"
          onClick={handleSave}
        >
          Save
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
        {showShareToggle && (
          <label
            className={`inline-flex h-6 cursor-pointer items-center gap-1.5 rounded border px-2 text-[11px] font-bold text-white ${
              report.shareSections?.[secKey]
                ? "border-green-500 bg-green-600"
                : "border-white/25 bg-white/10"
            }`}
          >
            <input
              type="checkbox"
              className="m-0 accent-dhs-red"
              checked={Boolean(report.shareSections?.[secKey])}
              onChange={() => toggleShareSection(secKey)}
            />
            <span>Share</span>
          </label>
        )}
      </div>
    );
  };

  // === Render Helper: A4 Page Frame ===
  const renderPage = ({ key, vmId = null, isFirstPage = false, pageNumber, content }) => (
    <div
      key={key}
      data-vm-id={vmId || undefined}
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
            <polygon points="610,0 628,0 800,172 800,194" fill="#141414" opacity="0.9" />
          </svg>
          <div className="relative z-10 flex flex-col items-center gap-2 text-center md:flex-row md:gap-5 md:text-left">
            <img
              src={logoImg}
              alt="DHS Cloud Services logo"
              className="block h-12 w-auto md:h-[62px] md:w-[290px]"
            />
            <div className="hidden h-[62px] w-0.5 bg-dhs-dark md:block" />
            <div className="text-base font-bold italic leading-snug text-dhs-dark md:text-[19px]">
              Reliable Hosting.
              <br />
              <span className="text-dhs-red">Seamless Support.</span>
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
              Customer Delivery Sheet &middot; Virtual Machine (VM) Hosting Services
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-4 px-3.5 py-4 md:gap-[18px] md:px-6 md:pt-5 md:pb-4">
        {content}
      </div>

      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-dhs-border bg-white px-4 py-3 text-[11px] text-[#6b6b6b] md:px-[30px]">
        <span>DHS CLOUD SERVICES &nbsp;|&nbsp; CUSTOMER DELIVERY SHEET &nbsp;|&nbsp; CONFIDENTIAL</span>
        <span className="font-semibold">
          Page {pageNumber} of {totalPages}
        </span>
      </div>

      {options.showWatermark && (
        <div
          className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center overflow-hidden"
          style={{ opacity: options.watermarkOpacity / 100 }}
        >
          <img src={watermarkImg} alt="" className="h-auto w-[420px] -rotate-[35deg] md:w-[640px]" />
        </div>
      )}
    </div>
  );

  const isRepEmpty =
    !String(acceptance.representativeName || "").trim() &&
    !acceptance.signatureDataUrl &&
    !acceptance.date;

  return (
    <div className="min-h-screen pb-8">
      {/* === Password Gate Modal === */}
      {gateHash && pendingShare && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/95 p-4">
          <form
            className="w-full max-w-md overflow-hidden rounded-xl bg-white shadow-2xl"
            onSubmit={(e) => {
              e.preventDefault();
              if (simpleHash(gatePw.trim()) === gateHash) {
                applyShareObject(pendingShare);
                setGateHash("");
                setPendingShare(null);
                setGatePw("");
                setGateErr("");
              } else {
                setGateErr("Incorrect password. Please try again.");
              }
            }}
          >
            <div className="border-b-[3px] border-dhs-red bg-dhs-dark px-5 py-3.5 text-white">
              <h3 className="m-0 text-base font-extrabold">Protected DHS Delivery Link</h3>
            </div>
            <div className="p-5 text-sm">
              <p className="mt-0 mb-3 text-[#4a4a4a]">
                This delivery sheet is password protected. Enter the password shared by Admin to
                open.
              </p>
              <input
                type="password"
                className="w-full rounded-lg border border-[#d9d2d0] px-3 py-2 text-sm outline-none focus:border-dhs-red"
                placeholder="Enter password"
                value={gatePw}
                onChange={(e) => setGatePw(e.target.value)}
                autoFocus
              />
              {gateErr && (
                <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                  {gateErr}
                </div>
              )}
            </div>
            <div className="flex justify-end border-t border-dhs-border bg-dhs-label px-5 py-3">
              <button
                type="submit"
                className="rounded-lg bg-dhs-red px-4 py-2 text-xs font-bold text-white hover:bg-dhs-redHover"
              >
                Unlock Sheet
              </button>
            </div>
          </form>
        </div>
      )}

      {/* === Full-Screen Width Sticky Header === */}
      <header
        ref={headerRef}
        id="dhsUnifiedHeader"
        className={`nocap sticky top-0 z-[200] mb-4 w-full border-b px-4 py-2.5 text-white shadow-lg backdrop-blur md:px-6 ${
          isSalesMode
            ? "border-[#263a2e] bg-[#14161c]/95"
            : "border-[#2b2d38] bg-[#14161c]/95"
        }`}
      >
        <div className="mx-auto flex w-full max-w-[1440px] items-center justify-between gap-3">
          {/* Left: DHS Portal + DB ON/OFF Badge + Record ID */}
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                isSalesMode ? "bg-green-500" : "bg-dhs-red"
              }`}
            />
            <span className="truncate text-sm font-extrabold tracking-wider text-white">
              {isSalesMode ? "DHS SALES VIEW" : "DHS PORTAL"}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold tracking-wide ${
                dbStatus === "online"
                  ? "border border-green-500/40 bg-green-950/90 text-green-300"
                  : dbStatus === "offline"
                  ? "border border-red-500/40 bg-red-950/90 text-red-300"
                  : "border border-gray-600 bg-gray-800 text-gray-200"
              }`}
              title={`MongoDB status: ${dbStatus}`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  dbStatus === "online"
                    ? "bg-green-400"
                    : dbStatus === "offline"
                    ? "bg-red-400"
                    : "bg-amber-300"
                }`}
              />
              {dbStatus === "online" ? "DB ON" : dbStatus === "offline" ? "DB OFF" : "DB..."}
            </span>
            {report.id && (
              <span className="hidden rounded-md bg-[#232632] px-2 py-0.5 text-[11px] font-bold text-gray-200 lg:inline-block">
                {report.id}
              </span>
            )}
            {isDirty && (
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-amber-400"
                title="Unsaved changes"
              />
            )}
          </div>

          {/* Center: Main Action Bar */}
          {!isSalesMode ? (
            <nav className="hidden items-center gap-1.5 md:flex">
              <button
                type="button"
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  !showDashboard
                    ? "bg-white/15 text-white"
                    : "text-gray-300 hover:bg-white/10 hover:text-white"
                }`}
                onClick={() => setShowDashboard(false)}
              >
                Sheet
              </button>
              <button
                type="button"
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  showDashboard
                    ? "bg-white/15 text-white"
                    : "text-gray-300 hover:bg-white/10 hover:text-white"
                }`}
                onClick={() => setShowDashboard(true)}
              >
                Admin ({records.length})
              </button>

              <span className="mx-1 h-5 w-px bg-[#2e3140]" />

              <button
                type="button"
                className="rounded-lg border border-dhs-red/40 bg-dhs-red/15 px-3 py-1.5 text-xs font-bold text-[#ff8b70] transition hover:bg-dhs-red hover:text-white"
                onClick={() => {
                  setShowDashboard(false);
                  handleAddVm();
                }}
              >
                + Add VM
              </button>
              <button
                type="button"
                className="rounded-lg bg-green-600/90 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-green-600"
                onClick={handleSave}
              >
                Save
              </button>
              <button
                type="button"
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-gray-200 transition hover:bg-white/10 hover:text-white"
                onClick={() => {
                  setShareTokenSeed(report.shareToken || Math.random().toString(36).slice(2, 8));
                  setShowShare(true);
                }}
              >
                Share
              </button>
              <button
                type="button"
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-gray-200 transition hover:bg-white/10 hover:text-white"
                onClick={() => {
                  setShowDashboard(false);
                  handleToggleSalesPreview();
                }}
              >
                Preview
              </button>
              <button
                type="button"
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-gray-300 transition hover:bg-white/10 hover:text-white"
                onClick={handleReset}
              >
                Reset
              </button>
            </nav>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="rounded-lg bg-green-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-green-700"
                onClick={handleSave}
              >
                Submit to MongoDB
              </button>
              {isPreviewMode && (
                <button
                  type="button"
                  className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/10"
                  onClick={handleToggleSalesPreview}
                >
                  Exit Preview
                </button>
              )}
            </div>
          )}

          {/* Right: Status + Download Dropdown + Logout + Mobile Toggle */}
          <div className="flex shrink-0 items-center gap-2">
            {report.status && (
              <span
                className={`hidden rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase sm:inline-flex ${statusChipCls(
                  report.status
                )}`}
              >
                {report.status.replace("_", " ")}
              </span>
            )}

            {!isSalesMode && (
              <button
                type="button"
                className="inline-flex items-center rounded-lg border border-[#383b4a] bg-[#242630] px-2.5 py-1.5 text-xs font-bold text-white md:hidden"
                onClick={() => {
                  setMenuOpen(false);
                  setMobOpen((v) => !v);
                }}
              >
                {mobOpen ? "Close ✕" : "Menu ☰"}
              </button>
            )}

            {!isSalesMode && (
              <div className="relative">
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#383b4a] bg-[#242630] px-3 py-1.5 text-xs font-bold text-white shadow transition hover:border-dhs-red hover:bg-[#2c2f3d]"
                  onClick={() => {
                    setMobOpen(false);
                    setMenuOpen((v) => !v);
                  }}
                >
                  <span>⚙</span>
                  <span>{exporting ? "Exporting..." : "Features ▾"}</span>
                </button>

                {menuOpen && (
                  <div className="absolute right-0 top-[calc(100%+8px)] z-[300] flex w-[310px] flex-col gap-3 rounded-xl border border-[#2d303d] bg-[#16171d] p-4 shadow-2xl">
                    {/* EXPORT / DOWNLOAD */}
                    <div className="text-[11px] font-extrabold uppercase tracking-wider text-gray-400">
                      EXPORT / DOWNLOAD
                    </div>
                    <div>
                      <button
                        type="button"
                        disabled={exporting}
                        className="flex w-full items-center justify-between rounded-lg bg-dhs-red px-4 py-2.5 text-sm font-extrabold text-white shadow transition hover:bg-dhs-redHover disabled:opacity-50"
                        onClick={() => setDlSubOpen((v) => !v)}
                      >
                        <span>{exporting ? "Exporting..." : "Download ▾"}</span>
                      </button>

                      {dlSubOpen && (
                        <div className="mt-2 flex flex-col gap-1.5 rounded-lg border border-[#2c2f3d] bg-[#1c1e26] p-2">
                          {[
                            ["PDF (Password Protected)", () => runPdfExport(true)],
                            ["PDF (No Password)", () => runPdfExport(false)],
                            ["PNG Images in ZIP", () => runZipExport()],
                            ["PNG Images (Individual)", () => runPngExport()],
                            ["Print / Save as PDF", () => { if (runStrictValidation()) window.print(); }],
                          ].map(([label, fn]) => (
                            <button
                              key={label}
                              type="button"
                              disabled={exporting}
                              className="w-full rounded-md px-3 py-1.5 text-left text-xs font-semibold text-gray-100 transition hover:bg-dhs-red/25"
                              onClick={() => {
                                setDlSubOpen(false);
                                setMenuOpen(false);
                                fn();
                              }}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="h-px bg-[#2e2e36]" />

                    {/* REPORT FEATURES */}
                    <div className="text-[11px] font-extrabold uppercase tracking-wider text-gray-400">
                      REPORT FEATURES
                    </div>
                    <div className="flex flex-col gap-2.5">
                      {[
                        ["autoResetAfterDownload", "Reset automatically after download"],
                        ["hidePasswords", "Hide passwords in downloaded file"],
                        ["showWatermark", "Show logo watermark"],
                        ["hideRepIfEmpty", "Hide DHS Rep box if empty in export"],
                      ].map(([key, label]) => (
                        <label
                          key={key}
                          className="flex cursor-pointer items-center gap-2.5 text-[13px] text-gray-200"
                        >
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-blue-500"
                            checked={options[key]}
                            onChange={(e) =>
                              setOptions((o) => ({ ...o, [key]: e.target.checked }))
                            }
                          />
                          <span>{label}</span>
                        </label>
                      ))}

                      <label className="flex items-center gap-2.5 text-[13px] text-gray-200">
                        <span className="leading-tight">
                          Watermark
                          <br />
                          transparency
                        </span>
                        <input
                          type="range"
                          min="0"
                          max="30"
                          className="flex-1 accent-dhs-red"
                          value={options.watermarkOpacity}
                          onChange={(e) =>
                            setOptions((o) => ({ ...o, watermarkOpacity: Number(e.target.value) }))
                          }
                        />
                        <span className="w-9 text-right text-xs font-extrabold">
                          {options.watermarkOpacity}%
                        </span>
                      </label>
                    </div>

                    <div className="h-px bg-[#2e2e36]" />

                    {/* LOCAL EXCEL AUTO-LOG */}
                    <div className="text-[11px] font-extrabold uppercase tracking-wider text-gray-400">
                      LOCAL EXCEL AUTO-LOG
                    </div>
                    <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-gray-200">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-blue-500"
                        checked={options.autoExcelOnPdf}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, autoExcelOnPdf: e.target.checked }))
                        }
                      />
                      <span>Auto-update local Excel after download</span>
                    </label>

                    {excelFileName && (
                      <div className="rounded bg-green-950/70 px-2.5 py-1 text-[11px] font-semibold text-green-300">
                        Linked: {excelFileName}
                      </div>
                    )}

                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        className="w-full rounded-lg bg-[#16a34a] px-3 py-2.5 text-xs font-extrabold text-white transition hover:bg-[#15803d]"
                        onClick={handleLinkExistingExcel}
                      >
                        Link Existing Excel (.csv)
                      </button>
                      <button
                        type="button"
                        className="w-full rounded-lg border border-[#3a3d4c] bg-[#1e2029] px-3 py-2.5 text-xs font-extrabold text-white transition hover:bg-[#292c38]"
                        onClick={handleCreateMasterExcel}
                      >
                        Create Master Excel (.csv)
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {!isSalesMode && onLogout && (
              <button
                type="button"
                title={`Signed in as ${adminUser?.username || "admin"}`}
                className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-gray-200 transition hover:border-red-400/60 hover:bg-red-500/20 hover:text-white"
                onClick={onLogout}
              >
                Logout
              </button>
            )}
          </div>
        </div>

        {/* Mobile Dropdown Drawer */}
        {mobOpen && !isSalesMode && (
          <div className="mt-2.5 grid grid-cols-2 gap-1.5 border-t border-[#2b2d38] pt-2.5 md:hidden">
            <button
              type="button"
              className={`rounded-md px-3 py-2 text-left text-xs font-bold ${
                !showDashboard ? "bg-white/15 text-white" : "bg-[#1e2029] text-gray-200"
              }`}
              onClick={() => {
                setMobOpen(false);
                setShowDashboard(false);
              }}
            >
              Sheet View
            </button>
            <button
              type="button"
              className={`rounded-md px-3 py-2 text-left text-xs font-bold ${
                showDashboard ? "bg-white/15 text-white" : "bg-[#1e2029] text-gray-200"
              }`}
              onClick={() => {
                setMobOpen(false);
                setShowDashboard(true);
              }}
            >
              Admin ({records.length})
            </button>
            <button
              type="button"
              className="rounded-md bg-[#1e2029] px-3 py-2 text-left text-xs font-bold text-[#ff8468]"
              onClick={() => {
                setMobOpen(false);
                setShowDashboard(false);
                handleAddVm();
              }}
            >
              + Add VM
            </button>
            <button
              type="button"
              className="rounded-md bg-green-700/80 px-3 py-2 text-left text-xs font-bold text-white"
              onClick={() => {
                setMobOpen(false);
                handleSave();
              }}
            >
              Save
            </button>
            <button
              type="button"
              className="rounded-md bg-[#1e2029] px-3 py-2 text-left text-xs font-bold text-gray-100"
              onClick={() => {
                setMobOpen(false);
                setShareTokenSeed(report.shareToken || Math.random().toString(36).slice(2, 8));
                setShowShare(true);
              }}
            >
              Share Link
            </button>
            <button
              type="button"
              className="rounded-md bg-[#1e2029] px-3 py-2 text-left text-xs font-bold text-gray-100"
              onClick={() => {
                setMobOpen(false);
                setShowDashboard(false);
                handleToggleSalesPreview();
              }}
            >
              Sales Preview
            </button>
            <button
              type="button"
              className="col-span-2 rounded-md bg-red-950/60 px-3 py-2 text-center text-xs font-bold text-red-200"
              onClick={() => {
                setMobOpen(false);
                handleReset();
              }}
            >
              Reset Form
            </button>
          </div>
        )}
      </header>

      {/* === Draft Recovery Banner === */}
      {draftBanner && !isSalesMode && (
        <div className="nocap mx-auto mb-3 flex w-[calc(100%-16px)] max-w-[800px] flex-wrap items-center gap-2.5 rounded-lg border border-[#f0d9a8] bg-[#fff8e8] px-3.5 py-2.5 text-xs font-semibold text-[#5c3d0e]">
          <span>
            Unsaved MongoDB draft found from {new Date(draftBanner.savedAt).toLocaleString()}.
          </span>
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              className="rounded bg-green-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-green-700"
              onClick={() => {
                setReport(draftBanner.report);
                setDraftBanner(null);
                notify("Draft restored!");
              }}
            >
              Restore Draft
            </button>
            <button
              type="button"
              className="rounded border border-[#d9d2d0] bg-white px-2.5 py-1 text-xs font-bold text-dhs-dark hover:bg-gray-50"
              onClick={async () => {
                await vmApi.clearDraft().catch(() => {});
                setDraftBanner(null);
              }}
            >
              Discard
            </button>
          </div>
        </div>
      )}

      {/* === Admin Panel OR A4 Delivery Sheet === */}
      {showDashboard && !isSalesMode ? (
        <AdminPanel
          records={records}
          activeId={report.id}
          dbStatus={dbStatus}
          onClose={() => setShowDashboard(false)}
          onRefresh={async () => {
            try {
              await refreshRecords();
              notify("Refreshed from MongoDB.");
            } catch (err) {
              notify(err.message, "err");
            }
          }}
          onNewSheet={() => {
            setReport(createInitialReport());
            setErrors({});
    setHasValidated(false);
            setIsDirty(false);
            setShowDashboard(false);
            notify("Started a new blank sheet.");
          }}
          onEditRecord={(rec) => {
            setReport(rec);
            setErrors({});
    setHasValidated(false);
            setIsDirty(false);
            setShowDashboard(false);
            notify(`Loaded record ${rec.id}`);
          }}
          onStatusChange={async (id, nextStatus) => {
            try {
              await vmApi.updateStatus(id, nextStatus);
              await refreshRecords();
              if (report.id === id) setReport((r) => ({ ...r, status: nextStatus }));
              notify(`Status updated to ${nextStatus}`);
            } catch (err) {
              notify(err.message, "err");
            }
          }}
          onCopyLink={copyDashboardRecordLink}
          onRevokeRecord={async (id) => {
            try {
              await vmApi.updateShare(id, { shareRevoked: true });
              await refreshRecords();
              if (report.id === id) setReport((r) => ({ ...r, shareRevoked: true }));
              notify(`Revoked link for ${id}`, "warn");
            } catch (err) {
              notify(err.message, "err");
            }
          }}
          onDeleteRecord={async (id) => {
            try {
              await vmApi.deleteVm(id);
              await refreshRecords();
              notify(`Deleted ${id} from MongoDB`, "warn");
            } catch (err) {
              notify(err.message, "err");
            }
          }}
          onDeleteAll={handleDeleteAll}
        />
      ) : (
        <div id="pages">
          {/* Page 1: Customer & Service Details */}
          {renderPage({
            key: "page-customer",
            isFirstPage: true,
            pageNumber: 1,
            content: (
              <>
                <div className="text-sm leading-relaxed text-[#2e2e2e]">
                  <p className="mt-0 mb-2 text-lg font-bold text-dhs-dark">Dear Sir/Madam,</p>
                  <p className="mb-2">
                    Thank you for choosing <b>DHS Cloud Services</b> as your hosting partner. We
                    are pleased to inform you that your server has been successfully provisioned
                    and is ready for use as per your requirements.
                  </p>
                  <p className="mb-0">
                    Please find below the service details and access credentials for your
                    reference.
                  </p>
                </div>

                <div className={sectionWrapCls("customer")}>
                  <div className="flex h-[46px] items-center gap-2.5 rounded-t-[11px] bg-dhs-dark px-3.5 text-white">
                    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2">
                        <circle cx="12" cy="8" r="4" />
                        <path d="M4 21a8 8 0 0 1 16 0" />
                      </svg>
                    </span>
                    <h2 className="m-0 text-[15px] font-bold">1. Customer &amp; service details</h2>
                    {renderSectionControls({
                      secKey: "customer",
                      onResetSec: () =>
                        setReport((r) => ({ ...r, customer: createInitialReport().customer })),
                    })}
                  </div>

                  <div className="divide-y divide-[#eee7e5]">
                    {/* Customer name */}
                    <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                      <div className={CLS_LABEL}>
                        Customer name <span className="nocap ml-1 text-red-600">*</span>
                      </div>
                      <div
                        data-err-key="customer.name"
                        className={`${CLS_VAL} flex-wrap md:col-span-3 ${
                          errors["customer.name"] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                        } ${isFieldLocked("customer.name") ? "bg-[#f3f0ef] opacity-75" : ""}`}
                      >
                        <select
                          className={CLS_SELECT}
                          value={customer.title}
                          disabled={isSectionLocked("customer") || isFieldLocked("customer.title")}
                          onChange={(e) => updateCustomer("title", e.target.value)}
                        >
                          <option>Mr.</option>
                          <option>Ms.</option>
                          <option>Mrs.</option>
                        </select>
                        <span className="ctl-print hidden font-semibold">{customer.title}</span>
                        <input
                          className={`${CLS_INPUT} flex-1 font-bold`}
                          placeholder="Customer Name"
                          value={customer.name}
                          disabled={isSectionLocked("customer") || isFieldLocked("customer.name")}
                          onChange={(e) => updateCustomer("name", e.target.value)}
                        />
                        {errors["customer.name"] && (
                          <span className="nocap w-full text-[11px] font-semibold text-red-700">
                            {errors["customer.name"]}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Account manager */}
                    <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                      <div className={CLS_LABEL}>Account manager<span className="nocap ml-0.5 text-red-600">*</span></div>
                      <div
                        data-err-key="customer.accountManager"
                        className={`${CLS_VAL} flex-col items-stretch justify-center md:col-span-3 ${
                          errors["customer.accountManager"] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                        } ${
                          isFieldLocked("customer.accountManager") ? "bg-[#f3f0ef] opacity-75" : ""
                        }`}
                      >
                        <select
                          className={CLS_SELECT}
                          value={customer.accountManager}
                          disabled={
                            isSectionLocked("customer") || isFieldLocked("customer.accountManager")
                          }
                          onChange={(e) => handleAmChange(e.target.value)}
                        >
                          <option value="">Select account manager</option>
                          {ACCOUNT_MANAGERS.map((m) => (
                            <option key={m.name} value={m.name}>
                              {m.name}
                            </option>
                          ))}
                          <option value="Other">Other (type)</option>
                        </select>
                        <span className="ctl-print hidden font-semibold">
                          {customer.accountManager === "Other"
                            ? customer.accountManagerOther
                            : customer.accountManager}
                        </span>
                        {customer.accountManager === "Other" && (
                          <input
                            className={CLS_INPUT}
                            placeholder="Type account manager name"
                            value={customer.accountManagerOther}
                            disabled={isSectionLocked("customer")}
                            onChange={(e) => updateCustomer("accountManagerOther", e.target.value)}
                          />
                        )}
                        {errors["customer.accountManager"] && (
                          <span className="nocap w-full text-[11px] font-semibold text-red-700">
                            {errors["customer.accountManager"]}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Account manager email */}
                    <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                      <div className={CLS_LABEL}>Account manager email<span className="nocap ml-0.5 text-red-600">*</span></div>
                      <div
                        data-err-key="customer.accountManagerEmail"
                        className={`${CLS_VAL} flex-col items-stretch justify-center md:col-span-3 ${
                          errors["customer.accountManagerEmail"] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                        } ${
                          isFieldLocked("customer.accountManagerEmail")
                            ? "bg-[#f3f0ef] opacity-75"
                            : ""
                        }`}
                      >
                        <select
                          className={CLS_SELECT}
                          value={customer.accountManagerEmail}
                          disabled={
                            isSectionLocked("customer") ||
                            isFieldLocked("customer.accountManagerEmail")
                          }
                          onChange={(e) => updateCustomer("accountManagerEmail", e.target.value)}
                        >
                          <option value="">Select account manager email</option>
                          {ACCOUNT_MANAGERS.map((m) => (
                            <option key={m.email} value={m.email}>
                              {m.email}
                            </option>
                          ))}
                          <option value="Other">Other (type)</option>
                        </select>
                        <span className="ctl-print hidden font-semibold">
                          {customer.accountManagerEmail === "Other"
                            ? customer.accountManagerEmailOther
                            : customer.accountManagerEmail}
                        </span>
                        {customer.accountManagerEmail === "Other" && (
                          <input
                            className={CLS_INPUT}
                            placeholder="Type email address"
                            value={customer.accountManagerEmailOther}
                            disabled={isSectionLocked("customer")}
                            onChange={(e) =>
                              updateCustomer("accountManagerEmailOther", e.target.value)
                            }
                          />
                        )}
                        {errors["customer.accountManagerEmail"] && (
                          <span className="nocap w-full text-[11px] font-semibold text-red-700">
                            {errors["customer.accountManagerEmail"]}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Customer contact (side-by-side extra contacts) */}
                    <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                      <div className={CLS_LABEL}>Customer contact<span className="nocap ml-0.5 text-red-600">*</span></div>
                      <div
                        data-err-key="customer.contact"
                        className={`${CLS_VAL} flex-wrap items-center gap-2 md:col-span-3 ${
                          errors["customer.contact"] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                        } ${
                          isFieldLocked("customer.contact") ? "bg-[#f3f0ef] opacity-75" : ""
                        }`}
                      >
                        <input
                          className={`${CLS_INPUT} min-w-[160px] flex-1`}
                          placeholder="Primary Contact Number"
                          value={customer.contact}
                          disabled={isSectionLocked("customer") || isFieldLocked("customer.contact")}
                          onChange={(e) => updateCustomer("contact", e.target.value)}
                        />
                        {extraContacts.map((ec, idx) => (
                          <div
                            key={idx}
                            className="flex min-w-[165px] flex-1 items-center gap-1 rounded-md border border-dhs-border bg-[#faf8f7] px-2 py-0.5"
                          >
                            <input
                              className="w-full bg-transparent py-0.5 text-[13px] text-dhs-dark outline-none"
                              placeholder={`Contact ${idx + 2}`}
                              value={ec.phone}
                              disabled={isSectionLocked("customer")}
                              onChange={(e) => updateExtraContact(idx, "phone", e.target.value)}
                            />
                            {!isSectionLocked("customer") && (
                              <button
                                type="button"
                                className="nocap flex h-5 w-5 shrink-0 items-center justify-center rounded text-xs font-bold text-red-600 hover:bg-red-100"
                                onClick={() => removeExtraContact(idx)}
                                title="Remove contact"
                              >
                                ×
                              </button>
                            )}
                          </div>
                        ))}
                        {!isSectionLocked("customer") && (
                          <button
                            type="button"
                            className="nocap shrink-0 rounded-md border border-dhs-red/40 bg-dhs-red/10 px-2.5 py-1 text-xs font-bold text-dhs-red transition hover:bg-dhs-red hover:text-white"
                            onClick={addExtraContact}
                          >
                            + Add More Contact
                          </button>
                        )}
                        {errors["customer.contact"] && (
                          <span className="nocap w-full text-[11px] font-semibold text-red-700">
                            {errors["customer.contact"]}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Customer email */}
                    <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                      <div className={CLS_LABEL}>Customer email<span className="nocap ml-0.5 text-red-600">*</span></div>
                      <div
                        data-err-key="customer.email"
                        className={`${CLS_VAL} flex-wrap md:col-span-3 ${
                          errors["customer.email"] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                        } ${isFieldLocked("customer.email") ? "bg-[#f3f0ef] opacity-75" : ""}`}
                      >
                        <input
                          type="email"
                          className={CLS_INPUT}
                          placeholder="Customer Email"
                          value={customer.email}
                          disabled={isSectionLocked("customer") || isFieldLocked("customer.email")}
                          onChange={(e) => updateCustomer("email", e.target.value)}
                        />
                        {errors["customer.email"] && (
                          <span className="nocap w-full text-[11px] font-semibold text-red-700">
                            {errors["customer.email"]}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Order Ref + Ticket ID */}
                    <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                      <div className={CLS_LABEL}>Order / Ref No.<span className="nocap ml-0.5 text-red-600">*</span></div>
                      <div
                        data-err-key="customer.orderRef"
                        className={`${CLS_VAL} flex-wrap ${
                          errors["customer.orderRef"] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                        } ${
                          isFieldLocked("customer.orderRef") ? "bg-[#f3f0ef] opacity-75" : ""
                        }`}
                      >
                        <input
                          className={CLS_INPUT}
                          placeholder="Order / Reference No."
                          value={customer.orderRef}
                          disabled={
                            isSectionLocked("customer") || isFieldLocked("customer.orderRef")
                          }
                          onChange={(e) => updateCustomer("orderRef", e.target.value)}
                        />
                        {errors["customer.orderRef"] && (
                          <span className="nocap w-full text-[11px] font-semibold text-red-700">
                            {errors["customer.orderRef"]}
                          </span>
                        )}
                      </div>
                      <div className={CLS_LABEL}>Ticket ID<span className="nocap ml-0.5 text-red-600">*</span></div>
                      <div
                        data-err-key="customer.ticketId"
                        className={`${CLS_VAL} flex-wrap ${
                          errors["customer.ticketId"] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                        } ${
                          isFieldLocked("customer.ticketId") ? "bg-[#f3f0ef] opacity-75" : ""
                        }`}
                      >
                        <input
                          className={CLS_INPUT}
                          placeholder="Ticket No."
                          value={customer.ticketId}
                          disabled={
                            isSectionLocked("customer") || isFieldLocked("customer.ticketId")
                          }
                          onChange={(e) => updateCustomer("ticketId", e.target.value)}
                        />
                        {errors["customer.ticketId"] && (
                          <span className="nocap w-full text-[11px] font-semibold text-red-700">
                            {errors["customer.ticketId"]}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Service type */}
                    <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                      <div className={CLS_LABEL}>Service type<span className="nocap ml-0.5 text-red-600">*</span></div>
                      <div
                        data-err-key="customer.serviceType"
                        className={`${CLS_VAL} flex-wrap md:col-span-3 ${
                          errors["customer.serviceType"] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                        } ${
                          isFieldLocked("customer.serviceType") ? "bg-[#f3f0ef] opacity-75" : ""
                        }`}
                      >
                        <input
                          className={CLS_INPUT}
                          placeholder="Service Type"
                          value={customer.serviceType}
                          disabled={
                            isSectionLocked("customer") || isFieldLocked("customer.serviceType")
                          }
                          onChange={(e) => updateCustomer("serviceType", e.target.value)}
                        />
                        {errors["customer.serviceType"] && (
                          <span className="nocap w-full text-[11px] font-semibold text-red-700">
                            {errors["customer.serviceType"]}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Date of delivery */}
                    <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                      <div className={CLS_LABEL}>Date of delivery<span className="nocap ml-0.5 text-red-600">*</span></div>
                      <div
                        data-err-key="customer.deliveryDate"
                        className={`${CLS_VAL} flex-wrap md:col-span-3 ${
                          errors["customer.deliveryDate"] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                        } ${
                          isFieldLocked("customer.deliveryDate") ? "bg-[#f3f0ef] opacity-75" : ""
                        }`}
                      >
                        <input
                          type="date"
                          className={CLS_SELECT}
                          value={customer.deliveryDate}
                          disabled={
                            isSectionLocked("customer") || isFieldLocked("customer.deliveryDate")
                          }
                          onChange={(e) => updateCustomer("deliveryDate", e.target.value)}
                        />
                        <span className="ctl-print hidden font-semibold">
                          {customer.deliveryDate}
                        </span>
                        {errors["customer.deliveryDate"] && (
                          <span className="nocap w-full text-[11px] font-semibold text-red-700">
                            {errors["customer.deliveryDate"]}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Important Notes + Service Handover */}
                <div className="flex flex-col gap-4 md:flex-row">
                  <div className="flex-[1.2] rounded-xl border border-dhs-border bg-[#f6f1f0] p-4">
                    <div className="flex items-center gap-2.5 border-b border-dhs-border pb-2.5">
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#D2462A" strokeWidth="2">
                        <circle cx="12" cy="12" r="10" />
                        <path d="M12 16v-4M12 8h.01" />
                      </svg>
                      <h2 className="m-0 text-[15px] font-bold text-dhs-dark">Important notes</h2>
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
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#D2462A" strokeWidth="2">
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        <path d="m9 12 2 2 4-4" />
                      </svg>
                      <h2 className="m-0 text-[15px] font-bold text-dhs-dark">Service handover</h2>
                    </div>
                    <p className="mt-3 mb-0 text-[13px] leading-relaxed">
                      Your service has now been handed over to our Technical Support Team. We are
                      available 24×7 to assist you with any technical queries.
                    </p>
                  </div>
                </div>
              </>
            ),
          })}

          {/* Page 2+: VM Configuration & Credentials */}
          {report.vms.map((vm, index) => {
            const vmLocked = isSectionLocked("vms");
            const totalStorage = calcTotalStorage(vm.drives);
            const hostErr = errors[`vm.${index}.hostName`];
            const osErr = errors[`vm.${index}.os`];
            const pubIpErr = errors[`vm.${index}.publicIp`];
            const privIpErr = errors[`vm.${index}.privateIp`];
            const cpuErr = errors[`vm.${index}.cpu`];
            const ramErr = errors[`vm.${index}.ram`];
            const storageErr = errors[`vm.${index}.storage`];
            const countriesErr = errors[`vm.${index}.countriesAllowed`];

            return renderPage({
              key: vm.id,
              vmId: vm.id,
              pageNumber: 2 + index,
              content: (
                <>
                  <div className={sectionWrapCls("vms")}>
                    <div className="flex min-h-[46px] flex-wrap items-center gap-2 rounded-t-[11px] bg-dhs-dark px-3.5 py-2 text-white">
                      <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2">
                          <rect x="3" y="4" width="18" height="6" rx="1.5" />
                          <rect x="3" y="14" width="18" height="6" rx="1.5" />
                          <path d="M7 7h.01M7 17h.01" />
                        </svg>
                      </span>
                      <h2 className="m-0 text-[14px] font-bold sm:text-[15px]">
                        2. VM configuration &amp; network details
                      </h2>
                      <span className="rounded bg-dhs-red px-2 py-0.5 text-[11px] font-bold text-white">
                        VM {index + 1}
                      </span>
                      {renderSectionControls({
                        secKey: "vms",
                        showShareToggle: true,
                        onResetSec: () =>
                          setReport((r) => ({
                            ...r,
                            vms: r.vms.map((item, i) => (i === index ? createEmptyVm() : item)),
                          })),
                        extraBtn: (
                          <>
                            {!vmLocked && (
                              <button
                                type="button"
                                className="h-6 rounded border border-dhs-red bg-dhs-red px-2 text-[11px] font-bold text-white hover:bg-dhs-redHover"
                                onClick={handleAddVm}
                              >
                                + Add VM
                              </button>
                            )}
                            {report.vms.length > 1 && !vmLocked && (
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
                      {/* Hostname + OS */}
                      <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                        <div className={CLS_LABEL}>
                          VM / Host name<span className="nocap ml-0.5 text-red-600">*</span>
                        </div>
                        <div
                          data-err-key={`vm.${index}.hostName`}
                          className={`${CLS_VAL} flex-col items-stretch justify-center gap-1 ${
                            hostErr ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                          }`}
                        >
                          <div className="flex w-full items-center gap-1.5">
                            <select
                              className={`${CLS_SELECT} shrink-0`}
                              value={vm.hostPrefix || "WIN-DHSCS"}
                              disabled={vmLocked}
                              onChange={(e) => {
                                const prefix = e.target.value;
                                const suffix = vm.hostSuffix || "";
                                const combined =
                                  prefix === "Custom"
                                    ? suffix
                                    : suffix
                                    ? `${prefix}-${suffix}`
                                    : prefix;
                                setReport((r) => ({
                                  ...r,
                                  vms: r.vms.map((item, i) =>
                                    i === index
                                      ? { ...item, hostPrefix: prefix, hostName: combined }
                                      : item
                                  ),
                                }));
                              }}
                            >
                              {VM_HOST_PREFIXES.map((p) => (
                                <option key={p} value={p}>
                                  {p}
                                </option>
                              ))}
                            </select>

                            {(vm.hostPrefix || "WIN-DHSCS") !== "Custom" && (
                              <input
                                className={`${CLS_INPUT} min-w-[64px] flex-1`}
                                placeholder="e.g. 6789"
                                value={vm.hostSuffix ?? ""}
                                disabled={vmLocked}
                                onChange={(e) => {
                                  const suffix = e.target.value;
                                  const prefix = vm.hostPrefix || "WIN-DHSCS";
                                  const combined = suffix ? `${prefix}-${suffix}` : prefix;
                                  setReport((r) => ({
                                    ...r,
                                    vms: r.vms.map((item, i) =>
                                      i === index
                                        ? { ...item, hostSuffix: suffix, hostName: combined }
                                        : item
                                    ),
                                  }));
                                }}
                              />
                            )}
                          </div>

                          {(vm.hostPrefix || "WIN-DHSCS") === "Custom" && (
                            <input
                              className={`${CLS_INPUT} w-full`}
                              placeholder="Enter full PC / Host name"
                              value={vm.hostSuffix ?? ""}
                              disabled={vmLocked}
                              onChange={(e) => {
                                const val = e.target.value;
                                setReport((r) => ({
                                  ...r,
                                  vms: r.vms.map((item, i) =>
                                    i === index
                                      ? { ...item, hostSuffix: val, hostName: val }
                                      : item
                                  ),
                                }));
                              }}
                            />
                          )}

                          <span className="ctl-print hidden font-semibold">{vm.hostName}</span>
                          {hostErr && (
                            <span className="nocap w-full text-[11px] font-semibold text-red-700">
                              {hostErr}
                            </span>
                          )}
                        </div>

                        <div className={CLS_LABEL}>
                          Operating system<span className="nocap ml-0.5 text-red-600">*</span>
                        </div>
                        <div
                          data-err-key={`vm.${index}.os`}
                          className={`${CLS_VAL} flex-col items-stretch justify-center ${
                            osErr ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                          }`}
                        >
                          <select
                            className={CLS_SELECT}
                            value={vm.os}
                            disabled={vmLocked}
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
                          </select>
                          <span className="ctl-print hidden font-semibold">
                            {vm.os === "Other" ? vm.osOther : vm.os}
                          </span>
                          {vm.os === "Other" && (
                            <input
                              className={CLS_INPUT}
                              placeholder="OS name and version"
                              value={vm.osOther}
                              disabled={vmLocked}
                              onChange={(e) => updateVm(index, "osOther", e.target.value)}
                            />
                          )}
                          {osErr && (
                            <span className="nocap w-full text-[11px] font-semibold text-red-700">
                              {osErr}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Public IP + Private IP */}
                      <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                        <div className={CLS_LABEL}>
                          Public IP address<span className="nocap ml-0.5 text-red-600">*</span>
                        </div>
                        <div data-err-key={`vm.${index}.publicIp`} className={`${CLS_VAL} flex-wrap ${pubIpErr ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""}`}>
                          <input
                            className={CLS_INPUT}
                            placeholder="Public IP Address"
                            value={vm.publicIp}
                            disabled={vmLocked}
                            onChange={(e) => updateVm(index, "publicIp", e.target.value)}
                          />
                          {pubIpErr && (
                            <span className="nocap w-full text-[11px] font-semibold text-red-700">
                              {pubIpErr}
                            </span>
                          )}
                        </div>

                        <div className={CLS_LABEL}>Private IP address<span className="nocap ml-0.5 text-red-600">*</span></div>
                        <div data-err-key={`vm.${index}.privateIp`} className={`${CLS_VAL} flex-wrap ${privIpErr ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""}`}>
                          <input
                            className={CLS_INPUT}
                            placeholder="Private IP Address"
                            value={vm.privateIp}
                            disabled={vmLocked}
                            onChange={(e) => updateVm(index, "privateIp", e.target.value)}
                          />
                          {privIpErr && (
                            <span className="nocap w-full text-[11px] font-semibold text-red-700">
                              {privIpErr}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* CPU + RAM */}
                      <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                        <div className={CLS_LABEL}>
                          CPU / vCPU<span className="nocap ml-0.5 text-red-600">*</span>
                        </div>
                        <div
                          data-err-key={`vm.${index}.cpu`}
                          className={`${CLS_VAL} flex-col items-stretch justify-center ${
                            cpuErr ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                          }`}
                        >
                          <select
                            className={CLS_SELECT}
                            value={vm.cpu}
                            disabled={vmLocked}
                            onChange={(e) => updateVm(index, "cpu", e.target.value)}
                          >
                            <option value="">Select CPU</option>
                            {CPU_OPTIONS.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                            <option value="Other">Other (type)</option>
                          </select>
                          <span className="ctl-print hidden font-semibold">
                            {vm.cpu === "Other" ? vm.cpuOther : vm.cpu}
                          </span>
                          {vm.cpu === "Other" && (
                            <input
                              className={CLS_INPUT}
                              placeholder="e.g. 3 vCPU"
                              value={vm.cpuOther}
                              disabled={vmLocked}
                              onChange={(e) => updateVm(index, "cpuOther", e.target.value)}
                            />
                          )}
                          {cpuErr && (
                            <span className="nocap w-full text-[11px] font-semibold text-red-700">
                              {cpuErr}
                            </span>
                          )}
                        </div>

                        <div className={CLS_LABEL}>
                          RAM<span className="nocap ml-0.5 text-red-600">*</span>
                        </div>
                        <div
                          data-err-key={`vm.${index}.ram`}
                          className={`${CLS_VAL} flex-col items-stretch justify-center ${
                            ramErr ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                          }`}
                        >
                          <select
                            className={CLS_SELECT}
                            value={vm.ram}
                            disabled={vmLocked}
                            onChange={(e) => updateVm(index, "ram", e.target.value)}
                          >
                            <option value="">Select RAM</option>
                            {RAM_OPTIONS.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                            <option value="Other">Other (type)</option>
                          </select>
                          <span className="ctl-print hidden font-semibold">
                            {vm.ram === "Other" ? vm.ramOther : vm.ram}
                          </span>
                          {vm.ram === "Other" && (
                            <input
                              className={CLS_INPUT}
                              placeholder="e.g. 6 GB"
                              value={vm.ramOther}
                              disabled={vmLocked}
                              onChange={(e) => updateVm(index, "ramOther", e.target.value)}
                            />
                          )}
                          {ramErr && (
                            <span className="nocap w-full text-[11px] font-semibold text-red-700">
                              {ramErr}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Storage + Customer ID (Storage ABOVE Drives like v56) */}
                      <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                        <div className={CLS_LABEL}>
                          Storage<span className="nocap ml-0.5 text-red-600">*</span>
                        </div>
                        <div
                          data-err-key={`vm.${index}.storage`}
                          className={`${CLS_VAL} flex-wrap ${
                            storageErr ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                          }`}
                        >
                          <span
                            className={`text-[13px] ${
                              totalStorage ? "font-bold text-dhs-dark" : "text-gray-400"
                            }`}
                          >
                            {totalStorage || "Auto-calculated from Drives"}
                          </span>
                          {storageErr && (
                            <span className="nocap w-full text-[11px] font-semibold text-red-700">
                              {storageErr}
                            </span>
                          )}
                        </div>
                        <div className={CLS_LABEL}>Customer ID<span className="nocap ml-0.5 text-red-600">*</span></div>
                        <div
                          data-err-key={`vm.${index}.customerId`}
                          className={`${CLS_VAL} flex-wrap ${
                            errors[`vm.${index}.customerId`] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                          }`}
                        >
                          <input
                            className={CLS_INPUT}
                            placeholder="Customer Code"
                            value={vm.customerId}
                            disabled={vmLocked}
                            onChange={(e) => updateVm(index, "customerId", e.target.value)}
                          />
                          {errors[`vm.${index}.customerId`] && (
                            <span className="nocap w-full text-[11px] font-semibold text-red-700">
                              {errors[`vm.${index}.customerId`]}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Drives (Compact v56 Card Row, A–Z Letters, Left-Aligned Red "+ Add" Button) */}
                      <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                        <div className={CLS_LABEL}>Drives</div>
                        <div className="flex min-w-0 flex-col items-start gap-2.5 bg-white px-3 py-2.5 text-[13.5px] md:col-span-3">
                          <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                            {vm.drives.map((d, dIdx) => (
                              <div
                                key={dIdx}
                                className="flex min-w-0 items-center gap-1 rounded-lg border border-dhs-border bg-white px-1.5 py-1 shadow-xs"
                              >
                                <select
                                  className="ctl-input w-[50px] shrink-0 rounded border border-[#d9d2d0] bg-white px-0.5 py-1 text-xs font-bold text-dhs-dark outline-none focus:border-dhs-red"
                                  value={d.letter}
                                  disabled={vmLocked}
                                  onChange={(e) =>
                                    updateVmDrive(index, dIdx, "letter", e.target.value)
                                  }
                                >
                                  {DRIVE_LETTERS.map((l) => (
                                    <option key={l} value={l}>
                                      {l}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  className="ctl-input min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-1 text-xs font-semibold text-dhs-dark outline-none hover:bg-[#fff8cc] focus:border-dhs-border focus:bg-[#fff3a6]"
                                  type="number"
                                  min="1"
                                  placeholder="Size"
                                  value={d.size}
                                  disabled={vmLocked}
                                  onChange={(e) =>
                                    updateVmDrive(index, dIdx, "size", e.target.value)
                                  }
                                />
                                <select
                                  className="ctl-input w-[50px] shrink-0 rounded border border-[#d9d2d0] bg-white px-0.5 py-1 text-xs font-bold text-dhs-dark outline-none focus:border-dhs-red"
                                  value={d.unit}
                                  disabled={vmLocked}
                                  onChange={(e) =>
                                    updateVmDrive(index, dIdx, "unit", e.target.value)
                                  }
                                >
                                  <option>GB</option>
                                  <option>TB</option>
                                </select>
                                <span className="ctl-print hidden text-xs font-semibold">
                                  {d.size ? `${d.letter} ${d.size} ${d.unit}` : ""}
                                </span>
                                {vm.drives.length > 1 && !vmLocked && (
                                  <button
                                    type="button"
                                    className="nocap flex h-5 w-5 shrink-0 items-center justify-center rounded text-sm font-bold text-red-600 hover:bg-red-50"
                                    onClick={() => removeVmDrive(index, dIdx)}
                                    title="Remove drive"
                                  >
                                    ×
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>

                          {!vmLocked && (
                            <button
                              type="button"
                              className="nocap rounded-lg bg-dhs-red px-5 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-dhs-redHover"
                              onClick={() => addVmDrive(index)}
                            >
                              + Add
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Firewall Ports */}
                      <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                        <div className={CLS_LABEL}>Firewall ports / access<span className="nocap ml-0.5 text-red-600">*</span></div>
                        <div
                          data-err-key={`vm.${index}.firewallPorts`}
                          className={`${CLS_VAL} flex-wrap md:col-span-3 ${
                            errors[`vm.${index}.firewallPorts`] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                          }`}
                        >
                          <textarea
                            className={CLS_TEXTAREA}
                            rows={4}
                            value={vm.firewallPorts}
                            disabled={vmLocked}
                            onChange={(e) => updateVm(index, "firewallPorts", e.target.value)}
                          />
                          {errors[`vm.${index}.firewallPorts`] && (
                            <span className="nocap w-full text-[11px] font-semibold text-red-700">
                              {errors[`vm.${index}.firewallPorts`]}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Countries Allowed (All World Countries Multi-Select) */}
                      <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                        <div className={CLS_LABEL}>
                          Countries allowed<span className="nocap ml-0.5 text-red-600">*</span>
                        </div>
                        <div
                          data-err-key={`vm.${index}.countriesAllowed`}
                          className={`relative flex min-w-0 flex-col items-start gap-1.5 px-3 py-2 text-[13.5px] md:col-span-3 ${
                            countriesErr ? "bg-red-50 ring-1 ring-inset ring-red-400" : "bg-white"
                          }`}
                        >
                          {(() => {
                            const selectedCountries = String(vm.countriesAllowed || "")
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean);
                            const isOpen = openCountryVmIdx === index;
                            const filteredCountries = ALL_COUNTRIES.filter((c) =>
                              c.toLowerCase().includes(countrySearch.trim().toLowerCase())
                            );

                            const toggleCountry = (country) => {
                              const exists = selectedCountries.includes(country);
                              const next = exists
                                ? selectedCountries.filter((c) => c !== country)
                                : [...selectedCountries, country];
                              updateVm(index, "countriesAllowed", next.join(", "));
                            };

                            return (
                              <>
                                {!vmLocked && (
                                  <div
                                    ref={isOpen ? countryDropdownRef : null}
                                    className="nocap relative"
                                  >
                                    <button
                                      type="button"
                                      className="inline-flex items-center gap-2 rounded-md border border-[#d9d2d0] bg-white px-3 py-1.5 text-xs font-semibold text-dhs-dark hover:border-dhs-red"
                                      onClick={() => {
                                        setCountrySearch("");
                                        setOpenCountryVmIdx(isOpen ? null : index);
                                      }}
                                    >
                                      <span>
                                        {selectedCountries.length === 0
                                          ? "Select countries"
                                          : `${selectedCountries.length} selected`}
                                      </span>
                                      <span className="text-[10px]">▾</span>
                                    </button>

                                    {isOpen && (
                                      <div className="absolute left-0 top-[calc(100%+6px)] z-[120] w-72 rounded-xl border border-dhs-border bg-white p-2.5 shadow-2xl">
                                        <input
                                          type="text"
                                          className="mb-2 w-full rounded-md border border-[#d9d2d0] px-2.5 py-1.5 text-xs outline-none focus:border-dhs-red"
                                          placeholder="Search country..."
                                          value={countrySearch}
                                          onChange={(e) => setCountrySearch(e.target.value)}
                                          autoFocus
                                        />
                                        <div className="mb-2 flex items-center justify-between gap-1.5 text-[11px]">
                                          <button
                                            type="button"
                                            className="rounded bg-dhs-label px-2 py-1 font-bold text-dhs-dark hover:bg-gray-200"
                                            onClick={() =>
                                              updateVm(index, "countriesAllowed", "All Countries")
                                            }
                                          >
                                            All Countries
                                          </button>
                                          <button
                                            type="button"
                                            className="rounded bg-red-50 px-2 py-1 font-bold text-red-700 hover:bg-red-100"
                                            onClick={() => updateVm(index, "countriesAllowed", "")}
                                          >
                                            Clear
                                          </button>
                                          <button
                                            type="button"
                                            className="ml-auto rounded bg-dhs-dark px-2 py-1 font-bold text-white"
                                            onClick={() => setOpenCountryVmIdx(null)}
                                          >
                                            Done
                                          </button>
                                        </div>
                                        <div className="max-h-52 space-y-1 overflow-y-auto pr-1">
                                          {filteredCountries.map((c) => {
                                            const checked = selectedCountries.includes(c);
                                            return (
                                              <label
                                                key={c}
                                                className={`flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs ${
                                                  checked
                                                    ? "bg-green-50 font-bold text-green-900"
                                                    : "hover:bg-gray-100"
                                                }`}
                                              >
                                                <input
                                                  type="checkbox"
                                                  className="accent-dhs-red"
                                                  checked={checked}
                                                  onChange={() => toggleCountry(c)}
                                                />
                                                <span>{c}</span>
                                              </label>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                )}

                                <div className="text-[13.5px] font-medium text-dhs-dark">
                                  {vm.countriesAllowed || "—"}
                                </div>
                                {countriesErr && (
                                  <span className="nocap w-full text-[11px] font-semibold text-red-700">
                                    {countriesErr}
                                  </span>
                                )}
                              </>
                            );
                          })()}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Access Credentials */}
                  <div className={sectionWrapCls("vms")}>
                    <div className="flex min-h-[46px] flex-wrap items-center gap-2 rounded-t-[11px] bg-dhs-dark px-3.5 py-2 text-white">
                      <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2">
                          <circle cx="7.5" cy="15.5" r="4.5" />
                          <path d="m10.7 12.3 9.8-9.8M16 7l3 3" />
                        </svg>
                      </span>
                      <h2 className="m-0 text-[15px] font-bold">Access credentials</h2>
                      {renderSectionControls({
                        secKey: "vms",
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
                                : item
                            ),
                          })),
                      })}
                    </div>

                    <div className="divide-y divide-[#eee7e5]">
                      <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                        <div className={CLS_LABEL}>Username<span className="nocap ml-0.5 text-red-600">*</span></div>
                        <div
                          data-err-key={`vm.${index}.username`}
                          className={`${CLS_VAL} flex-wrap ${
                            errors[`vm.${index}.username`] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                          }`}
                        >
                          <input
                            className={CLS_INPUT}
                            placeholder="Username"
                            value={vm.username}
                            disabled={vmLocked}
                            onChange={(e) => updateVm(index, "username", e.target.value)}
                          />
                          {errors[`vm.${index}.username`] && (
                            <span className="nocap w-full text-[11px] font-semibold text-red-700">
                              {errors[`vm.${index}.username`]}
                            </span>
                          )}
                        </div>
                        <div className={CLS_LABEL}>Password<span className="nocap ml-0.5 text-red-600">*</span></div>
                        <div
                          data-err-key={`vm.${index}.password`}
                          className={`${CLS_VAL} flex-wrap ${
                            errors[`vm.${index}.password`] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                          }`}
                        >
                          <input
                            className={CLS_INPUT}
                            placeholder="Password"
                            value={options.hidePasswords ? "••••••••••••" : vm.password}
                            disabled={vmLocked || options.hidePasswords}
                            onChange={(e) => updateVm(index, "password", e.target.value)}
                          />
                          {errors[`vm.${index}.password`] && (
                            <span className="nocap w-full text-[11px] font-semibold text-red-700">
                              {errors[`vm.${index}.password`]}
                            </span>
                          )}

                        </div>
                      </div>

                      <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                        <div className={CLS_LABEL}>Remote access<span className="nocap ml-0.5 text-red-600">*</span></div>
                        <div
                          data-err-key={`vm.${index}.remoteAccess`}
                          className={`${CLS_VAL} flex-wrap ${
                            errors[`vm.${index}.remoteAccess`] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                          }`}
                        >
                          <select
                            className={CLS_SELECT}
                            value={vm.remoteAccess}
                            disabled={vmLocked}
                            onChange={(e) => updateVm(index, "remoteAccess", e.target.value)}
                          >
                            <option value="">Select</option>
                            <option>RDP</option>
                            <option>SSH</option>
                            <option>RDP and SSH</option>
                          </select>
                          <span className="ctl-print hidden font-semibold">{vm.remoteAccess}</span>
                          {errors[`vm.${index}.remoteAccess`] && (
                            <span className="nocap w-full text-[11px] font-semibold text-red-700">
                              {errors[`vm.${index}.remoteAccess`]}
                            </span>
                          )}
                        </div>
                        <div className={CLS_LABEL}>RDP port<span className="nocap ml-0.5 text-red-600">*</span></div>
                        <div
                          data-err-key={`vm.${index}.rdpPort`}
                          className={`${CLS_VAL} flex-wrap ${
                            errors[`vm.${index}.rdpPort`] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                          }`}
                        >
                          <input
                            className={CLS_INPUT}
                            placeholder="18526"
                            value={vm.rdpPort}
                            disabled={vmLocked}
                            onChange={(e) => updateVm(index, "rdpPort", e.target.value)}
                          />
                          {errors[`vm.${index}.rdpPort`] && (
                            <span className="nocap w-full text-[11px] font-semibold text-red-700">
                              {errors[`vm.${index}.rdpPort`]}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                        <div className={CLS_LABEL}>Control panel<span className="nocap ml-0.5 text-red-600">*</span></div>
                        <div
                          data-err-key={`vm.${index}.controlPanel`}
                          className={`${CLS_VAL} flex-wrap ${
                            errors[`vm.${index}.controlPanel`] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                          }`}
                        >
                          <input
                            className={CLS_INPUT}
                            placeholder="Panel name / N/A"
                            value={vm.controlPanel}
                            disabled={vmLocked}
                            onChange={(e) => updateVm(index, "controlPanel", e.target.value)}
                          />
                          {errors[`vm.${index}.controlPanel`] && (
                            <span className="nocap w-full text-[11px] font-semibold text-red-700">
                              {errors[`vm.${index}.controlPanel`]}
                            </span>
                          )}
                        </div>
                        <div className={CLS_LABEL}>SQL user<span className="nocap ml-0.5 text-red-600">*</span></div>
                        <div
                          data-err-key={`vm.${index}.sqlUser`}
                          className={`${CLS_VAL} flex-wrap ${
                            errors[`vm.${index}.sqlUser`] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                          }`}
                        >
                          <input
                            className={CLS_INPUT}
                            placeholder="SQL User / N/A"
                            value={vm.sqlUser}
                            disabled={vmLocked}
                            onChange={(e) => updateVm(index, "sqlUser", e.target.value)}
                          />
                          {errors[`vm.${index}.sqlUser`] && (
                            <span className="nocap w-full text-[11px] font-semibold text-red-700">
                              {errors[`vm.${index}.sqlUser`]}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                        <div className={CLS_LABEL}>SQL password<span className="nocap ml-0.5 text-red-600">*</span></div>
                        <div
                          data-err-key={`vm.${index}.sqlPassword`}
                          className={`${CLS_VAL} flex-wrap ${
                            errors[`vm.${index}.sqlPassword`] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                          }`}
                        >
                          <input
                            className={CLS_INPUT}
                            placeholder="SQL Password / N/A"
                            value={
                              options.hidePasswords && vm.sqlPassword !== "N/A"
                                ? "••••••••"
                                : vm.sqlPassword
                            }
                            disabled={vmLocked || options.hidePasswords}
                            onChange={(e) => updateVm(index, "sqlPassword", e.target.value)}
                          />
                          {errors[`vm.${index}.sqlPassword`] && (
                            <span className="nocap w-full text-[11px] font-semibold text-red-700">
                              {errors[`vm.${index}.sqlPassword`]}
                            </span>
                          )}
                        </div>
                        <div className={CLS_LABEL}>Server status</div>
                        <div className={CLS_VAL}>
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-green-100 px-3 py-1 text-xs font-bold text-green-800">
                            &#10003; Ready
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              ),
            });
          })}

          {/* Page 3: Security, Backup & Support */}
          {renderPage({
            key: "page-security",
            pageNumber: 2 + report.vms.length,
            content: (
              <>
                <div className={sectionWrapCls("security")}>
                  <div className="flex h-[46px] items-center gap-2.5 rounded-t-[11px] bg-dhs-dark px-3.5 text-white">
                    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2">
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        <path d="m9 12 2 2 4-4" />
                      </svg>
                    </span>
                    <h2 className="m-0 text-[15px] font-bold">3. Security, backup &amp; support</h2>
                    {renderSectionControls({
                      secKey: "security",
                      onResetSec: () =>
                        setReport((r) => ({ ...r, security: createInitialReport().security })),
                    })}
                  </div>

                  <div className="divide-y divide-[#eee7e5]">
                    <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                      <div className={CLS_LABEL}>
                        Antivirus / Security<span className="nocap ml-1 text-red-600">*</span>
                      </div>
                      <div
                        data-err-key="security.antivirus"
                        className={`${CLS_VAL} flex-wrap ${
                          errors["security.antivirus"] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                        }`}
                      >
                        <select
                          className={CLS_SELECT}
                          value={security.antivirus}
                          disabled={isSectionLocked("security")}
                          onChange={(e) => updateSecurity("antivirus", e.target.value)}
                        >
                          <option value="">Select</option>
                          <option>Yes</option>
                          <option>No</option>
                        </select>
                        <span className="ctl-print hidden font-semibold">{security.antivirus}</span>
                        {errors["security.antivirus"] && (
                          <span className="nocap w-full text-[11px] font-semibold text-red-700">
                            {errors["security.antivirus"]}
                          </span>
                        )}
                      </div>
                      <div className={CLS_LABEL}>
                        Monitoring<span className="nocap ml-0.5 text-red-600">*</span>
                      </div>
                      <div
                        data-err-key="security.monitoring"
                        className={`${CLS_VAL} flex-wrap ${
                          errors["security.monitoring"] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                        }`}
                      >
                        <select
                          className={CLS_SELECT}
                          value={security.monitoring}
                          disabled={isSectionLocked("security")}
                          onChange={(e) => updateSecurity("monitoring", e.target.value)}
                        >
                          <option value="">Select</option>
                          <option>Enabled</option>
                          <option>Disabled</option>
                        </select>
                        <span className="ctl-print hidden font-semibold">{security.monitoring}</span>
                        {errors["security.monitoring"] && (
                          <span className="nocap w-full text-[11px] font-semibold text-red-700">
                            {errors["security.monitoring"]}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Row 2: Firewall protection | RDP / SSH access */}
                    <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                      <div className={CLS_LABEL}>
                        Firewall protection<span className="nocap ml-1 text-red-600">*</span>
                      </div>
                      <div
                        data-err-key="security.firewallProtection"
                        className={`${CLS_VAL} flex-wrap ${
                          errors["security.firewallProtection"] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                        }`}
                      >
                        <select
                          className={CLS_SELECT}
                          value={security.firewallProtection}
                          disabled={isSectionLocked("security")}
                          onChange={(e) => updateSecurity("firewallProtection", e.target.value)}
                        >
                          <option value="">Select</option>
                          <option>Shared Firewall</option>
                          <option>Dedicated Firewall</option>
                          <option>None</option>
                        </select>
                        <span className="ctl-print hidden font-semibold">
                          {security.firewallProtection}
                        </span>
                        {errors["security.firewallProtection"] && (
                          <span className="nocap w-full text-[11px] font-semibold text-red-700">
                            {errors["security.firewallProtection"]}
                          </span>
                        )}
                      </div>
                      <div className={CLS_LABEL}>
                        RDP / SSH access<span className="nocap ml-0.5 text-red-600">*</span>
                      </div>
                      <div
                        data-err-key="security.rdpSshAccess"
                        className={`${CLS_VAL} flex-wrap ${
                          errors["security.rdpSshAccess"] ? "bg-red-50 ring-1 ring-inset ring-red-400" : ""
                        }`}
                      >
                        <select
                          className={CLS_SELECT}
                          value={security.rdpSshAccess}
                          disabled={isSectionLocked("security")}
                          onChange={(e) => updateSecurity("rdpSshAccess", e.target.value)}
                        >
                          <option value="">Select</option>
                          <option>Enabled</option>
                          <option>Disabled</option>
                        </select>
                        <span className="ctl-print hidden font-semibold">
                          {security.rdpSshAccess}
                        </span>
                        {errors["security.rdpSshAccess"] && (
                          <span className="nocap w-full text-[11px] font-semibold text-red-700">
                            {errors["security.rdpSshAccess"]}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Row 3: Backup schedule (ABOVE Backup policy) */}
                    <div className="nocap grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                      <div className={CLS_LABEL}>Backup schedule</div>
                      <div className={`${CLS_VAL} flex-col items-stretch gap-2.5 py-2.5 md:col-span-3`}>
                        <div className="flex flex-wrap items-end gap-x-3.5 gap-y-2.5">
                          <label className="flex flex-col gap-1 text-[11px] font-bold text-[#6b6b6b]">
                            <span>Retention (days kept)</span>
                            <select
                              className={`${CLS_SELECT} h-[34px] min-w-[115px]`}
                              value={backupSchedule.retentionDays}
                              disabled={isSectionLocked("security")}
                              onChange={(e) =>
                                updateBackupSchedule({ retentionDays: Number(e.target.value) })
                              }
                            >
                              {BACKUP_RETENTION_DAYS.map((d) => (
                                <option key={d} value={d}>
                                  {d} {d === 1 ? "day" : "days"}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="flex flex-col gap-1 text-[11px] font-bold text-[#6b6b6b]">
                            <span>Copies per day</span>
                            <select
                              className={`${CLS_SELECT} h-[34px] min-w-[115px]`}
                              value={backupSchedule.copiesPerDay}
                              disabled={isSectionLocked("security")}
                              onChange={(e) =>
                                updateBackupSchedule({ copiesPerDay: Number(e.target.value) })
                              }
                            >
                              {BACKUP_COPIES_PER_DAY.map((c) => (
                                <option key={c} value={c}>
                                  {c} {c === 1 ? "copy" : "copies"}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="flex flex-col gap-1 text-[11px] font-bold text-[#6b6b6b]">
                            <span>First backup starts between</span>
                            <select
                              className={`${CLS_SELECT} h-[34px] min-w-[140px]`}
                              value={backupSchedule.startHour}
                              disabled={isSectionLocked("security")}
                              onChange={(e) =>
                                updateBackupSchedule({ startHour: Number(e.target.value) })
                              }
                            >
                              {BACKUP_START_HOURS.map((h) => (
                                <option key={h} value={h}>
                                  {formatHourWindow(h)}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="flex flex-col gap-1 text-[11px] font-bold text-[#6b6b6b]">
                            <span>Interval between copies</span>
                            <select
                              className={`${CLS_SELECT} h-[34px] min-w-[130px]`}
                              value={backupSchedule.copiesPerDay <= 1 ? 0 : backupSchedule.intervalHours}
                              disabled={isSectionLocked("security") || backupSchedule.copiesPerDay <= 1}
                              onChange={(e) =>
                                updateBackupSchedule({ intervalHours: Number(e.target.value) })
                              }
                            >
                              {backupSchedule.copiesPerDay <= 1 ? (
                                <option value={0}>Not needed</option>
                              ) : (
                                getValidBackupIntervals(backupSchedule.copiesPerDay).map((h) => (
                                  <option key={h} value={h}>
                                    Every {h} {h === 1 ? "hour" : "hours"}
                                  </option>
                                ))
                              )}
                            </select>
                          </label>
                        </div>

                        <span className="text-[11.5px] leading-snug text-[#6b6b6b]">
                          {backupSchedule.copiesPerDay > 1
                            ? `Suggestion: ${backupSchedule.copiesPerDay} copies a day fit best every ${getBestBackupInterval(
                                backupSchedule.copiesPerDay
                              )} hours. ${backupSchedule.copiesPerDay} copies × ${
                                backupSchedule.retentionDays
                              } days = ${
                                backupSchedule.copiesPerDay * backupSchedule.retentionDays
                              } restore points.`
                            : `${
                                backupSchedule.copiesPerDay * backupSchedule.retentionDays
                              } restore points are kept (${backupSchedule.retentionDays} days, 1 copy per day).`}
                        </span>
                      </div>
                    </div>

                    {/* Row 4: Backup policy (Full Width, Clean Auto-Height) */}
                    <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                      <div className={CLS_LABEL}>Backup policy</div>
                      <div className={`${CLS_VAL} items-start py-2 md:col-span-3`}>
                        <textarea
                          className={`${CLS_TEXTAREA} whitespace-pre-wrap`}
                          rows={Math.max(3, String(security.backupPolicy || "").split("\n").length)}
                          placeholder="e.g. Daily Backup, Retention: 7 days"
                          value={security.backupPolicy}
                          disabled={isSectionLocked("security")}
                          onChange={(e) => updateSecurity("backupPolicy", e.target.value)}
                        />
                      </div>
                    </div>

                    {/* Row 5: SSL / other add-ons | Service tenure + Required checkbox */}
                    <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                      <div className={CLS_LABEL}>SSL / other add-ons</div>
                      <div className={CLS_VAL}>
                        <input
                          className={CLS_INPUT}
                          value={security.sslAddons}
                          disabled={isSectionLocked("security")}
                          onChange={(e) => updateSecurity("sslAddons", e.target.value)}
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
                            ? "bg-red-50 ring-1 ring-inset ring-red-400"
                            : ""
                        }`}
                      >
                        <select
                          className={CLS_SELECT}
                          value={security.serviceTenure}
                          disabled={isSectionLocked("security")}
                          onChange={(e) => updateSecurity("serviceTenure", e.target.value)}
                        >
                          <option value="">Select</option>
                          <option>Demo</option>
                          <option>Monthly</option>
                          <option>Quarterly</option>
                          <option>Half-yearly</option>
                          <option>Yearly</option>
                        </select>
                        <span className="ctl-print hidden font-semibold">
                          {security.serviceTenure}
                        </span>
                        {!isSectionLocked("security") && (
                          <label className="nocap inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#4a4a4a]">
                            <input
                              type="checkbox"
                              className="h-3.5 w-3.5 accent-dhs-red"
                              checked={security.serviceTenureRequired !== false}
                              onChange={(e) =>
                                updateSecurity("serviceTenureRequired", e.target.checked)
                              }
                            />
                            <span>Required</span>
                          </label>
                        )}
                        {errors["security.serviceTenure"] && (
                          <span className="nocap w-full text-[11px] font-semibold text-red-700">
                            {errors["security.serviceTenure"]}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Row 6: Special notes */}
                    <div className="grid min-h-[44px] grid-cols-1 md:grid-cols-[150px_1fr_150px_1fr]">
                      <div className={CLS_LABEL}>Special notes</div>
                      <div className={`${CLS_VAL} md:col-span-3`}>
                        <textarea
                          className={CLS_TEXTAREA}
                          rows={Math.max(1, String(security.specialNotes || "").split("\n").length)}
                          value={security.specialNotes}
                          disabled={isSectionLocked("security")}
                          onChange={(e) => updateSecurity("specialNotes", e.target.value)}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Support Information */}
                <div className="overflow-hidden rounded-xl border border-dhs-border bg-white">
                  <div className="flex h-[46px] items-center gap-2.5 rounded-t-[11px] bg-dhs-dark px-3.5 text-white">
                    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2">
                        <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
                        <path d="M21 19a2 2 0 0 1-2 2h-1v-7h3zM3 19a2 2 0 0 0 2 2h1v-7H3z" />
                      </svg>
                    </span>
                    <h2 className="m-0 text-[15px] font-bold">Support information</h2>
                  </div>
                  <div className="grid grid-cols-1 divide-y divide-dhs-border py-2 md:grid-cols-3 md:divide-x md:divide-y-0">
                    <div className="px-4 py-2">
                      <div className="text-xs font-bold text-[#6b6b6b]">24×7 Support helpline</div>
                      <div className="mt-0.5 text-sm font-bold text-dhs-dark">+91 8069880300</div>
                    </div>
                    <div className="px-4 py-2">
                      <div className="text-xs font-bold text-[#6b6b6b]">Support email</div>
                      <div className="mt-0.5 text-sm font-bold text-dhs-dark">
                        helpdesk@dhscloudservices.com
                      </div>
                    </div>
                    <div className="px-4 py-2">
                      <div className="text-xs font-bold text-[#6b6b6b]">Support process</div>
                      <div className="mt-0.5 text-sm font-bold text-dhs-dark">
                        Raise a support ticket
                      </div>
                    </div>
                  </div>
                </div>

                {/* Steps to Raise a Support Ticket */}
                <div className="overflow-hidden rounded-xl border border-dhs-border bg-white">
                  <div className="flex h-[46px] items-center gap-2.5 rounded-t-[11px] bg-dhs-dark px-3.5 text-white">
                    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <path d="M14 2v6h6M8 13h8M8 17h8" />
                      </svg>
                    </span>
                    <h2 className="m-0 text-[15px] font-bold">4. Steps to raise a support ticket</h2>
                  </div>
                  <div className="grid grid-cols-1 divide-y divide-dhs-border p-2 md:grid-cols-4 md:divide-x md:divide-y-0">
                    {[
                      ["1", "Contact us", "Call or email our 24×7 Support Team."],
                      ["2", "Share details", "Note the ticket number we send you for reference."],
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
                          <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-dhs-red text-xs font-extrabold text-white">
                            {num}
                          </span>
                          <b className="text-[13px] text-dhs-dark">{title}</b>
                        </div>
                        <div className="text-xs leading-relaxed text-[#4a4a4a]">{desc}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Escalation Matrix */}
                <div className="overflow-hidden rounded-xl border border-dhs-border bg-white">
                  <div className="flex h-[46px] items-center gap-2.5 rounded-t-[11px] bg-dhs-dark px-3.5 text-white">
                    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2">
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        <path d="m9 12 2 2 4-4" />
                      </svg>
                    </span>
                    <h2 className="m-0 text-[15px] font-bold">5. Escalation matrix</h2>
                  </div>
                  <div className="overflow-x-auto">
                    <div className="min-w-[600px]">
                      <div className="grid grid-cols-[80px_1.2fr_1fr_1.4fr] bg-[#2a2a2a] px-3 py-2.5 text-xs font-bold text-white">
                        <div>Level</div>
                        <div>Name</div>
                        <div>Phone</div>
                        <div>Email</div>
                      </div>
                      {ESCALATION_MATRIX.map((row, i) => (
                        <div
                          key={row.level}
                          className={`grid grid-cols-[80px_1.2fr_1fr_1.4fr] items-center px-3 py-2.5 text-[13px] ${
                            i % 2 === 0 ? "bg-dhs-label" : "bg-white"
                          }`}
                        >
                          <div className="font-extrabold text-dhs-red">{row.level}</div>
                          <div>
                            <div className="font-medium text-dhs-dark">{row.name}</div>
                            {row.telegram && (
                              <a
                                href={row.telegram}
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
            ),
          })}

          {/* Page 4: Customer Acceptance & Password Policy */}
          {renderPage({
            key: "page-acceptance",
            pageNumber: 3 + report.vms.length,
            content: (
              <>
                <div className={sectionWrapCls("acceptance")}>
                  <div className="flex h-[46px] items-center gap-2.5 rounded-t-[11px] bg-dhs-dark px-3.5 text-white">
                    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2">
                        <circle cx="12" cy="12" r="10" />
                        <path d="m9 12 2 2 4-4" />
                      </svg>
                    </span>
                    <h2 className="m-0 text-[15px] font-bold">6. Customer acceptance</h2>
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
                      The above Virtual Machine and associated services have been delivered as per
                      the agreed configuration. The customer confirms that the delivered service
                      has been received and the access/connectivity has been checked to the extent
                      applicable at the time of delivery.
                    </div>

                    <div className="flex flex-col items-start gap-4 md:flex-row">
                      <div
                        className={`w-full flex-none md:w-[380px] ${
                          options.hideRepIfEmpty && isRepEmpty ? "dhs-rep-hide" : ""
                        }`}
                      >
                        <div className="flex h-[38px] items-center justify-center rounded-t-[10px] bg-dhs-dark text-white">
                          <h2 className="m-0 text-[13px] font-bold tracking-wide">
                            DHS REPRESENTATIVE
                          </h2>
                        </div>
                        <div className="rounded-b-[10px] border border-t-0 border-dhs-border p-3">
                          <div className="text-xs font-bold text-[#6b6b6b]">
                            DHS Representative:
                          </div>
                          <input
                            className={CLS_INPUT}
                            placeholder="Representative Name"
                            value={acceptance.representativeName}
                            disabled={isSectionLocked("acceptance")}
                            onChange={(e) => updateAcceptance("representativeName", e.target.value)}
                          />

                          <div className="mt-2.5 mb-1.5 flex items-center justify-between">
                            <span className="text-xs font-bold text-[#6b6b6b]">Signature:</span>
                            {!isSectionLocked("acceptance") && (
                              <span className="nocap flex gap-1.5">
                                <button type="button" className={CLS_SMALL_BTN} onClick={clearSig}>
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

                          <div className="h-[130px] w-full overflow-hidden rounded-lg border border-[#d9d2d0] bg-white">
                            <canvas
                              ref={sigCanvasRef}
                              width={360}
                              height={130}
                              className="block h-[130px] w-full cursor-crosshair touch-none"
                              onMouseDown={startSigDraw}
                              onMouseMove={moveSigDraw}
                              onMouseUp={endSigDraw}
                              onMouseLeave={endSigDraw}
                              onTouchStart={startSigDraw}
                              onTouchMove={moveSigDraw}
                              onTouchEnd={endSigDraw}
                            />
                          </div>

                          <div className="mt-2.5 mb-1 text-xs font-bold text-[#6b6b6b]">Date:</div>
                          <input
                            type="date"
                            className={CLS_SELECT}
                            value={acceptance.date}
                            disabled={isSectionLocked("acceptance")}
                            onChange={(e) => updateAcceptance("date", e.target.value)}
                          />
                          <span className="ctl-print hidden font-semibold">{acceptance.date}</span>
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
                          If we do not receive any concerns or discrepancies from your end within{" "}
                          <b className="text-[15px] text-[#b42318]">24 hours</b> of this email, the
                          service delivery will be considered accepted and completed.
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Password Policy Recommendation */}
                <div className="overflow-hidden rounded-xl border border-dhs-border bg-white">
                  <div className="flex h-[46px] items-center gap-2.5 rounded-t-[11px] bg-dhs-dark px-3.5 text-white">
                    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2">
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
                      To maintain strong security on your server, we recommend the following
                      password policy:
                    </b>
                    <div className="mt-2 space-y-2">
                      {PASSWORD_POLICY_ITEMS.map(([k, v]) => (
                        <div key={k} className="flex flex-col gap-0.5 leading-snug sm:flex-row sm:gap-2.5">
                          <b className="shrink-0 text-dhs-dark sm:w-[175px]">&bull; {k}</b>
                          <span>{v}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="-mt-2 text-xs italic text-[#6b6b6b]">
                  DHS Cloud is not responsible for any security breach resulting from weak or
                  improperly managed passwords.
                </div>
              </>
            ),
          })}

          {/* Page 5: Do's & Don'ts + Closing Footer */}
          {renderPage({
            key: "page-dosdonts",
            pageNumber: 4 + report.vms.length,
            content: (
              <>
                <div className="overflow-hidden rounded-xl border border-dhs-border bg-white">
                  <div className="flex h-[46px] items-center gap-2.5 rounded-t-[11px] bg-dhs-dark px-3.5 text-white">
                    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-[#3a3a3a]">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2">
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        <path d="m9 12 2 2 4-4" />
                      </svg>
                    </span>
                    <h2 className="m-0 text-[15px] font-bold">
                      8. Do&apos;s &amp; Don&apos;ts for improved server security health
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
                  Following these practices significantly reduces the risk of security incidents.
                  DHS Cloud recommends periodic security audits for all hosted VMs.
                </div>

                <div className="px-1 text-sm italic text-dhs-dark">
                  Thank you once again for trusting DHS Cloud Services. We look forward to
                  providing you with a reliable and seamless hosting experience.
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
                    <polygon points="626,140 640,140 700,0 686,0" fill="#fff" opacity="0.18" />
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
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-white hover:underline"
                    >
                      Telegram: @dhscloudsupportbot
                    </a>
                  </div>

                  <div className="relative z-10 md:ml-auto md:text-right">
                    <div className="text-xl font-bold italic">Happy Hosting!</div>
                    <div className="mt-1.5 text-[11px] tracking-[2px]">— DHS CLOUD SERVICES —</div>
                  </div>
                </div>
              </>
            ),
          })}
        </div>
      )}

      {/* === Floating Quick Scroll Nav === */}
      <div className="nocap fixed right-4 bottom-5 z-[150] flex flex-col gap-1.5">
        <button
          type="button"
          title="Scroll to top"
          className="flex h-9 w-9 items-center justify-center rounded-md border border-[#2b2d38] bg-[#16171d]/90 text-sm font-bold text-white shadow-lg transition hover:border-dhs-red hover:bg-dhs-red"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        >
          ↑
        </button>
        <button
          type="button"
          title="Scroll to bottom"
          className="flex h-9 w-9 items-center justify-center rounded-md border border-[#2b2d38] bg-[#16171d]/90 text-sm font-bold text-white shadow-lg transition hover:border-dhs-red hover:bg-dhs-red"
          onClick={() => window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" })}
        >
          ↓
        </button>
      </div>

      {/* === Share With Sales Modal (MongoDB Only) === */}
      {showShare && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-2 sm:p-4"
          onClick={() => setShowShare(false)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-dhs-red bg-dhs-dark px-4 py-3.5 text-white">
              <h3 className="m-0 text-base font-extrabold">Share With Sales Team</h3>
              <button
                type="button"
                className="flex h-7 w-7 items-center justify-center rounded bg-white/15 text-lg text-white hover:bg-dhs-red"
                onClick={() => setShowShare(false)}
              >
                ×
              </button>
            </div>

            <div className="overflow-y-auto p-4 text-[13px] text-[#2e2e2e]">
              {report.shareRevoked && (
                <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                  Current share link is REVOKED. Click &quot;Regenerate New Link&quot; to issue a
                  fresh one.
                </div>
              )}

              <div className="mb-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
                Select which sections Sales can edit. Unchecked sections and Add/Remove VM stay
                locked.
              </div>

              <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {[
                  ["customer", "1. Customer & Service Details"],
                  ["vms", "2. VM Config & Credentials"],
                  ["security", "3. Security & Backup"],
                  ["acceptance", "6. DHS Representative"],
                ].map(([key, label]) => (
                  <label
                    key={key}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${
                      editableShareSections[key]
                        ? "border-green-600 bg-green-50 text-green-900"
                        : "border-dhs-border bg-[#faf8f7]"
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="accent-dhs-red"
                      checked={Boolean(editableShareSections[key])}
                      onChange={() => toggleShareSection(key)}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>

              <label className="mb-3 flex cursor-pointer items-center gap-2 rounded-lg border border-green-600 bg-green-50 px-3 py-2 text-xs font-semibold text-green-900">
                <input
                  type="checkbox"
                  className="accent-dhs-red"
                  checked={shareLockPrefilled}
                  onChange={(e) => setShareLockPrefilled(e.target.checked)}
                />
                <span>Lock already pre-filled customer fields for Sales</span>
              </label>

              <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-dhs-dark">Link Expiry</label>
                  <select
                    className="w-full rounded-md border border-[#d9d2d0] bg-white px-2.5 py-2 text-[13px]"
                    value={shareExpiryHours}
                    onChange={(e) => setShareExpiryHours(Number(e.target.value))}
                  >
                    {EXPIRY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-dhs-dark">
                    Optional Link Password
                  </label>
                  <input
                    type="password"
                    className="w-full rounded-md border border-[#d9d2d0] bg-white px-2.5 py-2 text-[13px]"
                    placeholder="Leave blank for no password"
                    value={sharePassword}
                    onChange={(e) => setSharePassword(e.target.value)}
                  />
                </div>
              </div>

              <label className="mb-1 block text-xs font-bold text-dhs-dark">
                MongoDB Sales Share Link
              </label>
              <textarea
                className="w-full rounded-md border border-[#d9d2d0] bg-[#faf8f7] p-2.5 font-mono text-xs"
                rows={2}
                readOnly
                value={shareUrl}
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-dhs-border bg-dhs-label px-4 py-3">
              <button
                type="button"
                className="rounded border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100"
                onClick={async () => {
                  const next = { ...report, shareRevoked: true };
                  setReport(next);
                  try {
                    if (report.id) {
                      await vmApi.updateShare(report.id, { shareRevoked: true });
                      await refreshRecords();
                    }
                    notify("Share link revoked in MongoDB.", "warn");
                  } catch (err) {
                    notify(err.message, "err");
                  }
                }}
              >
                Revoke Link
              </button>
              <button
                type="button"
                className="rounded border border-[#d9d2d0] bg-white px-3 py-1.5 text-xs font-bold text-dhs-dark hover:bg-gray-50"
                onClick={() => {
                  const next = Math.random().toString(36).slice(2, 8);
                  setShareTokenSeed(next);
                  markPendingSales(next, shareExpiresAt);
                  notify("Regenerated new link token!");
                }}
              >
                Regenerate New Link
              </button>
              <button
                type="button"
                className="rounded border border-[#d9d2d0] bg-white px-3 py-1.5 text-xs font-bold text-dhs-dark hover:bg-gray-50"
                onClick={() => {
                  setShowShare(false);
                  handleToggleSalesPreview();
                }}
              >
                Test Sales View
              </button>
              <button
                type="button"
                className="rounded bg-dhs-red px-3.5 py-1.5 text-xs font-bold text-white hover:bg-dhs-redHover"
                onClick={async () => {
                  try {
                    await markPendingSales(shareTokenSeed, shareExpiresAt);
                    await navigator.clipboard.writeText(shareUrl);
                    notify("MongoDB Sales Share Link copied!");
                  } catch {
                    notify("Copy failed — select and copy manually.", "err");
                  }
                }}
              >
                Copy Share Link
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === Toast Notification === */}
      {toast && (
        <div id="dhsToast" className="nocap fixed right-5 bottom-5 z-[10000]">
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
