import { useState, useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, GraduationCap, Banknote, CheckSquare, Award,
  FileBarChart, Building2, LogOut, X, UserPlus, Trophy, Users, FileText, Layers, Kanban, Radio, Clock, Briefcase, ReceiptText, Settings2, KeyRound, CalendarDays, ClipboardList,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import ChangePasswordModal from '../ChangePasswordModal';
import { NewYearBalloon } from '../festive/NewYearSeason';
import { isChristmasPeriod, isNewYearPeriod } from '../../utils/festive';

function ChristmasSidebarTree() {
  return (
    <svg className="christmas-sidebar-tree" viewBox="0 0 72 84" aria-hidden="true">
      <path d="M31 66h10v13H31z" fill="#81502f" />
      <path d="m36 5-15 25h8L15 46h11L10 66h52L46 46h11L43 30h8z" fill="#137a4a" stroke="#5ec98c" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="m36 6-12 21h7L18 45h10L14 62h21z" fill="#6ce0a0" opacity=".28" />
      <path d="m36 0 3 8 9 1-7 6 2 9-7-5-7 5 2-9-7-6 9-1z" fill="#ffd76a" stroke="#fff0b0" strokeWidth="1" />
      <path className="christmas-tree-light tree-light-a" d="M27 33h1v1h-1z" fill="#ff6f7e" />
      <circle className="christmas-tree-light tree-light-b" cx="42" cy="40" r="2.2" fill="#ffd45f" />
      <circle className="christmas-tree-light tree-light-c" cx="29" cy="49" r="2.2" fill="#82d3ff" />
      <circle className="christmas-tree-light tree-light-d" cx="45" cy="55" r="2.2" fill="#ff719a" />
      <circle className="christmas-tree-light tree-light-e" cx="34" cy="61" r="2.2" fill="#ffd45f" />
      <path d="M18 46q17 8 36 0M13 64q22 8 46 0" fill="none" stroke="#f4d78b" strokeWidth="1.4" opacity=".9" />
    </svg>
  );
}

export default function Sidebar({ open, onClose }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [pendingCount, setPendingCount] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [newYear, setNewYear] = useState(() => isNewYearPeriod());

  useEffect(() => {
    const timer = window.setInterval(() => setNewYear(isNewYearPeriod()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (user?.role === 'manager' || user?.role === 'admin' || user?.role === 'ops') {
      api.approvals.count().then((d) => setPendingCount(d.count || 0)).catch(() => {});
    }
  }, [location.pathname, user?.role]);

  // Most-used items first, in the agreed order. Roles/ids are unchanged —
  // this is a display-order change only.
  const navItems = [
    { to: '/', icon: LayoutDashboard, label: 'Dashboard', roles: ['sales', 'manager', 'admin', 'ops', 'hr', 'tech_support'] },
    { to: '/attendance', icon: Clock, label: 'Attendance', roles: ['sales', 'manager', 'admin', 'ops', 'hr', 'tech_support'] },
    { to: '/tasks', icon: Kanban, label: 'Kanban', roles: ['sales', 'manager', 'admin', 'ops', 'hr', 'tech_support'] },
    { to: '/enrollments', icon: GraduationCap, label: 'Enrollments', roles: ['sales', 'manager', 'admin', 'ops', 'hr', 'tech_support'] },
    { to: '/training-calendar', icon: Layers, label: 'Batches & Calendar', roles: ['sales', 'manager', 'admin', 'ops', 'hr', 'tech_support'] },
    { to: '/exam-tracker', icon: ClipboardList, label: 'Exam Tracker', roles: ['sales', 'manager', 'admin', 'ops', 'hr', 'tech_support'] },
    { to: '/receipts', icon: FileText, label: 'Invoices', roles: ['admin', 'manager', 'ops', 'hr'] },
    { to: '/gst-invoices', icon: ReceiptText, label: 'GST Invoices', roles: ['admin', 'manager', 'ops'] },
    { to: '/payments', icon: Banknote, label: 'Payments', roles: ['sales', 'manager', 'admin', 'ops', 'hr', 'tech_support'] },
    {
      to: '/approvals', icon: CheckSquare, label: 'Approvals', roles: ['manager', 'admin', 'ops', 'hr'],
      badge: pendingCount > 0 ? pendingCount : null,
    },
    { to: '/certificate-generator', icon: Award, label: 'Certificate Generator', roles: ['manager', 'admin', 'tech_support'] },
    { to: '/reports', icon: FileBarChart, label: 'Reports', roles: ['manager', 'admin', 'ops'] },
    { to: '/planned-leave', icon: CalendarDays, label: 'Planned Leave', roles: ['sales', 'manager', 'admin', 'ops', 'hr', 'tech_support'] },
    { to: '/team', icon: Users, label: 'Team', roles: ['admin', 'manager'] },
    { to: '/users', icon: UserPlus, label: 'Pending Users', roles: ['manager', 'admin'] },
    { to: '/bank-accounts', icon: Building2, label: 'Bank Accounts', roles: ['admin', 'manager', 'ops'] },
    { to: '/gst-settings', icon: Settings2, label: 'GST Settings', roles: ['admin', 'manager', 'ops'] },
    { to: '/broadcast', icon: Radio, label: 'Broadcast', roles: ['admin'], ids: [14] },
    { to: '/hiring', icon: Briefcase, label: 'Hiring', roles: ['hr'], ids: [19] },
  ];

  // Tech Support can see every option, but the backend enforces read-only.
  const items = navItems.filter((item) =>
    (item.roles.includes(user?.role) || user?.account_role === 'tech_support')
      && (!item.ids || item.ids.includes(user?.id) || user?.account_role === 'tech_support')
  );

  return (
    <>
      {open && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-40 lg:hidden" onClick={onClose} />
      )}
      <aside
        className={`fixed top-0 left-0 bottom-0 z-50 w-64 bg-navy transform transition-transform duration-300 lg:translate-x-0 lg:static lg:z-auto overflow-hidden flex flex-col ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-5 py-5 border-b border-white/10">
          <div>
            <div className="flex items-center gap-2">
              <div className={`relative w-8 h-8 bg-brand rounded-xl flex items-center justify-center ${isChristmasPeriod() ? 'christmas-logo-sticker' : ''}`}>
                <Trophy size={18} className="text-white" />
              </div>
              <div className="flex items-center gap-1.5">
                <div>
                  <h1 className="text-lg font-bold leading-5 text-white">NeoOps</h1>
                  <p className="text-[10px] text-white/60 tracking-wider uppercase">Sales Command</p>
                </div>
                {isChristmasPeriod() && <ChristmasSidebarTree />}
              </div>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-white/10 rounded-xl text-white/60 hover:text-white lg:hidden transition-colors">
            <X size={18} />
          </button>
        </div>

        {newYear && (
          <div className="px-3 pt-3">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('neoops:newyear-replay'))}
              title="Replay Happy New Year balloons"
              className="w-full flex items-center justify-center gap-2.5 rounded-2xl bg-white/5 px-3 py-2 border border-amber-300/30 hover:border-amber-300/60 transition-colors"
            >
              <span className="newyear-mini-bob"><NewYearBalloon year="2026" paletteIndex={2} size={26} /></span>
              <span className="text-[10px] font-bold uppercase tracking-widest text-amber-200">Happy New Year</span>
              <span className="newyear-mini-bob newyear-mini-bob-delay"><NewYearBalloon year="2027" paletteIndex={1} size={26} /></span>
            </button>
          </div>
        )}

        <nav className="p-3 space-y-0.5 mt-2 overflow-y-auto flex-1">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={onClose}
              className={({ isActive }) =>
                `flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
                  isActive
                    ? 'bg-brand text-white shadow-sm'
                    : 'text-white/65 hover:text-white hover:bg-white/10'
                }`
              }
            >
              <div className="flex items-center gap-3">
                <item.icon size={18} />
                {item.label}
              </div>
              {item.badge !== null && item.badge !== undefined && (
                <span className="bg-red-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full min-w-[20px] text-center leading-tight">
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="shrink-0 p-4 border-t border-white/10">
          <div className="flex items-center gap-3 mb-3 px-2">
            <div className="w-9 h-9 bg-brand rounded-xl flex items-center justify-center text-white text-sm font-bold">
              {user?.name?.charAt(0).toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-white truncate">{user?.name}</p>
              <p className="text-xs text-white/50 capitalize">{user?.account_role === 'tech_support' ? 'Tech Support' : user?.role === 'sales' ? 'Counsellor' : user?.role === 'manager' ? 'Manager' : user?.role === 'ops' ? 'Operations' : user?.role === 'hr' ? 'Human Resources' : 'Admin'}</p>
            </div>
          </div>
          <button
            onClick={() => setShowPassword(true)}
            className="flex items-center gap-2 w-full px-3.5 py-2.5 text-sm text-white/50 hover:text-white hover:bg-white/10 rounded-xl transition-all"
          >
            <KeyRound size={16} />
            Change Password
          </button>
          <button
            onClick={logout}
            className="flex items-center gap-2 w-full px-3.5 py-2.5 text-sm text-white/50 hover:text-red-300 hover:bg-white/10 rounded-xl transition-all"
          >
            <LogOut size={16} />
            Sign Out
          </button>
        </div>
      </aside>
      <ChangePasswordModal open={showPassword} onClose={() => setShowPassword(false)} />
    </>
  );
}
