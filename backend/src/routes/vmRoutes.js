import { Router } from "express";
import { requireAdminKey } from "../middleware/auth.js";
import {
  clearDraft,
  deleteAllVms,
  deleteVm,
  getDraft,
  getShare,
  getVm,
  listVms,
  saveDraft,
  saveVm,
  submitShare,
  updateShare,
  updateStatus,
} from "../controllers/vmController.js";

const router = Router();

router.get("/health", (req, res) => {
  res.json({ data: { ok: true, time: new Date().toISOString() } });
});

router.get("/vms", requireAdminKey, listVms);
router.get("/vms/:id", requireAdminKey, getVm);
router.post("/vms", requireAdminKey, saveVm);
router.patch("/vms/:id/status", requireAdminKey, updateStatus);
router.patch("/vms/:id/share", requireAdminKey, updateShare);
router.delete("/vms/:id", requireAdminKey, deleteVm);
router.delete("/vms", requireAdminKey, deleteAllVms);

router.get("/draft", requireAdminKey, getDraft);
router.put("/draft", requireAdminKey, saveDraft);
router.delete("/draft", requireAdminKey, clearDraft);

router.get("/share/:token", getShare);
router.patch("/share/:token", submitShare);

export default router;
