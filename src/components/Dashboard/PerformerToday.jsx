import { Trophy, Crown, CheckCircle2, IndianRupee, Sparkles } from 'lucide-react';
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

export default function PerformerToday({ data, loading, className = '' }) {
  const rows = data?.rows || [];
  const leader = rows.find((r) => Number(r.nominations) > 0) || rows.find((r) => Number(r.calls) > 0) || null;
  const byNominations = !!leader && Number(leader.nominations) > 0;
  const nominators = rows.filter((r) => Number(r.nominations) > 0);
  const maxNominations = Math.max(1, ...nominators.map((r) => Number(r.nominations) || 0));

  return (
    <Card className={`flex flex-col overflow-hidden ${className}`}>
      <div className="flex items-center justify-between gap-2 border-b border-amber-100 bg-gradient-to-r from-amber-50 to-orange-50/40 px-5 py-4">
        <div className="flex items-center gap-2">
          <Trophy size={17} className="text-amber-500" />
          <h3 className="font-semibold text-ink">Performer of the Day</h3>
        </div>
        <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-semibold text-amber-700 shadow-sm">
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
            <p className="text-sm font-medium text-slate-500">No nominations yet today</p>
            <p className="mt-0.5 text-xs text-slate-400">The first nomination will light this up.</p>
          </div>
        ) : (
          <>
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 p-4 text-white shadow-sm">
              <div className="pointer-events-none absolute -right-6 -top-8 h-24 w-24 rounded-full bg-white/15" />
              <Crown size={26} className="absolute right-3 top-3 text-amber-100" />
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/80">
                {byNominations ? 'Top nominator' : 'Today’s activity leader'}
              </p>
              <div className="mt-2 flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/25 text-base font-bold backdrop-blur-sm">
                  {leader.name?.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-lg font-bold leading-tight">{leader.name}</p>
                  <p className="text-xs text-white/85">
                    {byNominations
                      ? `${leader.nominations} nomination${leader.nominations === 1 ? '' : 's'} · ${fmtINR(leader.business)}`
                      : `${leader.calls} connected call${leader.calls === 1 ? '' : 's'}`}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-slate-50 px-2 py-2 text-center">
                <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">Nominations</p>
                <p className="text-base font-bold text-ink">{leader.nominations}</p>
              </div>
              <div className="rounded-xl bg-slate-50 px-2 py-2 text-center">
                <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">Calls</p>
                <p className="text-base font-bold text-ink">{leader.calls}</p>
              </div>
              <div className="rounded-xl bg-slate-50 px-2 py-2 text-center">
                <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">Business</p>
                <p className="text-base font-bold text-ink">{fmtINR(leader.business)}</p>
              </div>
            </div>

            <div className="mt-4">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Nominated today</p>
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600">
                  <CheckCircle2 size={12} /> {nominators.length} marked
                </span>
              </div>
              {nominators.length ? (
                <div className="space-y-2">
                  {nominators.slice(0, 5).map((r) => (
                    <div key={r.id} className="flex items-center gap-2">
                      <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-[10px] font-bold text-emerald-700">
                        {r.name?.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-xs font-medium text-ink">{r.name}</p>
                          <span className="whitespace-nowrap text-[10px] font-semibold text-emerald-600">
                            {r.nominations} nom.
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-1.5 rounded-full bg-emerald-500"
                            style={{ width: `${Math.max(8, (Number(r.nominations) / maxNominations) * 100)}%` }}
                          />
                        </div>
                      </div>
                      <CheckCircle2 size={14} className="shrink-0 text-emerald-500" />
                    </div>
                  ))}
                  {nominators.length > 5 && (
                    <p className="pt-0.5 text-[10px] text-slate-400">+{nominators.length - 5} more nominated today</p>
                  )}
                </div>
              ) : (
                <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-[11px] text-slate-400">
                  No nominations recorded yet today.
                </p>
              )}
            </div>
          </>
        )}
      </div>

      <div className="flex items-center gap-1.5 border-t border-slate-100 px-4 py-2.5 text-[10px] text-slate-400">
        <Sparkles size={12} className="text-amber-400" />
        Everyone with a nomination today is marked with a green tick.
        {data?.total_business > 0 && (
          <span className="ml-auto inline-flex items-center gap-1 font-semibold text-slate-500">
            <IndianRupee size={11} /> {fmtINR(data.total_business)} booked
          </span>
        )}
      </div>
    </Card>
  );
}
