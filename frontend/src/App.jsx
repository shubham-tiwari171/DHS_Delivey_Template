import { useState } from "react";
import Login from "./components/Login";
import VmPortal from "./components/VmPortal";

export default function App() {
  const isSalesLink = Boolean(new URLSearchParams(window.location.search).get("share"));
  const [adminUser, setAdminUser] = useState(null);
  const isAuthenticated = isSalesLink || Boolean(adminUser);

  return (
    <div className="relative min-h-screen">
      <div
        className={
          !isAuthenticated
            ? "pointer-events-none select-none blur-[3px] brightness-90 transition"
            : ""
        }
        aria-hidden={!isAuthenticated}
      >
        <VmPortal
          adminUser={adminUser}
          isAuthenticated={isAuthenticated}
          onLogout={() => setAdminUser(null)}
        />
      </div>

      {!isAuthenticated && (
        <Login onLoginSuccess={(user) => setAdminUser(user)} />
      )}
    </div>
  );
}
