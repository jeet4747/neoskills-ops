import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Users, Clock, TrendingUp, TrendingDown, AlertCircle, CheckCircle,
  ChevronRight, ChevronDown, Target, Edit3, ListChecks, FileText, Building2,
  Briefcase, FileSearch, Send, Wallet, Sparkles, Trophy, CalendarDays,
  ArrowUpRight, ArrowDownRight, Crown, PieChart as PieChartIcon,
} from 'lucide-react';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell,
} from 'recharts';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { GradientStatsCard } from '../components/ui/StatsCard';
import { Card, CardHeader, CardBody } from '../components/ui/Card';
import Modal from '../components/ui/Modal';
import PunchButton from '../components/Attendance/PunchButton';
import { istMonth, istDate } from '../utils/ist';

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Monthly targets close on the 25th, not the calendar month end.
const TARGET_END_DAY = 25;
const SOURCE_COLORS = {
  Online: '#1765E8', Website: '#1765E8', Referral: '#10B981', Reference: '#10B981',
  Call: '#8B5CF6', 'Walk-in': '#F59E0B', 'Not recorded': '#CBD5E1', Unattributed: '#CBD5E1', Other: '#64748B',
};
const SOURCE_PALETTE = ['#1765E8', '#10B981', '#8B5CF6', '#F59E0B', '#0EA5E9', '#EC4899', '#64748B'];

function fmtINR(n) {
  const num = Number(n || 0);
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(2)}Cr`;
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)}L`;
  return `${sign}₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function fmtFullINR(n) {
  return `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function pctChange(current, previous) {
  const c = Number(current || 0);
  const p = Number(previous || 0);
  if (p <= 0) return null;
  return Math.round(((c - p) / p) * 1000) / 10;
}

function roleLabel(role) {
  if (role === 'sales') return 'Counsellor';
  if (role === 'manager') return 'Manager';
  if (role === 'ops') return 'Operations';
  if (role === 'hr') return 'Human Resources';
  if (role === 'tech_support') return 'Tech Support';
  return 'Admin';
}

function sourceLabel(source) {
  const key = String(source || '').trim();
  const map = { Website: 'Online', Reference: 'Referral', Call: 'Call', 'Walk-in': 'Walk-in', 'Not recorded': 'Unattributed' };
  return map[key] || key || 'Other';
}

