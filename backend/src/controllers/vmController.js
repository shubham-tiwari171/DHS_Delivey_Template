import mongoose from "mongoose";
import { nanoid } from "nanoid";
import { VmRecord } from "../models/VmRecord.js";
import bcrypt from "bcryptjs";
import { PortalUser } from "../models/PortalUser.js";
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

    res.status(200).json({ data: serializeRecord(saved) });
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
    res.json({ data: serializeRecord(doc) });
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

    const lookup = buildRecordLookup(rawId);

    if (hasVmIndex && vmIdx >= 0) {
      const doc = await VmRecord.findOne(lookup);
      if (!doc) return res.status(404).json({ error: "Record not found" });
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
    const result = await VmRecord.deleteMany(lookup);
    if (!result || result.deletedCount === 0) {
      return res.status(404).json({ error: "Record not found" });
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

export async function deleteAllVms(req, res) {
  try {
    if (req.user?.role !== "SUPER_USER" && !req.user?.canDeleteAll) {
      return res.status(403).json({ error: "Delete All permission is required." });
    }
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
