import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, default: "" },
    fullName: { type: String, trim: true, default: "" },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    username: { type: String, unique: true, sparse: true, trim: true },
    passwordHash: { type: String, default: null },
    authProvider: {
      type: String,
      enum: ["google", "local"],
      required: true,
      default: "google",
    },
    requestedTeam: {
      type: String,
      enum: ["Sales Team", "Support Team", "None"],
      default: "None",
    },
    requestedRole: { type: String, default: "" },
    role: {
      type: String,
      enum: ["UNASSIGNED", "SALES", "USER", "SUPPORT", "SYSTEM_ADMIN", "SUPER_USER", "SUPER_ADMIN"],
      default: "UNASSIGNED",
    },
    status: {
      type: String,
      enum: ["PENDING", "APPROVED", "DISABLED"],
      default: "PENDING",
    },
    lastLoginAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    collection: "portalusers", // Save directly inside existing portalusers collection
  }
);

export const User = mongoose.model("User", userSchema);
export default User;
