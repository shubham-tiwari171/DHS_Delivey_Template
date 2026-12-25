import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import User from "../models/User.js";
import LoginLog from "../models/LoginLog.js";

const router = express.Router();
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const getSuperAdminEmails = () =>
  (process.env.SUPER_ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

const signToken = (user) =>
  jwt.sign(
    {
      id: String(user._id),
      sub: String(user._id),
      email: user.email,
      username: user.username || user.email,
      name: user.name || user.fullName || user.username || "",
      role: user.role,
    },
    process.env.AUTH_SESSION_SECRET || "dhs-portal-secret-2026",
    { expiresIn: "7d" }
  );

const sanitizeUser = (user) => ({
  id: String(user._id),
  _id: String(user._id),
  name: user.name || user.fullName || user.username || user.email,
  fullName: user.fullName || user.name || "",
  email: user.email,
  username: user.username || "",
  authProvider: user.authProvider || "local",
  requestedTeam: user.requestedTeam || "None",
  requestedRole: user.requestedRole || "",
  role: user.role,
  status: user.status,
  lastLoginAt: user.lastLoginAt,
  createdAt: user.createdAt,
});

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
          authProvider,
          roleAtLogin: user?.role || "UNASSIGNED",
          loginStatus,
          ipAddress: req.ip || req.headers["x-forwarded-for"] || "",
          loginAt: new Date(),
        },
        $inc: { loginCount: 1 },
      },
      { upsert: true, new: true }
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

// 2. NORMAL USERNAME / PASSWORD LOGIN (MongoDB local users)
router.post("/local-login", async (req, res) => {
  try {
    const { username, password } = req.body || {};
    const identifier = String(username || "").trim();
    if (!identifier || !password) {
      return res.status(400).json({ ok: false, error: "Please enter both username and password." });
    }

    const user = await User.findOne({
      $or: [{ username: identifier }, { email: identifier.toLowerCase() }],
    });

    if (!user || !user.passwordHash) {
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

    const token = signToken(user);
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

    const user = await User.findOne({ email: cleanEmail });
    if (!user) {
      return res.status(404).json({
        ok: false,
        error: "No account found with that email address.",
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
        error: "Username does not match this email address. Please contact the Super Admin for help.",
      });
    }

    user.passwordHash = await bcrypt.hash(cleanPass, 10);
    await user.save();

    return res.json({
      ok: true,
      data: { message: "Password reset successfully! You can now sign in with your new password." },
      message: "Password reset successfully! You can now sign in with your new password.",
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 4. SUPER ADMIN: PRE-APPROVE / DIRECT CREATE USER (Supports optional username & password)
router.post("/admin/pre-approve", async (req, res) => {
  try {
    const { email, name = "", fullName = "", username = "", password = "", role = "SALES" } = req.body || {};
    const cleanEmail = String(email || "").trim().toLowerCase();
    const cleanName = String(name || fullName || "").trim();
    const cleanUsername = String(username || "").trim();
    const cleanPassword = String(password || "").trim();

    if (!cleanEmail || !role) {
      return res.status(400).json({ ok: false, error: "Email and role are required." });
    }

    if (cleanUsername) {
      const taken = await User.findOne({ username: cleanUsername, email: { $ne: cleanEmail } });
      if (taken) {
        return res.status(409).json({ ok: false, error: "This username is already in use by another account." });
      }
    }

    const updateFields = {
      email: cleanEmail,
      role,
      status: "APPROVED",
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
      { upsert: true, new: true }
    );

    const out = sanitizeUser(user);
    return res.json({ ok: true, data: out, user: out });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// 5. SUPER ADMIN: CHANGE ANY USER'S PASSWORD
router.patch("/admin/users/:id/password", async (req, res) => {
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
});

// 6. AUTO-REFRESH POLLING ENDPOINT (Checks every 5s if Super Admin approved)
router.get("/status", async (req, res) => {
  try {
    const email = String(req.query.email || "").trim().toLowerCase();
    if (!email) {
      return res.status(400).json({ ok: false, error: "Email query parameter is required." });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ ok: false, status: "NOT_FOUND", data: { status: "NOT_FOUND" } });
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

// 7. FALLBACK GOOGLE SIGN-IN
router.post("/google", async (req, res) => {
  try {
    const { credential } = req.body || {};
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    const email = payload.email.toLowerCase();
    const fullName = payload.name || email.split("@")[0];

    let user = await User.findOne({ email });
    const isSuperAdmin = getSuperAdminEmails().includes(email);

    if (!user) {
      user = await User.create({
        name: fullName,
        fullName,
        email,
        authProvider: "google",
        role: isSuperAdmin ? "SUPER_USER" : "UNASSIGNED",
        status: isSuperAdmin ? "APPROVED" : "PENDING",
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

    await recordLog({ user, email, authProvider: "google", loginStatus: "SUCCESS", req });
    const token = signToken(user);
    const out = { status: "APPROVED", token, user: sanitizeUser(user) };
    return res.json({ ok: true, data: out, ...out });
  } catch (err) {
    return res.status(400).json({ ok: false, error: "Google Sign-In failed: " + err.message });
  }
});

// 8. LOGIN AUDIT LOGS ENDPOINT
router.get("/logs", async (req, res) => {
  try {
    const logs = await LoginLog.find().sort({ loginAt: -1 }).limit(100);
    return res.json({ ok: true, data: logs });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
