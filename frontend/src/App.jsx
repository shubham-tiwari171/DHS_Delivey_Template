import { useEffect, useState } from "react";
import Login from "./components/Login";
import PendingApproval from "./components/PendingApproval";
import VmPortal from "./components/VmPortal";
import { vmApi } from "./api/vmApi";

export default function App() {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(() => Boolean(vmApi.getStoredToken()));

  // Restore existing session on refresh (re-verifies live role & approval status with backend)
  useEffect(() => {
    const token = vmApi.getStoredToken();
    if (!token) {
      setBooting(false);
      return;
    }
    let active = true;
    vmApi
      .getMe()
      .then((data) => {
        if (!active) return;
        if (data?.user) {
          setUser(data.user);
        } else {
          vmApi.clearStoredToken();
        }
      })
      .catch(() => {
        if (!active) return;
        vmApi.clearStoredToken();
        setUser(null);
      })
      .finally(() => {
        if (active) setBooting(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLogout = () => {
    vmApi.clearStoredToken();
    try {
      window.google?.accounts?.id?.disableAutoSelect?.();
    } catch {
      // ignore
    }
    setUser(null);
  };

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#eceae8] p-4">
        <div className="rounded-2xl border border-dhs-border bg-white px-6 py-5 text-center shadow-lg">
          <div className="mx-auto mb-2.5 h-6 w-6 animate-spin rounded-full border-2 border-dhs-red border-t-transparent" />
          <div className="text-xs font-bold text-dhs-dark">Verifying DHS Portal session...</div>
        </div>
      </div>
    );
  }

  // Strictly block PENDING or DISABLED Google users — VmPortal is never mounted & zero VM data is loaded
  const isApproved = Boolean(
    user &&
      user.status === "APPROVED" &&
      ["SALES", "USER", "SUPER_USER"].includes(user.role)
  );

  if (user && !isApproved) {
    return (
      <PendingApproval
        user={user}
        onUserUpdated={(nextUser) => setUser(nextUser)}
        onLogout={handleLogout}
      />
    );
  }

  // Original DHS blurred blank sheet backdrop behind Login modal (isAuthenticated=false -> zero DB API calls)
  return (
    <div className="relative min-h-screen">
      <div
        className={
          !isApproved
            ? "pointer-events-none select-none blur-[3px] brightness-90 transition"
            : ""
        }
        aria-hidden={!isApproved}
      >
        <VmPortal
          key={
            isApproved
              ? `${user?.id || user?.email || user?.username || "user"}_${user?.role || ""}`
              : "guest"
          }
          adminUser={isApproved ? user : null}
          isAuthenticated={isApproved}
          onLogout={handleLogout}
        />
      </div>

      {!user && <Login onLoginSuccess={(loggedInUser) => setUser(loggedInUser)} />}
    </div>
  );
}
