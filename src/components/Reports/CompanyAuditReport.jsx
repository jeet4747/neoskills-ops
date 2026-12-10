import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  Building2, ChevronDown, ChevronRight, Download, FileSpreadsheet, FileText, Search,
} from 'lucide-react';
import { api } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { Card, CardBody, CardHeader } from '../ui/Card';

const num = (v) => Number(v || 0).toLocaleString('en-IN');
const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

function dateLabel(value) {
  if (!value) return '-';
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? String(value)
    : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

const headCls = 'text-left px-3 py-2.5 text-[11px] font-semibold text-gray-500 uppercase tracking-wider whitespace-nowrap';
const cellCls = 'px-3 py-2.5 whitespace-nowrap';

function CompanyCard({ company, active, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={company.address || undefined}
      className={`rounded-2xl border p-4 text-left transition ${
        active ? 'border-primary-300 bg-primary-50/60 ring-1 ring-primary-200' : 'border-gray-100 bg-white hover:border-gray-200'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-gray-900">{company.name}</p>
          <p className="mt-0.5 text-[11px] text-gray-400">{num(company.totals.invoices)} invoices</p>
          <p className="mt-0.5 truncate text-[10px] text-gray-500">
            {company.gstin ? `GSTIN ${company.gstin}` : company.pan ? `PAN ${company.pan}` : 'GSTIN not recorded'}
          </p>
        </div>
        <Building2 size={16} className={active ? 'text-primary-600' : 'text-gray-300'} />
      </div>
      <p className="mt-2 text-lg font-bold text-gray-900">{money(company.totals.total)}</p>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]">
        <span className="text-emerald-600">Received {money(company.totals.received)}</span>
        <span className="text-amber-600">Balance {money(company.totals.balance)}</span>
      </div>
    </button>
  );
}

function GstCard({ gst, active, onClick }) {
  if (!gst) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      title={gst.address || undefined}
      className={`rounded-2xl border p-4 text-left transition ${
        active ? 'border-primary-300 bg-primary-50/60 ring-1 ring-primary-200' : 'border-gray-100 bg-white hover:border-gray-200'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-gray-900">GST — {gst.entity_name}</p>
          <p className="mt-0.5 text-[11px] text-gray-400">{num(gst.totals.invoices)} GST invoices</p>
          <p className="mt-0.5 truncate text-[10px] text-gray-500">GSTIN {gst.gstin || 'Not recorded'}</p>
        </div>
        <FileText size={16} className={active ? 'text-primary-600' : 'text-gray-300'} />
      </div>
      <p className="mt-2 text-lg font-bold text-gray-900">{money(gst.totals.total)}</p>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]">
        <span className="text-emerald-600">Received {money(gst.totals.received)}</span>
        <span className="text-amber-600">Balance {money(gst.totals.balance)}</span>
      </div>
    </button>
  );
}

function GstRegister({ gst, rows, totals }) {
  if (!rows.length) {
    return (
      <div className="py-12 text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gray-100">
          <FileText size={28} className="text-gray-300" />
        </div>
        <h3 className="mb-1 text-sm font-medium text-gray-500">No GST invoices in this period</h3>
        <p className="text-xs text-gray-400">Change the date range or clear the search to see GST invoices.</p>
      </div>
    );
  }

  return (
    <>
      <div className="max-h-[620px] overflow-auto [scrollbar-width:thin]">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-white">
            <tr className="border-b border-gray-100">
              <th className={headCls}>Invoice</th>
              <th className={headCls}>Date</th>
              <th className={headCls}>Customer</th>
              <th className={`${headCls} text-right`}>Taxable</th>
              <th className={`${headCls} text-right`}>GST</th>
              <th className={`${headCls} text-right`}>Total</th>
              <th className={`${headCls} text-right`}>Received</th>
              <th className={`${headCls} text-right`}>Balance</th>
              <th className={headCls}>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-gray-50 text-gray-700">
                <td className={cellCls}>
                  <span className="font-medium text-gray-900">{r.invoice_number}</span>
                  {r.company && <span className="mt-0.5 block text-[10px] uppercase tracking-wide text-gray-400">{r.company}</span>}
                </td>
                <td className={cellCls}>{dateLabel(r.invoice_date)}</td>
                <td className={`${cellCls} font-medium text-gray-900`}>{r.customer_name || '-'}</td>
                <td className={`${cellCls} text-right tabular-nums`}>{money(r.subtotal)}</td>
                <td className={`${cellCls} text-right tabular-nums`}>{money(r.tax_amount)}</td>
                <td className={`${cellCls} text-right font-semibold tabular-nums text-gray-900`}>{money(r.total_amount)}</td>
                <td className={`${cellCls} text-right tabular-nums text-emerald-600`}>{money(r.received_amount)}</td>
                <td className={`${cellCls} text-right font-semibold tabular-nums ${r.balance_amount > 0 ? 'text-amber-600' : 'text-gray-400'}`}>
                  {money(r.balance_amount)}
                </td>
                <td className={cellCls}>
                  <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                    r.status === 'paid' ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'
                  }`}>
                    {r.status || '-'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="sticky bottom-0 bg-white">
            <tr className="border-t-2 border-gray-200 text-xs font-semibold text-gray-900">
              <td className="px-3 py-3" colSpan={3}>{num(totals.invoices)} GST invoices</td>
              <td className="px-3 py-3 text-right tabular-nums">{money(totals.taxable)}</td>
              <td className="px-3 py-3 text-right tabular-nums">{money(totals.tax)}</td>
              <td className="px-3 py-3 text-right tabular-nums">{money(totals.total)}</td>
              <td className="px-3 py-3 text-right tabular-nums text-emerald-600">{money(totals.received)}</td>
              <td className="px-3 py-3 text-right tabular-nums text-amber-600">{money(totals.balance)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-4 py-2.5 text-[11px] text-gray-400">
        <span>GST invoices from the GST Invoices module, filtered by the selected period.</span>
        <span>GSTIN {gst?.gstin || '—'} · SAC {gst?.sac || '—'}</span>
      </div>
    </>
  );
}

export default function CompanyAuditReport() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [activeCompany, setActiveCompany] = useState('all');
  const [expanded, setExpanded] = useState(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = {};
    if (from) params.from = from;
    if (to) params.to = to;
    api.reports.companyAudit(params)
      .then((d) => { if (!cancelled) setData(d); })
      .catch((e) => { if (!cancelled) toast.error(e.message || 'Failed to load company audit report'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [from, to, toast]);

  useEffect(() => { setExpanded(null); }, [activeCompany, search]);

  const companies = data?.companies || [];
  const visibleCompanies = activeCompany === 'all'
    ? companies
    : companies.filter((c) => c.key === activeCompany);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleCompanies.flatMap((c) => c.rows.filter((r) =>
      !q
      || r.invoice_number?.toLowerCase().includes(q)
      || r.customer_name?.toLowerCase().includes(q)
      || r.course?.toLowerCase().includes(q)
      || r.salesperson?.toLowerCase().includes(q)
      || r.phone?.includes(q)
    ).map((r) => ({ ...r, companyName: c.name })));
  }, [visibleCompanies, search]);

  const totals = useMemo(() => rows.reduce((acc, r) => ({
    invoices: acc.invoices + 1,
    taxable: acc.taxable + r.subtotal,
    tax: acc.tax + r.tax_amount,
    total: acc.total + r.total_amount,
    received: acc.received + r.received_amount,
    balance: acc.balance + r.balance_amount,
  }), { invoices: 0, taxable: 0, tax: 0, total: 0, received: 0, balance: 0 }), [rows]);

  const gstForFilter = data?.gst;
  const gstRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (gstForFilter?.invoices || []).filter((r) =>
      !q
      || r.invoice_number?.toLowerCase().includes(q)
      || r.customer_name?.toLowerCase().includes(q)
      || r.company?.toLowerCase().includes(q)
    );
  }, [gstForFilter, search]);

  const gstTotals = useMemo(() => gstRows.reduce((acc, r) => ({
    invoices: acc.invoices + 1,
    taxable: acc.taxable + r.subtotal,
    tax: acc.tax + r.tax_amount,
    total: acc.total + r.total_amount,
    received: acc.received + r.received_amount,
    balance: acc.balance + r.balance_amount,
  }), { invoices: 0, taxable: 0, tax: 0, total: 0, received: 0, balance: 0 }), [gstRows]);

  async function exportWorkbook() {
    setExporting(true);
    try {
      const params = {};
      if (from) params.from = from;
      if (to) params.to = to;
      await api.reports.companyAuditExport(params);
      toast.success('CA audit workbook exported');
    } catch (e) {
      toast.error(e.message || 'Export failed');
    } finally {
      setExporting(false);
    }
  }

  function toggle(id) {
    setExpanded((current) => (current === id ? null : id));
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <button
          type="button"
          onClick={() => setActiveCompany('all')}
          className={`rounded-2xl border p-4 text-left transition ${
            activeCompany === 'all' ? 'border-primary-300 bg-primary-50/60 ring-1 ring-primary-200' : 'border-gray-100 bg-white hover:border-gray-200'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-gray-900">All companies</p>
              <p className="mt-0.5 text-[11px] text-gray-400">{num(data?.totals?.invoices || 0)} invoices</p>
            </div>
            <FileSpreadsheet size={16} className={activeCompany === 'all' ? 'text-primary-600' : 'text-gray-300'} />
          </div>
          <p className="mt-3 text-lg font-bold text-gray-900">{money(data?.totals?.total || 0)}</p>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]">
            <span className="text-emerald-600">Received {money(data?.totals?.received || 0)}</span>
            <span className="text-amber-600">Balance {money(data?.totals?.balance || 0)}</span>
          </div>
        </button>
        {companies.map((c) => (
          <CompanyCard
            key={c.key}
            company={c}
            active={activeCompany === c.key}
            onClick={() => setActiveCompany(activeCompany === c.key ? 'all' : c.key)}
          />
        ))}
        <GstCard
          gst={data?.gst}
          active={activeCompany === 'gst'}
          onClick={() => setActiveCompany(activeCompany === 'gst' ? 'all' : 'gst')}
        />
      </div>

      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-gray-900">
              {activeCompany === 'gst' ? 'GST Invoice Register' : 'Company-wise Invoice Register'}
            </h3>
            <p className="mt-0.5 text-xs text-gray-400">
              {data?.periodLabel || 'All time'}
              {data?.generatedLabel ? ` · generated ${data.generatedLabel}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <label className="text-[11px] font-medium text-gray-500">From</label>
              <input type="date" className="input-field py-2 text-xs" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="flex items-center gap-1.5">
              <label className="text-[11px] font-medium text-gray-500">To</label>
              <input type="date" className="input-field py-2 text-xs" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
            <button
              type="button"
              onClick={() => { setFrom(''); setTo(''); }}
              className="btn-ghost px-2 py-2 text-xs"
              disabled={!from && !to}
            >
              All time
            </button>
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                className="input-field w-48 py-2 pl-8 text-xs"
                placeholder="Search invoice / customer"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <button
              type="button"
              onClick={exportWorkbook}
              disabled={exporting || loading}
              className="btn-primary flex items-center gap-1.5 px-3 py-2 text-sm disabled:opacity-60"
            >
              <Download size={14} /> {exporting ? 'Exporting…' : 'Export Excel'}
            </button>
          </div>
        </CardHeader>
        <CardBody className="p-0">
          {loading ? (
            <div className="space-y-2 p-4">
              <div className="h-10 skeleton w-full" />
              {[1, 2, 3, 4, 5].map((i) => <div key={i} className="h-10 skeleton w-full" />)}
            </div>
          ) : activeCompany === 'gst' ? (
            <GstRegister gst={data?.gst} rows={gstRows} totals={gstTotals} />
          ) : rows.length > 0 ? (
            <>
              <div className="max-h-[620px] overflow-auto [scrollbar-width:thin]">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-white">
                    <tr className="border-b border-gray-100">
                      <th className={headCls}>Invoice</th>
                      <th className={headCls}>Date</th>
                      <th className={headCls}>Customer</th>
                      <th className={headCls}>Course</th>
                      <th className={headCls}>Salesperson</th>
                      <th className={`${headCls} text-right`}>Taxable</th>
                      <th className={`${headCls} text-right`}>GST</th>
                      <th className={`${headCls} text-right`}>Total</th>
                      <th className={`${headCls} text-right`}>Received</th>
                      <th className={`${headCls} text-right`}>Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const isOpen = expanded === r.id;
                      return (
                        <Fragment key={r.id}>
                          <tr
                            onClick={() => toggle(r.id)}
                            className="cursor-pointer border-b border-gray-50 text-gray-700 transition-colors hover:bg-gray-50/70"
                          >
                            <td className={cellCls}>
                              <span className="inline-flex items-center gap-1.5 font-medium text-gray-900">
                                {isOpen ? <ChevronDown size={13} className="text-gray-400" /> : <ChevronRight size={13} className="text-gray-400" />}
                                {r.invoice_number}
                              </span>
                              <span className="mt-0.5 block pl-[19px] text-[10px] uppercase tracking-wide text-gray-400">{r.companyName}</span>
                            </td>
                            <td className={cellCls}>{dateLabel(r.invoice_date)}</td>
                            <td className={cellCls}>
                              <span className="font-medium text-gray-900">{r.customer_name || '-'}</span>
                              {r.phone && <span className="mt-0.5 block text-[11px] text-gray-400">{r.phone}</span>}
                            </td>
                            <td className={`${cellCls} max-w-[220px] truncate`} title={r.course}>{r.course || '-'}</td>
                            <td className={cellCls}>{r.salesperson || '-'}</td>
                            <td className={`${cellCls} text-right tabular-nums`}>{money(r.subtotal)}</td>
                            <td className={`${cellCls} text-right tabular-nums`}>{money(r.tax_amount)}</td>
                            <td className={`${cellCls} text-right font-semibold tabular-nums text-gray-900`}>{money(r.total_amount)}</td>
                            <td className={`${cellCls} text-right tabular-nums text-emerald-600`}>{money(r.received_amount)}</td>
                            <td className={`${cellCls} text-right font-semibold tabular-nums ${r.balance_amount > 0 ? 'text-amber-600' : 'text-gray-400'}`}>
                              {money(r.balance_amount)}
                            </td>
                          </tr>
                          {isOpen && (
                            <tr className="border-b border-gray-100 bg-gray-50/70">
                              <td colSpan={10} className="px-4 py-3">
                                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                                  <div>
                                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-500">Customer</p>
                                    <div className="space-y-0.5 text-xs text-gray-600">
                                      <p className="font-medium text-gray-900">{r.customer_name || '-'}</p>
                                      <p>{r.phone || '-'} · {r.email || '-'}</p>
                                      <p>{r.city || 'City not recorded'}</p>
                                      <p className="pt-1 text-[11px] text-gray-400">
                                        Enrollment #{r.enrollment_id || '-'} · {r.enrollment_status || 'no enrollment'}
                                      </p>
                                      <p className="text-[11px] text-gray-400">
                                        GST invoice: {r.gst_invoice_number || '—'} · Created by {r.created_by_name || '-'}
                                      </p>
                                    </div>
                                  </div>
                                  <div>
                                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-500">Invoice items</p>
                                    {(r.items || []).length ? (
                                      <table className="w-full text-xs">
                                        <thead>
                                          <tr className="text-left text-gray-400">
                                            <th className="py-1 pr-3 font-medium">Description</th>
                                            <th className="py-1 pr-3 text-right font-medium">Qty</th>
                                            <th className="py-1 pr-3 text-right font-medium">Rate</th>
                                            <th className="py-1 text-right font-medium">Amount</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {r.items.map((item, i) => {
                                            const qty = Number(item.qty ?? item.participants ?? 1) || 1;
                                            const rate = Number(item.rate ?? item.unit_price ?? 0) || 0;
                                            return (
                                              <tr key={i} className="border-t border-gray-100 text-gray-600">
                                                <td className="py-1 pr-3">{item.description || r.course || '-'}</td>
                                                <td className="py-1 pr-3 text-right">{qty}</td>
                                                <td className="py-1 pr-3 text-right">{money(rate)}</td>
                                                <td className="py-1 text-right font-medium">{money(item.amount ?? qty * rate)}</td>
                                              </tr>
                                            );
                                          })}
                                        </tbody>
                                      </table>
                                    ) : (
                                      <p className="text-xs text-gray-400">No line items recorded.</p>
                                    )}
                                    <p className="mt-2 text-[11px] leading-relaxed text-gray-500">
                                      Mode: <b>{r.payment_mode || '-'}</b> · Txn: {r.transaction_id || '-'} · Bank: {r.bank_account_name || r.bank_name || '-'}
                                    </p>
                                    {r.notes && <p className="mt-1 text-[11px] italic text-gray-400">{r.notes}</p>}
                                  </div>
                                  <div>
                                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                                      Payments ({r.payments.length})
                                    </p>
                                    {r.payments.length ? (
                                      <table className="w-full text-xs">
                                        <thead>
                                          <tr className="text-left text-gray-400">
                                            <th className="py-1 pr-3 font-medium">Date</th>
                                            <th className="py-1 pr-3 font-medium">Mode</th>
                                            <th className="py-1 pr-3 font-medium">Status</th>
                                            <th className="py-1 text-right font-medium">Amount</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {r.payments.map((p) => (
                                            <tr key={p.id} className="border-t border-gray-100 text-gray-600">
                                              <td className="py-1 pr-3">{dateLabel(p.payment_date || p.created_at)}</td>
                                              <td className="py-1 pr-3">{p.payment_mode || '-'}</td>
                                              <td className="py-1 pr-3 capitalize">{p.status || '-'}</td>
                                              <td className="py-1 text-right font-medium">{money(p.amount_paid)}</td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    ) : (
                                      <p className="text-xs text-gray-400">No payment rows linked to this invoice.</p>
                                    )}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                  <tfoot className="sticky bottom-0 bg-white">
                    <tr className="border-t-2 border-gray-200 text-xs font-semibold text-gray-900">
                      <td className="px-3 py-3" colSpan={5}>{num(totals.invoices)} invoices</td>
                      <td className="px-3 py-3 text-right tabular-nums">{money(totals.taxable)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{money(totals.tax)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{money(totals.total)}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-emerald-600">{money(totals.received)}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-amber-600">{money(totals.balance)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-4 py-2.5 text-[11px] text-gray-400">
                <span>Click any invoice to see customer details, line items and the payment trail.</span>
                <span>The Excel workbook adds a per-company register, payment register and item-level sheet.</span>
              </div>
            </>
          ) : (
            <div className="py-12 text-center">
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gray-100">
                <FileText size={28} className="text-gray-300" />
              </div>
              <h3 className="mb-1 text-sm font-medium text-gray-500">No invoices in this period</h3>
              <p className="text-xs text-gray-400">Change the date range or clear the search to see company invoices.</p>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
