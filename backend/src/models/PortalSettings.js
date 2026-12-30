import mongoose from "mongoose";

const accountManagerItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const portalSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: "account_managers" },
    managers: { type: [accountManagerItemSchema], default: [] },
    allowNormalUsersAdd: { type: Boolean, default: true },
    // Configurable DB Storage Alert & Delivery Lock settings (key: "storage_alert_config")
    storageLimitMb: { type: Number, default: null },
    alertThresholdPercent: { type: Number, default: null },
    warningMessage: { type: String, trim: true, default: "" },
    // Live Storage Capacity Auto-Sync metadata
    storageSyncMode: { type: String, enum: ["auto", "manual"], default: "auto" },
    syncedLimitMb: { type: Number, default: null },
    syncedSource: { type: String, trim: true, default: "" },
    syncedTier: { type: String, trim: true, default: "" },
    syncedClusterName: { type: String, trim: true, default: "" },
    lastSyncedAt: { type: Date, default: null },
    // Portal Feature Flags (key: "portal_feature_flags")
    googleSignInEnabled: { type: Boolean, default: true },
    liveStorageSyncEnabled: { type: Boolean, default: true },
    localExcelEnabled: { type: Boolean, default: true },
    // Sheet Deletion Behavior (Default FALSE = keep row in Excel & Google Sheet with Status "DELETED (IP Free)")
    removeDeletedFromSheets: { type: Boolean, default: false },
    // Centralized Google Sheet Sync settings (key: "google_sheet_config")
    googleSheetEnabled: { type: Boolean, default: false },
    googleSheetWebhookUrl: { type: String, trim: true, default: "" },
    googleSheetSecret: { type: String, trim: true, default: "" },
    googleSheetUrl: { type: String, trim: true, default: "" },
    googleSheetTabName: { type: String, trim: true, default: "VM Delivery Records" },
    googleSheetLastSyncedAt: { type: Date, default: null },
    googleSheetLastError: { type: String, trim: true, default: "" },
    googleSheetLastRowCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

const PortalSettings =
  mongoose.models.PortalSettings ||
  mongoose.model("PortalSettings", portalSettingsSchema);

export default PortalSettings;
