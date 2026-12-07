import { useState, useEffect, useMemo } from 'react';
import { CalendarDays, Clock, Coffee, Hourglass, ChevronLeft, ChevronRight, Plane, UserX, Users, Pencil, Download, Building2, Home, MapPin } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Card, CardHeader, CardBody } from '../components/ui/Card';
import Modal from '../components/ui/Modal';
import PunchButton from '../components/Attendance/PunchButton';
import { istDate } from '../utils/ist';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const STATUS_META = {
  punch_in: { label: 'Working', color: 'bg-emerald-50 text-emerald-600' },
  late_login: { label: 'Late Login', color: 'bg-orange-50 text-orange-600' },
  on_break: { label: 'On Break', color: 'bg-amber-50 text-amber-600' },
  on_leave: { label: 'On Leave', color: 'bg-purple-50 text-purple-600' },
  early_logout: { label: 'Early Logout', color: 'bg-orange-50 text-orange-600' },
  holiday: { label: 'Holiday', color: 'bg-amber-50 text-amber-600' },
  punch_out: { label: 'Worked', color: 'bg-gray-100 text-gray-600' },
};

function ModeBadge({ mode, onClick }) {
  if (!mode) {
    if (!onClick) return null;
    return (
      <button onClick={onClick} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-gray-100 text-gray-500 hover:bg-gray-200 transition-colors">
        <MapPin size={10} /> Set location
      </button>
    );
  }
  const office = mode === 'office';
  return (
    <button
      onClick={onClick}
      disabled={!onClick}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${office ? 'bg-sky-50 text-sky-700' : 'bg-emerald-50 text-emerald-700'} ${onClick ? 'hover:opacity-80 cursor-pointer' : 'cursor-default'}`}
      title={office ? 'Working from office' : 'Working from home'}
    >
      {office ? <Building2 size={10} /> : <Home size={10} />}
      {office ? 'Office' : 'WFH'}
    </button>
  );
}

function fmt(t) {
  if (!t) return '—';
  const dt = new Date(t);
  let h = dt.getHours();
  const m = dt.getMinutes().toString().padStart(2, '0');
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m} ${ap}`;
}

function durationLabel(min) {
  if (!min || min <= 0) return '—';
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function workedMinutes(punchIn, punchOut, totalBreak) {
  if (!punchIn || !punchOut) return null;
  const ms = new Date(punchOut) - new Date(punchIn);
  return Math.max(0, Math.round(ms / 60000) - (totalBreak || 0));
}

function dateLabel(d) {
  const dt = new Date(d + 'T00:00:00');
  return `${DAY_NAMES[dt.getDay()]}, ${dt.getDate()} ${MONTH_NAMES[dt.getMonth()]} ${dt.getFullYear()}`;
}

function shiftDay(d, delta) {
  const dt = new Date(d + 'T00:00:00');
  dt.setDate(dt.getDate() + delta);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export default function Attendance() {
  const { user, readOnly } = useAuth();
  const toast = useToast();
  const isGridAllowed = user?.role === 'admin' || user?.id === 4 || user?.id === 13;
  const today = istDate();
  const [punch, setPunch] = useState(null);
  const [date, setDate] = useState(today);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [editRow, setEditRow] = useState(null);
  const [editForm, setEditForm] = useState({ punch_in: '', punch_out: '', status: '', late_login: false });
  const [savingEdit, setSavingEdit] = useState(false);
  const [exportMonth, setExportMonth] = useState(today.slice(0, 7));
  const [exporting, setExporting] = useState(false);
  const [modeModal, setModeModal] = useState(false);
  const [savingMode, setSavingMode] = useState(false);
  const [modeFilter, setModeFilter] = useState('all');

  async function chooseWorkMode(mode) {
    setSavingMode(true);
    try {
      await api.workMode.set(mode);
      toast.success(mode === 'office' ? 'Marked as working from office' : 'Marked as working from home');
      setModeModal(false);
      loadOwn();
      loadDaily();
    } catch (e) {
      toast.error(e.message || 'Could not save your location');
    } finally {
      setSavingMode(false);
    }
  }

  async function exportMonthly() {
    setExporting(true);
    try {
      await api.attendance.exportMonth(exportMonth);
      toast.success(`Attendance report for ${exportMonth} downloaded`);
    } catch (e) { toast.error(e.message); }
    finally { setExporting(false); }
  }

  function toTimeStr(t) {
    if (!t) return '';
    const d = new Date(t);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function openEdit(r) {
    setEditRow(r);
    setEditForm({
      punch_in: toTimeStr(r.punch_in),
      punch_out: toTimeStr(r.punch_out),
      status: r.status || (r.punch_in ? 'punch_in' : ''),
      late_login: !!r.late_login,
    });
  }

  async function saveEdit(e) {
    e.preventDefault();
    const iso = (v) => (v ? new Date(`${date}T${v}`).toISOString() : null);
    setSavingEdit(true);
    try {
      await api.attendance.update({
        user_id: editRow.user_id,
        date,
        punch_in: iso(editForm.punch_in),
        punch_out: iso(editForm.punch_out),
        status: editForm.status,
        late_login: editForm.late_login,
      });
      toast.success(`Attendance updated for ${editRow.name}`);
      setEditRow(null);
      loadDaily();
    } catch (err) { toast.error(err.message); }
    finally { setSavingEdit(false); }
  }

  async function loadOwn() {
    try { setPunch(await api.attendance.status()); }
    catch (e) {}
  }

  async function loadDaily() {
    setLoading(true);
    try { setRows(await api.attendance.daily(date)); }
    catch (e) { setRows([]); }
    finally { setLoading(false); }
  }

  useEffect(() => { loadOwn(); }, []);
  useEffect(() => { loadDaily(); }, [date]);

  const nowMs = Date.now();
  const ownWorked = punch?.punch_in
    ? durationLabel(workedMinutes(punch.punch_in, punch.punch_out || new Date(nowMs).toISOString(), punch.total_break_minutes) || 0)
    : null;
  const ownBreak = liveBreak(punch);

  const summary = useMemo(() => {
    let present = 0, leave = 0, absent = 0, office = 0, wfh = 0, modeUnset = 0;
    for (const r of rows) {
      if (r.status === 'on_leave') leave += 1;
      else if (r.status === 'holiday') continue;
      else if (r.punch_in) present += 1;
      else absent += 1;
      if (r.work_mode === 'office') office += 1;
      else if (r.work_mode === 'wfh') wfh += 1;
      else modeUnset += 1;
    }
    return { present, leave, absent, total: rows.length, office, wfh, modeUnset };
  }, [rows]);

  const visibleRows = useMemo(() => {
    if (modeFilter === 'all') return rows;
    if (modeFilter === 'unset') return rows.filter((r) => !r.work_mode);
    return rows.filter((r) => r.work_mode === modeFilter);
  }, [rows, modeFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Attendance</h1>
          <p className="text-sm text-gray-400 mt-0.5">Punch in/out, track breaks and working hours</p>
        </div>
        <PunchButton user={user} onChange={loadOwn} />
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Clock size={16} className="text-emerald-600" />
            <h3 className="font-semibold text-gray-900">My Day</h3>
          </div>
        </CardHeader>
        <CardBody className="p-5">
          {!punch?.punch_in ? (
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-sm text-gray-400">You haven't punched in yet today.</p>
                <ModeBadge mode={punch?.work_mode} onClick={() => setModeModal(true)} />
              </div>
              <PunchButton user={user} onChange={loadOwn} />
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
              <div className="bg-gray-50 rounded-xl p-4 border border-gray-100">
                <p className="text-[11px] text-gray-400">Login</p>
                <p className="text-lg font-bold text-gray-900">{fmt(punch.punch_in)}</p>
              </div>
              <div className="bg-gray-50 rounded-xl p-4 border border-gray-100">
                <p className="text-[11px] text-gray-400">Logout</p>
                <p className="text-lg font-bold text-gray-900">{punch.punch_out ? fmt(punch.punch_out) : '—'}</p>
              </div>
              <div className="bg-amber-50 rounded-xl p-4 border border-amber-100">
                <p className="text-[11px] text-amber-500 flex items-center gap-1"><Coffee size={12} /> Break</p>
                <p className="text-lg font-bold text-amber-700">{ownBreak || '—'}</p>
              </div>
              <div className="bg-emerald-50 rounded-xl p-4 border border-emerald-100">
                <p className="text-[11px] text-emerald-500 flex items-center gap-1"><Hourglass size={12} /> Worked</p>
                <p className="text-lg font-bold text-emerald-700">{ownWorked || '—'}</p>
              </div>
              <div className={`rounded-xl p-4 border ${punch.work_mode === 'office' ? 'bg-sky-50 border-sky-100' : punch.work_mode === 'wfh' ? 'bg-teal-50 border-teal-100' : 'bg-gray-50 border-gray-100'}`}>
                <p className={`text-[11px] flex items-center gap-1 ${punch.work_mode === 'office' ? 'text-sky-500' : punch.work_mode === 'wfh' ? 'text-teal-600' : 'text-gray-400'}`}>
                  {punch.work_mode === 'wfh' ? <Home size={12} /> : <Building2 size={12} />} Location
                </p>
                <button onClick={() => setModeModal(true)} className="text-lg font-bold text-gray-900 hover:underline" title="Change work location">
                  {punch.work_mode === 'office' ? 'Office' : punch.work_mode === 'wfh' ? 'Work From Home' : 'Set location'}
                </button>
              </div>
            </div>
          )}
        </CardBody>
      </Card>

      {!isGridAllowed && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Users size={16} className="text-primary-600" />
              <h3 className="font-semibold text-gray-900">Working Today</h3>
              <span className="text-xs text-gray-400 font-normal">· {dateLabel(today)}</span>
            </div>
          </CardHeader>
          <CardBody className="p-5">
            {loading ? (
              <p className="text-sm text-gray-400 text-center py-8">Loading...</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {rows.map((r) => {
                  let label = 'Absent', dot = 'bg-gray-300', time = '';
                  const rowStatus = r.late_login ? 'late_login' : r.status;
                  if (r.status === 'holiday') { label = 'Holiday'; dot = 'bg-amber-500'; time = ''; }
                  else if (r.status === 'on_leave') { label = 'On Leave'; dot = 'bg-purple-500'; time = ''; }
                  else if (r.punch_in) {
                    label = 'Working';
                    dot = 'bg-emerald-500';
                    time = `${fmt(r.punch_in)}${r.punch_out ? ' – ' + fmt(r.punch_out) : ''}`;
                    if (r.late_login) { label = 'Late Login'; dot = 'bg-orange-500'; }
                    if (r.status === 'on_break') { label = 'On Break'; dot = 'bg-amber-500'; }
                    if (r.status === 'early_logout') { label = 'Early Logout'; dot = 'bg-orange-500'; }
                    if (r.status === 'punch_out') { label = 'Worked'; dot = 'bg-gray-500'; }
                  }
                  return (
                    <li key={r.user_id} className="flex items-center justify-between gap-3 py-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold shrink-0 bg-gray-100 text-gray-600">
                          {r.name?.charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-gray-900 truncate">{r.name}</p>
                          <p className="text-[10px] text-gray-400 capitalize">{r.role === 'sales' ? 'Counsellor' : r.role === 'tech_support' ? 'Tech Support' : r.role}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {time && <span className="text-xs text-gray-500">{time}</span>}
                        <ModeBadge mode={r.work_mode} onClick={r.user_id === user?.id ? () => setModeModal(true) : undefined} />
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold text-gray-600`}>
                          <span className={`w-2 h-2 rounded-full ${dot}`} />
                          {label}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardBody>
        </Card>
      )}

      {isGridAllowed && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between w-full flex-wrap gap-3">
              <div className="flex items-center gap-2">
                <CalendarDays size={16} className="text-primary-600" />
                <h3 className="font-semibold text-gray-900">Daily Attendance</h3>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <input type="month" className="input-field text-sm w-36" value={exportMonth} max={today.slice(0, 7)}
                    onChange={(e) => setExportMonth(e.target.value)} aria-label="Export month" />
                  <button onClick={exportMonthly} disabled={exporting || !exportMonth}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-primary-600 text-white text-xs font-medium rounded-xl hover:bg-primary-700 disabled:opacity-60 transition-colors">
                    <Download size={14} />
                    {exporting ? 'Exporting...' : 'Export'}
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button onClick={() => setDate((d) => shiftDay(d, -1))} className="p-2 rounded-xl border border-gray-200 text-gray-500 hover:bg-gray-50" aria-label="Previous day">
                    <ChevronLeft size={16} />
                  </button>
                  <input type="date" className="input-field text-sm w-40" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
                  <button onClick={() => setDate((d) => shiftDay(d, 1))} disabled={date >= today} className="p-2 rounded-xl border border-gray-200 text-gray-500 hover:bg-gray-50 disabled:opacity-40" aria-label="Next day">
                    <ChevronRight size={16} />
                  </button>
                </div>
                {date !== today && (
                  <button onClick={() => setDate(today)} className="text-xs font-medium text-primary-600 hover:text-primary-700 px-3 py-2 rounded-xl hover:bg-primary-50">
                    Today
                  </button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardBody className="p-5">
            <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-sm font-semibold text-gray-900">{dateLabel(date)}</p>
              <div className="flex items-center gap-1.5 flex-wrap">
                {[
                  { key: 'all', label: 'All', count: summary.total },
                  { key: 'office', label: 'Office', count: summary.office },
                  { key: 'wfh', label: 'WFH', count: summary.wfh },
                  { key: 'unset', label: 'Not Set', count: summary.modeUnset },
                ].map((f) => (
                  <button
                    key={f.key}
                    onClick={() => setModeFilter(f.key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      modeFilter === f.key
                        ? 'bg-primary-600 text-white border-primary-600'
                        : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    {f.label} ({f.count})
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-4 mb-5">
              <div className="bg-emerald-50 rounded-xl p-4 border border-emerald-100">
                <p className="text-[11px] text-emerald-500">Present</p>
                <p className="text-xl font-bold text-emerald-700">{summary.present}</p>
              </div>
              <div className="bg-purple-50 rounded-xl p-4 border border-purple-100">
                <p className="text-[11px] text-purple-500">On Leave</p>
                <p className="text-xl font-bold text-purple-700">{summary.leave}</p>
              </div>
              <div className="bg-gray-50 rounded-xl p-4 border border-gray-100">
                <p className="text-[11px] text-gray-400">Absent</p>
                <p className="text-xl font-bold text-gray-700">{summary.absent}</p>
              </div>
              <div className="bg-blue-50 rounded-xl p-4 border border-blue-100">
                <p className="text-[11px] text-blue-500">Total Staff</p>
                <p className="text-xl font-bold text-blue-700">{summary.total}</p>
              </div>
              <div className="bg-sky-50 rounded-xl p-4 border border-sky-100">
                <p className="text-[11px] text-sky-500 flex items-center gap-1"><Building2 size={11} /> Office</p>
                <p className="text-xl font-bold text-sky-700">{summary.office}</p>
              </div>
              <div className="bg-teal-50 rounded-xl p-4 border border-teal-100">
                <p className="text-[11px] text-teal-600 flex items-center gap-1"><Home size={11} /> WFH</p>
                <p className="text-xl font-bold text-teal-700">{summary.wfh}</p>
              </div>
              <div className="bg-orange-50 rounded-xl p-4 border border-orange-100">
                <p className="text-[11px] text-orange-500 flex items-center gap-1"><MapPin size={11} /> Not Set</p>
                <p className="text-xl font-bold text-orange-700">{summary.modeUnset}</p>
              </div>
            </div>

            {loading ? (
              <p className="text-sm text-gray-400 text-center py-8">Loading...</p>
            ) : visibleRows.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-8">No staff match this filter.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {visibleRows.map((r) => {
                  const isHoliday = r.status === 'holiday';
                  const isAbsent = !r.punch_in && r.status !== 'on_leave' && !isHoliday;
                  const gridStatus = r.late_login ? 'late_login' : r.status;
                  const meta = isHoliday
                    ? STATUS_META.holiday
                    : gridStatus === 'on_leave'
                      ? STATUS_META.on_leave
                      : isAbsent
                        ? { label: 'Absent', color: 'bg-gray-100 text-gray-500' }
                        : STATUS_META[gridStatus] || STATUS_META.punch_in;
                  return (
                    <div key={r.user_id} className={`rounded-2xl p-4 border ${isAbsent || r.status === 'on_leave' || isHoliday ? 'bg-gray-50/70 border-gray-100' : 'bg-white border-gray-100'} shadow-sm`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold shrink-0 ${r.punch_in ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-200 text-gray-500'}`}>
                            {r.name?.charAt(0).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-gray-900 truncate">{r.name}</p>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="text-[10px] text-gray-400 capitalize">{r.role === 'sales' ? 'Counsellor' : r.role === 'tech_support' ? 'Tech Support' : r.role}</p>
                              <ModeBadge mode={r.work_mode} onClick={r.user_id === user?.id ? () => setModeModal(true) : undefined} />
                            </div>
                          </div>
                        </div>
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${meta.color}`}>
                          {r.status === 'on_leave' ? <Plane size={10} /> : isAbsent ? <UserX size={10} /> : null}
                          {meta.label}
                        </span>
                        {!readOnly && (
                          <button onClick={() => openEdit(r)} title="Edit attendance"
                            className="p-1.5 text-gray-300 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-colors shrink-0">
                            <Pencil size={13} />
                          </button>
                        )}
                      </div>
                      {r.punch_in ? (
                        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                          <div>
                            <p className="text-[10px] text-gray-400">In</p>
                            <p className="text-xs font-semibold text-gray-700">{fmt(r.punch_in)}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-gray-400">Out</p>
                            <p className="text-xs font-semibold text-gray-700">{r.punch_out ? fmt(r.punch_out) : '—'}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-gray-400">Worked</p>
                            <p className="text-xs font-semibold text-emerald-700">
                              {r.punch_out ? durationLabel(workedMinutes(r.punch_in, r.punch_out, r.total_break_minutes)) : '—'}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <p className="mt-3 text-xs text-gray-400">
                          {r.status === 'on_leave' ? 'Marked as leave for this day.' : r.status === 'holiday' ? 'Company holiday.' : 'No login recorded.'}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </CardBody>
        </Card>
      )}

      <Modal open={!!editRow} onClose={() => setEditRow(null)} title={editRow ? `Edit Attendance — ${editRow.name}` : 'Edit Attendance'} size="sm">
        {editRow && (
          <form onSubmit={saveEdit} className="space-y-4">
            <p className="text-xs text-gray-400 text-center">{dateLabel(date)}</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1.5">Login time</label>
                <input type="time" className="input-field" value={editForm.punch_in}
                  onChange={(e) => setEditForm({ ...editForm, punch_in: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 mb-1.5">Logout time</label>
                <input type="time" className="input-field" value={editForm.punch_out}
                  onChange={(e) => setEditForm({ ...editForm, punch_out: e.target.value })} />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1.5">Status</label>
              <select className="input-field" value={editForm.status}
                onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}>
                <option value="">Auto (from times)</option>
                <option value="punch_in">Working</option>
                <option value="on_break">On Break</option>
                <option value="on_leave">On Leave</option>
                <option value="holiday">Holiday</option>
                <option value="early_logout">Early Logout</option>
                <option value="punch_out">Worked</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={editForm.late_login}
                onChange={(e) => setEditForm({ ...editForm, late_login: e.target.checked })} />
              Mark as late login
            </label>
            <div className="flex gap-3 pt-1">
              <button type="button" onClick={() => setEditRow(null)} className="btn-secondary flex-1">Cancel</button>
              <button type="submit" disabled={savingEdit} className="btn-primary flex-1">
                {savingEdit ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={modeModal} onClose={() => setModeModal(false)} title="Where are you working from today?" size="sm">
        <p className="text-sm text-gray-500 mb-5">Update your work location for today.</p>
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            disabled={savingMode}
            onClick={() => chooseWorkMode('office')}
            className="flex flex-col items-center gap-2 rounded-xl border-2 border-primary-100 bg-primary-50 px-4 py-6 text-primary-700 hover:border-primary-400 hover:bg-primary-100 transition-colors disabled:opacity-60"
          >
            <Building2 size={26} />
            <span className="text-sm font-semibold">Office</span>
          </button>
          <button
            type="button"
            disabled={savingMode}
            onClick={() => chooseWorkMode('wfh')}
            className="flex flex-col items-center gap-2 rounded-xl border-2 border-emerald-100 bg-emerald-50 px-4 py-6 text-emerald-700 hover:border-emerald-400 hover:bg-emerald-100 transition-colors disabled:opacity-60"
          >
            <Home size={26} />
            <span className="text-sm font-semibold">Work From Home</span>
          </button>
        </div>
      </Modal>
    </div>
  );
}

function liveBreak(p) {
  if (!p) return '—';
  const total = p.total_break_minutes || 0;
  if (p.break_start && p.status !== 'punch_in') {
    const live = Math.round((Date.now() - new Date(p.break_start)) / 60000);
    return durationLabel(total + Math.max(live, 0));
  }
  return durationLabel(total);
}
