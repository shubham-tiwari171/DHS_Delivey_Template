import crypto from "node:crypto";

const ATLAS_API_BASE = "https://cloud.mongodb.com/api/atlas/v2";
const ATLAS_OAUTH_URL = "https://cloud.mongodb.com/api/oauth/token";
const DEFAULT_API_VERSIONS = ["2025-03-12", "2024-08-05", "2023-11-15", "2023-02-01"];
const FALLBACK_TIER_MB = {
  M0: 512,
  M2: 2048,
  M5: 5120,
  FLEX: 5120,
};

let cacheState = {
  expiresAt: 0,
  result: null,
};
let inFlightPromise = null;
let oauthTokenCache = {
  token: "",
  expiresAt: 0,
};

export function isAtlasMongoUri(uri = "") {
  return /mongodb\.net/i.test(String(uri || ""));
}

export function getAtlasEnvConfig() {
  const mongoUri = String(process.env.MONGO_URI || "").trim();
  const projectId = String(process.env.ATLAS_PROJECT_ID || process.env.ATLAS_GROUP_ID || "").trim();
  const clusterName = String(process.env.ATLAS_CLUSTER_NAME || "").trim();
  const publicKey = String(process.env.ATLAS_PUBLIC_KEY || "").trim();
  const privateKey = String(process.env.ATLAS_PRIVATE_KEY || "").trim();
  const clientId = String(process.env.ATLAS_CLIENT_ID || "").trim();
  const clientSecret = String(process.env.ATLAS_CLIENT_SECRET || "").trim();
  const apiVersionEnv = String(process.env.ATLAS_API_VERSION || "").trim();

  const rawIntervalMin = Number(process.env.ATLAS_SYNC_INTERVAL_MINUTES);
  const rawIntervalMs = Number(process.env.ATLAS_SYNC_INTERVAL_MS);
  const syncIntervalMs =
    Number.isFinite(rawIntervalMs) && rawIntervalMs >= 30000
      ? rawIntervalMs
      : Number.isFinite(rawIntervalMin) && rawIntervalMin >= 0.5
      ? Math.round(rawIntervalMin * 60 * 1000)
      : 5 * 60 * 1000;

  const hasApiKey = Boolean(publicKey && privateKey);
  const hasOAuth = Boolean(clientId && clientSecret);
  const authType = hasOAuth ? "oauth" : hasApiKey ? "api-key" : "none";
  const configured = Boolean(projectId && authType !== "none");

  const apiVersions = [...new Set([apiVersionEnv, ...DEFAULT_API_VERSIONS].filter(Boolean))];

  return {
    mongoUri,
    isAtlasUri: isAtlasMongoUri(mongoUri),
    projectId,
    clusterName,
    publicKey,
    privateKey,
    clientId,
    clientSecret,
    authType,
    configured,
    apiVersions,
    syncIntervalMs,
    syncIntervalMinutes: Number((syncIntervalMs / 60000).toFixed(1)),
  };
}

function hashValue(algo, input) {
  return crypto.createHash(algo).update(input).digest("hex");
}

function parseDigestChallenge(header) {
  const params = {};
  const str = String(header || "").replace(/^Digest\s+/i, "");
  const re = /(\w+)=(?:"([^"\\]*)"|([^,\s]+))/g;
  let m;
  while ((m = re.exec(str))) {
    params[m[1].toLowerCase()] = m[2] !== undefined ? m[2] : m[3];
  }
  return params;
}

