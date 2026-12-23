import { Trophy, Crown, CheckCircle2, Sparkles, CreditCard } from 'lucide-react';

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
  if (!value) return 'today';
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return 'today';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
}

function timeLabel(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
}

function statusBadge(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'completed') return 'bg-emerald-50 text-emerald-700 ring-emerald-100';
  if (s === 'active') return 'bg-blue-50 text-blue-700 ring-blue-100';
  if (s === 'waiting_approval') return 'bg-amber-50 text-amber-700 ring-amber-100';
  return 'bg-slate-50 text-slate-600 ring-slate-100';
}

function statusText(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'waiting_approval') return 'Waiting approval';
  if (s === 'completed') return 'Completed';
  if (s === 'active') return 'Active';
  return status || '—';
}

export default function PerformerToday({ data, loading, error, lastUpdatedAt, isReconnecting }) {
  const rows = data?.rows || [];
  const feed = data?.nominations_feed || [];
  const day = shortDate(data?.date);
  const hasWinner = rows.some((r) => (Number(r.nominations) || 0) > 0 || (Number(r.payments_added) || 0) > 0 || (Number(r.calls) || 0) > 0);
  const leader = hasWinner ? rows[0] : null;
  const lastActivity = !leader ? data?.last_activity : null;

  const leaderReason = (r) => {
    const parts = [];
    const n = Number(r.nominations) || 0;
    const p = Number(r.approved_amount) || 0;
    const pending = Number(r.pending_amount) || 0;
    const c = Number(r.calls) || 0;
    if (n > 0) parts.push(`${n} nomination${n === 1 ? '' : 's'}`);
    if (p > 0) parts.push(`${fmtINR(p)} collected`);
    if (pending > 0) parts.push(`${fmtINR(pending)} pending`);
    if (!parts.length && c > 0) parts.push(`${c} call${c === 1 ? '' : 's'}`);
    return parts.join(' · ') || 'Active today';
  };

  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-amber-100 bg-gradient-to-r from-amber-50 to-orange-50/40 px-5 py-4">
        <div className="flex items-center gap-2 min-w-0">
          <Trophy size={17} className="shrink-0 text-amber-500" />
          <div className="min-w-0">
            <h3 className="font-semibold text-ink">Performer of the Day</h3>
            <p className="text-[11px] text-slate-500">Live from today&apos;s nominations & payments</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold shadow-sm ring-1 ring-inset ${
            isReconnecting ? 'bg-amber-50 text-amber-700 ring-amber-100' : 'bg-emerald-50 text-emerald-700 ring-emerald-100'
          }`}>
            <span className={`h-1.5 w-1.5 rounded-full ${isReconnecting ? 'bg-amber-500' : 'animate-pulse bg-emerald-500'}`} />
            {isReconnecting ? 'Reconnecting...' : 'Live'}
          </span>
          <span className="text-[10px] font-medium text-slate-400">{dateLabel(data?.date)}</span>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-4">
        {loading && !data ? (
          <div className="space-y-3">
            <div className="h-24 skeleton rounded-xl" />
            <div className="grid grid-cols-4 gap-2">{[1,2,3,4].map((i) => <div key={i} className="h-14 skeleton rounded-xl" />)}</div>
            <div className="h-40 skeleton rounded-xl" />
          </div>
        ) : error && !data ? (
          <div className="flex flex-col items-center justify-center py-10 text-center">
            <p className="text-sm font-medium text-slate-600">Could not load live performance</p>
            <p className="mt-1 text-xs text-slate-400">{error}</p>
          </div>
        ) : (
          <>
            {leader ? (
              <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 p-4 text-white shadow-sm">
                <div className="pointer-events-none absolute -right-6 -top-8 h-24 w-24 rounded-full bg-white/15" />
                <Crown size={24} className="absolute right-3 top-3 text-amber-100" />
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/80">Performer of the day</p>
                <div className="mt-2 flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/25 text-base font-bold backdrop-blur-sm">
                    {leader.name?.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-lg font-bold leading-tight">{leader.name}</p>
                    <p className="mt-0.5 text-xs text-white/90">{leaderReason(leader)}</p>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <div className="rounded-lg bg-white/15 px-2 py-1.5 backdrop-blur-sm">
                    <p className="text-[9px] font-semibold uppercase tracking-wider text-white/75">Nominations</p>
                    <p className="text-base font-bold leading-tight">{Number(leader.nominations) || 0}</p>
                  </div>
                  <div className="rounded-lg bg-white/15 px-2 py-1.5 backdrop-blur-sm">
                    <p className="text-[9px] font-semibold uppercase tracking-wider text-white/75">Collected</p>
                    <p className="text-base font-bold leading-tight">{fmtINR(leader.approved_amount)}</p>
                  </div>
                  <div className="rounded-lg bg-white/15 px-2 py-1.5 backdrop-blur-sm">
                    <p className="text-[9px] font-semibold uppercase tracking-wider text-white/75">Calls</p>
                    <p className="text-base font-bold leading-tight">{Number(leader.calls) || 0}</p>
                  </div>
                </div>
              </div>
            ) : lastActivity?.name ? (
              <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 p-4 shadow-sm">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">No activity today · last active</p>
                <div className="mt-2 flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-200 text-base font-bold text-slate-600">
                    {lastActivity.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-lg font-bold leading-tight text-ink">{lastActivity.name}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Last {lastActivity.activity_type === 'nomination' ? 'nomination' : 'payment'} · {shortDate(lastActivity.date)} · {timeLabel(lastActivity.at)}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-8 text-center">
                <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-50 text-amber-300">
                  <Trophy size={20} />
                </div>
                <p className="text-sm font-medium text-slate-600">No activity yet today</p>
                <p className="mt-0.5 text-xs text-slate-400">The first nomination or approved payment will appear here live.</p>
              </div>
            )}

            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">Nominations</p>
                <p className="mt-0.5 text-lg font-bold text-ink">{Number(data?.total_nominations) || 0}</p>
              </div>
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">Collected</p>
                <p className="mt-0.5 text-lg font-bold text-emerald-700">{fmtINR(data?.total_approved_amount)}</p>
                {(Number(data?.total_pending_amount) || 0) > 0 && (
                  <p className="text-[10px] font-medium text-amber-600">{fmtINR(data?.total_pending_amount)} pending</p>
                )}
              </div>
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">Calls</p>
                <p className="mt-0.5 text-lg font-bold text-ink">{Number(data?.total_calls) || 0}</p>
              </div>
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">Active</p>
                <p className="mt-0.5 text-lg font-bold text-ink">{Number(data?.active_counsellors) || 0}</p>
                <p className="text-[10px] text-slate-400">counsellor{Number(data?.active_counsellors) === 1 ? '' : 's'}</p>
              </div>
            </div>

            <div className="mt-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Today&apos;s nominations · {day}</p>
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600">
                  <CheckCircle2 size={12} /> {feed.length} {feed.length === 1 ? 'entry' : 'entries'}
                </span>
              </div>
              <div className="overflow-auto rounded-xl border border-slate-100">
                <table className="w-full min-w-[620px] text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur">
                    <tr className="border-b border-slate-100 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="px-3 py-2">Time</th>
                      <th className="px-3 py-2">Nominated by</th>
                      <th className="px-3 py-2">Candidate</th>
                      <th className="px-3 py-2">Course / Batch</th>
                      <th className="px-3 py-2 text-right">Amount paid</th>
                      <th className="px-3 py-2 text-right">Balance</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {feed.length ? feed.map((n) => (
                      <tr key={n.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60">
                        <td className="whitespace-nowrap px-3 py-2.5 text-slate-500">{timeLabel(n.created_at)}</td>
                        <td className="px-3 py-2.5 font-medium text-ink">{n.nominated_by || '—'}</td>
                        <td className="px-3 py-2.5 text-slate-700">{n.candidate_name || '—'}</td>
                        <td className="px-3 py-2.5 text-slate-600">
                          <p className="truncate max-w-[220px]" title={n.course_name || ''}>{n.course_name || '—'}</p>
                          {n.batch_name && <p className="truncate max-w-[220px] text-[10px] text-slate-400" title={n.batch_name}>{n.batch_name}</p>}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold text-emerald-700">{fmtINR(n.amount_paid)}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-medium text-amber-700">{fmtINR(n.balance)}</td>
                        <td className="px-3 py-2.5">
                          <span className={`inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${statusBadge(n.status)}`}>
                            {statusText(n.status)}
                          </span>
                        </td>
                      </tr>
                    )) : (
                      <tr>
                        <td colSpan={7} className="px-4 py-10 text-center">
                          <p className="text-sm font-medium text-slate-500">No nominations yet today</p>
                          <p className="mt-0.5 text-xs text-slate-400">The first one will appear here live.</p>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>

      <div className="flex items-center gap-2 border-t border-slate-100 px-4 py-2.5 text-[10px] text-slate-400">
        <Sparkles size={12} className="shrink-0 text-amber-400" />
        <span className="truncate">Updates live when nominations or payments change.</span>
        <span className="ml-auto shrink-0">
          {lastUpdatedAt ? `Updated ${lastUpdatedAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}` : 'Waiting for update...'}
        </span>
      </div>
    </div>
  );
}