function Sparkline({ data, color = '#1765E8', width = 66, height = 24 }) {
  const values = (data || []).map(Number).filter((v) => Number.isFinite(v));
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const points = values
    .map((v, i) => `${(i / (values.length - 1)) * width},${height - 3 - ((v - min) / span) * (height - 6)}`)
    .join(' ');
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0 opacity-90" aria-hidden="true">
      <polyline points={points} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const KPI_TONES = {
  brand: { icon: 'bg-brand/10 text-brand', line: '#1765E8' },
  emerald: { icon: 'bg-emerald-50 text-emerald-600', line: '#10B981' },
  amber: { icon: 'bg-amber-50 text-amber-600', line: '#F59E0B' },
  purple: { icon: 'bg-violet-50 text-violet-600', line: '#8B5CF6' },
  navy: { icon: 'bg-slate-100 text-navy', line: '#071B3A' },
};

function KpiCard({ icon: Icon, label, value, sub, change, goodWhenUp = true, tone = 'brand', spark, onClick }) {
  const t = KPI_TONES[tone] || KPI_TONES.brand;
  const up = change != null && change >= 0;
  const good = change == null ? null : (goodWhenUp ? up : !up);
  return (
    <div
      onClick={onClick}
      className={`relative overflow-hidden rounded-2xl border border-slate-100 bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-all duration-200 ${
        onClick ? 'cursor-pointer hover:-translate-y-0.5 hover:shadow-md' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${t.icon}`}>
          <Icon size={17} />
        </div>
        {change != null && (
          <span className={`inline-flex items-center gap-0.5 rounded-lg px-1.5 py-0.5 text-[11px] font-bold ${
            good ? 'bg-emerald-50 text-emerald-600' : 'bg-red-50 text-red-500'
          }`}>
            {up ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
            {Math.abs(change)}%
          </span>
        )}
      </div>
      <p className="mt-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <p className="mt-0.5 text-xl font-bold leading-tight text-ink sm:text-2xl">{value}</p>
      <div className="mt-1 flex items-end justify-between gap-2">
        <p className="truncate text-[11px] text-slate-400">{sub}</p>
        {spark && spark.length > 1 && <Sparkline data={spark} color={t.line} />}
      </div>
    </div>
  );
}

function EmptyState({ icon: Icon, title, text }) {
  return (
    <div className="flex flex-col items-center justify-center py-10 text-center">
      <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-50 text-slate-300">
        <Icon size={20} />
      </div>
      <p className="text-sm font-medium text-slate-500">{title}</p>
      {text && <p className="mt-0.5 text-xs text-slate-400">{text}</p>}
    </div>
  );
}

export default function Dashboard() {
  const { user, readOnly } = useAuth();
  const navigate = useNavigate();
  const isHR = user?.role === 'hr';
  const canSell = user?.can_sell;
  const isManager = user?.role === 'manager' || user?.role === 'admin' || user?.role === 'ops';
  const isSales = user?.role === 'sales' || (isHR && canSell);
  const showHRPanel = isHR && !canSell;

  const [loading, setLoading] = useState(true);
  const [selectedMonth, setSelectedMonth] = useState(istMonth());
  const [monthOptions, setMonthOptions] = useState([]);
  const [summary, setSummary] = useState(null);
  const [team, setTeam] = useState([]);
  const [trends, setTrends] = useState([]);
  const [sources, setSources] = useState([]);
  const [recent, setRecent] = useState([]);
  const [pendingList, setPendingList] = useState([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [showPending, setShowPending] = useState(false);
  const [upcoming, setUpcoming] = useState([]);
  const [revenueView, setRevenueView] = useState('monthly');
  const [teamSort, setTeamSort] = useState({ key: 'achieved', dir: 'desc' });

  const [targets, setTargets] = useState([]);
  const [myTarget, setMyTarget] = useState(null);
  const [editingTarget, setEditingTarget] = useState(false);
  const [targetInput, setTargetInput] = useState('');

  const [hrData, setHrData] = useState(null);
  const upcomingLoaded = useRef(false);

  useEffect(() => {
    setSelectedMonth(istMonth());
    const months = [];
    for (let i = 0; i < 12; i++) {
      const d = new Date();
      d.setMonth(d.getMonth() - i);
      months.push(istMonth(d));
    }
    setMonthOptions(months);
  }, []);

  useEffect(() => {
    const onFocus = () => {
      const cm = istMonth();
      setSelectedMonth((m) => (m !== cm ? cm : m));
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, []);

  useEffect(() => { load(); }, [selectedMonth]);

  // Upcoming activities come from the existing training calendar. They are
  // always the next real sessions, regardless of the month being analysed.
  useEffect(() => {
    if (showHRPanel || upcomingLoaded.current) return;
    upcomingLoaded.current = true;
    const today = istDate();
    api.calendar.list(istMonth())
      .then((list) => {
        const next = (list || [])
          .filter((s) => s.status !== 'canceled' && s.session_date && s.session_date >= today)
          .sort((a, b) => String(a.session_date).localeCompare(String(b.session_date)))
          .slice(0, 6);
        setUpcoming(next);
      })
      .catch(() => setUpcoming([]));
  }, [showHRPanel]);

  async function load() {
    setLoading(true);
    try {
      if (showHRPanel) {
        const ov = await api.hiring.overview();
        setHrData(ov);
        setLoading(false);
        return;
      }

      const now = new Date(selectedMonth + '-01');
      const m = now.getMonth() + 1;
      const y = now.getFullYear();

      const promises = [
        api.dashboard.summary({ month: selectedMonth }),
        api.dashboard.team({ month: selectedMonth }),
        api.dashboard.trends({ month: selectedMonth }),
        isManager ? api.dashboard.sourceAnalytics({ month: selectedMonth }) : Promise.resolve([]),
        isSales ? api.enrollments.list({}) : Promise.resolve([]),
        api.targets.list({ month: m, year: y }),
      ];
      if (isHR && canSell) promises.push(api.dashboard.hrOverview());
      const [s, t, tr, src, rec, tgt, hrOv] = await Promise.all(promises);
      setSummary(s);
      setTeam(t);
      setTrends(tr.reverse());
      setSources(src);
      setRecent(rec);
      setTargets(tgt);
      if (hrOv) setHrData(hrOv);
      if (isSales) {
        const mine = tgt.find((t) => t.user_id === user.id);
        setMyTarget(mine || null);
      }
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }

  async function saveTarget() {
    const amount = parseFloat(targetInput);
    if (!amount || amount <= 0) return;
    try {
      const now = new Date(selectedMonth + '-01');
      await api.targets.set({ month: now.getMonth() + 1, year: now.getFullYear(), target_amount: amount });
      setEditingTarget(false);
      load();
    } catch (e) { alert(e.message); }
  }

  const now = new Date(selectedMonth + '-01');
  const currentMonthLabel = MONTH_LABELS[now.getMonth()] + ' ' + now.getFullYear();
  const prevDate = new Date(selectedMonth + '-01');
  prevDate.setMonth(prevDate.getMonth() - 1);
  const prevMonthLabel = MONTH_LABELS[prevDate.getMonth()] + ' ' + prevDate.getFullYear();

  async function openPendingCollections() {
    setShowPending(true);
    setPendingLoading(true);
    try { setPendingList(await api.dashboard.pendingCollections({ month: selectedMonth })); }
    catch { setPendingList([]); }
    finally { setPendingLoading(false); }
  }

  const SkeletonCard = () => <div className="h-28 skeleton w-full" />;

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="h-8 w-64 skeleton" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {[1, 2, 3, 4, 5].map((i) => <SkeletonCard key={i} />)}
        </div>
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          <div className="h-80 skeleton xl:col-span-2" />
          <div className="h-80 skeleton" />
        </div>
        <div className="h-64 skeleton" />
      </div>
    );
  }

  if (showHRPanel && hrData) return <HRDashboard hrData={hrData} user={user} />;

  const totalNominations = isSales
    ? (summary?.total_enrollments || 0)
    : (summary?.month_total_enrollments || 0);

  // Shared target/team calculations used by targets, table and leaderboard.
  const targetMap = {};
  targets.forEach((t) => { targetMap[t.user_id] = t; });
  const teamRows = team.length
    ? team
      .filter((p) => p.role === 'sales' || !!targetMap[p.id])
      .map((p) => {
        const target = targetMap[p.id] ? Number(targetMap[p.id].target_amount) : null;
        const achieved = Number(p.deals_closed) || 0;
        const calls = Number(p.connected_calls) || 0;
        const pct = target ? Math.min(100, Math.round((achieved / target) * 100)) : 0;
        return {
          id: p.id, name: p.name, role: p.role, achieved, target,
          hasTarget: !!targetMap[p.id], calls, revenue: Number(p.revenue) || 0,
          pending: Number(p.pending) || 0, pct,
          conversion: calls > 0 ? Math.round((achieved / calls) * 1000) / 10 : null,
          remaining: Math.max(0, (target || 0) - achieved),
        };
      })
    : targets.map((t) => {
      const target = Number(t.target_amount);
      return {
        id: t.user_id, name: t.user_name, role: 'sales', achieved: 0, target,
        hasTarget: true, calls: 0, revenue: 0, pending: 0, pct: 0,
        conversion: null, remaining: target,
      };
    });

  const teamTotalTarget = teamRows.reduce((s, r) => s + (r.hasTarget ? (Number(r.target) || 0) : 0), 0);
  const teamTotalAchieved = teamRows.reduce((s, r) => s + (Number(r.achieved) || 0), 0);
  const teamPct = teamTotalTarget ? Math.min(100, Math.round((teamTotalAchieved / teamTotalTarget) * 100)) : 0;

  const todayStr = istDate();
  const tm = Number(selectedMonth.split('-')[1]);
  const targetDays = TARGET_END_DAY;
  const monthStart = `${selectedMonth}-01`;
  const monthEnd = `${selectedMonth}-${String(targetDays).padStart(2, '0')}`;
  let daysLeft = targetDays;
  if (todayStr < monthStart) daysLeft = targetDays;
  else if (todayStr > monthEnd) daysLeft = 0;
  else daysLeft = targetDays - Number(todayStr.slice(8, 10)) + 1; // includes today

  const remainingTarget = Math.max(0, teamTotalTarget - teamTotalAchieved);
  const perDayNeeded = daysLeft > 0 ? Math.ceil(remainingTarget / daysLeft) : null;
  const perDayPace = teamTotalTarget > 0 ? (teamTotalTarget / targetDays) : 0;

  const leaderboard = [...teamRows].sort((a, b) => b.achieved - a.achieved || b.revenue - a.revenue);
  const topPerformer = leaderboard.find((r) => r.achieved > 0) || null;

  const sortedTeam = [...teamRows].sort((a, b) => {
    const val = (r) => {
      if (teamSort.key === 'conversion') return r.conversion == null ? -1 : r.conversion;
      if (teamSort.key === 'pct') return r.hasTarget ? r.pct : -1;
      return Number(r[teamSort.key]) || 0;
    };
    const diff = val(a) - val(b);
    return teamSort.dir === 'asc' ? diff : -diff;
  });

  function toggleSort(key) {
    setTeamSort((s) => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }));
  }

  // Revenue chart aggregation (monthly / quarterly / yearly) from the same
  // /dashboard/trends response — no extra API calls.
  const revenueData = (() => {
    if (revenueView === 'monthly') {
      return trends.map((t) => {
        const d = new Date(t.month + '-01');
        return {
          label: MONTH_LABELS[d.getMonth()],
          full: `${MONTH_LABELS[d.getMonth()]} ${d.getFullYear()}`,
          revenue: Number(t.revenue) || 0,
          deals: Number(t.deals) || 0,
        };
      });
    }
    const grouped = new Map();
    for (const t of trends) {
      const d = new Date(t.month + '-01');
      const quarter = Math.floor(d.getMonth() / 3) + 1;
      const key = revenueView === 'quarterly' ? `${d.getFullYear()}-Q${quarter}` : `${d.getFullYear()}`;
      const label = revenueView === 'quarterly' ? `Q${quarter} ${String(d.getFullYear()).slice(2)}` : `${d.getFullYear()}`;
      const current = grouped.get(key) || { label, full: revenueView === 'quarterly' ? `Q${quarter} ${d.getFullYear()}` : `${d.getFullYear()}`, revenue: 0, deals: 0 };
      current.revenue += Number(t.revenue) || 0;
      current.deals += Number(t.deals) || 0;
      grouped.set(key, current);
    }
    return [...grouped.values()];
  })();
  const revenueTotal = revenueData.reduce((s, d) => s + d.revenue, 0);
  const bestRevenue = revenueData.reduce((best, d) => (d.revenue > (best?.revenue || 0) ? d : best), null);
  const revenueDelta = pctChange(summary?.total_revenue, summary?.prev_revenue);

  // Business-by-source donut data. Categories come straight from the API.
  const sourceData = sources
    .map((s, i) => ({
      name: sourceLabel(s.source),
      value: Number(s.amount) || 0,
      count: Number(s.count) || 0,
      color: SOURCE_COLORS[sourceLabel(s.source)] || SOURCE_PALETTE[i % SOURCE_PALETTE.length],
    }))
    .filter((s) => s.value > 0 || s.count > 0)
    .sort((a, b) => (a.name === 'Unattributed' ? 1 : 0) - (b.name === 'Unattributed' ? 1 : 0) || b.value - a.value);
  const sourceTotal = sourceData.reduce((s, d) => s + d.value, 0);
  const sourceCount = sourceData.reduce((s, d) => s + d.count, 0);

  // Auto-generated insights from real values loaded above.
  const insights = [];
  if (revenueDelta != null) {
    insights.push({
      icon: revenueDelta >= 0 ? TrendingUp : TrendingDown,
      tone: revenueDelta >= 0 ? 'emerald' : 'red',
      title: `Payments ${revenueDelta >= 0 ? 'up' : 'down'} ${Math.abs(revenueDelta)}%`,
      text: `${fmtINR(summary?.prev_revenue)} in ${prevMonthLabel} → ${fmtINR(summary?.total_revenue)} in ${currentMonthLabel}`,
    });
  }
  insights.push({
    icon: Clock,
    tone: 'amber',
    title: `${fmtINR(summary?.total_pending || 0)} pending collection`,
    text: `${summary?.active_enrollments || 0} candidate${Number(summary?.active_enrollments) === 1 ? '' : 's'} still have a balance due`,
    onClick: openPendingCollections,
  });
  if (teamTotalTarget > 0) {
    insights.push({
      icon: Target,
      tone: teamPct >= 100 ? 'emerald' : 'brand',
      title: `Team at ${teamPct}% of target`,
      text: remainingTarget === 0
        ? 'All configured monthly targets achieved'
        : `${remainingTarget} nomination${remainingTarget === 1 ? '' : 's'} to go${daysLeft > 0 ? ` · ${daysLeft} day${daysLeft === 1 ? '' : 's'} left` : ''}`,
    });
  }
  if (topPerformer) {
    insights.push({
      icon: Crown,
      tone: 'purple',
      title: `${topPerformer.name} leads the team`,
      text: `${topPerformer.achieved} nomination${topPerformer.achieved === 1 ? '' : 's'} this month · ${fmtINR(topPerformer.revenue)} collected`,
      onClick: () => navigate(`/salesperson/${topPerformer.id}`),
    });
  }
  if (isManager && Number(summary?.pending_approvals) > 0) {
    insights.push({
      icon: AlertCircle,
      tone: 'red',
      title: `${summary.pending_approvals} payment approval${Number(summary.pending_approvals) === 1 ? '' : 's'} pending`,
      text: 'Review and approve to keep collections moving',
      onClick: () => navigate('/approvals'),
    });
  } else if (daysLeft > 0 && perDayNeeded != null && perDayNeeded > perDayPace) {
    insights.push({
      icon: AlertCircle,
      tone: 'amber',
      title: 'Pace needs attention',
      text: `Need ${perDayNeeded}/day vs base pace ${perDayPace.toFixed(1)}/day to hit the target`,
    });
  }

  return (
    <div className="space-y-5">
      {/* A. Header */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-ink">Dashboard</h1>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-600">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Live data
            </span>
          </div>
          <p className="mt-0.5 text-sm text-slate-400">
            {isManager ? 'Team performance and business intelligence' : 'Your performance overview'}
            <span className="mx-1.5 text-slate-300">·</span>{currentMonthLabel}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <PunchButton user={user} />
          <div className="relative">
            <CalendarDays size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <select
              aria-label="Select month"
              className="h-10 w-full appearance-none rounded-xl border border-slate-200 bg-white pl-9 pr-8 text-sm font-medium text-slate-600 shadow-sm outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
            >
              {monthOptions.map((m) => {
                const d = new Date(m + '-01');
                return <option key={m} value={m}>{MONTH_LABELS[d.getMonth()]} {d.getFullYear()}</option>;
              })}
            </select>
            <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
          </div>
        </div>
      </div>

      {/* B. KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <KpiCard
          icon={Briefcase}
          label="Total Business"
          value={fmtINR(summary?.total_business || 0)}
          sub={`Booked in ${currentMonthLabel}`}
          change={pctChange(summary?.total_business, summary?.prev_business)}
          tone="navy"
        />
        <KpiCard
          icon={Wallet}
          label="Payment Received"
          value={fmtINR(summary?.total_revenue || 0)}
          sub={`Collected in ${currentMonthLabel}`}
          change={revenueDelta}
          tone="emerald"
          spark={trends.map((t) => Number(t.revenue) || 0)}
        />
        <KpiCard
          icon={Clock}
          label="Pending Collection"
          value={fmtINR(summary?.total_pending || 0)}
          sub={`${summary?.active_enrollments || 0} candidates with balance`}
          change={pctChange(summary?.total_pending, summary?.prev_pending)}
          goodWhenUp={false}
          tone="amber"
          onClick={openPendingCollections}
        />
        <KpiCard
          icon={Users}
          label="Payment Pending"
          value={summary?.active_enrollments || 0}
          sub="Candidates awaiting payment"
          tone="purple"
          onClick={openPendingCollections}
        />
        <KpiCard
          icon={TrendingUp}
          label={isManager ? 'Total Nominations' : 'My Nominations'}
          value={totalNominations}
          sub={`${isManager ? 'Team' : 'Your'} enrollments in ${currentMonthLabel}`}
          change={pctChange(summary?.month_total_enrollments, summary?.prev_total_enrollments)}
          tone="brand"
        />
      </div>

      {/* C. Revenue analytics + insights / personal target */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-semibold text-ink">Revenue Analytics</h3>
              <p className="text-xs text-slate-400">Collections in the 12 months to {currentMonthLabel}</p>
            </div>
            <div className="inline-flex self-start rounded-xl bg-slate-100 p-1">
              {[['monthly', 'Monthly'], ['quarterly', 'Quarterly'], ['yearly', 'Yearly']].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setRevenueView(key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    revenueView === key ? 'bg-white text-brand shadow-sm' : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <CardBody>
            <div className="mb-4 flex flex-wrap gap-x-8 gap-y-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">This month</p>
                <p className="text-lg font-bold text-ink">{fmtINR(summary?.total_revenue || 0)}</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Period total</p>
                <p className="text-lg font-bold text-ink">{fmtINR(revenueTotal)}</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Best period</p>
                <p className="text-lg font-bold text-ink">
                  {bestRevenue ? fmtINR(bestRevenue.revenue) : '—'}
                  {bestRevenue && <span className="ml-1 text-xs font-medium text-slate-400">{bestRevenue.label}</span>}
                </p>
              </div>
            </div>
            <div className="h-64 sm:h-72">
              {revenueData.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={revenueData} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="revenueFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#1765E8" stopOpacity={0.2} />
                        <stop offset="100%" stopColor="#1765E8" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EEF2F7" vertical={false} />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#94A3B8' }} dy={6} />
                    <YAxis tickFormatter={fmtINR} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#94A3B8' }} width={58} />
                    <Tooltip
                      formatter={(value) => [fmtFullINR(value), 'Revenue']}
                      labelFormatter={(label, payload) => payload?.[0]?.payload?.full || label}
                      contentStyle={{ borderRadius: 12, border: '1px solid #E2E8F0', fontSize: 12, boxShadow: '0 8px 24px rgba(15,23,42,0.12)' }}
                    />
                    <Area type="monotone" dataKey="revenue" stroke="#1765E8" strokeWidth={2.5} fill="url(#revenueFill)" dot={false} activeDot={{ r: 4, fill: '#1765E8' }} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <EmptyState icon={TrendingUp} title="No revenue history yet" text="Approved collections will appear here." />
              )}
            </div>
          </CardBody>
        </Card>

        {isSales ? (
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Target size={17} className="text-brand" />
                  <h3 className="font-semibold text-ink">Monthly Target</h3>
                </div>
                <button
                  onClick={() => { setEditingTarget(true); setTargetInput(myTarget?.target_amount || ''); }}
                  className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-brand transition hover:bg-brand/10"
                >
                  <Edit3 size={13} /> {myTarget ? 'Edit' : 'Set'}
                </button>
              </div>
            </CardHeader>
            <CardBody>
              {myTarget ? (
                <div>
                  <div className="mb-2 flex items-end justify-between">
                    <div>
                      <p className="text-xs text-slate-400">Nominations</p>
                      <p className="text-3xl font-bold text-ink">
                        {totalNominations}
                        <span className="text-sm font-normal text-slate-400"> / {myTarget.target_amount}</span>
                      </p>
                    </div>
                    <p className="text-lg font-bold text-brand">
                      {Math.min(100, Math.round((totalNominations / myTarget.target_amount) * 100))}%
                    </p>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-2.5 rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.min(100, (totalNominations / myTarget.target_amount) * 100)}%`,
                        backgroundColor: totalNominations >= myTarget.target_amount ? '#10B981' : '#1765E8',
                      }}
                    />
                  </div>
                  <p className="mt-2 text-xs text-slate-400">
                    {totalNominations >= myTarget.target_amount
                      ? 'Target achieved — well done.'
                      : `${myTarget.target_amount - totalNominations} more nominations to reach your target.`}
                  </p>
                  {daysLeft > 0 && (
                    <p className="mt-1 text-xs text-slate-400">
                      {Math.ceil(Math.max(0, myTarget.target_amount - totalNominations) / daysLeft)}/day needed · {daysLeft} day{daysLeft === 1 ? '' : 's'} left
                    </p>
                  )}
                </div>
              ) : (
                <EmptyState icon={Target} title="No target set" text='Click "Set" to add your monthly target.' />
              )}
            </CardBody>
          </Card>
        ) : (
          <Card className="flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <Sparkles size={16} className="text-violet-500" />
                <h3 className="font-semibold text-ink">Quick Insights</h3>
              </div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Auto-generated</span>
            </div>
            <div className="flex-1 space-y-1 p-3">
              {insights.slice(0, 5).map((item, i) => {
                const Icon = item.icon;
                const tones = {
                  emerald: 'bg-emerald-50 text-emerald-600',
                  red: 'bg-red-50 text-red-500',
                  amber: 'bg-amber-50 text-amber-600',
                  purple: 'bg-violet-50 text-violet-600',
                  brand: 'bg-brand/10 text-brand',
                };
                return (
                  <div
                    key={i}
                    role={item.onClick ? 'button' : undefined}
                    tabIndex={item.onClick ? 0 : undefined}
                    onClick={item.onClick}
                    onKeyDown={(e) => { if (item.onClick && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); item.onClick(); } }}
                    className={`flex items-start gap-3 rounded-xl px-3 py-2.5 transition ${
                      item.onClick ? 'cursor-pointer hover:bg-slate-50' : ''
                    }`}
                  >
                    <div className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${tones[item.tone] || tones.brand}`}>
                      <Icon size={14} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold leading-snug text-ink">{item.title}</p>
                      <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{item.text}</p>
                    </div>
                    {item.onClick && <ChevronRight size={14} className="mt-1 shrink-0 text-slate-300" />}
                  </div>
                );
              })}
            </div>
          </Card>
        )}
      </div>

      {/* D. Team targets */}
      {(targets.length > 0 || team.length > 0) && (
        <Card>
          <CardBody className="p-0">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
                  <Target size={17} />
                </div>
                <div>
                  <h3 className="font-semibold leading-tight text-ink">Team Targets</h3>
                  <p className="text-[11px] text-slate-400">{currentMonthLabel} · ends 25 {MONTH_LABELS[tm - 1]}</p>
                </div>
              </div>
              <div className="min-w-[200px] flex-1">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <p className="text-xs text-slate-500">
                    <span className="font-bold text-ink">{teamTotalAchieved}</span> of {teamTotalTarget} nominations
                  </p>
                  <p className={`text-xs font-bold ${teamPct >= 100 ? 'text-emerald-600' : 'text-brand'}`}>{teamPct}%</p>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-2 rounded-full transition-all duration-500"
                    style={{ width: `${teamPct}%`, backgroundColor: teamPct >= 100 ? '#10B981' : '#1765E8' }}
                  />
                </div>
              </div>
            </div>

            {teamTotalTarget > 0 && (
              <div className="grid grid-cols-2 gap-px border-b border-slate-100 bg-slate-100 sm:grid-cols-4">
                <div className="bg-slate-50/70 px-4 py-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">Pending</p>
                  <p className="text-sm font-bold text-ink">{remainingTarget}</p>
                </div>
                <div className="bg-slate-50/70 px-4 py-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">Days left</p>
                  <p className="text-sm font-bold text-ink">{daysLeft > 0 ? daysLeft : 'Ended'}</p>
                </div>
                <div className="bg-slate-50/70 px-4 py-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">Need / day</p>
                  <p className={`text-sm font-bold ${remainingTarget === 0 ? 'text-emerald-600' : 'text-brand'}`}>
                    {remainingTarget === 0 ? 'Done' : (perDayNeeded ?? '—')}
                  </p>
                </div>
                <div className="bg-slate-50/70 px-4 py-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-slate-400">Base pace</p>
                  <p className="text-sm font-bold text-ink">
                    {perDayPace.toFixed(1)}<span className="text-[10px] font-normal text-slate-400">/day</span>
                  </p>
                </div>
              </div>
            )}

            {teamTotalTarget > 0 && (
              <div className={`mx-4 mt-3 rounded-lg border px-3 py-2 text-[11px] font-semibold leading-snug sm:text-xs ${
                remainingTarget === 0
                  ? 'border-emerald-100 bg-emerald-50 text-emerald-700'
                  : 'border-brand/10 bg-brand/5 text-brand'
              }`}>
                {remainingTarget === 0
                  ? 'Team target achieved.'
                  : daysLeft > 0
                    ? `Get ${perDayNeeded} nomination${perDayNeeded === 1 ? '' : 's'} per day for the next ${daysLeft} day${daysLeft === 1 ? '' : 's'} to hit ${teamTotalTarget}.`
                    : `${remainingTarget} nomination${remainingTarget === 1 ? '' : 's'} pending. Target period has ended.`}
              </div>
            )}

            <div className="grid grid-cols-1 gap-x-5 px-4 pb-3 pt-1 md:grid-cols-2 lg:grid-cols-3">
              {teamRows.map((r) => {
                const remaining = Math.max(0, (Number(r.target) || 0) - (Number(r.achieved) || 0));
                const perDay = daysLeft > 0 ? Math.ceil(remaining / daysLeft) : null;
                return (
                  <div key={r.id} className="flex items-center gap-2.5 border-b border-slate-50 py-2 last:border-0">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-[11px] font-bold text-brand">
                      {r.name?.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="truncate text-xs font-medium text-ink">{r.name}</p>
                        {r.hasTarget ? (
                          <p className="whitespace-nowrap text-[13px] font-bold text-slate-600">
                            <span className="font-bold text-ink">{r.achieved}</span>/{r.target}
                            <span className={`ml-1.5 font-bold ${r.pct >= 100 ? 'text-emerald-600' : 'text-brand'}`}>{r.pct}%</span>
                          </p>
                        ) : (
                          <p className="whitespace-nowrap text-[11px] font-medium text-slate-400">No target</p>
                        )}
                      </div>
                      {r.hasTarget && (
                        <div className="mt-1 flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-1.5 rounded-full transition-all duration-500"
                              style={{ width: `${r.pct}%`, backgroundColor: r.pct >= 100 ? '#10B981' : '#1765E8' }}
                            />
                          </div>
                          <span className="whitespace-nowrap text-xs font-bold tabular-nums text-slate-500">
                            {remaining === 0 ? 'Done' : daysLeft > 0 ? `${perDay}/day` : `${remaining} left`}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardBody>
        </Card>
      )}

      {/* E + G. Team performance and leaderboard */}
      {isManager && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          <Card className="xl:col-span-2">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="font-semibold text-ink">Team Performance</h3>
                <p className="text-xs text-slate-400">Nominations, call conversion and target progress</p>
              </div>
              <Users size={18} className="text-slate-300" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-left">
                    <th className="px-5 py-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Member</th>
                    <th
                      className="cursor-pointer px-3 py-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400 select-none"
                      onClick={() => toggleSort('achieved')}
                    >
                      <span className="inline-flex items-center gap-1">
                        Nominations
                        <ChevronDown size={12} className={`transition ${teamSort.key === 'achieved' && teamSort.dir === 'asc' ? 'rotate-180' : ''} ${teamSort.key === 'achieved' ? 'text-brand' : 'text-slate-300'}`} />
                      </span>
                    </th>
                    <th
                      className="hidden cursor-pointer px-3 py-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400 select-none sm:table-cell"
                      onClick={() => toggleSort('conversion')}
                    >
                      <span className="inline-flex items-center gap-1">
                        Conversion
                        <ChevronDown size={12} className={`transition ${teamSort.key === 'conversion' && teamSort.dir === 'asc' ? 'rotate-180' : ''} ${teamSort.key === 'conversion' ? 'text-brand' : 'text-slate-300'}`} />
                      </span>
                    </th>
                    <th
                      className="cursor-pointer px-3 py-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400 select-none"
                      onClick={() => toggleSort('pct')}
                    >
                      <span className="inline-flex items-center gap-1">
                        Target Progress
                        <ChevronDown size={12} className={`transition ${teamSort.key === 'pct' && teamSort.dir === 'asc' ? 'rotate-180' : ''} ${teamSort.key === 'pct' ? 'text-brand' : 'text-slate-300'}`} />
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sortedTeam.map((r) => (
                    <tr
                      key={r.id}
                      onClick={() => navigate(`/salesperson/${r.id}`)}
                      className="cursor-pointer border-b border-slate-50 transition-colors last:border-0 hover:bg-slate-50/70"
                    >
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-xs font-bold text-brand">
                            {r.name?.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-ink">{r.name}</p>
                            <p className="text-[10px] text-slate-400">{roleLabel(r.role)}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <p className="text-sm font-bold text-ink">{r.achieved}</p>
                        <p className="text-[10px] text-emerald-600">{fmtINR(r.revenue)} collected</p>
                      </td>
                      <td className="hidden px-3 py-3 sm:table-cell">
                        {r.conversion == null ? (
                          <p className="text-xs text-slate-300">—</p>
                        ) : (
                          <>
                            <p className="text-sm font-semibold text-ink">{r.conversion}%</p>
                            <p className="text-[10px] text-slate-400">{r.calls} calls</p>
                          </>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {r.hasTarget ? (
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 min-w-[52px] max-w-[110px] flex-1 overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-1.5 rounded-full"
                                style={{ width: `${r.pct}%`, backgroundColor: r.pct >= 100 ? '#10B981' : '#1765E8' }}
                              />
                            </div>
                            <div className="whitespace-nowrap">
                              <p className={`text-xs font-bold ${r.pct >= 100 ? 'text-emerald-600' : 'text-ink'}`}>{r.pct}%</p>
                              <p className="text-[10px] text-slate-400">{r.achieved}/{r.target}</p>
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">No target</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {!sortedTeam.length && (
                    <tr><td colSpan={4} className="px-5 py-8 text-center text-sm text-slate-400">No team data for this period</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <Trophy size={16} className="text-amber-500" />
                <h3 className="font-semibold text-ink">Sales Leaderboard</h3>
              </div>
              {(user?.role === 'admin' || user?.role === 'manager') && (
                <button onClick={() => navigate('/team')} className="text-xs font-semibold text-brand transition hover:text-brand/80">
                  View All
                </button>
              )}
            </div>
            <div className="space-y-1 p-3">
              {leaderboard.slice(0, 5).map((r, i) => {
                const rankTone = i === 0
                  ? 'bg-amber-50/70 border-amber-100'
                  : i === 1
                    ? 'bg-slate-50 border-slate-100'
                    : i === 2
                      ? 'bg-orange-50/60 border-orange-100'
                      : 'border-transparent';
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => navigate(`/salesperson/${r.id}`)}
                    className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition hover:bg-slate-50 ${rankTone}`}
                  >
                    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                      i === 0 ? 'bg-amber-100 text-amber-700' : i === 1 ? 'bg-slate-200 text-slate-600' : i === 2 ? 'bg-orange-100 text-orange-700' : 'bg-slate-50 text-slate-400'
                    }`}>
                      {i < 3 ? ['🥇', '🥈', '🥉'][i] : `#${i + 1}`}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-semibold text-ink">{r.name}</p>
                        <p className={`text-[11px] font-bold ${r.hasTarget && r.pct >= 100 ? 'text-emerald-600' : 'text-slate-500'}`}>
                          {r.hasTarget ? `${r.pct}%` : `${r.achieved}`}
                        </p>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-1.5 rounded-full"
                            style={{ width: `${r.hasTarget ? r.pct : 100}%`, backgroundColor: i === 0 ? '#F59E0B' : '#1765E8' }}
                          />
                        </div>
                        <span className="whitespace-nowrap text-[10px] text-slate-400">{r.achieved} nom.</span>
                      </div>
                    </div>
                  </button>
                );
              })}
              {!leaderboard.length && <EmptyState icon={Trophy} title="No leaderboard data" text="Team nominations will appear here." />}
            </div>
          </Card>
        </div>
      )}

      {/* Sales: recent enrollments + insights */}
      {isSales && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          <Card className="xl:col-span-2">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="font-semibold text-ink">My Recent Enrollments</h3>
                <p className="text-xs text-slate-400">Latest nominations and collection status</p>
              </div>
              <button onClick={() => navigate('/enrollments')} className="text-xs font-semibold text-brand transition hover:text-brand/80">
                View All
              </button>
            </div>
            <CardBody className="p-3">
              {recent.length ? (
                <div className="space-y-1">
                  {recent.slice(0, 5).map((en) => (
                    <div key={en.id} className="flex items-center gap-3 rounded-xl px-2.5 py-2.5 transition hover:bg-slate-50">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-sm font-bold text-brand">
                        {en.student_name?.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-ink">{en.student_name}</p>
                        <p className="truncate text-[11px] text-slate-400">{en.course_name}{en.batch_name ? ` · ${en.batch_name}` : ''}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-semibold text-emerald-600">{fmtINR(en.paid_amount || 0)}</p>
                        <p className="text-[11px] text-amber-500">{fmtINR(en.pending_amount || 0)} pending</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState icon={Users} title="No enrollments yet" text="Your nominations will appear here." />
              )}
            </CardBody>
          </Card>

          <Card className="flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <Sparkles size={16} className="text-violet-500" />
                <h3 className="font-semibold text-ink">Quick Insights</h3>
              </div>
            </div>
            <div className="flex-1 space-y-1 p-3">
              {insights.slice(0, 5).map((item, i) => {
                const Icon = item.icon;
                const tones = {
                  emerald: 'bg-emerald-50 text-emerald-600',
                  red: 'bg-red-50 text-red-500',
                  amber: 'bg-amber-50 text-amber-600',
                  purple: 'bg-violet-50 text-violet-600',
                  brand: 'bg-brand/10 text-brand',
                };
                return (
                  <div
                    key={i}
                    role={item.onClick ? 'button' : undefined}
                    tabIndex={item.onClick ? 0 : undefined}
                    onClick={item.onClick}
                    onKeyDown={(e) => { if (item.onClick && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); item.onClick(); } }}
                    className={`flex items-start gap-3 rounded-xl px-3 py-2.5 transition ${item.onClick ? 'cursor-pointer hover:bg-slate-50' : ''}`}
                  >
                    <div className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${tones[item.tone] || tones.brand}`}>
                      <Icon size={14} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold leading-snug text-ink">{item.title}</p>
                      <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{item.text}</p>
                    </div>
                    {item.onClick && <ChevronRight size={14} className="mt-1 shrink-0 text-slate-300" />}
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      )}

      {/* F + I. Business by source + upcoming activities */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        {isManager && (
          <Card>
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <PieChartIcon size={16} className="text-brand" />
                <h3 className="font-semibold text-ink">Business by Source</h3>
              </div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{currentMonthLabel}</span>
            </div>
            <CardBody>
              {sourceData.length ? (
                <>
                  <div className="relative h-48">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={sourceData}
                          dataKey="value"
                          nameKey="name"
                          innerRadius="62%"
                          outerRadius="88%"
                          paddingAngle={2}
                          stroke="none"
                        >
                          {sourceData.map((s) => <Cell key={s.name} fill={s.color} />)}
                        </Pie>
                        <Tooltip formatter={(value, name) => [fmtFullINR(value), name]} contentStyle={{ borderRadius: 12, border: '1px solid #E2E8F0', fontSize: 12 }} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Total business</p>
                      <p className="text-lg font-bold text-ink">{fmtINR(sourceTotal)}</p>
                      <p className="text-[10px] text-slate-400">{sourceCount} enrollment{sourceCount === 1 ? '' : 's'}</p>
                    </div>
                  </div>
                  <div className="mt-2 space-y-2">
                    {sourceData.map((s) => {
                      const pct = sourceTotal > 0 ? Math.round((s.value / sourceTotal) * 100) : 0;
                      return (
                        <div key={s.name} className="flex items-center gap-2 text-xs">
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                          <p className="min-w-0 flex-1 truncate font-medium text-slate-600">{s.name}</p>
                          <p className="w-9 text-right font-semibold text-slate-500">{pct}%</p>
                          <p className="w-16 text-right font-bold text-ink">{fmtINR(s.value)}</p>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <EmptyState icon={PieChartIcon} title="No source data" text="Enrollments with a recorded source will appear here." />
              )}
            </CardBody>
          </Card>
        )}

        <Card className={isManager ? 'xl:col-span-2' : 'xl:col-span-3'}>
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div className="flex items-center gap-2">
              <CalendarDays size={16} className="text-brand" />
              <h3 className="font-semibold text-ink">Upcoming Activities</h3>
            </div>
            <button onClick={() => navigate('/training-calendar')} className="text-xs font-semibold text-brand transition hover:text-brand/80">
              View calendar
            </button>
          </div>
          <div className="p-2">
            {upcoming.length ? (
              <div className="divide-y divide-slate-50">
                {upcoming.map((s) => {
                  const d = new Date(s.session_date + 'T00:00:00');
                  const isToday = s.session_date === todayStr;
                  return (
                    <div key={s.id} className="flex items-center gap-3 rounded-xl px-3 py-2.5 transition hover:bg-slate-50">
                      <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl border border-slate-100 bg-slate-50">
                        <p className="text-[9px] font-semibold uppercase text-slate-400">{MONTH_LABELS[d.getMonth()]}</p>
                        <p className="text-sm font-bold leading-none text-ink">{d.getDate()}</p>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-ink">{s.course_name}</p>
                        <p className="truncate text-[11px] text-slate-400">
                          {s.batch_name || 'Open session'}{s.timing ? ` · ${s.timing}` : ''}
                        </p>
                      </div>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        isToday ? 'bg-emerald-50 text-emerald-600' : 'bg-brand/10 text-brand'
                      }`}>
                        {isToday ? 'Today' : 'Upcoming'}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <EmptyState icon={CalendarDays} title="No upcoming activities" text="New sessions from the training calendar will appear here." />
            )}
          </div>
        </Card>
      </div>

      <Modal open={showPending} onClose={() => setShowPending(false)} title={`Pending Collections · ${currentMonthLabel}`} size="xl">
        {pendingLoading ? (
          <div className="space-y-3">{[1, 2, 3].map((i) => <div key={i} className="h-14 skeleton w-full" />)}</div>
        ) : pendingList.length === 0 ? (
          <div className="py-12 text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50">
              <CheckCircle size={28} className="text-emerald-400" />
            </div>
            <h3 className="mb-1 text-sm font-medium text-gray-500">No pending collections</h3>
            <p className="text-xs text-gray-400">All enrollments are fully paid up.</p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-gray-500">
              {pendingList.length} enrollment{pendingList.length !== 1 ? 's' : ''} with pending balance of{' '}
              <strong className="text-amber-600">{fmtINR(pendingList.reduce((s, r) => s + Number(r.pending_amount || 0), 0))}</strong>
            </p>
            <div className="overflow-x-auto -mx-1 px-1">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className="whitespace-nowrap px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-400">Candidate</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-400">Contact</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-400">Course</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-400">Salesperson</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-400">Total</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-400">Paid</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-gray-400">Pending</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingList.map((r) => (
                    <tr key={r.enrollment_id} className="border-b border-gray-50 transition-colors hover:bg-gray-50/60">
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-xs font-bold text-brand">
                            {(r.student_name || '?').charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-gray-900">{r.student_name}</p>
                            {r.student_city && <p className="truncate text-xs text-gray-400">{r.student_city}</p>}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <p className="text-gray-700">{r.student_phone || '-'}</p>
                        {r.student_email && <p className="max-w-[160px] truncate text-xs text-gray-400">{r.student_email}</p>}
                      </td>
                      <td className="px-3 py-3 text-gray-700">
                        <p className="max-w-[180px] truncate">{r.course_name}</p>
                        {r.batch_name && <p className="truncate text-xs text-gray-400">Batch: {r.batch_name}</p>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-gray-700">{r.salesperson_name || '-'}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right">{fmtINR(r.total_amount)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-medium text-emerald-600">{fmtINR(r.paid_amount)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-amber-600">{fmtINR(r.pending_amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={editingTarget} onClose={() => setEditingTarget(false)} title="Set Monthly Target" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-gray-500">Set your nomination target for {currentMonthLabel}</p>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-gray-700">Number of Nominations</label>
            <input type="number" min="1" className="input-field" placeholder="e.g. 20"
              value={targetInput} onChange={(e) => setTargetInput(e.target.value)} autoFocus />
          </div>
          <div className="flex justify-end gap-3 border-t pt-2">
            <button onClick={() => setEditingTarget(false)} className="btn-secondary">Cancel</button>
            {!readOnly && (<button onClick={saveTarget} className="btn-primary px-6" disabled={!targetInput || parseFloat(targetInput) <= 0}>Save Target</button>)}
          </div>
        </div>
      </Modal>

      {isHR && canSell && hrData && (
        <div className="space-y-6">
          <div className="border-t pt-6">
            <h2 className="mb-4 text-lg font-bold text-ink">Team Overview</h2>
            <div className="grid grid-cols-2 gap-5 lg:grid-cols-4">
              <GradientStatsCard icon={Users} label="Total Team" value={hrData.team?.length || 0} color="primary" />
              <GradientStatsCard icon={ListChecks} label="Open Tasks" value={(hrData.tasks?.find((t) => t.status === 'todo') ? parseInt(hrData.tasks.find((t) => t.status === 'todo').count) : 0) + (hrData.tasks?.find((t) => t.status === 'in_progress') ? parseInt(hrData.tasks.find((t) => t.status === 'in_progress').count) : 0)} color="blue" />
              <GradientStatsCard icon={Target} label="Completed Tasks" value={hrData.tasks?.find((t) => t.status === 'done') ? parseInt(hrData.tasks.find((t) => t.status === 'done').count) : 0} color="emerald" />
              <GradientStatsCard icon={FileText} label="Total Enrollments" value={hrData.enrollments?.total || 0} color="amber" />
            </div>
          </div>
          <Card>
            <CardHeader><h3 className="font-semibold text-ink">Team Roster</h3></CardHeader>
            <CardBody className="p-0">
              <div className="max-h-64 overflow-y-auto">
                {hrData.team?.map((m) => (
                  <div key={m.id} className="flex items-center gap-3 border-b border-gray-50 px-5 py-3 transition-colors last:border-0 hover:bg-gray-50">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-xs font-bold text-brand">
                      {m.name?.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink">{m.name}</p>
                      <p className="text-xs text-gray-400">{m.email}</p>
                    </div>
                    <span className={`inline-flex items-center rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                      m.status === 'active' ? 'bg-emerald-50 text-emerald-600' : m.status === 'on_leave' ? 'bg-amber-50 text-amber-600' : 'bg-gray-100 text-gray-500'
                    }`}>{m.status}</span>
                    <span className="text-xs capitalize text-gray-400">{m.role}</span>
                  </div>
                ))}
              </div>
            </CardBody>
          </Card>
        </div>
      )}
    </div>
  );
}

function HRDashboard({ hrData, user }) {
  const navigate = useNavigate();
  const { openings, candidates, stats } = hrData || { openings: [], candidates: [], stats: {} };
  const openOpenings = openings?.filter((o) => o.status === 'open').slice(0, 5) || [];
  const recentCandidates = (candidates || []).slice(0, 6);
  const candMeta = (s) =>
    ({ applied: 'Applied', screening: 'Screening', shortlisted: 'Shortlisted', forwarded: 'Forwarded', rejected: 'Rejected', hired: 'Hired' })[s] || s;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-ink">Hiring Dashboard</h1>
          <p className="mt-0.5 text-sm text-slate-400">Welcome back, {user?.name}</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <PunchButton user={user} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-5 lg:grid-cols-4">
        <GradientStatsCard icon={Building2} label="Partner Companies" value={stats.companies || 0} color="primary" />
        <GradientStatsCard icon={Briefcase} label="Open Openings" value={stats.open_openings || 0} color="blue" />
        <GradientStatsCard icon={FileSearch} label="Resume Screening" value={stats.screening || 0} color="amber" />
        <GradientStatsCard icon={Send} label="Resumes Forwarded" value={stats.forwarded || 0} color="emerald" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-ink">Open Openings</h3>
              <button onClick={() => navigate('/hiring')} className="text-xs font-medium text-brand hover:text-brand/80">Manage →</button>
            </div>
          </CardHeader>
          <CardBody className="p-0">
            <div className="divide-y divide-gray-50">
              {openOpenings.length ? openOpenings.map((o) => (
                <div key={o.id} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-gray-50/60">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                    <Briefcase size={14} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{o.title}</p>
                    <p className="truncate text-xs text-gray-400">{o.company_name}{o.location ? ` · ${o.location}` : ''}</p>
                  </div>
                  <span className="shrink-0 text-xs text-gray-400">{o.openings_count} position{o.openings_count !== 1 ? 's' : ''}</span>
                </div>
              )) : <p className="py-8 text-center text-sm text-gray-400">No open openings yet.</p>}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-ink">Latest Candidates</h3>
              <button onClick={() => navigate('/hiring')} className="text-xs font-medium text-brand hover:text-brand/80">Manage →</button>
            </div>
          </CardHeader>
          <CardBody className="p-0">
            <div className="divide-y divide-gray-50">
              {recentCandidates.length ? recentCandidates.map((c) => (
                <div key={c.id} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-gray-50/60">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-50 text-xs font-bold text-purple-600">
                    {c.name?.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{c.name}</p>
                    <p className="truncate text-xs text-gray-400">{c.opening_title || 'No opening'} · {c.company_name || '—'}</p>
                  </div>
                  <span className={`inline-flex shrink-0 items-center rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                    c.status === 'forwarded' ? 'bg-emerald-50 text-emerald-600' :
                    c.status === 'hired' ? 'bg-purple-50 text-purple-600' :
                    c.status === 'rejected' ? 'bg-red-50 text-red-600' :
                    c.status === 'shortlisted' ? 'bg-blue-50 text-blue-600' : 'bg-gray-100 text-gray-500'
                  }`}>
                    {candMeta(c.status)}
                  </span>
                </div>
              )) : <p className="py-8 text-center text-sm text-gray-400">No candidates yet.</p>}
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
