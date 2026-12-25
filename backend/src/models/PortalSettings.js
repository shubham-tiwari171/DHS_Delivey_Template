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
  },
  { timestamps: true }
);

const PortalSettings =
  mongoose.models.PortalSettings ||
  mongoose.model("PortalSettings", portalSettingsSchema);

export default PortalSettings;
