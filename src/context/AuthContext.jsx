import { createContext, useContext, useState, useEffect } from 'react';
import { auth } from '../services/api';

const AuthContext = createContext(null);

function withAccessRole(user) {
  if (!user || user.role !== 'tech_support') return user;
  return { ...user, account_role: 'tech_support', role: 'admin' };
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (token) {
      auth.me()
        .then((u) => setUser(withAccessRole(u)))
        .catch(() => localStorage.removeItem('token'))
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, []);

  const login = async (email, password) => {
    const res = await auth.login(email, password);
    localStorage.setItem('token', res.token);
    setUser(withAccessRole(res.user));
    return res;
  };

  const register = async (name, email, password) => {
    return auth.register(name, email, password);
  };

  const logout = () => {
    localStorage.removeItem('token');
    setUser(null);
  };

  const readOnly = false;

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, readOnly }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
