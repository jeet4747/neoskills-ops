import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, DollarSign, Calendar, User, BookOpen, Download, FileDown, ExternalLink, Pencil, Save, RotateCcw } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Card, CardHeader, CardBody } from '../components/ui/Card';
import Table from '../components/ui/Table';
import Badge from '../components/ui/Badge';
import Modal from '../components/ui/Modal';
import { getReceiptUrls } from '../utils/receipts';

function fmtINR(n) {
  const num = Number(n || 0);
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(2)}Cr`;
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)}L`;
  return `${sign}₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export default function EnrollmentDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { user, readOnly } = useAuth();
  const [enrollment, setEnrollment] = useState(null);
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [viewPayment, setViewPayment] = useState(null);
  const [receiptLoadingId, setReceiptLoadingId] = useState(null);
  const [showEditTelecrm, setShowEditTelecrm] = useState(false);
  const [telecrmInput, setTelecrmInput] = useState('');
  const [savingTelecrm, setSavingTelecrm] = useState(false);
  const [bankAccounts, setBankAccounts] = useState([]);
  const [showEditBank, setShowEditBank] = useState(false);
  const [bankEdit, setBankEdit] = useState(null);
  const [savingBank, setSavingBank] = useState(false);
  const [savingRefund, setSavingRefund] = useState(false);

  const isOps = user && (user.role === 'admin' || user.role === 'manager' || user.role === 'ops');
  const isOwner = user && user.id === enrollment?.sales_user_id;
  const canEditTelecrm = isOps || isOwner;

  useEffect(() => { load(); }, [id]);

  async function handleDownloadReceipt() {
    setDownloading(true);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`/api/enrollments/${id}/receipt`, {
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
      a.download = `NeoSkills-Receipt-${id}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Receipt downloaded');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setDownloading(false);
    }
  }

  async function load() {
    try {
      const [enrollData, paymentsData, accounts] = await Promise.all([
        api.enrollments.get(id),
        api.payments.list({ enrollment_id: id }),
        api.bankAccounts.list(),
      ]);
      setEnrollment(enrollData);
      setPayments(paymentsData);
      setBankAccounts(accounts);
    } catch (e) {
      toast.error('Failed to load enrollment');
      navigate('/enrollments');
    } finally {
      setLoading(false);
    }
  }

  // Screenshots are not part of the list payload; load them only for this payment.
  async function openReceipts(r) {
    setReceiptLoadingId(r.id);
    try {
      const data = await api.payments.receipts(r.id);
      setViewPayment({ ...r, receipt_urls: data.receipt_urls });
    } catch (e) { toast.error('Failed to load receipt'); }
    finally { setReceiptLoadingId(null); }
  }

  function openEditBank(payment) {
    setBankEdit(payment);
    setShowEditBank(true);
  }

  function accountLabel(b) {
    return b.bank_name === b.account_name ? b.account_name : `${b.account_name} — ${b.bank_name}`;
  }

  async function saveBank(e) {
    e.preventDefault();
    setSavingBank(true);
    try {
      const account = bankAccounts.find((b) => b.id === parseInt(bankEdit.bank_account_id));
      const updated = await api.payments.update(bankEdit.id, {
        bank_account_id: bankEdit.bank_account_id ? parseInt(bankEdit.bank_account_id) : null,
      });
      setPayments((prev) => prev.map((p) => (p.id === bankEdit.id
        ? { ...p, ...updated, bank_account_id: account?.id ?? null, bank_account_name: account?.account_name || null }
        : p)));
      setShowEditBank(false);
      setBankEdit(null);
      toast.success('Bank account updated');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingBank(false);
    }
  }

  async function handleRefundToggle() {
    const next = !enrollment.is_refunded;
    if (!window.confirm(next
      ? `Mark refund for ${enrollment.student_name}? This will set net collected to ₹0 and flag the linked tax invoice as REFUNDED.`
      : `Remove the refund mark for ${enrollment.student_name}? Net collected and invoice status will be restored.`)) return;
    try {
      setSavingRefund(true);
      const updated = await api.enrollments.refund(id, next);
      setEnrollment((e) => ({ ...e, ...updated }));
      toast.success(next ? 'Marked as refunded' : 'Refund mark removed');
      await load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSavingRefund(false);
    }
  }

  function openEditTelecrm() {
    setTelecrmInput(enrollment?.telecrm_link || '');
    setShowEditTelecrm(true);
  }

  async function saveTelecrm() {
    if (!telecrmInput.trim()) { toast.error('TeleCRM link is required'); return; }
    try {
      setSavingTelecrm(true);
      await api.enrollments.update(id, { telecrm_link: telecrmInput.trim() });
      setEnrollment((e) => ({ ...e, telecrm_link: telecrmInput.trim() }));
      setShowEditTelecrm(false);
      toast.success('TeleCRM link updated');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSavingTelecrm(false);
    }
  }

  const paymentColumns = [
    { key: 'amount_paid', label: 'Amount', render: (r) => fmtINR(r.amount_paid) },
    { key: 'pending_amount', label: 'Pending', render: (r) => (
      <span className={Number(r.pending_amount) > 0 ? 'text-amber-600 font-medium' : 'text-gray-400'}>
        {fmtINR(r.pending_amount)}
      </span>
    )},
    { key: 'payment_mode', label: 'Mode', render: (r) => <span className="capitalize">{r.payment_mode}</span> },
    { key: 'bank_account_name', label: 'Account', render: (r) => (
      <span className="inline-flex items-center gap-1.5">
        <span>{r.bank_account_name || '-'}</span>
        {!readOnly && isOps && (
          <button onClick={() => openEditBank(r)}
            className="p-1 text-gray-400 hover:text-primary-600 hover:bg-primary-50 rounded-md transition-colors"
            title="Edit bank account">
            <Pencil size={12} />
          </button>
        )}
      </span>
    )},
    { key: 'status', label: 'Status', render: (r) => <Badge status={r.status} /> },
    { key: 'salesperson_name', label: 'Recorded by' },
    { key: 'created_at', label: 'Date', render: (r) => new Date(r.created_at).toLocaleDateString() },
    { key: 'receipt_count', label: 'Receipt', render: (r) => r.receipt_count ? (
      <button onClick={() => openReceipts(r)} disabled={receiptLoadingId === r.id}
        className="text-primary-600 hover:underline inline-flex items-center gap-1 text-xs disabled:opacity-50">
        <Download size={12} /> {receiptLoadingId === r.id ? 'Loading…' : `View (${r.receipt_count})`}
      </button>
    ) : '-' },
  ];

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="h-8 w-48 skeleton" />
        <div className="grid grid-cols-2 gap-5">{[1,2,3,4].map(i => <div key={i} className="h-20 skeleton" />)}</div>
        <div className="h-64 skeleton" />
      </div>
    );
  }

  if (!enrollment) return null;

  const grossPaid = payments
    .filter((p) => p.status === 'approved')
    .reduce((sum, p) => sum + Number(p.amount_paid), 0);
  const isRefunded = !!enrollment.is_refunded;
  const totalPaid = isRefunded ? 0 : grossPaid;
  const totalPending = isRefunded ? Number(enrollment.total_amount) : Number(enrollment.total_amount) - totalPaid;

  return (
    <div className="space-y-6">
      <button onClick={() => navigate('/enrollments')} className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700 transition-colors">
        <ArrowLeft size={15} /> Back to Enrollments
      </button>

      <Card>
        <CardBody>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 bg-primary-100 rounded-2xl flex items-center justify-center">
                <BookOpen size={24} className="text-primary-600" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-gray-900">{enrollment.student_name}</h1>
                <p className="text-sm text-gray-500">{enrollment.course_name}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              {isOps && (
                <button
                  onClick={handleRefundToggle}
                  disabled={savingRefund}
                  className={`inline-flex items-center gap-2 px-3 py-2 text-sm font-medium rounded-xl border transition-colors disabled:opacity-50 ${
                    isRefunded
                      ? 'bg-red-50 border-red-200 text-red-700 hover:bg-red-100'
                      : 'bg-white border-gray-200 text-gray-600 hover:bg-red-50 hover:text-red-700 hover:border-red-200'
                  }`}
                  title={isRefunded ? 'Remove refund mark' : 'Mark refund to candidate'}
                >
                  <RotateCcw size={15} />
                  {savingRefund ? 'Updating…' : isRefunded ? 'Undo Refund' : 'Mark as Refunded'}
                </button>
              )}
              {isOps && (
                <button
                  onClick={handleDownloadReceipt}
                  disabled={downloading}
                  className="btn-primary inline-flex items-center gap-2"
                >
                  <FileDown size={16} />
                  {downloading ? 'Generating…' : 'Download Receipt'}
                </button>
              )}
              {enrollment.is_advance && (
                <span className="inline-flex rounded-md bg-violet-50 px-2 py-1 text-xs font-semibold text-violet-700 ring-1 ring-inset ring-violet-100">
                  Advance
                </span>
              )}
              {isRefunded ? (
                <Badge status="rejected">Refunded</Badge>
              ) : (
                <Badge status={Number(totalPending) > 0 ? 'active' : 'completed'} />
              )}
            </div>
          </div>
          {isRefunded && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              <span className="font-semibold">Refund issued to this candidate.</span>
              {' '}Payment of {fmtINR(grossPaid)} has been returned in full — net collected is ₹0 and the linked tax invoice is marked REFUNDED.
            </div>
          )}
          <div className="mt-4 pt-4 border-t border-gray-50 flex flex-col sm:flex-row sm:items-center gap-2">
            <span className="text-xs text-gray-400 uppercase tracking-wider">TeleCRM Link</span>
            {enrollment.telecrm_link ? (
              <a href={enrollment.telecrm_link} target="_blank" rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-primary-600 hover:underline truncate max-w-full">
                {enrollment.telecrm_link}
                <ExternalLink size={13} className="shrink-0" />
              </a>
            ) : (
              <span className="text-sm text-gray-400">Not added</span>
            )}
            {canEditTelecrm && (
              <button onClick={openEditTelecrm}
                className="ml-auto inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-primary-600 hover:bg-primary-50 px-2.5 py-1.5 rounded-lg transition-colors">
                <Pencil size={13} /> Edit
              </button>
            )}
          </div>
        </CardBody>
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
        <Card>
          <CardBody>
            <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider">Total Fee</p>
            <p className="text-base sm:text-xl font-bold text-gray-900 mt-0.5 break-words">{fmtINR(enrollment.total_amount)}</p>
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider">Paid{isRefunded ? ' (Net)' : ''}</p>
            <p className={`text-base sm:text-xl font-bold mt-0.5 break-words ${isRefunded ? 'text-red-600' : 'text-emerald-600'}`}>{fmtINR(totalPaid)}</p>
            {isRefunded && <p className="text-[10px] text-red-500 mt-0.5">Refunded {fmtINR(grossPaid)}</p>}
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider">Pending</p>
            <p className="text-base sm:text-xl font-bold text-amber-600 mt-0.5 break-words">{fmtINR(totalPending)}</p>
            {isRefunded && <p className="text-[10px] text-gray-400 mt-0.5">Full fee after refund</p>}
          </CardBody>
        </Card>
        <Card>
          <CardBody>
            <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider">Deal Type</p>
            <p className="text-base sm:text-xl font-bold text-gray-900 mt-0.5 capitalize break-words">{enrollment.deal_type}</p>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <h3 className="font-semibold text-gray-900">Payment History ({payments.length})</h3>
        </CardHeader>
        <CardBody className="p-0">
          <Table columns={paymentColumns} data={payments} />
          {!payments.length && (
            <div className="text-center py-12 text-sm text-gray-400">No payments recorded yet</div>
          )}
        </CardBody>
      </Card>

      <Modal open={!!viewPayment} onClose={() => setViewPayment(null)}
        title={viewPayment ? `Payment Receipt — ${fmtINR(viewPayment.amount_paid)}` : ''} size="xl">
        {viewPayment && (
          <div className="grid grid-cols-2 gap-3">
            {getReceiptUrls(viewPayment).map((u, i) => (
              <img key={i} src={u} alt={`Payment receipt ${i + 1}`}
                className="w-full rounded-xl object-contain max-h-[70vh] bg-gray-50 border border-gray-100" />
            ))}
          </div>
        )}
      </Modal>
      <Modal open={showEditBank} onClose={() => { setShowEditBank(false); setBankEdit(null); }} title="Edit Bank Account" size="sm">
        {bankEdit && (
          <form onSubmit={saveBank} className="space-y-4">
            <div className="bg-blue-50 border border-blue-100 rounded-xl p-4">
              <p className="font-semibold text-gray-900">{enrollment?.student_name}</p>
              <p className="text-sm text-gray-500">{enrollment?.course_name}</p>
              <p className="text-xs text-gray-500 mt-1">Payment of ₹{Number(bankEdit.amount_paid).toLocaleString()}</p>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Bank Account</label>
              <select className="input-field" value={bankEdit.bank_account_id || ''}
                onChange={(e) => setBankEdit({ ...bankEdit, bank_account_id: e.target.value })}>
                <option value="">No account selected</option>
                {bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>{accountLabel(b)}</option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button type="button" onClick={() => { setShowEditBank(false); setBankEdit(null); }} className="px-4 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-xl transition-colors">Cancel</button>
              <button type="submit" disabled={savingBank}
                className="flex items-center gap-2 px-4 py-2.5 bg-primary-600 text-white text-sm font-medium rounded-xl hover:bg-primary-700 disabled:opacity-50 transition-colors">
                <Save size={15} /> {savingBank ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        )}
      </Modal>
      <Modal open={showEditTelecrm} onClose={() => setShowEditTelecrm(false)} title="Edit TeleCRM Link">
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">TeleCRM Link *</label>
            <input
              value={telecrmInput}
              onChange={(e) => setTelecrmInput(e.target.value)}
              placeholder="https://neoskills.telecrm.in/..."
              className="w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
            <p className="text-xs text-gray-400 mt-1">Link to this candidate's deal in TeleCRM.</p>
          </div>
          <div className="flex justify-end gap-3">
            <button onClick={() => setShowEditTelecrm(false)} className="px-4 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-xl transition-colors">Cancel</button>
            <button onClick={saveTelecrm} disabled={savingTelecrm}
              className="flex items-center gap-2 px-4 py-2.5 bg-primary-600 text-white text-sm font-medium rounded-xl hover:bg-primary-700 disabled:opacity-50 transition-colors">
              <Save size={15} /> {savingTelecrm ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
