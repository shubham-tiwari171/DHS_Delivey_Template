import express from "express";
import bcrypt from "bcryptjs";
import { OAuth2Client } from "google-auth-library";
import User from "../models/User.js";
import LoginLog from "../models/LoginLog.js";
import PortalSettings from "../models/PortalSettings.js";
import {
  authenticateSession,
  requireSuperAdmin,
} from "../middleware/auth.js";
import { enforceOwnerAuthority } from "../middleware/ownerGuard.js";
import {
  signSessionToken,
  verifyPasswordCredentials,
} from "../utils/authTokens.js";
import {
  ensureOwnerOnGoogleLogin,
  ensureOwnerOnLocalLogin,
  isOwnerEmail,
  isOwnerIdentifier,
  resolveOwnerDisplayName,
} from "../utils/ownerBootstrap.js";

const router = express.Router();
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const getSuperAdminEmails = () =>
  (process.env.SUPER_ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

const normalizeRole = (role) => {
  const r = String(role || "").toUpperCase();
  if (r === "SUPER_ADMIN") return "SUPER_USER";
  if (r === "SYSTEM_ADMIN") return "USER";
  return r;
};

const signToken = (user, provider = "") => {
  const email = String(user.email || "").trim().toLowerCase();
  const owner = Boolean(user.isPrimarySuperAdmin) || isOwnerEmail(email);
  const role = owner ? "SUPER_USER" : normalizeRole(user.role || "UNASSIGNED");
  const status = owner ? "APPROVED" : user.status || "APPROVED";
  const ownerDisplayName = owner
    ? resolveOwnerDisplayName({ existingName: user.name || user.fullName || "" })
    : "";
  return signSessionToken({
    id: user._id ? String(user._id) : "",
    sub: email || (user._id ? String(user._id) : user.username || ""),
    email,
    username: user.username || (owner ? ownerDisplayName : user.email || ""),
    name: owner ? ownerDisplayName : user.name || user.fullName || user.username || "",
    picture: "",
    role,
    status,
    isPrimarySuperAdmin: owner,
    provider: provider || user.authProvider || "local",
  });
};

const sanitizeUser = (user) => {
  const email = String(user.email || "").trim().toLowerCase();
  const owner = Boolean(user.isPrimarySuperAdmin) || isOwnerEmail(email);
  const role = owner ? "SUPER_USER" : normalizeRole(user.role);
  const status = owner ? "APPROVED" : user.status;
  const isSuper = role === "SUPER_USER";
  const ownerDisplayName = owner
    ? resolveOwnerDisplayName({ existingName: user.name || user.fullName || "" })
    : "";
  return {
    id: String(user._id),
    _id: String(user._id),
    name: owner ? ownerDisplayName : user.name || user.fullName || user.username || email,
    fullName: owner ? ownerDisplayName : user.fullName || user.name || "",
    email,
    username: user.username || "",
    picture: "",
    authProvider: user.authProvider || "local",
    requestedTeam: user.requestedTeam || "None",
    requestedRole: user.requestedRole || "",
    role,
    status,
    isPrimarySuperAdmin: owner,
    canDeleteAll: Boolean(owner || isSuper || user.canDeleteAll),
    canDeleteDelivered: Boolean(owner || isSuper || user.canDeleteDelivered),
    approvedBy: user.approvedBy || "",
    approvedAt: user.approvedAt || null,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
};

const recordLog = async ({ user, email, username = "", authProvider, loginStatus, req }) => {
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
};

// 1. NORMAL ACCOUNT SIGNUP (Sales Team / Support Team)
router.post("/signup", async (req, res) => {
  try {
    const { fullName, username, email, password, requestedTeam } = req.body || {};
    if (!fullName || !username || !email || !password || !requestedTeam) {
      return res.status(400).json({
        ok: false,
        error: "All fields and team selection are required.",
        message: "All fields and team selection are required.",
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanUsername = String(username).trim();
    const cleanName = String(fullName).trim();

    if (isOwnerEmail(cleanEmail) || isOwnerIdentifier(cleanUsername)) {
      return res.status(403).json({
        ok: false,
        error: "This email or username is reserved for the Project Owner.",
        message: "This email or username is reserved for the Project Owner.",
      });
    }

    const existing = await User.findOne({
      $or: [{ email: cleanEmail }, { username: cleanUsername }],
    });

    if (existing) {
      if (existing.status === "PENDING") {
        const payload = {
          status: "PENDING",
          alreadyRequested: true,
          email: existing.email,
          message:
            "Request Already Sent! An access request for this email or username is already pending Super Admin approval.",
        };
        return res.status(202).json({ ok: true, data: payload, ...payload });
      }
      return res.status(409).json({
        ok: false,
        error: "This email or username is already registered.",
        message: "This email or username is already registered.",
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const requestedRole = requestedTeam === "Sales Team" ? "SALES" : "USER";

    const user = await User.create({
      name: cleanName,
      fullName: cleanName,
      username: cleanUsername,
      email: cleanEmail,
      passwordHash,
      authProvider: "local",
      requestedTeam,
      requestedRole,
      role: "UNASSIGNED",
      status: "PENDING",
    });

    await recordLog({
      user,
      email: cleanEmail,
      username: cleanUsername,
      authProvider: "local",
      loginStatus: "PENDING",
      req,
    });

    const payload = {
      status: "PENDING",
      alreadyRequested: false,
      email: cleanEmail,
      user: sanitizeUser(user),
      message:
        "Account Created & Request Sent! Once the Super Admin assigns your role and approves your request, this page will automatically refresh.",
    };
    return res.status(202).json({ ok: true, data: payload, ...payload });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message, message: err.message });
  }
});

// 2. NORMAL USERNAME / PASSWORD LOGIN (MongoDB local users + Project Owner Auto-Bootstrap)
router.post("/local-login", async (req, res) => {
  try {
    const rawIdentifier = req.body?.username ?? req.body?.email ?? "";
    const password = String(req.body?.password || "");
    const identifier = String(rawIdentifier).trim();
    if (!identifier || !password) {
      return res.status(400).json({ ok: false, error: "Please enter both username and password." });
    }

    // 2a. Project Owner auto-bootstrap / password login (works on fresh empty DB & any browser)
    const ownerDoc = await ensureOwnerOnLocalLogin({
      identifier,
      password,
      hashPassword: (plain) => bcrypt.hash(plain, 10),
      verifyPassword: (plain, hash) => bcrypt.compare(plain, hash),
    });

    if (ownerDoc) {
      await recordLog({
        user: ownerDoc,
        email: ownerDoc.email,
        username: ownerDoc.username,
        authProvider: "local",
        loginStatus: "SUCCESS",
        req,
      });
      const token = signToken(ownerDoc, "local");
      const outUser = sanitizeUser(ownerDoc);
      const payload = { status: "APPROVED", token, user: outUser };
      return res.json({ ok: true, data: payload, ...payload });
    }

    // 2b. Standard MongoDB local user login
    const lowerId = identifier.toLowerCase();
    const user = await User.findOne({
      $or: [{ username: identifier }, { username: lowerId }, { email: lowerId }],
    });

    if (!user || !user.passwordHash) {
      // Optional fallback for legacy .env password credentials
      const envMatched = verifyPasswordCredentials(identifier, password);
      if (envMatched) {
        const token = signSessionToken({
          id: "",
          sub: envMatched.username,
          email: "",
          username: envMatched.username,
          name: envMatched.name,
          picture: "",
          role: envMatched.role,
          status: "APPROVED",
          isPrimarySuperAdmin: false,
          provider: "password",
        });
        const envUser = {
          ...envMatched,
          picture: "",
          isPrimarySuperAdmin: false,
          canDeleteAll: envMatched.role === "SUPER_USER",
          canDeleteDelivered: envMatched.role === "SUPER_USER",
        };
        const payload = { status: "APPROVED", token, user: envUser };
        return res.json({ ok: true, data: payload, ...payload });
      }

      await recordLog({
        email: identifier,
        username: identifier,
        authProvider: "local",
        loginStatus: "FAILED",
        req,
      });
      return res.status(401).json({ ok: false, error: "Invalid username or password." });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      await recordLog({
        user,
        email: user.email,
        username: user.username,
        authProvider: "local",
        loginStatus: "FAILED",
        req,
      });
      return res.status(401).json({ ok: false, error: "Invalid username or password." });
    }

    if (user.status === "DISABLED") {
      await recordLog({
        user,
        email: user.email,
        username: user.username,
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

    if (user.status === "PENDING") {
      await recordLog({
        user,
        email: user.email,
        username: user.username,
        authProvider: "local",
        loginStatus: "PENDING",
        req,
      });
      const payload = {
        status: "PENDING",
        alreadyRequested: true,
        email: user.email,
        message:
          "Request Already Sent! Your account is still waiting for Super Admin approval.",
      };
      return res.status(202).json({ ok: true, data: payload, ...payload });
    }

    user.lastLoginAt = new Date();
    await user.save();

    await recordLog({
      user,
      email: user.email,
      username: user.username,
      authProvider: "local",
      loginStatus: "SUCCESS",
      req,
    });

    const token = signToken(user, "local");
    const payload = { status: "APPROVED", token, user: sanitizeUser(user) };
    return res.json({ ok: true, data: payload, ...payload });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 3. FORGOT PASSWORD (Reset password by verifying registered email + username)
router.post("/forgot-password", async (req, res) => {
  try {
    const { email, username, newPassword } = req.body || {};
    const cleanEmail = String(email || "").trim().toLowerCase();
    const cleanUsername = String(username || "").trim();
    const cleanPass = String(newPassword || "").trim();

    if (!cleanEmail || !cleanUsername || !cleanPass) {
      return res.status(400).json({
        ok: false,
        error: "Please enter your registered email, username, and new password.",
      });
    }
    if (cleanPass.length < 4) {
      return res.status(400).json({
        ok: false,
        error: "New password must be at least 4 characters long.",
      });
    }

    if (isOwnerEmail(cleanEmail) || isOwnerIdentifier(cleanUsername)) {
      return res.status(403).json({
        ok: false,
        error:
          "Project Owner password is protected and cannot be reset here. Update OWNER_PASSWORD in backend .env.",
      });
    }

    const user = await User.findOne({ email: cleanEmail });
    if (!user) {
      return res.status(404).json({
        ok: false,
        error: "No account found with that email address.",
      });
    }

    if (user.isPrimarySuperAdmin) {
      return res.status(403).json({
        ok: false,
        error: "Project Owner account is protected and cannot be modified.",
      });
    }

    if (user.status === "DISABLED") {
      return res.status(403).json({
        ok: false,
        error: "Your account has been disabled by the Super Admin.",
      });
    }

    if (!user.username || user.username.toLowerCase() !== cleanUsername.toLowerCase()) {
      return res.status(400).json({
        ok: false,
        error:
          "Username does not match this email address. Please contact the Super Admin for help.",
      });
    }

    user.passwordHash = await bcrypt.hash(cleanPass, 10);
    await user.save();

    return res.json({
      ok: true,
      data: {
        message: "Password reset successfully! You can now sign in with your new password.",
      },
      message: "Password reset successfully! You can now sign in with your new password.",
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 4. SUPER ADMIN: PRE-APPROVE / DIRECT CREATE USER (Supports optional username & password)
router.post(
  "/admin/pre-approve",
  authenticateSession,
  requireSuperAdmin,
  enforceOwnerAuthority,
  async (req, res) => {
    try {
      const {
        email,
        name = "",
        fullName = "",
        username = "",
        password = "",
        role = "SALES",
      } = req.body || {};
      const cleanEmail = String(email || "").trim().toLowerCase();
      const cleanName = String(name || fullName || "").trim();
      const cleanUsername = String(username || "").trim();
      const cleanPassword = String(password || "").trim();

      if (!cleanEmail || !role) {
        return res.status(400).json({ ok: false, error: "Email and role are required." });
      }

      if (cleanUsername) {
        const taken = await User.findOne({
          username: cleanUsername,
          email: { $ne: cleanEmail },
        });
        if (taken) {
          return res
            .status(409)
            .json({ ok: false, error: "This username is already in use by another account." });
        }
      }

      const approver = req.user?.email || req.user?.username || "Super Admin";
      const updateFields = {
        email: cleanEmail,
        role,
        status: "APPROVED",
        approvedBy: approver,
        approvedAt: new Date(),
      };

      if (cleanName) {
        updateFields.name = cleanName;
        updateFields.fullName = cleanName;
      }
      if (cleanUsername) {
        updateFields.username = cleanUsername;
      }
      if (cleanPassword) {
        updateFields.passwordHash = await bcrypt.hash(cleanPassword, 10);
        updateFields.authProvider = "local";
      } else {
        updateFields.authProvider = "google";
      }

      const user = await User.findOneAndUpdate(
        { email: cleanEmail },
        { $set: updateFields },
        { upsert: true, returnDocument: "after" }
      );

      const out = sanitizeUser(user);
      return res.json({ ok: true, data: out, user: out });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  }
);

// 5. SUPER ADMIN: CHANGE ANY USER'S PASSWORD (Protected by Owner Authority)
router.patch(
  "/admin/users/:id/password",
  authenticateSession,
  requireSuperAdmin,
  enforceOwnerAuthority,
  async (req, res) => {
    try {
      const { newPassword, username } = req.body || {};
      const cleanPass = String(newPassword || "").trim();
      if (!cleanPass || cleanPass.length < 4) {
        return res.status(400).json({
          ok: false,
          error: "New password must be at least 4 characters long.",
        });
      }

      const user = await User.findById(req.params.id);
      if (!user) {
        return res.status(404).json({ ok: false, error: "User not found." });
      }

      if (username && String(username).trim()) {
        const cleanU = String(username).trim();
        const taken = await User.findOne({ username: cleanU, _id: { $ne: user._id } });
        if (taken) {
          return res.status(409).json({ ok: false, error: "This username is already taken." });
        }
        user.username = cleanU;
      }

      user.passwordHash = await bcrypt.hash(cleanPass, 10);
      await user.save();

      const out = sanitizeUser(user);
      return res.json({
        ok: true,
        data: out,
        message: `Password updated for ${user.email}.`,
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  }
);

// 6. AUTO-REFRESH POLLING ENDPOINT (Checks every 5s if Super Admin approved)
router.get("/status", async (req, res) => {
  try {
    const email = String(req.query.email || "").trim().toLowerCase();
    if (!email) {
      return res.status(400).json({ ok: false, error: "Email query parameter is required." });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res
        .status(404)
        .json({ ok: false, status: "NOT_FOUND", data: { status: "NOT_FOUND" } });
    }

    // Security guard: never auto-mint a session token for Project Owner or Super Admins via unauthenticated /status
    if (
      user.isPrimarySuperAdmin ||
      isOwnerEmail(email) ||
      normalizeRole(user.role) === "SUPER_USER"
    ) {
      const payload = { status: user.status };
      return res.json({ ok: true, data: payload, ...payload });
    }

    if (user.status === "APPROVED") {
      const token = signToken(user);
      const payload = { status: "APPROVED", token, user: sanitizeUser(user) };
      return res.json({ ok: true, data: payload, ...payload });
    }

    const payload = { status: user.status };
    return res.json({ ok: true, data: payload, ...payload });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// Public Feature Flags (Google Sign-In & Live Storage Sync ON/OFF)
router.get("/feature-flags", async (_req, res) => {
  try {
    const doc = await PortalSettings.findOne({ key: "portal_feature_flags" }).lean();
    const googleSignInEnabled = doc?.googleSignInEnabled !== false;
    const liveStorageSyncEnabled = doc?.liveStorageSyncEnabled !== false;
    return res.json({
      ok: true,
      data: { googleSignInEnabled, liveStorageSyncEnabled },
      googleSignInEnabled,
      liveStorageSyncEnabled,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 7. FALLBACK GOOGLE SIGN-IN
router.post("/google", async (req, res) => {
  try {
    const flags = await PortalSettings.findOne({ key: "portal_feature_flags" }).lean();
    if (flags?.googleSignInEnabled === false) {
      return res.status(403).json({
        ok: false,
        error: "Google Sign-In is currently disabled by the Super Admin.",
      });
    }
    const { credential } = req.body || {};
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    const email = payload.email.toLowerCase();
    const fullName = payload.name || email.split("@")[0];

    let user = null;
    if (isOwnerEmail(email)) {
      user = await ensureOwnerOnGoogleLogin({
        email,
        googleSub: payload.sub || "",
        name: fullName,
      });
    } else {
      user = await User.findOne({ email });
      const isSuperAdmin = getSuperAdminEmails().includes(email);

      if (!user) {
        user = await User.create({
          name: fullName,
          fullName,
          email,
          googleSub: payload.sub || "",
          authProvider: "google",
          role: isSuperAdmin ? "SUPER_USER" : "UNASSIGNED",
          status: isSuperAdmin ? "APPROVED" : "PENDING",
          canDeleteAll: isSuperAdmin,
          canDeleteDelivered: isSuperAdmin,
          lastLoginAt: isSuperAdmin ? new Date() : null,
        });

        if (!isSuperAdmin) {
          await recordLog({ user, email, authProvider: "google", loginStatus: "PENDING", req });
          const out = {
            status: "PENDING",
            alreadyRequested: false,
            email,
            message:
              "Request Sent! Your access request has been sent to the Super Admin. This page will automatically refresh once approved.",
          };
          return res.status(202).json({ ok: true, data: out, ...out });
        }
      }

      if (user.status === "DISABLED") {
        await recordLog({ user, email, authProvider: "google", loginStatus: "DISABLED", req });
        return res.status(403).json({
          ok: false,
          status: "DISABLED",
          error: "Your account has been disabled by the Super Admin.",
        });
      }

      if (user.status === "PENDING") {
        await recordLog({ user, email, authProvider: "google", loginStatus: "PENDING", req });
        const out = {
          status: "PENDING",
          alreadyRequested: true,
          email,
          message:
            "Request Already Sent! Your access request is already pending Super Admin approval.",
        };
        return res.status(202).json({ ok: true, data: out, ...out });
      }

      user.lastLoginAt = new Date();
      await user.save();
    }

    await recordLog({ user, email, authProvider: "google", loginStatus: "SUCCESS", req });
    const token = signToken(user, "google");
    const out = { status: "APPROVED", token, user: sanitizeUser(user) };
    return res.json({ ok: true, data: out, ...out });
  } catch (err) {
    return res.status(400).json({ ok: false, error: "Google Sign-In failed: " + err.message });
  }
});

// 8. LOGIN AUDIT LOGS ENDPOINT (Super Admin only)
router.get("/logs", authenticateSession, requireSuperAdmin, async (req, res) => {
  try {
    const logs = await LoginLog.find().sort({ loginAt: -1 }).limit(100);
    return res.json({ ok: true, data: logs });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
