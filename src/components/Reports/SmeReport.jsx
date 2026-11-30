import { Fragment, useState } from 'react';
import { ChevronDown, ChevronRight, Download, FileText, Search, Star } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { Card, CardHeader, CardBody } from '../ui/Card';

const num = (v) => Number(v || 0).toLocaleString('en-IN');
const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`;

function dateLabel(value) {
  if (!value) return '-';
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? String(value)
    : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export default function SmeReport({ data, loading }) {
  const toast = useToast();
  const [expanded, setExpanded] = useState(null);
  const [search, setSearch] = useState('');
  const [finalOnly, setFinalOnly] = useState(false);

  if (loading) {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => <div key={i} className="h-20 skeleton rounded-2xl" />)}
        </div>
        <div className="h-12 skeleton w-full" />
        {[1, 2, 3, 4, 5].map((i) => <div key={i} className="h-10 skeleton w-full" />)}
      </div>
    );
  }

  if (!data) return null;

  const q = search.trim().toLowerCase();
  const modules = (data.modules || []).filter((m) =>
    (!finalOnly || m.is_canonical)
    && (!q
      || m.module.toLowerCase().includes(q)
      || m.sme_name.toLowerCase().includes(q)
      || (m.variants || []).some((v) => v.toLowerCase().includes(q))
      || (m.people || []).some((p) => p.name.toLowerCase().includes(q))));
  const summary = data.summary || { modules: 0, enrollments: 0, nominations: 0, confirmed: 0 };
  const people = data.people || [];

  function toggle(key) {
    setExpanded((current) => (current === key ? null : key));
  }

  function exportCsv() {
    if (!modules.length) { toast.info('No data to export'); return; }
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [[
      'Level', 'Module', 'Final List', 'Variants', 'SME', 'SME Score', 'Total Enrollments',
      'Total Nominations', 'Total Confirmed', 'Person', 'Person Enrollments',
      'Person Nominations', 'Person Confirmed', 'Person Score', 'Is SME',
      'Student', 'Phone', 'Module As Entered', 'Enrolled On', 'Last Payment',
      'Total Fee', 'Received', 'Pending',
    ].join(',')];
    modules.forEach((m) => {
      (m.people || []).forEach((p) => {
        lines.push([
          'Contributor', m.module, m.is_canonical ? 'Yes' : 'No', (m.variants || []).join(' | '),
          m.sme_name, m.sme_score, m.total_enrollments, m.total_nominations,
          m.total_confirmed, p.name, p.enrollments, p.nominations, p.confirmed, p.score,
          p.is_sme ? 'Yes' : 'No', '', '', '', '', '', '', '', '',
        ].map(esc).join(','));
      });
      (m.sme_enrollments || []).forEach((e) => {
        lines.push([
          'SME Enrollment', m.module, m.is_canonical ? 'Yes' : 'No', '', m.sme_name, '', '', '', '',
          '', '', '', '', '', '', e.student_name, e.phone, e.course_name, e.enrolled_on,
          e.last_payment_date || '', e.total_amount, e.paid, e.pending,
        ].map(esc).join(','));
      });
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'sme-modules.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast.success('SME report exported');
  }

  const headCls = 'text-left px-3 sm:px-5 py-3 text-[11px] sm:text-xs font-semibold text-gray-500 uppercase tracking-wider whitespace-nowrap';
  const cellCls = 'px-3 sm:px-5 py-3 whitespace-nowrap';

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-gray-100 rounded-2xl p-4">
          <p className="text-[11px] text-gray-400 uppercase tracking-wider">Modules</p>
          <p className="text-base font-semibold text-gray-900 mt-1">{num(summary.modules)}</p>
        </div>
        <div className="bg-white border border-gray-100 rounded-2xl p-4">
          <p className="text-[11px] text-gray-400 uppercase tracking-wider">Enrollments</p>
          <p className="text-base font-semibold text-gray-900 mt-1">{num(summary.enrollments)}</p>
        </div>
        <div className="bg-white border border-gray-100 rounded-2xl p-4">
          <p className="text-[11px] text-gray-400 uppercase tracking-wider">Nominations</p>
          <p className="text-base font-semibold text-gray-900 mt-1">{num(summary.nominations)}</p>
        </div>
        <div className="bg-white border border-gray-100 rounded-2xl p-4">
          <p className="text-[11px] text-gray-400 uppercase tracking-wider">Confirmed (Sessions)</p>
          <p className="text-base font-semibold text-gray-900 mt-1">{num(summary.confirmed)}</p>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-gray-900">Subject Matter Experts by Module</h3>
            <p className="text-xs text-gray-400 mt-0.5">All-time data · {num(data.canonical_modules || 0)} final modules · numbers are summed across variants before the SME is chosen</p>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-gray-500 cursor-pointer whitespace-nowrap">
              <input type="checkbox" className="accent-primary-600" checked={finalOnly}
                onChange={(e) => { setFinalOnly(e.target.checked); setExpanded(null); }} />
              Final list only
            </label>
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input className="input-field text-xs py-2 pl-8 w-48" placeholder="Search module / person"
                value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <button onClick={exportCsv} className="btn-ghost flex items-center gap-1.5 text-sm">
              <Download size={14} /> Export CSV
            </button>
          </div>
        </CardHeader>
        <CardBody className="p-0">
          {modules.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-50">
                    <th className={headCls}>Module</th>
                    <th className={headCls}>SME</th>
                    <th className={headCls}>Score</th>
                    <th className={headCls}>Enrollments</th>
                    <th className={headCls}>Nominations</th>
                    <th className={headCls}>Confirmed</th>
                    <th className={headCls}>Contributors</th>
                  </tr>
                </thead>
                <tbody>
                  {modules.map((m) => {
                    const isOpen = expanded === m.key;
                    return (
                      <Fragment key={m.key}>
                        <tr onClick={() => toggle(m.key)}
                          className="border-b border-gray-50 text-sm text-gray-700 cursor-pointer hover:bg-gray-50/70 transition-colors">
                          <td className={cellCls}>
                            <span className="inline-flex items-center gap-1.5 font-medium">
                              {isOpen ? <ChevronDown size={14} className="text-gray-400" /> : <ChevronRight size={14} className="text-gray-400" />}
                              {m.module}
                              {m.is_canonical && <span className="px-1.5 py-0.5 rounded bg-primary-50 text-primary-600 text-[9px] font-bold uppercase tracking-wide">Final</span>}
                              {m.is_other && <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-600 text-[9px] font-bold uppercase tracking-wide">Other</span>}
                            </span>
                          </td>
                          <td className={cellCls}>
                            <span className="inline-flex items-center gap-1.5 text-primary-600 font-semibold">
                              <Star size={13} className="fill-current" /> {m.sme_name}
                            </span>
                          </td>
                          <td className={cellCls}><span className="font-semibold text-gray-900">{num(m.sme_score)}</span></td>
                          <td className={cellCls}>{num(m.total_enrollments)}</td>
                          <td className={cellCls}>{num(m.total_nominations)}</td>
                          <td className={cellCls}>{num(m.total_confirmed)}</td>
                          <td className={cellCls}>{num((m.people || []).length)}</td>
                        </tr>
                        {isOpen && (
                          <tr className="border-b border-gray-100 bg-gray-50/70">
                            <td colSpan={7} className="px-3 sm:px-5 py-3">
                              <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-2">
                                Contributors — {m.module}
                              </p>
                              {(m.variants || []).length > 1 && (
                                <p className="text-[11px] text-gray-400 mb-3 leading-relaxed">
                                  <span className="font-semibold uppercase tracking-wide">Merged variants ({m.variants.length}): </span>
                                  {m.variants.slice(0, 15).join(' · ')}
                                  {m.variants.length > 15 && ` · +${m.variants.length - 15} more`}
                                </p>
                              )}
                              <div className="overflow-x-auto">
                                <table className="w-full text-xs">
                                  <thead>
                                    <tr className="text-gray-500 uppercase tracking-wider">
                                      <th className="text-left py-2 pr-4">Person</th>
                                      <th className="text-right py-2 pr-4">Enrollments</th>
                                      <th className="text-right py-2 pr-4">Nominations</th>
                                      <th className="text-right py-2 pr-4">Confirmed</th>
                                      <th className="text-right py-2">Score</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {(m.people || []).map((p) => (
                                      <tr key={`${m.key}-${p.user_id ?? 'na'}`} className="border-t border-gray-100 text-gray-700">
                                        <td className="py-2 pr-4 font-medium">
                                          {p.name}
                                          {p.is_sme && <span className="ml-2 px-1.5 py-0.5 rounded bg-primary-50 text-primary-600 text-[9px] font-bold uppercase tracking-wide">SME</span>}
                                        </td>
                                        <td className="py-2 pr-4 text-right">{num(p.enrollments)}</td>
                                        <td className="py-2 pr-4 text-right">{num(p.nominations)}</td>
                                        <td className="py-2 pr-4 text-right">{num(p.confirmed)}</td>
                                        <td className="py-2 text-right font-semibold">{num(p.score)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>

                              <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider mt-4 mb-2">
                                SME enrolments — {m.sme_name} ({num(m.sme_enrollment_count || (m.sme_enrollments || []).length)})
                              </p>
                              {(m.sme_enrollments || []).length > 0 ? (
                                <div className="overflow-x-auto">
                                  <table className="w-full text-xs">
                                    <thead>
                                      <tr className="text-gray-500 uppercase tracking-wider">
                                        <th className="text-left py-2 pr-4">Student</th>
                                        <th className="text-left py-2 pr-4">Phone</th>
                                        <th className="text-left py-2 pr-4">Module (as entered)</th>
                                        <th className="text-left py-2 pr-4">Enrolled</th>
                                        <th className="text-left py-2 pr-4">Last Payment</th>
                                        <th className="text-right py-2 pr-4">Total Fee</th>
                                        <th className="text-right py-2 pr-4">Received</th>
                                        <th className="text-right py-2">Pending</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {m.sme_enrollments.map((e) => (
                                        <tr key={e.id} className="border-t border-gray-100 text-gray-700">
                                          <td className="py-2 pr-4 font-medium">{e.student_name}</td>
                                          <td className="py-2 pr-4">{e.phone}</td>
                                          <td className="py-2 pr-4">{e.course_name}</td>
                                          <td className="py-2 pr-4">{dateLabel(e.enrolled_on)}</td>
                                          <td className="py-2 pr-4">{dateLabel(e.last_payment_date)}</td>
                                          <td className="py-2 pr-4 text-right">{money(e.total_amount)}</td>
                                          <td className="py-2 pr-4 text-right text-emerald-600">{money(e.paid)}</td>
                                          <td className="py-2 text-right text-amber-600 font-semibold">{money(e.pending)}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              ) : (
                                <p className="text-xs text-gray-400">No direct enrollments recorded for this SME.</p>
                              )}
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
              <h3 className="text-sm font-medium text-gray-500 mb-1">No module data</h3>
              <p className="text-xs text-gray-400">SME data will appear as enrollments and nominations are recorded</p>
            </div>
          )}
        </CardBody>
      </Card>

      {people.length > 0 && (
        <Card>
          <CardHeader>
            <h3 className="font-semibold text-gray-900">Top Contributors Overall</h3>
          </CardHeader>
          <CardBody className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-50">
                    <th className={headCls}>Person</th>
                    <th className={headCls}>Modules</th>
                    <th className={headCls}>Enrollments</th>
                    <th className={headCls}>Nominations</th>
                    <th className={headCls}>Confirmed</th>
                    <th className={headCls}>Score</th>
                  </tr>
                </thead>
                <tbody>
                  {people.slice(0, 15).map((p) => (
                    <tr key={p.user_id ?? 'na'} className="border-b border-gray-50 text-sm text-gray-700">
                      <td className={`${cellCls} font-medium`}>{p.name}</td>
                      <td className={cellCls}>{num(p.modules)}</td>
                      <td className={cellCls}>{num(p.enrollments)}</td>
                      <td className={cellCls}>{num(p.nominations)}</td>
                      <td className={cellCls}>{num(p.confirmed)}</td>
                      <td className={`${cellCls} font-semibold text-gray-900`}>{num(p.score)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
