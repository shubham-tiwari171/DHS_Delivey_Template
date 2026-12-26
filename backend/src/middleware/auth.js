import { PortalUser } from "../models/PortalUser.js";
import { getEnvRoleLists, verifySessionToken } from "../utils/authTokens.js";
import {
  ensureOwnerOnGoogleLogin,
  isGenericOwnerName,
  isOwnerEmail,
  resolveOwnerDisplayName,
} from "../utils/ownerBootstrap.js";

function extractBearerToken(req) {
  const header = String(req.headers.authorization || "");
  if (header.toLowerCase().startsWith("bearer ")) {
    return header.slice(7).trim();
  }
  return "";
}

const normalizeRole = (role) => {
  const r = String(role || "").toUpperCase();
  if (r === "SUPER_ADMIN") return "SUPER_USER";
  if (r === "SYSTEM_ADMIN") return "USER";
  return r;
};

async function getOrBootstrapOwnerDoc(email, googleSub = "", profileName = "") {
  const existing = await PortalUser.findOne({ email }).lean();
  const desiredName = resolveOwnerDisplayName({
    profileName,
    existingName: existing?.name || existing?.fullName || "",
  });
  if (
    existing &&
    existing.isPrimarySuperAdmin === true &&
    normalizeRole(existing.role) === "SUPER_USER" &&
    existing.status === "APPROVED" &&
    !isGenericOwnerName(existing.name) &&
    existing.name === desiredName
  ) {
    return existing;
  }
  return ensureOwnerOnGoogleLogin({ email, googleSub, name: profileName });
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

    const email = String(payload.email || "").trim().toLowerCase();

    if (payload.provider === "google" && email) {
      const { superAdminEmails, adminEmails } = getEnvRoleLists();

      // Auto-bootstrap / guarantee Project Owner exists in DB even after DB handover/reset
      if (isOwnerEmail(email)) {
        const ownerDoc = await getOrBootstrapOwnerDoc(
          email,
          payload.sub || payload.googleSub || "",
          payload.name || ""
        );
        const displayName = resolveOwnerDisplayName({
          profileName: payload.name || "",
          existingName: ownerDoc?.name || ownerDoc?.fullName || "",
        });
        req.user = {
          id: ownerDoc?._id ? String(ownerDoc._id) : "",
          email,
          username: ownerDoc?.username || displayName,
          name: displayName,
          picture: "",
          role: "SUPER_USER",
          status: "APPROVED",
          isPrimarySuperAdmin: true,
          canDeleteAll: true,
          canDeleteDelivered: true,
          requestedRole: "",
          provider: "google",
        };
        return next();
      }

      const doc = await PortalUser.findOne({ email }).lean();

      if (superAdminEmails.has(email)) {
        req.user = {
          id: doc?._id ? String(doc._id) : "",
          email,
          username: doc?.username || doc?.name || payload.name || email,
          name: doc?.name || payload.name || email,
          picture: "",
          role: "SUPER_USER",
          status: "APPROVED",
          isPrimarySuperAdmin: Boolean(doc?.isPrimarySuperAdmin),
          canDeleteAll: true,
          canDeleteDelivered: true,
          requestedRole: "",
          provider: "google",
        };
        return next();
      }

      if (doc) {
        const role = normalizeRole(doc.role);
        const isSuper = role === "SUPER_USER";
        req.user = {
          id: String(doc._id),
          email: doc.email,
          username: doc.username || doc.name || doc.email,
          name: doc.name || doc.fullName || doc.email,
          picture: "",
          role,
          status: doc.status,
          isPrimarySuperAdmin: Boolean(doc.isPrimarySuperAdmin),
          canDeleteAll: Boolean(isSuper || doc.canDeleteAll),
          canDeleteDelivered: Boolean(isSuper || doc.canDeleteDelivered),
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
          picture: "",
          role: "USER",
          status: "APPROVED",
          isPrimarySuperAdmin: false,
          canDeleteAll: false,
          canDeleteDelivered: false,
          requestedRole: "",
          provider: "google",
        };
        return next();
      }

      // User record was deleted by Super Admin
      return res.status(401).json({ error: "Account not found. Please sign in again." });
    }

    // Password / Local authenticated Admin or Super Admin session
    if (email && isOwnerEmail(email)) {
      const ownerDoc = await getOrBootstrapOwnerDoc(email, "", payload.name || "");
      const displayName = resolveOwnerDisplayName({
        profileName: payload.name || "",
        existingName: ownerDoc?.name || ownerDoc?.fullName || "",
      });
      req.user = {
        id: ownerDoc?._id ? String(ownerDoc._id) : "",
        email,
        username: ownerDoc?.username || payload.username || "project_owner",
        name: displayName,
        picture: "",
        role: "SUPER_USER",
        status: "APPROVED",
        isPrimarySuperAdmin: true,
        canDeleteAll: true,
        canDeleteDelivered: true,
        requestedRole: "",
        provider: payload.provider || "local",
      };
      return next();
    }

    // If local user exists in DB, always read live role/status so Owner edits apply immediately
    let localDoc = null;
    if (payload.id) {
      try {
        localDoc = await PortalUser.findById(payload.id).lean();
      } catch {
        localDoc = null;
      }
    }
    if (!localDoc && email) {
      localDoc = await PortalUser.findOne({ email }).lean();
    }

    if (localDoc) {
      const role = normalizeRole(localDoc.role);
      const isSuper = role === "SUPER_USER";
      req.user = {
        id: String(localDoc._id),
        email: localDoc.email,
        username: localDoc.username || localDoc.name || localDoc.email,
        name: localDoc.name || localDoc.fullName || localDoc.username || localDoc.email,
        picture: "",
        role,
        status: localDoc.status,
        isPrimarySuperAdmin: Boolean(localDoc.isPrimarySuperAdmin),
        canDeleteAll: Boolean(isSuper || localDoc.canDeleteAll),
        canDeleteDelivered: Boolean(isSuper || localDoc.canDeleteDelivered),
        requestedRole: localDoc.requestedRole || "",
        provider: payload.provider || localDoc.authProvider || "local",
      };
      return next();
    }

    // Fallback for legacy env-based password admin session (no DB record)
    const fallbackRole = normalizeRole(payload.role || "USER");
    const fallbackSuper = fallbackRole === "SUPER_USER";
    req.user = {
      id: "",
      email,
      username: payload.username || payload.name || "admin",
      name: payload.name || payload.username || "Admin",
      picture: "",
      role: fallbackRole,
      status: payload.status || "APPROVED",
      isPrimarySuperAdmin: false,
      canDeleteAll: fallbackSuper,
      canDeleteDelivered: fallbackSuper,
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
  const role = normalizeRole(req.user.role);
  if (!["SALES", "USER", "SUPER_USER"].includes(role)) {
    return res.status(403).json({ error: "No portal role assigned yet." });
  }
  return next();
}

export function requireSystemAdmin(req, res, next) {
  if (!req.user || req.user.status !== "APPROVED") {
    return res.status(403).json({ error: "Account not approved." });
  }
  const role = normalizeRole(req.user.role);
  if (!["USER", "SUPER_USER"].includes(role)) {
    return res.status(403).json({ error: "System Admin access required." });
  }
  return next();
}

export function requireSuperAdmin(req, res, next) {
  const role = normalizeRole(req.user?.role);
  if (!req.user || req.user.status !== "APPROVED" || role !== "SUPER_USER") {
    return res.status(403).json({ error: "Super Admin access required." });
  }
  return next();
}
