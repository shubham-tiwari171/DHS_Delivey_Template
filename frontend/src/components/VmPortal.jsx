import { useEffect, useMemo, useRef, useState } from "react";
import logoImg from "../assets/logo.png";
import watermarkImg from "../assets/watermark.png";
import {
  ACCOUNT_MANAGERS,
  BACKUP_PRESETS,
  CPU_OPTIONS,
  DRIVE_LETTERS,
  ESCALATION_MATRIX,
  EXPIRY_OPTIONS,
  OS_GROUPS,
  RAM_OPTIONS,
  RECORD_STATUSES,
  calcTotalStorage,
  createEmptyVm,
  createInitialReport,
} from "../constants/defaults";
import { vmApi } from "../api/vmApi";
import {
  decodePayload,
  downloadDhsFile,
  encodePayload,
  exportRecordsToCsv,
  mergeSalesPatch,
  simpleHash,
} from "../utils/storage";
import { validateReport } from "../utils/validation";
import { exportPagesToPdf, exportPagesToPng, exportPagesToZip } from "../utils/exportPdf";

const COUNTRY_PRESETS = ["India", "USA", "UK", "UAE", "Singapore", "All Countries"];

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

function generateStrongPassword(len = 20) {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const nums = "23456789";
  const syms = "@#$!%^&*";
  const all = upper + lower + nums + syms;
  const out = [
    upper[Math.floor(Math.random() * upper.length)],
    lower[Math.floor(Math.random() * lower.length)],
    nums[Math.floor(Math.random() * nums.length)],
    syms[Math.floor(Math.random() * syms.length)],
  ];
  for (let i = out.length; i < len; i++) {
    out.push(all[Math.floor(Math.random() * all.length)]);
  }
  return out.sort(() => Math.random() - 0.5).join("");
}

function getLinkState(rec) {
  if (!rec.shareToken) return "NONE";
  if (rec.shareRevoked) return "REVOKED";
  if (rec.shareExpiresAt && Date.now() > rec.shareExpiresAt) return "EXPIRED";
  return "ACTIVE";
}

