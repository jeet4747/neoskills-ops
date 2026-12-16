import { useState, useEffect, useCallback } from 'react';
import {
  Plus, Calendar, Pencil, Trash2, X, ChevronLeft, ChevronRight,
  Search, ChevronDown, ChevronUp, Zap, Clock, GraduationCap, CheckCircle2, Undo2, Send, ExternalLink, MessageSquare, Mail,
} from 'lucide-react';
import { api } from '../services/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { Card, CardBody } from '../components/ui/Card';
import Badge from '../components/ui/Badge';
import Modal from '../components/ui/Modal';
import { istDate, istMonth } from '../utils/ist';

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const STATUSES = [
  { value: 'in_future', label: 'In Future', variant: 'pending' },
  { value: 'batch_started', label: 'Batch Started', variant: 'active' },
  { value: 'completed', label: 'Completed', variant: 'completed' },
  { value: 'canceled', label: 'Canceled', variant: 'rejected' },
];
const TIMING_SLOTS = [
  '6 AM', '7 AM', '8 AM', '9 AM', '10 AM', '11 AM',
  '12 PM', '1 PM', '2 PM', '3 PM', '4 PM', '5 PM',
  '6 PM', '7 PM', '8 PM', '9 PM', '10 PM',
  'Custom',
];

function getMonthLabel(m) {
  const [y, mo] = m.split('-');
  return `${MONTHS[parseInt(mo, 10) - 1]} ${y}`;
}
function currentMonth() {
  return istMonth();
}
function prevMonth(m) {
  const d = new Date(m + '-01');
  d.setMonth(d.getMonth() - 1);
  return istMonth(d);
}
function nextMonth(m) {
  const d = new Date(m + '-01');
  d.setMonth(d.getMonth() + 1);
  return istMonth(d);
}
function fmtDate(d) {
  if (!d) return '';
  const p = splitDate(d);
  if (!p) return '';
  return `${p.day} ${MONTHS[p.month]} ${p.year}`;
}
function splitDate(d) {
  if (!d) return null;
  const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return { year: parseInt(m[1], 10), month: parseInt(m[2], 10) - 1, day: parseInt(m[3], 10) };
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return null;
  return { year: dt.getFullYear(), month: dt.getMonth(), day: dt.getDate() };
}
function parseTimingToMinutes(t) {
  if (!t) return 999;
  const match = t.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i);
  if (!match) return 999;
  let h = parseInt(match[1], 10);
  const m = parseInt(match[2] || '0', 10);
  const ampm = match[3].toUpperCase();
  if (ampm === 'PM' && h !== 12) h += 12;
  if (ampm === 'AM' && h === 12) h = 0;
  return h * 60 + m;
}
function getStatusVariant(s) {
  return STATUSES.find((st) => st.value === s)?.variant || 'pending';
}

