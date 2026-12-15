import { Trophy, Crown, CheckCircle2, PhoneCall, Sparkles, CreditCard } from 'lucide-react';
import { Card } from '../ui/Card';

function dateLabel(value) {
  if (!value) return '';
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function shortDate(value) {
  if (!value) return 'today';
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return 'today';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
}

export default function PerformerToday({ data, loading, className = '' }) {
  const rows = data?.rows || [];
  const leader = rows[0] || null;
  const activeRows = rows.filter((r) => Number(r.nominations) > 0 || Number(r.payments_added) > 0);
  const maxScore = Math.max(1, ...activeRows.map((r) => (Number(r.nominations) || 0) + (Number(r.payments_added) || 0)));
  const day = shortDate(data?.date);

  const reason = (r) => {
    const parts = [];
    const n = Number(r.nominations) || 0;
    const p = Number(r.payments_added) || 0;
    const pending = Number(r.pending_payments) || 0;
    if (n > 0) parts.push(`${n} nomination${n === 1 ? '' : 's'}`);
    if (p > 0) parts.push(`${p} payment${p === 1 ? '' : 's'}${pending > 0 ? ` (${pending} pending)` : ''}`);
    if (!parts.length && Number(r.calls) > 0) parts.push(`${r.calls} calls`);
    return parts.join(' · ');
  };

  return (
    <Card className={`flex flex-col overflow-hidden ${className}`}>
      <div className="flex items-center justify-between gap-2 border-b border-amber-100 bg-gradient-to-r from-amber-50 to-orange-50/40 px-5 py-4">
        <div className="flex items-center gap-2">
          <Trophy size={17} className="text-amber-500" />
          <div>
            <h3 className="font-semibold text-ink">Performer of the Day</h3>
            <p className="text-[10px] text-slate-400">Live from today&apos;s nominations & payments</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-semibold text-amber-700 shadow-sm">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
          {dateLabel(data?.date)}
        </span>
      </div>

      <div className="flex-1 p-4">
        {loading ? (
          <div className="space-y-3">
            <div className="h-24 skeleton rounded-xl" />
            <div className="h-14 skeleton rounded-xl" />
            <div className="h-14 skeleton rounded-xl" />
          </div>
        ) : !leader ? (
          <div className="flex flex-col items-center justify-center py-10 text-center">
            <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-300">
              <Trophy size={22} />
            </div>
            <p className="text-sm font-medium text-slate-500">No activity yet today</p>
            <p className="mt-0.5 text-xs text-slate-400">The first nomination or payment added will show here live.</p>
          </div>
        ) : (
          <>
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 p-4 text-white shadow-sm">
              <div className="pointer-events-none absolute -right-6 -top-8 h-24 w-24 rounded-full bg-white/15" />
              <Crown size={26} className="absolute right-3 top-3 text-amber-100" />
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/80">
                {Number(leader.nominations) > 0 ? 'Top nominator' : (Number(leader.payments_added) > 0 ? 'Top payment activity' : 'Activity leader')}
              </p>
              <div className="mt-2 flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/25 text-base font-bold backdrop-blur-sm">
                  {leader.name?.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-lg font-bold leading-tight">{leader.name}</p>
                  <p className="text-xs text-white/85">{reason(leader) || 'Active today'}</p>
                </div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-slate-50 px-2 py-2 text-center">
                <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">Nominations</p>
                <p className="text-base font-bold text-ink">{leader.nominations || 0}</p>
              </div>
              <div className="rounded-xl bg-slate-50 px-2 py-2 text-center">
                <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">Payments</p>
                <p className="text-base font-bold text-ink">{leader.payments_added || 0}</p>
              </div>
              <div className="rounded-xl bg-slate-50 px-2 py-2 text-center">
                <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">Calls</p>
                <p className="text-base font-bold text-ink">{leader.calls || 0}</p>
              </div>
            </div>

            <div className="mt-4">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Live activity · {day}</p>
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600">
                  <CheckCircle2 size={12} /> {activeRows.length} active
                </span>
              </div>
              {activeRows.length ? (
                <div className="space-y-2">
                  {activeRows.slice(0, 6).map((r) => {
                    const score = (Number(r.nominations) || 0) + (Number(r.payments_added) || 0);
                    return (
                      <div key={r.id} className="flex items-center gap-2">
                        <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-[10px] font-bold text-emerald-700">
                          {r.name?.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-xs font-medium text-ink">{r.name}</p>
                            <span className="whitespace-nowrap text-[10px] font-semibold text-emerald-600">
                              {reason(r)}
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-1.5 rounded-full bg-emerald-500"
                              style={{ width: `${Math.max(8, (score / maxScore) * 100)}%` }}
                            />
                          </div>
                        </div>
                        <CheckCircle2 size={14} className="shrink-0 text-emerald-500" />
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-[11px] text-slate-400">
                  No nominations or payments added yet today.
                </p>
              )}
            </div>
          </>
        )}
      </div>

      <div className="flex items-center gap-1.5 border-t border-slate-100 px-4 py-2.5 text-[10px] text-slate-400">
        <Sparkles size={12} className="text-amber-400" />
        Updates live when nominations/payments are added.
        {(data?.total_payments_added > 0 || data?.total_nominations > 0) && (
          <span className="ml-auto inline-flex items-center gap-1 font-semibold text-slate-500">
            <CreditCard size={10} /> {data.total_nominations || 0} noms · {data.total_payments_added || 0} payments
          </span>
        )}
      </div>
    </Card>
  );
}
