import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Plus, Search, FileText, Download, Pencil, Trash2, Save, X, ArrowLeft, Settings2, Printer, Upload, FileCheck2,
  ChevronDown, ChevronRight, RotateCcw,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../context/ToastContext';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { Card, CardBody } from '../components/ui/Card';
import Badge from '../components/ui/Badge';
import Modal from '../components/ui/Modal';
import GstInvoiceDocument from '../components/GstInvoiceDocument';
import QuotationDocument from '../components/QuotationDocument';
import { INDIAN_STATES } from '../constants/states';
import { istDate } from '../utils/ist';

const EMPTY_ITEM = { description: '', participants: 1, unit_price: '' };
const DOC_DEFAULTS = {
  docType: 'invoice',
  taxMode: 'exclusive',
  taxRate: 18,
  currency: 'INR',
  color: '#1f4e79',
  fontSize: 13,
  logo: '',
  terms: '',
};
const DOC_LABELS = { invoice: 'Tax Invoice', proforma: 'Proforma Invoice', quotation: 'Quotation' };
const PAGE_TITLES = { all: 'GST Documents', invoice: 'Tax Invoices', proforma: 'Proforma Invoices', quotation: 'Quotations' };
const CREATE_LABELS = { invoice: 'Create Invoice', proforma: 'Create Proforma', quotation: 'Create Quotation' };
const DATE_LABELS = { invoice: 'Invoice Date', proforma: 'Proforma Date', quotation: 'Quotation Date' };
const QUOTATION_DEFAULT_TERMS = [
  'Prices are quoted in Indian Rupees (INR) per participant. GST is charged extra as per prevailing rates.',
  'This quotation is valid for 15 days from the date of issue.',
  'Payment: 100% advance before commencement of training, by bank transfer to the account given.',
  'Training dates, duration and delivery mode will be confirmed by mutual agreement.',
  'Any change in scope, duration or delivery mode may be re-quoted.',
  'Subject to Pune jurisdiction.',
].join('\n');
const DOC_TYPE_BADGES = {
  invoice: { status: 'approved', label: 'Tax Invoice' },
  proforma: { status: 'started', label: 'Proforma' },
  quotation: { status: 'planned', label: 'Quotation' },
};
const STATUS_OPTIONS = {
  invoice: [{ value: 'unpaid', label: 'Unpaid' }, { value: 'paid', label: 'Paid' }, { value: 'refunded', label: 'Refunded' }],
  proforma: [{ value: 'draft', label: 'Draft' }, { value: 'sent', label: 'Sent' }],
  quotation: [
    { value: 'draft', label: 'Draft' }, { value: 'sent', label: 'Sent' },
    { value: 'accepted', label: 'Accepted' }, { value: 'rejected', label: 'Rejected' },
  ],
};

function normalizeDocType(value) {
  const v = String(value || '').toLowerCase();
  if (v === 'quotation' || v.includes('quotation')) return 'quotation';
  if (v === 'proforma' || v.includes('proforma')) return 'proforma';
  return 'invoice';
}

function addDaysISO(value, days) {
  const d = new Date(value || Date.now());
  if (Number.isNaN(d.getTime())) return '';
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function dateInput(value) {
  if (!value) return '';
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const d = new Date(text);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function settingsTermsText(settings) {
  const list = Array.isArray(settings?.terms)
    ? settings.terms
    : (() => { try { return JSON.parse(settings?.terms || '[]'); } catch { return []; } })();
  return list.join('\n');
}

function emptyForm() {
  return {
    id: null,
    invoice_number: '',
    invoice_date: istDate(),
    reference: '',
    student_name: '',
    company: '',
    location: '',
    state_name: '',
    state_code: '',
    city: '',
    customer_gstin: '',
    poc: '',
    status: 'paid',
    sac: '',
    items: [{ ...EMPTY_ITEM }],
    collected: '',
    collectedOn: false,
    valid_until: '',
    subject: '',
    intro_text: '',
    acceptance_text: '',
    enrollment_id: null,
  };
}

function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
const cNum = (n) => (n === '' || n == null ? '' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }));

function computeGst(form, settings, doc = {}) {
  const rate = Number(doc.taxRate ?? settings.tax_rate) || 18;
  const inclusive = doc.taxMode === 'inclusive';
  const exportBill = String(form.state_code || '') === '99';
  const sameState = !exportBill && (String(form.state_code || '') === String(settings.state_code || ''));
  const items = (form.items || []).map((it) => {
    const participants = Number(it.participants) || 1;
    const unit_price = Number(it.unit_price) || 0;
    return { ...it, participants, unit_price, amount: round2(participants * unit_price) };
  });
  const gross = round2(items.reduce((s, it) => s + it.amount, 0));
  let taxable = gross;
  let gst = 0;
  if (!exportBill) gst = inclusive ? round2(gross - gross / (1 + rate / 100)) : round2(gross * (rate / 100));
  if (inclusive) taxable = round2(gross - gst);

  let cgst = 0, sgst = 0, igst = 0;
  if (sameState) {
    cgst = round2(gst / 2);
    sgst = round2(gst - cgst);
  } else if (!exportBill) {
    igst = gst;
  }
  const sum = round2(taxable + cgst + sgst + igst);
  const total = Math.round(sum);
  const roundOff = round2(total - sum);
  return {
    items, subtotal: taxable, gross, total, roundOff,
    exportBill, sameState,
    cgst, sgst, igst,
    cgstRate: sameState ? round2(rate / 2) : 0,
    sgstRate: sameState ? round2(rate / 2) : 0,
    igstRate: !sameState && !exportBill ? rate : 0,
    hasTax: !exportBill && gst > 0,
  };
}

