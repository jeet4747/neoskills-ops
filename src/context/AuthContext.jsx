import { createContext, useContext, useState, useEffect } from 'react';
import { auth } from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (token) {
      auth.me()
        .then((u) => setUser(u))
        .catch(() => localStorage.removeItem('token'))
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, []);

  const login = async (email, password) => {
    const res = await auth.login(email, password);
    localStorage.setItem('token', res.token);
    setUser(res.user);
    return res;
  };

  const register = async (name, email, password) => {
    return auth.register(name, email, password);
  };

  const logout = () => {
    localStorage.removeItem('token');
    setUser(null);
  };

  // Tech Support is a company-wide read-only role: every screen is visible,
  // but no business data can be created, edited or deleted.
  const readOnly = user?.role === 'tech_support';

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
