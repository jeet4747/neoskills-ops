import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Award, CalendarRange, Download, TrendingUp, Users } from 'lucide-react';
import { api } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { Card, CardBody, CardHeader } from '../ui/Card';

function localDateString(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

const CHART_COLORS = ['#2563eb', '#7c3aed', '#0d9488', '#ea580c', '#db2777', '#65a30d', '#64748b'];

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
  const [rangeMode, setRangeMode] = useState('ytd');
  const [from, setFrom] = useState(`${today.slice(0, 4)}-01-01`);
  const [to, setTo] = useState(today);
  const [granularity, setGranularity] = useState('month');
  const [salesUserId, setSalesUserId] = useState('');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);

  const params = useMemo(() => ({
    granularity,
    ...(rangeMode === 'ytd' ? { from: `${today.slice(0, 4)}-01-01`, to: today } : {}),
    ...(rangeMode === 'all' ? { to: today } : {}),
    ...(rangeMode === 'custom' ? { from, to } : {}),
    ...(salesUserId ? { sales_user_id: salesUserId } : {}),
  }), [granularity, rangeMode, from, to, salesUserId, today]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api.reports.certificationNominations(params)
      .then((data) => { if (!cancelled) setReport(data); })
      .catch((error) => { if (!cancelled) toast.error(error.message || 'Failed to load certification nominations'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [params, toast]);

  const chartData = useMemo(() => {
    if (!report) return [];
    const topNames = report.rows.slice(0, 6).map((row) => row.certification);
    const grouped = new Map();
    for (const item of report.trend) {
      if (!grouped.has(item.period)) grouped.set(item.period, { period: item.period });
      const row = grouped.get(item.period);
      const key = topNames.includes(item.certification) ? item.certification : 'Other subjects';
      row[key] = (row[key] || 0) + Number(item.nominations || 0);
    }
    return [...grouped.values()];
  }, [report]);

  const chartKeys = useMemo(() => {
    if (!report) return [];
    const top = report.rows.slice(0, 6).map((row) => row.certification);
    return report.rows.some((row) => !top.includes(row.certification)) ? [...top, 'Other subjects'] : top;
  }, [report]);

  const summary = report?.summary || {};
  const rangeLabel = rangeMode === 'ytd' ? 'Year to date'
    : rangeMode === 'all' ? 'All time'
      : `${from || 'Start'} to ${to || 'Today'}`;

  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-5">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-gray-500">Date range</label>
            <select className="input-field text-xs py-2" value={rangeMode} onChange={(event) => setRangeMode(event.target.value)}>
              <option value="ytd">January 1 to today</option>
              <option value="all">All time</option>
              <option value="custom">Custom range</option>
            </select>
          </div>
          {rangeMode === 'custom' && <>
            <div><label className="mb-1 block text-[11px] font-medium text-gray-500">From</label><input type="date" className="input-field text-xs py-2" value={from} max={to || today} onChange={(event) => setFrom(event.target.value)} /></div>
            <div><label className="mb-1 block text-[11px] font-medium text-gray-500">To</label><input type="date" className="input-field text-xs py-2" value={to} min={from || undefined} max={today} onChange={(event) => setTo(event.target.value)} /></div>
          </>}
          <div>
            <label className="mb-1 block text-[11px] font-medium text-gray-500">Group by</label>
            <select className="input-field text-xs py-2" value={granularity} onChange={(event) => setGranularity(event.target.value)}><option value="month">Monthly</option><option value="year">Yearly</option></select>
          </div>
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
          <div><h3 className="font-semibold text-gray-900">Certification demand by {granularity === 'month' ? 'month' : 'year'}</h3><p className="mt-0.5 text-xs text-gray-400">{rangeLabel} · average includes zero-nomination months</p></div>
          <button type="button" onClick={() => downloadCsv(report?.rows || [])} disabled={!report?.rows?.length} className="btn-ghost inline-flex items-center gap-1.5 text-sm disabled:opacity-40"><Download size={14} />Export CSV</button>
        </CardHeader>
        <CardBody className="pt-0">
          {loading ? <div className="h-72 animate-pulse rounded-xl bg-gray-50" /> : chartData.length ? <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%"><BarChart data={chartData} margin={{ top: 8, right: 14, left: -18, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
              <XAxis dataKey="period" tick={{ fontSize: 11 }} interval={chartData.length > 14 ? Math.ceil(chartData.length / 12) : 0} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {chartKeys.map((key, index) => <Bar key={key} dataKey={key} stackId="nominations" fill={CHART_COLORS[index % CHART_COLORS.length]} radius={index === chartKeys.length - 1 ? [3, 3, 0, 0] : undefined} />)}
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
