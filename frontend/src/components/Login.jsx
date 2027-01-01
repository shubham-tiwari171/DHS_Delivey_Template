import { useEffect, useRef, useState } from "react";
import logoImg from "../assets/logo.png";
import { vmApi } from "../api/vmApi";
import { ClockIcon } from "./UiIcons";

const Spinner = ({ className = "h-3.5 w-3.5" }) => (
  <svg
    className={`animate-spin shrink-0 ${className}`}
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <circle
      className="opacity-25"
      cx="12"
      cy="12"
      r="10"
      stroke="currentColor"
      strokeWidth="4"
    />
    <path
      className="opacity-85"
      fill="currentColor"
      d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z"
    />
  </svg>
);

const EyeToggleIcon = ({ open }) =>
  open ? (
    <svg
      className="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ) : (
    <svg
      className="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
      <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
      <line x1="2" y1="2" x2="22" y2="22" />
    </svg>
  );

const MIN_LOADER_MS = 900;
const waitMinLoader = async (startedAt, minMs = MIN_LOADER_MS) => {
  const remaining = minMs - (Date.now() - startedAt);
  if (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }
};

export default function Login({ onLoginSuccess }) {
  const [mode, setMode] = useState("login"); // "login" | "signup"
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [showForgotPw, setShowForgotPw] = useState(false);
  const [showSignupPw, setShowSignupPw] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Normal Signup state
  const [fullName, setFullName] = useState("");
  const [signupUsername, setSignupUsername] = useState("");
  const [signupEmail, setSignupEmail] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [requestedTeam, setRequestedTeam] = useState("Sales Team");

  // Forgot Password state
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotUsername, setForgotUsername] = useState("");
  const [forgotNewPassword, setForgotNewPassword] = useState("");
  const [forgotSuccess, setForgotSuccess] = useState("");

  // Pending Approval Dialog state (with 5-sec auto-refresh polling)
  const [pendingInfo, setPendingInfo] = useState(null);

  const [googleClientId, setGoogleClientId] = useState(() =>
    String(import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim(),
  );
  const [googleSignInEnabled, setGoogleSignInEnabled] = useState(true);
  const [googleLoading, setGoogleLoading] = useState(false);
  const googleBtnRef = useRef(null);
  const onLoginSuccessRef = useRef(onLoginSuccess);
  onLoginSuccessRef.current = onLoginSuccess;

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Auto-refresh polling every 5 seconds while Pending Approval dialog is open
  useEffect(() => {
    if (!pendingInfo?.email) return;
    const timer = setInterval(async () => {
      try {
        const data = await vmApi.checkAuthStatus(pendingInfo.email);
        if (data?.status === "APPROVED" && data?.user) {
          clearInterval(timer);
          setPendingInfo(null);
          onLoginSuccessRef.current(data.user);
        }
      } catch {
        // ignore transient poll errors
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [pendingInfo]);

  // Auto-load GOOGLE_CLIENT_ID from backend/.env if not set in frontend/.env
  useEffect(() => {
    let active = true;
    vmApi
      .getAuthConfig()
      .then((cfg) => {
        if (!active) return;
        if (typeof cfg?.googleSignInEnabled === "boolean") {
          setGoogleSignInEnabled(cfg.googleSignInEnabled);
        }
        if (cfg?.googleSignInEnabled === false) {
          setGoogleClientId("");
        } else if (
          cfg?.googleClientId &&
          !import.meta.env.VITE_GOOGLE_CLIENT_ID
        ) {
          setGoogleClientId(String(cfg.googleClientId).trim());
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Render official Google Identity Services button (only in login mode)
  useEffect(() => {
    if (!googleSignInEnabled || !googleClientId || mode !== "login") return;
    let cancelled = false;
    let pollTimer = null;

    const handleCredentialResponse = async (response) => {
      if (cancelled) return;
      const credential = response?.credential;
      if (!credential) {
        setError(
          "Google sign-in did not return a credential. Please try again.",
        );
        return;
      }
      setError("");
      const startedAt = Date.now();
      setGoogleLoading(true);
      try {
        const data = await vmApi.loginWithGoogle(credential);
        if (data?.status === "PENDING") {
          setPendingInfo({
            email: data.email || data.user?.email || "",
            alreadyRequested: Boolean(data.alreadyRequested),
            message:
              data.message ||
              "Request Sent! Waiting for Super Admin approval. This page will auto-refresh once approved.",
          });
          return;
        }
        if (data?.user) {
          onLoginSuccessRef.current(data.user);
        } else {
          setError("Sign-in succeeded but user profile was missing.");
        }
      } catch (err) {
        setError(err.message || "Google Sign-In failed.");
      } finally {
        await waitMinLoader(startedAt);
        if (!cancelled) setGoogleLoading(false);
      }
    };

    const initGoogle = () => {
      if (cancelled || !googleBtnRef.current) return false;
      const gsi = window.google?.accounts?.id;
      if (!gsi) return false;

      gsi.initialize({
        client_id: googleClientId,
        callback: handleCredentialResponse,
        auto_select: false,
        cancel_on_tap_outside: true,
      });

      const targetWidth = Math.min(
        400,
        Math.max(260, Math.floor(googleBtnRef.current.offsetWidth || 384)),
      );
      googleBtnRef.current.innerHTML = "";
      gsi.renderButton(googleBtnRef.current, {
        theme: "outline",
        size: "large",
        shape: "rectangular",
        text: "signin_with",
        logo_alignment: "center",
        width: targetWidth,
      });
      return true;
    };

    if (!initGoogle()) {
      let attempts = 0;
      pollTimer = setInterval(() => {
        attempts += 1;
        if (initGoogle() || attempts >= 40) {
          clearInterval(pollTimer);
        }
      }, 200);
    }

    return () => {
      cancelled = true;
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [googleSignInEnabled, googleClientId, mode]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    const u = username.trim();
    const p = password.trim();

    if (!u || !p) {
      setError("Please enter both username and password.");
      return;
    }

    const startedAt = Date.now();
    setLoading(true);
    try {
      const data = await vmApi.loginWithPassword(u, p);
      if (data?.status === "PENDING") {
        setPendingInfo({
          email: data.email || data.user?.email || u,
          alreadyRequested: true,
          message:
            data.message ||
            "Request Already Sent! Your account is still waiting for Super Admin approval.",
        });
        return;
      }
      if (data?.user) {
        onLoginSuccess(data.user);
      } else {
        setError("Invalid username or password. Please try again.");
      }
    } catch (err) {
      setError(
        err.message || "Invalid username or password. Please try again.",
      );
    } finally {
      await waitMinLoader(startedAt);
      setLoading(false);
    }
  };

  const handleSignupSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (
      !fullName.trim() ||
      !signupUsername.trim() ||
      !signupEmail.trim() ||
      !signupPassword.trim()
    ) {
      setError("Please fill all fields and select your team.");
      return;
    }

    const startedAt = Date.now();
    setLoading(true);
    try {
      const data = await vmApi.signupUser({
        fullName: fullName.trim(),
        username: signupUsername.trim(),
        email: signupEmail.trim(),
        password: signupPassword.trim(),
        requestedTeam,
      });
      setPendingInfo({
        email: data.email || signupEmail.trim(),
        alreadyRequested: Boolean(data.alreadyRequested),
        message:
          data.message ||
          "Account Created & Request Sent! Once Super Admin assigns your role and approves, this page will auto-refresh.",
      });
    } catch (err) {
      setError(err.message || "Account creation failed.");
    } finally {
      await waitMinLoader(startedAt);
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setForgotSuccess("");
    if (
      !forgotEmail.trim() ||
      !forgotUsername.trim() ||
      !forgotNewPassword.trim()
    ) {
      setError("Please fill email, username, and new password.");
      return;
    }
    const startedAt = Date.now();
    setLoading(true);
    try {
      const data = await vmApi.forgotPassword({
        email: forgotEmail.trim(),
        username: forgotUsername.trim(),
        newPassword: forgotNewPassword.trim(),
      });
      setForgotSuccess(
        data?.message || "Password reset successfully! You can now sign in.",
      );
      setForgotNewPassword("");
    } catch (err) {
      setError(err.message || "Could not reset password.");
    } finally {
      await waitMinLoader(startedAt);
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dhsLoginModalTitle"
      className="dhs-login-backdrop fixed inset-0 z-[10050] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <style>{`
        @keyframes dhsLoginFade {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes dhsLoginPop {
          0% {
            opacity: 0;
            transform: translate3d(0, 16px, 0) scale(0.95);
          }
          100% {
            opacity: 1;
            transform: translate3d(0, 0, 0) scale(1);
          }
        }
        @keyframes dhsLoginFormIn {
          0% {
            opacity: 0;
            transform: translate3d(0, 8px, 0);
          }
          100% {
            opacity: 1;
            transform: translate3d(0, 0, 0);
          }
        }
        .dhs-login-backdrop {
          animation: dhsLoginFade 220ms cubic-bezier(0.22, 1, 0.36, 1) both;
          will-change: opacity;
        }
        .dhs-login-card {
          animation: dhsLoginPop 320ms cubic-bezier(0.19, 1, 0.22, 1) both;
          will-change: transform, opacity;
          backface-visibility: hidden;
        }
        .dhs-login-form {
          animation: dhsLoginFormIn 220ms cubic-bezier(0.19, 1, 0.22, 1) both;
          will-change: transform, opacity;
        }
        .dhs-login-card button:not(:disabled):not(.dhs-pw-eye-btn) {
          transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1), background-color 160ms ease, border-color 160ms ease, color 160ms ease;
        }
        .dhs-login-card button:not(:disabled):not(.dhs-pw-eye-btn):active {
          transform: scale(0.97);
        }
        .dhs-pw-eye-btn,
        .dhs-pw-eye-btn:hover,
        .dhs-pw-eye-btn:active,
        .dhs-pw-eye-btn:focus {
          transform: none !important;
        }
      `}</style>
      <div className="dhs-login-card w-full max-w-md overflow-hidden rounded-2xl border border-[#2b2d38] bg-white shadow-2xl">
        <div className="border-b-[3px] border-dhs-red bg-dhs-dark px-6 py-5 text-center">
          <img
            src={logoImg}
            alt="DHS Cloud Services"
            className="mx-auto mb-3 h-11 w-auto rounded bg-white px-2.5 py-1"
          />
          <h1
            id="dhsLoginModalTitle"
            className="m-0 text-lg font-extrabold tracking-wide text-white"
          >
            DHS DELIVERY PORTALA
          </h1>
          <p className="mt-1 text-xs text-gray-400">
            {mode === "login"
              ? "Admin, Super Admin & Sales Team Sign In · VM Hosting Services"
              : mode === "forgot"
                ? "Reset Your Account Password"
                : "Create New Employee Account · Approval Required"}
          </p>
        </div>

        {mode === "login" ? (
          <form
            key="login"
            onSubmit={handleSubmit}
            className="dhs-login-form space-y-4 p-6"
          >
            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-[#4a4a4a]">
                Username or Email
              </label>
              <input
                type="text"
                autoComplete="username"
                className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3.5 py-2.5 text-sm text-dhs-dark outline-none transition focus:border-dhs-red focus:bg-white"
                placeholder="Enter username or email"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoFocus
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-[#4a4a4a]">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPw ? "text" : "password"}
                  autoComplete="current-password"
                  className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3.5 py-2.5 pr-11 text-sm text-dhs-dark outline-none transition focus:border-dhs-red focus:bg-white"
                  placeholder="Enter password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  aria-label={showPw ? "Hide password" : "Show password"}
                  title={showPw ? "Hide password" : "Show password"}
                  onClick={() => setShowPw((v) => !v)}
                  className="dhs-pw-eye-btn absolute inset-y-0 right-1.5 flex w-8 items-center justify-center rounded-md text-[#6b6b6b] transition-colors hover:text-dhs-dark"
                >
                  <EyeToggleIcon open={showPw} />
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-dhs-red py-2.5 text-sm font-extrabold text-white shadow-md transition hover:bg-dhs-redHover disabled:opacity-60"
            >
              {loading ? (
                <span className="inline-flex items-center justify-center gap-2">
                  <Spinner className="h-4 w-4" />
                  <span>Signing in...</span>
                </span>
              ) : (
                "Sign In to Portal"
              )}
            </button>

            {/* Create Account / Forgot Password links */}
            <div className="flex items-center justify-center gap-2 text-center text-xs text-[#555]">
              <button
                type="button"
                onClick={() => {
                  setMode("signup");
                  setError("");
                  setForgotSuccess("");
                }}
                className="font-extrabold text-dhs-red underline hover:text-dhs-redHover"
              >
                Create Account
              </button>
              <span className="font-bold text-gray-400">/</span>
              <button
                type="button"
                onClick={() => {
                  setMode("forgot");
                  setError("");
                  setForgotSuccess("");
                }}
                className="font-extrabold text-dhs-dark underline hover:text-dhs-red"
              >
                Forgot Password
              </button>
            </div>

            {/* Clean Divider + Sign in with Google */}
            {googleSignInEnabled && (
              <>
                <div className="relative flex items-center py-0.5">
                  <div className="flex-grow border-t border-dhs-border" />
                  <span className="mx-3 shrink-0 text-[11px] font-bold uppercase tracking-wider text-[#888]">
                    OR
                  </span>
                  <div className="flex-grow border-t border-dhs-border" />
                </div>

                {googleClientId ? (
                  <div className="flex flex-col items-center">
                    <div
                      ref={googleBtnRef}
                      className="flex min-h-[42px] w-full items-center justify-center"
                    />
                    {googleLoading && (
                      <div className="mt-2 flex items-center justify-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700">
                        <Spinner className="h-3.5 w-3.5 text-blue-600" />
                        <span>Verifying Google account...</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setError(
                        "Add GOOGLE_CLIENT_ID in backend/.env and restart backend to enable Google Sign-In.",
                      )
                    }
                    className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-[#d9d2d0] bg-white py-2.5 text-xs font-bold text-dhs-dark shadow-xs transition hover:bg-[#faf8f7]"
                  >
                    <span>Sign in with Google</span>
                  </button>
                )}
              </>
            )}
          </form>
        ) : mode === "forgot" ? (
          <form
            key="forgot"
            onSubmit={handleForgotSubmit}
            className="dhs-login-form space-y-3.5 p-6"
          >
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-[#4a4a4a]">
                Registered Email
              </label>
              <input
                type="email"
                required
                className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 text-sm text-dhs-dark outline-none focus:border-dhs-red focus:bg-white"
                placeholder="Enter your registered email"
                value={forgotEmail}
                onChange={(e) => setForgotEmail(e.target.value)}
                autoFocus
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-[#4a4a4a]">
                Username
              </label>
              <input
                type="text"
                required
                className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 text-sm text-dhs-dark outline-none focus:border-dhs-red focus:bg-white"
                placeholder="Enter your username"
                value={forgotUsername}
                onChange={(e) => setForgotUsername(e.target.value)}
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-[#4a4a4a]">
                New Password
              </label>
              <div className="relative">
                <input
                  type={showForgotPw ? "text" : "password"}
                  required
                  className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 pr-11 text-sm text-dhs-dark outline-none focus:border-dhs-red focus:bg-white"
                  placeholder="Enter new password"
                  value={forgotNewPassword}
                  onChange={(e) => setForgotNewPassword(e.target.value)}
                />
                <button
                  type="button"
                  aria-label={showForgotPw ? "Hide password" : "Show password"}
                  title={showForgotPw ? "Hide password" : "Show password"}
                  onClick={() => setShowForgotPw((v) => !v)}
                  className="dhs-pw-eye-btn absolute inset-y-0 right-1.5 flex w-8 items-center justify-center rounded-md text-[#6b6b6b] transition-colors hover:text-dhs-dark"
                >
                  <EyeToggleIcon open={showForgotPw} />
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                {error}
              </div>
            )}

            {forgotSuccess && (
              <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs font-semibold text-green-800">
                {forgotSuccess}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-dhs-red py-2.5 text-sm font-extrabold text-white shadow-md transition hover:bg-dhs-redHover disabled:opacity-60"
            >
              {loading ? (
                <span className="inline-flex items-center justify-center gap-2">
                  <Spinner className="h-4 w-4" />
                  <span>Resetting password...</span>
                </span>
              ) : (
                "Reset Password"
              )}
            </button>

            <div className="text-center text-xs text-[#555]">
              Remembered your password?{" "}
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError("");
                  setForgotSuccess("");
                }}
                className="font-extrabold text-dhs-red underline hover:text-dhs-redHover"
              >
                Back to Sign In
              </button>
            </div>
          </form>
        ) : (
          <form
            key="signup"
            onSubmit={handleSignupSubmit}
            className="dhs-login-form space-y-3 p-6"
          >
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-[#4a4a4a]">
                Full Name
              </label>
              <input
                type="text"
                required
                className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 text-sm text-dhs-dark outline-none focus:border-dhs-red focus:bg-white"
                placeholder="Enter full name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                autoFocus
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-[#4a4a4a]">
                  Username
                </label>
                <input
                  type="text"
                  required
                  className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 text-sm text-dhs-dark outline-none focus:border-dhs-red focus:bg-white"
                  placeholder="Username"
                  value={signupUsername}
                  onChange={(e) => setSignupUsername(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-[#4a4a4a]">
                  Email
                </label>
                <input
                  type="email"
                  required
                  className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 text-sm text-dhs-dark outline-none focus:border-dhs-red focus:bg-white"
                  placeholder="Email address"
                  value={signupEmail}
                  onChange={(e) => setSignupEmail(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-[#4a4a4a]">
                Password
              </label>
              <div className="relative">
                <input
                  type={showSignupPw ? "text" : "password"}
                  required
                  className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3 py-2 pr-11 text-sm text-dhs-dark outline-none focus:border-dhs-red focus:bg-white"
                  placeholder="Create password"
                  value={signupPassword}
                  onChange={(e) => setSignupPassword(e.target.value)}
                />
                <button
                  type="button"
                  aria-label={showSignupPw ? "Hide password" : "Show password"}
                  title={showSignupPw ? "Hide password" : "Show password"}
                  onClick={() => setShowSignupPw((v) => !v)}
                  className="dhs-pw-eye-btn absolute inset-y-0 right-1.5 flex w-8 items-center justify-center rounded-md text-[#6b6b6b] transition-colors hover:text-dhs-dark"
                >
                  <EyeToggleIcon open={showSignupPw} />
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-[#4a4a4a]">
                Select Your Team
              </label>
              <div className="grid grid-cols-2 gap-2">
                {["Sales Team", "Support Team"].map((team) => (
                  <label
                    key={team}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold transition ${
                      requestedTeam === team
                        ? "border-dhs-red bg-red-50 text-dhs-red"
                        : "border-[#d9d2d0] bg-[#faf8f7] text-dhs-dark"
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-dhs-red"
                      checked={requestedTeam === team}
                      onChange={() => setRequestedTeam(team)}
                    />
                    <span>{team}</span>
                  </label>
                ))}
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-dhs-dark py-2.5 text-sm font-extrabold text-white shadow-md transition hover:bg-black disabled:opacity-60"
            >
              {loading ? (
                <span className="inline-flex items-center justify-center gap-2">
                  <Spinner className="h-4 w-4" />
                  <span>Creating account...</span>
                </span>
              ) : (
                "Create Account & Request Approval"
              )}
            </button>

            <div className="text-center text-xs text-[#555]">
              Already have an account?{" "}
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError("");
                }}
                className="font-extrabold text-dhs-red underline hover:text-dhs-redHover"
              >
                Back to Sign In
              </button>
            </div>
          </form>
        )}

        <div className="border-t border-dhs-border bg-dhs-label px-6 py-2.5 text-center text-[11px] font-medium text-[#6b6b6b]">
          Authorized DHS Cloud Services personnel only
        </div>
      </div>

      {/* Pending Approval Dialog with 5-sec Auto-Refresh */}
      {pendingInfo && (
        <div className="dhs-login-backdrop fixed inset-0 z-[10060] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div className="dhs-login-card w-full max-w-md overflow-hidden rounded-2xl border border-amber-300 bg-white p-6 text-center shadow-2xl">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-600 ring-1 ring-amber-200">
              <ClockIcon className="h-6 w-6" />
            </div>
            <h3 className="m-0 text-base font-extrabold text-dhs-dark">
              {pendingInfo.alreadyRequested
                ? "Request Already Sent"
                : "Waiting for Super Admin Approval"}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#4a4a4a]">
              {pendingInfo.message}
            </p>
            <p className="mt-3 animate-pulse text-[11px] font-bold text-dhs-red">
              Auto-checking approval status every 5 seconds...
            </p>
            <button
              type="button"
              onClick={() => setPendingInfo(null)}
              className="mt-4 rounded-lg bg-dhs-dark px-5 py-2 text-xs font-bold text-white hover:bg-black"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
