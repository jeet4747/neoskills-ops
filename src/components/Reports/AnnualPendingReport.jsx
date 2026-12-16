import { Fragment, useState } from 'react';
import { ChevronDown, ChevronRight, Download, FileText } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { Card, CardHeader, CardBody } from '../ui/Card';

const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`;
const num = (v) => Number(v || 0).toLocaleString('en-IN');

function dateLabel(value) {
  if (!value) return '-';
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? String(value)
    : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function rowKey(r) {
  return `${r.yr}-${r.is_company ? 'company' : (r.sales_user_id ?? 'unassigned')}`;
}

export default function AnnualPendingReport({ data, loading }) {
  const toast = useToast();
  const [year, setYear] = useState('all');
  const [expanded, setExpanded] = useState(null);

  if (loading) {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[1, 2, 3, 4, 5].map((i) => <div key={i} className="h-20 skeleton rounded-2xl" />)}
        </div>
        <div className="h-12 skeleton w-full" />
        {[1, 2, 3, 4, 5].map((i) => <div key={i} className="h-10 skeleton w-full" />)}
      </div>
    );
  }

  if (!data) return null;

  const rows = year === 'all'
    ? data.rows
    : data.rows.filter((r) => String(r.yr) === String(year));
  const summary = year === 'all'
    ? data.overall
    : (data.company.find((c) => String(c.yr) === String(year)) || data.overall);

  function toggle(r) {
    const key = rowKey(r);
    setExpanded((current) => (current === key ? null : key));
  }

  function exportCsv() {
    if (!rows.length) { toast.info('No data to export'); return; }
    const lines = [['Level', 'Year', 'Salesperson', 'Student', 'Phone', 'Course', 'Enrolled On', 'Last Payment', 'Enrollments', 'Pending Enrollments', 'Total Fee', 'Collected', 'Pending'].join(',')];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    rows.forEach((r) => {
      lines.push(['Summary', r.yr, r.salesperson, '', '', '', '', '', r.enrollments, r.pending_enrollments, r.total_amount, r.collected, r.pending].map(esc).join(','));
      (r.details || []).forEach((d) => {
        lines.push(['Detail', r.yr, r.salesperson, d.student_name, d.phone, d.course_name, d.enrolled_on, d.last_payment_date, '', '', d.total_amount, d.paid, d.pending].map(esc).join(','));
      });
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `annual-pending-payments${year === 'all' ? '' : `-${year}`}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast.success('Annual pending payments exported');
  }

  const headCls = 'text-left px-3 sm:px-5 py-3 text-[11px] sm:text-xs font-semibold text-gray-500 uppercase tracking-wider whitespace-nowrap';
  const cellCls = 'px-3 sm:px-5 py-3 whitespace-nowrap';

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white border border-gray-100 rounded-2xl p-4">
          <p className="text-[11px] text-gray-400 uppercase tracking-wider">Reporting Since</p>
          <p className="text-base font-semibold text-gray-900 mt-1">{dateLabel(data.range?.from_date)}</p>
        </div>
        <div className="bg-white border border-gray-100 rounded-2xl p-4">
          <p className="text-[11px] text-gray-400 uppercase tracking-wider">Through</p>
          <p className="text-base font-semibold text-gray-900 mt-1">{dateLabel(data.range?.to_date)}</p>
        </div>
        <div className="bg-white border border-gray-100 rounded-2xl p-4">
          <p className="text-[11px] text-gray-400 uppercase tracking-wider">Enrollments</p>
          <p className="text-base font-semibold text-gray-900 mt-1">{num(summary.enrollments)}</p>
        </div>
        <div className="bg-white border border-gray-100 rounded-2xl p-4">
          <p className="text-[11px] text-gray-400 uppercase tracking-wider">Pending Enrollments</p>
          <p className="text-base font-semibold text-amber-600 mt-1">{num(summary.pending_enrollments)}</p>
        </div>
        <div className="bg-white border border-gray-100 rounded-2xl p-4">
          <p className="text-[11px] text-gray-400 uppercase tracking-wider">{year === 'all' ? 'Company Pending' : `${year} Pending`}</p>
          <p className="text-base font-semibold text-amber-600 mt-1">{money(summary.pending)}</p>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-gray-900">Annual Pending Payments</h3>
            <p className="text-xs text-gray-400 mt-0.5">Year-wise pending from inception · click a row for enrolment details</p>
          </div>
          <div className="flex items-center gap-2">
            <select className="input-field text-xs py-2 w-36" value={year} onChange={(e) => { setYear(e.target.value); setExpanded(null); }}>
              <option value="all">All Years</option>
              {(data.years || []).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            <button onClick={exportCsv} className="btn-ghost flex items-center gap-1.5 text-sm">
              <Download size={14} /> Export CSV
            </button>
          </div>
        </CardHeader>
        <CardBody className="p-0">
          {rows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-50">
                    <th className={headCls}>Year</th>
                    <th className={headCls}>Salesperson</th>
                    <th className={headCls}>Enrollments</th>
                    <th className={headCls}>Pending Enrollments</th>
                    <th className={headCls}>Total Fee</th>
                    <th className={headCls}>Collected</th>
                    <th className={headCls}>Pending</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const key = rowKey(r);
                    const isOpen = expanded === key;
                    const canExpand = (r.details || []).length > 0;
                    return (
                      <Fragment key={key}>
                        <tr
                          onClick={() => canExpand && toggle(r)}
                          className={`border-b border-gray-50 text-sm transition-colors ${r.is_company ? 'bg-primary-50/60 font-semibold text-gray-900' : 'text-gray-700'} ${canExpand ? 'cursor-pointer hover:bg-gray-50/70' : ''}`}
                        >
                          <td className={cellCls}>{r.yr}</td>
                          <td className={cellCls}>
                            <span className="inline-flex items-center gap-1.5">
                              {canExpand ? (isOpen ? <ChevronDown size={14} className="text-gray-400" /> : <ChevronRight size={14} className="text-gray-400" />) : <span className="w-3.5" />}
                              {r.salesperson}
                            </span>
                          </td>
                          <td className={cellCls}>{num(r.enrollments)}</td>
                          <td className={cellCls}>{num(r.pending_enrollments)}</td>
                          <td className={cellCls}>{money(r.total_amount)}</td>
                          <td className={cellCls}><span className="text-emerald-600">{money(r.collected)}</span></td>
                          <td className={cellCls}><span className="text-amber-600 font-semibold">{money(r.pending)}</span></td>
                        </tr>
                        {isOpen && canExpand && (
                          <tr className="border-b border-gray-100 bg-gray-50/70">
                            <td colSpan={7} className="px-3 sm:px-5 py-3">
                              <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-2">
                                Pending enrolments — {r.salesperson} ({r.yr})
                              </p>
                              <div className="overflow-x-auto">
                                <table className="w-full text-xs">
                                  <thead>
                                    <tr className="text-gray-500 uppercase tracking-wider">
                                      <th className="text-left py-2 pr-4">Student</th>
                                      <th className="text-left py-2 pr-4">Phone</th>
                                      <th className="text-left py-2 pr-4">Course</th>
                                      <th className="text-left py-2 pr-4">Enrolled</th>
                                      <th className="text-left py-2 pr-4">Last Payment</th>
                                      <th className="text-right py-2 pr-4">Total Fee</th>
                                      <th className="text-right py-2">Received</th>
                                      <th className="text-right py-2 pl-4">Pending</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {r.details.map((d, i) => (
                                      <tr key={i} className="border-t border-gray-100 text-gray-700">
                                        <td className="py-2 pr-4 font-medium">{d.student_name || '-'}</td>
                                        <td className="py-2 pr-4">{d.phone || '-'}</td>
                                        <td className="py-2 pr-4">{d.course_name || '-'}</td>
                                        <td className="py-2 pr-4">{dateLabel(d.enrolled_on)}</td>
                                        <td className="py-2 pr-4">{dateLabel(d.last_payment_date)}</td>
                                        <td className="py-2 pr-4 text-right">{money(d.total_amount)}</td>
                                        <td className="py-2 text-right text-emerald-600">{money(d.paid)}</td>
                                        <td className="py-2 pl-4 text-right text-amber-600 font-semibold">{money(d.pending)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-center py-12">
              <div className="w-14 h-14 bg-gray-100 rounded-2xl flex items-center justify-center mx-auto mb-3">
                <FileText size={28} className="text-gray-300" />
              </div>
              <h3 className="text-sm font-medium text-gray-500 mb-1">No pending payments</h3>
              <p className="text-xs text-gray-400">Annual data will appear here as enrollments are recorded</p>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
