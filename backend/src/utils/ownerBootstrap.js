import { PortalUser } from "../models/PortalUser.js";

const GENERIC_OWNER_NAMES = new Set([
  "project owner",
  "project_owner",
  "owner",
  "super admin",
  "super_admin",
  "super_user",
  "admin",
  "administrator",
  "primary super admin",
]);

export const isGenericOwnerName = (value) => {
  const clean = String(value || "").trim().toLowerCase();
  return !clean || GENERIC_OWNER_NAMES.has(clean);
};

export const getOwnerConfig = () => {
  const rawEnvName = String(process.env.OWNER_NAME || "").trim();
  const validEnvName = isGenericOwnerName(rawEnvName) ? "" : rawEnvName;
  return {
    email: String(process.env.OWNER_EMAIL || "tshubhamucem@gmail.com")
      .trim()
      .toLowerCase(),
    name: validEnvName || "Shubham",
    envName: validEnvName,
    username: String(process.env.OWNER_USERNAME || "project_owner")
      .trim()
      .toLowerCase(),
    bootstrapPassword: String(process.env.OWNER_PASSWORD || "").trim(),
  };
};

/**
 * Validates and resolves the Owner's real display name so generic labels
 * like "Project Owner" never overwrite the owner's actual name.
 * Priority:
 *  1. Non-generic OWNER_NAME from backend .env
 *  2. Non-generic profileName (e.g. Google OAuth full name)
 *  3. Non-generic existingName already stored in MongoDB
 *  4. Clean default ("Shubham")
 */
export const resolveOwnerDisplayName = ({
  envName = "",
  profileName = "",
  existingName = "",
} = {}) => {
  const cfg = getOwnerConfig();
  const candidates = [envName, cfg.envName, profileName, existingName];
  for (const c of candidates) {
    const clean = String(c || "").trim();
    if (clean && !isGenericOwnerName(clean)) {
      return clean;
    }
  }
  return "Shubham";
};

export const isOwnerEmail = (email) => {
  const { email: ownerEmail } = getOwnerConfig();
  return Boolean(ownerEmail && String(email || "").trim().toLowerCase() === ownerEmail);
};

export const isOwnerIdentifier = (identifier) => {
  const { email: ownerEmail, username: ownerUsername } = getOwnerConfig();
  const clean = String(identifier || "").trim().toLowerCase();
  if (!clean) return false;
  return clean === ownerEmail || (Boolean(ownerUsername) && clean === ownerUsername);
};

async function resolveSafeOwnerUsername(ownerEmail, ownerUsername) {
  if (!ownerUsername) return "";
  const conflict = await PortalUser.findOne({
    username: ownerUsername,
    email: { $ne: ownerEmail },
  })
    .select("_id")
    .lean();
  return conflict ? "" : ownerUsername;
}

/**
 * Ensures the Owner document exists in MongoDB (even on a brand-new/empty DB)
 * with the Owner's real display name, role: "SUPER_USER", status: "APPROVED",
 * and isPrimarySuperAdmin: true. Never stores profile pictures.
 */
export async function ensureOwnerOnGoogleLogin({ email, googleSub = "", name = "" }) {
  if (!isOwnerEmail(email)) return null;

  const { email: ownerEmail, username: ownerUsername } = getOwnerConfig();
  const existing = await PortalUser.findOne({ email: ownerEmail }).lean();
  const resolvedName = resolveOwnerDisplayName({
    profileName: name,
    existingName: existing?.name || existing?.fullName || "",
  });
  const now = new Date();

  const setFields = {
    name: resolvedName,
    fullName: resolvedName,
    role: "SUPER_USER",
    status: "APPROVED",
    isPrimarySuperAdmin: true,
    canDeleteAll: true,
    canDeleteDelivered: true,
    lastLoginAt: now,
  };
  if (googleSub) {
    setFields.googleSub = String(googleSub);
  }

  const safeUsername = await resolveSafeOwnerUsername(ownerEmail, ownerUsername);
  const setOnInsertFields = {
    email: ownerEmail,
    authProvider: "google",
    approvedBy: "SYSTEM_OWNER_BOOTSTRAP",
    approvedAt: now,
  };
  if (safeUsername) {
    setOnInsertFields.username = safeUsername;
  }

  const user = await PortalUser.findOneAndUpdate(
    { email: ownerEmail },
    {
      $set: setFields,
      $setOnInsert: setOnInsertFields,
      $unset: { picture: "" },
    },
    { returnDocument: "after", upsert: true }
  );

  return user;
}

