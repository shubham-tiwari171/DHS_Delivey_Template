import mongoose from "mongoose";
import { nanoid } from "nanoid";
import { VmRecord } from "../models/VmRecord.js";
import bcrypt from "bcryptjs";
import { PortalUser } from "../models/PortalUser.js";
import PortalSettings from "../models/PortalSettings.js";
import { getAtlasEnvConfig, resolveLiveCapacity } from "../utils/atlasStorageSync.js";
import {
  DEFAULT_GOOGLE_SHEET_TAB,
  GOOGLE_SHEET_SETTINGS_KEY,
  getGoogleSheetConfig,
  pingGoogleSheet,
  syncAllDeliveredToGoogleSheet,
  syncDeletedVmsToGoogleSheet,
  syncDeliveredRecordToGoogleSheet,
  syncRevertedVmStatusToGoogleSheet,
} from "../utils/googleSheetSync.js";
import { verifySuperPasswordCredentials } from "../utils/authTokens.js";
import { getOwnerConfig, isOwnerIdentifier } from "../utils/ownerBootstrap.js";

function sanitizeAcceptanceForDb(acc) {
  if (!acc || typeof acc !== "object") return {};
  const { signatureDataUrl: _removed, ...rest } = acc;
  return rest;
}

function buildSummaryFields({ customer = {}, vms = [], acceptance = {}, dhsRepresentative = "", user = null, fallbackCreatedBy = "" }) {
  const firstVm = Array.isArray(vms) && vms.length > 0 ? vms[0] : {};
  const rep = String(
    dhsRepresentative ||
      acceptance?.dhsRep ||
      acceptance?.representativeName ||
      ""
  ).trim();
  const createdBy = String(
    user?.email || user?.username || user?.name || fallbackCreatedBy || ""
  ).trim();
  return {
    clientName: String(customer?.name || customer?.fullName || "").trim(),
    vmName: String(firstVm?.hostName || "").trim(),
    ipAddress: String(firstVm?.publicIp || "").trim(),
    dhsRepresentative: rep,
    osType: String(firstVm?.resolvedOs || firstVm?.os || "").trim(),
    vcpu: String(firstVm?.resolvedCpu || firstVm?.cpu || "").trim(),
    ram: String(firstVm?.resolvedRam || firstVm?.ram || "").trim(),
    storage: String(firstVm?.totalStorage || firstVm?.storage || "").trim(),
    ...(createdBy ? { createdBy } : {}),
  };
}

function buildRecordLookup(rawId) {
  const cleanId = String(rawId || "").trim();
  const orConds = [{ recordId: cleanId }];
  if (mongoose.Types.ObjectId.isValid(cleanId)) {
    orConds.push({ _id: new mongoose.Types.ObjectId(cleanId) });
  }
  return { $or: orConds };
}

