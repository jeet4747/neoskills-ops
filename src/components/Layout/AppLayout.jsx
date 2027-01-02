import { useEffect, useRef, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { ChevronDown, KeyRound, LogOut, Menu, Trophy } from 'lucide-react';
import Sidebar from './Sidebar';
import NotificationsBell from './NotificationsBell';
import PushPrompt from './PushPrompt';
import MotivationPopup from './MotivationPopup';
import WorkModePrompt from '../Attendance/WorkModePrompt';
import DailyReportPrompt from '../Attendance/DailyReportPrompt';
import DiwaliWishes from '../festive/DiwaliWishes';
import DiwaliEntryCelebration from '../festive/DiwaliEntryCelebration';
import NewYearSeason from '../festive/NewYearSeason';
import ChangePasswordModal from '../ChangePasswordModal';
import { useAuth } from '../../context/AuthContext';
import { isDiwaliPeriod, diwaliSeenKey, MOTIVATION_SESSION_KEY, DIWALI_CELEBRATED_KEY, isChristmasPeriod, isNewYearPeriod } from '../../utils/festive';

function roleLabel(role) {
  if (role === 'sales') return 'Counsellor';
  if (role === 'manager') return 'Manager';
  if (role === 'ops') return 'Operations';
  if (role === 'hr') return 'Human Resources';
  if (role === 'tech_support') return 'Tech Support';
  return 'Admin';
}

export default function AppLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const profileRef = useRef(null);
  const { user, logout } = useAuth();
  const festive = isDiwaliPeriod();
  const [christmas, setChristmas] = useState(() => isChristmasPeriod());
  const [newYear, setNewYear] = useState(() => isNewYearPeriod());

  useEffect(() => {
    const checkFestiveWindows = () => {
      setChristmas(isChristmasPeriod());
      setNewYear(isNewYearPeriod());
    };
    const timer = window.setInterval(checkFestiveWindows, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    function onDocClick(e) {
      if (profileRef.current && !profileRef.current.contains(e.target)) setProfileOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);
  const [celebrate, setCelebrate] = useState(false);
  const [diwaliOpen, setDiwaliOpen] = useState(() => {
    if (typeof window === 'undefined' || !isDiwaliPeriod()) return false;
    try {
      return !localStorage.getItem(diwaliSeenKey(user?.id));
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!festive || diwaliOpen || typeof window === 'undefined') return undefined;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    try {
      if (sessionStorage.getItem(DIWALI_CELEBRATED_KEY)) return undefined;
    } catch {
      /* storage can be blocked in private mode */
    }
    const timer = setTimeout(() => {
      try {
        sessionStorage.setItem(DIWALI_CELEBRATED_KEY, '1');
      } catch {
        /* storage can be blocked in private mode */
      }
      setCelebrate(true);
    }, 550);
    return () => clearTimeout(timer);
  }, [festive, diwaliOpen]);

  function closeDiwali() {
    try {
      localStorage.setItem(diwaliSeenKey(user?.id), '1');
      // Don't stack the motivation popup behind the wishes on the same visit.
      sessionStorage.setItem(MOTIVATION_SESSION_KEY, '1');
    } catch {
      /* storage can be blocked in private mode */
    }
    setDiwaliOpen(false);
  }

  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="h-16 bg-white/95 backdrop-blur border-b border-slate-100 flex items-center px-4 gap-3 lg:px-7">
          <button
            onClick={() => setSidebarOpen(true)}
            className="p-2 hover:bg-gray-100 rounded-xl lg:hidden transition-colors"
          >
            <Menu size={20} className="text-gray-600" />
          </button>
          <div className="flex items-center gap-2.5">
            <div className={`relative w-7 h-7 bg-primary-500 rounded-lg flex items-center justify-center lg:hidden ${christmas ? 'christmas-logo-sticker' : ''}`}>
              <Trophy size={14} className="text-white" />
            </div>
            <div className="hidden sm:flex items-center gap-2 text-sm">
              <span className="text-slate-400">NeoOps</span>
              <span className="text-slate-300">/</span>
              <span className="text-slate-700 font-medium">Sales Command Center</span>
            </div>
          </div>
          <div className="flex-1" />
          {newYear && (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('neoops:newyear-replay'))}
              title="Celebrate Happy New Year 2026 → 2027"
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-gradient-to-r from-amber-50 via-yellow-50 to-rose-50 px-2.5 sm:px-3 py-1 text-[11px] sm:text-xs font-semibold text-amber-900 shadow-sm transition-transform hover:scale-[1.03]"
            >
              <span>🎈</span>
              <span className="hidden sm:inline">Happy New Year</span>
              <span className="font-bold text-rose-700">2026 → 2027</span>
            </button>
          )}
          {festive && (
            <button
              type="button"
              onClick={() => setDiwaliOpen(true)}
              title="View Diwali wishes"
              className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700 transition-colors hover:bg-amber-100"
            >
              🪔 Happy Diwali
            </button>
          )}
          <NotificationsBell />
          <div className="relative" ref={profileRef}>
            <button
              type="button"
              onClick={() => setProfileOpen((o) => !o)}
              className={`flex items-center gap-2 rounded-xl border p-1.5 pr-2 transition-colors ${
                profileOpen ? 'border-brand/30 bg-brand/5' : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
              aria-label="Open user menu"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand text-xs font-bold text-white">
                {user?.name?.charAt(0).toUpperCase()}
              </span>
              <span className="hidden sm:block text-left leading-tight">
                <span className="block max-w-[120px] truncate text-xs font-semibold text-ink">{user?.name}</span>
                <span className="block text-[10px] text-slate-400">{roleLabel(user?.account_role || user?.role)}</span>
              </span>
              <ChevronDown size={14} className={`text-slate-400 transition ${profileOpen ? 'rotate-180' : ''}`} />
            </button>
            {profileOpen && (
              <div className="absolute right-0 z-50 mt-2 w-60 overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-2xl">
                <div className="border-b border-slate-100 px-4 py-3">
                  <p className="truncate text-sm font-semibold text-ink">{user?.name}</p>
                  <p className="truncate text-xs text-slate-400">{user?.email}</p>
                  <span className="mt-1.5 inline-flex rounded-full bg-brand/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-brand">
                    {roleLabel(user?.account_role || user?.role)}
                  </span>
                </div>
                <div className="p-1.5">
                  <button
                    type="button"
                    onClick={() => { setShowPassword(true); setProfileOpen(false); }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-600 transition-colors hover:bg-slate-50"
                  >
                    <KeyRound size={15} /> Change Password
                  </button>
                  <button
                    type="button"
                    onClick={logout}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-red-500 transition-colors hover:bg-red-50"
                  >
                    <LogOut size={15} /> Sign Out
                  </button>
                </div>
              </div>
            )}
          </div>
        </header>
        <main className={`flex-1 overflow-y-auto p-4 sm:p-5 lg:p-7 ${festive ? 'diwali-shell' : 'bg-canvas'}`}>
          <div className="max-w-[1600px] mx-auto">
            <Outlet />
          </div>
        </main>
      </div>
      <PushPrompt />
      <WorkModePrompt />
      <DailyReportPrompt user={user} />
      {!diwaliOpen && <MotivationPopup />}
      <DiwaliWishes open={diwaliOpen} onClose={closeDiwali} />
      <DiwaliEntryCelebration active={celebrate} />
      <NewYearSeason />
      <ChangePasswordModal open={showPassword} onClose={() => setShowPassword(false)} />
    </div>
  );
}
