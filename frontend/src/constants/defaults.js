export const ACCOUNT_MANAGERS = [
  { name: "Varun Kumar", email: "Varun@dhscloudservices.com" },
  { name: "Jatin Baluni", email: "jatin@dhscloudservices.com" },
  { name: "Arpit Varshney", email: "arpit@dhscloudservices.com" },
  { name: "Shobhit Varshney", email: "Shobhit.Varshney@dhscloudservices.com" },
  { name: "Sukriti Pandey", email: "sukriti@dhscloudservices.com" },
  { name: "Ankit", email: "ankit@dhscloudservices.com" },
  { name: "Amit Gaurav", email: "Amit.Gaurav@dhscloudservices.com" },
];

export const VM_HOST_OPTIONS = [
  "Tally Server",
  "Busy Server",
  "ERP Server",
  "App Server",
  "Database Server",
  "Web Server",
  "Backup Server",
  "Active Directory / DC",
  "Production VM",
  "Staging / Test VM",
];

export const OS_GROUPS = [
  {
    label: "Windows Server",
    options: [
      "Windows Server 2012 R2",
      "Windows Server 2016",
      "Windows Server 2019",
      "Windows Server 2022",
      "Windows Server 2025",
    ],
  },
  {
    label: "Linux",
    options: [
      "Ubuntu 20.04 LTS",
      "Ubuntu 22.04 LTS",
      "Ubuntu 24.04 LTS",
      "Debian 11",
      "Debian 12",
      "CentOS 7",
      "CentOS Stream 9",
      "AlmaLinux 8",
      "AlmaLinux 9",
      "Rocky Linux 8",
      "Rocky Linux 9",
      "Red Hat Enterprise Linux 8",
      "Red Hat Enterprise Linux 9",
    ],
  },
];

export const CPU_OPTIONS = [
  "1 vCPU",
  "2 vCPU",
  "4 vCPU",
  "6 vCPU",
  "8 vCPU",
  "12 vCPU",
  "16 vCPU",
  "24 vCPU",
  "32 vCPU",
];

export const RAM_OPTIONS = [
  "1 GB",
  "2 GB",
  "4 GB",
  "8 GB",
  "12 GB",
  "16 GB",
  "24 GB",
  "32 GB",
  "48 GB",
  "64 GB",
  "128 GB",
];

export const DRIVE_LETTERS = [
  "A:", "B:", "C:", "D:", "E:", "F:", "G:", "H:", "I:", "J:", "K:", "L:", "M:", "N:", "O:", "P:", "Q:", "R:", "S:", "T:", "U:", "V:", "W:", "X:", "Y:", "Z:",
  "/ (Root)",
  "/data",
];

export const BACKUP_PRESETS = [
  "Daily Backup\nRetention: 6Hrs / 7 Days",
  "Every 6 Hours\nRetention: 7 Days",
  "Daily Backup\nRetention: 15 Days",
  "Weekly Backup\nRetention: 4 Weeks",
  "No Backup",
];

export const DEFAULT_FIREWALL_PORTS =
  "RDP - 18526\nHTTP - 80\nHTTPS - 443\nODBC port range - 8000-8030";

export const RECORD_STATUSES = [
  { value: "DRAFT", label: "Draft" },
  { value: "PENDING_SALES", label: "Pending Sales" },
  { value: "SUBMITTED", label: "Submitted" },
  { value: "DELIVERED", label: "Delivered" },
];

export const EXPIRY_OPTIONS = [
  { value: 6, label: "6 Hours" },
  { value: 24, label: "24 Hours" },
  { value: 72, label: "3 Days" },
  { value: 168, label: "7 Days" },
  { value: 0, label: "No Expiry" },
];

export const ESCALATION_MATRIX = [
  {
    level: "L1",
    name: "Support Team",
    telegram: "https://web.telegram.org/k/#@dhscloudsupportbot",
    phone: "+91 8069880300",
    email: "helpdesk@dhscloudservices.com",
  },
  {
    level: "L2",
    name: "Laxmendra Pratap",
    phone: "+91 9311299634",
    email: "pratap@dhscloudservices.com",
  },
  {
    level: "L3",
    name: "Aayush Gaur",
    phone: "+91 9899389990",
    email: "aayush@dhscloudservices.com",
  },
  {
    level: "L4",
    name: "Hitesh Leekha",
    phone: "+91 9467441711",
    email: "hitesh@dhscloudservices.com",
  },
];

