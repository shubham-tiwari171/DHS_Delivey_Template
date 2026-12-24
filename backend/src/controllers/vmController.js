import mongoose from "mongoose";
import { nanoid } from "nanoid";
import { VmRecord } from "../models/VmRecord.js";
import { verifySuperPasswordCredentials } from "../utils/authTokens.js";

function sanitizeAcceptanceForDb(acc) {
  if (!acc || typeof acc !== "object") return {};
  const { signatureDataUrl: _removed, ...rest } = acc;
  return rest;
}

function serializeRecord(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : doc;
  return {
    id: obj.recordId,
    recordId: obj.recordId,
    status: obj.status === "DRAFT" ? "SAVED" : obj.status || "SAVED",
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


export async function getStorage(req, res) {
  try {
    const limitMb = Number(process.env.DB_STORAGE_LIMIT_MB || 512) || 512;
    const limitBytes = limitMb * 1024 * 1024;
    const db = mongoose.connection.db;
    if (!db) {
      return res.status(503).json({ error: "MongoDB is not connected" });
    }

    const stats = await db.command({ dbStats: 1 });
    const dataSizeBytes = Number(stats.dataSize || 0);
    const indexSizeBytes = Number(stats.indexSize || 0);
    const storageSizeBytes = Number(stats.storageSize || 0);
    const dbUsedBytes = dataSizeBytes + indexSizeBytes;
    const recordCount = await VmRecord.countDocuments();
    const currentDbName = mongoose.connection.name || stats.db || "DHS_Project";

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
    const avgRecordBytes = recordCount > 0 ? Math.round(dataSizeBytes / recordCount) : 0;
    const perRecordEstimate = Math.max(avgRecordBytes || 3072, 1024);
    const estimatedRemainingRecords = Math.floor(remainingBytes / perRecordEstimate);

    res.json({
      data: {
        dbName: currentDbName,
        limitMb,
        limitBytes,
        dataSizeBytes,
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
        checkedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function listVms(req, res) {
  try {
    const docs = await VmRecord.find().sort({ updatedAt: -1 });
    res.json({ data: docs.map(serializeRecord) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function getVm(req, res) {
  try {
    const doc = await VmRecord.findOne({ recordId: req.params.id });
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

    const updatePayload = {
      recordId,
      status: safeStatus,
      shareToken: String(body.shareToken ?? ""),
      shareRevoked: Boolean(body.shareRevoked),
      shareExpiresAt: Number(body.shareExpiresAt || 0) || 0,
      sharePasswordHash: String(body.sharePasswordHash ?? ""),
      shareLockPrefilled: body.shareLockPrefilled !== false,
      shareSections: body.shareSections && typeof body.shareSections === "object" ? body.shareSections : {},
      customer: body.customer && typeof body.customer === "object" ? body.customer : {},
      vms: Array.isArray(body.vms) ? body.vms : [],
      security: body.security && typeof body.security === "object" ? body.security : {},
      acceptance: sanitizeAcceptanceForDb(body.acceptance),
      lastDownloadedFormat: String(body.lastDownloadedFormat || ""),
      lastDownloadedFiles: Array.isArray(body.lastDownloadedFiles)
        ? body.lastDownloadedFiles.map((f) => String(f))
        : [],
      deliveredAt: deliveredAtVal,
    };

    const superReq = req.user?.role === "SUPER_USER";
    const hasDownloadProof =
      updatePayload.lastDownloadedFiles.length > 0 && Boolean(updatePayload.lastDownloadedFormat);

    let saved = await VmRecord.findOne({ recordId });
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
      Object.assign(saved, updatePayload, { notificationRead: true });
      saved.markModified("customer");
      saved.markModified("vms");
      saved.markModified("security");
      saved.markModified("acceptance");
      saved.markModified("shareSections");
      await saved.save();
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

    res.status(200).json({ data: serializeRecord(saved) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function updateStatus(req, res) {
  try {
    const { status, vmIndex } = req.body || {};
    const nextStatus = status === "DRAFT" ? "SAVED" : status;
    const doc = await VmRecord.findOne({ recordId: req.params.id });
    if (!doc) return res.status(404).json({ error: "Record not found" });

    const superOverride = req.body?.superOverride;
    const verifiedOverride = Boolean(
      superOverride &&
        verifySuperPasswordCredentials(superOverride.username, superOverride.password)
    );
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
      } else if (vms.length === 1 || doc.status === "DELIVERED") {
        doc.status = nextStatus;
      }
    } else {
      doc.status = nextStatus;
      if (nextStatus === "DELIVERED") doc.deliveredAt = new Date();
      if (vms.length > 0) {
        doc.vms = vms.map((v) => ({ ...v, status: nextStatus, ...(nextStatus === "DELIVERED" ? { deliveredAt: nowIso } : {}) }));
        doc.markModified("vms");
      }
    }

    await doc.save();
    res.json({ data: serializeRecord(doc) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function deleteVm(req, res) {
  try {
    const deleted = await VmRecord.findOneAndDelete({ recordId: req.params.id });
    if (!deleted) return res.status(404).json({ error: "Record not found" });
    res.json({ data: { deleted: req.params.id } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function deleteAllVms(req, res) {
  try {
    await VmRecord.deleteMany({});
    res.json({ data: { cleared: true } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function createSalesRequest(req, res) {
  try {
    const incoming = req.body?.report || req.body || {};
    const customer = incoming.customer && typeof incoming.customer === "object" ? incoming.customer : {};
    if (!String(customer.name || "").trim()) {
      return res.status(400).json({ error: "Customer name is required." });
    }
    const rawVms = Array.isArray(incoming.vms) && incoming.vms.length > 0 ? incoming.vms : [{}];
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

    const doc = await VmRecord.create({
      recordId,
      status: "VM_REQUESTED",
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
      { recordId: req.params.id },
      { $set: { notificationRead: true } },
      { new: true }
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
