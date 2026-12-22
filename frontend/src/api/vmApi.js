const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";
const ADMIN_KEY = import.meta.env.VITE_ADMIN_KEY || "change-this-admin-key";
// testing: console.log("API_URL:", API_URL, "ADMIN_KEY:", ADMIN_KEY); 
async function request(path, options = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.admin ? { "x-admin-key": ADMIN_KEY } : {}),
      ...(options.headers || {}),
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json.error || `Request failed (${res.status})`);
  }
  return json.data;
}

export const vmApi = {
  // Records
  listVms: () => request("/vms", { admin: true }),
  getVm: (id) => request(`/vms/${encodeURIComponent(id)}`, { admin: true }),
  saveVm: (report, statusOverride = null) =>
    request("/vms", {
      method: "POST",
      admin: true,
      body: JSON.stringify({
        ...report,
        ...(statusOverride ? { status: statusOverride } : {}),
      }),
    }),
  updateStatus: (id, status) =>
    request(`/vms/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      admin: true,
      body: JSON.stringify({ status }),
    }),
  updateShare: (id, shareConfig) =>
    request(`/vms/${encodeURIComponent(id)}/share`, {
      method: "PATCH",
      admin: true,
      body: JSON.stringify(shareConfig),
    }),
  deleteVm: (id) =>
    request(`/vms/${encodeURIComponent(id)}`, {
      method: "DELETE",
      admin: true,
    }),
  deleteAllVms: () =>
    request("/vms", {
      method: "DELETE",
      admin: true,
    }),

  // Drafts (MongoDB)
  getDraft: () => request("/draft", { admin: true }),
  saveDraft: (report) =>
    request("/draft", {
      method: "PUT",
      admin: true,
      body: JSON.stringify({ report }),
    }),
  clearDraft: () =>
    request("/draft", {
      method: "DELETE",
      admin: true,
    }),

  // Sales Share Links (MongoDB)
  getShare: (token) => request(`/share/${encodeURIComponent(token)}`),
  submitShare: (token, report) =>
    request(`/share/${encodeURIComponent(token)}`, {
      method: "PATCH",
      body: JSON.stringify({ report }),
    }),
};
