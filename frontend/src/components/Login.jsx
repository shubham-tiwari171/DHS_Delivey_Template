import { useEffect, useState } from "react";
import logoImg from "../assets/logo.png";

const DEFAULT_USER = import.meta.env.VITE_ADMIN_USER || "admin";
const DEFAULT_PASS = import.meta.env.VITE_ADMIN_PASS || "DHS@1234";
const SUPER_USER = import.meta.env.VITE_SUPER_USER || "superadmin";
const SUPER_PASS = import.meta.env.VITE_SUPER_PASS || "SUPER@1234";

export function verifySuperUserCredentials(username, password) {
  const u = String(username || "").trim();
  const p = String(password || "").trim();
  return u.toLowerCase() === SUPER_USER.toLowerCase() && p === SUPER_PASS;
}

export default function Login({ onLoginSuccess }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  const handleSubmit = (e) => {
    e.preventDefault();
    setError("");
    const u = username.trim();
    const p = password.trim();

    if (!u || !p) {
      setError("Please enter both username and password.");
      return;
    }

    setLoading(true);
    setTimeout(() => {
      if (verifySuperUserCredentials(u, p)) {
        onLoginSuccess({
          username: u,
          role: "SUPER_USER",
          loggedInAt: new Date().toISOString(),
        });
      } else if (u.toLowerCase() === DEFAULT_USER.toLowerCase() && p === DEFAULT_PASS) {
        onLoginSuccess({
          username: u,
          role: "USER",
          loggedInAt: new Date().toISOString(),
        });
      } else {
        setError("Invalid username or password. Please try again.");
      }
      setLoading(false);
    }, 200);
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
            User &amp; Super User Sign In &middot; Virtual Machine Hosting Services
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
        </form>

        <div className="border-t border-dhs-border bg-dhs-label px-6 py-2.5 text-center text-[11px] font-medium text-[#6b6b6b]">
          Authorized DHS Cloud Services personnel only
        </div>
      </div>
    </div>
  );
}