function buildDigestAuthHeader({ method, url, username, password, challenge }) {
  const u = new URL(url);
  const digestUri = `${u.pathname}${u.search}`;
  const realm = challenge.realm || "";
  const nonce = challenge.nonce || "";
  const algorithmRaw = String(challenge.algorithm || "MD5").toUpperCase();
  const nodeAlgo = algorithmRaw.startsWith("SHA-256")
    ? "sha256"
    : algorithmRaw.startsWith("SHA-512")
    ? "sha512"
    : "md5";

  const cnonce = crypto.randomBytes(8).toString("hex");
  const nc = "00000001";

  let ha1 = hashValue(nodeAlgo, `${username}:${realm}:${password}`);
  if (algorithmRaw.endsWith("-SESS")) {
    ha1 = hashValue(nodeAlgo, `${ha1}:${nonce}:${cnonce}`);
  }
  const ha2 = hashValue(nodeAlgo, `${method}:${digestUri}`);

  const qopOptions = String(challenge.qop || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const chosenQop = qopOptions.includes("auth") ? "auth" : "";

  const responseHash = chosenQop
    ? hashValue(nodeAlgo, `${ha1}:${nonce}:${nc}:${cnonce}:${chosenQop}:${ha2}`)
    : hashValue(nodeAlgo, `${ha1}:${nonce}:${ha2}`);

  const parts = [
    `username="${username}"`,
    `realm="${realm}"`,
    `nonce="${nonce}"`,
    `uri="${digestUri}"`,
    `algorithm=${algorithmRaw}`,
    `response="${responseHash}"`,
  ];
  if (challenge.opaque) {
    parts.push(`opaque="${challenge.opaque}"`);
  }
  if (chosenQop) {
    parts.push(`qop=${chosenQop}`, `nc=${nc}`, `cnonce="${cnonce}"`);
  }
  return `Digest ${parts.join(", ")}`;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 8500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function getOAuthBearerToken(clientId, clientSecret) {
  if (oauthTokenCache.token && Date.now() < oauthTokenCache.expiresAt) {
    return oauthTokenCache.token;
  }
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const res = await fetchWithTimeout(ATLAS_OAUTH_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: "grant_type=client_credentials",
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `Atlas OAuth login failed (HTTP ${res.status})${errText ? `: ${errText.slice(0, 140)}` : ""}`
    );
  }
  const json = await res.json();
  if (!json?.access_token) {
    throw new Error("Atlas OAuth response did not include an access token.");
  }
  const expiresInSec = Math.max(60, Number(json.expires_in || 3600));
  oauthTokenCache = {
    token: json.access_token,
    expiresAt: Date.now() + (expiresInSec - 30) * 1000,
  };
  return oauthTokenCache.token;
}

async function atlasRequest(url, config) {
  let lastError = null;
  for (const version of config.apiVersions) {
    const acceptHeader = `application/vnd.atlas.${version}+json`;
    let res;

    if (config.authType === "oauth") {
      const token = await getOAuthBearerToken(config.clientId, config.clientSecret);
      res = await fetchWithTimeout(url, {
        method: "GET",
        headers: {
          Accept: acceptHeader,
          Authorization: `Bearer ${token}`,
        },
      });
    } else {
      const initial = await fetchWithTimeout(url, {
        method: "GET",
        headers: { Accept: acceptHeader },
      });

      if (initial.status === 401) {
        const wwwAuth = initial.headers.get("www-authenticate") || "";
        if (!/^Digest\s+/i.test(wwwAuth)) {
          return initial;
        }
        const challenge = parseDigestChallenge(wwwAuth);
        const authHeader = buildDigestAuthHeader({
          method: "GET",
          url,
          username: config.publicKey,
          password: config.privateKey,
          challenge,
        });
        res = await fetchWithTimeout(url, {
          method: "GET",
          headers: {
            Accept: acceptHeader,
            Authorization: authHeader,
          },
        });
      } else {
        res = initial;
      }
    }

    if (res.status === 406) {
      lastError = new Error(`Atlas API version ${version} was not accepted (HTTP 406).`);
      continue;
    }
    return res;
  }

  throw lastError || new Error("No supported MongoDB Atlas API version accepted the request.");
}

function extractHostPrefix(mongoUri = "") {
  const m = /^mongodb(?:\+srv)?:\/\/(?:[^@/]+@)?([^/?,]+)/i.exec(String(mongoUri || "").trim());
  if (!m) return "";
  const host = m[1].split(":")[0].toLowerCase();
  return host.split(".")[0] || "";
}

function extractClusterCapacity(clusterObj = {}, fallbackIsFlex = false) {
  const name = String(clusterObj?.name || "").trim();
  const regSpec = clusterObj?.replicationSpecs?.[0]?.regionConfigs?.[0]?.electableSpecs;
  const oldRegSpec = clusterObj?.replicationSpecs?.[0]?.regionsConfig;
  let oldRegionDiskGb = 0;
  if (oldRegSpec && typeof oldRegSpec === "object") {
    const firstRegion = Object.values(oldRegSpec)[0];
    if (firstRegion && Number(firstRegion.diskSizeGB) > 0) {
      oldRegionDiskGb = Number(firstRegion.diskSizeGB);
    }
  }

  const tierRaw = String(
    regSpec?.instanceSize ||
      clusterObj?.providerSettings?.instanceSizeName ||
      clusterObj?.providerSettings?.backingProviderName ||
      (fallbackIsFlex || /FLEX/i.test(String(clusterObj?.clusterType || "")) ? "FLEX" : "")
  )
    .trim()
    .toUpperCase();

  const tier = fallbackIsFlex && (!tierRaw || tierRaw === "AWS" || tierRaw === "GCP" || tierRaw === "AZURE")
    ? "FLEX"
    : tierRaw || (fallbackIsFlex ? "FLEX" : "ATLAS");

  const diskCandidates = [
    clusterObj?.diskSizeGB,
    clusterObj?.providerSettings?.diskSizeGB,
    regSpec?.diskSizeGB,
    oldRegionDiskGb,
  ];
  const rawDiskGb = diskCandidates.find((v) => Number.isFinite(Number(v)) && Number(v) > 0);
  const diskGb = rawDiskGb !== undefined ? Number(rawDiskGb) : 0;

  let limitMb = 0;
  if (diskGb > 0) {
    limitMb = Number((diskGb * 1024).toFixed(2));
  } else if (FALLBACK_TIER_MB[tier]) {
    limitMb = FALLBACK_TIER_MB[tier];
  } else if (fallbackIsFlex) {
    limitMb = FALLBACK_TIER_MB.FLEX;
  }

  if (!limitMb || limitMb <= 0) {
    throw new Error(`Could not determine disk capacity for Atlas cluster "${name || "unknown"}".`);
  }

  return {
    limitMb,
    clusterName: name,
    tier,
    source: "atlas-api",
    syncedAt: new Date().toISOString(),
  };
}

function formatAtlasHttpError(status, bodyText) {
  let detail = "";
  try {
    const parsed = JSON.parse(bodyText);
    detail = parsed?.detail || parsed?.reason || parsed?.error || "";
  } catch {
    detail = String(bodyText || "").slice(0, 140);
  }
  if (status === 401) {
    return "Atlas API authentication failed (HTTP 401). Check your Public/Private keys (or Client ID/Secret) and Atlas API Access List IP.";
  }
  if (status === 403) {
    return "Atlas API access denied (HTTP 403). Ensure your key has Project Read Only role and your server IP is whitelisted in Atlas Access List.";
  }
  if (status === 404) {
    return "Atlas Project ID or Cluster Name was not found (HTTP 404). Check ATLAS_PROJECT_ID and ATLAS_CLUSTER_NAME in backend/.env.";
  }
  return `Atlas API error (HTTP ${status})${detail ? `: ${detail}` : ""}`;
}

async function fetchAtlasClusterCapacity(config) {
  const groupId = encodeURIComponent(config.projectId);

  if (config.clusterName) {
    const encodedCluster = encodeURIComponent(config.clusterName);
    const stdUrl = `${ATLAS_API_BASE}/groups/${groupId}/clusters/${encodedCluster}`;
    const stdRes = await atlasRequest(stdUrl, config);
    if (stdRes.ok) {
      const json = await stdRes.json();
      return extractClusterCapacity(json, false);
    }

    // Try Flex cluster endpoint if standard cluster lookup returned 404
    if (stdRes.status === 404) {
      const flexUrl = `${ATLAS_API_BASE}/groups/${groupId}/flexClusters/${encodedCluster}`;
      const flexRes = await atlasRequest(flexUrl, config);
      if (flexRes.ok) {
        const flexJson = await flexRes.json();
        return extractClusterCapacity(flexJson, true);
      }
    }

    const errText = await stdRes.text().catch(() => "");
    throw new Error(formatAtlasHttpError(stdRes.status, errText));
  }

  // Auto-discover cluster when ATLAS_CLUSTER_NAME is omitted
  const listUrl = `${ATLAS_API_BASE}/groups/${groupId}/clusters`;
  const listRes = await atlasRequest(listUrl, config);
  let candidates = [];

  if (listRes.ok) {
    const listJson = await listRes.json();
    if (Array.isArray(listJson?.results)) {
      candidates.push(...listJson.results.map((c) => ({ cluster: c, isFlex: false })));
    }
  } else if (listRes.status !== 404) {
    const errText = await listRes.text().catch(() => "");
    throw new Error(formatAtlasHttpError(listRes.status, errText));
  }

  // Also check Flex clusters if available
  try {
    const flexListUrl = `${ATLAS_API_BASE}/groups/${groupId}/flexClusters`;
    const flexListRes = await atlasRequest(flexListUrl, config);
    if (flexListRes.ok) {
      const flexJson = await flexListRes.json();
      if (Array.isArray(flexJson?.results)) {
        candidates.push(...flexJson.results.map((c) => ({ cluster: c, isFlex: true })));
      }
    }
  } catch {
    // Ignore if Flex endpoint is unavailable
  }

  if (candidates.length === 0) {
    throw new Error(
      "No clusters found in this Atlas Project ID. Verify ATLAS_PROJECT_ID or set ATLAS_CLUSTER_NAME in backend/.env."
    );
  }

  const uriHostPrefix = extractHostPrefix(config.mongoUri);
  let picked = null;
  if (uriHostPrefix) {
    picked = candidates.find(({ cluster }) => {
      const cname = String(cluster?.name || "").toLowerCase();
      const srv = String(cluster?.connectionStrings?.standardSrv || "").toLowerCase();
      return (cname && cname === uriHostPrefix) || (srv && srv.includes(`://${uriHostPrefix}.`));
    });
  }
  if (!picked) {
    picked = candidates[0];
  }
  return extractClusterCapacity(picked.cluster, picked.isFlex);
}

export async function resolveLiveCapacity({ dbStats = null, force = false } = {}) {
  const config = getAtlasEnvConfig();

  // Case 1: Atlas Admin API configured -> live sync real cluster quota from MongoDB Atlas
  if (config.configured) {
    const now = Date.now();
    if (!force && cacheState.result && now < cacheState.expiresAt) {
      return {
        ...cacheState.result,
        syncConfigured: true,
        syncProvider: "atlas-api",
        syncStatus: "synced",
        syncError: "",
        isAtlasUri: config.isAtlasUri,
        atlasAuthType: config.authType,
        syncIntervalMinutes: config.syncIntervalMinutes,
      };
    }

    if (!inFlightPromise) {
      inFlightPromise = fetchAtlasClusterCapacity(config)
        .then((res) => {
          cacheState = {
            expiresAt: Date.now() + config.syncIntervalMs,
            result: res,
          };
          return { ok: true, data: res };
        })
        .catch((err) => ({
          ok: false,
          error: String(err?.message || "Failed to sync capacity from MongoDB Atlas.").slice(0, 260),
        }))
        .finally(() => {
          inFlightPromise = null;
        });
    }

    const outcome = await inFlightPromise;
    if (outcome.ok) {
      return {
        ...outcome.data,
        syncConfigured: true,
        syncProvider: "atlas-api",
        syncStatus: "synced",
        syncError: "",
        isAtlasUri: config.isAtlasUri,
        atlasAuthType: config.authType,
        syncIntervalMinutes: config.syncIntervalMinutes,
      };
    }

    // Keep cached last known quota if available, while surfacing the sync error cleanly
    return {
      ...(cacheState.result || { limitMb: null, clusterName: config.clusterName, tier: "", source: "atlas-api", syncedAt: null }),
      syncConfigured: true,
      syncProvider: "atlas-api",
      syncStatus: "error",
      syncError: outcome.error,
      isAtlasUri: config.isAtlasUri,
      atlasAuthType: config.authType,
      syncIntervalMinutes: config.syncIntervalMinutes,
    };
  }

  // Case 2: Self-hosted / local MongoDB (non-Atlas URI) -> use fsTotalSize if exposed by dbStats
  const fsTotalSize = Number(dbStats?.fsTotalSize || 0);
  if (!config.isAtlasUri && fsTotalSize > 0) {
    const limitMb = Number((fsTotalSize / (1024 * 1024)).toFixed(2));
    return {
      limitMb,
      clusterName: "Local MongoDB",
      tier: "Local Disk",
      source: "local-disk",
      syncedAt: new Date().toISOString(),
      syncConfigured: true,
      syncProvider: "local-disk",
      syncStatus: "synced",
      syncError: "",
      isAtlasUri: false,
      atlasAuthType: "none",
      syncIntervalMinutes: config.syncIntervalMinutes,
    };
  }

  // Case 3: Atlas URI detected (or no fsTotalSize) without Atlas API credentials yet
  return {
    limitMb: null,
    clusterName: config.clusterName,
    tier: "",
    source: "",
    syncedAt: null,
    syncConfigured: false,
    syncProvider: "manual",
    syncStatus: "not-configured",
    syncError: "",
    isAtlasUri: config.isAtlasUri,
    atlasAuthType: "none",
    syncIntervalMinutes: config.syncIntervalMinutes,
  };
}
