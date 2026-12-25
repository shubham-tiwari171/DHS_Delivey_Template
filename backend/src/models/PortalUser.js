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
    name: { type: String, default: "" },
    // picture: { type: String, default: "" },
    googleSub: { type: String, default: "" },
    role: {
      type: String,
      enum: ["PENDING", "SALES", "USER", "SUPER_USER"],
      default: "PENDING",
    },
    status: {
      type: String,
      enum: ["PENDING", "APPROVED", "DISABLED"],
      default: "PENDING",
    },
    requestedRole: {
      type: String,
      enum: ["", "SALES", "USER"],
      default: "",
    },
    authProvider: { type: String, default: "google" },
    approvedBy: { type: String, default: "" },
    approvedAt: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const PortalUser = mongoose.model("PortalUser", portalUserSchema);
