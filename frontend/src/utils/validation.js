const IPV4_RE =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateReport(report, savedRecords = [], { strict = false } = {}) {
  const errors = {};
  const c = report.customer || {};

  if (strict && !String(c.name || "").trim()) {
    errors["customer.name"] = "Customer name is required";
  }
  if (c.email && !EMAIL_RE.test(String(c.email).trim())) {
    errors["customer.email"] = "Enter a valid email address";
  }

  const seenIps = new Map();
  (report.vms || []).forEach((vm, idx) => {
    const pubIp = String(vm.publicIp || "").trim();
    const privIp = String(vm.privateIp || "").trim();

    if (strict && !String(vm.hostName || "").trim()) {
      errors[`vm.${idx}.hostName`] = "VM / Host name is required";
    }
    if (strict && !pubIp) {
      errors[`vm.${idx}.publicIp`] = "Public IP is required";
    } else if (pubIp && !IPV4_RE.test(pubIp)) {
      errors[`vm.${idx}.publicIp`] = "Invalid IPv4 format (e.g. 103.12.34.56)";
    }

    if (privIp && !IPV4_RE.test(privIp)) {
      errors[`vm.${idx}.privateIp`] = "Invalid private IPv4 format";
    }

    if (pubIp) {
      const lower = pubIp.toLowerCase();
      if (seenIps.has(lower)) {
        errors[`vm.${idx}.publicIp`] = `Duplicate Public IP with VM ${seenIps.get(lower) + 1}`;
      } else {
        seenIps.set(lower, idx);
      }

      const conflict = savedRecords.find(
        (rec) =>
          rec.id !== report.id &&
          (rec.vms || []).some(
            (existingVm) => String(existingVm.publicIp || "").trim().toLowerCase() === lower
          )
      );
      if (conflict) {
        errors[`vm.${idx}.publicIp`] = `Duplicate Public IP exists in ${conflict.id}`;
      }
    }
  });

  return errors;
}