function serializeRecord(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : doc;
  return {
    id: obj.recordId || String(obj._id || ""),
    _id: String(obj._id || ""),
    recordId: obj.recordId || String(obj._id || ""),
    status: obj.status === "DRAFT" ? "SAVED" : obj.status || "SAVED",
    dhsRepresentative:
      obj.dhsRepresentative ||
      obj.acceptance?.dhsRep ||
      obj.acceptance?.representativeName ||
      "",
    shareToken: obj.shareToken || "",
    shareRevoked: Boolean(obj.shareRevoked),
    shareExpiresAt: obj.shareExpiresAt || 0,
    sharePasswordHash: obj.sharePasswordHash || "",
    shareLockPrefilled: obj.shareLockPrefilled !== false,
    shareSections: obj.shareSections || {},
    customer: obj.customer || {},
    vms: Array.isArray(obj.vms) ? obj.vms : [],
    security: obj.security || {},
    acceptance: sanitizeAcceptanceForDb(obj.acceptance),
    lastDownloadedFormat: obj.lastDownloadedFormat || "",
    lastDownloadedFiles: Array.isArray(obj.lastDownloadedFiles) ? obj.lastDownloadedFiles : [],
    salesRequested: Boolean(obj.salesRequested),
    salesSubmittedBy: obj.salesSubmittedBy || "",
    salesSubmittedAt: obj.salesSubmittedAt || null,
    notificationRead: obj.notificationRead !== false,
    notificationMessage: obj.notificationMessage || "",
    deliveredAt: obj.deliveredAt || null,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
}

function generateRecordId() {
  const year = new Date().getFullYear();
  return `DHS-${year}-${nanoid(5).toUpperCase()}`;
}

const STORAGE_SETTINGS_KEY = "storage_alert_config";
const FEATURE_FLAGS_KEY = "portal_feature_flags";

async function getPortalFeatureFlags() {
  const doc = await PortalSettings.findOne({ key: FEATURE_FLAGS_KEY }).lean();
  return {
    googleSignInEnabled: doc?.googleSignInEnabled !== false,
    liveStorageSyncEnabled: doc?.liveStorageSyncEnabled !== false,
    localExcelEnabled: doc?.localExcelEnabled !== false,
    removeDeletedFromSheets: doc?.removeDeletedFromSheets === true,
  };
}
const DEFAULT_STORAGE_LIMIT_MB = Number(process.env.DB_STORAGE_LIMIT_MB || 512) || 512;
const DEFAULT_ALERT_THRESHOLD_PERCENT = 85;
const DEFAULT_STORAGE_WARNING_MESSAGE =
  "Database storage has reached its critical alert limit. Please export all VM records to Excel (.xlsx) and delete old or selected VMs to free up storage before delivering any new VM.";

async function getStorageAlertConfig() {
  const doc = await PortalSettings.findOne({ key: STORAGE_SETTINGS_KEY }).lean();
  const rawLimit = Number(doc?.storageLimitMb);
  const rawThreshold = Number(doc?.alertThresholdPercent);
  const rawMsg = String(doc?.warningMessage || "").trim();
  const rawSyncMode = doc?.storageSyncMode === "manual" ? "manual" : "auto";

  const manualLimitMb =
    Number.isFinite(rawLimit) && rawLimit >= 0.001 && rawLimit <= 1048576
      ? rawLimit
      : null;
  const alertThresholdPercent =
    Number.isFinite(rawThreshold) && rawThreshold >= 1 && rawThreshold <= 99
      ? rawThreshold
      : DEFAULT_ALERT_THRESHOLD_PERCENT;
  const warningMessage = rawMsg || DEFAULT_STORAGE_WARNING_MESSAGE;

  const persistedSyncedLimitMb =
    Number.isFinite(Number(doc?.syncedLimitMb)) && Number(doc?.syncedLimitMb) >= 0.001
      ? Number(doc.syncedLimitMb)
      : null;

  return {
    storageSyncMode: rawSyncMode,
    manualLimitMb,
    alertThresholdPercent,
    warningMessage,
    persistedSyncedLimitMb,
    persistedSyncedSource: String(doc?.syncedSource || ""),
    persistedSyncedTier: String(doc?.syncedTier || ""),
    persistedSyncedClusterName: String(doc?.syncedClusterName || ""),
    persistedLastSyncedAt: doc?.lastSyncedAt ? new Date(doc.lastSyncedAt).toISOString() : null,
    defaultLimitMb: DEFAULT_STORAGE_LIMIT_MB,
    defaultAlertThresholdPercent: DEFAULT_ALERT_THRESHOLD_PERCENT,
    defaultWarningMessage: DEFAULT_STORAGE_WARNING_MESSAGE,
  };
}

export async function computeStorageSnapshot({ forceSync = false } = {}) {
  const db = mongoose.connection.db;
  if (!db) {
    const err = new Error("MongoDB is not connected");
    err.statusCode = 503;
    throw err;
  }

  const config = await getStorageAlertConfig();
  const flags = await getPortalFeatureFlags();
  const stats = await db.command({ dbStats: 1 });
  const live = flags.liveStorageSyncEnabled
    ? await resolveLiveCapacity({ dbStats: stats, force: forceSync })
    : {
        limitMb: null,
        clusterName: "",
        tier: "",
        source: "",
        syncedAt: null,
        syncConfigured: false,
        syncProvider: "manual",
        syncStatus: "disabled",
        syncError: "",
        isAtlasUri: false,
        atlasAuthType: "none",
        syncIntervalMinutes: 5,
      };

  // Persist freshly synced live capacity in MongoDB so it survives restarts & transient network blips
  let syncedLimitMb = live.limitMb ?? config.persistedSyncedLimitMb ?? null;
  let syncedSource = live.source || config.persistedSyncedSource || "";
  let syncedTier = live.tier || config.persistedSyncedTier || "";
  let syncedClusterName = live.clusterName || config.persistedSyncedClusterName || "";
  let lastSyncedAt = live.syncedAt || config.persistedLastSyncedAt || null;

  if (live.syncStatus === "synced" && live.limitMb) {
    const changed =
      Math.abs((config.persistedSyncedLimitMb || 0) - live.limitMb) > 0.01 ||
      config.persistedSyncedTier !== live.tier ||
      config.persistedSyncedClusterName !== live.clusterName ||
      config.persistedSyncedSource !== live.source;
    const stale =
      !config.persistedLastSyncedAt ||
      Date.now() - new Date(config.persistedLastSyncedAt).getTime() > 5 * 60 * 1000;
    if (changed || stale || forceSync) {
      await PortalSettings.findOneAndUpdate(
        { key: STORAGE_SETTINGS_KEY },
        {
          $set: {
            syncedLimitMb: live.limitMb,
            syncedSource: live.source || "",
            syncedTier: live.tier || "",
            syncedClusterName: live.clusterName || "",
            lastSyncedAt: new Date(live.syncedAt || Date.now()),
          },
        },
        { upsert: true, returnDocument: "after" }
      ).catch(() => {});
    }
  }

  const syncMode = config.storageSyncMode === "manual" ? "manual" : "auto";
  const hasLiveQuota = Boolean(syncedLimitMb && syncedLimitMb >= 0.001 && live.syncConfigured);

  let effectiveLimitMb = DEFAULT_STORAGE_LIMIT_MB;
  let effectiveSyncStatus = live.syncStatus;

  if (syncMode === "manual") {
    effectiveLimitMb = config.manualLimitMb || syncedLimitMb || DEFAULT_STORAGE_LIMIT_MB;
    effectiveSyncStatus = "manual-override";
  } else if (hasLiveQuota) {
    effectiveLimitMb = syncedLimitMb;
    effectiveSyncStatus = live.syncStatus === "error" ? "error" : "synced";
  } else {
    effectiveLimitMb = config.manualLimitMb || DEFAULT_STORAGE_LIMIT_MB;
  }

  const limitMb = Number(Number(effectiveLimitMb).toFixed(4));
  const limitBytes = Math.max(1024, Math.round(limitMb * 1024 * 1024));

  const dataSizeBytes = Number(stats.dataSize || 0);
  const indexSizeBytes = Number(stats.indexSize || 0);
  const storageSizeBytes = Number(stats.storageSize || 0);
  const dbUsedBytes = dataSizeBytes + indexSizeBytes;
  const recordCount = await VmRecord.countDocuments();
  const currentDbName = mongoose.connection.name || stats.db || "DHS_Project";

  // Measure VmRecord collection data size specifically so testing & capacity math stay accurate
  let vmDataBytes = 0;
  try {
    const vmColName = VmRecord.collection.collectionName;
    const colStats = await db.command({ collStats: vmColName });
    vmDataBytes = Number(colStats?.size || 0);
  } catch {
    vmDataBytes = recordCount > 0 ? dataSizeBytes : 0;
  }

  let otherDbsUsedBytes = 0;
  const otherDbNames = [];
  try {
    const client = mongoose.connection.getClient();
    const { databases = [] } = await db.admin().listDatabases();
    const systemDbs = new Set(["admin", "local", "config", currentDbName]);
    for (const d of databases) {
      if (!d?.name || systemDbs.has(d.name)) continue;
      try {
        const otherStats = await client.db(d.name).command({ dbStats: 1 });
        const logical = Number(otherStats.dataSize || 0) + Number(otherStats.indexSize || 0);
        if (logical > 0) {
          otherDbsUsedBytes += logical;
          otherDbNames.push(d.name);
        }
      } catch {
        const fallback = Number(d.sizeOnDisk || 0);
        if (fallback > 0) {
          otherDbsUsedBytes += fallback;
          otherDbNames.push(d.name);
        }
      }
    }
  } catch {
    // Non-admin DB user can still inspect its own DB stats
  }

  const totalUsedBytes = dbUsedBytes + otherDbsUsedBytes;
  const remainingBytes = Math.max(0, limitBytes - totalUsedBytes);
  const usedPercent = Number(((totalUsedBytes / limitBytes) * 100).toFixed(2));
  const avgRecordBytes =
    recordCount > 0
      ? Math.round((vmDataBytes > 0 ? vmDataBytes : dataSizeBytes) / recordCount)
      : 0;
  const perRecordEstimate = Math.max(avgRecordBytes || 3072, 1024);
  const estimatedRemainingRecords = Math.floor(remainingBytes / perRecordEstimate);

  const thresholdBytes = Math.max(1, Math.round(limitBytes * (config.alertThresholdPercent / 100)));
  // Compare exact bytes (not rounded 2-decimal percentage) so dropping even slightly below threshold unlocks cleanly
  const isStorageFull = recordCount > 0 && totalUsedBytes >= thresholdBytes;
  const bytesOverThreshold = isStorageFull ? Math.max(1, totalUsedBytes - thresholdBytes) : 0;

  const envDefaultLimitMb = hasLiveQuota ? syncedLimitMb : DEFAULT_STORAGE_LIMIT_MB;
  const isCustomConfig = Boolean(
    syncMode === "manual" ||
      (!live.syncConfigured &&
        config.manualLimitMb !== null &&
        Math.abs(config.manualLimitMb - DEFAULT_STORAGE_LIMIT_MB) > 0.0001) ||
      config.alertThresholdPercent !== DEFAULT_ALERT_THRESHOLD_PERCENT ||
      config.warningMessage !== DEFAULT_STORAGE_WARNING_MESSAGE
  );

  return {
    dbName: currentDbName,
    limitMb,
    limitBytes,
    dataSizeBytes,
    vmDataBytes,
    indexSizeBytes,
    storageSizeBytes,
    dbUsedBytes,
    otherDbsUsedBytes,
    otherDbNames,
    totalUsedBytes,
    remainingBytes,
    usedPercent,
    recordCount,
    avgRecordBytes,
    estimatedRemainingRecords,
    alertThresholdPercent: config.alertThresholdPercent,
    thresholdBytes,
    warningMessage: config.warningMessage,
    defaultLimitMb: envDefaultLimitMb,
    defaultAlertThresholdPercent: config.defaultAlertThresholdPercent,
    defaultWarningMessage: config.defaultWarningMessage,
    isCustomConfig,
    isStorageFull,
    bytesOverThreshold,
    // Safe live-sync telemetry (never includes any keys/secrets)
    syncMode,
    syncConfigured: Boolean(live.syncConfigured),
    syncProvider: live.syncProvider || "manual",
    syncStatus: effectiveSyncStatus,
    syncError: live.syncError || "",
    isAtlasUri: Boolean(live.isAtlasUri),
    atlasAuthType: live.atlasAuthType || "none",
    syncedLimitMb,
    syncedSource,
    syncedTier,
    syncedClusterName,
    lastSyncedAt,
    syncIntervalMinutes: live.syncIntervalMinutes || 5,
    googleSignInEnabled: flags.googleSignInEnabled,
    liveStorageSyncEnabled: flags.liveStorageSyncEnabled,
    localExcelEnabled: flags.localExcelEnabled,
    removeDeletedFromSheets: flags.removeDeletedFromSheets === true,
    checkedAt: new Date().toISOString(),
  };
}

export async function warmStorageCapacitySync() {
  const flags = await getPortalFeatureFlags();
  if (!flags.liveStorageSyncEnabled) return;
  const cfg = getAtlasEnvConfig();
  if (!cfg.configured) return;
  try {
    const snap = await computeStorageSnapshot({ forceSync: true });
    if (snap.syncStatus === "synced" && snap.syncedLimitMb) {
      console.log(
        `[StorageSync] Live capacity synced: ${snap.syncedLimitMb} MB (${snap.syncedTier || "Atlas"} · ${snap.syncedClusterName || "Cluster"})`
      );
    } else if (snap.syncError) {
      console.warn(`[StorageSync] Atlas sync warning: ${snap.syncError}`);
    }
  } catch (err) {
    console.warn("[StorageSync] Startup sync warning:", err.message);
  }
}

export async function getStorage(req, res) {
  try {
    const snapshot = await computeStorageSnapshot();
    res.json({ data: snapshot });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

export async function syncStorageCapacity(req, res) {
  try {
    const resumeAuto = req.body?.resumeAuto === true;
    if (resumeAuto) {
      await PortalSettings.findOneAndUpdate(
        { key: STORAGE_SETTINGS_KEY },
        { $set: { storageSyncMode: "auto", storageLimitMb: null } },
        { upsert: true, returnDocument: "after" }
      );
    }
    const snapshot = await computeStorageSnapshot({ forceSync: true });
    res.json({ data: snapshot });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

export async function updateStorageSettings(req, res) {
  try {
    const body = req.body || {};

    if (
      typeof body.googleSignInEnabled === "boolean" ||
      typeof body.liveStorageSyncEnabled === "boolean" ||
      typeof body.localExcelEnabled === "boolean" ||
      typeof body.removeDeletedFromSheets === "boolean"
    ) {
      const flagPatch = {};
      if (typeof body.googleSignInEnabled === "boolean") {
        flagPatch.googleSignInEnabled = body.googleSignInEnabled;
      }
      if (typeof body.liveStorageSyncEnabled === "boolean") {
        flagPatch.liveStorageSyncEnabled = body.liveStorageSyncEnabled;
      }
      if (typeof body.localExcelEnabled === "boolean") {
        flagPatch.localExcelEnabled = body.localExcelEnabled;
      }
      if (typeof body.removeDeletedFromSheets === "boolean") {
        flagPatch.removeDeletedFromSheets = body.removeDeletedFromSheets;
      }
      await PortalSettings.findOneAndUpdate(
        { key: FEATURE_FLAGS_KEY },
        { $set: flagPatch },
        { upsert: true, returnDocument: "after" }
      );
      if (
        body.limitMb === undefined &&
        body.alertThresholdPercent === undefined &&
        body.warningMessage === undefined &&
        body.reset !== true &&
        body.syncMode === undefined &&
        body.keepAutoSync === undefined
      ) {
        const snapshot = await computeStorageSnapshot({
          forceSync: body.liveStorageSyncEnabled === true,
        });
        return res.json({ data: snapshot });
      }
    }
    if (body.reset === true) {
      await PortalSettings.findOneAndUpdate(
        { key: STORAGE_SETTINGS_KEY },
        {
          $set: {
            storageSyncMode: "auto",
            storageLimitMb: null,
            alertThresholdPercent: DEFAULT_ALERT_THRESHOLD_PERCENT,
            warningMessage: DEFAULT_STORAGE_WARNING_MESSAGE,
          },
        },
        { upsert: true, returnDocument: "after" }
      );
      const snapshot = await computeStorageSnapshot({ forceSync: true });
      return res.json({ data: snapshot });
    }

    const patch = {};
    if (body.syncMode === "auto" || body.keepAutoSync === true) {
      patch.storageSyncMode = "auto";
      if (body.syncMode === "auto") {
        patch.storageLimitMb = null;
      }
    }

    if (
      body.keepAutoSync !== true &&
      body.syncMode !== "auto" &&
      body.limitMb !== undefined &&
      body.limitMb !== null &&
      body.limitMb !== ""
    ) {
      const parsedLimit = Number(body.limitMb);
      if (!Number.isFinite(parsedLimit) || parsedLimit < 0.001 || parsedLimit > 1048576) {
        return res
          .status(400)
          .json({ error: "Storage limit must be a valid number between 0.001 MB and 1048576 MB." });
      }
      patch.storageLimitMb = Number(parsedLimit.toFixed(4));
      patch.storageSyncMode = "manual";
    }

    if (
      body.alertThresholdPercent !== undefined &&
      body.alertThresholdPercent !== null &&
      body.alertThresholdPercent !== ""
    ) {
      const parsedPct = Number(body.alertThresholdPercent);
      if (!Number.isFinite(parsedPct) || parsedPct < 1 || parsedPct > 99) {
        return res
          .status(400)
          .json({ error: "Alert threshold percentage must be between 1% and 99%." });
      }
      patch.alertThresholdPercent = Math.round(parsedPct);
    }

    if (typeof body.warningMessage === "string") {
      patch.warningMessage = body.warningMessage.trim() || DEFAULT_STORAGE_WARNING_MESSAGE;
    }

    await PortalSettings.findOneAndUpdate(
      { key: STORAGE_SETTINGS_KEY },
      { $set: patch },
      { upsert: true, returnDocument: "after" }
    );

    const snapshot = await computeStorageSnapshot({ forceSync: body.syncMode === "auto" });
    res.json({ data: snapshot });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

export async function listVms(req, res) {
  try {
    const pageParam = parseInt(req.query?.page, 10);
    const limitParam = parseInt(req.query?.limit, 10);

    // Optional server-side pagination when ?page=&limit= are provided
    if (Number.isFinite(pageParam) && pageParam > 0 && Number.isFinite(limitParam) && limitParam > 0) {
      const safeLimit = Math.min(200, Math.max(1, limitParam));
      const skip = (pageParam - 1) * safeLimit;
      const [docs, total] = await Promise.all([
        VmRecord.find().sort({ updatedAt: -1 }).skip(skip).limit(safeLimit).lean(),
        VmRecord.countDocuments(),
      ]);
      return res.json({
        data: docs.map(serializeRecord),
        pagination: {
          page: pageParam,
          limit: safeLimit,
          total,
          totalPages: Math.max(1, Math.ceil(total / safeLimit)),
        },
      });
    }

    const docs = await VmRecord.find().sort({ updatedAt: -1 }).lean();
    res.json({ data: docs.map(serializeRecord) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function getVm(req, res) {
  try {
    const doc = await VmRecord.findOne(buildRecordLookup(req.params.id));
    if (!doc) return res.status(404).json({ error: "Record not found" });
    res.json({ data: serializeRecord(doc) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function saveVm(req, res) {
  try {
    const body = req.body || {};
    const rawId = String(body.id || body.recordId || "").trim();
    const incomingId = rawId && !rawId.startsWith("LOCAL-") ? rawId : "";
    const recordId = incomingId || generateRecordId();

    const validStatuses = ["VM_REQUESTED", "SAVED", "PENDING_SALES", "SUBMITTED", "DELIVERED"];
    const safeStatus = validStatuses.includes(body.status) ? body.status : "SAVED";

    let deliveredAtVal = null;
    if (body.deliveredAt) {
      const parsed = new Date(body.deliveredAt);
      if (!Number.isNaN(parsed.getTime())) deliveredAtVal = parsed;
    } else if (safeStatus === "DELIVERED") {
      deliveredAtVal = new Date();
    }

    const cleanAcceptance = sanitizeAcceptanceForDb(body.acceptance);
    const resolvedDhsRep = String(
      body.dhsRepresentative ||
        cleanAcceptance?.dhsRep ||
        cleanAcceptance?.representativeName ||
        ""
    ).trim();

    const summaryFields = buildSummaryFields({
      customer: body.customer,
      vms: Array.isArray(body.vms) ? body.vms : [],
      acceptance: cleanAcceptance,
      dhsRepresentative: resolvedDhsRep,
      user: req.user,
      fallbackCreatedBy: body.salesSubmittedBy || "",
    });
    const updatePayload = {
      recordId,
      status: safeStatus,
      ...summaryFields,
      shareToken: String(body.shareToken ?? ""),
      shareRevoked: Boolean(body.shareRevoked),
      shareExpiresAt: Number(body.shareExpiresAt || 0) || 0,
      sharePasswordHash: String(body.sharePasswordHash ?? ""),
      shareLockPrefilled: body.shareLockPrefilled !== false,
      shareSections: body.shareSections && typeof body.shareSections === "object" ? body.shareSections : {},
      customer: body.customer && typeof body.customer === "object" ? body.customer : {},
      vms: Array.isArray(body.vms) ? body.vms : [],
      security: body.security && typeof body.security === "object" ? body.security : {},
      acceptance: cleanAcceptance,
      lastDownloadedFormat: String(body.lastDownloadedFormat || ""),
      lastDownloadedFiles: Array.isArray(body.lastDownloadedFiles)
        ? body.lastDownloadedFiles.map((f) => String(f))
        : [],
      deliveredAt: deliveredAtVal,
    };

    const superReq = req.user?.role === "SUPER_USER";
    const hasDownloadProof =
      updatePayload.lastDownloadedFiles.length > 0 && Boolean(updatePayload.lastDownloadedFormat);

    let saved = await VmRecord.findOne(buildRecordLookup(recordId));

    // Hard server-side lock: block delivering any new/non-delivered VM while DB storage is full
    const incomingDelivered =
      updatePayload.status === "DELIVERED" ||
      updatePayload.vms.some((v) => String(v?.status || "").toUpperCase() === "DELIVERED");
    if (incomingDelivered) {
      const prevVms = Array.isArray(saved?.vms) ? saved.vms : [];
      const isNewDelivery = !saved
        ? true
        : (updatePayload.status === "DELIVERED" && saved.status !== "DELIVERED") ||
          updatePayload.vms.some((vm, i) => {
            if (String(vm?.status || "").toUpperCase() !== "DELIVERED") return false;
            const prev = prevVms.find((p) => p?.id && vm?.id && p.id === vm.id) || prevVms[i];
            const prevSt = String(prev?.status || saved.status || "SAVED").toUpperCase();
            return prevSt !== "DELIVERED";
          });
      if (isNewDelivery) {
        const storageSnap = await computeStorageSnapshot();
        if (storageSnap.isStorageFull) {
          return res.status(507).json({
            error: storageSnap.warningMessage,
            code: "STORAGE_FULL",
            storage: storageSnap,
          });
        }
      }
    }

    if (saved) {
      if (!superReq) {
        const prevVms = Array.isArray(saved.vms) ? saved.vms : [];
        if (updatePayload.status === "DELIVERED" && saved.status !== "DELIVERED" && !hasDownloadProof) {
          updatePayload.status = saved.status || "SAVED";
        }
        if (saved.status === "DELIVERED" && updatePayload.status !== "DELIVERED") {
          updatePayload.status = "DELIVERED";
        }
        updatePayload.vms = updatePayload.vms.map((vm, i) => {
          const prev = prevVms.find((p) => p?.id && vm?.id && p.id === vm.id) || prevVms[i];
          const prevSt = prev?.status || saved.status || "SAVED";
          if (prevSt === "DELIVERED" && vm?.status !== "DELIVERED") {
            return {
              ...vm,
              status: "DELIVERED",
              deliveredAt: prev?.deliveredAt || saved.deliveredAt || new Date().toISOString(),
            };
          }
          if (vm?.status === "DELIVERED" && prevSt !== "DELIVERED" && !hasDownloadProof) {
            return { ...vm, status: prevSt };
          }
          return vm;
        });
      }
      // Keep notificationRead untouched until all VMs are DELIVERED (or Super Admin marks all read)
      const allVmsDelivered =
        updatePayload.status === "DELIVERED" ||
        (updatePayload.vms.length > 0 &&
          updatePayload.vms.every((v) => v?.status === "DELIVERED"));
      const setDoc = {
        ...updatePayload,
        notificationRead: allVmsDelivered ? true : saved.notificationRead,
      };
      saved = await VmRecord.findOneAndUpdate(
        { _id: saved._id },
        { $set: setDoc },
        { returnDocument: "after" }
      );
    } else {
      if (!superReq && updatePayload.status === "DELIVERED" && !hasDownloadProof) {
        updatePayload.status = "SAVED";
        updatePayload.deliveredAt = null;
        updatePayload.vms = updatePayload.vms.map((vm) =>
          vm?.status === "DELIVERED" ? { ...vm, status: "SAVED", deliveredAt: null } : vm
        );
      }
      saved = await VmRecord.create(updatePayload);
    }

    const serializedSaved = serializeRecord(saved);
    const hasDeliveredVm =
      serializedSaved?.status === "DELIVERED" ||
      (Array.isArray(serializedSaved?.vms) &&
        serializedSaved.vms.some((v) => String(v?.status || "").toUpperCase() === "DELIVERED"));
    if (hasDeliveredVm) {
      syncDeliveredRecordToGoogleSheet(serializedSaved).catch(() => {});
    }

    res.status(200).json({ data: serializedSaved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function updateStatus(req, res) {
  try {
    const { status, vmIndex } = req.body || {};
    const nextStatus = status === "DRAFT" ? "SAVED" : status;
    const doc = await VmRecord.findOne(buildRecordLookup(req.params.id));
    if (!doc) return res.status(404).json({ error: "Record not found" });

    const superOverride = req.body?.superOverride;
    let verifiedOverride = Boolean(
      superOverride &&
        verifySuperPasswordCredentials(superOverride.username, superOverride.password)
    );
    if (!verifiedOverride && superOverride?.username && superOverride?.password) {
      const ovUser = String(superOverride.username).trim();
      const ovPass = String(superOverride.password);
      const { bootstrapPassword } = getOwnerConfig();
      if (isOwnerIdentifier(ovUser) && bootstrapPassword && ovPass === bootstrapPassword) {
        verifiedOverride = true;
      } else {
        const lowerOv = ovUser.toLowerCase();
        const superDoc = await PortalUser.findOne({
          $or: [{ email: lowerOv }, { username: ovUser }, { username: lowerOv }],
          status: "APPROVED",
          role: { $in: ["SUPER_USER", "SUPER_ADMIN"] },
        }).lean();
        if (superDoc?.passwordHash) {
          verifiedOverride = Boolean(await bcrypt.compare(ovPass, superDoc.passwordHash));
        }
      }
    }
    const superReq = req.user?.role === "SUPER_USER" || verifiedOverride;
    if (!superReq) {
      return res.status(403).json({
        error: superOverride
          ? "Invalid Super Admin credentials. Only Super Admin can manually change status."
          : "Only Super Admin can manually change status. Download the PDF/report to mark as Delivered.",
      });
    }
    const vms = Array.isArray(doc.vms) ? doc.vms : [];
    const hasVmIdx = typeof vmIndex === "number" && vmIndex >= 0 && vmIndex < vms.length;

    const nowIso = new Date().toISOString();
    const prevDocStatus = doc.status === "DRAFT" ? "SAVED" : doc.status || "SAVED";

    if (nextStatus === "DELIVERED") {
      const targetAlreadyDelivered = hasVmIdx
        ? String(vms[vmIndex]?.status || prevDocStatus).toUpperCase() === "DELIVERED"
        : String(prevDocStatus).toUpperCase() === "DELIVERED" &&
          (vms.length === 0 || vms.every((v) => String(v?.status || "").toUpperCase() === "DELIVERED"));
      if (!targetAlreadyDelivered) {
        const storageSnap = await computeStorageSnapshot();
        if (storageSnap.isStorageFull) {
          return res.status(507).json({
            error: storageSnap.warningMessage,
            code: "STORAGE_FULL",
            storage: storageSnap,
          });
        }
      }
    }
    if (hasVmIdx) {
      const updatedVms = vms.map((v, i) => {
        const existingVmStatus = v?.status === "DRAFT" ? "SAVED" : v?.status || prevDocStatus;
        if (i !== vmIndex) return { ...v, status: existingVmStatus };
        return {
          ...v,
          status: nextStatus,
          updatedAt: nowIso,
          ...(nextStatus === "DELIVERED" ? { deliveredAt: nowIso } : { deliveredAt: null }),
        };
      });
      doc.vms = updatedVms;
      doc.markModified("vms");
      const allDelivered = updatedVms.every((v) => v.status === "DELIVERED");
      if (allDelivered) {
        doc.status = "DELIVERED";
        doc.deliveredAt = new Date();
        doc.notificationRead = true;
      } else if (vms.length === 1 || doc.status === "DELIVERED") {
        doc.status = nextStatus;
      }
    } else {
      doc.status = nextStatus;
      if (nextStatus === "DELIVERED") {
        doc.deliveredAt = new Date();
        doc.notificationRead = true;
      }
      if (vms.length > 0) {
        doc.vms = vms.map((v) => ({
          ...v,
          status: nextStatus,
          ...(nextStatus === "DELIVERED" ? { deliveredAt: nowIso } : {}),
        }));
        doc.markModified("vms");
      }
    }

    await doc.save();
    const serializedStatus = serializeRecord(doc);
    if (nextStatus === "DELIVERED") {
      syncDeliveredRecordToGoogleSheet(serializedStatus).catch(() => {});
    } else if (prevDocStatus === "DELIVERED" || (hasVmIdx && String(vms[vmIndex]?.status || "").toUpperCase() === "DELIVERED")) {
      syncRevertedVmStatusToGoogleSheet(serializedStatus, hasVmIdx ? vmIndex : null).catch(() => {});
    }
    res.json({ data: serializedStatus });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function deleteVm(req, res) {
  try {
    const rawId = String(req.params.id || "").trim();
    const vmIndexRaw = req.query.vmIndex;
    const hasVmIndex = vmIndexRaw !== undefined && vmIndexRaw !== "" && !Number.isNaN(Number(vmIndexRaw));
    const vmIdx = hasVmIndex ? Number(vmIndexRaw) : null;
    const canDeleteDelivered = Boolean(
      req.user?.role === "SUPER_USER" ||
        req.user?.canDeleteAll ||
        req.user?.canDeleteDelivered
    );

    const lookup = buildRecordLookup(rawId);
    const existingDoc = await VmRecord.findOne(lookup);
    if (!existingDoc) return res.status(404).json({ error: "Record not found" });

    if (!canDeleteDelivered) {
      const existingVms = Array.isArray(existingDoc.vms) ? existingDoc.vms : [];
      const targetIsDelivered =
        hasVmIndex && vmIdx >= 0 && vmIdx < existingVms.length
          ? String(existingVms[vmIdx]?.status || existingDoc.status || "").toUpperCase() === "DELIVERED"
          : String(existingDoc.status || "").toUpperCase() === "DELIVERED" ||
            existingVms.some((v) => String(v?.status || "").toUpperCase() === "DELIVERED");
      if (targetIsDelivered) {
        return res.status(403).json({
          error: "Permission required to delete Delivered VM records.",
        });
      }
    }

    if (hasVmIndex && vmIdx >= 0) {
      const doc = existingDoc;
      const currentVms = Array.isArray(doc.vms) ? doc.vms : [];
      if (currentVms.length > 1 && vmIdx < currentVms.length) {
        const nextVms = currentVms.filter((_, i) => i !== vmIdx);
        const summaryFields = buildSummaryFields({
          customer: doc.customer,
          vms: nextVms,
          acceptance: doc.acceptance,
          dhsRepresentative: doc.dhsRepresentative,
          user: req.user,
          fallbackCreatedBy: doc.salesSubmittedBy || doc.createdBy || "",
        });
        const updatedDoc = await VmRecord.findOneAndUpdate(
          { _id: doc._id },
          { $set: { vms: nextVms, ...summaryFields } },
          { returnDocument: "after" }
        );
        const removedVm = currentVms[vmIdx] || {};
        const removedWasDelivered =
          String(removedVm?.status || doc.status || "").toUpperCase() === "DELIVERED";
        if (removedWasDelivered) {
          syncDeletedVmsToGoogleSheet({
            targets: [
              {
                recordId: doc.recordId || rawId,
                publicIp: removedVm.publicIp || "",
                hostName: removedVm.hostName || "",
                privateIp: removedVm.privateIp || "",
                matchWholeRecord: false,
              },
            ],
          }).catch(() => {});
        }
        return res.json({
          data: {
            deleted: rawId,
            vmDeleted: true,
            record: serializeRecord(updatedDoc),
          },
        });
      }
    }

    // Delete full record (matches by recordId OR MongoDB _id, and removes any duplicates with same recordId)
    const hadDeliveredInFullRec =
      String(existingDoc.status || "").toUpperCase() === "DELIVERED" ||
      (Array.isArray(existingDoc.vms) &&
        existingDoc.vms.some((v) => String(v?.status || "").toUpperCase() === "DELIVERED"));
    const result = await VmRecord.deleteMany(lookup);
    if (!result || result.deletedCount === 0) {
      return res.status(404).json({ error: "Record not found" });
    }
    if (hadDeliveredInFullRec) {
      syncDeletedVmsToGoogleSheet({
        targets: [
          {
            recordId: existingDoc.recordId || rawId,
            matchWholeRecord: true,
          },
        ],
      }).catch(() => {});
    }
    return res.json({
      data: {
        deleted: rawId,
        deletedCount: result.deletedCount,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function bulkDeleteVms(req, res) {
  try {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      return res.status(400).json({ error: "Select at least one VM to delete." });
    }

    const canDeleteDelivered = Boolean(
      req.user?.role === "SUPER_USER" ||
        req.user?.canDeleteAll ||
        req.user?.canDeleteDelivered
    );

    // Group selected VM entries by recordId
    const byRecord = new Map();
    for (const item of rawItems) {
      const recId = String(item?.recordId || item?.id || "").trim();
      if (!recId) continue;
      if (!byRecord.has(recId)) byRecord.set(recId, []);
      byRecord.get(recId).push({
        vmId: String(item?.vmId || "").trim(),
        vmIndex:
          typeof item?.vmIndex === "number" && Number.isInteger(item.vmIndex) && item.vmIndex >= 0
            ? item.vmIndex
            : null,
      });
    }

    if (byRecord.size === 0) {
      return res.status(400).json({ error: "No valid VM records selected." });
    }

    // Load affected records & verify permissions before mutating anything
    const plans = [];
    for (const [recId, selections] of byRecord.entries()) {
      const doc = await VmRecord.findOne(buildRecordLookup(recId));
      if (!doc) continue;

      const currentVms = Array.isArray(doc.vms) ? doc.vms : [];
      if (currentVms.length === 0) {
        const isDelivered = String(doc.status || "").toUpperCase() === "DELIVERED";
        if (!canDeleteDelivered && isDelivered) {
          return res.status(403).json({
            error: "Permission required to delete Delivered VM records.",
          });
        }
        plans.push({ doc, recId, deleteFullRecord: true, removeCount: 1, nextVms: [] });
        continue;
      }

      const selectedIdSet = new Set(selections.map((s) => s.vmId).filter(Boolean));
      const selectedIdxSet = new Set(
        selections
          .filter((s) => !s.vmId && s.vmIndex !== null)
          .map((s) => s.vmIndex)
      );

      const removeIndices = new Set();
      currentVms.forEach((vm, idx) => {
        const vid = String(vm?.id || "").trim();
        if ((vid && selectedIdSet.has(vid)) || selectedIdxSet.has(idx)) {
          removeIndices.add(idx);
        }
      });

      // Fallback by vmIndex if vm.id was not present on older docs
      if (removeIndices.size === 0) {
        selections.forEach((s) => {
          if (s.vmIndex !== null && s.vmIndex < currentVms.length) {
            removeIndices.add(s.vmIndex);
          }
        });
      }

      if (removeIndices.size === 0) continue;

      if (!canDeleteDelivered) {
        for (const idx of removeIndices) {
          const st = String(currentVms[idx]?.status || doc.status || "").toUpperCase();
          if (st === "DELIVERED") {
            return res.status(403).json({
              error: "Permission required to delete Delivered VM records.",
            });
          }
        }
      }

      const removedVms = currentVms.filter((_, idx) => removeIndices.has(idx));
      const nextVms = currentVms.filter((_, idx) => !removeIndices.has(idx));
      plans.push({
        doc,
        recId,
        deleteFullRecord: nextVms.length === 0,
        removeCount: removeIndices.size,
        removedVms,
        nextVms,
      });
    }

    let deletedVmsCount = 0;
    let deletedRecordsCount = 0;
    let updatedRecordsCount = 0;

    for (const plan of plans) {
      if (plan.deleteFullRecord) {
        await VmRecord.deleteMany(buildRecordLookup(plan.recId));
        deletedRecordsCount += 1;
        deletedVmsCount += plan.removeCount;
      } else {
        const summaryFields = buildSummaryFields({
          customer: plan.doc.customer,
          vms: plan.nextVms,
          acceptance: plan.doc.acceptance,
          dhsRepresentative: plan.doc.dhsRepresentative,
          user: req.user,
          fallbackCreatedBy: plan.doc.salesSubmittedBy || plan.doc.createdBy || "",
        });
        await VmRecord.findOneAndUpdate(
          { _id: plan.doc._id },
          { $set: { vms: plan.nextVms, ...summaryFields } },
          { returnDocument: "after" }
        );
        updatedRecordsCount += 1;
        deletedVmsCount += plan.removeCount;
      }
    }

    const gsDeleteTargets = [];
    for (const plan of plans) {
      const targetRecId = plan.doc?.recordId || plan.recId;
      if (plan.deleteFullRecord) {
        const hadDel =
          String(plan.doc?.status || "").toUpperCase() === "DELIVERED" ||
          (Array.isArray(plan.doc?.vms) &&
            plan.doc.vms.some((v) => String(v?.status || "").toUpperCase() === "DELIVERED"));
        if (hadDel) {
          gsDeleteTargets.push({ recordId: targetRecId, matchWholeRecord: true });
        }
      } else {
        for (const rv of plan.removedVms || []) {
          if (String(rv?.status || plan.doc?.status || "").toUpperCase() === "DELIVERED") {
            gsDeleteTargets.push({
              recordId: targetRecId,
              publicIp: rv?.publicIp || "",
              hostName: rv?.hostName || "",
              privateIp: rv?.privateIp || "",
              matchWholeRecord: false,
            });
          }
        }
      }
    }
    if (gsDeleteTargets.length > 0) {
      syncDeletedVmsToGoogleSheet({ targets: gsDeleteTargets }).catch(() => {});
    }

    const storage = await computeStorageSnapshot();
    res.json({
      data: {
        deletedVmsCount,
        deletedRecordsCount,
        updatedRecordsCount,
        storage,
      },
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
}

export async function deleteAllVms(req, res) {
  try {
    if (req.user?.role !== "SUPER_USER" && !req.user?.canDeleteAll) {
      return res.status(403).json({ error: "Delete All permission is required." });
    }
    await VmRecord.deleteMany({});
    syncDeletedVmsToGoogleSheet({ deleteAll: true }).catch(() => {});
    res.json({ data: { cleared: true } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function createSalesRequest(req, res) {
  try {
    const incoming = req.body?.report || req.body || {};
    const customer = incoming.customer && typeof incoming.customer === "object" ? incoming.customer : {};
    const security = incoming.security && typeof incoming.security === "object" ? incoming.security : {};
    const rawVms = Array.isArray(incoming.vms) && incoming.vms.length > 0 ? incoming.vms : [];

    // Strict server-side validation so empty or incomplete Sales requests can never be saved
    const missing = [];
    const reqStr = (v) => String(v || "").trim();
    const amName =
      customer.accountManager === "Other"
        ? reqStr(customer.accountManagerOther)
        : reqStr(customer.accountManager || customer.resolvedAccountManager);
    const amEmail =
      customer.accountManagerEmail === "Other"
        ? reqStr(customer.accountManagerEmailOther)
        : reqStr(customer.accountManagerEmail || customer.resolvedAccountManagerEmail);

    if (!reqStr(customer.name)) missing.push("Customer Name");
    if (!amName) missing.push("Account Manager");
    if (!amEmail) missing.push("Account Manager Email");
    if (!reqStr(customer.contact)) missing.push("Customer Contact");
    if (!reqStr(customer.email)) missing.push("Customer Email");
    if (!reqStr(customer.orderRef)) missing.push("Order / Ref No.");
    if (!reqStr(customer.ticketId)) missing.push("Ticket ID");
    if (!reqStr(customer.serviceType)) missing.push("Service Type");

    if (rawVms.length === 0) {
      missing.push("At least one VM configuration");
    } else {
      rawVms.forEach((vm, idx) => {
        const label = `VM ${idx + 1}`;
        const osVal = vm?.os === "Other" ? reqStr(vm?.osOther) : reqStr(vm?.os || vm?.resolvedOs);
        const cpuVal = vm?.cpu === "Other" ? reqStr(vm?.cpuOther) : reqStr(vm?.cpu || vm?.resolvedCpu);
        const ramVal = vm?.ram === "Other" ? reqStr(vm?.ramOther) : reqStr(vm?.ram || vm?.resolvedRam);
        const hasDriveSize =
          (Array.isArray(vm?.drives) &&
            vm.drives.some((d) => {
              const n = parseFloat(d?.size);
              return Number.isFinite(n) && n > 0;
            })) ||
          Boolean(reqStr(vm?.totalStorage || vm?.storage));

        if (!osVal) missing.push(`${label} Operating System`);
        if (!cpuVal) missing.push(`${label} CPU`);
        if (!ramVal) missing.push(`${label} RAM`);
        if (!hasDriveSize) missing.push(`${label} Storage / Drives`);
        if (!reqStr(vm?.countriesAllowed)) missing.push(`${label} Countries Allowed`);
      });
    }

    if (!reqStr(security.antivirus)) missing.push("Antivirus / Security");
    if (!reqStr(security.monitoring)) missing.push("Monitoring");
    if (!reqStr(security.firewallProtection)) missing.push("Firewall Protection");
    if (!reqStr(security.rdpSshAccess)) missing.push("RDP / SSH Access");
    if (!reqStr(security.backupPolicy)) missing.push("Backup Policy");
    if (security.serviceTenureRequired !== false && !reqStr(security.serviceTenure)) {
      missing.push("Service Tenure");
    }

    if (missing.length > 0) {
      return res.status(400).json({
        error: `Please fill all required fields before submitting: ${missing.slice(0, 5).join(", ")}${
          missing.length > 5 ? ` (+${missing.length - 5} more)` : ""
        }.`,
        missingFields: missing,
      });
    }
    const nowIso = new Date().toISOString();
    const cleanVms = rawVms.map((vm, i) => ({
      ...vm,
      id: vm?.id || `vm_${Date.now()}_${i}`,
      status: "VM_REQUESTED",
      updatedAt: nowIso,
    }));

    const recordId = generateRecordId();
    const authedLabel = req.user?.email
      ? `${req.user.name || req.user.email} (${req.user.email})`
      : req.user?.name || req.user?.username || "";
    const submittedBy =
      authedLabel ||
      String(req.body?.salesSubmittedBy || "").trim() ||
      String(customer.resolvedAccountManager || customer.accountManager || "").trim() ||
      "Sales Team";
    const vmCountLabel = `${cleanVms.length} VM${cleanVms.length > 1 ? "s" : ""}`;
    const msg = `New VM creation request (${vmCountLabel}) for ${customer.name} by ${submittedBy}`;

    const summaryFields = buildSummaryFields({
      customer,
      vms: cleanVms,
      acceptance: sanitizeAcceptanceForDb(incoming.acceptance),
      user: req.user,
      fallbackCreatedBy: submittedBy,
    });
    const doc = await VmRecord.create({
      recordId,
      status: "VM_REQUESTED",
      ...summaryFields,
      salesRequested: true,
      salesSubmittedBy: submittedBy,
      salesSubmittedAt: new Date(),
      notificationRead: false,
      notificationMessage: msg,
      customer,
      vms: cleanVms,
      security: incoming.security && typeof incoming.security === "object" ? incoming.security : {},
      acceptance: sanitizeAcceptanceForDb(incoming.acceptance),
    });

    res.status(201).json({ data: serializeRecord(doc) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function markNotificationRead(req, res) {
  try {
    const doc = await VmRecord.findOneAndUpdate(
      buildRecordLookup(req.params.id),
      { $set: { notificationRead: true } },
      { returnDocument: "after" }
    );
    if (!doc) return res.status(404).json({ error: "Record not found" });
    res.json({ data: serializeRecord(doc) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function markAllNotificationsRead(req, res) {
  try {
    const result = await VmRecord.updateMany(
      { notificationRead: false },
      { $set: { notificationRead: true } }
    );
    res.json({ data: { markedRead: result.modifiedCount || 0 } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function getGoogleSheetSettings(req, res) {
  try {
    const cfg = await getGoogleSheetConfig({ includeSecret: false });
    res.json({ data: cfg });
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to load Google Sheet settings." });
  }
}

export async function updateGoogleSheetSettings(req, res) {
  try {
    const body = req.body || {};
    const patch = {};

    if (typeof body.enabled === "boolean") {
      patch.googleSheetEnabled = body.enabled;
    }
    if (typeof body.webhookUrl === "string") {
      const cleanUrl = body.webhookUrl.trim();
      if (cleanUrl && !/^https:\/\/script\.google\.com\//i.test(cleanUrl)) {
        return res.status(400).json({
          error: "Webhook URL must be a valid Google Apps Script Web App URL (https://script.google.com/.../exec).",
        });
      }
      patch.googleSheetWebhookUrl = cleanUrl;
    }
    if (typeof body.secret === "string" && body.secret.trim()) {
      patch.googleSheetSecret = body.secret.trim();
    }
    if (typeof body.sheetUrl === "string") {
      patch.googleSheetUrl = body.sheetUrl.trim();
    }
    if (typeof body.tabName === "string") {
      patch.googleSheetTabName = body.tabName.trim() || DEFAULT_GOOGLE_SHEET_TAB;
    }

    if (Object.keys(patch).length > 0) {
      await PortalSettings.findOneAndUpdate(
        { key: GOOGLE_SHEET_SETTINGS_KEY },
        { $set: patch },
        { upsert: true, returnDocument: "after" }
      );
    }

    if (typeof body.removeDeletedFromSheets === "boolean") {
      await PortalSettings.findOneAndUpdate(
        { key: FEATURE_FLAGS_KEY },
        { $set: { removeDeletedFromSheets: body.removeDeletedFromSheets } },
        { upsert: true, returnDocument: "after" }
      );
    }

    const cfg = await getGoogleSheetConfig({ includeSecret: false });
    res.json({ data: cfg });
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to save Google Sheet settings." });
  }
}

export async function testGoogleSheetConnection(req, res) {
  try {
    const body = req.body || {};
    const pingRes = await pingGoogleSheet({
      webhookUrl: typeof body.webhookUrl === "string" ? body.webhookUrl.trim() : "",
      secret: typeof body.secret === "string" ? body.secret.trim() : "",
      tabName: typeof body.tabName === "string" ? body.tabName.trim() : "",
    });
    const cfg = await getGoogleSheetConfig({ includeSecret: false });
    res.json({
      data: {
        ...cfg,
        ping: pingRes,
      },
    });
  } catch (err) {
    res.status(400).json({ error: err.message || "Google Sheet connection test failed." });
  }
}

export async function syncGoogleSheetNow(req, res) {
  try {
    const docs = await VmRecord.find().sort({ updatedAt: -1 }).lean();
    const serialized = docs.map(serializeRecord);
    const syncRes = await syncAllDeliveredToGoogleSheet(serialized);
    const cfg = await getGoogleSheetConfig({ includeSecret: false });
    res.json({
      data: {
        ...cfg,
        sync: syncRes,
      },
    });
  } catch (err) {
    res.status(400).json({ error: err.message || "Google Sheet sync failed." });
  }
}
