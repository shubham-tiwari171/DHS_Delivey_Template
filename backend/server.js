require("dotenv").config();
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");

const app = express();
const PORT = Number(process.env.PORT || 5000);
const MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/DHS_Project";
const ADMIN_API_KEY = process.env.ADMIN_API_KEY || "change-this-admin-key";
const SUPER_API_KEY = process.env.SUPER_API_KEY || "change-this-super-key";

function isSuperRequest(req) {
  const provided = req.headers["x-super-key"];
  return Boolean(provided && provided === SUPER_API_KEY);
}

app.use(
  cors({
    origin: true,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "x-admin-key", "x-super-key"],
  })
);
app.use(express.json({ limit: "25mb" }));

app.use((req, res, next) => {
  if (req.originalUrl.startsWith("/api")) {
    console.log(`[API] ${req.method} ${req.originalUrl}`);
  }
  next();
});

const vmRecordSchema = new mongoose.Schema(
  {
    recordId: { type: String, required: true, unique: true, index: true },
    status: {
      type: String,
      enum: ["SAVED", "PENDING_SALES", "SUBMITTED", "DELIVERED", "DRAFT"],
      default: "SAVED",
    },
    shareToken: { type: String, default: "", index: true },
    shareRevoked: { type: Boolean, default: false },
    shareExpiresAt: { type: Number, default: 0 },
    sharePasswordHash: { type: String, default: "" },
    shareLockPrefilled: { type: Boolean, default: true },
    shareSections: { type: mongoose.Schema.Types.Mixed, default: {} },
    customer: { type: mongoose.Schema.Types.Mixed, default: {} },
    vms: { type: [mongoose.Schema.Types.Mixed], default: [] },
    security: { type: mongoose.Schema.Types.Mixed, default: {} },
    acceptance: { type: mongoose.Schema.Types.Mixed, default: {} },
    lastDownloadedFormat: { type: String, default: "" },
    lastDownloadedFiles: { type: [String], default: [] },
    deliveredAt: { type: Date, default: null },
  },
  { timestamps: true }
);

const VmRecord = mongoose.model("VmRecord", vmRecordSchema);

function requireAdminKey(req, res, next) {
  const provided = req.headers["x-admin-key"];
  if (!provided || provided !== ADMIN_API_KEY) {
    return res.status(401).json({ error: "Unauthorized admin key" });
  }
  return next();
}

function sanitizeAcceptanceForDb(acc) {
  if (!acc || typeof acc !== "object") return {};
  const { signatureDataUrl: _removed, ...rest } = acc;
  return rest;
}