export default function TrainingCalendar() {
  const toast = useToast();
  const { readOnly } = useAuth();
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [month, setMonth] = useState(currentMonth());
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ session_date: '', course_name: '', timing: '', timingCustom: '', status: 'in_future', zoom_link: '', whatsapp_group_link: '' });
  const [saving, setSaving] = useState(false);
  const [viewSession, setViewSession] = useState(null);
  const [addSession, setAddSession] = useState(null);
  const [enrollSearch, setEnrollSearch] = useState('');
  const [allEnrollments, setAllEnrollments] = useState([]);
  const [sessionEnrollments, setSessionEnrollments] = useState([]);
  const [deleting, setDeleting] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [viewMode, setViewMode] = useState('planned');
  const [inviteSession, setInviteSession] = useState(null);
  const [inviteChannel, setInviteChannel] = useState('whatsapp');
  const [tntSession, setTntSession] = useState(null);
  const [tntRows, setTntRows] = useState([]);
  const [tntTeam, setTntTeam] = useState([]);
  const [tntSel, setTntSel] = useState('');
  const [tntNum, setTntNum] = useState('');
  const [tntLoading, setTntLoading] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const data = await api.calendar.list(month);
      setSessions(data);
    } catch (e) { toast.error('Failed to load calendar'); }
    finally { setLoading(false); }
  }, [month]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (statusFilter === 'in_future') setViewMode('planned');
    else if (statusFilter !== 'all') setViewMode('old');
  }, [statusFilter]);

  const sortedSessions = [...sessions]
    .filter((s) => statusFilter === 'all' || s.status === statusFilter)
    .sort((a, b) => {
      const r = (b.session_date || '').localeCompare(a.session_date || '');
      if (r !== 0) return r;
      return parseTimingToMinutes(a.timing) - parseTimingToMinutes(b.timing);
    });

  const plannedSessions = sortedSessions.filter((s) => s.status === 'in_future');
  const oldSessions = sortedSessions.filter((s) => s.status !== 'in_future');
  const plannedCount = plannedSessions.length;
  const oldCount = oldSessions.length;

  const totalCandidates = sessions.reduce((s, x) => s + (x.confirmed_count || 0), 0);
  const totalReceived = sessions.reduce((s, x) => s + (x.confirmed_enrollments || []).reduce((a, e) => a + (parseFloat(e.paid_amount) || 0), 0), 0);
  const totalPending = sessions.reduce((s, x) => s + (x.confirmed_enrollments || []).reduce((a, e) => a + (parseFloat(e.pending_amount) || 0), 0), 0);

  function openCreate() {
    setEditing(null);
    setForm({ session_date: istDate(), course_name: '', timing: '', timingCustom: '', status: 'in_future', zoom_link: '', whatsapp_group_link: '' });
    setShowForm(true);
  }
  function openEdit(s) {
    setEditing(s);
    const isCustom = s.timing && !TIMING_SLOTS.includes(s.timing);
    setForm({
      session_date: s.session_date ? s.session_date.slice(0, 10) : '',
      course_name: s.course_name || '',
      timing: isCustom ? 'Custom' : (s.timing || ''),
      timingCustom: isCustom ? s.timing : '',
      status: s.status || 'in_future',
      zoom_link: s.zoom_link || '',
      whatsapp_group_link: s.whatsapp_group_link || '',
    });
    setShowForm(true);
  }
  async function handleSave() {
    if (!form.session_date || !form.course_name.trim()) { toast.error('Date and course name required'); return; }
    try {
      setSaving(true);
      const timingVal = form.timing === 'Custom' ? form.timingCustom : form.timing;
      const payload = { ...form, timing: timingVal, batch_id: null };
      if (editing) await api.calendar.update(editing.id, payload);
      else await api.calendar.create(payload);
      toast.success(editing ? 'Session updated' : 'Session created');
      setShowForm(false);
      load();
    } catch (e) { toast.error(e.message); }
    finally { setSaving(false); }
  }
  async function handleDelete(s) {
    try {
      setDeleting(null);
      await api.calendar.remove(s.id);
      toast.success('Session deleted');
      load();
    } catch (e) { toast.error(e.message); }
  }
  async function markCompleted(s) {
    try {
      await api.calendar.update(s.id, { status: 'completed' });
      toast.success(`${s.course_name} marked completed`);
      load();
    } catch (e) { toast.error(e.message); }
  }
  async function reopenSession(s) {
    try {
      await api.calendar.update(s.id, { status: 'in_future' });
      toast.success('Session marked In Future');
      load();
    } catch (e) { toast.error(e.message); }
  }
  function waPhone(p) {
    let s = String(p || '').replace(/[^\d]/g, '');
    if (s.length === 10) s = '91' + s;
    return s;
  }
  function buildInviteMessage(s) {
    const lines = [
      `Hello, you are invited to the *${s.course_name}* batch.`,
      `Date: ${fmtDate(s.session_date)}` + (s.timing ? ` | Timing: ${s.timing}` : ''),
    ];
    if (s.zoom_link) lines.push(`Zoom join link: ${s.zoom_link}`);
    if (s.whatsapp_group_link) lines.push(`WhatsApp group: ${s.whatsapp_group_link}`);
    lines.push('Please join on time. Thank you - NeoSkill Learning Solutions');
    return lines.join('\n');
  }
  async function copyInvite(s) {
    try {
      await navigator.clipboard.writeText(buildInviteMessage(s));
      toast.success('Invite message copied');
    } catch (e) { toast.error('Could not copy message'); }
  }
  function openWhatsApp(phone, s) {
    const num = waPhone(phone);
    if (!num) return toast.error('No valid phone number');
    window.open(`https://wa.me/${num}?text=${encodeURIComponent(buildInviteMessage(s))}`, '_blank');
  }
  function sendEmail(ce, s) {
    const email = ce.student_email || '';
    if (!email) return toast.error('No email for this candidate');
    const subject = `Invite - ${s.course_name} batch on ${fmtDate(s.session_date)}`;
    const body = `Dear ${ce.student_name || ce.enrollment_name || 'Candidate'},\n\n${buildInviteMessage(s)}`;
    window.location.href = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }
  async function openTNT(s) {
    setTntSession(s);
    setTntLoading(true);
    setTntRows([]);
    setTntTeam([]);
    setTntSel('');
    setTntNum('');
    try {
      const team = await api.dashboard.team({ month });
      setTntTeam(team);
      setTntRows((s.nominations || []).map((n) => ({ user_id: n.user_id, name: n.user_name, count: n.tentative_count })));
    } catch (e) {
      toast.error('Could not load salespersons');
      setTntSession(null);
    } finally {
      setTntLoading(false);
    }
  }
  function addTNT() {
    if (!tntSel) return toast.error('Select a sales POC');
    const num = Number(tntNum);
    if (isNaN(num) || num < 0) return toast.error('Enter a valid number');
    const selName = tntTeam.find((t) => t.id === Number(tntSel))?.name || '';
    setTntRows((rows) => {
      const exists = rows.find((r) => r.user_id === Number(tntSel));
      if (exists) return rows.map((r) => r.user_id === Number(tntSel) ? { ...r, count: num } : r);
      if (num === 0) return rows;
      return [...rows, { user_id: Number(tntSel), name: selName, count: num }];
    });
    setTntSel('');
    setTntNum('');
  }
  function removeTNT(userId) {
    setTntRows((rows) => rows.filter((r) => r.user_id !== userId));
  }
  async function saveTNT() {
    try {
      setSaving(true);
      const entries = tntRows.map((r) => ({ user_id: r.user_id, tentative_count: Number(r.count) || 0 }));
      const cleared = tntTeam
        .filter((t) => !tntRows.some((r) => r.user_id === t.id))
        .map((t) => ({ user_id: t.id, tentative_count: 0 }));
      await api.calendar.saveNominations(tntSession.id, [...entries, ...cleared]);
      toast.success('TNT numbers saved');
      setTntSession(null);
      load();
    } catch (e) { toast.error(e.message); }
    finally { setSaving(false); }
  }
  function renderSessionCard(s) {
    const count = s.confirmed_count || 0;
    const st = getStatusVariant(s.status);
    const isOpen = viewSession === s.id;
    const received = (s.confirmed_enrollments || []).reduce((a, e) => a + (parseFloat(e.paid_amount) || 0), 0);
    const pending = (s.confirmed_enrollments || []).reduce((a, e) => a + (parseFloat(e.pending_amount) || 0), 0);
    const dp = splitDate(s.session_date);

    return (
      <Card key={s.id}>
        {/* Main Row */}
        <div className="px-5 py-4">
          <div className="flex items-center gap-4">
            {/* Date */}
            <div className="shrink-0 w-14 text-center">
              <p className="text-xl font-bold text-gray-900 leading-tight">{dp?.day}</p>
              <p className="text-[10px] text-gray-400 font-medium uppercase">{dp ? MONTHS[dp.month] : ''}</p>
              <p className="text-[9px] text-gray-300">{dp?.year}</p>
            </div>

            <div className="w-px h-12 bg-gray-100 shrink-0" />

            {/* Info */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-3 flex-wrap">
                <p className="text-sm font-semibold text-gray-900 truncate">{s.course_name}</p>
                {received > 0 && (
                  <span className="text-sm font-bold text-emerald-600">₹{received.toLocaleString('en-IN')}</span>
                )}
                {pending > 0 && (
                  <span className="text-sm font-bold text-amber-600">₹{pending.toLocaleString('en-IN')}</span>
                )}
              </div>
              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                {s.batch_name && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-gray-500">
                    <GraduationCap size={10} /> {s.batch_name}
                  </span>
                )}
                {s.timing && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-gray-400">
                    <Clock size={10} /> {s.timing}
                  </span>
                )}
              </div>
            </div>

            {/* TNT */}
            {!readOnly ? (
              <button onClick={() => openTNT(s)} title="Add tentative numbers per salesperson"
                className="flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-purple-600 bg-purple-50 hover:bg-purple-100 rounded-lg transition-colors shrink-0">
                TNT ({s.total_tentative || 0})
              </button>
            ) : (
              <span className="flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-purple-600 bg-purple-50 rounded-lg shrink-0">TNT ({s.total_tentative || 0})</span>
            )}

            {/* Status */}
            <div className="shrink-0">
              <Badge status={st} className="text-[10px]">{STATUSES.find((x) => x.value === s.status)?.label}</Badge>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button onClick={() => setViewSession(isOpen ? null : s.id)}
                className="flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors">
                View ({count})
              </button>
              {!readOnly && (
                <button onClick={() => openAddCandidate(s)}
                  className="flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-primary-600 bg-primary-50 hover:bg-primary-100 rounded-lg transition-colors">
                  <Plus size={12} /> Add
                </button>
              )}
              {!readOnly && s.status === 'batch_started' && (
                <button onClick={() => markCompleted(s)} title="Mark Completed"
                  className="p-1.5 text-gray-300 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors">
                  <CheckCircle2 size={14} />
                </button>
              )}
              {!readOnly && s.status === 'completed' && (
                <button onClick={() => reopenSession(s)} title="Reopen"
                  className="p-1.5 text-gray-300 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors">
                  <Undo2 size={14} />
                </button>
              )}
              {!readOnly && (
                <button onClick={() => { setInviteSession(s); setInviteChannel('whatsapp'); }} title="Send invite link"
                  className="p-1.5 text-gray-300 hover:text-green-600 hover:bg-green-50 rounded-lg transition-colors">
                  <Send size={14} />
                </button>
              )}
              {!readOnly && (
                <button onClick={() => openEdit(s)} className="p-1.5 text-gray-300 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-colors">
                  <Pencil size={14} />
                </button>
              )}
              {!readOnly && (
                <button onClick={() => setDeleting(s)} className="p-1.5 text-gray-300 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors">
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Expanded: Candidate List */}
        {isOpen && (
          <div className="border-t border-gray-100 px-5 py-4 bg-gray-50/50">
            {(s.confirmed_enrollments || []).length > 0 ? (
              <div className="space-y-2">
                {(s.confirmed_enrollments || []).map((ce, idx) => (
                  <div key={idx} className="flex items-center gap-3 py-2 px-3 bg-white rounded-xl border border-gray-100">
                    <span className="w-6 h-6 bg-gray-100 text-gray-600 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0">
                      {idx + 1}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-medium text-gray-900 truncate">{ce.student_name || ce.enrollment_name}</p>
                      <div className="flex items-center gap-2 text-[10px] text-gray-400 mt-0.5">
                        {ce.poc_name && <span>POC: {ce.poc_name}</span>}
                        {(ce.student_email || ce.student_phone) && <span className={ce.student_email ? 'truncate max-w-[170px]' : ''}>{ce.student_email || ce.student_phone}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {ce.paid_amount > 0 && (
                        <span className="text-[10px] font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded">₹{parseFloat(ce.paid_amount).toLocaleString('en-IN')} paid</span>
                      )}
                      {ce.pending_amount > 0 && (
                        <span className="text-[10px] font-semibold text-amber-600 bg-amber-50 px-2 py-0.5 rounded">₹{parseFloat(ce.pending_amount).toLocaleString('en-IN')} due</span>
                      )}
                      {!readOnly && (
                        <button onClick={() => handleRemoveCandidate(s, ce)} title="Remove candidate"
                          className="p-1.5 text-gray-300 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors">
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-gray-400 py-4 text-center">No candidates added yet</p>
            )}
          </div>
        )}
      </Card>
    );
  }
  async function openAddCandidate(session) {
    setAddSession(session);
    setEnrollSearch('');
    setSessionEnrollments(session.confirmed_enrollments || []);
    try {
      const enrollments = await api.calendar.myEnrollments();
      setAllEnrollments(enrollments);
    } catch (e) { /* ignore */ }
  }
  async function addEnrollment(enrollmentId) {
    try {
      await api.calendar.addEnrollment(addSession.id, enrollmentId);
      const sess = await api.calendar.list(month);
      const s = sess.find((x) => x.id === addSession.id);
      setSessionEnrollments(s?.confirmed_enrollments || []);
      load();
    } catch (e) { toast.error(e.message); }
  }
  async function removeEnrollment(enrollmentId) {
    try {
      await api.calendar.removeEnrollment(addSession.id, enrollmentId);
      const sess = await api.calendar.list(month);
      const s = sess.find((x) => x.id === addSession.id);
      setSessionEnrollments(s?.confirmed_enrollments || []);
      load();
    } catch (e) { toast.error(e.message); }
  }
  async function handleRemoveCandidate(session, ce) {
    if (!window.confirm(`Remove ${ce.student_name || ce.enrollment_name} from this session?`)) return;
    try {
      await api.calendar.removeEnrollment(session.id, ce.enrollment_id);
      toast.success('Candidate removed');
      load();
    } catch (e) { toast.error(e.message); }
  }
  const filteredEnrollments = allEnrollments.filter((e) => {
    const addedIds = sessionEnrollments.map((se) => se.enrollment_id);
    if (addedIds.includes(e.id)) return false;
    if (!enrollSearch) return true;
    const q = enrollSearch.toLowerCase();
    return e.course_name?.toLowerCase().includes(q) || e.student_name?.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Training Calendar</h1>
          <p className="text-sm text-gray-500 mt-0.5">Plan sessions, manage batches, track candidates</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}
              className="appearance-none bg-white border border-gray-200 rounded-xl px-3 py-2 pr-8 text-sm font-medium text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-primary-200 cursor-pointer">
              <option value="all">All Status</option>
              {STATUSES.map((st) => (
                <option key={st.value} value={st.value}>{st.label}</option>
              ))}
            </select>
            <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          </div>
          {!readOnly && (
            <button onClick={openCreate} className="btn-primary flex items-center gap-2 shadow-sm">
              <Plus size={16} /> New Session
            </button>
          )}
        </div>
      </div>

      {/* Month Nav + Stats */}
      <Card>
        <CardBody className="py-4">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-primary-50 rounded-xl">
                <Calendar size={20} className="text-primary-600" />
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => setMonth(prevMonth(month))} className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors">
                  <ChevronLeft size={18} className="text-gray-500" />
                </button>
                <span className="text-lg font-bold text-gray-900 min-w-[120px] text-center">{getMonthLabel(month)}</span>
                <button onClick={() => setMonth(nextMonth(month))} className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors">
                  <ChevronRight size={18} className="text-gray-500" />
                </button>
                {month !== currentMonth() && (
                  <button onClick={() => setMonth(currentMonth())} className="text-xs text-primary-600 font-medium hover:underline ml-1">Today</button>
                )}
              </div>
            </div>
            <div className="flex items-center gap-5">
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-400">Sessions</span>
                <span className="text-sm font-bold text-gray-900">{sessions.length}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-400">Candidates</span>
                <span className="text-sm font-bold text-blue-600">{totalCandidates}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-400">Received</span>
                <span className="text-sm font-bold text-emerald-600">₹{totalReceived.toLocaleString('en-IN')}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-400">Pending</span>
                <span className="text-sm font-bold text-amber-600">₹{totalPending.toLocaleString('en-IN')}</span>
              </div>
            </div>
          </div>
        </CardBody>
      </Card>

      {loading ? (
        <div className="space-y-3">
          {[1,2,3,4].map((i) => <div key={i} className="h-14 skeleton w-full rounded-xl" />)}
        </div>
      ) : sortedSessions.length === 0 ? (
        <Card>
          <CardBody className="py-16 text-center">
            <div className="w-14 h-14 bg-gray-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <Calendar size={24} className="text-gray-300" />
            </div>
            <p className="text-gray-500 text-sm mb-1">
              {statusFilter === 'all' ? `No sessions planned for ${getMonthLabel(month)}` : `No ${STATUSES.find((x) => x.value === statusFilter)?.label} sessions in ${getMonthLabel(month)}`}
            </p>
            <p className="text-gray-400 text-xs mb-4">{readOnly ? 'No sessions found' : 'Create a session to start tracking'}</p>
            {!readOnly && <button onClick={openCreate} className="btn-primary text-sm">Create Session</button>}
          </CardBody>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* Section toggle buttons */}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setViewMode('planned')}
              className={`flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-semibold transition-colors ${
                viewMode === 'planned'
                  ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                  : 'bg-white text-gray-500 border border-gray-200 hover:bg-gray-50'
              }`}>
              <span className="w-2 h-2 rounded-full bg-indigo-500" />
              Planned Batches
              <span className="text-xs font-medium text-gray-400">({plannedCount})</span>
            </button>
            <button type="button" onClick={() => setViewMode('old')}
              className={`flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-semibold transition-colors ${
                viewMode === 'old'
                  ? 'bg-amber-50 text-amber-700 border border-amber-200'
                  : 'bg-white text-gray-500 border border-gray-200 hover:bg-gray-50'
              }`}>
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              Old Batches
              <span className="text-xs font-medium text-gray-400">({oldCount})</span>
            </button>
          </div>

          {viewMode === 'planned' ? (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <span className="w-2 h-2 rounded-full bg-indigo-500" />
                <h2 className="text-sm font-bold text-gray-900 uppercase tracking-wide">Planned Batches</h2>
                <span className="text-xs font-medium text-gray-400">({plannedSessions.length})</span>
              </div>
              {plannedSessions.length === 0 ? (
                <Card>
                  <CardBody className="py-8 text-center">
                    <p className="text-sm text-gray-400">No planned batches.</p>
                  </CardBody>
                </Card>
              ) : (
                <div className="space-y-3">{plannedSessions.map(renderSessionCard)}</div>
              )}
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                <h2 className="text-sm font-bold text-gray-900 uppercase tracking-wide">Old Batches</h2>
                <span className="text-xs font-medium text-gray-400">({oldSessions.length})</span>
              </div>
              {oldSessions.length === 0 ? (
                <Card>
                  <CardBody className="py-8 text-center">
                    <p className="text-sm text-gray-400">No old batches yet. Batches move here automatically once they start.</p>
                  </CardBody>
                </Card>
              ) : (
                <div className="space-y-3">{oldSessions.map(renderSessionCard)}</div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Add Candidate Modal */}
      <Modal open={!!addSession} onClose={() => setAddSession(null)}
        title={addSession ? `Add Candidate — ${addSession.course_name}` : 'Add Candidate'} size="sm">
        {addSession && (
          <div className="space-y-4">
            <p className="text-xs text-gray-400 text-center">{fmtDate(addSession.session_date)} {addSession.timing ? `· ${addSession.timing}` : ''}</p>

            {/* Currently Added */}
            {sessionEnrollments.length > 0 && (
              <div>
                <p className="text-[10px] uppercase font-semibold text-blue-600 mb-2 tracking-wider">In Batch ({sessionEnrollments.length})</p>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {sessionEnrollments.map((se) => (
                    <div key={se.enrollment_id} className="flex items-center justify-between p-2.5 bg-blue-50 rounded-xl">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-gray-900 truncate">{se.student_name || se.enrollment_name}</p>
                        <div className="flex items-center gap-2 text-[10px] text-gray-400">
                          {se.poc_name && <span>POC: {se.poc_name}</span>}
                          {(se.student_email || se.student_phone) && <span className={se.student_email ? 'truncate max-w-[170px]' : ''}>{se.student_email || se.student_phone}</span>}
                        </div>
                      </div>
                      <button onClick={() => removeEnrollment(se.enrollment_id)}
                        className="p-1 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg shrink-0 transition-colors">
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Search + Available */}
            <div>
              <p className="text-[10px] uppercase font-semibold text-gray-400 mb-2 tracking-wider">
                {sessionEnrollments.length > 0 ? 'Add More' : 'Select Candidates'}
              </p>
              <div className="relative mb-2">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input value={enrollSearch} onChange={(e) => setEnrollSearch(e.target.value)}
                  placeholder="Search by student name or course..."
                  className="input-field pl-8 text-sm" />
              </div>
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {filteredEnrollments.length === 0 ? (
                  <p className="text-xs text-gray-400 py-4 text-center">
                    {allEnrollments.length === 0 ? 'No active enrollments found' : 'No matching enrollments'}
                  </p>
                ) : (
                  filteredEnrollments.map((e) => (
                    <button key={e.id} onClick={() => addEnrollment(e.id)}
                      className="w-full flex items-center justify-between p-2.5 bg-gray-50 hover:bg-blue-50 rounded-xl transition-colors text-left">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-gray-900 truncate">{e.student_name || 'Unknown'}</p>
                        <div className="flex items-center gap-2 text-[10px] text-gray-400">
                          <span>{e.course_name}</span>
                          {e.poc_name && <span>· POC: {e.poc_name}</span>}
                        </div>
                      </div>
                      <Plus size={14} className="text-blue-500 shrink-0" />
                    </button>
                  ))
                )}
              </div>
            </div>

            <button onClick={() => setAddSession(null)} className="btn-primary w-full">Done</button>
          </div>
        )}
      </Modal>

      {/* Create/Edit Session */}
      <Modal open={showForm} onClose={() => setShowForm(false)} title={editing ? 'Edit Session' : 'New Session'} size="sm">
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Date *</label>
            <input type="date" value={form.session_date} onChange={(e) => setForm({ ...form, session_date: e.target.value })} className="input-field" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Course / Module *</label>
            <input value={form.course_name} onChange={(e) => setForm({ ...form, course_name: e.target.value })}
              placeholder="e.g. AWS EVENING BATCH" className="input-field" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Timing</label>
            <select value={form.timing} onChange={(e) => setForm({ ...form, timing: e.target.value })} className="input-field">
              <option value="">Select timing</option>
              {TIMING_SLOTS.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            {form.timing === 'Custom' && (
              <input value={form.timingCustom} onChange={(e) => setForm({ ...form, timingCustom: e.target.value })}
                placeholder="e.g. 4PM TO 7.30PM" className="input-field mt-2" />
            )}
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Zoom invite link</label>
            <input value={form.zoom_link} onChange={(e) => setForm({ ...form, zoom_link: e.target.value })}
              placeholder="https://us06web.zoom.us/j/..." className="input-field" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">WhatsApp group link</label>
            <input value={form.whatsapp_group_link} onChange={(e) => setForm({ ...form, whatsapp_group_link: e.target.value })}
              placeholder="https://chat.whatsapp.com/..." className="input-field" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Status</label>
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}
              className="input-field">
              <option value="in_future">In Future</option>
              <option value="batch_started">Batch Started</option>
              <option value="completed">Completed</option>
              <option value="canceled">Canceled</option>
            </select>
            <p className="text-xs text-gray-400 mt-1">Dates update status automatically — a session with pending payments can't be marked Completed.</p>
          </div>
          <div className="flex gap-2 pt-2">
            <button onClick={() => setShowForm(false)} className="btn-secondary flex-1">Cancel</button>
            <button onClick={handleSave} disabled={saving} className="btn-primary flex-1">{saving ? 'Saving...' : editing ? 'Update' : 'Create'}</button>
          </div>
        </div>
      </Modal>

      {/* Send Invite */}
      <Modal open={!!inviteSession} onClose={() => setInviteSession(null)} title={inviteSession ? `Invite - ${inviteSession.course_name}` : ''}>
        {inviteSession && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs text-gray-500">
              <Calendar size={13} className="text-primary-600" />
              {fmtDate(inviteSession.session_date)}{inviteSession.timing ? ` at ${inviteSession.timing}` : ''}
              <span className="ml-auto"><Badge status={getStatusVariant(inviteSession.status)}>{STATUSES.find((x) => x.value === inviteSession.status)?.label}</Badge></span>
            </div>

            {(!inviteSession.zoom_link && !inviteSession.whatsapp_group_link) && (
              <div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-700">
                <Zap size={14} className="shrink-0 mt-0.5" />
                <span>No Zoom or WhatsApp group link set yet. Open the pencil (Edit) for this batch and add them.</span>
              </div>
            )}

            {inviteSession.zoom_link && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider w-32 shrink-0">Zoom</span>
                <a href={inviteSession.zoom_link} target="_blank" rel="noreferrer"
                  className="flex-1 min-w-0 text-xs text-primary-600 underline truncate">{inviteSession.zoom_link}</a>
                <a href={inviteSession.zoom_link} target="_blank" rel="noreferrer" className="p-1.5 text-gray-400 hover:text-primary-600 rounded-lg" title="Open link">
                  <ExternalLink size={14} />
                </a>
              </div>
            )}
            {inviteSession.whatsapp_group_link && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider w-32 shrink-0">WhatsApp</span>
                <a href={inviteSession.whatsapp_group_link} target="_blank" rel="noreferrer"
                  className="flex-1 min-w-0 text-xs text-emerald-600 underline truncate">{inviteSession.whatsapp_group_link}</a>
                <a href={inviteSession.whatsapp_group_link} target="_blank" rel="noreferrer" className="p-1.5 text-gray-400 hover:text-emerald-600 rounded-lg" title="Open group">
                  <MessageSquare size={14} />
                </a>
              </div>
            )}

            <div className="p-3 bg-gray-50 rounded-xl text-xs text-gray-600 whitespace-pre-wrap font-mono leading-relaxed">
              {buildInviteMessage(inviteSession)}
            </div>

            <button onClick={() => copyInvite(inviteSession)} className="btn-secondary w-full text-sm">Copy Invite Message</button>

            <div>
              <div className="flex items-center gap-2 mb-2">
                <button onClick={() => setInviteChannel('whatsapp')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${inviteChannel === 'whatsapp' ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                  <MessageSquare size={13} /> WhatsApp
                </button>
                <button onClick={() => setInviteChannel('email')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${inviteChannel === 'email' ? 'bg-primary-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                  <Mail size={13} /> Email
                </button>
              </div>

              {inviteChannel === 'whatsapp' && (
                (inviteSession.confirmed_enrollments || []).filter((ce) => ce.student_phone).length > 0 ? (
                  <div>
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Send to candidates on WhatsApp</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                      {(inviteSession.confirmed_enrollments || []).filter((ce) => ce.student_phone).map((ce, idx) => (
                        <button key={idx} onClick={() => openWhatsApp(ce.student_phone, inviteSession)}
                          className="flex items-center justify-between gap-2 p-2.5 bg-emerald-50 hover:bg-emerald-100 rounded-xl transition-colors text-left">
                          <span className="min-w-0">
                            <span className="block text-xs font-semibold text-emerald-800 truncate">{ce.student_name || ce.enrollment_name}</span>
                            <span className="block text-[10px] text-emerald-600">{ce.student_phone}</span>
                          </span>
                          <MessageSquare size={14} className="text-emerald-600 shrink-0" />
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-gray-400 mt-2">Each button opens WhatsApp with the invite message prefilled for that candidate.</p>
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 text-center py-1">No candidates with phone numbers in this batch yet.</p>
                )
              )}

              {inviteChannel === 'email' && (
                (inviteSession.confirmed_enrollments || []).filter((ce) => ce.student_email).length > 0 ? (
                  <div>
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Send to candidates by email</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                      {(inviteSession.confirmed_enrollments || []).filter((ce) => ce.student_email).map((ce, idx) => (
                        <button key={idx} onClick={() => sendEmail(ce, inviteSession)}
                          className="flex items-center justify-between gap-2 p-2.5 bg-primary-50 hover:bg-primary-100 rounded-xl transition-colors text-left">
                          <span className="min-w-0">
                            <span className="block text-xs font-semibold text-primary-800 truncate">{ce.student_name || ce.enrollment_name}</span>
                            <span className="block text-[10px] text-primary-600 truncate">{ce.student_email}</span>
                          </span>
                          <Mail size={14} className="text-primary-600 shrink-0" />
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-gray-400 mt-2">Each button opens your email app with the invite prefilled for that candidate.</p>
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 text-center py-1">No candidate emails in this batch yet.</p>
                )
              )}
            </div>

            <button onClick={() => setInviteSession(null)} className="btn-primary w-full">Done</button>
          </div>
        )}
      </Modal>

      {/* TNT Numbers */}
      <Modal open={!!tntSession} onClose={() => setTntSession(null)} title={tntSession ? `TNT - ${tntSession.course_name}` : ''} size="md">
        {tntSession && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-gray-500">
                <span className="font-semibold text-gray-700">{fmtDate(tntSession.session_date)}</span>
                {tntSession.timing ? ` at ${tntSession.timing}` : ''}
                {tntSession.batch_name ? ` · ${tntSession.batch_name}` : ''}
              </p>
              <span className="text-xs font-bold text-purple-600 bg-purple-50 px-2 py-1 rounded-lg">
                Total: {tntRows.reduce((s, r) => s + (Number(r.count) || 0), 0)}
              </span>
            </div>

            {tntLoading ? (
              <p className="text-xs text-gray-400 text-center py-8">Loading salespersons...</p>
            ) : (
              <>
                {tntRows.length > 0 ? (
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    <div className="flex items-center justify-between px-1 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                      <span>Sales POC</span>
                      <span>Number</span>
                    </div>
                    {tntRows.map((r) => (
                      <div key={r.user_id} className="flex items-center gap-3 p-2.5 bg-gray-50 rounded-xl border border-gray-100">
                        <span className="w-6 h-6 bg-purple-100 text-purple-700 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0">
                          {r.name.charAt(0)}
                        </span>
                        <span className="flex-1 min-w-0 text-[13px] font-medium text-gray-900 truncate">{r.name}</span>
                        <input
                          type="number" min="0" value={r.count}
                          onChange={(e) => setTntRows((rows) => rows.map((x) => x.user_id === r.user_id ? { ...x, count: e.target.value } : x))}
                          className="w-16 text-center border border-gray-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-300"
                        />
                        <button onClick={() => removeTNT(r.user_id)} title="Remove" className="p-1.5 text-gray-300 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors">
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 text-center py-6">No numbers added yet.</p>
                )}

                <div className="flex items-end gap-2">
                  <div className="flex-1 min-w-0">
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Sales POC</label>
                    <select value={tntSel} onChange={(e) => setTntSel(e.target.value)} className="input-field">
                      <option value="">Select sales POC</option>
                      {tntTeam.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="w-24">
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Number</label>
                    <input type="number" min="0" value={tntNum} onChange={(e) => setTntNum(e.target.value)} className="input-field text-center" placeholder="0" />
                  </div>
                  <button onClick={addTNT} className="px-4 py-2.5 text-sm font-semibold text-white bg-purple-600 hover:bg-purple-700 rounded-lg transition-colors">Add</button>
                </div>
              </>
            )}

            <div className="flex gap-2">
              <button onClick={() => setTntSession(null)} className="btn-secondary flex-1">Cancel</button>
              <button onClick={saveTNT} disabled={tntLoading || saving} className="btn-primary flex-1">{saving ? 'Saving...' : 'Save Numbers'}</button>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Confirm */}
      <Modal open={!!deleting} onClose={() => setDeleting(null)} title="Delete Session" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Delete <strong>{deleting?.course_name}</strong> on {fmtDate(deleting?.session_date)}?
          </p>
          <div className="flex gap-2">
            <button onClick={() => setDeleting(null)} className="btn-secondary flex-1">Cancel</button>
            <button onClick={() => handleDelete(deleting)} className="btn-danger flex-1">Delete</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
