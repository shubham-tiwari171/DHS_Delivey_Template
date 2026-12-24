import { calcTotalStorage } from "../constants/defaults";

function validatePersonName(val, strict) {
  const s = String(val || "").trim();
  if (!s) return strict ? "This field is required" : "";
  if (/\d/.test(s)) return "Numbers are not allowed in a name. Use letters only, e.g. Amit Sharma";
  if (!/^[a-zA-Z\s.'-]+$/.test(s)) return "Symbols are not allowed. Use letters, spaces and . ' - only";
  const letters = s.replace(/[^a-zA-Z]/g, "");
  if (letters.length < 2) return "Too short. Enter at least 2 letters, e.g. Amit";
  return "";
}

function validateEmail(val, strict) {
  const s = String(val || "").trim();
  if (!s) return strict ? "This field is required" : "";
  if (!s.includes("@")) return "The @ symbol is missing. Example: name@gmail.com or name@outlook.com";
  const parts = s.split("@");
  if (parts.length > 2) return "Use only one @ symbol. Example: name@gmail.com or name@outlook.com";
  if (!parts[0]) return "Add the name before @. Example: name@gmail.com or name@outlook.com";
  if (!parts[1] || !parts[1].includes(".") || parts[1].startsWith(".") || parts[1].endsWith(".")) {
    return "Add the domain after @. Example: name@gmail.com or name@outlook.com";
  }
  if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(s)) {
    return "The email has a character that is not allowed. Example: name@gmail.com or name@outlook.com";
  }
  return "";
}

function validatePhone(val, strict) {
  const s = String(val || "").trim();
  if (!s) return strict ? "This field is required" : "";
  if (/[a-zA-Z]/.test(s)) return "Letters are not allowed. Enter digits only, e.g. 9999999999";
  if (!/^\+?[\d\s-]+$/.test(s)) return "Digits only (a + is allowed at the start). Example: 9999999999";
  const digits = s.replace(/\D/g, "");
  if (digits.length < 10) return `Only ${digits.length} entered. Enter at least 10 digits, e.g. 9999999999`;
  if (digits.length > 15) return `Too long (${digits.length} digits). The maximum is 15 digits`;
  return "";
}

function validateIpv4(val, strict) {
  const s = String(val || "").trim();
  if (!s) return strict ? "This field is required" : "";
  if (!/^[\d.]+$/.test(s)) return "Only digits and dots are allowed. Example: 103.255.65.157";
  const parts = s.split(".");
  if (parts.length !== 4 || parts.some((p) => p === "")) {
    return `Use 4 numbers separated by dots, e.g. 103.255.65.157 (you entered ${s})`;
  }
  for (const p of parts) {
    const n = Number(p);
    if (!Number.isInteger(n) || n < 0 || n > 255) {
      return `Part (${p}) is above 255. Each part must be between 0 and 255`;
    }
  }
  return "";
}

function validatePort(val, strict) {
  const s = String(val || "").trim();
  if (!s) return strict ? "This field is required" : "";
  if (!/^\d+$/.test(s)) return "Only digits are allowed. Example: 3389";
  const n = Number(s);
  if (n < 1) return "The port must be at least 1. Example: 3389";
  if (n > 65535) return `Port ${n} is too big. Use a number from 1 to 65535, e.g. 3389`;
  return "";
}

function validateHostName(val, strict) {
  const s = String(val || "").trim();
  if (!s) return strict ? "This field is required" : "";
  if (/\s/.test(s)) return "Spaces are not allowed. Use letters, numbers and hyphen (-), e.g. DHS-VM01";
  if (!/^[a-zA-Z0-9-]+$/.test(s)) return "Only letters, numbers and hyphen (-) are allowed, e.g. DHS-VM01";
  if (!/\d/.test(s)) return `Add at least one number, e.g. ${s}6789`;
  if (!/[a-zA-Z]/.test(s)) return `Add at least one letter, e.g. WIN-DHSCS${s} (it must be a combination of letters and numbers)`;
  return "";
}

export function validateReport(report, savedRecords = [], { strict = false } = {}) {
  const errors = {};
  const setErr = (k, msg) => {
    if (msg) errors[k] = msg;
  };

  const c = report.customer || {};
  const sec = report.security || {};

  // === Section 1: Customer & Service Details (Every field required) ===
  setErr("customer.name", validatePersonName(c.name, strict));

  const amVal = c.accountManager === "Other" ? c.accountManagerOther : c.accountManager;
  if (c.accountManager === "Other") {
    setErr("customer.accountManager", validatePersonName(amVal, strict));
  } else if (strict && !String(amVal || "").trim()) {
    setErr("customer.accountManager", "This field is required");
  }

  const amEmailVal = c.accountManagerEmail === "Other" ? c.accountManagerEmailOther : c.accountManagerEmail;
  setErr("customer.accountManagerEmail", validateEmail(amEmailVal, strict));

  setErr("customer.contact", validatePhone(c.contact, strict));
  if (!errors["customer.contact"] && Array.isArray(c.extraContacts)) {
    for (let i = 0; i < c.extraContacts.length; i++) {
      const ecPhone = String(c.extraContacts[i]?.phone || "").trim();
      if (ecPhone) {
        const ecErr = validatePhone(ecPhone, true);
        if (ecErr) {
          setErr("customer.contact", `Extra number ${i + 2}: ${ecErr}`);
          break;
        }
      }
    }
  }

  setErr("customer.email", validateEmail(c.email, strict));

  const orderRef = String(c.orderRef || "").trim();
  if (!orderRef) {
    if (strict) setErr("customer.orderRef", "This field is required");
  } else if (!/^[a-zA-Z0-9\-_/]+$/.test(orderRef)) {
    setErr("customer.orderRef", "Only letters, numbers and - _ / are allowed. Example: ORD-102");
  }

  const ticketId = String(c.ticketId || "").trim();
  if (!ticketId) {
    if (strict) setErr("customer.ticketId", "This field is required");
  } else if (!/^[a-zA-Z0-9\-_/]+$/.test(ticketId)) {
    setErr("customer.ticketId", "Only letters, numbers and - _ / are allowed. Example: TKT-102");
  }

  const serviceType = String(c.serviceType || "").trim();
  if (!serviceType) {
    if (strict) setErr("customer.serviceType", "This field is required");
  } else if (serviceType.length < 2 || serviceType.length > 60) {
    setErr("customer.serviceType", "Letters, numbers and basic punctuation only (2 to 60). Example: DHS Cloud – VM Hosting");
  }

  if (strict && !String(c.deliveryDate || "").trim()) {
    setErr("customer.deliveryDate", "Select the delivery date from the calendar");
  }

  // === Section 2: VM Configuration & Access Credentials (Every field required) ===
  const seenIps = new Map();
  (report.vms || []).forEach((vm, idx) => {
    const hostName = String(vm.hostName || "").trim();
    setErr(`vm.${idx}.hostName`, validateHostName(hostName, strict));

    const osVal = vm.os === "Other" ? String(vm.osOther || "").trim() : String(vm.os || "").trim();
    if (!osVal) {
      if (strict) setErr(`vm.${idx}.os`, "This field is required");
    } else if (vm.os === "Other" && !/^[a-zA-Z0-9\s.-]+$/.test(osVal)) {
      setErr(`vm.${idx}.os`, "Letters, numbers, spaces and . - only. Example: FreeBSD 14");
    }

    const pubIp = String(vm.publicIp || "").trim();
    const pubIpErr = validateIpv4(pubIp, strict);
    setErr(`vm.${idx}.publicIp`, pubIpErr);

    // Duplicate Public IP check
    if (pubIp && !pubIpErr) {
      const lower = pubIp.toLowerCase();
      if (seenIps.has(lower)) {
        setErr(`vm.${idx}.publicIp`, `Duplicate Public IP with VM ${seenIps.get(lower) + 1}`);
      } else {
        seenIps.set(lower, idx);
      }
      const conflict = (savedRecords || []).find(
        (rec) =>
          (rec.id || rec.recordId) !== (report.id || report.recordId) &&
          (rec.vms || []).some(
            (existingVm) => String(existingVm.publicIp || "").trim().toLowerCase() === lower
          )
      );
      if (conflict) {
        setErr(`vm.${idx}.publicIp`, `Duplicate Public IP exists in ${conflict.id || conflict.recordId}`);
      }
    }

    setErr(`vm.${idx}.privateIp`, validateIpv4(vm.privateIp, strict));

    const cpuVal = vm.cpu === "Other" ? String(vm.cpuOther || "").trim() : String(vm.cpu || "").trim();
    if (!cpuVal) {
      if (strict) setErr(`vm.${idx}.cpu`, "This field is required");
    } else if (vm.cpu === "Other" && !/\d/.test(cpuVal)) {
      setErr(`vm.${idx}.cpu`, "Enter a number, e.g. 4 or 4 vCPU");
    }

    const ramVal = vm.ram === "Other" ? String(vm.ramOther || "").trim() : String(vm.ram || "").trim();
    if (!ramVal) {
      if (strict) setErr(`vm.${idx}.ram`, "This field is required");
    } else if (vm.ram === "Other" && !/\d/.test(ramVal)) {
      setErr(`vm.${idx}.ram`, "Use a number with a unit, e.g. 6 GB");
    }

    const totalStorage = calcTotalStorage(vm.drives);
    if (strict && !totalStorage) {
      setErr(`vm.${idx}.storage`, "This field is required — enter at least one drive size");
    }

    const custId = String(vm.customerId || "").trim();
    if (!custId) {
      if (strict) setErr(`vm.${idx}.customerId`, "This field is required");
    } else if (custId.length < 2 || custId.length > 30 || !/^[a-zA-Z0-9\-_.]+$/.test(custId)) {
      setErr(`vm.${idx}.customerId`, "2 to 30 characters: letters, numbers and - _ . only. Example: CUST-1042");
    }

    // Firewall ports / access is fixed & non-editable (DEFAULT_FIREWALL_PORTS)

    const countries = String(vm.countriesAllowed || "").trim();
    if (!countries) {
      if (strict) setErr(`vm.${idx}.countriesAllowed`, "Select at least one country from the list");
    } else if (/\d/.test(countries)) {
      setErr(`vm.${idx}.countriesAllowed`, "Numbers are not allowed in country names. Example: India, United States");
    }

    // --- Access Credentials ---
    const username = String(vm.username || "").trim();
    if (!username) {
      if (strict) setErr(`vm.${idx}.username`, "This field is required");
    } else if (/\s/.test(username)) {
      setErr(`vm.${idx}.username`, "Spaces are not allowed in the username");
    } else if (!/^[a-zA-Z0-9._@-]+$/.test(username)) {
      setErr(`vm.${idx}.username`, "Only letters, numbers and . _ @ - are allowed. Example: administrator");
    }

    const password = String(vm.password || "");
    if (!password.trim()) {
      if (strict) setErr(`vm.${idx}.password`, "This field is required");
    } else if (/\s/.test(password)) {
      setErr(`vm.${idx}.password`, "Remove the spaces. Passwords cannot contain spaces");
    }

    if (strict && !String(vm.remoteAccess || "").trim()) {
      setErr(`vm.${idx}.remoteAccess`, "This field is required");
    }

    setErr(`vm.${idx}.rdpPort`, validatePort(vm.rdpPort, strict));

    if (strict && !String(vm.controlPanel || "").trim()) {
      setErr(`vm.${idx}.controlPanel`, "This field is required");
    }

    const sqlUser = String(vm.sqlUser || "").trim();
    if (!sqlUser) {
      if (strict) setErr(`vm.${idx}.sqlUser`, "This field is required");
    } else if (sqlUser.toUpperCase() !== "N/A" && (sqlUser.length > 40 || !/^[a-zA-Z0-9._@-]+$/.test(sqlUser))) {
      setErr(`vm.${idx}.sqlUser`, "Letters, numbers and . _ @ - only (max 40), or N/A");
    }

    const sqlPw = String(vm.sqlPassword || "");
    if (!sqlPw.trim()) {
      if (strict) setErr(`vm.${idx}.sqlPassword`, "This field is required");
    } else if (sqlPw.toUpperCase() !== "N/A" && /\s/.test(sqlPw)) {
      setErr(`vm.${idx}.sqlPassword`, "Remove the spaces. Passwords cannot contain spaces");
    }
  });

  // === Section 3: Security, Backup & Support (Every field required) ===
  if (strict) {
    if (!String(sec.antivirus || "").trim()) setErr("security.antivirus", "This field is required");
    if (!String(sec.monitoring || "").trim()) setErr("security.monitoring", "This field is required");
    if (!String(sec.firewallProtection || "").trim()) setErr("security.firewallProtection", "This field is required");
    if (!String(sec.rdpSshAccess || "").trim()) setErr("security.rdpSshAccess", "This field is required");
    if (!String(sec.backupPolicy || "").trim()) setErr("security.backupPolicy", "This field is required");
    if (!String(sec.sslAddons || "").trim()) setErr("security.sslAddons", "This field is required");
    if (sec.serviceTenureRequired !== false && !String(sec.serviceTenure || "").trim()) {
      setErr("security.serviceTenure", "This field is required");
    }
    if (!String(sec.specialNotes || "").trim()) setErr("security.specialNotes", "This field is required");
  }

  return errors;
}

export function validateSalesRequest(report, { strict = false } = {}) {
  const errors = {};
  const setErr = (k, msg) => {
    if (msg) errors[k] = msg;
  };

  const c = report.customer || {};
  const sec = report.security || {};

  // Section 1: Customer & Service Details
  setErr("customer.name", validatePersonName(c.name, strict));

  const amVal = c.accountManager === "Other" ? c.accountManagerOther : c.accountManager;
  if (c.accountManager === "Other") {
    setErr("customer.accountManager", validatePersonName(amVal, strict));
  } else if (strict && !String(amVal || "").trim()) {
    setErr("customer.accountManager", "This field is required");
  }

  const amEmailVal =
    c.accountManagerEmail === "Other" ? c.accountManagerEmailOther : c.accountManagerEmail;
  setErr("customer.accountManagerEmail", validateEmail(amEmailVal, strict));

  setErr("customer.contact", validatePhone(c.contact, strict));
  if (!errors["customer.contact"] && Array.isArray(c.extraContacts)) {
    for (let i = 0; i < c.extraContacts.length; i++) {
      const ecPhone = String(c.extraContacts[i]?.phone || "").trim();
      if (ecPhone) {
        const ecErr = validatePhone(ecPhone, true);
        if (ecErr) {
          setErr("customer.contact", `Extra number ${i + 2}: ${ecErr}`);
          break;
        }
      }
    }
  }

  setErr("customer.email", validateEmail(c.email, strict));

  const orderRef = String(c.orderRef || "").trim();
  if (!orderRef) {
    if (strict) setErr("customer.orderRef", "This field is required");
  } else if (!/^[a-zA-Z0-9\-_/]+$/.test(orderRef)) {
    setErr("customer.orderRef", "Only letters, numbers and - _ / are allowed. Example: ORD-102");
  }

  const ticketId = String(c.ticketId || "").trim();
  if (!ticketId) {
    if (strict) setErr("customer.ticketId", "This field is required");
  } else if (!/^[a-zA-Z0-9\-_/]+$/.test(ticketId)) {
    setErr("customer.ticketId", "Only letters, numbers and - _ / are allowed. Example: TKT-102");
  }

  const serviceType = String(c.serviceType || "").trim();
  if (!serviceType) {
    if (strict) setErr("customer.serviceType", "This field is required");
  } else if (serviceType.length < 2 || serviceType.length > 60) {
    setErr("customer.serviceType", "Letters, numbers and basic punctuation only (2 to 60).");
  }

  if (strict && !String(c.deliveryDate || "").trim()) {
    setErr("customer.deliveryDate", "Select the expected delivery date");
  }

  // Section 2: Requested VM Specs (OS, CPU, RAM, Storage/Drives, Countries — Technical IPs/Credentials skipped for Admin!)
  (report.vms || []).forEach((vm, idx) => {
    const osVal = vm.os === "Other" ? String(vm.osOther || "").trim() : String(vm.os || "").trim();
    if (!osVal && strict) setErr(`vm.${idx}.os`, "Select requested OS");

    const cpuVal = vm.cpu === "Other" ? String(vm.cpuOther || "").trim() : String(vm.cpu || "").trim();
    if (!cpuVal && strict) setErr(`vm.${idx}.cpu`, "Select requested CPU");

    const ramVal = vm.ram === "Other" ? String(vm.ramOther || "").trim() : String(vm.ram || "").trim();
    if (!ramVal && strict) setErr(`vm.${idx}.ram`, "Select requested RAM");

    const totalStorage = calcTotalStorage(vm.drives);
    if (strict && !totalStorage) {
      setErr(`vm.${idx}.storage`, "Enter at least one drive size (e.g. C: 100 GB)");
    }

    const countries = String(vm.countriesAllowed || "").trim();
    if (!countries && strict) {
      setErr(`vm.${idx}.countriesAllowed`, "Select at least one country");
    }
  });

  // Section 3: Security, Backup & Tenure Requirements
  if (strict) {
    if (!String(sec.antivirus || "").trim()) setErr("security.antivirus", "This field is required");
    if (!String(sec.monitoring || "").trim()) setErr("security.monitoring", "This field is required");
    if (!String(sec.firewallProtection || "").trim()) setErr("security.firewallProtection", "This field is required");
    if (!String(sec.rdpSshAccess || "").trim()) setErr("security.rdpSshAccess", "This field is required");
    if (!String(sec.backupPolicy || "").trim()) setErr("security.backupPolicy", "This field is required");
    if (sec.serviceTenureRequired !== false && !String(sec.serviceTenure || "").trim()) {
      setErr("security.serviceTenure", "Select service tenure");
    }
  }

  return errors;
}
