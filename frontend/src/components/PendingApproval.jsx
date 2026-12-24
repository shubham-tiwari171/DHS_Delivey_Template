import { useState } from "react";
import logoImg from "../assets/logo.png";
import { vmApi } from "../api/vmApi";

export default function PendingApproval({ user, onUserUpdated, onLogout }) {
  const [checking, setChecking] = useState(false);
  const [savingHint, setSavingHint] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  const isDisabled = user?.status === "DISABLED";
  const requestedRole = user?.requestedRole || "";

  const handleCheckStatus = async () => {
    setChecking(true);
    setError("");
    setFeedback("");
    try {
      const data = await vmApi.getMe();
      if (data?.user) {
        onUserUpdated(data.user);
        if (data.user.status === "PENDING") {
          setFeedback("Still waiting for Super Admin approval. Please check again shortly.");
        }
      }
    } catch (err) {
      setError(err.message || "Could not verify status. Please try again.");
    } finally {
      setChecking(false);
    }
  };

  const handleSelectHint = async (roleHint) => {
    setSavingHint(true);
    setError("");
    setFeedback("");
    try {
      const updated = await vmApi.setRequestedRole(roleHint);
      if (updated) {
        onUserUpdated(updated);
        setFeedback(
          `Noted: requested ${roleHint === "SALES" ? "Sales Team" : "System Admin"} view. Waiting for Super Admin approval.`
        );
      }
    } catch (err) {
      setError(err.message || "Failed to save note.");
    } finally {
      setSavingHint(false);
    }
  };

  const initials = String(user?.name || user?.email || "U")
    .trim()
    .slice(0, 1)
    .toUpperCase();

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#eceae8] p-4">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-dhs-border bg-white shadow-2xl">
        {/* Top DHS Brand Header */}
        <div
          className={`border-b-[3px] bg-dhs-dark px-6 py-5 text-center ${
            isDisabled ? "border-red-600" : "border-amber-500"
          }`}
        >
          <img
            src={logoImg}
            alt="DHS Cloud Services"
            className="mx-auto mb-3 h-11 w-auto rounded bg-white px-2.5 py-1"
          />
          <h1 className="m-0 text-lg font-extrabold tracking-wide text-white">
            DHS DELIVERY PORTAL
          </h1>
          <p className="mt-1 text-xs text-gray-400">
            Role-Based Access Verification
          </p>
        </div>

        {/* Body */}
        <div className="space-y-4 p-6">
          {/* Verified Google Account Summary */}
          <div className="flex items-center gap-3 rounded-xl border border-dhs-border bg-[#faf8f7] px-3.5 py-3">
            {user?.picture ? (
              <img
                src={user.picture}
                alt={user.name || "User"}
                referrerPolicy="no-referrer"
                className="h-11 w-11 shrink-0 rounded-full border border-dhs-border object-cover"
              />
            ) : (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-dhs-dark text-sm font-extrabold text-white">
                {initials}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-extrabold text-dhs-dark">
                {user?.name || "Google User"}
              </div>
              <div className="truncate text-xs text-[#6b6b6b]">{user?.email || ""}</div>
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide ${
                isDisabled
                  ? "bg-red-100 text-red-800"
                  : "bg-amber-100 text-amber-900"
              }`}
            >
              {isDisabled ? "Disabled" : "Pending"}
            </span>
          </div>

          {isDisabled ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs leading-relaxed text-red-950">
              <div className="text-sm font-extrabold text-red-900">
                Access Denied
              </div>
              <p className="mt-1.5 mb-0">
                Your Google account is currently disabled or not authorized to access the DHS VM
                Delivery Portal. Please contact the <b>Super Admin</b> if you believe this is a
                mistake.
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
                <div className="text-sm font-extrabold text-amber-900">
                  Waiting for Super Admin Approval
                </div>
                <p className="mt-1.5 mb-0">
                  Your account has been registered. No portal screens or customer records are
                  accessible until the <b>Super Admin</b> assigns you either the{" "}
                  <b>Sales View</b> or <b>System Admin View</b>.
                </p>
              </div>

              {/* Optional Team Hint (strictly informational note for Super Admin) */}
              <div className="rounded-xl border border-dhs-border bg-[#faf8f7] p-3.5">
                <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#555]">
                  Which team are you from? (Optional note for Super Admin)
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={savingHint}
                    onClick={() => handleSelectHint("SALES")}
                    className={`rounded-lg border px-3 py-2 text-xs font-bold transition ${
                      requestedRole === "SALES"
                        ? "border-green-600 bg-green-600 text-white shadow-xs"
                        : "border-dhs-border bg-white text-dhs-dark hover:border-green-500"
                    }`}
                  >
                    {requestedRole === "SALES" ? "✓ Sales Team" : "Sales Team"}
                  </button>
                  <button
                    type="button"
                    disabled={savingHint}
                    onClick={() => handleSelectHint("USER")}
                    className={`rounded-lg border px-3 py-2 text-xs font-bold transition ${
                      requestedRole === "USER"
                        ? "border-blue-600 bg-blue-600 text-white shadow-xs"
                        : "border-dhs-border bg-white text-dhs-dark hover:border-blue-500"
                    }`}
                  >
                    {requestedRole === "USER" ? "✓ System Admin" : "System Admin"}
                  </button>
                </div>
                <p className="mt-2 mb-0 text-[10.5px] text-[#6b6b6b]">
                  This selection only sends a note to the Super Admin — it does not unlock access automatically.
                </p>
              </div>
            </>
          )}

          {feedback && (
            <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-900">
              {feedback}
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-col gap-2 pt-1">
            {!isDisabled && (
              <button
                type="button"
                disabled={checking}
                onClick={handleCheckStatus}
                className="w-full rounded-lg bg-dhs-red py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-dhs-redHover disabled:opacity-60"
              >
                {checking ? "Checking approval status..." : "↻ Check Approval Status"}
              </button>
            )}
            <button
              type="button"
              onClick={onLogout}
              className="w-full rounded-lg border border-[#d9d2d0] bg-white py-2.5 text-xs font-bold text-dhs-dark transition hover:bg-gray-50"
            >
              Sign Out / Switch Google Account
            </button>
          </div>
        </div>

        <div className="border-t border-dhs-border bg-dhs-label px-6 py-2.5 text-center text-[11px] font-medium text-[#6b6b6b]">
          Only the Super Admin can approve and assign portal permissions
        </div>
      </div>
    </div>
  );
}
