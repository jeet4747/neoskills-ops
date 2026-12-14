import { useEffect, useState } from 'react';
import { PhoneCall, Award, AlertCircle } from 'lucide-react';
import Modal from '../ui/Modal';
import { api } from '../../services/api';

function istNowParts() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    hour: Number(get('hour')),
    minute: Number(get('minute')),
  };
}

function storageKey(userId, date) {
  return `neoops_daily_report_${userId}_${date}`;
}

export default function DailyReportPrompt({ user }) {
  const [open, setOpen] = useState(false);
  const [calls, setCalls] = useState('');
  const [noms, setNoms] = useState('');
  const [busy, setBusy] = useState(false);
  const [date, setDate] = useState('');
  const [error, setError] = useState('');

  const eligible = !!user && (user.role === 'sales' || user.can_sell === true);

  useEffect(() => {
    if (!eligible) return undefined;

    let cancelled = false;
    const check = async () => {
      const now = istNowParts();
      if (cancelled) return;
      setDate(now.date);
      const afterFive = now.hour > 17 || (now.hour === 17 && now.minute >= 0);
      if (!afterFive) return;

      let already = false;
      try { already = localStorage.getItem(storageKey(user.id, now.date)) === '1'; } catch {}
      if (already) return;

      try {
        const status = await api.attendance.status(now.date);
        if (cancelled) return;
        const done = Number(status?.connected_calls || 0) > 0 || Number(status?.nominations || 0) > 0;
        if (done) {
          try { localStorage.setItem(storageKey(user.id, now.date), '1'); } catch {}
          return;
        }
        setCalls(status?.connected_calls != null ? String(status.connected_calls) : '');
        setNoms(status?.nominations != null ? String(status.nominations) : '');
        setOpen(true);
      } catch {
        // Don't block the app if the status check fails.
      }
    };

    check();
    const id = setInterval(check, 60 * 1000);
    return () => { cancelled = true; clearInterval(id); };
  }, [eligible, user?.id]);

  async function submit(e) {
    e.preventDefault();
    setError('');
    const token = localStorage.getItem('token');
    if (!token) {
      setError('Your session expired. Please sign in again, then submit your daily update.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/attendance/daily-report', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          connected_calls: Number(calls || 0),
          nominations: Number(noms || 0),
        }),
      });
      const text = await res.text();
      let data = {};
      try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }
      if (res.status === 401) {
        try { localStorage.removeItem('token'); } catch {}
        setError('Your session expired. Please sign in again, then submit your daily update.');
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Could not save daily report');
      try { localStorage.setItem(storageKey(user.id, date || istNowParts().date), '1'); } catch {}
      setOpen(false);
      window.dispatchEvent(new CustomEvent('neoops:daily-report-saved'));
    } catch (err) {
      setError(err?.message || 'Could not save daily report. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function remindLater() {
    // Don't mark as submitted; it will come back on next check/refresh after 5 PM.
    setOpen(false);
  }

  if (!eligible) return null;

  return (
    <Modal open={open} onClose={remindLater} title="Daily 5 PM Update" size="sm">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-slate-500">
          Please submit today's numbers. This updates the live dashboard for management review.
        </p>

        <div>
          <label className="label flex items-center gap-1.5"><PhoneCall size={13} /> Connected calls today</label>
          <input
            type="number"
            min="0"
            required
            className="input-field"
            placeholder="Number of connected calls"
            value={calls}
            onChange={(e) => setCalls(e.target.value)}
          />
        </div>

        <div>
          <label className="label flex items-center gap-1.5"><Award size={13} /> Nominations taken today</label>
          <input
            type="number"
            min="0"
            required
            className="input-field"
            placeholder="Number of nominations"
            value={noms}
            onChange={(e) => setNoms(e.target.value)}
          />
        </div>

        {error && (
          <div className="rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-600">
            <div className="flex items-start gap-2">
              <AlertCircle size={15} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
            {/session expired|sign in/i.test(error) && (
              <button
                type="button"
                onClick={() => { try { localStorage.removeItem('token'); } catch {} window.location.href = '/login'; }}
                className="mt-2 text-xs font-semibold text-red-700 underline"
              >
                Sign in again
              </button>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={remindLater} className="btn-secondary">Remind me later</button>
          <button type="submit" disabled={busy} className="btn-primary disabled:opacity-60">
            {busy ? 'Saving...' : 'Submit today\'s update'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