/**
 * Handles Owner authentication on Local (Username/Email + Password) login:
 * 1. Fresh/empty DB or existing Google-only owner doc (no passwordHash): if password matches
 *    OWNER_PASSWORD from .env, auto-creates/updates owner with real display name & hashed password.
 * 2. Existing owner doc WITH passwordHash: if password matches either the stored hash OR
 *    the current OWNER_PASSWORD from .env (re-syncing hash if .env changed), ensures owner
 *    privileges and returns the doc.
 */
export async function ensureOwnerOnLocalLogin({
  identifier,
  password,
  hashPassword,
  verifyPassword,
} = {}) {
  if (!isOwnerIdentifier(identifier)) return null;

  const {
    email: ownerEmail,
    username: ownerUsername,
    bootstrapPassword,
  } = getOwnerConfig();

  const plainPassword = String(password || "");
  if (!plainPassword) return null;

  const existing = await PortalUser.findOne({ email: ownerEmail });
  let matchedDbHash = false;
  if (existing && existing.passwordHash && typeof verifyPassword === "function") {
    try {
      matchedDbHash = Boolean(await verifyPassword(plainPassword, existing.passwordHash));
    } catch {
      matchedDbHash = false;
    }
  }

  const matchedEnvPassword = Boolean(bootstrapPassword && plainPassword === bootstrapPassword);
  if (!matchedDbHash && !matchedEnvPassword) {
    return null;
  }

  const now = new Date();
  const safeUsername = await resolveSafeOwnerUsername(ownerEmail, ownerUsername);
  const resolvedName = resolveOwnerDisplayName({
    existingName: existing?.name || existing?.fullName || "",
  });

  const setFields = {
    name: resolvedName,
    fullName: resolvedName,
    role: "SUPER_USER",
    status: "APPROVED",
    isPrimarySuperAdmin: true,
    canDeleteAll: true,
    canDeleteDelivered: true,
    lastLoginAt: now,
  };

  if (safeUsername && (!existing || !existing.username)) {
    setFields.username = safeUsername;
  }

  if (matchedEnvPassword && (!matchedDbHash || !existing?.passwordHash)) {
    if (typeof hashPassword === "function") {
      setFields.passwordHash = await hashPassword(bootstrapPassword);
    }
  }

  const setOnInsertFields = {
    email: ownerEmail,
    authProvider: "local",
    approvedBy: "SYSTEM_OWNER_BOOTSTRAP",
    approvedAt: now,
  };

  const user = await PortalUser.findOneAndUpdate(
    { email: ownerEmail },
    {
      $set: setFields,
      $setOnInsert: setOnInsertFields,
      $unset: { picture: "" },
    },
    { returnDocument: "after", upsert: true }
  );

  return user;
}

/**
 * Startup sync called after MongoDB connects:
 * - If OWNER_PASSWORD is set in .env, guarantees Owner exists in a fresh DB immediately.
 * - If an existing owner doc is already present (even with old "Project Owner" label),
 *   upgrades its display name and guarantees owner protection flags are intact.
 */
export async function seedOwnerOnStartup(hashPassword) {
  const {
    email: ownerEmail,
    username: ownerUsername,
    bootstrapPassword,
  } = getOwnerConfig();
  if (!ownerEmail) return null;

  const existing = await PortalUser.findOne({ email: ownerEmail });
  if (!existing && !bootstrapPassword) {
    return null;
  }

  const now = new Date();
  const safeUsername = await resolveSafeOwnerUsername(ownerEmail, ownerUsername);
  const resolvedName = resolveOwnerDisplayName({
    existingName: existing?.name || existing?.fullName || "",
  });

  const setFields = {
    name: resolvedName,
    fullName: resolvedName,
    role: "SUPER_USER",
    status: "APPROVED",
    isPrimarySuperAdmin: true,
    canDeleteAll: true,
    canDeleteDelivered: true,
  };

  if (safeUsername && (!existing || !existing.username)) {
    setFields.username = safeUsername;
  }

  if (bootstrapPassword && (!existing || !existing.passwordHash)) {
    if (typeof hashPassword === "function") {
      setFields.passwordHash = await hashPassword(bootstrapPassword);
    }
  }

  const setOnInsertFields = {
    email: ownerEmail,
    authProvider: bootstrapPassword ? "local" : "google",
    approvedBy: "SYSTEM_OWNER_BOOTSTRAP",
    approvedAt: now,
  };

  const doc = await PortalUser.findOneAndUpdate(
    { email: ownerEmail },
    {
      $set: setFields,
      $setOnInsert: setOnInsertFields,
      $unset: { picture: "" },
    },
    { returnDocument: "after", upsert: true }
  );

  console.log(`[OwnerBootstrap] Owner ready in DB: ${doc.name} (${doc.email})`);
  return doc;
}