function serializeRecord(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : doc;
  const normalizedStatus = obj.status === "DRAFT" ? "SAVED" : obj.status || "SAVED";
  return {
    id: obj.recordId,
    recordId: obj.recordId,
    status: normalizedStatus,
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
    deliveredAt: obj.deliveredAt || null,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
}

function generateRecordId() {
  const year = new Date().getFullYear();
  const code = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `DHS-${year}-${code}`;
}

app.get("/api/health", (req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.json({
    data: {
      ok: connected,
      dbConnected: connected,
      dbName: mongoose.connection.name || "",
      time: new Date().toISOString(),
    },
  });
});

app.get("/api/vms", requireAdminKey, async (req, res) => {
  try {
    const docs = await VmRecord.find().sort({ updatedAt: -1 });
    res.json({ data: docs.map(serializeRecord) });
  } catch (err) {
    console.error("[MongoDB] GET /api/vms failed:", err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/vms/:id", requireAdminKey, async (req, res) => {
  try {
    const doc = await VmRecord.findOne({ recordId: req.params.id });
    if (!doc) return res.status(404).json({ error: "Record not found" });
    res.json({ data: serializeRecord(doc) });
  } catch (err) {
    console.error("[MongoDB] GET /api/vms/:id failed:", err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/vms", requireAdminKey, async (req, res) => {
  try {
    const body = req.body || {};
    const rawId = String(body.id || body.recordId || "").trim();
    const incomingId = rawId && !rawId.startsWith("LOCAL-") ? rawId : "";
    const recordId = incomingId || generateRecordId();

    const validStatuses = ["SAVED", "PENDING_SALES", "SUBMITTED", "DELIVERED"];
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

    const superReq = isSuperRequest(req);
    const hasDownloadProof =
      updatePayload.lastDownloadedFiles.length > 0 && Boolean(updatePayload.lastDownloadedFormat);

    let saved = await VmRecord.findOne({ recordId });
    if (saved) {
      if (!superReq) {
        const prevVms = Array.isArray(saved.vms) ? saved.vms : [];
        // Normal users cannot mark DELIVERED without actually downloading PDF/Word/Image
        if (updatePayload.status === "DELIVERED" && saved.status !== "DELIVERED" && !hasDownloadProof) {
          updatePayload.status = saved.status || "SAVED";
        }
        // Normal users cannot downgrade an already-DELIVERED record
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
      Object.assign(saved, updatePayload);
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

    console.log(
      `[MongoDB] Saved VmRecord ${recordId} | Status: ${safeStatus} | Customer: ${
        updatePayload.customer?.name || "-"
      } | VMs: ${updatePayload.vms.length}`
    );
    res.status(200).json({ data: serializeRecord(saved) });
  } catch (err) {
    console.error("[MongoDB] POST /api/vms failed:", err);
    res.status(500).json({ error: err.message });
  }
});

app.patch("/api/vms/:id/status", requireAdminKey, async (req, res) => {
  try {
    const { status, vmIndex } = req.body || {};
    const validStatuses = ["SAVED", "PENDING_SALES", "SUBMITTED", "DELIVERED"];
    const nextStatus = status === "DRAFT" ? "SAVED" : status;
    if (!validStatuses.includes(nextStatus)) {
      return res.status(400).json({ error: "Invalid status value" });
    }

    const doc = await VmRecord.findOne({ recordId: req.params.id });
    if (!doc) return res.status(404).json({ error: "Record not found" });

    const superReq = isSuperRequest(req);
    if (!superReq) {
      return res.status(403).json({
        error:
          "Only Super Admin can manually change status. Download the PDF/report to mark as Delivered.",
      });
    }

    const vms = Array.isArray(doc.vms) ? doc.vms : [];
    const hasVmIdx = typeof vmIndex === "number" && vmIndex >= 0 && vmIndex < vms.length;

    const nowIso = new Date().toISOString();
    const prevDocStatus = doc.status === "DRAFT" ? "SAVED" : doc.status || "SAVED";
    if (hasVmIdx) {
      const updatedVms = vms.map((v, i) => {
        const existingVmStatus = v?.status === "DRAFT" ? "SAVED" : v?.status || prevDocStatus;
        if (i !== vmIndex) {
          return { ...v, status: existingVmStatus };
        }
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
      if (nextStatus === "DELIVERED") {
        doc.deliveredAt = new Date();
      }
      if (nextStatus !== "DELIVERED") {
        doc.deliveredAt = null;
      }
      if (vms.length > 0) {
        doc.vms = vms.map((v) => ({
          ...v,
          status: nextStatus,
          updatedAt: nowIso,
          ...(nextStatus === "DELIVERED" ? { deliveredAt: nowIso } : { deliveredAt: null }),
        }));
        doc.markModified("vms");
      }
    }

    await doc.save();
    console.log(
      `[MongoDB] Updated status ${doc.recordId}${hasVmIdx ? ` [VM ${vmIndex + 1}]` : ""} -> ${nextStatus}${superReq ? " (SUPER USER)" : ""}`
    );
    res.json({ data: serializeRecord(doc) });
  } catch (err) {
    console.error("[MongoDB] PATCH /api/vms/:id/status failed:", err.message);
    res.status(500).json({ error: err.message });
  }
});

app.patch("/api/vms/:id/share", requireAdminKey, async (req, res) => {
  try {
    const doc = await VmRecord.findOne({ recordId: req.params.id });
    if (!doc) return res.status(404).json({ error: "Record not found" });
    const allowed = [
      "shareToken",
      "shareRevoked",
      "shareExpiresAt",
      "sharePasswordHash",
      "shareLockPrefilled",
      "shareSections",
    ];
    for (const key of allowed) {
      if (req.body && key in req.body) doc[key] = req.body[key];
    }
    if (req.body && "shareSections" in req.body) doc.markModified("shareSections");
    await doc.save();
    res.json({ data: serializeRecord(doc) });
  } catch (err) {
    console.error("[MongoDB] PATCH /api/vms/:id/share failed:", err.message);
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/vms/:id", requireAdminKey, async (req, res) => {
  try {
    const deleted = await VmRecord.findOneAndDelete({ recordId: req.params.id });
    if (!deleted) return res.status(404).json({ error: "Record not found" });
    res.json({ data: { deleted: req.params.id } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/vms", requireAdminKey, async (req, res) => {
  try {
    await VmRecord.deleteMany({});
    res.json({ data: { cleared: true } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const VM_CONFIG_FIELDS = [
  "hostPrefix",
  "hostSuffix",
  "hostName",
  "os",
  "osOther",
  "resolvedOs",
  "publicIp",
  "privateIp",
  "cpu",
  "cpuOther",
  "resolvedCpu",
  "ram",
  "ramOther",
  "resolvedRam",
  "drives",
  "totalStorage",
  "customerId",
  "countriesAllowed",
];

const VM_CREDS_FIELDS = [
  "username",
  "password",
  "remoteAccess",
  "rdpPort",
  "controlPanel",
  "sqlUser",
  "sqlPassword",
];

function isShareVmPartAllowed(editable, part, vmId) {
  const src = editable && typeof editable === "object" ? editable : {};
  const hasGranular = Array.isArray(src.vmConfigIds) || Array.isArray(src.vmCredsIds);
  if (hasGranular) {
    const list = part === "config" ? src.vmConfigIds || [] : src.vmCredsIds || [];
    return Boolean(vmId && list.includes(vmId));
  }
  return Boolean(src.vms);
}

function sanitizeReportForShare(serialized, editable) {
  const src = editable && typeof editable === "object" ? editable : {};
  const filteredVms = (serialized.vms || [])
    .filter(
      (vm) =>
        isShareVmPartAllowed(src, "config", vm?.id) ||
        isShareVmPartAllowed(src, "creds", vm?.id)
    )
    .map((vm) => {
      const cfgAllowed = isShareVmPartAllowed(src, "config", vm?.id);
      const credsAllowed = isShareVmPartAllowed(src, "creds", vm?.id);
      const safeVm = { id: vm.id };
      if (cfgAllowed) {
        for (const k of VM_CONFIG_FIELDS) {
          if (k in vm) safeVm[k] = vm[k];
        }
      }
      if (credsAllowed) {
        for (const k of VM_CREDS_FIELDS) {
          if (k in vm) safeVm[k] = vm[k];
        }
      }
      return safeVm;
    });

  return {
    ...serialized,
    customer: src.customer ? serialized.customer : {},
    vms: filteredVms,
    security: src.security ? serialized.security : {},
    acceptance: src.acceptance ? serialized.acceptance : {},
  };
}

app.get("/api/share/:token", async (req, res) => {
  try {
    const doc = await VmRecord.findOne({ shareToken: req.params.token });
    if (!doc) return res.status(404).json({ error: "Share link not found" });
    if (doc.shareRevoked) return res.status(403).json({ error: "Share link has been revoked" });
    if (doc.shareExpiresAt && Date.now() > doc.shareExpiresAt) {
      return res.status(410).json({ error: "Share link has expired" });
    }
    const editable = doc.shareSections || { customer: true };
    const serialized = serializeRecord(doc);
    res.json({
      data: {
        report: sanitizeReportForShare(serialized, editable),
        editableSections: editable,
        lockPrefilled: doc.shareLockPrefilled !== false,
        pwHash: doc.sharePasswordHash || "",
        expiresAt: doc.shareExpiresAt || 0,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch("/api/share/:token", async (req, res) => {
  try {
    const doc = await VmRecord.findOne({ shareToken: req.params.token });
    if (!doc) return res.status(404).json({ error: "Share link not found" });
    if (doc.shareRevoked) return res.status(403).json({ error: "Share link has been revoked" });
    if (doc.shareExpiresAt && Date.now() > doc.shareExpiresAt) {
      return res.status(410).json({ error: "Share link has expired" });
    }
    const incoming = req.body?.report || {};
    const editable = doc.shareSections || {};
    const nowIso = new Date().toISOString();

    if (doc.status !== "DELIVERED") {
      doc.status = "SUBMITTED";
    }

    const lockPrefilled = doc.shareLockPrefilled !== false;
    const hasVal = (v) => String(v ?? "").trim().length > 0;

    if (editable.customer && incoming.customer) {
      if (!lockPrefilled) {
        doc.customer = incoming.customer;
      } else {
        const curC = doc.customer && typeof doc.customer === "object" ? doc.customer : {};
        const inC = incoming.customer;
        const nextC = { ...curC };
        if (!hasVal(curC.name)) {
          if ("title" in inC) nextC.title = inC.title;
          if ("name" in inC) nextC.name = inC.name;
          if ("fullName" in inC) nextC.fullName = inC.fullName;
        }
        const amLocked = hasVal(curC.accountManager) && (curC.accountManager !== "Other" || hasVal(curC.accountManagerOther));
        if (!amLocked && "accountManager" in inC) nextC.accountManager = inC.accountManager;
        if (!hasVal(curC.accountManagerOther) && "accountManagerOther" in inC) nextC.accountManagerOther = inC.accountManagerOther;
        const ameLocked = hasVal(curC.accountManagerEmail) && (curC.accountManagerEmail !== "Other" || hasVal(curC.accountManagerEmailOther));
        if (!ameLocked && "accountManagerEmail" in inC) nextC.accountManagerEmail = inC.accountManagerEmail;
        if (!hasVal(curC.accountManagerEmailOther) && "accountManagerEmailOther" in inC) nextC.accountManagerEmailOther = inC.accountManagerEmailOther;

        ["contact", "email", "orderRef", "ticketId", "serviceType", "deliveryDate"].forEach((k) => {
          if (!hasVal(curC[k]) && k in inC) nextC[k] = inC[k];
        });
        if (Array.isArray(inC.extraContacts)) {
          const curExtra = Array.isArray(curC.extraContacts) ? curC.extraContacts : [];
          const mergedExtra = curExtra.map((ec, i) =>
            hasVal(ec?.phone) ? ec : inC.extraContacts[i] || ec
          );
          if (!hasVal(curC.contact) && inC.extraContacts.length > curExtra.length) {
            mergedExtra.push(...inC.extraContacts.slice(curExtra.length));
          }
          nextC.extraContacts = mergedExtra;
        }
        nextC.fullName = `${nextC.title || ""} ${nextC.name || ""}`.trim();
        nextC.resolvedAccountManager = nextC.accountManager === "Other" ? nextC.accountManagerOther : nextC.accountManager;
        nextC.resolvedAccountManagerEmail = nextC.accountManagerEmail === "Other" ? nextC.accountManagerEmailOther : nextC.accountManagerEmail;
        doc.customer = nextC;
      }
      doc.markModified("customer");
    }

    // Surgical per-VM merge: ONLY update shared VM(s), shared cards, and (when lockPrefilled=true) ONLY empty fields!
    if (Array.isArray(incoming.vms) && Array.isArray(doc.vms)) {
      let vmChanged = false;
      const mergedVms = doc.vms.map((existingVm) => {
        const cfgAllowed = isShareVmPartAllowed(editable, "config", existingVm?.id);
        const credsAllowed = isShareVmPartAllowed(editable, "creds", existingVm?.id);
        if (!cfgAllowed && !credsAllowed) {
          return existingVm; // Untouched!
        }
        const matchIn = incoming.vms.find((v) => v?.id && existingVm?.id && v.id === existingVm.id);
        if (!matchIn) return existingVm;

        const nextVm = { ...existingVm };
        if (cfgAllowed) {
          if (!lockPrefilled) {
            for (const k of VM_CONFIG_FIELDS) {
              if (k in matchIn) nextVm[k] = matchIn[k];
            }
          } else {
            const pref = existingVm.hostPrefix || "WIN-DHSCS";
            const hostLocked =
              hasVal(existingVm.hostSuffix) ||
              (hasVal(existingVm.hostName) && String(existingVm.hostName).trim() !== String(pref).trim());
            if (!hostLocked) {
              ["hostPrefix", "hostSuffix", "hostName"].forEach((k) => {
                if (k in matchIn) nextVm[k] = matchIn[k];
              });
            }
            const osLocked = hasVal(existingVm.os) && (existingVm.os !== "Other" || hasVal(existingVm.osOther));
            if (!osLocked && "os" in matchIn) nextVm.os = matchIn.os;
            if (!hasVal(existingVm.osOther) && "osOther" in matchIn) nextVm.osOther = matchIn.osOther;
            nextVm.resolvedOs = nextVm.os === "Other" ? nextVm.osOther : nextVm.os;

            const cpuLocked = hasVal(existingVm.cpu) && (existingVm.cpu !== "Other" || hasVal(existingVm.cpuOther));
            if (!cpuLocked && "cpu" in matchIn) nextVm.cpu = matchIn.cpu;
            if (!hasVal(existingVm.cpuOther) && "cpuOther" in matchIn) nextVm.cpuOther = matchIn.cpuOther;
            nextVm.resolvedCpu = nextVm.cpu === "Other" ? nextVm.cpuOther : nextVm.cpu;

            const ramLocked = hasVal(existingVm.ram) && (existingVm.ram !== "Other" || hasVal(existingVm.ramOther));
            if (!ramLocked && "ram" in matchIn) nextVm.ram = matchIn.ram;
            if (!hasVal(existingVm.ramOther) && "ramOther" in matchIn) nextVm.ramOther = matchIn.ramOther;
            nextVm.resolvedRam = nextVm.ram === "Other" ? nextVm.ramOther : nextVm.ram;

            ["publicIp", "privateIp", "customerId", "countriesAllowed"].forEach((k) => {
              if (!hasVal(existingVm[k]) && k in matchIn) nextVm[k] = matchIn[k];
            });

            if (Array.isArray(matchIn.drives)) {
              const curDrives = Array.isArray(existingVm.drives) ? existingVm.drives : [];
              const allDrivesFilled = curDrives.length > 0 && curDrives.every((d) => hasVal(d?.size));
              if (!allDrivesFilled) {
                const mergedDrives = curDrives.map((d, di) =>
                  hasVal(d?.size) ? d : matchIn.drives[di] || d
                );
                if (matchIn.drives.length > curDrives.length) {
                  mergedDrives.push(...matchIn.drives.slice(curDrives.length));
                }
                nextVm.drives = mergedDrives;
                if ("totalStorage" in matchIn) nextVm.totalStorage = matchIn.totalStorage;
              }
            }
          }
        }
        if (credsAllowed) {
          for (const k of VM_CREDS_FIELDS) {
            if (k in matchIn && (!lockPrefilled || !hasVal(existingVm[k]))) {
              nextVm[k] = matchIn[k];
            }
          }
        }
        if (nextVm.status !== "DELIVERED") {
          nextVm.status = "SUBMITTED";
        }
        nextVm.updatedAt = nowIso;
        vmChanged = true;
        return nextVm;
      });
      if (vmChanged) {
        doc.vms = mergedVms;
        doc.markModified("vms");
      }
    }

    if (editable.security && incoming.security) {
      if (!lockPrefilled) {
        doc.security = { ...incoming.security, serviceTenureRequired: doc.security?.serviceTenureRequired };
      } else {
        const curS = doc.security && typeof doc.security === "object" ? doc.security : {};
        const inS = incoming.security;
        const nextS = { ...curS };
        [
          "antivirus",
          "monitoring",
          "firewallProtection",
          "rdpSshAccess",
          "backupPolicy",
          "sslAddons",
          "serviceTenure",
          "specialNotes",
        ].forEach((k) => {
          if (!hasVal(curS[k]) && k in inS) nextS[k] = inS[k];
        });
        if (!hasVal(curS.backupPolicy) && inS.backupSchedule) {
          nextS.backupSchedule = inS.backupSchedule;
        }
        doc.security = nextS;
      }
      doc.markModified("security");
    }

    if (editable.acceptance && incoming.acceptance) {
      if (!lockPrefilled) {
        doc.acceptance = sanitizeAcceptanceForDb(incoming.acceptance);
      } else {
        const curA = sanitizeAcceptanceForDb(doc.acceptance);
        const inA = sanitizeAcceptanceForDb(incoming.acceptance);
        const nextA = { ...curA };
        ["representativeName", "date"].forEach((k) => {
          if (!hasVal(curA[k]) && k in inA) nextA[k] = inA[k];
        });
        doc.acceptance = nextA;
      }
      doc.markModified("acceptance");
    }

    await doc.save();
    res.json({ data: sanitizeReportForShare(serializeRecord(doc), editable) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function cleanLegacyArtifacts() {
  try {
    const indexes = await VmRecord.collection.indexes();
    for (const idx of indexes) {
      if (idx.name !== "_id_" && idx.name !== "recordId_1" && idx.unique) {
        await VmRecord.collection.dropIndex(idx.name);
        console.log(`[MongoDB] Dropped conflicting unique index on vmrecords: ${idx.name}`);
      }
    }
  } catch {
    // Collection may not exist yet
  }
  try {
    await mongoose.connection.db.dropCollection("drafts");
    console.log("[MongoDB] Removed legacy 'drafts' collection.");
  } catch {
    // Collection does not exist — already clean
  }
  try {
    const res = await VmRecord.updateMany(
      { "acceptance.signatureDataUrl": { $exists: true } },
      { $unset: { "acceptance.signatureDataUrl": "" } }
    );
    if (res.modifiedCount > 0) {
      console.log(`[MongoDB] Removed stored signature data from ${res.modifiedCount} existing record(s).`);
    }
  } catch {
    // non-fatal
  }
}

mongoose
  .connect(MONGO_URI)
  .then(async (conn) => {
    console.log(`[MongoDB] Connected: ${conn.connection.host}/${conn.connection.name}`);
    await cleanLegacyArtifacts();
    app.listen(PORT, () => {
      console.log(`[Backend] DHS Portal API running on http://localhost:${PORT}/api`);
    });
  })
  .catch((err) => {
    console.error("[MongoDB] Connection failed:", err.message);
    process.exit(1);
  });
