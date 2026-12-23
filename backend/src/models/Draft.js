import mongoose from "mongoose";

const draftSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: "admin_default" },
    report: { type: mongoose.Schema.Types.Mixed, required: true },
    savedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export const Draft = mongoose.model("Draft", draftSchema);
