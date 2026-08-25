import React, { useState } from 'react';
import { GraduationCap, Loader2 } from 'lucide-react';
import { api } from './api.js';

export default function Login({ onSuccess }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!password) return;
    setLoading(true);
    setError('');
    try {
      await api.login(password);
      onSuccess();
    } catch (err) {
      setError(err.message || 'Login failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-root">
      <style>{`
        .login-root { min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #F7F8FA; font-family: 'IBM Plex Sans', sans-serif; }
        .login-card { background: #fff; border: 1px solid #E3E6EA; border-radius: 12px; padding: 32px; width: 320px; text-align: center; }
        .login-brand { display: flex; align-items: center; justify-content: center; gap: 8px; margin-bottom: 20px; font-weight: 700; font-size: 18px; }
        .login-card input { width: 100%; padding: 10px 12px; border: 1px solid #E3E6EA; border-radius: 6px; font-size: 14px; margin-bottom: 12px; box-sizing: border-box; }
        .login-card button { width: 100%; padding: 10px; border-radius: 6px; border: none; background: #12161C; color: #fff; font-weight: 500; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px; }
        .login-card button:disabled { opacity: 0.6; }
        .login-error { color: #D5484D; font-size: 12.5px; margin-bottom: 10px; }
      `}</style>
      <form className="login-card" onSubmit={submit}>
        <div className="login-brand"><GraduationCap size={22} /> Hub</div>
        <input type="password" autoFocus placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <div className="login-error">{error}</div>}
        <button type="submit" disabled={loading || !password}>{loading ? <Loader2 size={15} /> : 'Enter'}</button>
      </form>
    </div>
  );
}
