import mongoose from "mongoose";

const portalUserSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    name: { type: String, trim: true, default: "" },
    fullName: { type: String, trim: true, default: "" },
    username: { type: String, unique: true, sparse: true, trim: true },
    passwordHash: { type: String, default: null },
    googleSub: { type: String, default: "" },
    role: {
      type: String,
      enum: ["PENDING", "UNASSIGNED", "SALES", "USER", "SUPPORT", "SYSTEM_ADMIN", "SUPER_USER", "SUPER_ADMIN"],
      default: "PENDING",
    },
    status: {
      type: String,
      enum: ["PENDING", "APPROVED", "DISABLED"],
      default: "PENDING",
    },
    isPrimarySuperAdmin: { type: Boolean, default: false },
    canDeleteAll: { type: Boolean, default: false },
    canDeleteDelivered: { type: Boolean, default: false },
    requestedTeam: {
      type: String,
      enum: ["Sales Team", "Support Team", "None"],
      default: "None",
    },
    requestedRole: { type: String, default: "" },
    authProvider: {
      type: String,
      enum: ["google", "local"],
      default: "google",
    },
    approvedBy: { type: String, default: "" },
    approvedAt: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    collection: "portalusers",
  }
);

export const PortalUser =
  mongoose.models.PortalUser || mongoose.model("PortalUser", portalUserSchema);
export default PortalUser;
