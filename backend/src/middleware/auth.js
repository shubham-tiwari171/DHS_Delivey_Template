import { PortalUser } from "../models/PortalUser.js";
import { getEnvRoleLists, verifySessionToken } from "../utils/authTokens.js";

function extractBearerToken(req) {
  const header = String(req.headers.authorization || "");
  if (header.toLowerCase().startsWith("bearer ")) {
    return header.slice(7).trim();
  }
  return "";
}

export async function authenticateSession(req, res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ error: "Authentication required. Please sign in." });
    }

    const payload = verifySessionToken(token);
    if (!payload) {
      return res.status(401).json({ error: "Session expired or invalid. Please sign in again." });
    }

    if (payload.provider === "google" && payload.email) {
      const email = String(payload.email).toLowerCase();
      const { superAdminEmails, adminEmails } = getEnvRoleLists();
      const doc = await PortalUser.findOne({ email }).lean();

      if (superAdminEmails.has(email)) {
        req.user = {
          id: doc?._id ? String(doc._id) : "",
          email,
          username: doc?.name || payload.name || email,
          name: doc?.name || payload.name || email,
          picture: doc?.picture || payload.picture || "",
          role: "SUPER_USER",
          status: "APPROVED",
          requestedRole: "",
          provider: "google",
        };
        return next();
      }

      if (doc) {
        req.user = {
          id: String(doc._id),
          email: doc.email,
          username: doc.name || doc.email,
          name: doc.name || doc.email,
          picture: doc.picture || payload.picture || "",
          role: doc.role,
          status: doc.status,
          requestedRole: doc.requestedRole || "",
          provider: "google",
        };
        return next();
      }

      if (adminEmails.has(email)) {
        req.user = {
          id: "",
          email,
          username: payload.name || email,
          name: payload.name || email,
          picture: payload.picture || "",
          role: "USER",
          status: "APPROVED",
          requestedRole: "",
          provider: "google",
        };
        return next();
      }

      // User record was deleted by Super Admin
      return res.status(401).json({ error: "Account not found. Please sign in again." });
    }

    // Password-authenticated Admin / Super Admin session
    req.user = {
      id: "",
      email: payload.email || "",
      username: payload.username || payload.name || "admin",
      name: payload.name || payload.username || "Admin",
      picture: "",
      role: payload.role || "USER",
      status: payload.status || "APPROVED",
      requestedRole: "",
      provider: payload.provider || "password",
    };
    return next();
  } catch (err) {
    return res.status(500).json({ error: err.message || "Authentication check failed." });
  }
}

export function requireApproved(req, res, next) {
  if (!req.user || req.user.status !== "APPROVED") {
    return res.status(403).json({
      error:
        req.user?.status === "DISABLED"
          ? "Your account has been disabled by the Super Admin."
          : "Your account is pending Super Admin approval.",
    });
  }
  if (!["SALES", "USER", "SUPER_USER"].includes(req.user.role)) {
    return res.status(403).json({ error: "No portal role assigned yet." });
  }
  return next();
}

export function requireSystemAdmin(req, res, next) {
  if (!req.user || req.user.status !== "APPROVED") {
    return res.status(403).json({ error: "Account not approved." });
  }
  if (!["USER", "SUPER_USER"].includes(req.user.role)) {
    return res.status(403).json({ error: "System Admin access required." });
  }
  return next();
}

export function requireSuperAdmin(req, res, next) {
  if (!req.user || req.user.status !== "APPROVED" || req.user.role !== "SUPER_USER") {
    return res.status(403).json({ error: "Super Admin access required." });
  }
  return next();
}
