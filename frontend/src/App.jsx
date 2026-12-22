import { useState } from "react";
import Login from "./components/Login";
import VmPortal from "./components/VmPortal";

export default function App() {
  const isSalesLink = Boolean(new URLSearchParams(window.location.search).get("share"));
  const [adminUser, setAdminUser] = useState(null);

  if (!isSalesLink && !adminUser) {
    return <Login onLoginSuccess={(user) => setAdminUser(user)} />;
  }

  return (
    <VmPortal
      adminUser={adminUser}
      onLogout={() => setAdminUser(null)}
    />
  );
}
