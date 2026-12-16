import { AlertTriangle, CalendarCheck, ChevronRight, ShieldCheck } from 'lucide-react';
import { Card } from '../ui/Card';

function fmtINR(n) {
  const num = Number(n || 0);
  const abs = Math.abs(num);
  if (abs >= 10000000) return `₹${(abs / 10000000).toFixed(2)}Cr`;
  if (abs >= 100000) return `₹${(abs / 100000).toFixed(2)}L`;
  return `₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function dateLabel(value) {
  if (!value) return '';
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function shortDate(value) {
  if (!value) return 'the latest day';
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return 'the latest day';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
}

export default function ReviewNeeded({ data, loading, onReview }) {
  const rows = data?.rows || [];
  const day = shortDate(data?.date);

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-2 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
            <AlertTriangle size={16} />
          </div>
          <div>
            <h3 className="font-semibold text-ink">Review Needed</h3>
            <p className="text-xs text-slate-400">Counsellors who should have a review call with management</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-500">
            <ShieldCheck size={11} /> Management only
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-500 shadow-sm ring-1 ring-slate-100">
            <CalendarCheck size={11} /> {dateLabel(data?.date)}
          </span>
        </div>
      </div>

      <div className="p-3 sm:p-4">
        {loading ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[1, 2, 3, 4].map((i) => <div key={i} className="h-40 skeleton rounded-xl" />)}
          </div>
        ) : rows.length ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {rows.map((r, i) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onReview?.(r.id)}
                className="group flex h-full flex-col rounded-xl border border-slate-100 bg-white p-3.5 text-left transition hover:-translate-y-0.5 hover:border-amber-200 hover:shadow-md"
              >
                <div className="flex items-center gap-2.5">
                  <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold ${
                    i === 0 ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-700'
                  }`}>
                    {r.name?.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{r.name}</p>
                    <p className="text-[10px] text-slate-400">Today: {r.nominations_day || 0} nom. · {r.payments_day || 0} pay · {r.calls_day || 0} calls</p>
                  </div>
                  <ChevronRight size={14} className="shrink-0 text-slate-300 transition group-hover:text-amber-500" />
                </div>

                <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                  <div className="rounded-lg bg-slate-50 px-1.5 py-1.5 text-center">
                    <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">Calls</p>
                    <p className="text-xs font-bold text-ink">{r.calls}</p>
                  </div>
                  <div className="rounded-lg bg-slate-50 px-1.5 py-1.5 text-center">
                    <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">Nominations</p>
                    <p className="text-xs font-bold text-ink">{r.deals}</p>
                  </div>
                  <div className="rounded-lg bg-slate-50 px-1.5 py-1.5 text-center">
                    <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">Business</p>
                    <p className="text-xs font-bold text-ink">{fmtINR(r.revenue)}</p>
                  </div>
                </div>

                <div className="mt-2.5 flex-1 space-y-1">
                  {(r.reasons || []).map((reason, j) => (
                    <div key={j} className="flex items-start gap-1.5 text-[11px] leading-snug text-slate-500">
                      <span className={`mt-1 h-1 w-1 shrink-0 rounded-full ${i === 0 ? 'bg-red-400' : 'bg-amber-400'}`} />
                      <span>{reason}</span>
                    </div>
                  ))}
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-slate-50 pt-2.5">
                  <span className="text-[10px] font-medium text-slate-400">Review call with management</span>
                  <span className="text-[10px] font-semibold text-amber-600 group-hover:text-amber-700">Open profile</span>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-500">
              <ShieldCheck size={20} />
            </div>
            <p className="text-sm font-medium text-slate-500">No review flags for {day}</p>
            <p className="mt-0.5 text-xs text-slate-400">Calls, nominations and business look healthy across the counselling team.</p>
          </div>
        )}
      </div>

      <div className="border-t border-slate-100 bg-slate-50/60 px-5 py-2.5 text-[10px] text-slate-400">
        Live today ({day}): based on nominations/payments added and calls, plus this month's performance, pending approvals,
        late logins and target progress. Only management and admins can see this section.
      </div>
    </Card>
  );
}
