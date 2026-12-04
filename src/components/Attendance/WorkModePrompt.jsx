import { useEffect, useState } from 'react';
import { Building2, Home, Loader2 } from 'lucide-react';
import Modal from '../ui/Modal';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

const IST_DATE = () => new Date().toLocaleString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 10);

// Ask team members once a day whether they are working from the office or home.
// Admins are skipped, and the answer is stored per user per day on the server.
export default function WorkModePrompt() {
  const { user } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user || user.role === 'admin') return undefined;
    let cancelled = false;
    const skipKey = `workModePromptSkipped:${user.id}:${IST_DATE()}`;
    try {
      if (localStorage.getItem(skipKey)) return undefined;
    } catch {
      /* storage can be blocked in private mode */
    }
    api.workMode.today()
      .then((res) => {
        if (!cancelled && !res?.mode) setOpen(true);
      })
      .catch(() => { /* non-critical: never block the app on this */ });
    return () => { cancelled = true; };
  }, [user]);

  function skip() {
    try {
      localStorage.setItem(`workModePromptSkipped:${user?.id}:${IST_DATE()}`, '1');
    } catch {
      /* storage can be blocked in private mode */
    }
    setOpen(false);
  }

  async function choose(mode) {
    setSaving(true);
    try {
      await api.workMode.set(mode);
      toast.success(mode === 'office' ? 'Marked as working from office' : 'Marked as working from home');
      setOpen(false);
    } catch (e) {
      toast.error(e.message || 'Could not save your choice');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={skip} title="Where are you working from today?" size="sm">
      <p className="text-sm text-gray-500 mb-5">
        Hi {user?.name?.split(' ')[0] || 'there'} 👋 — let us know your work location for today.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          disabled={saving}
          onClick={() => choose('office')}
          className="flex flex-col items-center gap-2 rounded-xl border-2 border-primary-100 bg-primary-50 px-4 py-6 text-primary-700 hover:border-primary-400 hover:bg-primary-100 transition-colors disabled:opacity-60"
        >
          {saving ? <Loader2 size={26} className="animate-spin" /> : <Building2 size={26} />}
          <span className="text-sm font-semibold">Office</span>
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => choose('wfh')}
          className="flex flex-col items-center gap-2 rounded-xl border-2 border-emerald-100 bg-emerald-50 px-4 py-6 text-emerald-700 hover:border-emerald-400 hover:bg-emerald-100 transition-colors disabled:opacity-60"
        >
          {saving ? <Loader2 size={26} className="animate-spin" /> : <Home size={26} />}
          <span className="text-sm font-semibold">Work From Home</span>
        </button>
      </div>
      <button type="button" onClick={skip} className="mt-4 w-full text-xs text-gray-400 hover:text-gray-600">
        Skip for today
      </button>
    </Modal>
  );
}
