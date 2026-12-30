import axios from "axios";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
const TOKEN_STORAGE_KEY = "dhs_portal_session_token_v1";

const apiClient = axios.create({
  baseURL: API_URL,
  timeout: 30000,
  headers: {
    "Content-Type": "application/json",
  },
});

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export function setStoredToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function clearStoredToken() {
  setStoredToken("");
}

async function request(method, url, { data = undefined, auth = true } = {}) {
  try {
    const headers = {};
    if (auth) {
      const token = getStoredToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }

    const res = await apiClient.request({
      method,
      url,
      data,
      headers,
    });
    return res.data?.data !== undefined ? res.data.data : res.data;
  } catch (err) {
    if (err.response) {
      const status = err.response.status;
      if (auth && status === 401) {
        clearStoredToken();
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("dhs:unauthorized"));
        }
      }
      const msg =
        err.response.data?.error ||
        err.response.data?.message ||
        `Request failed (${status})`;
      const serverErr = new Error(msg);
      serverErr.isNetworkError = false;
      serverErr.status = status;
      throw serverErr;
    }
    const netErr = new Error(
      `Backend not reachable at ${API_URL}. Make sure backend server is running.`
    );
    netErr.isNetworkError = true;
    throw netErr;
  }
}

export const vmApi = {
  getStoredToken,
  setStoredToken,
  clearStoredToken,

  health: () => request("get", "/health", { auth: false }),
  getAuthConfig: () => request("get", "/auth/config", { auth: false }),
  loginWithGoogle: async (credential) => {
    const data = await request("post", "/auth/google", {
      auth: false,
      data: { credential },
    });
    if (data?.token) setStoredToken(data.token);
    return data;
  },
  loginWithPassword: async (username, password) => {
    const data = await request("post", "/auth/login", {
      auth: false,
      data: { username, password },
    });
    if (data?.token) setStoredToken(data.token);
    return data;
  },
  signupUser: (payload) =>
    request("post", "/auth/signup", {
      auth: false,
      data: payload,
    }),
  checkAuthStatus: async (email) => {
    const data = await request(
      "get",
      `/auth/status?email=${encodeURIComponent(email)}`,
      { auth: false }
    );
    if (data?.token) setStoredToken(data.token);
    return data;
  },
  getMe: async () => {
    const data = await request("get", "/auth/me", { auth: true });
    if (data?.token) setStoredToken(data.token);
    return data;
  },
  setRequestedRole: (requestedRole) =>
    request("patch", "/auth/request-role", {
      auth: true,
      data: { requestedRole },
    }),

  // Super Admin ONLY user management
  listUsers: () => request("get", "/users", { auth: true }),
  preApproveUser: ({ email, name = "", username = "", password = "", role = "SALES" }) =>
    request("post", "/auth/admin/pre-approve", {
      auth: true,
      data: { email, name, username, password, role },
    }),
  changeUserPassword: (id, { newPassword, username = "" }) =>
    request("patch", `/auth/admin/users/${encodeURIComponent(id)}/password`, {
      auth: true,
      data: { newPassword, username },
    }),
  forgotPassword: ({ email, username, newPassword }) =>
    request("post", "/auth/forgot-password", {
      auth: false,
      data: { email, username, newPassword },
    }),
  updateUserAccess: (id, patch) =>
    request("patch", `/users/${encodeURIComponent(id)}`, {
      auth: true,
      data: patch,
    }),
  deleteUser: (id) =>
    request("delete", `/users/${encodeURIComponent(id)}`, { auth: true }),

  // VM & Storage endpoints
  getStorage: () => request("get", "/storage", { auth: true }),
  updateStorageSettings: (payload) =>
    request("patch", "/storage/settings", {
      auth: true,
      data: payload,
    }),
  syncStorageCapacity: (payload = {}) =>
    request("post", "/storage/sync", {
      auth: true,
      data: payload,
    }),
  listVms: () => request("get", "/vms", { auth: true }),
  getVm: (id) => request("get", `/vms/${encodeURIComponent(id)}`, { auth: true }),
  saveVm: (report, statusOverride = null) =>
    request("post", "/vms", {
      auth: true,
      data: {
        ...report,
        ...(statusOverride ? { status: statusOverride } : {}),
      },
    }),
  updateStatus: (id, status, { vmIndex = null, superOverride = null } = {}) =>
    request("patch", `/vms/${encodeURIComponent(id)}/status`, {
      auth: true,
      data: {
        status,
        ...(typeof vmIndex === "number" ? { vmIndex } : {}),
        ...(superOverride ? { superOverride } : {}),
      },
    }),
  deleteVm: (id, vmIndex = null) =>
    request(
      "delete",
      `/vms/${encodeURIComponent(id)}${typeof vmIndex === "number" ? `?vmIndex=${vmIndex}` : ""}`,
      { auth: true }
    ),
  bulkDeleteVms: (items) =>
    request("post", "/vms/bulk-delete", {
      auth: true,
      data: { items },
    }),
  deleteAllVms: () => request("delete", "/vms", { auth: true }),

  createSalesRequest: (report, submittedBy = "") =>
    request("post", "/sales-request", {
      auth: true,
      data: { report, salesSubmittedBy: submittedBy },
    }),
  markNotificationRead: (id) =>
    request("patch", `/vms/${encodeURIComponent(id)}/read`, { auth: true }),
  markAllNotificationsRead: () =>
    request("patch", "/notifications/read-all", { auth: true }),

  // Account Managers Directory (MongoDB-backed)
  getAccountManagers: () => request("get", "/account-managers", { auth: true }),
  addAccountManager: ({ name, email }) =>
    request("post", "/account-managers", {
      auth: true,
      data: { name, email },
    }),
  deleteAccountManager: (email) =>
    request(
      "delete",
      `/account-managers?email=${encodeURIComponent(email)}`,
      { auth: true }
    ),
  setAccountManagerPermission: (allowNormalUsersAdd) =>
    request("patch", "/account-managers/permission", {
      auth: true,
      data: { allowNormalUsersAdd: Boolean(allowNormalUsersAdd) },
    }),

  // Centralized Google Sheet Auto-Sync endpoints
  getGoogleSheetSettings: () =>
    request("get", "/google-sheet/settings", { auth: true }),
  updateGoogleSheetSettings: (payload) =>
    request("patch", "/google-sheet/settings", {
      auth: true,
      data: payload,
    }),
  testGoogleSheetConnection: (payload = {}) =>
    request("post", "/google-sheet/test", {
      auth: true,
      data: payload,
    }),
  syncGoogleSheetNow: () =>
    request("post", "/google-sheet/sync", { auth: true }),
};
