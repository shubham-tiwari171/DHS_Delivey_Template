import React from "react";

const OWNER_EMAIL = String(
  import.meta.env.VITE_OWNER_EMAIL || "tshubhamucem@gmail.com"
)
  .trim()
  .toLowerCase();

const GENERIC_OWNER_NAMES = new Set([
  "project owner",
  "project_owner",
  "owner",
  "super admin",
  "super_admin",
  "super_user",
  "admin",
]);

function resolveBadgeName(user, isOwner) {
  const candidates = [user?.name, user?.fullName, user?.username];
  for (const c of candidates) {
    const clean = String(c || "").trim();
    if (!clean) continue;
    if (isOwner && GENERIC_OWNER_NAMES.has(clean.toLowerCase())) continue;
    return clean;
  }
  if (isOwner) {
    const envName = String(import.meta.env.VITE_OWNER_NAME || "").trim();
    return envName && !GENERIC_OWNER_NAMES.has(envName.toLowerCase()) ? envName : "Shubham";
  }
  return user?.email || "User";
}

export default function HeaderUserBadge({ user, onLogout }) {
  const email = String(user?.email || "").trim().toLowerCase();
  const isOwner = Boolean(user?.isPrimarySuperAdmin || (email && email === OWNER_EMAIL));
  const displayName = resolveBadgeName(user, isOwner);
  const initial = displayName.trim().charAt(0).toUpperCase() || "U";

  return (
    <div
      className={`flex items-center gap-2 rounded-full border py-1 pl-1 pr-2.5 ${
        isOwner
          ? "border-amber-400/60 bg-gradient-to-r from-[#1c1509] via-[#2b1f0b] to-[#191308] shadow-[0_0_16px_rgba(245,158,11,0.25)]"
          : "border-white/15 bg-white/10"
      }`}
    >
      <div
        title={`${displayName} (${isOwner ? "Owner" : user?.role || "User"})`}
        className={`relative flex h-8 w-8 items-center justify-center rounded-full text-sm font-extrabold select-none ${
          isOwner
            ? "bg-gradient-to-br from-amber-200 via-amber-400 to-orange-500 text-[#1c1204] ring-2 ring-amber-300/60"
            : "bg-orange-600 text-white shadow"
        }`}
      >
        {initial}
      </div>
      <div className="flex items-center gap-1.5">
        <span className={`text-xs font-extrabold ${isOwner ? "text-amber-50" : "text-white"}`}>
          {displayName}
        </span>
        {isOwner && (
          <span className="inline-flex items-center gap-0.5 rounded-full bg-gradient-to-r from-amber-300 via-yellow-400 to-amber-500 px-1.5 py-[1px] text-[8.5px] font-black uppercase tracking-wider text-[#1c1204]">
            OWNER
          </span>
        )}
      </div>
      {onLogout && (
        <button
          onClick={onLogout}
          className="ml-0.5 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-bold text-gray-200 hover:bg-red-500/25 hover:text-red-200"
        >
          Logout
        </button>
      )}
    </div>
  );
}
