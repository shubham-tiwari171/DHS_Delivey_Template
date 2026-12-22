import mongoose from "mongoose";

const driveSchema = new mongoose.Schema(
  {
    letter: { type: String, default: "C:" },
    size: { type: String, default: "100" },
    unit: { type: String, default: "GB" },
  },
  { _id: false }
);

const vmItemSchema = new mongoose.Schema(
  {
    id: { type: String, default: "" },
    hostName: { type: String, default: "" },
    os: { type: String, default: "" },
    osOther: { type: String, default: "" },
    publicIp: { type: String, default: "", trim: true },
    privateIp: { type: String, default: "", trim: true },
    cpu: { type: String, default: "" },
    cpuOther: { type: String, default: "" },
    ram: { type: String, default: "" },
    ramOther: { type: String, default: "" },
    drives: { type: [driveSchema], default: () => [{ letter: "C:", size: "100", unit: "GB" }] },
    customerId: { type: String, default: "" },
    firewallPorts: {
      type: String,
      default: "RDP - 18526\nHTTP - 80\nHTTPS - 443\nODBC port range - 8000-8030",
    },
    countriesAllowed: { type: String, default: "India" },
    username: { type: String, default: "" },
    password: { type: String, default: "" },
    remoteAccess: { type: String, default: "RDP" },
    rdpPort: { type: String, default: "18526" },
    controlPanel: { type: String, default: "N/A" },
    sqlUser: { type: String, default: "N/A" },
    sqlPassword: { type: String, default: "N/A" },
  },
  { _id: false }
);

const extraContactSchema = new mongoose.Schema(
  {
    label: { type: String, default: "Alt Contact" },
    phone: { type: String, default: "" },
    email: { type: String, default: "" },
  },
  { _id: false }
);

const vmRecordSchema = new mongoose.Schema(
  {
    recordId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
      index: true,
    },
    status: {
      type: String,
      enum: ["DRAFT", "PENDING_SALES", "SUBMITTED", "DELIVERED"],
      default: "DRAFT",
    },
    shareToken: {
      type: String,
      sparse: true,
      unique: true,
      index: true,
    },
    shareRevoked: { type: Boolean, default: false },
    shareExpiresAt: { type: Number, default: 0 },
    sharePasswordHash: { type: String, default: "" },
    shareLockPrefilled: { type: Boolean, default: true },
    shareSections: {
      customer: { type: Boolean, default: true },
      vms: { type: Boolean, default: false },
      security: { type: Boolean, default: false },
      acceptance: { type: Boolean, default: false },
    },
    customer: {
      title: { type: String, default: "Mr." },
      name: { type: String, default: "" },
      accountManager: { type: String, default: "" },
      accountManagerOther: { type: String, default: "" },
      accountManagerEmail: { type: String, default: "" },
      accountManagerEmailOther: { type: String, default: "" },
      contact: { type: String, default: "" },
      email: { type: String, default: "" },
      extraContacts: { type: [extraContactSchema], default: [] },
      orderRef: { type: String, default: "" },
      ticketId: { type: String, default: "" },
      serviceType: { type: String, default: "DHS Cloud – VM Hosting" },
      deliveryDate: { type: String, default: "" },
    },
    vms: {
      type: [vmItemSchema],
      default: () => [{}],
    },
    security: {
      antivirus: { type: String, default: "Yes" },
      monitoring: { type: String, default: "Enabled" },
      backupPolicy: { type: String, default: "Daily Backup\nRetention: 6Hrs / 7 Days" },
      firewallProtection: { type: String, default: "Shared Firewall" },
      rdpSshAccess: { type: String, default: "Enabled" },
      sslAddons: { type: String, default: "No" },
      specialNotes: { type: String, default: "-" },
      serviceTenure: { type: String, default: "" },
    },
    acceptance: {
      representativeName: { type: String, default: "" },
      signatureDataUrl: { type: String, default: "" },
      date: { type: String, default: "" },
    },
  },
  { timestamps: true }
);

export const VmRecord = mongoose.model("VmRecord", vmRecordSchema);
