import React, { useState, useEffect } from 'react';
import axios from 'axios';

export default function LoginModal({ apiBase = 'http://localhost:5000/api', onLoginSuccess }) {
  const [mode, setMode] = useState('login'); // 'login' | 'signup'
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [pendingInfo, setPendingInfo] = useState(null);

  const [loginForm, setLoginForm] = useState({ username: '', password: '' });
  const [signupForm, setSignupForm] = useState({
    fullName: '',
    username: '',
    email: '',
    password: '',
    requestedTeam: 'Sales Team',
  });

  // Auto-refresh polling every 5 seconds while pending dialog is open
  useEffect(() => {
    if (!pendingInfo?.email) return;
    const timer = setInterval(async () => {
      try {
        const { data } = await axios.get(
          `${apiBase}/auth/status?email=${encodeURIComponent(pendingInfo.email)}`
        );
        if (data.status === 'APPROVED' && data.token) {
          clearInterval(timer);
          localStorage.setItem('dhs_token', data.token);
          localStorage.setItem('dhs_user', JSON.stringify(data.user));
          setPendingInfo(null);
          onLoginSuccess ? onLoginSuccess(data.user, data.token) : window.location.reload();
        }
      } catch {}
    }, 5000);
    return () => clearInterval(timer);
  }, [pendingInfo, apiBase, onLoginSuccess]);

  const handleNormalLogin = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await axios.post(`${apiBase}/auth/login`, loginForm);
      if (res.data.status === 'PENDING') {
        setPendingInfo(res.data);
        return;
      }
      localStorage.setItem('dhs_token', res.data.token);
      localStorage.setItem('dhs_user', JSON.stringify(res.data.user));
      onLoginSuccess ? onLoginSuccess(res.data.user, res.data.token) : window.location.reload();
    } catch (err) {
      setError(err.response?.data?.message || 'Login failed');
    }
  };

  const handleSignup = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await axios.post(`${apiBase}/auth/signup`, signupForm);
      if (res.data.status === 'PENDING') {
        setPendingInfo(res.data);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Signup failed');
    }
  };

  return (
    <div className="max-w-md mx-auto bg-white rounded-xl shadow-xl overflow-hidden border">
      <div className="bg-black text-white p-5 text-center border-b-2 border-orange-500">
        <h2 className="text-lg font-bold tracking-wide">DHS DELIVERY PORTAL</h2>
        <p className="text-xs text-gray-400 mt-1">
          {mode === 'login' ? 'Admin, Super Admin & Team Sign In' : 'Create New Employee Account'}
        </p>
      </div>

      <div className="p-6">
        {error && (
          <div className="mb-4 p-2.5 text-xs bg-red-50 text-red-700 border border-red-200 rounded-lg">
            {error}
          </div>
        )}

        {mode === 'login' ? (
          <form onSubmit={handleNormalLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">USERNAME OR EMAIL</label>
              <input
                type="text"
                required
                value={loginForm.username}
                onChange={(e) => setLoginForm({ ...loginForm, username: e.target.value })}
                placeholder="Enter username"
                className="w-full border border-orange-400 rounded-lg px-3 py-2 text-sm focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">PASSWORD</label>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  required
                  value={loginForm.password}
                  onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                  placeholder="Enter password"
                  className="w-full border rounded-lg px-3 py-2 text-sm pr-14 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPass(!showPass)}
                  className="absolute inset-y-0 right-2.5 my-auto flex items-center text-xs font-semibold text-gray-500 hover:text-gray-800" style={{ transform: "none" }}
                >
                  {showPass ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="w-full bg-orange-600 hover:bg-orange-700 text-white font-semibold py-2.5 rounded-lg text-sm"
            >
              Sign In
            </button>

            <p className="text-center text-xs text-gray-600 pt-2">
              Google Sign-In nahi karna?{' '}
              <button
                type="button"
                onClick={() => { setMode('signup'); setError(''); }}
                className="text-orange-600 font-semibold underline"
              >
                Create New Account
              </button>
            </p>
          </form>
        ) : (
          <form onSubmit={handleSignup} className="space-y-3">
            <input
              type="text"
              required
              placeholder="Full Name"
              value={signupForm.fullName}
              onChange={(e) => setSignupForm({ ...signupForm, fullName: e.target.value })}
              className="w-full border rounded-lg px-3 py-2 text-sm"
            />
            <input
              type="text"
              required
              placeholder="Username"
              value={signupForm.username}
              onChange={(e) => setSignupForm({ ...signupForm, username: e.target.value })}
              className="w-full border rounded-lg px-3 py-2 text-sm"
            />
            <input
              type="email"
              required
              placeholder="Email Address"
              value={signupForm.email}
              onChange={(e) => setSignupForm({ ...signupForm, email: e.target.value })}
              className="w-full border rounded-lg px-3 py-2 text-sm"
            />
            <input
              type="password"
              required
              placeholder="Password"
              value={signupForm.password}
              onChange={(e) => setSignupForm({ ...signupForm, password: e.target.value })}
              className="w-full border rounded-lg px-3 py-2 text-sm"
            />

            <div className="pt-1">
              <label className="block text-xs font-semibold text-gray-600 mb-1.5">SELECT YOUR TEAM</label>
              <div className="flex gap-4">
                {['Sales Team', 'Support Team'].map((team) => (
                  <label key={team} className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={signupForm.requestedTeam === team}
                      onChange={() => setSignupForm({ ...signupForm, requestedTeam: team })}
                    />
                    {team}
                  </label>
                ))}
              </div>
            </div>

            <button
              type="submit"
              className="w-full bg-gray-900 hover:bg-black text-white font-semibold py-2.5 rounded-lg text-sm"
            >
              Create Account & Send Request
            </button>

            <p className="text-center text-xs text-gray-600 pt-1">
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => { setMode('login'); setError(''); }}
                className="text-orange-600 font-semibold underline"
              >
                Back to Sign In
              </button>
            </p>
          </form>
        )}
      </div>

      {/* Pending Approval Dialog */}
      {pendingInfo && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 text-center shadow-2xl">
            <div className="text-3xl mb-2">⏳</div>
            <h3 className="text-lg font-bold text-gray-900">
              {pendingInfo.alreadyRequested ? 'Request Already Sent' : 'Waiting for Approval'}
            </h3>
            <p className="text-sm text-gray-600 mt-2">{pendingInfo.message}</p>
            <p className="text-xs text-orange-600 mt-3 animate-pulse">
              Auto-checking approval status every 5 seconds...
            </p>
            <button
              onClick={() => setPendingInfo(null)}
              className="mt-4 px-4 py-2 bg-gray-900 text-white rounded-lg text-sm"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
