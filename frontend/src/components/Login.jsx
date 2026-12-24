import { useEffect, useRef, useState } from "react";
import logoImg from "../assets/logo.png";
import { vmApi } from "../api/vmApi";

export default function Login({ onLoginSuccess }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const [googleClientId, setGoogleClientId] = useState(
    () => String(import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim()
  );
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

  // Auto-load GOOGLE_CLIENT_ID from backend/.env if not set in frontend/.env
  useEffect(() => {
    let active = true;
    vmApi
      .getAuthConfig()
      .then((cfg) => {
        if (!active) return;
        if (cfg?.googleClientId && !import.meta.env.VITE_GOOGLE_CLIENT_ID) {
          setGoogleClientId(String(cfg.googleClientId).trim());
        }
      })
      .catch(() => {
        // Ignore if backend is still starting
      });
    return () => {
      active = false;
    };
  }, []);

  // Render official Google Identity Services button
  useEffect(() => {
    if (!googleClientId) return;
    let cancelled = false;
    let pollTimer = null;

    const handleCredentialResponse = async (response) => {
      if (cancelled) return;
      const credential = response?.credential;
      if (!credential) {
        setError("Google sign-in did not return a credential. Please try again.");
        return;
      }
      setError("");
      setGoogleLoading(true);
      try {
        const data = await vmApi.loginWithGoogle(credential);
        if (data?.user) {
          onLoginSuccessRef.current(data.user);
        } else {
          setError("Sign-in succeeded but user profile was missing.");
        }
      } catch (err) {
        setError(err.message || "Google Sign-In failed.");
      } finally {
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
        Math.max(260, Math.floor(googleBtnRef.current.offsetWidth || 384))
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
  }, [googleClientId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    const u = username.trim();
    const p = password.trim();

    if (!u || !p) {
      setError("Please enter both username and password.");
      return;
    }

    setLoading(true);
    try {
      const data = await vmApi.loginWithPassword(u, p);
      if (data?.user) {
        onLoginSuccess(data.user);
      } else {
        setError("Invalid username or password. Please try again.");
      }
    } catch (err) {
      setError(err.message || "Invalid username or password. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dhsLoginModalTitle"
      className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#2b2d38] bg-white shadow-2xl">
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
            DHS DELIVERY PORTAL
          </h1>
          <p className="mt-1 text-xs text-gray-400">
            Admin, Super Admin &amp; Sales Team Sign In &middot; VM Hosting Services
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div>
            <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-[#4a4a4a]">
              Username
            </label>
            <input
              type="text"
              autoComplete="username"
              className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3.5 py-2.5 text-sm text-dhs-dark outline-none transition focus:border-dhs-red focus:bg-white"
              placeholder="Enter username"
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
                className="w-full rounded-lg border border-[#d9d2d0] bg-[#faf8f7] px-3.5 py-2.5 pr-16 text-sm text-dhs-dark outline-none transition focus:border-dhs-red focus:bg-white"
                placeholder="Enter password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs font-bold text-[#6b6b6b] hover:bg-gray-200 hover:text-dhs-dark"
              >
                {showPw ? "Hide" : "Show"}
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
            {loading ? "Signing in..." : "Sign In to Portal"}
          </button>

          {/* Clean Divider + Sign in with Google */}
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
                <div className="mt-1.5 text-xs font-bold text-dhs-dark">
                  Signing in with Google...
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() =>
                setError(
                  "Add GOOGLE_CLIENT_ID in backend/.env and restart backend to enable Google Sign-In."
                )
              }
              className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-[#d9d2d0] bg-white py-2.5 text-xs font-bold text-dhs-dark shadow-xs transition hover:bg-[#faf8f7]"
            >
              <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              <span>Sign in with Google</span>
            </button>
          )}
        </form>

        <div className="border-t border-dhs-border bg-dhs-label px-6 py-2.5 text-center text-[11px] font-medium text-[#6b6b6b]">
          Authorized DHS Cloud Services personnel only
        </div>
      </div>
    </div>
  );
}
