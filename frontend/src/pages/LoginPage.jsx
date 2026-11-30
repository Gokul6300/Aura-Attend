import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { ScanFace, Lock, Mail, ArrowLeft, UserCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [role, setRole] = useState('teacher');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const profile = await login(email.trim(), password, role);
      if (profile.role === 'admin') navigate('/admin');
      else if (profile.role === 'teacher') navigate('/teacher');
      else navigate('/student');
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-obsidian flex items-center justify-center p-6">
      <div className="w-full max-w-md space-y-6">
        <Link to="/" className="inline-flex items-center gap-2 text-xs text-zinc-400 hover:text-white transition-colors">
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Campus Home
        </Link>

        <div className="glass-card p-8 space-y-6">
          <div className="space-y-2">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center shadow-lg shadow-indigo-500/20">
              <ScanFace className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-2xl font-semibold text-white">Sign in to AuraAttend</h1>
            <p className="text-sm text-zinc-400">
              Select your designation and enter your institutional credentials
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="text-xs text-zinc-400 block mb-1.5">Select Designation</label>
              <div className="relative">
                <UserCheck className="w-4 h-4 text-cyan-400 absolute left-3.5 top-3.5 pointer-events-none" />
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="input-dark pl-10 appearance-none cursor-pointer"
                >
                  <option value="teacher">Teacher / Faculty</option>
                  <option value="student">Student</option>
                  <option value="admin">Administrator</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-xs text-zinc-400 block mb-1.5">Institutional Email</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-500 absolute left-3.5 top-3.5" />
                <input
                  required
                  type="email"
                  placeholder={
                    role === 'admin'
                      ? 'admin@campus.edu'
                      : role === 'teacher'
                      ? 'ananya.sharma@campus.edu'
                      : 'aarav.patel@campus.edu'
                  }
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="input-dark pl-10"
                />
              </div>
            </div>

            <div>
              <label className="text-xs text-zinc-400 block mb-1.5">Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-3.5" />
                <input
                  required
                  type="password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input-dark pl-10"
                />
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                {error}
              </div>
            )}

            <button type="submit" disabled={loading} className="btn-primary w-full py-3 mt-2">
              {loading ? 'Verifying Credentials...' : 'Sign In to Account'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