export default function GSTInvoices() {
  const toast = useToast();
  const { user, readOnly } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState('register');
  const [form, setForm] = useState(emptyForm());
  const [invoices, setInvoices] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [settings, setSettings] = useState({ tax_rate: 18, state_code: '27', prefix: 'NS', sac: '999293', inclusive: true });
  const [doc, setDoc] = useState({ ...DOC_DEFAULTS });
  const [enrollments, setEnrollments] = useState([]);
  const [pendingEnrolls, setPendingEnrolls] = useState([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [showAwaiting, setShowAwaiting] = useState(false);
  const [enrollSearch, setEnrollSearch] = useState('');
  const [showEnrollPicker, setShowEnrollPicker] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(null);
  const [refundingId, setRefundingId] = useState(null);
  const logoRef = useRef(null);
  const jsonRef = useRef(null);

  const load = useCallback(async (p = 1, s = '', t = 'all') => {
    try {
      setLoading(true);
      const data = await api.gstInvoices.list({ page: p, limit: 20, search: s, type: t === 'all' ? '' : t });
      setInvoices(data.invoices || []);
      setTotal(data.total || 0);
    } catch (e) { toast.error(e.message); }
    finally { setLoading(false); }
  }, [toast]);

  useEffect(() => {
    if (mode === 'register') load(page, search, typeFilter);
  }, [mode, page, search, typeFilter, load]);

  const loadPendingEnrollments = useCallback(async () => {
    try {
      setPendingLoading(true);
      const list = await api.gstInvoices.pendingEnrollments();
      setPendingEnrolls(list || []);
    } catch (e) { /* non-fatal */ }
    finally { setPendingLoading(false); }
  }, []);

  useEffect(() => {
    if (mode === 'register') loadPendingEnrollments();
  }, [mode, typeFilter, loadPendingEnrollments]);

  useEffect(() => {
    api.gstSettings.get().then((s) => {
      setSettings(s);
      setDoc((d) => ({ ...d, terms: d.terms || settingsTermsText(s) }));
    }).catch(() => {});
  }, []);

  function set(patch) { setForm((f) => ({ ...f, ...(typeof patch === 'function' ? patch(f) : patch) })); }
  function patchDoc(patch) { setDoc((d) => ({ ...d, ...patch })); }

  function changeDocType(value) {
    setDoc((d) => ({
      ...d,
      docType: value,
      terms: value === 'quotation' && (!d.terms || d.terms === settingsTermsText(settings))
        ? QUOTATION_DEFAULT_TERMS
        : d.terms,
    }));
    setForm((f) => {
      const allowed = STATUS_OPTIONS[value].map((o) => o.value);
      return {
        ...f,
        status: allowed.includes(f.status) ? f.status : allowed[0],
        is_refunded: value === 'invoice' && f.status === 'refunded',
        valid_until: value === 'quotation'
          ? (f.valid_until || addDaysISO(f.invoice_date, 15))
          : '',
      };
    });
  }

  function handleLogoFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => patchDoc({ logo: reader.result });
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  function updateItem(index, patch) {
    setForm((f) => {
      const items = f.items.map((it, i) => (i === index ? { ...it, ...patch } : it));
      return { ...f, items };
    });
  }
  function addItem() { setForm((f) => ({ ...f, items: [...f.items, { ...EMPTY_ITEM }] })); }
  function removeItem(index) {
    setForm((f) => ({ ...f, items: f.items.length > 1 ? f.items.filter((_, i) => i !== index) : f.items }));
  }

  function onCollectedChange(v) {
    set({ collected: v });
    if (v && Number(v) > 0) {
      updateItem(0, { unit_price: round2(Number(v)) });
      patchDoc({ taxMode: 'inclusive', taxRate: doc.taxRate || Number(settings.tax_rate) || 18 });
    }
  }

  function openEnrollPicker() {
    // For tax invoices only GST-bank enrollments that still need an invoice
    // are offered; other document types keep the full enrollment list.
    if (doc.docType === 'invoice') {
      if (!pendingEnrolls.length) loadPendingEnrollments();
      setEnrollments(pendingEnrolls);
      setShowEnrollPicker(true);
      return;
    }
    api.enrollments.list({}).then((en) => { setEnrollments(en); setShowEnrollPicker(true); }).catch(() => {});
  }

  function selectEnrollment(en) {
    setForm((f) => ({
      ...f,
      id: f.id,
      enrollment_id: en.id,
      student_name: en.student_name || '',
      city: en.student_city || '',
      items: [{ description: en.course_name || 'Training Service', participants: 1, unit_price: en.total_amount || '' }],
      state_name: settings.state || '',
      state_code: settings.state_code || '',
      bank_account_name: en.bank_account_name || '',
      bank_account_number: en.bank_account_number || '',
      bank_ifsc: en.bank_ifsc || '',
    }));
    setShowEnrollPicker(false);
    setEnrollSearch('');
  }

  function createFromEnrollment(en) {
    setForm({
      ...emptyForm(),
      enrollment_id: en.id,
      student_name: en.student_name || '',
      city: en.student_city || '',
      reference: `Enrollment #${en.id}`,
      status: Number(en.pending_amount) > 0 ? 'unpaid' : 'paid',
      items: [{ description: en.course_name || 'Training Service', participants: 1, unit_price: en.total_amount || '' }],
      state_name: settings.state || '',
      state_code: settings.state_code || '',
      bank_account_name: en.bank_account_name || '',
      bank_account_number: en.bank_account_number || '',
      bank_ifsc: en.bank_ifsc || '',
    });
    setDoc({
      ...DOC_DEFAULTS,
      docType: 'invoice',
      // The enrollment amount is the money actually received, so the invoice
      // total must match it — GST is already included in that amount.
      taxMode: 'inclusive',
      taxRate: Number(settings.tax_rate) || 18,
      terms: settingsTermsText(settings),
    });
    setShowAwaiting(false);
    setMode('create');
  }

  const filteredEnrollments = enrollments.filter((en) => {
    const q = enrollSearch.toLowerCase();
    return !q || en.student_name?.toLowerCase().includes(q)
      || en.student_phone?.toLowerCase().includes(q)
      || en.course_name?.toLowerCase().includes(q);
  }).slice(0, 30);

  function handleNew() {
    const targetType = typeFilter === 'all' ? 'invoice' : typeFilter;
    setForm({
      ...emptyForm(),
      status: STATUS_OPTIONS[targetType][0].value,
      valid_until: targetType === 'quotation' ? addDaysISO(istDate(), 15) : '',
    });
    setDoc({
      ...DOC_DEFAULTS,
      docType: targetType,
      taxRate: Number(settings.tax_rate) || 18,
      terms: targetType === 'quotation' ? QUOTATION_DEFAULT_TERMS : settingsTermsText(settings),
    });
    setMode('create');
  }

  async function handleSave() {
    if (!form.student_name.trim()) return toast.error('Enter customer / student name');
    if (!form.items.length || !form.items[0].description) return toast.error('Add a module description');
    setSaving(true);
    try {
      const payload = {
        ...form,
        invoice_number: String(form.invoice_number || '').trim(),
        invoice_date: form.invoice_date,
        sac: form.sac || settings.sac,
        prefix: settings.prefix,
        state: form.state_name,
        doc_type: doc.docType,
        valid_until: doc.docType === 'quotation' ? (form.valid_until || addDaysISO(form.invoice_date, 15)) : null,
        tax_mode: doc.taxMode,
        tax_rate: doc.taxRate,
        currency: doc.currency,
        theme_color: doc.color,
        font_size: doc.fontSize,
        logo_data: doc.logo,
        terms_override: doc.terms,
        is_refunded: doc.docType === 'invoice' && (form.status === 'refunded' || !!form.is_refunded),
      };
      delete payload.id;
      delete payload.status_before_refund;
      if (form.id) {
        await api.gstInvoices.update(form.id, payload);
        toast.success(`${DOC_LABELS[doc.docType]} updated`);
      } else {
        const saved = await api.gstInvoices.create(payload);
        toast.success(`${DOC_LABELS[doc.docType]} ${saved.invoice_number} created`);
        setForm(emptyForm());
      }
      const nextFilter = typeFilter === 'all' ? 'all' : doc.docType;
      setTypeFilter(nextFilter);
      await load(1, '', nextFilter);
      loadPendingEnrollments();
      setMode('register');
    } catch (e) { toast.error(e.message); }
    finally { setSaving(false); }
  }

  async function handleEdit(r) {
    const items = Array.isArray(r.items) && r.items.length ? r.items : [{ ...EMPTY_ITEM }];
    const savedRate = Number(r.igst_rate || 0) || Number(r.cgst_rate || 0) + Number(r.sgst_rate || 0);
    setForm({
      ...emptyForm(), ...r, id: r.id, invoice_date: dateInput(r.invoice_date),
      state_name: r.state || '', state_code: r.state_code || '',
      items, collected: '', collectedOn: false, valid_until: dateInput(r.valid_until),
    });
    setDoc({
      ...DOC_DEFAULTS,
      docType: normalizeDocType(r.doc_type),
      taxMode: r.tax_mode || 'exclusive',
      taxRate: savedRate || Number(r.tax_rate) || Number(settings.tax_rate) || 18,
      currency: r.currency || 'INR',
      color: r.theme_color || '#1f4e79',
      fontSize: Number(r.font_size) || 13,
      logo: r.logo_data || '',
      terms: r.terms_override
        || (normalizeDocType(r.doc_type) === 'quotation' ? QUOTATION_DEFAULT_TERMS : settingsTermsText(settings)),
    });
    setMode('create');
  }

  async function handleDelete(r) {
    if (!window.confirm(`Delete document ${r.invoice_number}?`)) return;
    try {
      await api.gstInvoices.remove(r.id);
      toast.success('Document deleted');
      await load(page, search, typeFilter);
    } catch (e) { toast.error(e.message); }
  }

  async function handleConvert(r) {
    if (!window.confirm(`Convert ${r.invoice_number} to a Tax Invoice?`)) return;
    try {
      const saved = await api.gstInvoices.convert(r.id);
      toast.success(`Tax invoice ${saved.invoice_number} created`);
      const nextFilter = typeFilter === 'all' ? 'all' : 'invoice';
      setTypeFilter(nextFilter);
      await load(1, '', nextFilter);
      setMode('register');
    } catch (e) { toast.error(e.message); }
  }

  async function handleDownload(r) {
    setDownloading(r.id);
    try {
      const type = normalizeDocType(r.doc_type);
      const label = type === 'quotation' ? 'Quotation' : type === 'proforma' ? 'Proforma' : 'GST';
      await api.gstInvoices.downloadPdf(r.id, `${label}-${r.invoice_number}.pdf`);
    } catch (e) { toast.error(e.message); }
    finally { setDownloading(null); }
  }

  async function handleRefundToggle(r) {
    const next = !(r.is_refunded || r.status === 'refunded');
    if (!window.confirm(next
      ? `Mark ${r.invoice_number} as REFUNDED? The linked enrollment will also be marked refunded and net collected will become ₹0.`
      : `Remove the refund mark from ${r.invoice_number}? The linked enrollment will be updated as well.`)) return;
    try {
      setRefundingId(r.id);
      await api.gstInvoices.refund(r.id, next);
      toast.success(next ? 'Invoice marked as refunded' : 'Refund mark removed');
      await load(page, search, typeFilter);
      loadPendingEnrollments();
    } catch (e) { toast.error(e.message); }
    finally { setRefundingId(null); }
  }

  const c = computeGst(form, settings, doc);
  // Enrollment invoices carry the bank account the money landed in; use it in
  // the preview instead of the generic GST-settings bank.
  const previewSettings = {
    ...settings,
    bank_account_name: form.bank_account_name || settings.bank_account_name,
    bank_account_number: form.bank_account_number || settings.bank_account_number,
    bank_ifsc: form.bank_account_name ? (form.bank_ifsc || '') : settings.bank_ifsc,
  };

  function handleSaveJson() {
    const payload = {
      dtype: doc.docType,
      tmode: doc.taxMode,
      trate: doc.taxRate,
      cur: doc.currency,
      col: doc.color,
      fs: doc.fontSize,
      logo: doc.logo,
      company: [settings.entity_name, settings.address, settings.website, settings.phone, `GSTIN: ${settings.gstin || ''}`].filter(Boolean).join('\n'),
      party: [form.student_name, form.company, form.location, `GSTIN: ${form.customer_gstin || '-'}`].filter(Boolean).join('\n'),
      details: [`${DOC_LABELS[doc.docType]} No.: ${form.invoice_number || ''}`, `Date: ${form.invoice_date || ''}`, `Reference: ${form.reference || ''}`].join('\n'),
      bank: [settings.bank_account_name, settings.bank_account_number, settings.bank_ifsc].filter(Boolean).join('\n'),
      terms: doc.terms,
      items: c.items.map((it) => ({ desc: it.description || '', sac: form.sac || settings.sac, qty: it.participants, rate: it.unit_price })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(form.invoice_number || doc.docType).replace(/[^a-z0-9]+/gi, '_')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleLoadJson(file) {
    try {
      const d = JSON.parse(await file.text());
      const party = String(d.party || '');
      const partyLines = party.split('\n');
      const details = String(d.details || '');
      const match = (re) => details.match(re)?.[1]?.trim() || '';
      const dateValue = match(/Date:\s*(.+)/i);
      const parsedDate = dateValue ? new Date(dateValue) : null;
      patchDoc({
        docType: normalizeDocType(d.dtype || doc.docType),
        taxMode: d.tmode === 'inclusive' ? 'inclusive' : d.tmode === 'exclusive' ? 'exclusive' : doc.taxMode,
        taxRate: Number(d.trate) || doc.taxRate,
        currency: d.cur || doc.currency,
        color: d.col || doc.color,
        fontSize: Number(d.fs) || doc.fontSize,
        logo: d.logo || doc.logo,
        terms: d.terms || doc.terms,
      });
      set((f) => ({
        ...f,
        student_name: partyLines[0] || f.student_name,
        company: partyLines[1] || f.company,
        location: partyLines[2] || f.location,
        customer_gstin: party.match(/GSTIN:\s*(.+)/i)?.[1]?.trim() || f.customer_gstin,
        state_code: party.match(/State Code:\s*(\d+)/i)?.[1] || f.state_code,
        reference: match(/Reference:\s*(.+)/i) || f.reference,
        invoice_date: parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString().slice(0, 10) : f.invoice_date,
        items: Array.isArray(d.items) && d.items.length
          ? d.items.map((it) => ({
            description: it.desc || it.description || '',
            participants: Number(it.qty ?? it.participants) || 1,
            unit_price: Number(String(it.rate ?? it.unit_price ?? '').replace(/[^0-9.-]/g, '')) || '',
          }))
          : f.items,
      }));
      toast.success('JSON loaded into invoice');
    } catch { toast.error('Invalid JSON file'); }
  }

  const statusBadge = (s) => ({
    paid: <Badge status="approved">PAID</Badge>,
    unpaid: <Badge status="pending">UNPAID</Badge>,
    cancelled: <Badge status="rejected">CANCELLED</Badge>,
    draft: <Badge status="inactive">DRAFT</Badge>,
    sent: <Badge status="started">SENT</Badge>,
    accepted: <Badge status="approved">ACCEPTED</Badge>,
    rejected: <Badge status="rejected">REJECTED</Badge>,
    refunded: <Badge status="rejected">REFUNDED</Badge>,
  }[s] || String(s || '').toUpperCase());

  const columns = [
    { key: 'doc_type', label: 'Type', render: (r) => {
      const meta = DOC_TYPE_BADGES[normalizeDocType(r.doc_type)];
      return <Badge status={meta.status}>{meta.label}</Badge>;
    } },
    { key: 'invoice_number', label: 'Document No.', render: (r) => <span className="font-semibold text-gray-900">{r.invoice_number}</span> },
    { key: 'invoice_date', label: 'Date', render: (r) => new Date(r.invoice_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) },
    { key: 'student_name', label: 'Customer', render: (r) => (
      <div>
        <p className="font-medium">{r.student_name}</p>
        {r.company && <p className="text-xs text-gray-400">{r.company}</p>}
        {(r.is_refunded || r.status === 'refunded') && (
          <p className="text-[10px] font-semibold text-red-600 mt-0.5">Refunded to candidate</p>
        )}
      </div>
    ) },
    { key: 'state', label: 'State', render: (r) => r.state || <span className="text-gray-400">—</span> },
    { key: 'subtotal', label: 'Taxable', render: (r) => `₹${Number(r.subtotal).toLocaleString()}` },
    { key: 'gst', label: 'GST', render: (r) => {
      const g = r.gst_type === 'igst' ? `IGST ₹${Number(r.igst).toLocaleString()}`
        : r.gst_type === 'cgst_sgst' ? `C+S ₹${(Number(r.cgst) + Number(r.sgst)).toLocaleString()}`
          : '0';
      return <span className="text-gray-600">{g}</span>;
    } },
    { key: 'total_amount', label: 'Total', render: (r) => <span className="text-primary-700 font-semibold">₹{Number(r.total_amount).toLocaleString()}</span> },
    { key: 'status', label: 'Status', render: (r) => statusBadge(r.status) },
    { key: 'actions', label: '', render: (r) => (
      <div className="flex items-center gap-1">
        <button onClick={() => handleDownload(r)} disabled={downloading === r.id} className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-500 hover:text-primary-600" title="Download PDF">
          <Download size={15} />
        </button>
        {!readOnly && (
          <>
            {normalizeDocType(r.doc_type) === 'invoice' && (
              <button onClick={() => handleRefundToggle(r)} disabled={refundingId === r.id}
                className={`p-1.5 hover:bg-gray-100 rounded-lg ${r.is_refunded || r.status === 'refunded' ? 'text-red-600 hover:text-red-700' : 'text-gray-500 hover:text-red-600'}`}
                title={r.is_refunded || r.status === 'refunded' ? 'Undo refund' : 'Mark as refunded'}>
                <RotateCcw size={15} />
              </button>
            )}
            {normalizeDocType(r.doc_type) !== 'invoice' && (
              <button onClick={() => handleConvert(r)} className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-500 hover:text-emerald-600" title="Convert to Tax Invoice">
                <FileCheck2 size={15} />
              </button>
            )}
            <button onClick={() => handleEdit(r)} className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-500 hover:text-blue-600" title="Edit">
              <Pencil size={15} />
            </button>
            <button onClick={() => handleDelete(r)} className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-500 hover:text-red-600" title="Delete">
              <Trash2 size={15} />
            </button>
          </>
        )}
      </div>
    ) },
  ];

  const showCollectedField = doc.docType !== 'quotation'
    && (form.collectedOn || settings.inclusive || doc.taxMode === 'inclusive');
  const activeType = typeFilter === 'all' ? null : typeFilter;
  const pageTitle = PAGE_TITLES[typeFilter] || PAGE_TITLES.all;
  const countLabel = activeType ? DOC_LABELS[activeType].toLowerCase() : 'document';
  const createLabel = activeType ? CREATE_LABELS[activeType] : 'New Document';

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{mode === 'create' ? DOC_LABELS[doc.docType] : pageTitle}</h1>
          <p className="text-sm text-gray-400 mt-0.5">{total} {countLabel}{total !== 1 ? 's' : ''}</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => navigate('/gst-settings')} className="btn-secondary flex items-center gap-2">
            <Settings2 size={16} /> Settings
          </button>
          {!readOnly && mode === 'register' && (
            <button onClick={handleNew} className="btn-primary flex items-center gap-2 shadow-sm">
              <Plus size={16} /> {createLabel}
            </button>
          )}
        </div>
      </div>

      {mode === 'create' ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <div className="space-y-5">
            <Card>
              <CardBody className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-gray-900">{form.id ? 'Edit' : 'New'} {DOC_LABELS[doc.docType]}</h3>
                  <button onClick={() => setMode('register')} className="btn-secondary text-xs flex items-center gap-1.5"><ArrowLeft size={13} /> Back</button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">{DATE_LABELS[doc.docType]}</label>
                    <input type="date" className="input-field" value={form.invoice_date} onChange={(e) => set({ invoice_date: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">
                      {doc.docType === 'quotation' ? 'Quotation Number' : doc.docType === 'proforma' ? 'Proforma Number' : 'Invoice Number'}
                    </label>
                    <input className="input-field" value={form.invoice_number || ''}
                      onChange={(e) => set({ invoice_number: e.target.value })}
                      placeholder="Leave blank to auto-generate" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">Reference</label>
                    <input className="input-field" value={form.reference} onChange={(e) => set({ reference: e.target.value })} placeholder="Ref no" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">Status</label>
                    <select className="input-field" value={form.status} onChange={(e) => set({ status: e.target.value })}>
                      {STATUS_OPTIONS[doc.docType].map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                      {!STATUS_OPTIONS[doc.docType].some((s) => s.value === form.status) && form.status && (
                        <option value={form.status}>{String(form.status).toUpperCase()}</option>
                      )}
                    </select>
                  </div>
                  {doc.docType === 'quotation' && (
                    <div>
                      <label className="text-xs text-gray-500 font-medium mb-1 block">Valid Until</label>
                      <input type="date" className="input-field" value={form.valid_until || ''} onChange={(e) => set({ valid_until: e.target.value })} />
                    </div>
                  )}
                </div>

                <button onClick={openEnrollPicker} className="btn-secondary w-full text-xs py-2">Pick from Enrollments…</button>

                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2">
                    <label className="text-xs text-gray-500 font-medium mb-1 block">Customer Name *</label>
                    <input className="input-field" value={form.student_name} onChange={(e) => set({ student_name: e.target.value })} placeholder="Bill to name" />
                  </div>
                  <div className="col-span-2">
                    <label className="text-xs text-gray-500 font-medium mb-1 block">Company (optional, B2B)</label>
                    <input className="input-field" value={form.company} onChange={(e) => set({ company: e.target.value })} />
                  </div>
                  <div className="col-span-2">
                    <label className="text-xs text-gray-500 font-medium mb-1 block">Location (address)</label>
                    <input className="input-field" value={form.location} onChange={(e) => set({ location: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">State *</label>
                    <select className="input-field" value={form.state_name}
                      onChange={(e) => {
                        const st = INDIAN_STATES.find((x) => x.name === e.target.value);
                        set({ state_name: st?.name || '', state_code: st?.code || '' });
                      }}>
                      <option value="">Select state / export…</option>
                      {INDIAN_STATES.map((s) => <option key={s.code} value={s.name}>{s.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">State Code</label>
                    <input className="input-field" value={form.state_code} onChange={(e) => set({ state_code: e.target.value })} placeholder="auto" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">Customer GSTN (opt)</label>
                    <input className="input-field" value={form.customer_gstin} onChange={(e) => set({ customer_gstin: e.target.value })} placeholder="B2B only" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">POC / Salesperson</label>
                    <input className="input-field" value={form.poc} onChange={(e) => set({ poc: e.target.value })} placeholder={user?.name} />
                  </div>
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardBody className="space-y-2">
                <h3 className="font-semibold text-gray-900">Line Items</h3>
                {showCollectedField && (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm flex items-end gap-3">
                    <div className="flex-1">
                      <label className="text-xs text-amber-700 font-medium mb-1 block">Total collected (GST-inclusive ₹)</label>
                      <input className="input-field" type="number" value={form.collected} onChange={(e) => onCollectedChange(e.target.value)} placeholder="e.g. 100300" />
                    </div>
                    <p className="text-xs text-amber-600 pb-2">Auto-splits taxable + GST @{settings.tax_rate}%</p>
                  </div>
                )}
                {form.items.map((item, index) => (
                  <div key={index} className="grid grid-cols-1 gap-2 border border-gray-100 rounded-xl p-2 bg-gray-50/40">
                    <div className="flex items-center gap-2">
                      <input className="input-field flex-1" placeholder="Module / description" value={item.description}
                        onChange={(e) => updateItem(index, { description: e.target.value })} />
                      <button onClick={() => removeItem(index)} className="p-1.5 hover:bg-red-50 rounded-lg text-gray-400 hover:text-red-600 shrink-0"><X size={15} /></button>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <input className="input-field w-16 text-right" placeholder="No." type="number" value={item.participants}
                        onChange={(e) => updateItem(index, { participants: e.target.value })} />
                      <input className="input-field flex-1 min-w-[120px] text-right" placeholder={doc.taxMode === 'inclusive' ? 'Unit price (incl. tax ₹)' : 'Unit price (taxable ₹)'} type="number" value={item.unit_price}
                        onChange={(e) => updateItem(index, { unit_price: e.target.value })} />
                      <span className="w-24 text-right text-sm font-medium text-gray-700">₹{cNum((Number(item.participants) || 1) * (Number(item.unit_price) || 0))}</span>
                    </div>
                  </div>
                ))}
                <button onClick={addItem} className="text-sm text-primary-600 hover:text-primary-700 font-medium flex items-center gap-1.5"><Plus size={15} /> Add line item</button>
              </CardBody>
            </Card>

            {doc.docType === 'quotation' && (
              <Card>
                <CardBody className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-gray-900">Quotation content</h3>
                    <span className="text-[11px] text-gray-400">Shown on the quotation template</span>
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">Subject</label>
                    <input className="input-field" value={form.subject}
                      onChange={(e) => set({ subject: e.target.value })}
                      placeholder={`Quotation for Training Services for ${form.student_name || 'Customer'} Team Members`} />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">Introduction</label>
                    <textarea className="input-field min-h-[72px]" value={form.intro_text}
                      onChange={(e) => set({ intro_text: e.target.value })}
                      placeholder={`Dear Sir/Madam, thank you for your enquiry. We are pleased to submit our quotation for training services for ${form.student_name || 'your team'}, as detailed below.`} />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">Customer acceptance line</label>
                    <input className="input-field" value={form.acceptance_text}
                      onChange={(e) => set({ acceptance_text: e.target.value })}
                      placeholder="We accept this quotation for the participants listed above." />
                  </div>
                </CardBody>
              </Card>
            )}

            <Card>
              <CardBody className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-gray-900">Document setup</h3>
                  <span className="text-[11px] text-gray-400">{DOC_LABELS[doc.docType]} template</span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">Document</label>
                    <select className="input-field" value={doc.docType} onChange={(e) => changeDocType(e.target.value)}>
                      <option value="invoice">Tax Invoice</option>
                      <option value="proforma">Proforma Invoice</option>
                      <option value="quotation">Quotation</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">Tax</label>
                    <select className="input-field" value={doc.taxMode} onChange={(e) => patchDoc({ taxMode: e.target.value })}>
                      <option value="exclusive">Extra</option>
                      <option value="inclusive">Included</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">Rate %</label>
                    <input className="input-field" type="number" min="0" max="100" step="0.01" value={doc.taxRate}
                      onChange={(e) => patchDoc({ taxRate: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">Currency</label>
                    <select className="input-field" value={doc.currency} onChange={(e) => patchDoc({ currency: e.target.value })}>
                      <option value="INR">INR</option><option value="USD">USD</option>
                      <option value="EUR">EUR</option><option value="GBP">GBP</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">Colour</label>
                    <input className="input-field h-[38px] p-1" type="color" value={doc.color || '#1f4e79'}
                      onChange={(e) => patchDoc({ color: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">Font</label>
                    <input className="input-field" type="number" min="10" max="18" step="1" value={doc.fontSize}
                      onChange={(e) => patchDoc({ fontSize: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">SAC / HSN</label>
                    <input className="input-field" value={form.sac} onChange={(e) => set({ sac: e.target.value })} placeholder={settings.sac || '999293'} />
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">Logo</label>
                    <label className="btn-secondary cursor-pointer flex items-center justify-center gap-1.5 h-[38px] text-xs">
                      <Upload size={13} /> Upload
                      <input ref={logoRef} type="file" accept="image/*" hidden onChange={handleLogoFile} />
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-secondary text-xs flex items-center gap-1.5" onClick={handleSaveJson}>
                    <Download size={13} /> Save JSON
                  </button>
                  <button type="button" className="btn-secondary text-xs flex items-center gap-1.5" onClick={() => jsonRef.current?.click()}>
                    <Upload size={13} /> Load JSON
                  </button>
                  <input ref={jsonRef} type="file" accept="application/json,.json" hidden onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleLoadJson(file);
                    e.target.value = '';
                  }} />
                  <button type="button" className="btn-secondary text-xs flex items-center gap-1.5" onClick={() => window.print()}>
                    <Printer size={13} /> Print / PDF
                  </button>
                </div>

                <div>
                  <label className="text-xs text-gray-500 font-medium mb-1 block">Terms</label>
                  <textarea className="input-field min-h-[92px]" value={doc.terms}
                    onChange={(e) => patchDoc({ terms: e.target.value })}
                    placeholder="One term per line" />
                  <p className="text-[11px] text-gray-400 mt-1">Leave blank to use GST settings terms.</p>
                </div>
              </CardBody>
            </Card>

            <div className="flex items-center gap-3 justify-end">
              <button onClick={handleSave} disabled={saving} className="btn-primary flex items-center gap-2">
                <Save size={16} /> {saving ? 'Saving…' : form.id ? `Update ${DOC_LABELS[doc.docType]}` : `Save ${DOC_LABELS[doc.docType]}`}
              </button>
            </div>
          </div>

          <div>
            <Card>
              <CardBody className="p-3">
                {doc.docType === 'quotation' ? (
                  <QuotationDocument form={form} settings={previewSettings} totals={c} doc={doc} />
                ) : (
                  <GstInvoiceDocument form={form} settings={previewSettings} totals={c} doc={doc} />
                )}
              </CardBody>
            </Card>
          </div>
        </div>
      ) : (
        <>
        {typeFilter === 'invoice' && (
          <Card>
            <CardBody className="py-3">
              <div className="flex items-center justify-between gap-3">
                <button onClick={() => setShowAwaiting((v) => !v)} className="flex items-center gap-2 min-w-0 text-left">
                  {showAwaiting ? <ChevronDown size={15} className="text-gray-400 shrink-0" /> : <ChevronRight size={15} className="text-gray-400 shrink-0" />}
                  <FileCheck2 size={16} className="text-emerald-600 shrink-0" />
                  <span className="font-semibold text-gray-900 text-sm">GST enrollments awaiting tax invoice</span>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold shrink-0">{pendingEnrolls.length}</span>
                </button>
                {showAwaiting && (
                  <button onClick={loadPendingEnrollments} disabled={pendingLoading} className="btn-secondary text-xs px-3 py-1.5 shrink-0">Refresh</button>
                )}
              </div>
              {showAwaiting && (
                <div className="mt-3">
                  <p className="text-xs text-gray-400 mb-3">Payments received in the GST bank account. Create the invoice here and the matching payment receipt is generated automatically.</p>
                  {pendingLoading && pendingEnrolls.length === 0 ? (
                    <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-10 skeleton" />)}</div>
                  ) : pendingEnrolls.length === 0 ? (
                    <div className="text-center py-8 text-sm text-gray-400">
                      <FileCheck2 size={26} className="mx-auto mb-2 text-gray-300" />
                      All GST enrollments have a tax invoice.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm min-w-[820px]">
                        <thead>
                          <tr className="border-b border-gray-100">
                            {['Customer', 'Course', 'Amount', 'GST Bank', 'Payment Date', ''].map((h) => (
                              <th key={h} className="text-left px-3 py-2.5 text-[11px] font-semibold text-gray-400 uppercase tracking-wider whitespace-nowrap">{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {pendingEnrolls.map((en) => (
                            <tr key={en.id} className="border-b border-gray-50 hover:bg-gray-50/60">
                              <td className="px-3 py-3">
                                <p className="font-medium text-gray-900">{en.student_name}</p>
                                {en.student_phone && <p className="text-xs text-gray-400">{en.student_phone}</p>}
                              </td>
                              <td className="px-3 py-3 text-gray-700">{en.course_name}</td>
                              <td className="px-3 py-3">
                                <p className="font-semibold text-gray-900">₹{Number(en.total_amount).toLocaleString('en-IN')}</p>
                                {Number(en.pending_amount) > 0 && (
                                  <p className="text-xs text-amber-600">₹{Number(en.pending_amount).toLocaleString('en-IN')} pending</p>
                                )}
                              </td>
                              <td className="px-3 py-3">
                                <p className="text-xs font-medium text-gray-700">{en.bank_account_name || '—'}</p>
                                {en.bank_account_number && <p className="text-[10px] text-gray-400">{en.bank_account_number}</p>}
                              </td>
                              <td className="px-3 py-3 text-xs text-gray-500 whitespace-nowrap">
                                {en.payment_date ? new Date(en.payment_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—'}
                              </td>
                              <td className="px-3 py-3 text-right">
                                {!readOnly && (
                                  <button onClick={() => createFromEnrollment(en)} className="btn-primary text-xs py-1.5 px-3 inline-flex items-center gap-1">
                                    <Plus size={13} /> Create Invoice
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </CardBody>
          </Card>
        )}
        <Card>
          <CardBody>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {[
                { value: 'all', label: 'All' },
                { value: 'invoice', label: 'Invoices' },
                { value: 'proforma', label: 'Proforma' },
                { value: 'quotation', label: 'Quotations' },
              ].map((tab) => (
                <button key={tab.value}
                  onClick={() => { setTypeFilter(tab.value); setPage(1); }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    typeFilter === tab.value
                      ? 'bg-primary-600 text-white border-primary-600'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                  }`}>
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="relative mb-3">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input className="input-field pl-9" placeholder="Search by invoice no, reference no, name, company…" value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[980px]">
                <thead>
                  <tr className="border-b border-gray-100">
                    {columns.map((col) => (
                      <th key={col.key} className="text-left px-3 py-2.5 text-[11px] font-semibold text-gray-400 uppercase tracking-wider whitespace-nowrap">{col.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr><td colSpan={columns.length} className="px-3 py-8"><div className="h-6 skeleton w-full" /></td></tr>
                  ) : invoices.length === 0 ? (
                    <tr><td colSpan={columns.length} className="text-center py-10 text-sm text-gray-400">
                      <FileText size={28} className="mx-auto mb-2 text-gray-300" />
                      No documents found. Create your first one.
                    </td></tr>
                  ) : invoices.map((r) => (
                    <tr key={r.id} className="border-b border-gray-50 hover:bg-gray-50/60">
                      {columns.map((col) => (
                        <td key={col.key} className="px-3 py-3">{col.render(r)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {total > 20 && (
              <div className="flex items-center justify-end gap-2 mt-3">
                <button className="btn-secondary text-xs" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</button>
                <span className="text-xs text-gray-500">Page {page}</span>
                <button className="btn-secondary text-xs" disabled={page * 20 >= total} onClick={() => setPage((p) => p + 1)}>Next</button>
              </div>
            )}
          </CardBody>
        </Card>
        </>
      )}

      <Modal open={showEnrollPicker} onClose={() => setShowEnrollPicker(false)} title={doc.docType === 'invoice' ? 'Select GST Enrollment' : 'Select Enrollment'} size="lg">
        <div className="relative mb-3">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input className="input-field pl-9" placeholder="Search by student, phone or course…" value={enrollSearch}
            onChange={(e) => setEnrollSearch(e.target.value)} autoFocus />
        </div>
        <div className="border rounded-xl max-h-96 overflow-y-auto divide-y divide-gray-50">
          {filteredEnrollments.length === 0 ? (
            <div className="text-center py-10 text-sm text-gray-400">No enrollments found</div>
          ) : filteredEnrollments.map((en) => (
            <button key={en.id} onClick={() => selectEnrollment(en)} className="w-full text-left px-4 py-3 hover:bg-gray-50">
              <div className="flex justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-gray-900 text-sm">{en.student_name}</p>
                  <p className="text-xs text-gray-500 mt-0.5">{en.course_name}{en.student_phone ? ` · ${en.student_phone}` : ''}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-semibold">₹{Number(en.total_amount).toLocaleString()}</p>
                </div>
              </div>
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );
}