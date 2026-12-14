import { useMemo, useState } from 'react';
import { Download, Info, Users } from 'lucide-react';
import { useToast } from '../../context/ToastContext';

const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`;

function compactMoney(v) {
  const n = Number(v || 0);
  if (!n) return null;
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)}Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(2)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(1)}k`;
  return `₹${n.toLocaleString('en-IN')}`;
}

const METRICS = [
  { key: 'business', label: 'Total business' },
  { key: 'collected', label: 'Collected' },
];

export default function SalespersonMatrix({ data, loading, onRowClick }) {
  const toast = useToast();
  const [metric, setMetric] = useState('business');
  const [hideEmpty, setHideEmpty] = useState(false);

  const rows = useMemo(() => {
    if (!data) return [];
    const value = (r) => Number(r[`${metric}_total`] || 0);
    return [...data.rows]
      .sort((a, b) => value(b) - value(a) || a.salesperson.localeCompare(b.salesperson))
      .filter((r) => !hideEmpty || value(r) > 0);
  }, [data, metric, hideEmpty]);

  if (loading) {
    return (
      <div className="p-4 space-y-3">
        <div className="h-16 skeleton rounded-xl" />
        <div className="h-10 skeleton w-full" />
        {[1, 2, 3, 4, 5, 6].map((i) => <div key={i} className="h-10 skeleton w-full" />)}
      </div>
    );
  }
  if (!data) return null;

  const { months, totals, range } = data;
  const metricLabel = METRICS.find((m) => m.key === metric)?.label || 'Total';
  const activePeople = data.rows.filter((r) => Number(r[`${metric}_total`] || 0) > 0).length;
  const collectionRate = Number(totals.business_total) > 0
    ? Math.round((Number(totals.collected_total) / Number(totals.business_total)) * 100)
    : 0;

  function exportCsv() {
    if (!rows.length) { toast.info('No data to export'); return; }
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [[
      'Salesperson',
      ...months.map((m) => m.label),
      `Overall ${metricLabel}`,
      'Overall enrollments',
    ].join(',')];
    rows.forEach((r) => {
      lines.push([
        r.salesperson,
        ...months.map((m) => Number(r[metric][m.key] || 0)),
        Number(r[`${metric}_total`] || 0),
        Number(r.enrollments_total || 0),
      ].map(esc).join(','));
    });
    lines.push([
      'Total',
      ...months.map((m) => Number(totals[metric][m.key] || 0)),
      Number(totals[`${metric}_total`] || 0),
      Number(totals.enrollments_total || 0),
    ].map(esc).join(','));
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `salesperson-${metric}-month-wise.csv`;
    a.click();
    toast.success('Month-wise salesperson report exported');
  }

  return (
    <div>
      <div className="flex flex-col gap-3 px-4 sm:px-5 py-3 border-b border-gray-100">
        <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500">
          <span className="inline-flex items-center gap-1.5 font-medium text-gray-700">
            <Users size={13} /> {range.label}
          </span>
          <span>{months.length} months</span>
          <span>·</span>
          <span>{activePeople} salespeople with {metric === 'business' ? 'business' : 'collections'}</span>
          <span>·</span>
          <span>Collected <b className="text-emerald-600">{collectionRate}%</b> of business</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1 bg-gray-100 p-1 rounded-lg">
              {METRICS.map((m) => (
                <button
                  key={m.key}
                  onClick={() => setMetric(m.key)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    metric === m.key ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs text-gray-500 select-none cursor-pointer">
              <input
                type="checkbox"
                checked={hideEmpty}
                onChange={(e) => setHideEmpty(e.target.checked)}
                className="rounded border-gray-300 text-primary-600 focus:ring-primary-500"
              />
              Hide zero rows
            </label>
          </div>
          <button onClick={exportCsv} className="btn-ghost flex items-center gap-1.5 text-xs">
            <Download size={14} /> Export CSV
          </button>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs">
          <span className="text-gray-500">Total business <b className="text-gray-900">{money(totals.business_total)}</b></span>
          <span className="text-gray-500">Collected <b className="text-emerald-600">{money(totals.collected_total)}</b></span>
          <span className="text-gray-500">Pending <b className="text-amber-600">{money(Math.max(Number(totals.business_total) - Number(totals.collected_total), 0))}</b></span>
          <span className="text-gray-500">Enrollments <b className="text-gray-900">{Number(totals.enrollments_total).toLocaleString('en-IN')}</b></span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 bg-gray-50/70">
              <th className="sticky left-0 z-20 bg-gray-50 text-left px-4 sm:px-5 py-3 text-[11px] font-semibold text-gray-500 uppercase tracking-wider whitespace-nowrap">
                Salesperson
              </th>
              {months.map((m) => (
                <th key={m.key} title={m.label} className="text-right px-3 py-3 text-[11px] font-semibold text-gray-500 uppercase tracking-wider whitespace-nowrap">
                  {m.label}
                </th>
              ))}
              <th className="text-right px-4 sm:px-5 py-3 text-[11px] font-semibold text-gray-700 uppercase tracking-wider whitespace-nowrap bg-gray-100/80">
                Overall
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const clickable = r.id !== 'unassigned';
              return (
                <tr
                  key={r.id}
                  onClick={clickable ? () => onRowClick?.(r) : undefined}
                  className={`border-b border-gray-50/80 ${clickable && onRowClick ? 'cursor-pointer hover:bg-gray-50/50' : ''}`}
                >
                  <td className="sticky left-0 z-10 bg-white px-4 sm:px-5 py-3 whitespace-nowrap shadow-[inset_-1px_0_0_#f3f4f6]">
                    <div className={`font-medium ${clickable ? 'text-primary-600' : 'text-gray-600'}`}>{r.salesperson}</div>
                    <div className="text-[11px] text-gray-400">
                      {Number(r.enrollments_total || 0).toLocaleString('en-IN')} {Number(r.enrollments_total || 0) === 1 ? 'enrollment' : 'enrollments'}
                    </div>
                  </td>
                  {months.map((m) => {
                    const value = Number(r[metric][m.key] || 0);
                    const text = compactMoney(value);
                    return (
                      <td key={m.key} className="text-right px-3 py-3 tabular-nums whitespace-nowrap" title={value ? money(value) : undefined}>
                        {text
                          ? <span className={metric === 'business' ? 'text-gray-700' : 'text-emerald-700'}>{text}</span>
                          : <span className="text-gray-200">—</span>}
                      </td>
                    );
                  })}
                  <td className="text-right px-4 sm:px-5 py-3 font-semibold text-gray-900 tabular-nums whitespace-nowrap bg-gray-50/40" title={money(r[`${metric}_total`])}>
                    {compactMoney(r[`${metric}_total`]) || <span className="text-gray-300">—</span>}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={months.length + 2} className="text-center py-10 text-sm text-gray-400">
                  No salesperson activity in this range
                </td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-gray-100 bg-gray-50">
              <td className="sticky left-0 z-10 bg-gray-50 px-4 sm:px-5 py-3 text-[11px] font-semibold text-gray-600 uppercase tracking-wider whitespace-nowrap">
                Overall total
              </td>
              {months.map((m) => {
                const value = Number(totals[metric][m.key] || 0);
                return (
                  <td key={m.key} className="text-right px-3 py-3 font-semibold text-gray-800 tabular-nums whitespace-nowrap" title={money(value)}>
                    {compactMoney(value) || <span className="text-gray-300">—</span>}
                  </td>
                );
              })}
              <td className="text-right px-4 sm:px-5 py-3 font-bold text-gray-900 tabular-nums whitespace-nowrap bg-gray-100/80">
                {money(totals[`${metric}_total`])}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="flex items-start gap-2 px-4 sm:px-5 py-3 border-t border-gray-100 text-[11px] text-gray-400">
        <Info size={13} className="mt-0.5 shrink-0" />
        <p>
          Total business is the total fee of enrollments booked in each month. Collected is approved payments
          in their collection month. Overall totals sum the months shown ({range.label}). Only months with recorded
          activity are displayed.
        </p>
      </div>
    </div>
  );
}
