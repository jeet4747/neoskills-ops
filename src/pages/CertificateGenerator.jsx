import { useState } from 'react';
import { Download } from 'lucide-react';
import { api } from '../services/api';
import { useToast } from '../context/ToastContext';
import { buildCertificateSvg, CERTIFICATE_BRANDS } from '../utils/certificateSvg';

const empty = { company: 'neoskills', candidate: '', course: '', start: '', end: '', hours: '' };
const dateLabel = (value) => value ? new Date(`${value}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';

export default function CertificateGenerator() {
  const [form, setForm] = useState(empty);
  const [downloading, setDownloading] = useState(false);
  const toast = useToast();
  const set = (key) => (e) => {
    const value = ['candidate', 'course'].includes(key) ? e.target.value.toUpperCase() : e.target.value;
    setForm((f) => ({ ...f, [key]: value }));
  };
  const detailKeys = ['candidate', 'course', 'start', 'end', 'hours'];
  const hasDetails = detailKeys.some((key) => form[key].trim());
  const complete = detailKeys.every((key) => form[key].trim());
  const certificate = hasDetails ? { ...form, candidate: form.candidate.trim(), course: form.course.trim() } : null;
  const svg = buildCertificateSvg({ ...certificate, company: form.company, startLabel: dateLabel(certificate?.start), endLabel: dateLabel(certificate?.end) });

  async function download() {
    if (!complete || downloading) return;
    setDownloading(true);
    try { await api.certificates.downloadPdf(certificate, `Certificate-${certificate.candidate.replace(/[^a-z0-9]+/gi, '-')}.pdf`); }
    catch (e) { toast.error(e.message); }
    finally { setDownloading(false); }
  }
  return <div className="space-y-5 certificate-page">
    <div><h1 className="text-2xl font-bold text-gray-900">Certificate Generator</h1><p className="text-sm text-gray-500 mt-1">Create and download a certificate of completion.</p></div>
    <div className="grid grid-cols-1 xl:grid-cols-[350px_minmax(0,1fr)] gap-5 items-start">
      <section className="card p-5 space-y-4 cert-form">
        <div><h2 className="font-semibold text-gray-900">Candidate details</h2><p className="text-xs text-gray-500 mt-1">The certificate preview updates as you type.</p></div>
        <label className="block">
          <span className="text-xs font-medium text-gray-600 mb-1.5 block">Company / Brand</span>
          <select className="input-field" value={form.company} onChange={set('company')}>
            {CERTIFICATE_BRANDS.map((brand) => <option key={brand.key} value={brand.key}>{brand.name}</option>)}
          </select>
        </label>
        {[
          ['candidate', 'Candidate name', 'text', 'Full name'], ['course', 'Course name', 'text', 'Course completed'],
          ['start', 'Training start date', 'date', ''], ['end', 'Training end date', 'date', ''], ['hours', 'Total training hours', 'number', 'e.g. 40'],
        ].map(([key, label, type, placeholder]) => <label key={key} className="block"><span className="text-xs font-medium text-gray-600 mb-1.5 block">{label}</span><input className="input-field" type={type} min={type === 'number' ? '1' : undefined} placeholder={placeholder} value={form[key]} onChange={set(key)} /></label>)}
        <div className="border-t border-gray-100 pt-4">
          <button type="button" className="btn-primary w-full flex items-center justify-center gap-2" disabled={!complete || downloading} onClick={download}><Download size={16} />{downloading ? 'Preparing PDF…' : 'Download certificate PDF'}</button>
        </div>
      </section>
      <section className="card p-4 sm:p-5 min-w-0">
        <div className="flex items-center justify-between mb-3"><h2 className="font-semibold text-gray-900">Certificate preview</h2><span className={`badge ${certificate ? 'badge-approved' : 'badge-pending'}`}>{certificate ? 'Live' : 'Blank'}</span></div>
        <div className="certificate-stage"><div className="certificate-sheet" dangerouslySetInnerHTML={{ __html: svg }} /></div>
        {!certificate && <p className="text-center text-xs text-gray-400 mt-3">Start entering details to see them appear here.</p>}
      </section>
    </div>
  </div>;
}
