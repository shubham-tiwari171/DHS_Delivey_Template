import axios from "axios";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
const ADMIN_KEY = import.meta.env.VITE_ADMIN_KEY || "change-this-admin-key";
const SUPER_KEY = import.meta.env.VITE_SUPER_KEY || "change-this-super-key";

const apiClient = axios.create({
  baseURL: API_URL,
  timeout: 30000,
  headers: {
    "Content-Type": "application/json",
  },
});

async function request(method, url, { data = undefined, admin = false, superUser = false } = {}) {
  try {
    const headers = {};
    if (admin) headers["x-admin-key"] = ADMIN_KEY;
    if (superUser) headers["x-super-key"] = SUPER_KEY;

    const res = await apiClient.request({
      method,
      url,
      data,
      headers,
    });
    return res.data?.data;
  } catch (err) {
    if (err.response) {
      const msg = err.response.data?.error || `Request failed (${err.response.status})`;
      const serverErr = new Error(msg);
      serverErr.isNetworkError = false;
      serverErr.status = err.response.status;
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
  health: () => request("get", "/health"),
  listVms: () => request("get", "/vms", { admin: true }),
  getVm: (id) => request("get", `/vms/${encodeURIComponent(id)}`, { admin: true }),
  saveVm: (report, statusOverride = null, { superUser = false } = {}) =>
    request("post", "/vms", {
      admin: true,
      superUser,
      data: {
        ...report,
        ...(statusOverride ? { status: statusOverride } : {}),
      },
    }),
  updateStatus: (id, status, { vmIndex = null, superUser = false } = {}) =>
    request("patch", `/vms/${encodeURIComponent(id)}/status`, {
      admin: true,
      superUser,
      data: {
        status,
        ...(typeof vmIndex === "number" ? { vmIndex } : {}),
      },
    }),
  updateShare: (id, shareConfig) =>
    request("patch", `/vms/${encodeURIComponent(id)}/share`, {
      admin: true,
      data: shareConfig,
    }),
  deleteVm: (id) => request("delete", `/vms/${encodeURIComponent(id)}`, { admin: true }),
  deleteAllVms: () => request("delete", "/vms", { admin: true }),

  getShare: (token) => request("get", `/share/${encodeURIComponent(token)}`),
  submitShare: (token, report) =>
    request("patch", `/share/${encodeURIComponent(token)}`, {
      data: { report },
    }),
};
