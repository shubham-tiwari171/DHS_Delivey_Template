import { Router } from "express";
import { requireAdmin } from "../middleware/auth.js";
import {
  clearDraft,
  deleteAllVms,
  deleteVm,
  getByShareToken,
  getDraft,
  getVmById,
  listVms,
  saveDraft,
  saveVm,
  submitSalesUpdate,
  updateVmShare,
  updateVmStatus,
} from "../controllers/vmController.js";

const router = Router();

// Admin VM record CRUD (MongoDB)
router.get("/vms", requireAdmin, listVms);
router.get("/vms/:id", requireAdmin, getVmById);
router.post("/vms", requireAdmin, saveVm);
router.patch("/vms/:id/status", requireAdmin, updateVmStatus);
router.patch("/vms/:id/share", requireAdmin, updateVmShare);
router.delete("/vms/:id", requireAdmin, deleteVm);
router.delete("/vms", requireAdmin, deleteAllVms);

// Admin auto-draft (MongoDB)
router.get("/draft", requireAdmin, getDraft);
router.put("/draft", requireAdmin, saveDraft);
router.delete("/draft", requireAdmin, clearDraft);

// Public Sales Share Link endpoints (MongoDB)
router.get("/share/:token", getByShareToken);
router.patch("/share/:token", submitSalesUpdate);

export default router;
