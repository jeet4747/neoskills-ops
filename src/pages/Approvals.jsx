import { useState, useEffect } from 'react';
import { CheckCircle, XCircle, Eye, Download, FileDown, Search, Filter, DollarSign, ExternalLink } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Card, CardBody } from '../components/ui/Card';
import Modal from '../components/ui/Modal';
import Badge from '../components/ui/Badge';
import { getReceiptUrls } from '../utils/receipts';
import { PAYMENT_MODES } from '../config/constants';

function fmtINR(n) {
  return `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function fmtDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
}

function ordinal(n) {
  const num = Number(n) || 1;
  const suffix = ['th', 'st', 'nd', 'rd'];
  const v = num % 100;
  return `${num}${suffix[(v - 20) % 10] || suffix[v] || suffix[0]}`;
}

function priorApprovedAmount(payment) {
  const history = payment.payment_history || [];
  if (!history.length) return Number(payment.prior_approved_amount || 0);
  return history
    .filter((h) => h.status === 'approved' && h.id !== payment.id)
    .reduce((s, h) => s + Number(h.amount_paid || 0), 0);
}

function PaymentBreakdown({ payment, editAmount }) {
  const history = payment.payment_history || [];
  const priorApproved = priorApprovedAmount(payment);
  const approvedCount = history.filter((h) => h.status === 'approved' && h.id !== payment.id).length;
  const total = Number(payment.total_amount || 0);
  const currentAmount = editAmount !== undefined ? (Number(editAmount) || 0) : Number(payment.amount_paid || 0);
  const pendingBefore = Math.max(0, total - priorApproved);
  const pendingAfter = Math.max(0, total - priorApproved - currentAmount);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-xl bg-gray-50 border border-gray-100 p-3">
          <p className="text-[10px] uppercase tracking-wider text-gray-400">Total Fee</p>
          <p className="font-bold text-gray-900 mt-0.5">{fmtINR(total)}</p>
          <p className="text-[10px] text-gray-400 mt-0.5">Enrolled {fmtDate(payment.enrollment_created_at)}</p>
        </div>
        <div className="rounded-xl bg-emerald-50/60 border border-emerald-100 p-3">
          <p className="text-[10px] uppercase tracking-wider text-emerald-700">Paid Earlier</p>
          <p className="font-bold text-emerald-700 mt-0.5">{fmtINR(priorApproved)}</p>
          <p className="text-[10px] text-emerald-600/80 mt-0.5">
            {approvedCount ? `${approvedCount} approved payment${approvedCount > 1 ? 's' : ''}` : 'No earlier payments'}
          </p>
        </div>
        <div className="rounded-xl bg-blue-50/60 border border-blue-100 p-3">
          <p className="text-[10px] uppercase tracking-wider text-blue-700">This Payment</p>
          <p className="font-bold text-blue-700 mt-0.5">{fmtINR(currentAmount)}</p>
          <p className="text-[10px] text-blue-600/80 mt-0.5">Date {fmtDate(payment.effective_date || payment.payment_date || payment.created_at)}</p>
        </div>
        <div className="rounded-xl bg-amber-50/60 border border-amber-100 p-3">
          <p className="text-[10px] uppercase tracking-wider text-amber-700">Pending After</p>
          <p className="font-bold text-amber-700 mt-0.5">{fmtINR(pendingAfter)}</p>
          <p className="text-[10px] text-amber-600/80 mt-0.5">Was {fmtINR(pendingBefore)} before this</p>
        </div>
      </div>

      {history.length > 0 && (
        <div className="rounded-xl border border-gray-100 overflow-hidden">
          <div className="px-3 py-2 bg-gray-50 border-b border-gray-100 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
              Payment History · {history.length} record{history.length !== 1 ? 's' : ''}
            </span>
            <span className="text-[10px] text-gray-400">Older dates use payment / approval / entry date</span>
          </div>
          <div className="divide-y divide-gray-50">
            {history.map((h, i) => {
              const isCurrent = h.is_current || h.id === payment.id;
              const statusLabel = h.status === 'approved' ? 'Received'
                : h.status === 'rejected' ? 'Not Received' : 'Awaiting approval';
              const statusClass = h.status === 'approved' ? 'bg-emerald-50 text-emerald-700'
                : h.status === 'rejected' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700';
              return (
                <div key={h.id} className={`px-3 py-2.5 text-xs ${isCurrent ? 'bg-blue-50/40' : ''}`}>
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-gray-500">#{i + 1}</span>
                      <span className={`px-1.5 py-0.5 rounded font-medium ${statusClass}`}>{statusLabel}</span>
                      <span className="text-gray-500">{fmtDate(h.effective_date || h.payment_date || h.approved_at || h.created_at)}</span>
                      {h.payment_mode && <span className="capitalize text-gray-400">{h.payment_mode}</span>}
                      {h.bank_account_name && <span className="text-gray-400">· {h.bank_account_name}</span>}
                    </div>
                    <span className={`font-bold ${h.status === 'approved' ? 'text-emerald-700' : isCurrent ? 'text-blue-700' : 'text-gray-700'}`}>
                      {fmtINR(h.amount_paid)}
                    </span>
                  </div>
                  {(h.transaction_id || h.rejection_reason || h.receipt_count > 0) && (
                    <div className="mt-1 flex items-center gap-3 flex-wrap text-[10px] text-gray-400 pl-6">
                      {h.transaction_id && <span>Txn: {h.transaction_id}</span>}
                      {h.receipt_count > 0 && <span>{h.receipt_count} screenshot{h.receipt_count > 1 ? 's' : ''}</span>}
                      {h.rejection_reason && <span className="text-red-500">Reason: {h.rejection_reason}</span>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export default function Approvals() {
  const { user, readOnly } = useAuth();
  const toast = useToast();
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [showDetail, setShowDetail] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [showReject, setShowReject] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [lightbox, setLightbox] = useState(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [filterBank, setFilterBank] = useState('');
  const [bankAccounts, setBankAccounts] = useState([]);
  const [editForm, setEditForm] = useState(null);
  const [salespeople, setSalespeople] = useState([]);

  const canChangePoc = user?.role === 'admin';

  useEffect(() => { load(); }, []);

  async function load() {
    try {
      const [pending, accounts, users] = await Promise.all([
        api.approvals.pending(),
        api.bankAccounts.list(),
        api.users.list(),
      ]);
      setPayments(pending);
      setBankAccounts(accounts);
      setSalespeople(users.filter((u) => u.role === 'sales' || u.can_sell || u.role === 'admin'));
    } catch (e) { toast.error('Failed to load pending approvals'); }
    finally { setLoading(false); }
  }

  function openReview(p) {
    setSelected(p);
    setEditForm({
      amount_paid: String(Number(p.amount_paid)),
      payment_date: (p.payment_date || p.created_at || '').slice(0, 10),
      payment_mode: p.payment_mode || 'upi',
      bank_account_id: p.bank_account_id ? String(p.bank_account_id) : '',
      transaction_id: p.transaction_id || '',
      sales_user_id: p.sales_user_id ? String(p.sales_user_id) : '',
    });
    setShowDetail(true);
  }

  function accountLabel(b) {
    return b.bank_name === b.account_name ? b.account_name : `${b.account_name} — ${b.bank_name}`;
  }

  async function handleApprove(payment) {
    setActionLoading(true);
    try {
      if (editForm) {
        const payload = {
          amount_paid: parseFloat(editForm.amount_paid) || Number(payment.amount_paid),
          payment_date: editForm.payment_date || null,
          payment_mode: editForm.payment_mode,
          bank_account_id: editForm.bank_account_id ? parseInt(editForm.bank_account_id) : null,
          transaction_id: editForm.transaction_id,
        };
        if (canChangePoc && editForm.sales_user_id && parseInt(editForm.sales_user_id) !== payment.sales_user_id) {
          payload.sales_user_id = parseInt(editForm.sales_user_id);
        }
        const updated = await api.payments.update(payment.id, payload);
        payment = { ...payment, ...updated };
      }
      await api.approvals.approve(payment.id);
      setPayments((prev) => prev.filter((p) => p.id !== payment.id));
      setShowDetail(false);
      setSelected(null);
      setEditForm(null);
      toast.success(`Payment of ₹${Number(payment.amount_paid).toLocaleString()} from ${payment.student_name} marked as received`);
    } catch (e) { toast.error(e.message); }
    finally { setActionLoading(false); }
  }

  async function handleReject() {
    if (!rejectReason.trim()) { toast.error('Please enter a reason'); return; }
    setActionLoading(true);
    try {
      await api.approvals.reject(selected.id, rejectReason);
      setPayments((prev) => prev.filter((p) => p.id !== selected.id));
      setShowReject(false);
      setShowDetail(false);
      setSelected(null);
      setEditForm(null);
      setRejectReason('');
      toast.info(`Payment marked as not received: ${rejectReason}`);
    } catch (e) { toast.error(e.message); }
    finally { setActionLoading(false); }
  }

  async function handleDownloadReceipt(payment) {
    setReceiptLoading(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`/api/enrollments/${payment.enrollment_id}/receipt`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to generate receipt');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `NeoSkills-Receipt-${payment.enrollment_id}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Receipt downloaded');
    } catch (e) { toast.error(e.message); }
    finally { setReceiptLoading(false); }
  }

  const filtered = payments.filter((p) => {
    const matchSearch = !search || p.student_name?.toLowerCase().includes(search.toLowerCase())
      || p.course_name?.toLowerCase().includes(search.toLowerCase())
      || p.salesperson_name?.toLowerCase().includes(search.toLowerCase());
    return matchSearch;
  });

  function isImageUrl(url) {
    return /^data:image\/(jpe?g|png|gif|webp);base64,/i.test(url || '')
      || /\.(jpe?g|png|gif|webp)(\?.*)?$/i.test(url || '');
  }

  function telecrmHref(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    try {
      const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
      return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
    } catch {
      return '';
    }
  }

  function TelecrmLink({ link, compact = false }) {
    const href = telecrmHref(link);
    if (!href) return <span className="text-xs text-gray-400">Not provided</span>;
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" title={link}
        onClick={(e) => e.stopPropagation()}
        className={`inline-flex items-center gap-1.5 text-primary-600 hover:underline ${compact ? 'max-w-[240px] truncate text-xs' : 'break-all text-sm'}`}>
        {compact ? 'Open TeleCRM link' : link}
        <ExternalLink size={compact ? 12 : 14} className="shrink-0" />
      </a>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Payment Approvals</h1>
          <p className="text-sm text-gray-400 mt-0.5">{payments.length} pending payment{payments.length !== 1 ? 's' : ''} awaiting your review</p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input className="input-field pl-9" placeholder="Search by student, course or sale POC..."
            value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1,2,3].map((i) => <div key={i} className="h-28 skeleton w-full" />)}
        </div>
      ) : (
        <div className="grid gap-4">
          {filtered.map((p) => (
            <Card key={p.id}>
              <CardBody>
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2.5 mb-3 flex-wrap">
                      <h3 className="font-semibold text-gray-900">{p.student_name}</h3>
                      <span className="text-sm text-gray-500">{p.course_name}</span>
                      {p.payment_number > 1 && (
                        <span className="inline-flex rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 ring-1 ring-inset ring-blue-100">
                          {ordinal(p.payment_number)} Payment
                        </span>
                      )}
                      {p.is_refunded && <Badge status="rejected">Refunded</Badge>}
                      <Badge status="pending" />
                    </div>
                    <PaymentBreakdown payment={p} />
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-1.5 text-sm mt-3">
                      <div>
                        <span className="text-gray-400 text-xs block">Mode</span>
                        <span className="capitalize">{p.payment_mode}</span>
                      </div>
                      <div>
                        <span className="text-gray-400 text-xs block">Sale POC</span>
                        <span>{p.salesperson_name}</span>
                      </div>
                      <div>
                        <span className="text-gray-400 text-xs block">Bank</span>
                        <span>{p.bank_account_name || '-'}</span>
                      </div>
                      <div>
                        <span className="text-gray-400 text-xs block">Payment Date</span>
                        <span>{fmtDate(p.effective_date || p.payment_date || p.created_at)}</span>
                      </div>
                      {p.transaction_id && (
                        <div>
                          <span className="text-gray-400 text-xs block">Txn ID</span>
                          <span className="text-xs">{p.transaction_id}</span>
                        </div>
                      )}
                      <div>
                        <span className="text-gray-400 text-xs block">Submitted</span>
                        <span>{fmtDate(p.created_at)}</span>
                      </div>
                    </div>
                    {p.telecrm_link && (
                      <div className="mt-2 flex items-center gap-2 text-xs">
                        <span className="text-gray-400">TeleCRM:</span>
                        <TelecrmLink link={p.telecrm_link} compact />
                      </div>
                    )}
                    {getReceiptUrls(p).length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 mt-2">
                        {getReceiptUrls(p).map((u, i) => isImageUrl(u) && (
                          <button key={i} onClick={() => setLightbox({ p, url: u })} className="shrink-0">
                            <img src={u} alt={`Screenshot ${i + 1}`}
                              className="w-10 h-10 rounded-lg object-cover border border-gray-100 cursor-zoom-in" />
                          </button>
                        ))}
                        <button onClick={() => setLightbox({ p, url: getReceiptUrls(p)[0] })}
                          className="inline-flex items-center gap-1 text-xs text-primary-600 hover:underline">
                          <Download size={12} /> View ({getReceiptUrls(p).length})
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col gap-2 shrink-0">
                    <button onClick={() => openReview(p)}
                      className="btn-ghost px-3 py-1.5 text-sm flex items-center gap-1.5">
                      <Eye size={14} /> Review
                    </button>
                  </div>
                </div>
              </CardBody>
            </Card>
          ))}
          {!filtered.length && (
            <Card>
              <CardBody>
                <div className="text-center py-12">
                  <div className="w-14 h-14 bg-emerald-50 rounded-2xl flex items-center justify-center mx-auto mb-3">
                    <CheckCircle size={28} className="text-emerald-400" />
                  </div>
                  <h3 className="text-sm font-medium text-gray-500 mb-1">All caught up!</h3>
                  <p className="text-xs text-gray-400">{search ? 'No results match your search' : 'No pending payments waiting for approval'}</p>
                </div>
              </CardBody>
            </Card>
          )}
        </div>
      )}

      <Modal open={showDetail} onClose={() => { setShowDetail(false); setSelected(null); setEditForm(null); }} title="Review Payment" size="lg">
        {selected && editForm && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-gray-400 uppercase tracking-wider">Student</p>
                <p className="font-semibold text-gray-900">{selected.student_name}</p>
              </div>
              <div>
                <p className="text-xs text-gray-400 uppercase tracking-wider">Course</p>
                <p className="font-semibold text-gray-900">{selected.course_name}</p>
              </div>
              <div className="col-span-2 rounded-lg bg-gray-50 p-3">
                <p className="text-xs text-gray-400 uppercase tracking-wider mb-1.5">TeleCRM Link</p>
                <TelecrmLink link={selected.telecrm_link} />
              </div>
            </div>

            <PaymentBreakdown payment={selected} editAmount={editForm.amount_paid} />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Amount Paid (₹) *</label>
                <input type="number" min="1" className="input-field"
                  value={editForm.amount_paid}
                  onChange={(e) => setEditForm({ ...editForm, amount_paid: e.target.value })} />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Payment Date</label>
                <input type="date" className="input-field" value={editForm.payment_date}
                  onChange={(e) => setEditForm({ ...editForm, payment_date: e.target.value })} />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Payment Mode</label>
                <select className="input-field" value={editForm.payment_mode}
                  onChange={(e) => setEditForm({ ...editForm, payment_mode: e.target.value })}>
                  {PAYMENT_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Bank Account</label>
                <select className="input-field" value={editForm.bank_account_id}
                  onChange={(e) => setEditForm({ ...editForm, bank_account_id: e.target.value })}>
                  <option value="">No account selected</option>
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>{accountLabel(b)}</option>
                  ))}
                </select>
              </div>
              <div className="col-span-1 sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Transaction ID</label>
                <input className="input-field" value={editForm.transaction_id}
                  onChange={(e) => setEditForm({ ...editForm, transaction_id: e.target.value })}
                  placeholder="e.g. UTR/ref number" />
              </div>
              {canChangePoc && (
                <div className="col-span-1 sm:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Sale POC</label>
                  <select className="input-field" value={editForm.sales_user_id}
                    onChange={(e) => setEditForm({ ...editForm, sales_user_id: e.target.value })}>
                    <option value="">Select POC…</option>
                    {[
                      ...salespeople,
                      ...(selected.sales_user_id && !salespeople.some((u) => u.id === selected.sales_user_id)
                        ? [{ id: selected.sales_user_id, name: selected.salesperson_name }]
                        : []),
                    ].map((u) => (
                      <option key={u.id} value={u.id}>{u.name}</option>
                    ))}
                  </select>
                  <p className="text-xs text-gray-400 mt-1">Moves this whole enrollment (and every payment on it) to the selected POC, removing it from the current one.</p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-4 bg-gray-50 rounded-xl p-3 text-sm">
              <div>
                <p className="text-xs text-gray-400 uppercase tracking-wider">Pending After Approval</p>
                <p className="font-bold text-amber-600">
                  {fmtINR(Math.max(0, Number(selected.total_amount || 0)
                    - priorApprovedAmount(selected)
                    - (Number(editForm.amount_paid) || 0)))}
                </p>
              </div>
              <div>
                <p className="text-xs text-gray-400 uppercase tracking-wider">Sale POC</p>
                <p>{selected.salesperson_name}</p>
              </div>
              <div>
                <p className="text-xs text-gray-400 uppercase tracking-wider">Recorded On</p>
                <p>{fmtDate(selected.created_at)}</p>
              </div>
            </div>
            {getReceiptUrls(selected).length > 0 && (
              <div>
                <p className="text-xs text-gray-400 uppercase tracking-wider mb-2">Payment Screenshots ({getReceiptUrls(selected).length})</p>
                <div className="grid grid-cols-3 gap-2">
                  {getReceiptUrls(selected).map((u, i) => isImageUrl(u) ? (
                    <button key={i} onClick={() => setLightbox({ p: selected, url: u })} className="block">
                      <img src={u} alt={`Payment screenshot ${i + 1}`}
                        className="w-full rounded-xl border border-gray-100 shadow-sm cursor-zoom-in object-cover h-28 bg-gray-50" />
                    </button>
                  ) : (
                    <button key={i} onClick={() => setLightbox({ p: selected, url: u })}
                      className="inline-flex items-center gap-2 text-sm text-primary-600 hover:underline">
                      <Download size={14} /> Receipt {i + 1}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="flex items-center gap-3 pt-4 border-t">
              <button onClick={() => handleDownloadReceipt(selected)}
                className="btn-primary flex-1 flex items-center justify-center gap-2"
                disabled={receiptLoading}>
                <FileDown size={16} /> {receiptLoading ? 'Generating…' : 'Download Receipt (PDF)'}
              </button>
              {!readOnly && (
                <>
                  <button onClick={() => handleApprove(selected)}
                    className="btn-success flex-1 flex items-center justify-center gap-2"
                    disabled={actionLoading}>
                    {actionLoading ? <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <CheckCircle size={16} />}
                    Received
                  </button>
                  <button onClick={() => setShowReject(true)}
                    className="btn-danger flex-1 flex items-center justify-center gap-2"
                    disabled={actionLoading}>
                    <XCircle size={16} /> Not Received
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!lightbox} onClose={() => setLightbox(null)}
        title={lightbox ? `${lightbox.p.student_name} — Payment Screenshot` : ''} size="xl">
        {lightbox && (
          <div className="space-y-4">
            <img src={lightbox.url} alt="Payment screenshot"
              className="w-full rounded-xl object-contain max-h-[70vh] bg-gray-50" />
            <div className="flex justify-end gap-3">
              <button onClick={() => { setLightbox(null); setShowDetail(true); }}
                className="btn-secondary">Close</button>
              <button onClick={() => handleDownloadReceipt(lightbox.p)}
                className="btn-primary inline-flex items-center gap-2"
                disabled={receiptLoading}>
                <FileDown size={16} /> {receiptLoading ? 'Generating…' : 'Download Receipt (PDF)'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={showReject} onClose={() => { setShowReject(false); setRejectReason(''); }} title="Not Received" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Mark payment of <strong>₹{selected ? Number(selected.amount_paid).toLocaleString() : ''}</strong> from <strong>{selected?.student_name}</strong> as not received?
          </p>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">Reason *</label>
            <textarea className={`input-field ${!rejectReason.trim() && rejectReason ? 'border-red-300' : ''}`}
              rows={3} value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Enter reason for marking as not received..." autoFocus />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button onClick={() => { setShowReject(false); setRejectReason(''); }} className="btn-secondary">Cancel</button>
            <button onClick={handleReject} className="btn-danger" disabled={actionLoading || !rejectReason.trim()}>
              {actionLoading ? 'Saving...' : 'Confirm'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
