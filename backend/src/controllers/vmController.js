import { nanoid } from "nanoid";
import { VmRecord } from "../models/VmRecord.js";
import { Draft } from "../models/Draft.js";

function toClientRecord(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : doc;
  return {
    ...obj,
    id: obj.recordId,
  };
}

function generateRecordId() {
  const datePart = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  return `VM-${datePart}-${nanoid(4).toUpperCase()}`;
}

async function checkDuplicatePublicIps(vms = [], excludeRecordId = "") {
  const ips = (vms || [])
    .map((v) => String(v.publicIp || "").trim())
    .filter(Boolean);

  if (ips.length === 0) return null;

  const query = {
    "vms.publicIp": { $in: ips },
  };
  if (excludeRecordId) {
    query.recordId = { $ne: excludeRecordId };
  }

  const conflict = await VmRecord.findOne(query, { recordId: 1, "vms.publicIp": 1 }).lean();
  if (!conflict) return null;

  const matchedIp = ips.find((ip) =>
    (conflict.vms || []).some(
      (v) => String(v.publicIp || "").trim().toLowerCase() === ip.toLowerCase()
    )
  );
  return { ip: matchedIp || ips[0], recordId: conflict.recordId };
}

export async function listVms(_req, res, next) {
  try {
    const docs = await VmRecord.find().sort({ updatedAt: -1 }).lean();
    res.json({ data: docs.map(toClientRecord) });
  } catch (err) {
    next(err);
  }
}

export async function getVmById(req, res, next) {
  try {
    const doc = await VmRecord.findOne({ recordId: req.params.id.toUpperCase() }).lean();
    if (!doc) return res.status(404).json({ error: "Record not found" });
    res.json({ data: toClientRecord(doc) });
  } catch (err) {
    next(err);
  }
}

export async function saveVm(req, res, next) {
  try {
    const body = req.body || {};
    const recordId = String(body.id || body.recordId || "").trim().toUpperCase() || generateRecordId();

    const dup = await checkDuplicatePublicIps(body.vms, recordId);
    if (dup) {
      return res.status(409).json({
        error: `Duplicate Public IP (${dup.ip}) already exists in record ${dup.recordId}`,
      });
    }

    const updateDoc = {
      recordId,
      status: body.status || "DRAFT",
      shareRevoked: Boolean(body.shareRevoked),
      shareExpiresAt: Number(body.shareExpiresAt || 0),
      sharePasswordHash: String(body.sharePasswordHash || ""),
      shareLockPrefilled: body.shareLockPrefilled !== false,
      shareSections: body.shareSections || {
        customer: true,
        vms: false,
        security: false,
        acceptance: false,
      },
      customer: body.customer || {},
      vms: Array.isArray(body.vms) && body.vms.length > 0 ? body.vms : [{}],
      security: body.security || {},
      acceptance: body.acceptance || {},
    };

    if (body.shareToken) {
      updateDoc.shareToken = String(body.shareToken).trim();
    }

    const saved = await VmRecord.findOneAndUpdate(
      { recordId },
      { $set: updateDoc },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    ).lean();

    res.status(200).json({ data: toClientRecord(saved) });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ error: "Duplicate recordId or shareToken detected" });
    }
    next(err);
  }
}

export async function updateVmStatus(req, res, next) {
  try {
    const { status } = req.body || {};
    const updated = await VmRecord.findOneAndUpdate(
      { recordId: req.params.id.toUpperCase() },
      { $set: { status } },
      { new: true, runValidators: true }
    ).lean();

    if (!updated) return res.status(404).json({ error: "Record not found" });
    res.json({ data: toClientRecord(updated) });
  } catch (err) {
    next(err);
  }
}

export async function updateVmShare(req, res, next) {
  try {
    const {
      shareToken,
      shareRevoked,
      shareExpiresAt,
      sharePasswordHash,
      shareLockPrefilled,
      shareSections,
      status,
    } = req.body || {};

    const patch = {};
    if (shareToken !== undefined) patch.shareToken = String(shareToken).trim();
    if (shareRevoked !== undefined) patch.shareRevoked = Boolean(shareRevoked);
    if (shareExpiresAt !== undefined) patch.shareExpiresAt = Number(shareExpiresAt || 0);
    if (sharePasswordHash !== undefined) patch.sharePasswordHash = String(sharePasswordHash || "");
    if (shareLockPrefilled !== undefined) patch.shareLockPrefilled = Boolean(shareLockPrefilled);
    if (shareSections !== undefined) patch.shareSections = shareSections;
    if (status !== undefined) patch.status = status;

    const updated = await VmRecord.findOneAndUpdate(
      { recordId: req.params.id.toUpperCase() },
      { $set: patch },
      { new: true }
    ).lean();

    if (!updated) return res.status(404).json({ error: "Record not found" });
    res.json({ data: toClientRecord(updated) });
  } catch (err) {
    next(err);
  }
}

