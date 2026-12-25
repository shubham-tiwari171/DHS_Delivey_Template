import React, { useEffect, useState } from 'react';
import axios from 'axios';

export default function UsersApprovalPanel({ apiBase = 'http://localhost:5000/api' }) {
  const [users, setUsers] = useState([]);
  const [logs, setLogs] = useState([]);
  const [selectedRoles, setSelectedRoles] = useState({});
  const [preApprove, setPreApprove] = useState({ email: '', fullName: '', role: 'SALES' });

  const loadData = async () => {
    const { data } = await axios.get(`${apiBase}/auth/admin/users`);
    setUsers(data.users || []);
    setLogs(data.logs || []);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleApprove = async (id) => {
    const role = selectedRoles[id];
    if (!role) return alert('Pehle Role select karein!');
    await axios.patch(`${apiBase}/auth/admin/users/${id}/approve`, { role });
    loadData();
  };

  const handlePreApprove = async (e) => {
    e.preventDefault();
    await axios.post(`${apiBase}/auth/admin/pre-approve`, preApprove);
    setPreApprove({ email: '', fullName: '', role: 'SALES' });
    loadData();
  };

  const handleToggle = async (id) => {
    await axios.patch(`${apiBase}/auth/admin/users/${id}/toggle-status`);
    loadData();
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Is user ko permanently delete karein?')) return;
    await axios.delete(`${apiBase}/auth/admin/users/${id}`);
    loadData();
  };

  const pendingUsers = users.filter((u) => u.status === 'PENDING');
  const activeUsers = users.filter((u) => u.status !== 'PENDING');

  return (
    <div className="space-y-6">
      {/* 1. Pending Super Admin Approvals */}
      <div className="border border-yellow-300 bg-yellow-50/40 rounded-xl p-4">
        <div className="flex justify-between items-center mb-3">
          <h3 className="font-bold text-sm">Pending Super Admin Approvals ({pendingUsers.length})</h3>
          <button onClick={loadData} className="text-xs px-3 py-1 border rounded bg-white">
            ↻ Refresh Users
          </button>
        </div>

        {pendingUsers.length === 0 ? (
          <p className="text-xs text-gray-500 text-center py-4">No pending access requests right now.</p>
        ) : (
          <div className="space-y-2">
            {pendingUsers.map((u) => (
              <div key={u._id} className="flex flex-wrap items-center justify-between bg-white p-3 rounded-lg border gap-2">
                <div>
                  <div className="font-semibold text-sm">{u.fullName || u.username}</div>
                  <div className="text-xs text-gray-500">
                    {u.email} • <span className="font-medium text-blue-600">{u.authProvider === 'google' ? 'Google' : 'Normal Signup'}</span>
                    {u.requestedTeam !== 'None' && ` • Team: ${u.requestedTeam}`}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={selectedRoles[u._id] || ''}
                    onChange={(e) => setSelectedRoles({ ...selectedRoles, [u._id]: e.target.value })}
                    className="border rounded px-2 py-1 text-xs"
                  >
                    <option value="">-- Select Role --</option>
                    <option value="SALES">Sales View</option>
                    <option value="SUPPORT">Support View</option>
                    <option value="SYSTEM_ADMIN">System Admin</option>
                  </select>
                  <button
                    onClick={() => handleApprove(u._id)}
                    className="px-3 py-1 bg-green-600 text-white rounded text-xs font-semibold"
                  >
                    Save & Approve
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2. Direct Pre-Approve */}
      <form onSubmit={handlePreApprove} className="border rounded-xl p-4 bg-white">
        <h3 className="font-bold text-sm mb-3">Pre-Approve Employee Email (Zero Waiting)</h3>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
          <input
            type="email"
            required
            placeholder="Employee email"
            value={preApprove.email}
            onChange={(e) => setPreApprove({ ...preApprove, email: e.target.value })}
            className="border rounded px-3 py-1.5 text-xs"
          />
          <input
            type="text"
            placeholder="Full Name (optional)"
            value={preApprove.fullName}
            onChange={(e) => setPreApprove({ ...preApprove, fullName: e.target.value })}
            className="border rounded px-3 py-1.5 text-xs"
          />
          <select
            value={preApprove.role}
            onChange={(e) => setPreApprove({ ...preApprove, role: e.target.value })}
            className="border rounded px-2 py-1.5 text-xs"
          >
            <option value="SALES">Sales View</option>
            <option value="SUPPORT">Support View</option>
            <option value="SYSTEM_ADMIN">System Admin</option>
          </select>
          <button type="submit" className="bg-black text-white rounded px-3 py-1.5 text-xs font-semibold">
            + Pre-Approve
          </button>
        </div>
      </form>

      {/* 3. Registered Users (Disable / Enable / Delete) */}
      <div className="border rounded-xl overflow-hidden bg-white">
        <table className="w-full text-left text-xs">
          <thead className="bg-black text-white">
            <tr>
              <th className="p-3">User</th>
              <th className="p-3">Auth Type</th>
              <th className="p-3">Role</th>
              <th className="p-3">Status</th>
              <th className="p-3">Actions</th>
            </tr>
          </thead>
          <tbody>
            {activeUsers.map((u) => (
              <tr key={u._id} className="border-t">
                <td className="p-3">
                  <div className="font-semibold">{u.fullName || u.username}</div>
                  <div className="text-gray-500">{u.email}</div>
                </td>
                <td className="p-3">{u.authProvider === 'google' ? 'Google' : 'Normal'}</td>
                <td className="p-3 font-medium">{u.role}</td>
                <td className="p-3">
                  <span className={`px-2 py-0.5 rounded font-semibold ${u.status === 'APPROVED' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                    {u.status}
                  </span>
                </td>
                <td className="p-3 flex gap-2">
                  <button
                    onClick={() => handleToggle(u._id)}
                    className={`px-2.5 py-1 rounded font-semibold ${u.status === 'DISABLED' ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}
                  >
                    {u.status === 'DISABLED' ? 'Enable' : 'Disable'}
                  </button>
                  <button
                    onClick={() => handleDelete(u._id)}
                    className="px-2.5 py-1 rounded bg-red-50 text-red-600 font-semibold"
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
