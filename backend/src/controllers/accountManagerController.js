import PortalSettings from "../models/PortalSettings.js";

const SETTINGS_KEY = "account_managers";

function formatResponse(doc) {
  return {
    initialized: Boolean(doc),
    managers: Array.isArray(doc?.managers) ? doc.managers : [],
    allowNormalUsersAdd:
      typeof doc?.allowNormalUsersAdd === "boolean" ? doc.allowNormalUsersAdd : true,
  };
}

export async function getAccountManagers(req, res) {
  try {
    const doc = await PortalSettings.findOne({ key: SETTINGS_KEY }).lean();
    res.json({ data: formatResponse(doc) });
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to load account managers" });
  }
}

export async function seedAccountManagers(req, res) {
  try {
    const incoming = Array.isArray(req.body?.managers) ? req.body.managers : [];
    const cleaned = incoming
      .map((m) => ({
        name: String(m?.name || "").trim(),
        email: String(m?.email || "").trim(),
      }))
      .filter((m) => m.name && m.email);

    const doc = await PortalSettings.findOneAndUpdate(
      { key: SETTINGS_KEY },
      {
        $setOnInsert: {
          key: SETTINGS_KEY,
          managers: cleaned,
          allowNormalUsersAdd: true,
        },
      },
      { upsert: true, new: true }
    ).lean();

    res.json({ data: formatResponse(doc) });
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to initialize account managers" });
  }
}

export async function addAccountManager(req, res) {
  try {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim();
    if (!name || !email) {
      return res.status(400).json({ error: "Manager name and email are required." });
    }

    let doc = await PortalSettings.findOne({ key: SETTINGS_KEY });
    if (!doc) {
      doc = await PortalSettings.create({
        key: SETTINGS_KEY,
        managers: [],
        allowNormalUsersAdd: true,
      });
    }

    const isSuper = req.user?.role === "SUPER_USER";
    if (!isSuper && doc.allowNormalUsersAdd === false) {
      return res
        .status(403)
        .json({ error: "Adding managers is currently disabled by Super Admin." });
    }

    const lowerEmail = email.toLowerCase();
    const idx = doc.managers.findIndex(
      (m) => String(m.email || "").toLowerCase() === lowerEmail
    );
    if (idx >= 0) {
      doc.managers[idx] = { name, email };
    } else {
      doc.managers.push({ name, email });
    }

    await doc.save();
    res.json({ data: formatResponse(doc) });
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to add account manager" });
  }
}

export async function deleteAccountManager(req, res) {
  try {
    const email = String(req.query?.email || req.body?.email || "").trim();
    if (!email) {
      return res.status(400).json({ error: "Manager email is required." });
    }

    const doc = await PortalSettings.findOne({ key: SETTINGS_KEY });
    if (!doc) {
      return res.json({ data: formatResponse(null) });
    }

    const isSuper = req.user?.role === "SUPER_USER";
    if (!isSuper && doc.allowNormalUsersAdd === false) {
      return res
        .status(403)
        .json({ error: "Removing managers is currently disabled by Super Admin." });
    }

    const lowerEmail = email.toLowerCase();
    doc.managers = doc.managers.filter(
      (m) => String(m.email || "").toLowerCase() !== lowerEmail
    );
    await doc.save();

    res.json({ data: formatResponse(doc) });
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to remove account manager" });
  }
}

export async function updateAccountManagerPermission(req, res) {
  try {
    const allow = Boolean(req.body?.allowNormalUsersAdd);
    const doc = await PortalSettings.findOneAndUpdate(
      { key: SETTINGS_KEY },
      {
        $set: { allowNormalUsersAdd: allow },
        $setOnInsert: { key: SETTINGS_KEY, managers: [] },
      },
      { upsert: true, new: true }
    ).lean();

    res.json({ data: formatResponse(doc) });
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to update permission" });
  }
}
