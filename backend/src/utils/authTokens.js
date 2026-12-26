import crypto from "node:crypto";

const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

let cachedJwks = null;
let cachedJwksExpiresAt = 0;

function getSessionSecret() {
  const explicit = String(process.env.AUTH_SESSION_SECRET || "").trim();
  if (explicit) return explicit;
  const fallbackSeed = `${process.env.SUPER_API_KEY || "dhs-super"}:${process.env.ADMIN_API_KEY || "dhs-admin"}:dhs-vm-portal-v55`;
  return crypto.createHash("sha256").update(fallbackSeed).digest("hex");
}

function parseEmailList(raw = "") {
  return new Set(
    String(raw || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function getEnvRoleLists() {
  return {
    superAdminEmails: parseEmailList(process.env.SUPER_ADMIN_EMAILS),
    adminEmails: parseEmailList(process.env.ADMIN_EMAILS),
  };
}

export function getAdminCredentials() {
  return {
    adminUser: String(process.env.ADMIN_USER || "admin").trim(),
    adminPass: String(process.env.ADMIN_PASS || "DHS@1234").trim(),
    superUser: String(process.env.SUPER_USER || "superadmin").trim(),
    superPass: String(process.env.SUPER_PASS || "SUPER@1234").trim(),
    salesUser: String(process.env.SALES_USER ?? "sales").trim(),
    salesPass: String(process.env.SALES_PASS ?? "SALES@1234").trim(),
  };
}

export function verifySuperPasswordCredentials(username, password) {
  const { superUser, superPass } = getAdminCredentials();
  const u = String(username || "").trim();
  const p = String(password || "").trim();
  return Boolean(u && p && u.toLowerCase() === superUser.toLowerCase() && p === superPass);
}

export function verifyPasswordCredentials(username, password) {
  const { adminUser, adminPass, superUser, superPass, salesUser, salesPass } = getAdminCredentials();
  const u = String(username || "").trim();
  const p = String(password || "").trim();
  if (!u || !p) return null;

  if (superUser && superPass && u.toLowerCase() === superUser.toLowerCase() && p === superPass) {
    return {
      username: superUser,
      name: "Super Admin",
      email: "",
      role: "SUPER_USER",
      status: "APPROVED",
      provider: "password",
    };
  }
  if (adminUser && adminPass && u.toLowerCase() === adminUser.toLowerCase() && p === adminPass) {
    return {
      username: adminUser,
      name: "System Admin",
      email: "",
      role: "USER",
      status: "APPROVED",
      provider: "password",
    };
  }
  if (salesUser && salesPass && u.toLowerCase() === salesUser.toLowerCase() && p === salesPass) {
    return {
      username: salesUser,
      name: "Sales Team",
      email: "",
      role: "SALES",
      status: "APPROVED",
      provider: "password",
    };
  }
  return null;
}

export function signSessionToken(payload) {
  const nowSec = Math.floor(Date.now() / 1000);
  const headerB64 = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const bodyObj = {
    ...payload,
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS,
  };
  const bodyB64 = Buffer.from(JSON.stringify(bodyObj)).toString("base64url");
  const signingInput = `${headerB64}.${bodyB64}`;
  const sigB64 = crypto
    .createHmac("sha256", getSessionSecret())
    .update(signingInput)
    .digest("base64url");
  return `${signingInput}.${sigB64}`;
}

export function verifySessionToken(token) {
  const parts = String(token || "").trim().split(".");
  if (parts.length !== 3) return null;
  const [headerB64, bodyB64, sigB64] = parts;
  const signingInput = `${headerB64}.${bodyB64}`;
  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(signingInput)
    .digest("base64url");

  const a = Buffer.from(sigB64);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(bodyB64, "base64url").toString("utf8"));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || nowSec > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

async function fetchGoogleJwks(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedJwks && now < cachedJwksExpiresAt) {
    return cachedJwks;
  }
  const res = await fetch(GOOGLE_JWKS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Google signing keys (${res.status})`);
  }
  const data = await res.json();
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  if (!keys.length) {
    throw new Error("Google signing keys list is empty");
  }
  const cc = res.headers.get("cache-control") || "";
  const match = cc.match(/max-age=(\d+)/i);
  const maxAgeMs = match ? Math.max(60, Number(match[1])) * 1000 : 3600 * 1000;
  cachedJwks = keys;
  cachedJwksExpiresAt = now + maxAgeMs;
  return keys;
}

export async function verifyGoogleIdToken(idToken, expectedClientId) {
  const clientId = String(expectedClientId || "").trim();
  if (!clientId) {
    throw new Error("Google Sign-In is not configured on the backend (missing GOOGLE_CLIENT_ID).");
  }

  const parts = String(idToken || "").trim().split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid Google credential format.");
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8"));
    payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    throw new Error("Malformed Google credential payload.");
  }

  if (header?.alg !== "RS256" || !header?.kid) {
    throw new Error("Unsupported Google token algorithm.");
  }

  let keys = await fetchGoogleJwks(false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await fetchGoogleJwks(true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) {
    throw new Error("Unable to match Google signing key.");
  }

  const publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" });
  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`);
  const signature = Buffer.from(sigB64, "base64url");
  const isValidSig = crypto.verify("RSA-SHA256", signingInput, publicKey, signature);
  if (!isValidSig) {
    throw new Error("Google token signature verification failed.");
  }

  const validIssuers = new Set(["https://accounts.google.com", "accounts.google.com"]);
  if (!validIssuers.has(payload.iss)) {
    throw new Error("Invalid Google token issuer.");
  }
  if (payload.aud !== clientId) {
    throw new Error("Google token audience does not match this portal's GOOGLE_CLIENT_ID.");
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || nowSec > Number(payload.exp) + 60) {
    throw new Error("Google sign-in token has expired. Please try again.");
  }
  if (payload.email_verified !== true || !payload.email) {
    throw new Error("Your Google account email must be verified.");
  }

  return {
    sub: String(payload.sub || ""),
    email: String(payload.email).trim().toLowerCase(),
    name: String(payload.name || payload.email.split("@")[0] || "").trim(),
    picture: String(payload.picture || "").trim(),
    hd: String(payload.hd || "").trim().toLowerCase(),
  };
}
