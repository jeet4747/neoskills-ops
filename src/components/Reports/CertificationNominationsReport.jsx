import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Award, CalendarRange, Download, TrendingUp, Users } from 'lucide-react';
import { api } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { Card, CardBody, CardHeader } from '../ui/Card';

function localDateString(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

const CHART_COLORS = ['#2563eb', '#7c3aed', '#0d9488', '#ea580c', '#db2777', '#65a30d', '#64748b', '#0891b2', '#9333ea', '#ca8a04'];

function downloadCsv(rows) {
  if (!rows.length) return;
  const headers = ['Certification', 'Nominations', 'Share (%)', 'Monthly average'];
  const lines = [headers.join(','), ...rows.map((row) => [row.certification, row.nominations, row.share, row.monthly_average].map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(','))];
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
  link.download = 'certification-nominations.csv';
  link.click();
  URL.revokeObjectURL(link.href);
}

export default function CertificationNominationsReport() {
  const toast = useToast();
  const today = localDateString();
  const [rangeMode, setRangeMode] = useState('month');
  const [month, setMonth] = useState(today.slice(0, 7));
  const [year, setYear] = useState(today.slice(0, 4));
  const [from, setFrom] = useState(`${today.slice(0, 4)}-01-01`);
  const [to, setTo] = useState(today);
  const [salesUserId, setSalesUserId] = useState('');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);

  const params = useMemo(() => {
    const monthYear = Number(month.slice(0, 4));
    const monthNumber = Number(month.slice(5, 7));
    const monthLastDay = String(new Date(monthYear, monthNumber, 0).getDate()).padStart(2, '0');
    const monthEnd = month === today.slice(0, 7) ? today : `${month}-${monthLastDay}`;
    const yearEnd = year === today.slice(0, 4) ? today : `${year}-12-31`;
    return ({
    granularity: rangeMode === 'year' ? 'year' : 'month',
    ...(rangeMode === 'month' ? { from: `${month}-01`, to: monthEnd } : {}),
    ...(rangeMode === 'year' ? { from: `${year}-01-01`, to: yearEnd } : {}),
    ...(rangeMode === 'all' ? { to: today } : {}),
    ...(rangeMode === 'custom' ? { from, to } : {}),
    ...(salesUserId ? { sales_user_id: salesUserId } : {}),
    });
  }, [rangeMode, month, year, from, to, salesUserId, today]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api.reports.certificationNominations(params)
      .then((data) => { if (!cancelled) setReport(data); })
      .catch((error) => { if (!cancelled) toast.error(error.message || 'Failed to load certification nominations'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [params, toast]);

  const summary = report?.summary || {};
  const rangeLabel = rangeMode === 'month' ? new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
    : rangeMode === 'year' ? year
      : rangeMode === 'all' ? 'All time'
        : `${from || 'Start'} to ${to || 'Today'}`;

  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-gray-500">Report period</label>
            <select className="input-field text-xs py-2" value={rangeMode} onChange={(event) => setRangeMode(event.target.value)}>
              <option value="month">Monthly report</option>
              <option value="year">Yearly report</option>
              <option value="all">All time</option>
              <option value="custom">Custom range</option>
            </select>
          </div>
          {rangeMode === 'month' && <>
            <div><label className="mb-1 block text-[11px] font-medium text-gray-500">Select year</label><select className="input-field text-xs py-2" value={month.slice(0, 4)} onChange={(event) => setMonth(`${event.target.value}-${month.slice(5, 7)}`)}>{[...new Set([today.slice(0, 4), ...(report?.years || []).map(String)])].sort((a, b) => Number(b) - Number(a)).map((optionYear) => <option key={optionYear}>{optionYear}</option>)}</select></div>
            <div><label className="mb-1 block text-[11px] font-medium text-gray-500">Select month</label><select className="input-field text-xs py-2" value={month.slice(5, 7)} onChange={(event) => setMonth(`${month.slice(0, 4)}-${event.target.value}`)}>{Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0')).map((monthNumber) => <option key={monthNumber} value={monthNumber}>{new Date(2000, Number(monthNumber) - 1, 1).toLocaleDateString('en-IN', { month: 'long' })}</option>)}</select></div>
          </>}
          {rangeMode === 'year' && <div><label className="mb-1 block text-[11px] font-medium text-gray-500">Select year</label><select className="input-field text-xs py-2" value={year} onChange={(event) => setYear(event.target.value)}>{[...new Set([today.slice(0, 4), ...(report?.years || []).map(String)])].sort((a, b) => Number(b) - Number(a)).map((optionYear) => <option key={optionYear}>{optionYear}</option>)}</select></div>}
          {rangeMode === 'custom' && <>
            <div><label className="mb-1 block text-[11px] font-medium text-gray-500">From</label><input type="date" className="input-field text-xs py-2" value={from} max={to || today} onChange={(event) => setFrom(event.target.value)} /></div>
            <div><label className="mb-1 block text-[11px] font-medium text-gray-500">To</label><input type="date" className="input-field text-xs py-2" value={to} min={from || undefined} max={today} onChange={(event) => setTo(event.target.value)} /></div>
          </>}
          <div>
            <label className="mb-1 block text-[11px] font-medium text-gray-500">POC</label>
            <select className="input-field text-xs py-2" value={salesUserId} onChange={(event) => setSalesUserId(event.target.value)}><option value="">All POCs</option>{(report?.pocs || []).map((poc) => <option key={poc.id} value={poc.id}>{poc.name}</option>)}</select>
          </div>
        </CardBody>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card><CardBody className="flex items-center gap-3 p-4"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600"><Users size={19} /></span><div><p className="text-[11px] font-medium text-gray-500">Total nominations</p><p className="text-xl font-bold text-gray-900">{loading ? '—' : Number(summary.total_nominations || 0).toLocaleString()}</p></div></CardBody></Card>
        <Card><CardBody className="flex items-center gap-3 p-4"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-600"><Award size={19} /></span><div className="min-w-0"><p className="text-[11px] font-medium text-gray-500">Top certification</p><p className="truncate text-base font-bold text-gray-900">{loading ? '—' : summary.top_certification || 'No nominations'}</p></div></CardBody></Card>
        <Card><CardBody className="flex items-center gap-3 p-4"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-600"><TrendingUp size={19} /></span><div><p className="text-[11px] font-medium text-gray-500">Monthly average</p><p className="text-xl font-bold text-gray-900">{loading ? '—' : Number(summary.monthly_average || 0).toLocaleString()}</p></div></CardBody></Card>
        <Card><CardBody className="flex items-center gap-3 p-4"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-50 text-orange-600"><CalendarRange size={19} /></span><div><p className="text-[11px] font-medium text-gray-500">Range covered</p><p className="text-xl font-bold text-gray-900">{loading ? '—' : `${Number(summary.months_in_range || 0)} months`}</p></div></CardBody></Card>
      </div>

      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-2">
          <div><h3 className="font-semibold text-gray-900">Nominations by certification</h3><p className="mt-0.5 text-xs text-gray-400">{rangeLabel} · horizontal bars rank subjects by nomination count</p></div>
          <button type="button" onClick={() => downloadCsv(report?.rows || [])} disabled={!report?.rows?.length} className="btn-ghost inline-flex items-center gap-1.5 text-sm disabled:opacity-40"><Download size={14} />Export CSV</button>
        </CardHeader>
        <CardBody className="pt-0">
          {loading ? <div className="h-72 animate-pulse rounded-xl bg-gray-50" /> : report?.rows?.length ? <div className="w-full" style={{ height: Math.max(270, report.rows.length * 42) }}>
            <ResponsiveContainer width="100%" height="100%"><BarChart data={report.rows} layout="vertical" margin={{ top: 8, right: 30, left: 8, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e5e7eb" />
              <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
              <YAxis type="category" dataKey="certification" width={160} tick={{ fontSize: 11, fill: '#475569' }} tickLine={false} axisLine={false} />
              <Tooltip formatter={(value) => [Number(value).toLocaleString(), 'Nominations']} />
              <Bar dataKey="nominations" name="Nominations" radius={[0, 7, 7, 0]} barSize={24}>
                {report.rows.map((row, index) => <Cell key={row.certification} fill={CHART_COLORS[index % CHART_COLORS.length]} />)}
                <LabelList dataKey="nominations" position="right" style={{ fill: '#334155', fontSize: 11, fontWeight: 600 }} />
              </Bar>
            </BarChart></ResponsiveContainer>
          </div> : <div className="py-16 text-center text-sm text-gray-500">No nominations found for this range.</div>}
        </CardBody>
      </Card>

      <Card>
        <CardHeader className="flex items-center justify-between"><div><h3 className="font-semibold text-gray-900">Certification ranking</h3><p className="mt-0.5 text-xs text-gray-400">{rangeLabel} · {report?.summary?.months_in_range || 0} months</p></div></CardHeader>
        <CardBody className="p-0">
          {loading ? <div className="space-y-2 p-4">{[0, 1, 2, 3].map((index) => <div key={index} className="h-10 animate-pulse rounded bg-gray-50" />)}</div> : report?.rows?.length ? <div className="overflow-x-auto"><table className="w-full min-w-[600px] text-left text-sm"><thead><tr className="border-b border-gray-100 bg-gray-50/70 text-[11px] uppercase tracking-wide text-gray-500"><th className="px-4 py-3 font-semibold">#</th><th className="px-4 py-3 font-semibold">Certification / subject</th><th className="px-4 py-3 text-right font-semibold">Nominations</th><th className="px-4 py-3 text-right font-semibold">Share</th><th className="px-4 py-3 text-right font-semibold">Monthly average</th></tr></thead><tbody>{report.rows.map((row, index) => <tr key={row.certification} className="border-b border-gray-50 last:border-0 hover:bg-gray-50/60"><td className="px-4 py-3 text-gray-400">{index + 1}</td><td className="px-4 py-3 font-semibold text-gray-800">{row.certification}</td><td className="px-4 py-3 text-right font-bold text-gray-900">{Number(row.nominations).toLocaleString()}</td><td className="px-4 py-3 text-right text-gray-600">{Number(row.share).toLocaleString()}%</td><td className="px-4 py-3 text-right text-gray-600">{Number(row.monthly_average).toLocaleString()}</td></tr>)}</tbody></table></div> : <div className="py-12 text-center text-sm text-gray-500">No nominations found for this range.</div>}
        </CardBody>
      </Card>
    </div>
  );
}
