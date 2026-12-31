import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import DiwaliLights from '../components/festive/DiwaliLights';
import DiwaliDecor from '../components/festive/DiwaliDecor';
import { NewYearBannerCard, NewYearHeroBalloons } from '../components/festive/NewYearSeason';
import { isDiwaliPeriod, isChristmasPeriod, isNewYearPeriod } from '../utils/festive';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();
  const festive = isDiwaliPeriod();
  const christmas = isChristmasPeriod();
  const [newYear, setNewYear] = useState(() => isNewYearPeriod());

  useEffect(() => {
    const timer = window.setInterval(() => setNewYear(isNewYearPeriod()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email, password);
      navigate('/');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={`min-h-screen flex ${festive ? 'diwali-shell' : 'bg-gray-100'}`}>
      <div className="hidden lg:flex w-1/2 gradient-primary items-center justify-center p-12 relative overflow-hidden">
        {festive && <DiwaliDecor />}
        {festive && <DiwaliLights className="absolute inset-x-0 top-0 w-full opacity-90" height={72} />}
        {newYear && <NewYearHeroBalloons />}
        <div className="absolute inset-0 opacity-10">
          <div className="absolute top-20 left-20 w-72 h-72 bg-white rounded-full blur-3xl" />
          <div className="absolute bottom-20 right-20 w-96 h-96 bg-accent-500 rounded-full blur-3xl" />
        </div>
        <div className="relative z-10 text-center max-w-md">
          {newYear && <NewYearBannerCard className="mb-6 mx-auto max-w-sm" />}
          <div className={`christmas-login-logo relative mx-auto mb-6 w-fit ${christmas ? 'christmas-login-logo-active christmas-logo-sticker' : ''}`}>
            <img
              src="/icons/icon-192.png"
              alt="NeoOps"
              className={`block w-20 h-20 rounded-2xl shadow-xl ${festive ? 'ring-1 ring-amber-300/50' : ''}`}
            />
          </div>
          {festive && (
            <span className="inline-flex items-center gap-2 rounded-full border border-amber-300/30 bg-amber-300/10 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-amber-200">
              🪔 15 Days of Light
            </span>
          )}
          <h1 className="mt-4 text-4xl font-bold text-white mb-3">NeoOps</h1>
          <p className="text-xl text-white/70 mb-2">Sales Command Center</p>
          <p className="text-white/40 text-sm">Track performance. Close deals. Grow revenue.</p>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="lg:hidden text-center mb-8">
            <div className={`christmas-login-logo relative mx-auto mb-3 w-fit ${christmas ? 'christmas-login-logo-active christmas-logo-sticker' : ''}`}>
              <img src="/icons/icon-192.png" alt="NeoOps" className="block w-14 h-14 rounded-2xl shadow-sm" />
            </div>
            <h1 className="text-xl font-bold text-primary-600">NeoOps</h1>
            <p className="text-sm text-gray-400">Sales Command Center</p>
            {newYear && <NewYearBannerCard compact className="mt-4 mx-auto max-w-[260px]" />}
          </div>

          <form onSubmit={handleSubmit} className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 space-y-5">
            <div>
              {festive && (
                <span className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-semibold text-amber-700">
                  🪔 Shubh Deepavali
                </span>
              )}
              <h2 className="text-xl font-bold text-gray-900">Welcome back</h2>
              <p className="text-sm text-gray-400 mt-1">Sign in to your account</p>
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 text-red-600 text-sm px-4 py-3 rounded-xl flex items-center gap-2">
                <span>⚠️</span> {error}
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Email</label>
              <input
                type="email"
                className="input-field"
                placeholder="you@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Password</label>
              <input
                type="password"
                className="input-field"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            <button type="submit" className="btn-primary w-full flex items-center justify-center gap-2" disabled={loading}>
              {loading ? (
                <span className="inline-block w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : null}
              {loading ? 'Signing in...' : 'Sign In'}
            </button>

            <p className="text-center text-sm text-gray-400">
              First time?{' '}
              <Link to="/register" className="text-primary-600 hover:text-primary-700 font-medium">
                Create an account
              </Link>
            </p>
          </form>
        </div>
      </div>
    </div>
  );
}
