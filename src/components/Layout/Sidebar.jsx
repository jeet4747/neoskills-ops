import { useState, useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, GraduationCap, Banknote, CheckSquare, Award,
  FileBarChart, Building2, LogOut, X, UserPlus, Trophy, Users, FileText, Layers, Kanban, Radio, Clock, Briefcase, ReceiptText, Settings2, KeyRound, CalendarDays,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import ChangePasswordModal from '../ChangePasswordModal';

export default function Sidebar({ open, onClose }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [pendingCount, setPendingCount] = useState(0);
  const [showPassword, setShowPassword] = useState(false);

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
    (item.roles.includes(user?.role) || (user?.role === 'tech_support' && item.to !== '/certificate-generator'))
      && (!item.ids || item.ids.includes(user?.id))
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
              <div className="w-8 h-8 bg-brand rounded-xl flex items-center justify-center">
                <Trophy size={18} className="text-white" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-white">NeoOps</h1>
                <p className="text-[10px] text-white/60 tracking-wider uppercase">Sales Command</p>
              </div>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-white/10 rounded-xl text-white/60 hover:text-white lg:hidden transition-colors">
            <X size={18} />
          </button>
        </div>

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
              <p className="text-xs text-white/50 capitalize">{user?.role === 'sales' ? 'Counsellor' : user?.role === 'manager' ? 'Manager' : user?.role === 'ops' ? 'Operations' : user?.role === 'hr' ? 'Human Resources' : user?.role === 'tech_support' ? 'Tech Support' : 'Admin'}</p>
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
