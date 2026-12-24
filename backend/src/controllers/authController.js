import { PortalUser } from "../models/PortalUser.js";
import {
  getEnvRoleLists,
  signSessionToken,
  verifyGoogleIdToken,
  verifyPasswordCredentials,
} from "../utils/authTokens.js";

function serializePortalUser(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : doc;
  return {
    id: String(obj._id),
    email: obj.email,
    name: obj.name || obj.email,
    username: obj.name || obj.email,
    picture: obj.picture || "",
    role: obj.role || "PENDING",
    status: obj.status || "PENDING",
    requestedRole: obj.requestedRole || "",
    authProvider: obj.authProvider || "google",
    approvedBy: obj.approvedBy || "",
    approvedAt: obj.approvedAt || null,
    lastLoginAt: obj.lastLoginAt || null,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
}

export function getAuthConfig(req, res) {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
  res.json({
    data: {
      googleEnabled: Boolean(clientId),
      googleClientId: clientId,
    },
  });
}

export async function googleLogin(req, res) {
  try {
    const credential = String(req.body?.credential || "").trim();
    if (!credential) {
      return res.status(400).json({ error: "Missing Google sign-in credential." });
    }

    const googleClientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
    const profile = await verifyGoogleIdToken(credential, googleClientId);
    const { superAdminEmails, adminEmails } = getEnvRoleLists();
    const now = new Date();

    let doc = await PortalUser.findOne({ email: profile.email });

    if (superAdminEmails.has(profile.email)) {
      if (!doc) {
        doc = await PortalUser.create({
          email: profile.email,
          name: profile.name,
          picture: profile.picture,
          googleSub: profile.sub,
          role: "SUPER_USER",
          status: "APPROVED",
          authProvider: "google",
          approvedBy: "ENV_CONFIG",
          approvedAt: now,
          lastLoginAt: now,
        });
      } else {
        doc.name = profile.name || doc.name;
        doc.picture = profile.picture || doc.picture;
        doc.googleSub = profile.sub || doc.googleSub;
        doc.role = "SUPER_USER";
        doc.status = "APPROVED";
        doc.lastLoginAt = now;
        await doc.save();
      }
    } else if (adminEmails.has(profile.email)) {
      if (!doc) {
        doc = await PortalUser.create({
          email: profile.email,
          name: profile.name,
          picture: profile.picture,
          googleSub: profile.sub,
          role: "USER",
          status: "APPROVED",
          authProvider: "google",
          approvedBy: "ENV_CONFIG",
          approvedAt: now,
          lastLoginAt: now,
        });
      } else {
        doc.name = profile.name || doc.name;
        doc.picture = profile.picture || doc.picture;
        doc.googleSub = profile.sub || doc.googleSub;
        if (doc.status === "PENDING") {
          doc.role = "USER";
          doc.status = "APPROVED";
          doc.approvedBy = "ENV_CONFIG";
          doc.approvedAt = now;
        }
        doc.lastLoginAt = now;
        await doc.save();
      }
    } else if (doc) {
      doc.name = profile.name || doc.name;
      doc.picture = profile.picture || doc.picture;
      doc.googleSub = profile.sub || doc.googleSub;
      doc.lastLoginAt = now;
      await doc.save();
    } else {
      // First-time unknown user -> strictly PENDING until Super Admin approves
      doc = await PortalUser.create({
        email: profile.email,
        name: profile.name,
        picture: profile.picture,
        googleSub: profile.sub,
        role: "PENDING",
        status: "PENDING",
        requestedRole: "",
        authProvider: "google",
        lastLoginAt: now,
      });
      console.log(`[Auth] New Google user pending Super Admin approval: ${profile.email}`);
    }

    const user = {
      ...serializePortalUser(doc),
      provider: "google",
    };

    const token = signSessionToken({
      sub: user.email,
      email: user.email,
      name: user.name,
      username: user.name,
      picture: user.picture,
      role: user.role,
      status: user.status,
      provider: "google",
    });

    res.json({ data: { token, user } });
  } catch (err) {
    console.error("[Auth] Google login failed:", err.message);
    res.status(401).json({ error: err.message || "Google sign-in failed." });
  }
}

export function passwordLogin(req, res) {
  const { username, password } = req.body || {};
  const matched = verifyPasswordCredentials(username, password);
  if (!matched) {
    return res.status(401).json({ error: "Invalid username or password." });
  }
  const token = signSessionToken({
    sub: matched.username,
    email: "",
    username: matched.username,
    name: matched.name,
    role: matched.role,
    status: "APPROVED",
    provider: "password",
  });
  res.json({ data: { token, user: matched } });
}

export function getMe(req, res) {
  const user = req.user;
  // Issue fresh token reflecting live DB role/status (important when Super Admin just approved a PENDING user)
  const token = signSessionToken({
    sub: user.email || user.username,
    email: user.email || "",
    username: user.username,
    name: user.name,
    picture: user.picture || "",
    role: user.role,
    status: user.status,
    provider: user.provider,
  });
  res.json({ data: { user, token } });
}

export async function setRequestedRole(req, res) {
  try {
    if (req.user?.provider !== "google" || !req.user?.email) {
      return res.status(400).json({ error: "Only pending Google accounts can submit a team hint." });
    }
    if (req.user.status !== "PENDING") {
      return res.status(400).json({ error: "Account is no longer pending approval." });
    }
    const hint = String(req.body?.requestedRole || "").trim();
    if (!["", "SALES", "USER"].includes(hint)) {
      return res.status(400).json({ error: "Invalid requested role hint." });
    }
    const doc = await PortalUser.findOneAndUpdate(
      { email: req.user.email, status: "PENDING" },
      { $set: { requestedRole: hint } },
      { new: true }
    );
    if (!doc) return res.status(404).json({ error: "Pending account not found." });
    res.json({ data: { ...serializePortalUser(doc), provider: "google" } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function listUsers(req, res) {
  try {
    const docs = await PortalUser.find().sort({ createdAt: -1 }).lean();
    // Put PENDING users first so Super Admin sees access requests immediately at the top
    const rank = { PENDING: 0, APPROVED: 1, DISABLED: 2 };
    const sorted = docs
      .map(serializePortalUser)
      .sort((a, b) => {
        const diff = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
        if (diff !== 0) return diff;
        return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      });
    res.json({ data: sorted });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function createOrPreApproveUser(req, res) {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const name = String(req.body?.name || "").trim();
    const role = String(req.body?.role || "SALES").trim();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "Enter a valid email address." });
    }
    if (!["SALES", "USER", "SUPER_USER"].includes(role)) {
      return res.status(400).json({ error: "Role must be SALES, USER, or SUPER_USER." });
    }

    const approver = req.user.email || req.user.username || "Super Admin";
    const now = new Date();
    let doc = await PortalUser.findOne({ email });
    if (doc) {
      doc.role = role;
      doc.status = "APPROVED";
      if (name) doc.name = name;
      doc.approvedBy = approver;
      doc.approvedAt = now;
      await doc.save();
    } else {
      doc = await PortalUser.create({
        email,
        name: name || email.split("@")[0],
        role,
        status: "APPROVED",
        authProvider: "google",
        approvedBy: approver,
        approvedAt: now,
      });
    }
    console.log(`[Auth] Super Admin (${approver}) pre-approved ${email} as ${role}`);
    res.status(201).json({ data: serializePortalUser(doc) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function updateUserAccess(req, res) {
  try {
    const doc = await PortalUser.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: "User not found." });

    const { role, status } = req.body || {};
    const isSelf = req.user.email && doc.email === req.user.email.toLowerCase();

    if (isSelf && (status === "DISABLED" || (role && role !== "SUPER_USER"))) {
      return res.status(400).json({ error: "You cannot disable or demote your own Super Admin account." });
    }

    const approver = req.user.email || req.user.username || "Super Admin";

    if (status) {
      if (!["PENDING", "APPROVED", "DISABLED"].includes(status)) {
        return res.status(400).json({ error: "Invalid status value." });
      }
      doc.status = status;
      if (status === "APPROVED") {
        doc.approvedBy = approver;
        doc.approvedAt = new Date();
      }
    }

    if (role) {
      if (!["PENDING", "SALES", "USER", "SUPER_USER"].includes(role)) {
        return res.status(400).json({ error: "Invalid role value." });
      }
      doc.role = role;
      if (["SALES", "USER", "SUPER_USER"].includes(role) && !status) {
        doc.status = "APPROVED";
        doc.approvedBy = approver;
        doc.approvedAt = new Date();
      }
    }

    await doc.save();
    console.log(`[Auth] Super Admin (${approver}) updated ${doc.email} -> ${doc.status} / ${doc.role}`);
    res.json({ data: serializePortalUser(doc) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function deleteUser(req, res) {
  try {
    const doc = await PortalUser.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: "User not found." });

    const isSelf = req.user.email && doc.email === req.user.email.toLowerCase();
    if (isSelf) {
      return res.status(400).json({ error: "You cannot delete your own Super Admin account." });
    }

    await PortalUser.findByIdAndDelete(req.params.id);
    res.json({ data: { deleted: req.params.id, email: doc.email } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
