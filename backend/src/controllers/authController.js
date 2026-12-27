import bcrypt from "bcryptjs";
import { PortalUser } from "../models/PortalUser.js";
import LoginLog from "../models/LoginLog.js";
import PortalSettings from "../models/PortalSettings.js";
import {
  getEnvRoleLists,
  signSessionToken,
  verifyGoogleIdToken,
  verifyPasswordCredentials,
} from "../utils/authTokens.js";
import {
  ensureOwnerOnGoogleLogin,
  ensureOwnerOnLocalLogin,
  isOwnerEmail,
  resolveOwnerDisplayName,
} from "../utils/ownerBootstrap.js";

const normalizeRole = (role) => {
  const r = String(role || "").toUpperCase();
  if (r === "SUPER_ADMIN") return "SUPER_USER";
  if (r === "SYSTEM_ADMIN") return "USER";
  return r;
};

function serializePortalUser(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : doc;
  const email = String(obj.email || "").trim().toLowerCase();
  const owner = Boolean(obj.isPrimarySuperAdmin) || isOwnerEmail(email);
  const role = owner ? "SUPER_USER" : normalizeRole(obj.role || "PENDING");
  const status = owner ? "APPROVED" : obj.status || "PENDING";
  const isSuper = role === "SUPER_USER";
  const ownerDisplayName = owner
    ? resolveOwnerDisplayName({ existingName: obj.name || obj.fullName || "" })
    : "";

  return {
    id: String(obj._id),
    _id: String(obj._id),
    email,
    name: owner ? ownerDisplayName : obj.name || obj.fullName || obj.username || email,
    fullName: owner ? ownerDisplayName : obj.fullName || obj.name || "",
    username: obj.username || (owner ? ownerDisplayName : obj.name || email),
    picture: "",
    role,
    status,
    isPrimarySuperAdmin: owner,
    canDeleteAll: Boolean(owner || isSuper || obj.canDeleteAll),
    canDeleteDelivered: Boolean(owner || isSuper || obj.canDeleteDelivered),
    requestedTeam: obj.requestedTeam || "None",
    requestedRole: obj.requestedRole || "",
    authProvider: obj.authProvider || "google",
    approvedBy: obj.approvedBy || "",
    approvedAt: obj.approvedAt || null,
    lastLoginAt: obj.lastLoginAt || null,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
}

async function recordAuthLog({ user, email, username = "", authProvider, loginStatus, req }) {
  try {
    const cleanEmail = String(email || user?.email || "").trim().toLowerCase();
    const cleanUsername = String(username || user?.username || "").trim();
    const filter = cleanEmail
      ? { email: cleanEmail }
      : cleanUsername
      ? { username: cleanUsername }
      : { email: "unknown" };

    await LoginLog.findOneAndUpdate(
      filter,
      {
        $set: {
          userId: user?._id || null,
          email: cleanEmail || cleanUsername || "unknown",
          username: cleanUsername,
          authProvider: authProvider === "google" ? "google" : "local",
          roleAtLogin: user?.role || "UNASSIGNED",
          loginStatus,
          ipAddress: req.ip || req.headers["x-forwarded-for"] || "",
          loginAt: new Date(),
        },
        $inc: { loginCount: 1 },
      },
      { upsert: true, returnDocument: "after" }
    );
  } catch (err) {
    console.error("[LoginLog Error]", err.message);
  }
}

export async function getAuthConfig(req, res) {
  try {
    const clientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
    const flags = await PortalSettings.findOne({ key: "portal_feature_flags" }).lean();
    const googleSignInEnabled = flags?.googleSignInEnabled !== false;
    const liveStorageSyncEnabled = flags?.liveStorageSyncEnabled !== false;
    res.json({
      data: {
        googleEnabled: Boolean(clientId) && googleSignInEnabled,
        googleSignInEnabled,
        liveStorageSyncEnabled,
        googleClientId: googleSignInEnabled ? clientId : "",
      },
    });
  } catch (err) {
    const clientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
    res.json({
      data: {
        googleEnabled: Boolean(clientId),
        googleSignInEnabled: true,
        liveStorageSyncEnabled: true,
        googleClientId: clientId,
      },
    });
  }
}

export async function googleLogin(req, res) {
  try {
    const flags = await PortalSettings.findOne({ key: "portal_feature_flags" }).lean();
    if (flags?.googleSignInEnabled === false) {
      return res.status(403).json({
        error: "Google Sign-In is currently disabled by the Super Admin.",
      });
    }

    const credential = String(req.body?.credential || "").trim();
    if (!credential) {
      return res.status(400).json({ error: "Missing Google sign-in credential." });
    }

    const googleClientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
    const profile = await verifyGoogleIdToken(credential, googleClientId);
    const { superAdminEmails, adminEmails } = getEnvRoleLists();
    const now = new Date();

    let doc = null;

    if (isOwnerEmail(profile.email)) {
      doc = await ensureOwnerOnGoogleLogin({
        email: profile.email,
        googleSub: profile.sub,
        name: profile.name || "",
      });
    } else {
      doc = await PortalUser.findOne({ email: profile.email });

      if (superAdminEmails.has(profile.email)) {
        if (!doc) {
          doc = await PortalUser.create({
            email: profile.email,
            name: profile.name,
            fullName: profile.name,
            googleSub: profile.sub,
            role: "SUPER_USER",
            status: "APPROVED",
            canDeleteAll: true,
            canDeleteDelivered: true,
            authProvider: "google",
            approvedBy: "ENV_CONFIG",
            approvedAt: now,
            lastLoginAt: now,
          });
        } else {
          doc.name = profile.name || doc.name;
          doc.fullName = profile.name || doc.fullName || doc.name;
          doc.googleSub = profile.sub || doc.googleSub;
          doc.role = "SUPER_USER";
          doc.status = "APPROVED";
          doc.canDeleteAll = true;
          doc.canDeleteDelivered = true;
          doc.lastLoginAt = now;
          await doc.save();
        }
      } else if (adminEmails.has(profile.email)) {
        if (!doc) {
          doc = await PortalUser.create({
            email: profile.email,
            name: profile.name,
            fullName: profile.name,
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
          doc.fullName = profile.name || doc.fullName || doc.name;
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
        doc.fullName = profile.name || doc.fullName || doc.name;
        doc.googleSub = profile.sub || doc.googleSub;
        doc.lastLoginAt = now;
        await doc.save();
      } else {
        // First-time unknown user -> strictly PENDING until Super Admin approves
        doc = await PortalUser.create({
          email: profile.email,
          name: profile.name,
          fullName: profile.name,
          googleSub: profile.sub,
          role: "PENDING",
          status: "PENDING",
          requestedRole: "",
          authProvider: "google",
          lastLoginAt: now,
        });
      }
    }

    const user = {
      ...serializePortalUser(doc),
      provider: "google",
    };

    await recordAuthLog({
      user: doc,
      email: user.email,
      username: user.username,
      authProvider: "google",
      loginStatus:
        user.status === "APPROVED"
          ? "SUCCESS"
          : user.status === "DISABLED"
          ? "DISABLED"
          : "PENDING",
      req,
    });

    const token = signSessionToken({
      id: user.id,
      sub: user.email,
      email: user.email,
      name: user.name,
      username: user.username,
      picture: "",
      role: user.role,
      status: user.status,
      isPrimarySuperAdmin: user.isPrimarySuperAdmin,
      provider: "google",
    });

    res.json({ data: { token, user }, ok: true, status: user.status, token, user });
  } catch (err) {
    console.error("[Auth] Google login failed:", err.message);
    res.status(401).json({ error: err.message || "Google sign-in failed." });
  }
}

export async function passwordLogin(req, res) {
  try {
    const rawUser = req.body?.username ?? req.body?.email ?? "";
    const identifier = String(rawUser).trim();
    const password = String(req.body?.password || "");

    if (!identifier || !password) {
      return res.status(400).json({ error: "Please enter both username and password." });
    }

    // 1. Project Owner auto-bootstrap / password login (works on fresh empty DB & any browser)
    const ownerDoc = await ensureOwnerOnLocalLogin({
      identifier,
      password,
      hashPassword: (plain) => bcrypt.hash(plain, 10),
      verifyPassword: (plain, hash) => bcrypt.compare(plain, hash),
    });

    if (ownerDoc) {
      const user = {
        ...serializePortalUser(ownerDoc),
        provider: "local",
      };
      await recordAuthLog({
        user: ownerDoc,
        email: user.email,
        username: user.username,
        authProvider: "local",
        loginStatus: "SUCCESS",
        req,
      });
      const token = signSessionToken({
        id: user.id,
        sub: user.email,
        email: user.email,
        username: user.username,
        name: user.name,
        picture: "",
        role: "SUPER_USER",
        status: "APPROVED",
        isPrimarySuperAdmin: true,
        provider: "local",
      });
      return res.json({
        ok: true,
        status: "APPROVED",
        token,
        user,
        data: { status: "APPROVED", token, user },
      });
    }

    // 2. MongoDB local user lookup (email or username)
    const lowerId = identifier.toLowerCase();
    const dbUser = await PortalUser.findOne({
      $or: [{ email: lowerId }, { username: identifier }, { username: lowerId }],
    });

    if (dbUser && dbUser.passwordHash) {
      const valid = await bcrypt.compare(password, dbUser.passwordHash);
      if (valid) {
        if (dbUser.status === "DISABLED") {
          await recordAuthLog({
            user: dbUser,
            email: dbUser.email,
            username: dbUser.username,
            authProvider: "local",
            loginStatus: "DISABLED",
            req,
          });
          return res.status(403).json({
            ok: false,
            status: "DISABLED",
            error: "Your account has been disabled by the Super Admin.",
          });
        }

        if (dbUser.status === "PENDING") {
          await recordAuthLog({
            user: dbUser,
            email: dbUser.email,
            username: dbUser.username,
            authProvider: "local",
            loginStatus: "PENDING",
            req,
          });
          const pendingPayload = {
            status: "PENDING",
            alreadyRequested: true,
            email: dbUser.email,
            message:
              "Request Already Sent! Your account is still waiting for Super Admin approval.",
          };
          return res.status(202).json({
            ok: true,
            data: pendingPayload,
            ...pendingPayload,
          });
        }

        dbUser.lastLoginAt = new Date();
        await dbUser.save();

        const user = {
          ...serializePortalUser(dbUser),
          provider: "local",
        };
        await recordAuthLog({
          user: dbUser,
          email: user.email,
          username: user.username,
          authProvider: "local",
          loginStatus: "SUCCESS",
          req,
        });

        const token = signSessionToken({
          id: user.id,
          sub: user.email || user.id,
          email: user.email,
          username: user.username,
          name: user.name,
          picture: "",
          role: user.role,
          status: user.status,
          isPrimarySuperAdmin: user.isPrimarySuperAdmin,
          provider: "local",
        });

        return res.json({
          ok: true,
          status: "APPROVED",
          token,
          user,
          data: { status: "APPROVED", token, user },
        });
      }
    }

    // 3. Fallback to legacy .env static credentials (ADMIN_USER / SUPER_USER / SALES_USER)
    const matched = verifyPasswordCredentials(identifier, password);
    if (matched) {
      const userObj = {
        ...matched,
        picture: "",
        isPrimarySuperAdmin: false,
        canDeleteAll: matched.role === "SUPER_USER",
        canDeleteDelivered: matched.role === "SUPER_USER",
      };
      const token = signSessionToken({
        id: "",
        sub: matched.username,
        email: "",
        username: matched.username,
        name: matched.name,
        picture: "",
        role: matched.role,
        status: "APPROVED",
        isPrimarySuperAdmin: false,
        provider: "password",
      });
      return res.json({
        ok: true,
        status: "APPROVED",
        token,
        user: userObj,
        data: { status: "APPROVED", token, user: userObj },
      });
    }

    await recordAuthLog({
      email: lowerId,
      username: identifier,
      authProvider: "local",
      loginStatus: "FAILED",
      req,
    });
    return res.status(401).json({ ok: false, error: "Invalid username or password." });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || "Login failed." });
  }
}

export function getMe(req, res) {
  const user = req.user;
  // Issue fresh token reflecting live DB role/status (important when Super Admin just approved a PENDING user)
  const token = signSessionToken({
    id: user.id || "",
    sub: user.email || user.username,
    email: user.email || "",
    username: user.username,
    name: user.name,
    picture: "",
    role: user.role,
    status: user.status,
    isPrimarySuperAdmin: Boolean(user.isPrimarySuperAdmin),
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
      { returnDocument: "after" }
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
    // Put PENDING users first so Super Admin sees access requests immediately, then Project Owner, then APPROVED, then DISABLED
    const rank = { PENDING: 0, APPROVED: 1, DISABLED: 2 };
    const sorted = docs
      .map(serializePortalUser)
      .sort((a, b) => {
        const diff = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
        if (diff !== 0) return diff;
        if (a.isPrimarySuperAdmin !== b.isPrimarySuperAdmin) {
          return a.isPrimarySuperAdmin ? -1 : 1;
        }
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
    const name = String(req.body?.name || req.body?.fullName || "").trim();
    const username = String(req.body?.username || "").trim();
    const password = String(req.body?.password || "").trim();
    const role = String(req.body?.role || "SALES").trim();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "Enter a valid email address." });
    }
    if (!["SALES", "USER", "SUPER_USER"].includes(role)) {
      return res.status(400).json({ error: "Role must be SALES, USER, or SUPER_USER." });
    }

    if (username) {
      const taken = await PortalUser.findOne({ username, email: { $ne: email } }).lean();
      if (taken) {
        return res
          .status(409)
          .json({ error: "This username is already in use by another account." });
      }
    }

    const approver = req.user.email || req.user.username || "Super Admin";
    const now = new Date();
    const passwordHash = password ? await bcrypt.hash(password, 10) : null;

    let doc = await PortalUser.findOne({ email });
    if (doc) {
      doc.role = role;
      doc.status = "APPROVED";
      if (name) {
        doc.name = name;
        doc.fullName = name;
      }
      if (username) doc.username = username;
      if (passwordHash) {
        doc.passwordHash = passwordHash;
        doc.authProvider = "local";
      }
      doc.approvedBy = approver;
      doc.approvedAt = now;
      await doc.save();
    } else {
      const createData = {
        email,
        name: name || email.split("@")[0],
        fullName: name || email.split("@")[0],
        role,
        status: "APPROVED",
        authProvider: passwordHash ? "local" : "google",
        approvedBy: approver,
        approvedAt: now,
      };
      if (username) createData.username = username;
      if (passwordHash) createData.passwordHash = passwordHash;
      doc = await PortalUser.create(createData);
    }

    res.status(201).json({ data: serializePortalUser(doc) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

export async function updateUserAccess(req, res) {
  try {
    const doc = await PortalUser.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: "User not found." });

    const { role, status, canDeleteAll, canDeleteDelivered } = req.body || {};
    const isSelf = req.user.email && doc.email === req.user.email.toLowerCase();

    if (isSelf && (status === "DISABLED" || (role && role !== "SUPER_USER"))) {
      return res
        .status(400)
        .json({ error: "You cannot disable or demote your own Super Admin account." });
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

    if (typeof canDeleteAll === "boolean") {
      doc.canDeleteAll = canDeleteAll;
    }
    if (typeof canDeleteDelivered === "boolean") {
      doc.canDeleteDelivered = canDeleteDelivered;
    }

    await doc.save();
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
