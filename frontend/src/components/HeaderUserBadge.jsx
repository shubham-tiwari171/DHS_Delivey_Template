import React from 'react';

export default function HeaderUserBadge({ user, onLogout }) {
  const initial = (user?.fullName || user?.username || user?.email || 'U')
    .trim()
    .charAt(0)
    .toUpperCase();

  return (
    <div className="flex items-center gap-2">
      <div
        title={`${user?.fullName || user?.email} (${user?.role})`}
        className="w-9 h-9 rounded-full bg-orange-600 text-white font-bold flex items-center justify-center text-sm shadow select-none"
      >
        {initial}
      </div>
      {onLogout && (
        <button
          onClick={onLogout}
          className="text-xs px-2.5 py-1 rounded bg-gray-800 text-white hover:bg-gray-700"
        >
          Logout
        </button>
      )}
    </div>
  );
}
