import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiRequest } from '../lib/api';
import { supabase } from '../lib/supabase';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('sca_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [authLoading, setAuthLoading] = useState(false);

  const refreshProfile = useCallback(async () => {
    const token = localStorage.getItem('sca_token');
    if (!token) return null;
    try {
      const profile = await apiRequest('/api/auth/profile');
      setUser(profile);
      localStorage.setItem('sca_user', JSON.stringify(profile));
      return profile;
    } catch {
      localStorage.removeItem('sca_token');
      localStorage.removeItem('sca_user');
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('sca_token');
    if (token) {
      setAuthLoading(true);
      refreshProfile().finally(() => setAuthLoading(false));
    }
  }, [refreshProfile]);

  const login = async (email, password, role) => {
    if (supabase) {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message);
      localStorage.setItem('sca_token', data.session.access_token);
      const profile = await apiRequest('/api/auth/profile');
      if (role && profile.role !== role) {
        localStorage.removeItem('sca_token');
        throw new Error(`Designation mismatch: this account is registered as '${profile.role}'.`);
      }
      setUser(profile);
      localStorage.setItem('sca_user', JSON.stringify(profile));
      return profile;
    }

    const res = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, role }),
    });
    localStorage.setItem('sca_token', res.access_token);
    const profile = await apiRequest('/api/auth/profile');
    setUser(profile);
    localStorage.setItem('sca_user', JSON.stringify(profile));
    return profile;
  };

  const logout = async () => {
    if (supabase) await supabase.auth.signOut();
    localStorage.removeItem('sca_token');
    localStorage.removeItem('sca_user');
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, authLoading, login, logout, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
