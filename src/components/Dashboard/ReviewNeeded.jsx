import { useState } from 'react';
import { AlertTriangle, CalendarCheck, ChevronRight, ShieldCheck } from 'lucide-react';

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

function severity(r) {
  const n = Number(r.nominations_day) || 0;
  const p = Number(r.payments_day) || 0;
  const c = Number(r.calls_day) || 0;
  const score = Number(r.score) || 0;
  if ((n === 0 && p === 0 && c === 0) || score >= 0.45) return 'high';
  if (n === 0 || p === 0 || c === 0 || score >= 0.2) return 'medium';
  return 'low';
}

function ReasonBadges({ reasons, tone }) {
  const [open, setOpen] = useState(false);
  const list = reasons || [];
  const shown = open ? list : list.slice(0, 2);
  const rest = Math.max(0, list.length - 2);
  const toneCls = tone === 'high'
    ? 'bg-red-50 text-red-700 ring-red-100'
    : tone === 'medium'
      ? 'bg-amber-50 text-amber-700 ring-amber-100'
      : 'bg-slate-50 text-slate-600 ring-slate-100';
  if (!list.length) return <span className="text-[11px] text-slate-400">—</span>;
  return (
    <div className="flex flex-wrap items-start gap-1">
      {shown.map((reason, i) => (
        <span key={i} className={`inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-medium leading-snug ring-1 ring-inset ${toneCls}`}>
          {reason}
        </span>
      ))}
      {!open && rest > 0 && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); setOpen(true); }}
          className="inline-flex rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 hover:bg-slate-200"
          aria-label={`Show ${rest} more reasons`}
        >
          +{rest} more
        </button>
      )}
      {open && rest > 0 && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); setOpen(false); }}
          className="inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 hover:bg-slate-100"
        >
          Show less
        </button>
      )}
    </div>
  );
}

export default function ReviewNeeded({ data, loading, error, onReview }) {
  const rows = data?.rows || [];
  const day = shortDate(data?.date);

  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
            <AlertTriangle size={16} />
          </div>
          <div className="min-w-0">
            <h3 className="font-semibold text-ink">Review Needed</h3>
            <p className="text-xs text-slate-400">Counsellors to review with management</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-500">
            <ShieldCheck size={11} /> Management only
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-500 shadow-sm ring-1 ring-slate-100">
            <CalendarCheck size={11} /> {dateLabel(data?.date)}
          </span>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {loading && !data ? (
          <div className="space-y-2 p-4">
            {[1, 2, 3, 4].map((i) => <div key={i} className="h-14 skeleton rounded-lg" />)}
          </div>
        ) : error && !data ? (
          <div className="flex flex-col items-center justify-center px-5 py-10 text-center">
            <p className="text-sm font-medium text-slate-600">Could not load review list</p>
            <p className="mt-1 text-xs text-slate-400">{error}</p>
          </div>
        ) : rows.length ? (
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur">
              <tr className="border-b border-slate-100 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <th className="px-4 py-2.5">Counsellor</th>
                <th className="px-3 py-2.5">Today <span className="normal-case tracking-normal font-medium">(nom / pay / calls)</span></th>
                <th className="px-3 py-2.5 text-right">Month calls</th>
                <th className="px-3 py-2.5 text-right">Month noms</th>
                <th className="px-3 py-2.5 text-right">Month business</th>
                <th className="px-3 py-2.5">Reasons</th>
                <th className="px-3 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const tone = severity(r);
                return (
                  <tr key={r.id} className="border-b border-slate-50 align-top last:border-0 hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className={`mt-0.5 h-2 w-2 shrink-0 rounded-full ${tone === 'high' ? 'bg-red-400' : tone === 'medium' ? 'bg-amber-400' : 'bg-slate-300'}`} aria-hidden="true" />
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-xs font-bold text-brand">
                          {r.name?.charAt(0).toUpperCase()}
                        </div>
                        <p className="truncate text-sm font-medium text-ink" title={r.name}>{r.name}</p>
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-xs text-slate-600">
                      <span className="font-semibold text-ink">{r.nominations_day || 0}</span>
                      <span className="text-slate-300"> / </span>
                      <span className="font-semibold text-ink">{r.payments_day || 0}</span>
                      <span className="text-slate-300"> / </span>
                      <span className="font-semibold text-ink">{r.calls_day || 0}</span>
                    </td>
                    <td className="px-3 py-3 text-right text-xs font-semibold text-ink">{r.calls || 0}</td>
                    <td className="px-3 py-3 text-right text-xs font-semibold text-ink">{r.deals || 0}</td>
                    <td className="px-3 py-3 text-right whitespace-nowrap text-xs font-semibold text-ink">{fmtINR(r.revenue)}</td>
                    <td className="px-3 py-3 min-w-[220px]">
                      <ReasonBadges reasons={r.reasons} tone={tone} />
                    </td>
                    <td className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => onReview?.(r.id)}
                        className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-amber-600 hover:text-amber-700"
                      >
                        Open profile <ChevronRight size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="flex flex-col items-center justify-center px-5 py-12 text-center">
            <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-500">
              <ShieldCheck size={20} />
            </div>
            <p className="text-sm font-medium text-slate-600">No reviews needed today</p>
            <p className="mt-0.5 text-xs text-slate-400">Calls, nominations and business look healthy for {day}.</p>
          </div>
        )}
      </div>

      <div className="border-t border-slate-100 bg-slate-50/60 px-5 py-2.5 text-[10px] text-slate-400">
        Live today ({day}). Based on today&apos;s nominations/payments/calls and this month&apos;s performance. Management only.
      </div>
    </div>
  );
}