export async function deleteVm(req, res, next) {
  try {
    const deleted = await VmRecord.findOneAndDelete({
      recordId: req.params.id.toUpperCase(),
    }).lean();
    if (!deleted) return res.status(404).json({ error: "Record not found" });
    res.json({ data: { deletedId: deleted.recordId } });
  } catch (err) {
    next(err);
  }
}

export async function deleteAllVms(_req, res, next) {
  try {
    await VmRecord.deleteMany({});
    await Draft.deleteMany({});
    res.json({ data: { cleared: true } });
  } catch (err) {
    next(err);
  }
}

// === Draft Endpoints (MongoDB instead of localStorage) ===
export async function getDraft(_req, res, next) {
  try {
    const doc = await Draft.findOne({ key: "admin_default" }).lean();
    if (!doc) return res.json({ data: null });
    res.json({ data: { report: doc.report, savedAt: doc.savedAt } });
  } catch (err) {
    next(err);
  }
}

export async function saveDraft(req, res, next) {
  try {
    const { report } = req.body || {};
    if (!report) return res.status(400).json({ error: "report is required" });
    const doc = await Draft.findOneAndUpdate(
      { key: "admin_default" },
      { $set: { report, savedAt: new Date() } },
      { new: true, upsert: true }
    ).lean();
    res.json({ data: { report: doc.report, savedAt: doc.savedAt } });
  } catch (err) {
    next(err);
  }
}

export async function clearDraft(_req, res, next) {
  try {
    await Draft.deleteOne({ key: "admin_default" });
    res.json({ data: { cleared: true } });
  } catch (err) {
    next(err);
  }
}

// === Public Sales Share Endpoints ===
export async function getByShareToken(req, res, next) {
  try {
    const record = await VmRecord.findOne({ shareToken: req.params.token }).lean();
    if (!record) {
      return res.status(404).json({ error: "Share link not found" });
    }
    if (record.shareRevoked) {
      return res.status(403).json({ error: "This share link has been revoked by Admin" });
    }
    if (record.shareExpiresAt && Date.now() > record.shareExpiresAt) {
      return res.status(410).json({ error: "This share link has expired" });
    }

    res.json({
      data: {
        kind: "SHARE",
        token: record.shareToken,
        report: toClientRecord(record),
        editableSections: record.shareSections || { customer: true },
        lockPrefilled: record.shareLockPrefilled !== false,
        expiresAt: record.shareExpiresAt || 0,
        pwHash: record.sharePasswordHash || "",
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function submitSalesUpdate(req, res, next) {
  try {
    const record = await VmRecord.findOne({ shareToken: req.params.token });
    if (!record) {
      return res.status(404).json({ error: "Share link not found" });
    }
    if (record.shareRevoked) {
      return res.status(403).json({ error: "This share link has been revoked by Admin" });
    }
    if (record.shareExpiresAt && Date.now() > record.shareExpiresAt) {
      return res.status(410).json({ error: "This share link has expired" });
    }

    const incoming = req.body?.report || req.body || {};
    const allowed = record.shareSections || { customer: true };

    if (allowed.customer && incoming.customer) {
      const existingCust = record.customer?.toObject ? record.customer.toObject() : record.customer || {};
      const nextCust = { ...existingCust };
      Object.keys(incoming.customer).forEach((k) => {
        const val = incoming.customer[k];
        if (record.shareLockPrefilled && !Array.isArray(existingCust[k]) && String(existingCust[k] || "").trim()) {
          return; // preserve locked pre-filled field
        }
        nextCust[k] = val;
      });
      record.customer = nextCust;
    }

    if (allowed.vms && Array.isArray(incoming.vms) && incoming.vms.length > 0) {
      record.vms = incoming.vms;
    }

    if (allowed.security && incoming.security) {
      const existingSec = record.security?.toObject ? record.security.toObject() : record.security || {};
      record.security = { ...existingSec, ...incoming.security };
    }

    if (allowed.acceptance && incoming.acceptance) {
      const existingAcc = record.acceptance?.toObject ? record.acceptance.toObject() : record.acceptance || {};
      record.acceptance = { ...existingAcc, ...incoming.acceptance };
    }

    record.status = "SUBMITTED";
    await record.save();

    res.json({ data: toClientRecord(record) });
  } catch (err) {
    next(err);
  }
}
