import mongoose from "mongoose";

const vmRecordSchema = new mongoose.Schema(
  {
    recordId: { type: String, required: true, unique: true, index: true },
    status: {
      type: String,
      enum: ["VM_REQUESTED", "SAVED", "PENDING_SALES", "SUBMITTED", "DELIVERED", "DRAFT"],
      default: "SAVED",
    },
    salesRequested: { type: Boolean, default: false },
    salesSubmittedBy: { type: String, default: "" },
    salesSubmittedAt: { type: Date, default: null },
    notificationRead: { type: Boolean, default: true },
    notificationMessage: { type: String, default: "" },
    shareToken: { type: String, default: "", index: true },
    shareRevoked: { type: Boolean, default: false },
    shareExpiresAt: { type: Number, default: 0 },
    sharePasswordHash: { type: String, default: "" },
    shareLockPrefilled: { type: Boolean, default: true },
    shareSections: { type: mongoose.Schema.Types.Mixed, default: {} },
    customer: { type: mongoose.Schema.Types.Mixed, default: {} },
    vms: { type: [mongoose.Schema.Types.Mixed], default: [] },
    security: { type: mongoose.Schema.Types.Mixed, default: {} },
    acceptance: { type: mongoose.Schema.Types.Mixed, default: {} },
    lastDownloadedFormat: { type: String, default: "" },
    lastDownloadedFiles: { type: [String], default: [] },
    deliveredAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const VmRecord = mongoose.model("VmRecord", vmRecordSchema);
