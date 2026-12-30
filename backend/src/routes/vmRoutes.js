import mongoose from "mongoose";
import { Router } from "express";
import {
  authenticateSession,
  requireApproved,
  requireSuperAdmin,
  requireSystemAdmin,
} from "../middleware/auth.js";
import { enforceOwnerAuthority } from "../middleware/ownerGuard.js";
import {
  createOrPreApproveUser,
  deleteUser,
  getAuthConfig,
  getMe,
  googleLogin,
  listUsers,
  passwordLogin,
  setRequestedRole,
  updateUserAccess,
} from "../controllers/authController.js";
import {
  bulkDeleteVms,
  createSalesRequest,
  deleteAllVms,
  deleteVm,
  getGoogleSheetSettings,
  getStorage,
  getVm,
  listVms,
  markAllNotificationsRead,
  markNotificationRead,
  saveVm,
  syncGoogleSheetNow,
  syncStorageCapacity,
  testGoogleSheetConnection,
  updateGoogleSheetSettings,
  updateStatus,
  updateStorageSettings,
} from "../controllers/vmController.js";
import {
  addAccountManager,
  deleteAccountManager,
  getAccountManagers,
  updateAccountManagerPermission,
} from "../controllers/accountManagerController.js";

const router = Router();

// Public health & auth endpoints
router.get("/health", (req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.json({
    data: {
      ok: connected,
      dbConnected: connected,
      dbName: mongoose.connection.name || "",
      time: new Date().toISOString(),
    },
  });
});

router.get("/auth/config", getAuthConfig);
router.post("/auth/google", googleLogin);
router.post("/auth/login", passwordLogin);

// Authenticated session endpoints (also accessible to PENDING users checking status)
router.get("/auth/me", authenticateSession, getMe);
router.patch("/auth/request-role", authenticateSession, setRequestedRole);

// Sales & Admin approved users can submit new VM creation requests
router.post("/sales-request", authenticateSession, requireApproved, createSalesRequest);

// System Admin & Super Admin only VM routes (SALES & PENDING receive 403)
router.get("/storage", authenticateSession, requireApproved, getStorage);
router.patch("/storage/settings", authenticateSession, requireSuperAdmin, updateStorageSettings);
router.post("/storage/sync", authenticateSession, requireSystemAdmin, syncStorageCapacity);

// Centralized Google Sheet Auto-Sync routes (100% Free Apps Script Webhook)
router.get("/google-sheet/settings", authenticateSession, requireSystemAdmin, getGoogleSheetSettings);
router.patch("/google-sheet/settings", authenticateSession, requireSuperAdmin, updateGoogleSheetSettings);
router.post("/google-sheet/test", authenticateSession, requireSuperAdmin, testGoogleSheetConnection);
router.post("/google-sheet/sync", authenticateSession, requireSystemAdmin, syncGoogleSheetNow);
router.get("/vms", authenticateSession, requireSystemAdmin, listVms);
router.post("/vms/bulk-delete", authenticateSession, requireSystemAdmin, bulkDeleteVms);
router.get("/vms/:id", authenticateSession, requireSystemAdmin, getVm);
router.post("/vms", authenticateSession, requireSystemAdmin, saveVm);
router.patch("/vms/:id/status", authenticateSession, requireSystemAdmin, updateStatus);
router.delete("/vms/:id", authenticateSession, requireSystemAdmin, deleteVm);
router.delete("/vms", authenticateSession, requireSystemAdmin, deleteAllVms);
router.patch("/vms/:id/read", authenticateSession, requireSystemAdmin, markNotificationRead);
router.patch("/notifications/read-all", authenticateSession, requireSystemAdmin, markAllNotificationsRead);

// Super Admin ONLY user management & approval routes
router.get("/users", authenticateSession, requireSuperAdmin, listUsers);
router.post("/users", authenticateSession, requireSuperAdmin, enforceOwnerAuthority, createOrPreApproveUser);
router.patch("/users/:id", authenticateSession, requireSuperAdmin, enforceOwnerAuthority, updateUserAccess);
router.delete("/users/:id", authenticateSession, requireSuperAdmin, enforceOwnerAuthority, deleteUser);

// Account Managers Directory (MongoDB-backed, synced across all users)
router.get("/account-managers", authenticateSession, requireApproved, getAccountManagers);
router.post("/account-managers", authenticateSession, requireApproved, addAccountManager);
router.delete("/account-managers", authenticateSession, requireApproved, deleteAccountManager);
router.patch(
  "/account-managers/permission",
  authenticateSession,
  requireSuperAdmin,
  updateAccountManagerPermission
);

export default router;