export function createEmptyVm() {
  return {
    id: `vm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    hostName: "",
    hostNameOther: "",
    os: "",
    osOther: "",
    publicIp: "",
    privateIp: "",
    cpu: "",
    cpuOther: "",
    ram: "",
    ramOther: "",
    drives: [{ letter: "C:", size: "", unit: "GB" }],
    customerId: "",
    firewallPorts: DEFAULT_FIREWALL_PORTS,
    countriesAllowed: "India",
    username: "",
    password: "",
    remoteAccess: "RDP",
    rdpPort: "18526",
    controlPanel: "N/A",
    sqlUser: "N/A",
    sqlPassword: "N/A",
  };
}

export function createInitialReport() {
  return {
    id: "",
    status: "DRAFT",
    updatedAt: "",
    shareToken: "",
    shareRevoked: false,
    shareSections: {
      customer: false,
      vms: false,
      security: false,
      acceptance: false,
    },
    customer: {
      title: "Mr.",
      name: "",
      accountManager: "",
      accountManagerOther: "",
      accountManagerEmail: "",
      accountManagerEmailOther: "",
      contact: "",
      email: "",
      extraContacts: [],
      orderRef: "",
      ticketId: "",
      serviceType: "DHS Cloud – VM Hosting",
      deliveryDate: "",
    },
    vms: [createEmptyVm()],
    security: {
      antivirus: "Yes",
      monitoring: "Enabled",
      backupPolicy:
        "Daily backup: 3 copies per day, every 6 hours\nBackup time: 00:00 to 01:00, 06:00 to 07:00, 12:00 to 13:00\nRetention: 7 days (21 restore points)",
      backupSchedule: {
        retentionDays: 7,
        copiesPerDay: 3,
        startHour: 0,
        intervalHours: 6,
      },
      firewallProtection: "Shared Firewall",
      rdpSshAccess: "Enabled",
      sslAddons: "No",
      specialNotes: "-",
      serviceTenure: "",
    },
    acceptance: {
      representativeName: "",
      signatureDataUrl: "",
      date: "",
    },
  };
}

export function calcTotalStorage(drives = []) {
  let totalGb = 0;
  for (const d of drives) {
    const val = parseFloat(d.size);
    if (!Number.isFinite(val) || val <= 0) continue;
    totalGb += d.unit === "TB" ? val * 1024 : val;
  }
  if (totalGb <= 0) return "";
  if (totalGb >= 1024 && totalGb % 1024 === 0) return `${totalGb / 1024} TB`;
  if (totalGb >= 1024) return `${(totalGb / 1024).toFixed(2)} TB (${Math.round(totalGb)} GB)`;
  return `${Math.round(totalGb)} GB`;
}


export const BACKUP_RETENTION_DAYS = [
  ...Array.from({ length: 30 }, (_, i) => i + 1),
  45,
  60,
  90,
  120,
  180,
  365,
];

export const BACKUP_COPIES_PER_DAY = Array.from({ length: 24 }, (_, i) => i + 1);
export const BACKUP_START_HOURS = Array.from({ length: 24 }, (_, i) => i);

export function getValidBackupIntervals(copiesPerDay) {
  if (copiesPerDay <= 1) return [];
  const all = Array.from({ length: 23 }, (_, i) => i + 1);
  return all.filter((h) => (copiesPerDay - 1) * h < 24);
}

export function getBestBackupInterval(copiesPerDay) {
  if (copiesPerDay <= 1) return 0;
  const valid = getValidBackupIntervals(copiesPerDay);
  const ideal = 24 / copiesPerDay;
  let best = valid[0] || 1;
  valid.forEach((h) => {
    if (h <= ideal) best = h;
  });
  return best;
}

export function formatHourWindow(hour) {
  const pad = (n) => (n < 10 ? `0${n}` : `${n}`);
  return `${pad(hour % 24)}:00 to ${pad((hour + 1) % 24)}:00`;
}

export function formatBackupPolicy({ retentionDays, copiesPerDay, startHour, intervalHours }) {
  const times = [];
  for (let i = 0; i < copiesPerDay; i++) {
    const h = (startHour + i * (copiesPerDay > 1 ? intervalHours : 0)) % 24;
    times.push(formatHourWindow(h));
  }
  const restorePoints = copiesPerDay * retentionDays;
  return (
    `Daily backup: ${copiesPerDay} ${copiesPerDay === 1 ? "copy" : "copies"} per day` +
    (copiesPerDay > 1 ? `, every ${intervalHours} ${intervalHours === 1 ? "hour" : "hours"}` : "") +
    `\nBackup time: ${times.join(", ")}` +
    `\nRetention: ${retentionDays} ${retentionDays === 1 ? "day" : "days"} (${restorePoints} restore points)`
  );
}
