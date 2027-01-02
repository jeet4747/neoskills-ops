import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, ClipboardList, MapPin, Plus, Search, X, UserRound, Clock3, AlertTriangle, Sparkles, ChevronDown, ChevronUp } from 'lucide-react';
import { api } from '../services/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { Card, CardBody } from '../components/ui/Card';
import Modal from '../components/ui/Modal';

const blankForm = () => ({ candidate_name: '', exam_module: '', exam_date: '', time_hour: '09', time_minute: '00', time_period: 'AM', poc_name: '', poc_user_id: '', exam_location: 'Home' });

function parseTimeForForm(time) {
  const [rawHour = '9', minute = '00'] = String(time || '09:00').split(':');
  const hour24 = Number(rawHour);
  const hour12 = hour24 % 12 || 12;
  return { time_hour: String(hour12).padStart(2, '0'), time_minute: minute.slice(0, 2), time_period: hour24 >= 12 ? 'PM' : 'AM' };
}

function timeForApi(form) {
  const hour = Number(form.time_hour) % 12 + (form.time_period === 'PM' ? 12 : 0);
  return `${String(hour).padStart(2, '0')}:${form.time_minute}`;
}

function displayDate(date) {
  if (!date) return '—';
  return new Date(`${String(date).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function displayTime(time) {
  if (!time) return '—';
  const [hour, minute] = String(time).slice(0, 5).split(':');
  return new Date(2000, 0, 1, Number(hour), Number(minute)).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

function isToday(date) {
  const examDay = String(date || '').slice(0, 10);
  const localToday = new Date();
  const today = `${localToday.getFullYear()}-${String(localToday.getMonth() + 1).padStart(2, '0')}-${String(localToday.getDate()).padStart(2, '0')}`;
  return examDay === today;
}

function daysUntil(date) {
  const target = new Date(`${String(date || '').slice(0, 10)}T00:00:00`);
  const current = new Date();
  current.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - current.getTime()) / 86_400_000);
}

function ExamDetailsCard({ exam, viewMode, onEdit, onDelete, canManage }) {
  const date = new Date(`${String(exam.exam_date).slice(0, 10)}T00:00:00`);
  const today = isToday(exam.exam_date);
  const remainingDays = daysUntil(exam.exam_date);
  const timingLabel = today ? 'Today' : remainingDays === 1 ? 'Tomorrow' : remainingDays > 1 ? `In ${remainingDays} days` : '';
  const tone = today ? 'today' : viewMode === 'old' ? 'old' : 'planned';
  const tones = {
    today: {
      card: 'border-orange-200 bg-gradient-to-r from-orange-50 via-white to-rose-50 shadow-[0_8px_22px_rgba(194,83,37,0.13)] hover:shadow-[0_12px_28px_rgba(194,83,37,0.19)]',
      date: 'bg-gradient-to-br from-orange-700 to-rose-700 text-white shadow-md shadow-orange-200',
      name: 'text-gray-900', detail: 'text-orange-800', pill: 'border-orange-200 bg-white/90 text-orange-800', icon: 'text-orange-700',
      accent: 'bg-orange-100/70', badge: 'border-orange-300 bg-orange-700 text-white',
    },
    planned: {
      card: 'border-blue-200 bg-gradient-to-r from-blue-50 via-white to-indigo-50 shadow-[0_7px_20px_rgba(71,99,153,0.12)] hover:shadow-[0_11px_26px_rgba(71,99,153,0.18)]',
      date: 'bg-gradient-to-br from-slate-600 to-blue-800 text-white shadow-md shadow-blue-200',
      name: 'text-gray-900', detail: 'text-blue-800', pill: 'border-blue-100 bg-white/90 text-blue-800', icon: 'text-blue-700',
      accent: 'bg-blue-100/60', badge: 'border-blue-200 bg-slate-600 text-white',
    },
    old: {
      card: 'border-violet-200 bg-gradient-to-r from-violet-50 via-white to-fuchsia-50 shadow-[0_6px_18px_rgba(112,82,160,0.10)] hover:shadow-[0_10px_24px_rgba(112,82,160,0.16)]',
      date: 'bg-gradient-to-br from-violet-600 to-indigo-800 text-white shadow-md shadow-violet-200',
      name: 'text-gray-900', detail: 'text-violet-800', pill: 'border-violet-100 bg-white/90 text-violet-800', icon: 'text-violet-700',
      accent: 'bg-violet-100/60', badge: 'border-violet-200 bg-violet-700 text-white',
    },
  }[tone];

  const details = [
    { label: 'Time', value: displayTime(exam.exam_time), Icon: Clock3 },
    { label: 'POC', value: exam.poc_name, Icon: UserRound },
    { label: 'Location', value: exam.exam_location, Icon: MapPin },
  ];

  return (
    <article className={`group relative isolate overflow-hidden rounded-2xl border p-2.5 transition-all duration-300 hover:-translate-y-0.5 sm:p-3 ${tones.card}`}>
      <span aria-hidden="true" className={`pointer-events-none absolute -right-5 -top-10 h-24 w-24 rounded-full ${tones.accent}`} />
      <span aria-hidden="true" className={`pointer-events-none absolute bottom-[-44px] right-[29%] h-24 w-24 rounded-full ${tones.accent}`} />
      <div className="relative flex flex-col gap-3 sm:flex-row sm:items-stretch sm:gap-4">
        <div className="flex shrink-0 items-center gap-3 border-b border-dashed border-current/20 pb-2 sm:w-[96px] sm:flex-col sm:justify-center sm:gap-0 sm:border-b-0 sm:border-r sm:pb-0 sm:pr-3">
          <div className={`flex h-[72px] w-[76px] shrink-0 flex-col items-center justify-center rounded-xl ${tones.date}`}>
            <span className="text-[30px] font-extrabold leading-none">{date.getDate()}</span>
            <span className="mt-1 text-[10px] font-bold tracking-wide">{date.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</span>
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-3 lg:flex-row lg:items-center lg:gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className={`max-w-full truncate text-base font-bold sm:text-[17px] ${tones.name}`}>{exam.candidate_name}</h4>
              {timingLabel && <span className={`inline-flex animate-pulse items-center gap-1 rounded-full border px-2.5 py-1 text-[9px] font-extrabold tracking-wide ${tones.badge}`}>
                {today && <span className="relative flex h-1.5 w-1.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-80" /><span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-white" /></span>}
                {timingLabel}
              </span>}
            </div>
            <p className={`mt-1 line-clamp-2 text-xs font-semibold sm:text-[13px] ${tones.detail}`}>{exam.exam_module}</p>
          </div>
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2 lg:w-[330px] lg:shrink-0">
            {details.map(({ label, value, Icon }) => <div key={label} className="min-w-0">
              <span className="mb-1 flex items-center gap-1 pl-1 text-[11px] font-semibold text-gray-600"><Icon size={12} className={tones.icon} />{label}</span>
              <span className={`block rounded-lg border px-2 py-2 text-center text-xs font-semibold leading-snug sm:text-[13px] ${tones.pill} ${label === 'POC' ? 'whitespace-normal break-words' : 'truncate'}`} title={value}>{value}</span>
            </div>)}
          </div>
          {canManage && <div className="flex shrink-0 items-center justify-end gap-1 border-t border-gray-200/60 pt-2 sm:border-l sm:border-t-0 sm:pl-2 sm:pt-0 lg:flex-col lg:items-stretch">
            <button type="button" onClick={() => onEdit(exam)} className="rounded-lg border border-current/25 bg-white/60 px-3 py-1.5 text-[11px] font-semibold text-gray-700 transition hover:bg-white" aria-label={`Edit exam for ${exam.candidate_name}`}>Edit</button>
            <button type="button" onClick={() => onDelete(exam)} className="rounded-lg border border-current/25 bg-white/60 px-3 py-1.5 text-[11px] font-semibold text-gray-700 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700" aria-label={`Delete exam for ${exam.candidate_name}`}>Delete</button>
          </div>}
        </div>
      </div>
    </article>
  );
}

export default function ExamTracker() {
  const toast = useToast();
  const { user } = useAuth();
  const canManage = ['admin', 'manager', 'tech_support'].includes(user?.role);
  const [exams, setExams] = useState([]);
  const [pocs, setPocs] = useState([]);
  const [pocsLoading, setPocsLoading] = useState(true);
  const [pocDropdownOpen, setPocDropdownOpen] = useState(false);
  const [approvalCandidates, setApprovalCandidates] = useState([]);
  const [approvalsLoading, setApprovalsLoading] = useState(false);
  const [candidateDropdownOpen, setCandidateDropdownOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [viewMode, setViewMode] = useState('planned');
  const [todayExpanded, setTodayExpanded] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [form, setForm] = useState(blankForm);
  const [filters, setFilters] = useState({ search: '', module: '', date: '', location: '' });

  const load = useCallback(async () => {
    try { setExams(await api.exams.list()); }
    catch { toast.error('Failed to load exam details'); }
    finally { setLoading(false); }
  }, [toast]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!canManage) { setPocsLoading(false); return; }
    api.exams.pocs().then(setPocs).catch(() => toast.error('Failed to load POC accounts')).finally(() => setPocsLoading(false));
  }, [canManage, toast]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const modules = useMemo(() => [...new Set(exams.map((exam) => exam.exam_module).filter(Boolean))].sort(), [exams]);
  const filtered = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return exams.filter((exam) => {
      if (q && ![exam.candidate_name, exam.poc_name, exam.exam_module, exam.exam_location, displayDate(exam.exam_date), displayTime(exam.exam_time), String(exam.exam_date || '').slice(0, 10), String(exam.exam_time || '').slice(0, 5)].some((value) => String(value || '').toLowerCase().includes(q))) return false;
      if (filters.module && exam.exam_module !== filters.module) return false;
      if (filters.date && String(exam.exam_date).slice(0, 10) !== filters.date) return false;
      if (filters.location && exam.exam_location !== filters.location) return false;
      return true;
    });
  }, [exams, filters]);

  const getExamTimestamp = (exam) => new Date(`${String(exam.exam_date).slice(0, 10)}T${String(exam.exam_time).slice(0, 5)}:00`).getTime();
  const plannedExams = filtered.filter((exam) => getExamTimestamp(exam) >= now).sort((a, b) => getExamTimestamp(a) - getExamTimestamp(b));
  const oldExams = filtered.filter((exam) => getExamTimestamp(exam) < now).sort((a, b) => getExamTimestamp(b) - getExamTimestamp(a));
  const todayCount = filtered.filter((exam) => isToday(exam.exam_date)).length;
  const visibleExams = viewMode === 'planned' ? plannedExams : oldExams;

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        const updated = await api.exams.update(editing.id, { ...form, exam_time: timeForApi(form) });
        setExams((current) => current.map((exam) => exam.id === updated.id ? updated : exam));
        toast.success('Exam details updated');
      } else {
        const created = await api.exams.create({ ...form, exam_time: timeForApi(form) });
        setExams((current) => [created, ...current]);
        toast.success('Exam details saved');
      }
      setForm(blankForm());
      setShowForm(false);
      setEditing(null);
    } catch (error) { toast.error(error.message || 'Failed to save exam details'); }
    finally { setSaving(false); }
  }

  function openCreate() {
    setEditing(null);
    setForm(blankForm());
    setPocDropdownOpen(false);
    setCandidateDropdownOpen(false);
    setShowForm(true);
    loadApprovalCandidates();
  }

  async function loadApprovalCandidates() {
    setApprovalsLoading(true);
    try {
      const rows = await api.approvals.candidates();
      const unique = new Map();
      rows.forEach((row) => {
        if (row.enrollment_id && !unique.has(row.enrollment_id)) unique.set(row.enrollment_id, row);
      });
      setApprovalCandidates([...unique.values()]);
    } catch (error) {
      toast.error(error.message || 'Failed to load candidates from Approvals');
    } finally { setApprovalsLoading(false); }
  }

  function selectApprovalCandidate(candidate) {
    const matchedPoc = pocs.find((poc) => poc.id === candidate.sales_user_id)
      || pocs.find((poc) => poc.name.toLowerCase() === String(candidate.salesperson_name || '').trim().toLowerCase());
    setForm((current) => ({
      ...current,
      candidate_name: candidate.student_name || '',
      exam_module: candidate.course_name || '',
      poc_name: matchedPoc?.name || candidate.salesperson_name || '',
      poc_user_id: matchedPoc?.id || (pocsLoading ? candidate.sales_user_id || '' : ''),
    }));
    setCandidateDropdownOpen(false);
  }

  function openEdit(exam) {
    setEditing(exam);
    setForm({
      candidate_name: exam.candidate_name || '',
      exam_module: exam.exam_module || '',
      exam_date: String(exam.exam_date || '').slice(0, 10),
      ...parseTimeForForm(exam.exam_time),
      poc_name: exam.poc_name || '',
      poc_user_id: exam.poc_user_id || '',
      exam_location: exam.exam_location || 'Home',
    });
    setPocDropdownOpen(false);
    setCandidateDropdownOpen(false);
    setShowForm(true);
    loadApprovalCandidates();
  }

  async function deleteExam() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.exams.remove(deleteTarget.id);
      setExams((current) => current.filter((exam) => exam.id !== deleteTarget.id));
      setDeleteTarget(null);
      toast.success('Exam details deleted');
    } catch (error) { toast.error(error.message || 'Failed to delete exam details'); }
    finally { setDeleting(false); }
  }

  function closeForm() {
    setShowForm(false);
    setEditing(null);
    setForm(blankForm());
    setPocDropdownOpen(false);
    setCandidateDropdownOpen(false);
  }

  const fieldClass = 'w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-800 outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/10';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-brand"><ClipboardList size={20} /><span className="text-xs font-semibold uppercase tracking-wider">Training operations</span></div>
          <h1 className="mt-1 text-2xl font-bold text-gray-900">Exam Tracker</h1>
          <p className="mt-1 text-sm text-gray-500">Schedule exams and find candidate details quickly.</p>
        </div>
        {canManage && <button type="button" onClick={() => showForm ? closeForm() : openCreate()} className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:brightness-110">
          {showForm ? <X size={17} /> : <Plus size={17} />}{showForm ? 'Close form' : 'Add exam details'}
        </button>}
      </div>

      {canManage && showForm && <Card><CardBody>
        <div className="mb-5"><h2 className="text-lg font-semibold text-gray-900">{editing ? 'Edit exam details' : 'Add exam details'}</h2><p className="mt-1 text-sm text-gray-500">Enter the candidate and exam schedule.</p></div>
        <form onSubmit={save} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1.5 text-sm font-medium text-gray-700">Candidate name
            <span className="relative block">
              <input required className={`${fieldClass} pr-10`} value={form.candidate_name} onFocus={() => setCandidateDropdownOpen(true)} onBlur={() => window.setTimeout(() => setCandidateDropdownOpen(false), 120)} onChange={(e) => { setForm({ ...form, candidate_name: e.target.value }); setCandidateDropdownOpen(true); }} onKeyDown={(e) => { if (e.key === 'Escape') setCandidateDropdownOpen(false); }} placeholder={approvalsLoading ? 'Loading candidates from Approvals…' : 'Search approval candidates'} />
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setCandidateDropdownOpen((open) => !open)} aria-label="Show candidates from Approvals" aria-expanded={candidateDropdownOpen} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-gray-500 hover:text-brand"><ChevronDown size={17} className={`transition-transform ${candidateDropdownOpen ? 'rotate-180' : ''}`} /></button>
              {candidateDropdownOpen && <span className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-64 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1.5 shadow-xl">
                {approvalsLoading ? <span className="block px-3 py-2 text-xs text-gray-500">Loading candidates from Approvals…</span> : approvalCandidates.filter((candidate) => [candidate.student_name, candidate.course_name, candidate.salesperson_name].some((value) => String(value || '').toLowerCase().includes(form.candidate_name.trim().toLowerCase()))).length ? approvalCandidates.filter((candidate) => [candidate.student_name, candidate.course_name, candidate.salesperson_name].some((value) => String(value || '').toLowerCase().includes(form.candidate_name.trim().toLowerCase()))).map((candidate) => <button key={candidate.enrollment_id} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => selectApprovalCandidate(candidate)} className="block w-full rounded-lg px-3 py-2 text-left transition hover:bg-blue-50"><span className="block truncate text-sm font-semibold text-gray-800">{candidate.student_name}</span><span className="mt-0.5 block truncate text-xs text-gray-500">{candidate.course_name} <span className="mx-1">·</span> POC: {candidate.salesperson_name} <span className="mx-1">·</span>{candidate.approval_status}</span></button>) : <span className="block px-3 py-2 text-xs text-gray-500">No matching candidates in Approvals</span>}
              </span>}
            </span>
            <span className="block text-[11px] font-normal text-gray-400">Choose a candidate to fill the exam module and POC from Approvals.</span>
          </label>
          <label className="space-y-1.5 text-sm font-medium text-gray-700">Exam module<input required className={fieldClass} value={form.exam_module} onChange={(e) => setForm({ ...form, exam_module: e.target.value })} placeholder="Filled from Approvals or enter module" /></label>
          <label className="space-y-1.5 text-sm font-medium text-gray-700">Date<input required type="date" className={fieldClass} value={form.exam_date} onChange={(e) => setForm({ ...form, exam_date: e.target.value })} /></label>
          <fieldset className="min-w-0 space-y-1.5"><legend className="text-sm font-medium text-gray-700">Time <span className="text-xs font-normal text-gray-400">12-hour clock</span></legend><div className="grid grid-cols-3 gap-2"><select required className={fieldClass} aria-label="Hour" value={form.time_hour} onChange={(e) => setForm({ ...form, time_hour: e.target.value })}>{Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0')).map((hour) => <option key={hour} value={hour}>{hour}</option>)}</select><select required className={fieldClass} aria-label="Minute" value={form.time_minute} onChange={(e) => setForm({ ...form, time_minute: e.target.value })}>{Array.from({ length: 60 }, (_, minute) => String(minute).padStart(2, '0')).map((minute) => <option key={minute} value={minute}>{minute}</option>)}</select><select required className={fieldClass} aria-label="AM or PM" value={form.time_period} onChange={(e) => setForm({ ...form, time_period: e.target.value })}><option>AM</option><option>PM</option></select></div></fieldset>
          <label className="space-y-1.5 text-sm font-medium text-gray-700">Name of POC
            <span className="relative block">
              <input required className={`${fieldClass} pr-10`} value={form.poc_name} onFocus={() => setPocDropdownOpen(true)} onBlur={() => window.setTimeout(() => setPocDropdownOpen(false), 120)} onChange={(e) => { const name = e.target.value; const selected = pocs.find((poc) => poc.name.toLowerCase() === name.trim().toLowerCase()); setForm({ ...form, poc_name: name, poc_user_id: selected?.id || '' }); setPocDropdownOpen(true); }} onKeyDown={(e) => { if (e.key === 'Escape') setPocDropdownOpen(false); }} placeholder={pocsLoading ? 'Loading POCs…' : 'Type or choose a POC name'} />
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setPocDropdownOpen((open) => !open)} aria-label="Show POC list" aria-expanded={pocDropdownOpen} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-gray-500 hover:text-brand"><ChevronDown size={17} className={`transition-transform ${pocDropdownOpen ? 'rotate-180' : ''}`} /></button>
              {pocDropdownOpen && <span className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-56 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1.5 shadow-xl">
                {pocsLoading ? <span className="block px-3 py-2 text-xs text-gray-500">Loading active POC accounts…</span> : pocs.filter((poc) => poc.name.toLowerCase().includes(form.poc_name.trim().toLowerCase())).length ? pocs.filter((poc) => poc.name.toLowerCase().includes(form.poc_name.trim().toLowerCase())).map((poc) => <button key={poc.id} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { setForm({ ...form, poc_name: poc.name, poc_user_id: poc.id }); setPocDropdownOpen(false); }} className={`block w-full rounded-lg px-3 py-2 text-left text-sm transition hover:bg-blue-50 ${form.poc_user_id === poc.id ? 'bg-blue-50 font-semibold text-blue-800' : 'text-gray-700'}`}>{poc.name}</button>) : <span className="block px-3 py-2 text-xs text-gray-500">No matching active POC account</span>}
              </span>}
            </span>
            <span className={`block text-[11px] font-normal ${form.poc_name && !form.poc_user_id ? 'text-amber-700' : 'text-gray-400'}`}>{form.poc_user_id ? 'This exam will be visible in the selected POC’s login.' : 'Select an active POC suggestion to link this exam to their login.'}</span>
          </label>
          <label className="space-y-1.5 text-sm font-medium text-gray-700">Exam location<select className={fieldClass} value={form.exam_location} onChange={(e) => setForm({ ...form, exam_location: e.target.value })}><option>Home</option><option>Office</option></select></label>
          <div className="sm:col-span-2 lg:col-span-3 flex justify-end gap-2"><button type="button" onClick={closeForm} className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-600 hover:bg-gray-50">Cancel</button><button disabled={saving} className="rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{saving ? 'Saving…' : editing ? 'Update details' : 'Save details'}</button></div>
        </form>
      </CardBody></Card>}

      <Card><CardBody>
        <div className="mb-4 flex items-center justify-between"><div><h2 className="text-lg font-semibold text-gray-900">Exam schedule</h2><p className="text-sm text-gray-500">{filtered.length} {filtered.length === 1 ? 'exam' : 'exams'}</p></div><CalendarClock className="text-brand" size={21} /></div>
        <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="relative"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" /><input className={`${fieldClass} pl-9`} value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} placeholder="Search all exams: candidate, module, date, time…" aria-label="Search all exam details" /></label>
          <select className={fieldClass} value={filters.module} onChange={(e) => setFilters({ ...filters, module: e.target.value })} aria-label="Filter by module"><option value="">All modules</option>{modules.map((module) => <option key={module}>{module}</option>)}</select>
          <input type="date" className={fieldClass} value={filters.date} onChange={(e) => setFilters({ ...filters, date: e.target.value })} aria-label="Filter by date" />
          <select className={fieldClass} value={filters.location} onChange={(e) => setFilters({ ...filters, location: e.target.value })} aria-label="Filter by location"><option value="">All locations</option><option>Home</option><option>Office</option></select>
        </div>
        {todayCount > 0 && <div className="mb-5 overflow-hidden rounded-xl border border-rose-200 bg-gradient-to-r from-rose-50 via-white to-orange-50 shadow-sm shadow-rose-100/70">
          <button type="button" aria-expanded={todayExpanded} aria-controls="today-exam-dropdown" onClick={() => setTodayExpanded((open) => !open)} className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left transition hover:from-rose-100 hover:to-orange-100 sm:px-5">
            <span className="flex items-center gap-3"><span className="relative flex h-10 w-10 items-center justify-center rounded-full bg-white text-rose-600 shadow-sm"><CalendarClock size={19} /><span className="absolute -right-0.5 -top-0.5 flex h-3 w-3"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75" /><span className="relative inline-flex h-3 w-3 rounded-full border-2 border-white bg-rose-500" /></span></span><span><span className="block text-[10px] font-black uppercase tracking-[0.16em] text-rose-800">Today’s exam watch</span><span className="mt-0.5 block text-xs text-gray-600">{todayCount} {todayCount === 1 ? 'exam is' : 'exams are'} scheduled today</span></span></span>
            <span className="flex items-center gap-2"><span className="hidden rounded-full border border-rose-200 bg-white/80 px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-wider text-rose-700 sm:inline-flex"><Sparkles size={13} className="mr-1 text-rose-500" />{todayExpanded ? 'Hide today’s exams' : 'View today’s exams'}</span>{todayExpanded ? <ChevronUp size={17} className="text-rose-600" /> : <ChevronDown size={17} className="text-rose-600" />}</span>
          </button>
          {todayExpanded && <div id="today-exam-dropdown" className="space-y-2 border-t border-rose-100 bg-white/70 p-3 sm:p-4">{filtered.filter((exam) => isToday(exam.exam_date)).sort((a, b) => getExamTimestamp(a) - getExamTimestamp(b)).map((exam) => <ExamDetailsCard key={exam.id} exam={exam} viewMode={getExamTimestamp(exam) < now ? 'old' : 'planned'} onEdit={openEdit} onDelete={setDeleteTarget} canManage={canManage} />)}</div>}
        </div>}
        {loading ? <div className="py-12 text-center text-sm text-gray-500">Loading exam details…</div> : <div className="space-y-6">
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setViewMode('planned')} className={`flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold transition-colors ${viewMode === 'planned' ? 'border-teal-200 bg-gradient-to-r from-teal-50 to-cyan-50 text-teal-800 shadow-sm' : 'border-gray-200 bg-white text-gray-500 hover:bg-teal-50/50'}`}><span className="h-2 w-2 rounded-full bg-teal-500" />Planned exams<span className="text-xs font-medium text-gray-400">({plannedExams.length})</span></button>
            <button type="button" onClick={() => setViewMode('old')} className={`flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold transition-colors ${viewMode === 'old' ? 'border-violet-200 bg-gradient-to-r from-violet-50 to-fuchsia-50 text-violet-800 shadow-sm' : 'border-gray-200 bg-white text-gray-500 hover:bg-violet-50/50'}`}><span className="h-2 w-2 rounded-full bg-violet-500" />Old exams<span className="text-xs font-medium text-gray-400">({oldExams.length})</span></button>
          </div>
          <section>
            <div className="mb-3 flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${viewMode === 'planned' ? 'bg-teal-500' : 'bg-violet-500'}`} /><h3 className="text-sm font-bold uppercase tracking-wide text-gray-900">{viewMode === 'planned' ? 'Planned exams' : 'Old exams'}</h3><span className="text-xs font-medium text-gray-400">({visibleExams.length})</span></div>
            {visibleExams.length === 0 ? <div className="rounded-2xl border border-dashed border-gray-200 py-10 text-center"><CalendarClock className="mx-auto mb-3 text-gray-300" size={28} /><p className="font-medium text-gray-700">{viewMode === 'planned' ? 'No planned exams.' : 'No old exams yet.'}</p><p className="mt-1 text-sm text-gray-500">{filtered.length === 0 ? 'Try changing the filters or add exam details.' : viewMode === 'old' ? 'Exams move here automatically after their scheduled time.' : 'Add an exam to see it here.'}</p></div> : <div className="space-y-3">{visibleExams.map((exam) => <ExamDetailsCard key={exam.id} exam={exam} viewMode={viewMode} onEdit={openEdit} onDelete={setDeleteTarget} canManage={canManage} />)}</div>}
          </section>
        </div>}
      </CardBody></Card>

      <Modal open={!!deleteTarget} onClose={() => setDeleteTarget(null)} title="Delete exam details" size="sm">
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600"><AlertTriangle size={22} /></div>
          <p className="text-sm text-gray-600">Delete the exam details for <span className="font-semibold text-gray-900">{deleteTarget?.candidate_name}</span>?</p>
          <p className="mt-1 text-xs text-gray-400">This action cannot be undone.</p>
          <div className="mt-5 flex justify-center gap-2"><button type="button" onClick={() => setDeleteTarget(null)} className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-600 hover:bg-gray-50">Cancel</button><button type="button" onClick={deleteExam} disabled={deleting} className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{deleting ? 'Deleting…' : 'Delete exam'}</button></div>
        </div>
      </Modal>
    </div>
  );
}
