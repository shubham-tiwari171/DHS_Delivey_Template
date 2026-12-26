import mongoose from "mongoose";
import { PortalUser } from "../models/PortalUser.js";
import { isOwnerEmail, isOwnerIdentifier } from "../utils/ownerBootstrap.js";

export { isOwnerEmail };

const isSuperRole = (role) =>
  ["SUPER_USER", "SUPER_ADMIN"].includes(String(role || "").toUpperCase());

/**
 * Enforces Project Owner authority on user-management endpoints:
 * 1. Nobody (not even another Super Admin) can modify, disable, delete, change password,
 *    or pre-approve-overwrite the Project Owner account or claim the Owner username.
 * 2. Non-owner Super Admins cannot modify/delete other Super Admins.
 * 3. The Project Owner can manage everyone else (including other Super Admins).
 */
export async function enforceOwnerAuthority(req, res, next) {
  try {
    const requesterEmail = String(req.user?.email || "").trim().toLowerCase();
    const requesterIsOwner =
      Boolean(req.user?.isPrimarySuperAdmin) || isOwnerEmail(requesterEmail);

    const targetId = req.params?.id;
    const bodyEmail = String(req.body?.email || "").trim().toLowerCase();
    const bodyUsername = String(req.body?.username || "").trim().toLowerCase();

    let targetUser = null;
    if (targetId && mongoose.Types.ObjectId.isValid(targetId)) {
      targetUser = await PortalUser.findById(targetId).lean();
    } else if (bodyEmail) {
      targetUser = await PortalUser.findOne({ email: bodyEmail }).lean();
    }

    const targetEmail = String(targetUser?.email || bodyEmail || "")
      .trim()
      .toLowerCase();
    const targetIsOwner =
      Boolean(targetUser?.isPrimarySuperAdmin) ||
      isOwnerEmail(targetEmail) ||
      (Boolean(bodyUsername) && isOwnerIdentifier(bodyUsername));

    if (targetIsOwner) {
      return res.status(403).json({
        error: "Project Owner account is protected and cannot be modified.",
      });
    }

    if (!requesterIsOwner && isSuperRole(targetUser?.role)) {
      return res.status(403).json({
        error: "Only the Project Owner can modify another Super Admin.",
      });
    }

    return next();
  } catch (err) {
    return res.status(500).json({ error: "Authorization check failed." });
  }
}