export default function VmPortal() {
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

  // === Header Menu State ===
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobOpen, setMobOpen] = useState(false);
  const headerRef = useRef(null);

  // === Modal Visibility ===
  const [showDashboard, setShowDashboard] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showDecode, setShowDecode] = useState(false);
  const [returnCode, setReturnCode] = useState("");

  // === Share Modal State ===
  const [shareKeyType, setShareKeyType] = useState("full");
  const [shareOutputMode, setShareOutputMode] = useState("url");
  const [shareLockPrefilled, setShareLockPrefilled] = useState(true);
  const [shareExpiryHours, setShareExpiryHours] = useState(24);
  const [sharePassword, setSharePassword] = useState("");
  const [shareTokenSeed, setShareTokenSeed] = useState(() =>
    Math.random().toString(36).slice(2, 8)
  );

  // === Decode / Import Modal State ===
  const [decodeInput, setDecodeInput] = useState("");
  const [decodeDragOver, setDecodeDragOver] = useState(false);
  const [decodeErr, setDecodeErr] = useState("");
  const decodeFileRef = useRef(null);

  // === Password Gate State ===
  const [gatePw, setGatePw] = useState("");
  const [gateErr, setGateErr] = useState("");

  // === Dashboard Modal Filter State ===
  const [dashSearch, setDashSearch] = useState("");
  const [dashStatusFilter, setDashStatusFilter] = useState("ALL");
  const [dashLinkFilter, setDashLinkFilter] = useState("ALL");

  // === Signature Canvas Refs ===
  const sigCanvasRef = useRef(null);
  const sigDrawingRef = useRef(false);
  const sigFileRef = useRef(null);

  const skipFirstDraft = useRef(true);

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

  // Load ?share= param (MongoDB token or DHS1 code) or Admin records + draft from MongoDB
  useEffect(() => {
    const shareParam = new URLSearchParams(window.location.search).get("share");
    if (shareParam) {
      const isCompactCode = shareParam.startsWith("DHS1:") || shareParam.length > 40;
      if (isCompactCode) {
        const decoded = decodePayload(shareParam);
        if (!decoded?.report) {
          notify("Invalid or corrupted share link.", "err");
          return;
        }
        if (decoded.pwHash) {
          setGateHash(decoded.pwHash);
          setPendingShare(decoded);
        } else {
          applyShareObject(decoded);
        }
      } else {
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
      }
      return;
    }

    // Admin mode: load records and draft from MongoDB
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
      .catch(() => {
        // non-blocking
      });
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
    updateVm(vmIndex, "drives", [...vm.drives, { letter: nextLetter, size: "100", unit: "GB" }]);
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

  // === Save, Preview, Reset, Export Actions (MongoDB) ===
  const handleSave = async () => {
    if (isSalesMode) {
      if (activeShareToken && !isPreviewMode) {
        try {
          const updated = await vmApi.submitShare(activeShareToken, report);
          setReport(updated);
          notify("Details submitted directly to MongoDB!");
          return;
        } catch (err) {
          notify(`MongoDB submit failed: ${err.message}`, "err");
          return;
        }
      }
      const patch = encodePayload(
        {
          v: 1,
          kind: "RETURN",
          editableSections: salesConfig.editableSections,
          report,
          submittedAt: new Date().toISOString(),
        },
        "DHSR:"
      );
      setReturnCode(patch);
      notify("Return code generated for Admin!");
      return;
    }

    const vErrs = validateReport(report, records, { strict: false });
    setErrors(vErrs);
    if (Object.keys(vErrs).length > 0) {
      notify(Object.values(vErrs)[0], "err");
      return;
    }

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
        editableSections: report.shareSections || { customer: true },
        lockPrefilled: true,
      });
      setIsPreviewMode(true);
      notify("Previewing Sales View (locked fields highlighted).", "warn");
    }
  };

  const handleAddVm = () => {
    setReport((prev) => ({ ...prev, vms: [...prev.vms, createEmptyVm()] }));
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

  const postExportActions = async (wasPdf) => {
    if (wasPdf) {
      try {
        const saved = await vmApi.saveVm(report, "DELIVERED");
        const updatedList = await refreshRecords();
        setReport(saved);
        await vmApi.clearDraft().catch(() => {});
        setIsDirty(false);
        if (options.autoExcelOnPdf) {
          exportRecordsToCsv(updatedList);
        }
      } catch {
        // non-blocking
      }
    }
    if (options.autoResetAfterDownload) {
      setReport(createInitialReport());
      setErrors({});
      await vmApi.clearDraft().catch(() => {});
      setIsDirty(false);
    }
  };

  const runPdfExport = async (withPassword) => {
    const vErrs = validateReport(report, records, { strict: true });
    setErrors(vErrs);
    if (Object.keys(vErrs).length > 0) {
      notify(`Please fix required fields: ${Object.values(vErrs)[0]}`, "err");
      return;
    }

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
      postExportActions(true);
      notify(withPassword ? "Password-protected PDF downloaded!" : "PDF downloaded!");
    } catch (err) {
      notify(`PDF export failed: ${err.message}`, "err");
    } finally {
      setExporting(false);
    }
  };

  const runZipExport = async () => {
    setExporting(true);
    try {
      const name = (report.customer.name || "Report").replace(/[^a-zA-Z0-9_-]/g, "_");
      await exportPagesToZip(`DHS-Delivery-${name}.zip`);
      postExportActions(false);
      notify("PNG ZIP downloaded!");
    } catch (err) {
      notify(`ZIP export failed: ${err.message}`, "err");
    } finally {
      setExporting(false);
    }
  };

  const runPngExport = async () => {
    setExporting(true);
    try {
      await exportPagesToPng("DHS-Delivery-Page");
      postExportActions(false);
      notify("PNG pages downloaded!");
    } catch (err) {
      notify(`PNG export failed: ${err.message}`, "err");
    } finally {
      setExporting(false);
    }
  };

  // === Share Modal Computed Values ===
  const editableShareSections = report.shareSections || {
    customer: true,
    vms: false,
    security: false,
    acceptance: false,
  };
  const shareExpiresAt =
    shareExpiryHours > 0 ? Date.now() + shareExpiryHours * 3600 * 1000 : 0;
  const sharePayloadReport = shareKeyType === "short" ? createInitialReport() : report;
  const shareCode = showShare
    ? encodePayload(
        {
          v: 1,
          kind: "SHARE",
          keyType: shareKeyType,
          token: shareTokenSeed,
          report: sharePayloadReport,
          editableSections: editableShareSections,
          lockPrefilled: shareLockPrefilled,
          expiresAt: shareExpiresAt,
          pwHash: sharePassword.trim() ? simpleHash(sharePassword.trim()) : "",
        },
        "DHS1:"
      )
    : "";
  const shareUrl = showShare
    ? `${window.location.origin}${window.location.pathname}?share=${encodeURIComponent(
        shareTokenSeed
      )}`
    : "";
  const shareOutputText = shareOutputMode === "url" ? shareUrl : shareCode;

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

  // === Decode Modal Handlers ===
  const handleDecodeFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setDecodeInput(String(reader.result || ""));
    reader.readAsText(file);
  };

  const handleDecodeApply = () => {
    setDecodeErr("");
    const decoded = decodePayload(decodeInput);
    if (!decoded || !decoded.report) {
      setDecodeErr("Invalid DHS share/return code or .dhs file.");
      return;
    }
    if (decoded.kind === "RETURN") {
      const merged = mergeSalesPatch(report, decoded);
      setReport(merged);
      notify("Merged Sales updates into current sheet!");
    } else {
      setReport(decoded.report);
      notify("Loaded sheet from DHS code!");
    }
    setDecodeInput("");
    setShowDecode(false);
  };

  // === Dashboard Computed Values ===
  const dashTotalVms = records.reduce((acc, r) => acc + (r.vms?.length || 1), 0);
  const dashPendingCount = records.filter((r) => r.status === "PENDING_SALES").length;
  const dashCompletedCount = records.filter(
    (r) => r.status === "DELIVERED" || r.status === "SUBMITTED"
  ).length;
  const dashFiltered = records.filter((r) => {
    if (dashStatusFilter !== "ALL" && (r.status || "DRAFT") !== dashStatusFilter) return false;
    const ls = getLinkState(r);
    if (dashLinkFilter !== "ALL" && ls !== dashLinkFilter) return false;
    const q = dashSearch.trim().toLowerCase();
    if (!q) return true;
    const text = [
      r.id,
      r.customer?.name,
      r.customer?.email,
      r.customer?.ticketId,
      ...(r.vms || []).flatMap((v) => [v.hostName, v.publicIp]),
    ]
      .join(" ")
      .toLowerCase();
    return text.includes(q);
  });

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
        <span className={`dhs-sec-pill ${locked ? "lock" : "edit"} nocap`}>
          {locked ? "🔒 Locked" : "✎ Editable"}
        </span>
      );
    }
    return (
      <div className="dhs-sec-actions nocap">
        {extraBtn}
        <button type="button" className="dhs-sec-btn save" onClick={handleSave}>
          Save
        </button>
        {onResetSec && (
          <button type="button" className="dhs-sec-btn reset" onClick={onResetSec}>
            Reset
          </button>
        )}
        {showShareToggle && (
          <label
            className={`dhs-share-wrap ${report.shareSections?.[secKey] ? "checked" : ""}`}
          >
            <input
              type="checkbox"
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
  const renderPage = ({ key, isFirstPage = false, pageNumber, content }) => (
    <div key={key} className="page">
      {isFirstPage ? (
        <div className="hero-header">
          <svg
            width="800"
            height="214"
            viewBox="0 0 800 214"
            className="hero-bg-svg"
            aria-hidden="true"
          >
            <polygon points="700,0 800,0 800,96" fill="#141414" />
            <polygon points="650,0 690,0 800,110 800,150" fill="#D2462A" />
            <polygon points="610,0 628,0 800,172 800,194" fill="#141414" opacity="0.9" />
          </svg>
          <div className="hero-top-row">
            <img src={logoImg} alt="DHS Cloud Services logo" className="hero-logo" />
            <div className="hero-divider" />
            <div className="hero-tagline">
              Reliable Hosting.
              <br />
              <span>Seamless Support.</span>
            </div>
          </div>
          <div className="hero-banner">
            <span className="hero-check">
              <svg
                width="28"
                height="28"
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
            <div className="hero-banner-text">
              <div className="hero-title">SERVER DELIVERY REPORT</div>
              <div className="hero-subtitle">
                <span className="hero-line" />
                <span>Your Service is Ready!</span>
                <span className="hero-line" />
              </div>
            </div>
            <span className="hero-spacer" />
          </div>
        </div>
      ) : (
        <div className="compact-header">
          <svg
            width="800"
            height="96"
            viewBox="0 0 800 96"
            className="hero-bg-svg"
            aria-hidden="true"
          >
            <polygon points="740,0 800,0 800,60" fill="#141414" />
            <polygon points="712,0 734,0 800,66 800,92" fill="#D2462A" />
          </svg>
          <img src={logoImg} alt="DHS Cloud Services logo" className="compact-logo" />
          <div className="compact-title-wrap">
            <div className="compact-title">SERVER DELIVERY REPORT</div>
            <div className="compact-sub">
              Customer Delivery Sheet &middot; Virtual Machine (VM) Hosting Services
            </div>
          </div>
        </div>
      )}

      <div className="body">{content}</div>

      <div className="pf">
        <span>DHS CLOUD SERVICES &nbsp;|&nbsp; CUSTOMER DELIVERY SHEET &nbsp;|&nbsp; CONFIDENTIAL</span>
        <span>
          Page {pageNumber} of {totalPages}
        </span>
      </div>

      {options.showWatermark && (
        <div className="wm" style={{ opacity: options.watermarkOpacity / 100 }}>
          <img src={watermarkImg} alt="" />
        </div>
      )}
    </div>
  );

  const isRepEmpty =
    !String(acceptance.representativeName || "").trim() &&
    !acceptance.signatureDataUrl &&
    !acceptance.date;

  return (
    <div className={isSalesMode ? "dhs-sales-mode" : ""}>
      {/* === Password Gate Modal === */}
      {gateHash && pendingShare && (
        <div id="dhsGate" className="open">
          <form
            className="dhs-gate-card"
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
            <div className="dhs-modal-hd">
              <h3>Protected DHS Delivery Link</h3>
            </div>
            <div className="dhs-modal-bd">
              <p style={{ marginTop: 0 }}>
                This delivery sheet is password protected. Enter the password shared by Admin to
                open.
              </p>
              <input
                type="password"
                className="dhs-input"
                placeholder="Enter password"
                value={gatePw}
                onChange={(e) => setGatePw(e.target.value)}
                autoFocus
              />
              {gateErr && (
                <div className="dhs-callout err" style={{ marginTop: 10 }}>
                  {gateErr}
                </div>
              )}
            </div>
            <div className="dhs-modal-ft">
              <button type="submit" className="dhs-btn dhs-btn-red">
                Unlock Sheet
              </button>
            </div>
          </form>
        </div>
      )}

      {/* === Unified Header === */}
      <header
        ref={headerRef}
        id="dhsUnifiedHeader"
        className={mobOpen ? "dhs-mob-open" : ""}
      >
        <div className="dhs-hdr-row1">
          <div className="dhs-brand-dot">
            <i />
            <span>{isSalesMode ? "DHS SALES" : "DHS PORTAL"}</span>
            <span
              className="dhs-rec-badge"
              style={{
                background:
                  dbStatus === "online"
                    ? "#14532d"
                    : dbStatus === "offline"
                    ? "#7f1d1d"
                    : "#374151",
              }}
              title={`MongoDB: ${dbStatus}`}
            >
              {dbStatus === "online" ? "DB" : dbStatus === "offline" ? "DB OFF" : "DB..."}
            </span>
            {report.id && <span className="dhs-rec-badge">{report.id}</span>}
            {isDirty && <span className="dhs-dirty-dot" title="Unsaved changes" />}
          </div>

          {!isSalesMode ? (
            <div id="dhsAdminOnlyGroup" className="dhs-hdr-group">
              <button
                type="button"
                id="addvm"
                onClick={() => {
                  setMobOpen(false);
                  handleAddVm();
                }}
              >
                + VM
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobOpen(false);
                  handleSave();
                }}
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobOpen(false);
                  setShareTokenSeed(report.shareToken || Math.random().toString(36).slice(2, 8));
                  setShowShare(true);
                }}
              >
                Share
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobOpen(false);
                  setShowDecode(true);
                }}
              >
                Import
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobOpen(false);
                  setShowDashboard(true);
                }}
              >
                Dash ({records.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobOpen(false);
                  handleToggleSalesPreview();
                }}
              >
                Preview
              </button>
              <button
                type="button"
                id="rs"
                onClick={() => {
                  setMobOpen(false);
                  handleReset();
                }}
              >
                Reset
              </button>
            </div>
          ) : (
            <div id="dhsSalesOnlyGroup" className="dhs-hdr-group">
              <button
                type="button"
                className="dhs-btn-green"
                onClick={() => {
                  setMobOpen(false);
                  handleSave();
                }}
              >
                {activeShareToken && !isPreviewMode ? "Submit to MongoDB" : "Submit & Get Return Code"}
              </button>
              {isPreviewMode && (
                <button
                  type="button"
                  onClick={() => {
                    setMobOpen(false);
                    handleToggleSalesPreview();
                  }}
                >
                  Exit Preview
                </button>
              )}
            </div>
          )}

          <div className="dhs-hdr-right">
            {report.status && (
              <span className={`dhs-status-chip dhs-st-${report.status.toLowerCase()}`}>
                {report.status.replace("_", " ")}
              </span>
            )}

            <button
              type="button"
              className="dhs-mob-hdr-toggle"
              onClick={() => {
                setMenuOpen(false);
                setMobOpen((v) => !v);
              }}
            >
              {mobOpen ? "Close ✕" : "Menu ☰"}
            </button>

            {!isSalesMode && (
              <div className="dhs-pc-menu-wrap">
                <button
                  type="button"
                  className="dhs-pc-menu-btn"
                  onClick={() => {
                    setMobOpen(false);
                    setMenuOpen((v) => !v);
                  }}
                >
                  {exporting ? "Exporting..." : "Download ▾"}
                </button>

                {menuOpen && (
                  <div className="dhs-pc-menu-panel open">
                    <div className="dhs-pc-menu-sec-lbl">Export Report</div>
                    <div className="dhs-dl-list">
                      <button
                        type="button"
                        disabled={exporting}
                        onClick={() => {
                          setMenuOpen(false);
                          runPdfExport(true);
                        }}
                      >
                        PDF (Password Protected)
                      </button>
                      <button
                        type="button"
                        disabled={exporting}
                        onClick={() => {
                          setMenuOpen(false);
                          runPdfExport(false);
                        }}
                      >
                        PDF (No Password)
                      </button>
                      <button
                        type="button"
                        disabled={exporting}
                        onClick={() => {
                          setMenuOpen(false);
                          runZipExport();
                        }}
                      >
                        PNG Images in ZIP
                      </button>
                      <button
                        type="button"
                        disabled={exporting}
                        onClick={() => {
                          setMenuOpen(false);
                          runPngExport();
                        }}
                      >
                        PNG Images (Individual)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          window.print();
                        }}
                      >
                        Print / Save as PDF
                      </button>
                    </div>

                    <div className="dhs-pc-menu-div" />
                    <div className="dhs-pc-menu-sec-lbl">Workflow &amp; Display</div>

                    <label className="opt">
                      <input
                        type="checkbox"
                        checked={options.autoExcelOnPdf}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, autoExcelOnPdf: e.target.checked }))
                        }
                      />
                      Auto-export Excel CSV on PDF download
                    </label>

                    <label className="opt">
                      <input
                        type="checkbox"
                        checked={options.autoResetAfterDownload}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, autoResetAfterDownload: e.target.checked }))
                        }
                      />
                      Reset automatically after download
                    </label>

                    <label className="opt">
                      <input
                        type="checkbox"
                        checked={options.hidePasswords}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, hidePasswords: e.target.checked }))
                        }
                      />
                      Hide passwords in downloaded file
                    </label>

                    <label className="opt">
                      <input
                        type="checkbox"
                        checked={options.hideRepIfEmpty}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, hideRepIfEmpty: e.target.checked }))
                        }
                      />
                      Hide DHS Rep box if empty in export
                    </label>

                    <label className="opt">
                      <input
                        type="checkbox"
                        checked={options.showWatermark}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, showWatermark: e.target.checked }))
                        }
                      />
                      Show logo watermark
                    </label>

                    <label className="opt">
                      <span>Watermark</span>
                      <input
                        type="range"
                        min="0"
                        max="30"
                        value={options.watermarkOpacity}
                        onChange={(e) =>
                          setOptions((o) => ({ ...o, watermarkOpacity: Number(e.target.value) }))
                        }
                      />
                      <span>{options.watermarkOpacity}%</span>
                    </label>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* === Draft Recovery Banner === */}
      {draftBanner && !isSalesMode && (
        <div id="dhsDraftBanner" className="show nocap">
          <span>
            Unsaved draft found from {new Date(draftBanner.savedAt).toLocaleString()}.
          </span>
          <button
            type="button"
            className="dhs-btn dhs-btn-green dhs-btn-sm"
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
            className="dhs-btn dhs-btn-light dhs-btn-sm"
            onClick={async () => {
              await vmApi.clearDraft().catch(() => {});
              setDraftBanner(null);
            }}
          >
            Discard
          </button>
        </div>
      )}

      {/* === All A4 Report Pages === */}
      <div id="pages">
        {/* Page 1: Customer & Service Details */}
        {renderPage({
          key: "page-customer",
          isFirstPage: true,
          pageNumber: 1,
          content: (
            <>
              <div className="note intro-note">
                <p className="intro-greeting">Dear Sir/Madam,</p>
                <p>
                  Thank you for choosing <b>DHS Cloud Services</b> as your hosting partner. We are
                  pleased to inform you that your server has been successfully provisioned and is
                  ready for use as per your requirements.
                </p>
                <p style={{ marginBottom: 0 }}>
                  Please find below the service details and access credentials for your reference.
                </p>
              </div>

              <div
                className={`sec ${
                  isSalesMode
                    ? isSectionLocked("customer")
                      ? "dhs-sales-locked"
                      : "dhs-sales-editable"
                    : ""
                }`}
              >
                <div className="bar">
                  <span className="ic">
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
                  <h2>1. Customer &amp; service details</h2>
                  {renderSectionControls({
                    secKey: "customer",
                    onResetSec: () =>
                      setReport((r) => ({ ...r, customer: createInitialReport().customer })),
                  })}
                </div>

                <div className="tr">
                  <div className="lc req">Customer name</div>
                  <div
                    className={`vc w3 ${errors["customer.name"] ? "bad" : ""} ${
                      isFieldLocked("customer.name") ? "dhs-prefilled-locked" : ""
                    }`}
                    data-err={errors["customer.name"] || ""}
                  >
                    <select
                      className="ctl"
                      value={customer.title}
                      disabled={isSectionLocked("customer") || isFieldLocked("customer.title")}
                      onChange={(e) => updateCustomer("title", e.target.value)}
                    >
                      <option>Mr.</option>
                      <option>Ms.</option>
                      <option>Mrs.</option>
                    </select>
                    <span className="ctlTxt">{customer.title}</span>
                    <input
                      className="field-input bold"
                      placeholder="Customer Name"
                      value={customer.name}
                      disabled={isSectionLocked("customer") || isFieldLocked("customer.name")}
                      onChange={(e) => updateCustomer("name", e.target.value)}
                    />
                  </div>
                </div>

                <div className="tr">
                  <div className="lc">Account manager</div>
                  <div
                    className={`vc w3 col-stack ${
                      isFieldLocked("customer.accountManager") ? "dhs-prefilled-locked" : ""
                    }`}
                  >
                    <select
                      className="ctl"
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
                    <span className="ctlTxt">
                      {customer.accountManager === "Other"
                        ? customer.accountManagerOther
                        : customer.accountManager}
                    </span>
                    {customer.accountManager === "Other" && (
                      <input
                        className="field-input"
                        placeholder="Type account manager name"
                        value={customer.accountManagerOther}
                        disabled={isSectionLocked("customer")}
                        onChange={(e) => updateCustomer("accountManagerOther", e.target.value)}
                      />
                    )}
                  </div>
                </div>

                <div className="tr">
                  <div className="lc">Account manager email</div>
                  <div
                    className={`vc w3 col-stack ${
                      isFieldLocked("customer.accountManagerEmail") ? "dhs-prefilled-locked" : ""
                    }`}
                  >
                    <select
                      className="ctl"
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
                    <span className="ctlTxt">
                      {customer.accountManagerEmail === "Other"
                        ? customer.accountManagerEmailOther
                        : customer.accountManagerEmail}
                    </span>
                    {customer.accountManagerEmail === "Other" && (
                      <input
                        className="field-input"
                        placeholder="Type email address"
                        value={customer.accountManagerEmailOther}
                        disabled={isSectionLocked("customer")}
                        onChange={(e) =>
                          updateCustomer("accountManagerEmailOther", e.target.value)
                        }
                      />
                    )}
                  </div>
                </div>

                <div className="tr">
                  <div className="lc">Customer contact</div>
                  <div
                    className={`vc w3 ${
                      isFieldLocked("customer.contact") ? "dhs-prefilled-locked" : ""
                    }`}
                  >
                    <input
                      className="field-input"
                      placeholder="Customer Contact Number"
                      value={customer.contact}
                      disabled={isSectionLocked("customer") || isFieldLocked("customer.contact")}
                      onChange={(e) => updateCustomer("contact", e.target.value)}
                    />
                    {!isSectionLocked("customer") && (
                      <button
                        type="button"
                        className="sbtn nocap"
                        onClick={addExtraContact}
                        title="Add alternate contact"
                      >
                        + Contact
                      </button>
                    )}
                  </div>
                </div>

                <div className="tr">
                  <div className="lc">Customer email</div>
                  <div
                    className={`vc w3 ${errors["customer.email"] ? "bad" : ""} ${
                      isFieldLocked("customer.email") ? "dhs-prefilled-locked" : ""
                    }`}
                    data-err={errors["customer.email"] || ""}
                  >
                    <input
                      type="email"
                      className="field-input"
                      placeholder="Customer Email"
                      value={customer.email}
                      disabled={isSectionLocked("customer") || isFieldLocked("customer.email")}
                      onChange={(e) => updateCustomer("email", e.target.value)}
                    />
                  </div>
                </div>

                {extraContacts.map((ec, idx) => (
                  <div key={idx} className="tr">
                    <div className="lc">Alt contact {idx + 1}</div>
                    <div className="vc w3 extra-contact-row">
                      <input
                        className="field-input"
                        placeholder="Phone"
                        value={ec.phone}
                        disabled={isSectionLocked("customer")}
                        onChange={(e) => updateExtraContact(idx, "phone", e.target.value)}
                      />
                      <input
                        className="field-input"
                        placeholder="Email"
                        value={ec.email}
                        disabled={isSectionLocked("customer")}
                        onChange={(e) => updateExtraContact(idx, "email", e.target.value)}
                      />
                      {!isSectionLocked("customer") && (
                        <button
                          type="button"
                          className="sbtn nocap"
                          onClick={() => removeExtraContact(idx)}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  </div>
                ))}

                <div className="tr">
                  <div className="lc">Order / Reference No.</div>
                  <div
                    className={`vc ${
                      isFieldLocked("customer.orderRef") ? "dhs-prefilled-locked" : ""
                    }`}
                  >
                    <input
                      className="field-input"
                      placeholder="Order / Reference No."
                      value={customer.orderRef}
                      disabled={isSectionLocked("customer") || isFieldLocked("customer.orderRef")}
                      onChange={(e) => updateCustomer("orderRef", e.target.value)}
                    />
                  </div>
                  <div className="lc">Ticket ID</div>
                  <div
                    className={`vc ${
                      isFieldLocked("customer.ticketId") ? "dhs-prefilled-locked" : ""
                    }`}
                  >
                    <input
                      className="field-input"
                      placeholder="Ticket No."
                      value={customer.ticketId}
                      disabled={isSectionLocked("customer") || isFieldLocked("customer.ticketId")}
                      onChange={(e) => updateCustomer("ticketId", e.target.value)}
                    />
                  </div>
                </div>

                <div className="tr">
                  <div className="lc">Service type</div>
                  <div
                    className={`vc w3 ${
                      isFieldLocked("customer.serviceType") ? "dhs-prefilled-locked" : ""
                    }`}
                  >
                    <input
                      className="field-input"
                      placeholder="Service Type"
                      value={customer.serviceType}
                      disabled={
                        isSectionLocked("customer") || isFieldLocked("customer.serviceType")
                      }
                      onChange={(e) => updateCustomer("serviceType", e.target.value)}
                    />
                  </div>
                </div>

                <div className="tr">
                  <div className="lc">Date of delivery</div>
                  <div
                    className={`vc w3 ${
                      isFieldLocked("customer.deliveryDate") ? "dhs-prefilled-locked" : ""
                    }`}
                  >
                    <input
                      type="date"
                      className="ctl"
                      value={customer.deliveryDate}
                      disabled={
                        isSectionLocked("customer") || isFieldLocked("customer.deliveryDate")
                      }
                      onChange={(e) => updateCustomer("deliveryDate", e.target.value)}
                    />
                    <span className="ctlTxt">{customer.deliveryDate}</span>
                  </div>
                </div>
              </div>

              <div className="two-col-cards">
                <div className="info-card warm">
                  <div className="info-card-head">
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
                    <h2>Important notes</h2>
                  </div>
                  {[
                    "Keep your login credentials secure and do not share them with unauthorized users.",
                    "For any issue, please raise a support ticket with our 24×7 Support Team.",
                    "Ensure proper backup of your data for added security.",
                  ].map((txt) => (
                    <div key={txt} className="info-bullet">
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="#141414"
                        strokeWidth="2"
                      >
                        <circle cx="12" cy="12" r="10" />
                        <path d="m9 12 2 2 4-4" />
                      </svg>
                      <span className="note">{txt}</span>
                    </div>
                  ))}
                </div>

                <div className="info-card neutral">
                  <div className="info-card-head">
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
                    <h2>Service handover</h2>
                  </div>
                  <p className="note" style={{ margin: "12px 0 0" }}>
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
          const pubIpErr = errors[`vm.${index}.publicIp`];
          const privIpErr = errors[`vm.${index}.privateIp`];

          return renderPage({
            key: vm.id,
            pageNumber: 2 + index,
            content: (
              <>
                <div
                  className={`sec ${
                    isSalesMode ? (vmLocked ? "dhs-sales-locked" : "dhs-sales-editable") : ""
                  }`}
                >
                  <div className="bar">
                    <span className="ic">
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
                    <h2>2. VM configuration &amp; network details</h2>
                    <span className="tag vmno">VM {index + 1}</span>
                    {renderSectionControls({
                      secKey: "vms",
                      showShareToggle: index === 0,
                      onResetSec: () =>
                        setReport((r) => ({
                          ...r,
                          vms: r.vms.map((item, i) => (i === index ? createEmptyVm() : item)),
                        })),
                      extraBtn:
                        report.vms.length > 1 && !vmLocked ? (
                          <button
                            type="button"
                            className="dhs-sec-btn del"
                            onClick={() => handleRemoveVm(index)}
                          >
                            Delete
                          </button>
                        ) : null,
                    })}
                  </div>

                  <div className="tr">
                    <div className="lc req">VM / Host name</div>
                    <div className={`vc ${hostErr ? "bad" : ""}`} data-err={hostErr || ""}>
                      <input
                        className="field-input"
                        placeholder="VM / Host Name"
                        value={vm.hostName}
                        disabled={vmLocked}
                        onChange={(e) => updateVm(index, "hostName", e.target.value)}
                      />
                    </div>

                    <div className="lc">Operating system</div>
                    <div className="vc col-stack">
                      <select
                        className="ctl"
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
                      <span className="ctlTxt">{vm.os === "Other" ? vm.osOther : vm.os}</span>
                      {vm.os === "Other" && (
                        <input
                          className="field-input"
                          placeholder="OS name and version"
                          value={vm.osOther}
                          disabled={vmLocked}
                          onChange={(e) => updateVm(index, "osOther", e.target.value)}
                        />
                      )}
                    </div>
                  </div>

                  <div className="tr">
                    <div className="lc req">Public IP address</div>
                    <div className={`vc ${pubIpErr ? "bad" : ""}`} data-err={pubIpErr || ""}>
                      <input
                        className="field-input"
                        placeholder="Public IP Address"
                        value={vm.publicIp}
                        disabled={vmLocked}
                        onChange={(e) => updateVm(index, "publicIp", e.target.value)}
                      />
                    </div>
                    <div className="lc">Private IP address</div>
                    <div className={`vc ${privIpErr ? "bad" : ""}`} data-err={privIpErr || ""}>
                      <input
                        className="field-input"
                        placeholder="Private IP Address"
                        value={vm.privateIp}
                        disabled={vmLocked}
                        onChange={(e) => updateVm(index, "privateIp", e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="tr">
                    <div className="lc">CPU / vCPU</div>
                    <div className="vc col-stack">
                      <select
                        className="ctl"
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
                      <span className="ctlTxt">{vm.cpu === "Other" ? vm.cpuOther : vm.cpu}</span>
                      {vm.cpu === "Other" && (
                        <input
                          className="field-input"
                          placeholder="e.g. 3 vCPU"
                          value={vm.cpuOther}
                          disabled={vmLocked}
                          onChange={(e) => updateVm(index, "cpuOther", e.target.value)}
                        />
                      )}
                    </div>

                    <div className="lc">RAM</div>
                    <div className="vc col-stack">
                      <select
                        className="ctl"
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
                      <span className="ctlTxt">{vm.ram === "Other" ? vm.ramOther : vm.ram}</span>
                      {vm.ram === "Other" && (
                        <input
                          className="field-input"
                          placeholder="e.g. 6 GB"
                          value={vm.ramOther}
                          disabled={vmLocked}
                          onChange={(e) => updateVm(index, "ramOther", e.target.value)}
                        />
                      )}
                    </div>
                  </div>

                  <div className="tr">
                    <div className="lc">Drives</div>
                    <div className="vc w3 drives-cell">
                      <div className="drives-list">
                        {vm.drives.map((d, dIdx) => (
                          <div key={dIdx} className="drive-row">
                            <select
                              className="ctl"
                              value={d.letter}
                              disabled={vmLocked}
                              onChange={(e) => updateVmDrive(index, dIdx, "letter", e.target.value)}
                            >
                              {DRIVE_LETTERS.map((l) => (
                                <option key={l} value={l}>
                                  {l}
                                </option>
                              ))}
                            </select>
                            <input
                              className="field-input drive-size"
                              type="number"
                              min="1"
                              placeholder="Size"
                              value={d.size}
                              disabled={vmLocked}
                              onChange={(e) => updateVmDrive(index, dIdx, "size", e.target.value)}
                            />
                            <select
                              className="ctl"
                              value={d.unit}
                              disabled={vmLocked}
                              onChange={(e) => updateVmDrive(index, dIdx, "unit", e.target.value)}
                            >
                              <option>GB</option>
                              <option>TB</option>
                            </select>
                            <span className="ctlTxt">
                              {d.letter} {d.size} {d.unit}
                            </span>
                            {vm.drives.length > 1 && !vmLocked && (
                              <button
                                type="button"
                                className="sbtn nocap"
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
                          className="sbtn nocap"
                          onClick={() => addVmDrive(index)}
                        >
                          + Add Drive
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="tr">
                    <div className="lc">Storage</div>
                    <div className="vc">
                      <span className="readonly-val">
                        {totalStorage || "Auto-calculated from Drives"}
                      </span>
                    </div>
                    <div className="lc">Customer ID</div>
                    <div className="vc">
                      <input
                        className="field-input"
                        placeholder="Customer Code"
                        value={vm.customerId}
                        disabled={vmLocked}
                        onChange={(e) => updateVm(index, "customerId", e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="tr">
                    <div className="lc">Firewall ports / access</div>
                    <div className="vc w3">
                      <textarea
                        className="field-textarea"
                        rows={4}
                        value={vm.firewallPorts}
                        disabled={vmLocked}
                        onChange={(e) => updateVm(index, "firewallPorts", e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="tr">
                    <div className="lc">Countries allowed</div>
                    <div className="vc w3 col-stack">
                      <div className="flex w-full items-center gap-2">
                        <input
                          className="field-input"
                          placeholder="Countries allowed"
                          value={vm.countriesAllowed}
                          disabled={vmLocked}
                          onChange={(e) => updateVm(index, "countriesAllowed", e.target.value)}
                        />
                        {!vmLocked && (
                          <select
                            className="ctl nocap"
                            value=""
                            onChange={(e) => addCountryPreset(index, e.target.value)}
                          >
                            <option value="">+ Add country</option>
                            {COUNTRY_PRESETS.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div
                  className={`sec ${
                    isSalesMode ? (vmLocked ? "dhs-sales-locked" : "dhs-sales-editable") : ""
                  }`}
                >
                  <div className="bar">
                    <span className="ic">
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
                    <h2>Access credentials</h2>
                  </div>

                  <div className="tr">
                    <div className="lc">Username</div>
                    <div className="vc">
                      <input
                        className="field-input"
                        placeholder="Username"
                        value={vm.username}
                        disabled={vmLocked}
                        onChange={(e) => updateVm(index, "username", e.target.value)}
                      />
                    </div>
                    <div className="lc">Password</div>
                    <div className="vc">
                      <input
                        className="field-input"
                        placeholder="Password"
                        value={options.hidePasswords ? "••••••••••••" : vm.password}
                        disabled={vmLocked || options.hidePasswords}
                        onChange={(e) => updateVm(index, "password", e.target.value)}
                      />
                      {!vmLocked && !options.hidePasswords && (
                        <button
                          type="button"
                          className="sbtn nocap shrink-0"
                          title="Generate 20-char strong password"
                          onClick={() => updateVm(index, "password", generateStrongPassword(20))}
                        >
                          Gen
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="tr">
                    <div className="lc">Remote access</div>
                    <div className="vc">
                      <select
                        className="ctl"
                        value={vm.remoteAccess}
                        disabled={vmLocked}
                        onChange={(e) => updateVm(index, "remoteAccess", e.target.value)}
                      >
                        <option value="">Select</option>
                        <option>RDP</option>
                        <option>SSH</option>
                        <option>RDP and SSH</option>
                      </select>
                      <span className="ctlTxt">{vm.remoteAccess}</span>
                    </div>
                    <div className="lc">RDP port</div>
                    <div className="vc">
                      <input
                        className="field-input"
                        placeholder="18526"
                        value={vm.rdpPort}
                        disabled={vmLocked}
                        onChange={(e) => updateVm(index, "rdpPort", e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="tr">
                    <div className="lc">Control panel</div>
                    <div className="vc">
                      <input
                        className="field-input"
                        placeholder="Panel name / N/A"
                        value={vm.controlPanel}
                        disabled={vmLocked}
                        onChange={(e) => updateVm(index, "controlPanel", e.target.value)}
                      />
                    </div>
                    <div className="lc">SQL user</div>
                    <div className="vc">
                      <input
                        className="field-input"
                        placeholder="SQL User / N/A"
                        value={vm.sqlUser}
                        disabled={vmLocked}
                        onChange={(e) => updateVm(index, "sqlUser", e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="tr">
                    <div className="lc">SQL password</div>
                    <div className="vc">
                      <input
                        className="field-input"
                        placeholder="SQL Password / N/A"
                        value={
                          options.hidePasswords && vm.sqlPassword !== "N/A"
                            ? "••••••••"
                            : vm.sqlPassword
                        }
                        disabled={vmLocked || options.hidePasswords}
                        onChange={(e) => updateVm(index, "sqlPassword", e.target.value)}
                      />
                    </div>
                    <div className="lc">Server status</div>
                    <div className="vc">
                      <span className="pill">&#10003; Ready</span>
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
              <div
                className={`sec ${
                  isSalesMode
                    ? isSectionLocked("security")
                      ? "dhs-sales-locked"
                      : "dhs-sales-editable"
                    : ""
                }`}
              >
                <div className="bar">
                  <span className="ic">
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
                  <h2>3. Security, backup &amp; support</h2>
                  {renderSectionControls({
                    secKey: "security",
                    onResetSec: () =>
                      setReport((r) => ({ ...r, security: createInitialReport().security })),
                  })}
                </div>

                <div className="tr">
                  <div className="lc">Antivirus / Security</div>
                  <div className="vc">
                    <select
                      className="ctl"
                      value={security.antivirus}
                      disabled={isSectionLocked("security")}
                      onChange={(e) => updateSecurity("antivirus", e.target.value)}
                    >
                      <option value="">Select</option>
                      <option>Yes</option>
                      <option>No</option>
                    </select>
                    <span className="ctlTxt">{security.antivirus}</span>
                  </div>
                  <div className="lc">Monitoring</div>
                  <div className="vc">
                    <select
                      className="ctl"
                      value={security.monitoring}
                      disabled={isSectionLocked("security")}
                      onChange={(e) => updateSecurity("monitoring", e.target.value)}
                    >
                      <option value="">Select</option>
                      <option>Enabled</option>
                      <option>Disabled</option>
                    </select>
                    <span className="ctlTxt">{security.monitoring}</span>
                  </div>
                </div>

                <div className="tr">
                  <div className="lc">Backup policy</div>
                  <div className="vc col-stack">
                    <select
                      className="ctl nocap"
                      value=""
                      disabled={isSectionLocked("security")}
                      onChange={(e) => {
                        if (e.target.value) updateSecurity("backupPolicy", e.target.value);
                      }}
                    >
                      <option value="">Quick preset...</option>
                      {BACKUP_PRESETS.map((p) => (
                        <option key={p} value={p}>
                          {p.replace("\n", " — ")}
                        </option>
                      ))}
                    </select>
                    <textarea
                      className="field-textarea"
                      rows={2}
                      value={security.backupPolicy}
                      disabled={isSectionLocked("security")}
                      onChange={(e) => updateSecurity("backupPolicy", e.target.value)}
                    />
                  </div>
                  <div className="lc">Firewall protection</div>
                  <div className="vc">
                    <select
                      className="ctl"
                      value={security.firewallProtection}
                      disabled={isSectionLocked("security")}
                      onChange={(e) => updateSecurity("firewallProtection", e.target.value)}
                    >
                      <option value="">Select</option>
                      <option>Shared Firewall</option>
                      <option>Dedicated Firewall</option>
                      <option>None</option>
                    </select>
                    <span className="ctlTxt">{security.firewallProtection}</span>
                  </div>
                </div>

                <div className="tr">
                  <div className="lc">RDP / SSH access</div>
                  <div className="vc">
                    <select
                      className="ctl"
                      value={security.rdpSshAccess}
                      disabled={isSectionLocked("security")}
                      onChange={(e) => updateSecurity("rdpSshAccess", e.target.value)}
                    >
                      <option value="">Select</option>
                      <option>Enabled</option>
                      <option>Disabled</option>
                    </select>
                    <span className="ctlTxt">{security.rdpSshAccess}</span>
                  </div>
                  <div className="lc">SSL / other add-ons</div>
                  <div className="vc">
                    <input
                      className="field-input"
                      value={security.sslAddons}
                      disabled={isSectionLocked("security")}
                      onChange={(e) => updateSecurity("sslAddons", e.target.value)}
                    />
                  </div>
                </div>

                <div className="tr">
                  <div className="lc">Special notes</div>
                  <div className="vc w3">
                    <textarea
                      className="field-textarea"
                      rows={2}
                      value={security.specialNotes}
                      disabled={isSectionLocked("security")}
                      onChange={(e) => updateSecurity("specialNotes", e.target.value)}
                    />
                  </div>
                </div>

                <div className="tr">
                  <div className="lc">Service tenure</div>
                  <div className="vc w3">
                    <select
                      className="ctl"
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
                    <span className="ctlTxt">{security.serviceTenure}</span>
                  </div>
                </div>
              </div>

              <div className="sec">
                <div className="bar">
                  <span className="ic">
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
                  <h2>Support information</h2>
                </div>
                <div className="support-strip">
                  <div>
                    <div className="small bold">24×7 Support helpline</div>
                    <div className="support-val">+91 8069880300</div>
                  </div>
                  <div>
                    <div className="small bold">Support email</div>
                    <div className="support-val">helpdesk@dhscloudservices.com</div>
                  </div>
                  <div>
                    <div className="small bold">Support process</div>
                    <div className="support-val">Raise a support ticket</div>
                  </div>
                </div>
              </div>

              <div className="sec">
                <div className="bar">
                  <span className="ic">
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
                  <h2>4. Steps to raise a support ticket</h2>
                </div>
                <div className="steps-grid">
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
                    <div key={num} className="step-col">
                      <div className="step-head">
                        <span className="step-num">{num}</span>
                        <b>{title}</b>
                      </div>
                      <div className="note small-note">{desc}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="sec esc-sec">
                <div className="bar">
                  <span className="ic">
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
                  <h2>5. Escalation matrix</h2>
                </div>
                <div className="esc-table">
                  <div className="esc-row esc-head">
                    <div>Level</div>
                    <div>Name</div>
                    <div>Phone</div>
                    <div>Email</div>
                  </div>
                  {ESCALATION_MATRIX.map((row, i) => (
                    <div key={row.level} className={`esc-row ${i % 2 === 0 ? "alt" : ""}`}>
                      <div>
                        <b style={{ color: "#d2462a" }}>{row.level}</b>
                      </div>
                      <div>
                        {row.name}
                        {row.telegram && (
                          <div>
                            <a
                              href={row.telegram}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="tg-link"
                            >
                              Telegram
                            </a>
                          </div>
                        )}
                      </div>
                      <div>{row.phone}</div>
                      <div>{row.email}</div>
                    </div>
                  ))}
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
              <div
                className={`sec ${
                  isSalesMode
                    ? isSectionLocked("acceptance")
                      ? "dhs-sales-locked"
                      : "dhs-sales-editable"
                    : ""
                }`}
              >
                <div className="bar">
                  <span className="ic">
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
                  <h2>6. Customer acceptance</h2>
                  {renderSectionControls({
                    secKey: "acceptance",
                    onResetSec: () =>
                      setReport((r) => ({
                        ...r,
                        acceptance: createInitialReport().acceptance,
                      })),
                  })}
                </div>

                <div className="accept-body">
                  <div className="accept-quote">
                    The above Virtual Machine and associated services have been delivered as per the
                    agreed configuration. The customer confirms that the delivered service has been
                    received and the access/connectivity has been checked to the extent applicable
                    at the time of delivery.
                  </div>

                  <div className="accept-row">
                    <div
                      className={`dhs-rep-section ${
                        options.hideRepIfEmpty && isRepEmpty ? "dhs-rep-hide" : ""
                      }`}
                    >
                      <div className="bar rep-bar">
                        <h2>DHS REPRESENTATIVE</h2>
                      </div>
                      <div className="rep-box">
                        <div className="small bold">DHS Representative:</div>
                        <input
                          className="field-input"
                          placeholder="Representative Name"
                          value={acceptance.representativeName}
                          disabled={isSectionLocked("acceptance")}
                          onChange={(e) => updateAcceptance("representativeName", e.target.value)}
                        />

                        <div className="sig-head">
                          <span className="small bold">Signature:</span>
                          {!isSectionLocked("acceptance") && (
                            <span className="nocap sig-btns">
                              <button type="button" className="sbtn" onClick={clearSig}>
                                Clear
                              </button>
                              <button
                                type="button"
                                className="sbtn"
                                onClick={() => sigFileRef.current?.click()}
                              >
                                Upload image
                              </button>
                              <input
                                ref={sigFileRef}
                                type="file"
                                accept="image/*"
                                style={{ display: "none" }}
                                onChange={handleSigUpload}
                              />
                            </span>
                          )}
                        </div>

                        <div id="sigbox">
                          <canvas
                            ref={sigCanvasRef}
                            id="sig"
                            width={360}
                            height={130}
                            onMouseDown={startSigDraw}
                            onMouseMove={moveSigDraw}
                            onMouseUp={endSigDraw}
                            onMouseLeave={endSigDraw}
                            onTouchStart={startSigDraw}
                            onTouchMove={moveSigDraw}
                            onTouchEnd={endSigDraw}
                          />
                        </div>

                        <div className="small bold" style={{ marginTop: 10 }}>
                          Date:
                        </div>
                        <input
                          type="date"
                          className="ctl"
                          value={acceptance.date}
                          disabled={isSectionLocked("acceptance")}
                          onChange={(e) => updateAcceptance("date", e.target.value)}
                        />
                        <span className="ctlTxt">{acceptance.date}</span>
                      </div>
                    </div>

                    <div className="alert-24h">
                      <svg
                        width="32"
                        height="32"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="#B42318"
                        strokeWidth="1.8"
                      >
                        <circle cx="12" cy="12" r="10" />
                        <path d="M12 6v6l4 2" />
                      </svg>
                      <div className="alert-div" />
                      <div>
                        <b style={{ color: "#b42318", fontSize: 14 }}>Important note</b>
                        <br />
                        If we do not receive any concerns or discrepancies from your end within{" "}
                        <b style={{ color: "#b42318", fontSize: 15 }}>24 hours</b> of this email,
                        the service delivery will be considered accepted and completed.
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="sec">
                <div className="bar">
                  <span className="ic">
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
                  <h2>7. Password policy recommendation</h2>
                </div>
                <div className="policy-box">
                  <b>
                    To maintain strong security on your server, we recommend the following password
                    policy:
                  </b>
                  {[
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
                  ].map(([k, v]) => (
                    <div key={k} className="policy-row">
                      <b>&bull; {k}</b>
                      <span>{v}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="small italic-note">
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
              <div className="sec">
                <div className="bar">
                  <span className="ic">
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
                  <h2>8. Do&apos;s &amp; Don&apos;ts for improved server security health</h2>
                </div>

                <div className="dos-donts-grid">
                  <div className="dos-card">
                    <b className="dd-title">&#10003; DO&apos;S</b>
                    {DOS_LIST.map((item) => (
                      <div key={item} className="dd-item">
                        <span>&bull;</span>
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>

                  <div className="donts-card">
                    <b className="dd-title">&#10007; DON&apos;TS</b>
                    {DONTS_LIST.map((item) => (
                      <div key={item} className="dd-item">
                        <span>&bull;</span>
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="small italic-note">
                Following these practices significantly reduces the risk of security incidents. DHS
                Cloud recommends periodic security audits for all hosted VMs.
              </div>

              <div className="closing-thanks">
                Thank you once again for trusting DHS Cloud Services. We look forward to providing
                you with a reliable and seamless hosting experience.
              </div>

              <div className="dark-footer-card">
                <svg
                  width="752"
                  height="140"
                  viewBox="0 0 752 140"
                  className="hero-bg-svg"
                  aria-hidden="true"
                >
                  <polygon points="640,140 700,0 752,0 752,140" fill="#D2462A" />
                  <polygon points="626,140 640,140 700,0 686,0" fill="#fff" opacity="0.18" />
                </svg>

                <div className="df-col">
                  <span style={{ color: "#bdbdbd" }}>Best Regards,</span>
                  <br />
                  <b style={{ fontSize: 20 }}>DHS Cloud Services</b>
                </div>

                <div className="df-sep" />

                <div className="df-contact">
                  <span>helpdesk@dhscloudservices.com</span>
                  <span>+91 8069880300</span>
                  <a
                    href="https://web.telegram.org/k/#@dhscloudsupportbot"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Telegram: @dhscloudsupportbot
                  </a>
                </div>

                <div className="df-right">
                  <div className="df-happy">Happy Hosting!</div>
                  <div className="df-sub">— DHS CLOUD SERVICES —</div>
                </div>
              </div>
            </>
          ),
        })}
      </div>

      {/* === Floating Quick Scroll Nav === */}
      <div className="dhs-float-nav nocap">
        <button
          type="button"
          title="Scroll to top"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        >
          ↑
        </button>
        <button
          type="button"
          title="Scroll to bottom"
          onClick={() =>
            window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" })
          }
        >
          ↓
        </button>
      </div>

      {/* === Dashboard Modal === */}
      {showDashboard && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-2 sm:p-4"
          onClick={() => setShowDashboard(false)}
        >
          <div
            className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b-[3px] border-dhs-red bg-dhs-dark px-4 py-3.5 text-white">
              <h3 className="m-0 text-base font-extrabold">
                DHS Delivery Dashboard ({records.length} Records)
              </h3>
              <button
                type="button"
                className="flex h-7 w-7 items-center justify-center rounded bg-white/15 text-lg text-white hover:bg-dhs-red"
                onClick={() => setShowDashboard(false)}
              >
                ×
              </button>
            </div>

            <div className="overflow-y-auto p-3 sm:p-4">
              <div className="mb-4 grid grid-cols-2 gap-2.5 md:grid-cols-4">
                <div className="rounded-lg border border-dhs-border bg-dhs-label px-3.5 py-2.5">
                  <div className="text-2xl font-extrabold text-dhs-dark">{records.length}</div>
                  <div className="text-[11px] font-bold uppercase text-[#6b6b6b]">Total Sheets</div>
                </div>
                <div className="rounded-lg border border-dhs-border bg-dhs-label px-3.5 py-2.5">
                  <div className="text-2xl font-extrabold text-dhs-dark">{dashTotalVms}</div>
                  <div className="text-[11px] font-bold uppercase text-[#6b6b6b]">Total VMs</div>
                </div>
                <div className="rounded-lg border border-dhs-border bg-dhs-label px-3.5 py-2.5">
                  <div className="text-2xl font-extrabold text-dhs-dark">{dashPendingCount}</div>
                  <div className="text-[11px] font-bold uppercase text-[#6b6b6b]">
                    Pending Sales
                  </div>
                </div>
                <div className="rounded-lg border border-dhs-border bg-dhs-label px-3.5 py-2.5">
                  <div className="text-2xl font-extrabold text-dhs-dark">{dashCompletedCount}</div>
                  <div className="text-[11px] font-bold uppercase text-[#6b6b6b]">
                    Submitted / Delivered
                  </div>
                </div>
              </div>

              <div className="mb-3 flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
                <input
                  className="w-full rounded-md border border-[#d9d2d0] px-3 py-1.5 text-[13px] md:max-w-xs"
                  placeholder="Search ID, Customer, Ticket, Host, IP..."
                  value={dashSearch}
                  onChange={(e) => setDashSearch(e.target.value)}
                />
                <select
                  className="w-full rounded-md border border-[#d9d2d0] bg-white px-2.5 py-1.5 text-[13px] md:w-40"
                  value={dashStatusFilter}
                  onChange={(e) => setDashStatusFilter(e.target.value)}
                >
                  <option value="ALL">All Statuses</option>
                  {RECORD_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <select
                  className="w-full rounded-md border border-[#d9d2d0] bg-white px-2.5 py-1.5 text-[13px] md:w-36"
                  value={dashLinkFilter}
                  onChange={(e) => setDashLinkFilter(e.target.value)}
                >
                  <option value="ALL">All Links</option>
                  <option value="ACTIVE">Active Link</option>
                  <option value="REVOKED">Revoked</option>
                  <option value="EXPIRED">Expired</option>
                  <option value="NONE">No Link</option>
                </select>

                <div className="flex flex-wrap gap-2 md:ml-auto">
                  <button
                    type="button"
                    className="rounded border border-[#d9d2d0] bg-white px-3 py-1.5 text-xs font-bold text-dhs-dark hover:bg-gray-50"
                    onClick={async () => {
                      try {
                        await refreshRecords();
                        notify("Refreshed from MongoDB.");
                      } catch (err) {
                        notify(err.message, "err");
                      }
                    }}
                  >
                    Refresh
                  </button>
                  <button
                    type="button"
                    className="rounded bg-green-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-green-700 disabled:opacity-50"
                    disabled={records.length === 0}
                    onClick={() => exportRecordsToCsv(records)}
                  >
                    Export Excel / CSV
                  </button>
                  <button
                    type="button"
                    className="rounded border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-50"
                    disabled={records.length === 0}
                    onClick={handleDeleteAll}
                  >
                    Delete All
                  </button>
                </div>
              </div>

              {dashFiltered.length === 0 ? (
                <div className="rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-900">
                  No matching records found.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-dhs-border">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="bg-[#242424] text-white">
                        <th className="whitespace-nowrap px-3 py-2.5 font-bold">Record ID</th>
                        <th className="whitespace-nowrap px-3 py-2.5 font-bold">Status</th>
                        <th className="whitespace-nowrap px-3 py-2.5 font-bold">Customer</th>
                        <th className="whitespace-nowrap px-3 py-2.5 font-bold">VM / Public IP</th>
                        <th className="whitespace-nowrap px-3 py-2.5 font-bold">Share Link</th>
                        <th className="whitespace-nowrap px-3 py-2.5 font-bold">Updated</th>
                        <th className="whitespace-nowrap px-3 py-2.5 font-bold">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dashFiltered.map((rec) => {
                        const ls = getLinkState(rec);
                        return (
                          <tr
                            key={rec.id}
                            className={`border-t border-[#eee7e5] ${
                              rec.id === report.id ? "bg-[#fff5f3]" : "bg-white"
                            }`}
                          >
                            <td className="px-3 py-2.5 font-bold">{rec.id}</td>
                            <td className="px-3 py-2.5">
                              <select
                                className="rounded border border-dhs-border bg-white px-2 py-1 text-xs font-semibold"
                                value={rec.status || "DRAFT"}
                                onChange={async (e) => {
                                  const nextStatus = e.target.value;
                                  try {
                                    await vmApi.updateStatus(rec.id, nextStatus);
                                    await refreshRecords();
                                    if (report.id === rec.id)
                                      setReport((r) => ({ ...r, status: nextStatus }));
                                    notify(`Status updated to ${nextStatus}`);
                                  } catch (err) {
                                    notify(err.message, "err");
                                  }
                                }}
                              >
                                {RECORD_STATUSES.map((s) => (
                                  <option key={s.value} value={s.value}>
                                    {s.label}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="font-semibold">{rec.customer?.name || "—"}</div>
                              <div className="text-[11px] text-[#6b6b6b]">
                                {rec.customer?.email || ""}
                              </div>
                            </td>
                            <td className="px-3 py-2.5">
                              <div>{rec.vms?.[0]?.hostName || "—"}</div>
                              <code className="inline-block rounded bg-[#f6f1f0] px-1.5 py-0.5 font-mono text-[11px] font-bold">
                                {rec.vms?.[0]?.publicIp || "No IP"}
                              </code>
                              {(rec.vms?.length || 1) > 1 && (
                                <span className="ml-1 rounded bg-gray-200 px-1.5 py-0.5 text-[10px] font-bold">
                                  +{rec.vms.length - 1} VM
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              <span
                                className={`inline-block rounded px-2 py-0.5 text-[10px] font-extrabold ${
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
                            <td className="whitespace-nowrap px-3 py-2.5 text-[11px] text-[#6b6b6b]">
                              {rec.updatedAt ? new Date(rec.updatedAt).toLocaleString() : "—"}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5">
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  className="rounded bg-[#242424] px-2 py-1 text-[11px] font-bold text-white hover:bg-black"
                                  onClick={() => {
                                    setReport(rec);
                                    setErrors({});
                                    setIsDirty(false);
                                    setShowDashboard(false);
                                    notify(`Loaded record ${rec.id}`);
                                  }}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  className="rounded border border-[#d9d2d0] bg-white px-2 py-1 text-[11px] font-bold text-dhs-dark hover:bg-gray-50"
                                  onClick={() => copyDashboardRecordLink(rec)}
                                >
                                  Copy
                                </button>
                                {ls === "ACTIVE" && (
                                  <button
                                    type="button"
                                    className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                                    onClick={async () => {
                                      try {
                                        await vmApi.updateShare(rec.id, { shareRevoked: true });
                                        await refreshRecords();
                                        if (report.id === rec.id)
                                          setReport((r) => ({ ...r, shareRevoked: true }));
                                        notify(`Revoked link for ${rec.id}`, "warn");
                                      } catch (err) {
                                        notify(err.message, "err");
                                      }
                                    }}
                                  >
                                    Revoke
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="rounded border border-red-300 bg-red-50 px-2 py-1 text-[11px] font-bold text-red-700 hover:bg-red-100"
                                  onClick={async () => {
                                    try {
                                      await vmApi.deleteVm(rec.id);
                                      await refreshRecords();
                                      notify(`Deleted ${rec.id} from MongoDB`, "warn");
                                    } catch (err) {
                                      notify(err.message, "err");
                                    }
                                  }}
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
        </div>
      )}

      {/* === Share With Sales Modal === */}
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

              <div className="mb-2 flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded bg-[#f1edec] p-0.5">
                  <button
                    type="button"
                    className={`rounded px-3 py-1.5 text-xs font-bold ${
                      shareKeyType === "full" ? "bg-dhs-dark text-white" : "text-[#4a4a4a]"
                    }`}
                    onClick={() => setShareKeyType("full")}
                  >
                    Full Key (With filled data)
                  </button>
                  <button
                    type="button"
                    className={`rounded px-3 py-1.5 text-xs font-bold ${
                      shareKeyType === "short" ? "bg-dhs-dark text-white" : "text-[#4a4a4a]"
                    }`}
                    onClick={() => setShareKeyType("short")}
                  >
                    Short Key (Blank form)
                  </button>
                </div>

                <div className="inline-flex rounded bg-[#f1edec] p-0.5">
                  <button
                    type="button"
                    className={`rounded px-2.5 py-1.5 text-xs font-bold ${
                      shareOutputMode === "url" ? "bg-dhs-dark text-white" : "text-[#4a4a4a]"
                    }`}
                    onClick={() => setShareOutputMode("url")}
                  >
                    URL
                  </button>
                  <button
                    type="button"
                    className={`rounded px-2.5 py-1.5 text-xs font-bold ${
                      shareOutputMode === "code" ? "bg-dhs-dark text-white" : "text-[#4a4a4a]"
                    }`}
                    onClick={() => setShareOutputMode("code")}
                  >
                    Key Code
                  </button>
                </div>
              </div>

              <textarea
                className="w-full rounded-md border border-[#d9d2d0] bg-[#faf8f7] p-2.5 font-mono text-xs"
                rows={3}
                readOnly
                value={shareOutputText}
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
                className="rounded border border-[#d9d2d0] bg-white px-3 py-1.5 text-xs font-bold text-dhs-dark hover:bg-gray-50"
                onClick={() => {
                  markPendingSales(shareTokenSeed, shareExpiresAt);
                  const name = (report.customer?.name || report.id || "DHS-Share").replace(
                    /[^a-zA-Z0-9_-]/g,
                    "_"
                  );
                  downloadDhsFile(shareCode, `${name}.dhs`);
                  notify("Downloaded .dhs file!");
                }}
              >
                Download .dhs File
              </button>
              <button
                type="button"
                className="rounded bg-dhs-red px-3.5 py-1.5 text-xs font-bold text-white hover:bg-dhs-redHover"
                onClick={async () => {
                  try {
                    await markPendingSales(shareTokenSeed, shareExpiresAt);
                    await navigator.clipboard.writeText(shareOutputText);
                    notify(
                      shareOutputMode === "url"
                        ? "MongoDB Sales Share URL copied!"
                        : "Share Key copied!"
                    );
                  } catch {
                    notify("Copy failed — select and copy manually.", "err");
                  }
                }}
              >
                {shareOutputMode === "url" ? "Copy Link" : "Copy Key"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === Import / Decode Modal === */}
      {showDecode && (
        <div
          className="dhs-modal-backdrop open"
          onClick={() => setShowDecode(false)}
        >
          <div className="dhs-modal" onClick={(e) => e.stopPropagation()}>
            <div className="dhs-modal-hd">
              <h3>Import / Merge DHS Code or .dhs File</h3>
              <button
                type="button"
                className="dhs-modal-x"
                onClick={() => setShowDecode(false)}
              >
                ×
              </button>
            </div>

            <div className="dhs-modal-bd">
              <div className="dhs-callout info">
                Paste a <b>Sales Return Code</b> (merges Sales edits into your current sheet) or a{" "}
                <b>Share URL / .dhs file</b>.
              </div>

              <div
                className={`dhs-dropzone ${decodeDragOver ? "over" : ""}`}
                onClick={() => decodeFileRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDecodeDragOver(true);
                }}
                onDragLeave={() => setDecodeDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDecodeDragOver(false);
                  handleDecodeFile(e.dataTransfer.files?.[0]);
                }}
              >
                Drop a <b>.dhs</b> file here, or click to browse
                <input
                  ref={decodeFileRef}
                  type="file"
                  accept=".dhs,.txt"
                  style={{ display: "none" }}
                  onChange={(e) => handleDecodeFile(e.target.files?.[0])}
                />
              </div>

              <div className="dhs-field">
                <label>Paste Share URL, Compact Code, or Return Code</label>
                <textarea
                  className="dhs-textarea"
                  rows={4}
                  placeholder="Paste DHS1:... or DHSR:... or full ?share=... URL"
                  value={decodeInput}
                  onChange={(e) => setDecodeInput(e.target.value)}
                />
              </div>

              {decodeErr && <div className="dhs-callout err">{decodeErr}</div>}
            </div>

            <div className="dhs-modal-ft">
              <button
                type="button"
                className="dhs-btn dhs-btn-light"
                onClick={() => setShowDecode(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="dhs-btn dhs-btn-green"
                onClick={handleDecodeApply}
              >
                Decode &amp; Apply
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === Sales Return Code Modal === */}
      {returnCode && (
        <div
          className="dhs-modal-backdrop open"
          onClick={() => setReturnCode("")}
        >
          <div className="dhs-modal" onClick={(e) => e.stopPropagation()}>
            <div className="dhs-modal-hd">
              <h3>Sales Submission Ready</h3>
              <button
                type="button"
                className="dhs-modal-x"
                onClick={() => setReturnCode("")}
              >
                ×
              </button>
            </div>

            <div className="dhs-modal-bd">
              <div className="dhs-callout ok">
                Send this <b>Return Code</b> (or download the <b>.dhs</b> file) back to Admin. Admin
                clicks <b>Import</b> to merge your updates directly into the delivery sheet.
              </div>
              <textarea className="dhs-textarea" rows={5} readOnly value={returnCode} />
            </div>

            <div className="dhs-modal-ft">
              <button
                type="button"
                className="dhs-btn dhs-btn-light"
                onClick={() => {
                  const clean = (report.customer?.name || "Sales-Return").replace(
                    /[^a-zA-Z0-9_-]/g,
                    "_"
                  );
                  downloadDhsFile(returnCode, `${clean}-return.dhs`);
                  notify("Downloaded return .dhs file!");
                }}
              >
                Download .dhs File
              </button>
              <button
                type="button"
                className="dhs-btn dhs-btn-green"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(returnCode);
                    notify("Return code copied! Send this back to Admin.");
                  } catch {
                    notify("Copy failed — select and copy manually.", "err");
                  }
                }}
              >
                Copy Return Code
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === Toast Notification === */}
      {toast && (
        <div id="dhsToast">
          <div className={`dhs-toast-msg ${toast.type}`}>{toast.msg}</div>
        </div>
      )}
    </div>
  );
}
