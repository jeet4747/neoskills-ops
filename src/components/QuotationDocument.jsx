import './QuotationDocument.css';
import { amountInWords } from '../utils/amountInWords';

const SYMBOLS = { INR: '₹', USD: '$', EUR: '€', GBP: '£' };
const DEFAULT_NAVY = '#1b3a5c';

function settingsTerms(settings) {
  if (Array.isArray(settings?.terms)) return settings.terms;
  try { return JSON.parse(settings?.terms || '[]'); } catch { return []; }
}

function dateLabel(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? String(value)
    : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

export default function QuotationDocument({ form, settings, totals, doc }) {
  const symbol = SYMBOLS[doc.currency] || '';
  const money = (value) => `${symbol ? `${symbol} ` : ''}${Number(value || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  })}`;
  const entity = settings.entity_name || 'NeoSkills';
  const navy = doc.color || DEFAULT_NAVY;
  const logo = doc.logo || '/logo/nsl-logo-cropped.png';

  const customerName = form.student_name || form.company || 'Customer';
  const locationText = String(form.location || '').trim();
  const cityText = String(form.city || '').trim();
  const customerAddress = [
    locationText,
    cityText && !locationText.toLowerCase().includes(cityText.toLowerCase()) ? cityText : '',
  ].filter(Boolean).join(', ') || '—';
  const placeOfSupply = form.state_name || settings.state || '—';
  const stateCode = form.state_code || settings.state_code || '—';
  const customerGstin = form.customer_gstin || '—';

  const gstRate = Number(doc.taxRate) || 18;
  const half = round2(gstRate / 2);
  const sameState = Boolean(totals.sameState) && !totals.exportBill;
  const gross = Number(totals.gross) || 0;
  const subtotal = Number(totals.subtotal) || 0;
  const totalTax = round2((Number(totals.cgst) || 0) + (Number(totals.sgst) || 0) + (Number(totals.igst) || 0));
  const factor = gross > 0 ? subtotal / gross : 1;

  const rows = (totals.items || []).map((item, index) => {
    const taxable = round2((Number(item.amount) || 0) * factor);
    const gst = subtotal > 0 ? round2(totalTax * (taxable / subtotal)) : 0;
    const cgst = sameState ? round2(gst / 2) : 0;
    const sgst = sameState ? round2(gst - cgst) : 0;
    const igst = sameState ? 0 : gst;
    return {
      no: index + 1,
      title: item.description || `Line item ${index + 1}`,
      sac: form.sac || settings.sac || '999293',
      qty: Number(item.participants) || 1,
      rate: Number(item.unit_price) || 0,
      taxable,
      cgst,
      sgst,
      igst,
      total: round2(taxable + gst),
    };
  });

  const totalQty = rows.reduce((sum, row) => sum + row.qty, 0);
  const terms = doc.terms
    ? doc.terms.split('\n').map((line) => line.replace(/^\s*\d+[.)]\s*/, '')).filter(Boolean)
    : settingsTerms(settings);
  const subject = form.subject || `Quotation for Training Services for ${customerName} Team Members`;
  const intro = form.intro_text
    || `Dear Sir/Madam, thank you for your enquiry. We are pleased to submit our quotation for training services for ${customerName}, as detailed below.`;
  const acceptance = form.acceptance_text
    || `We accept this quotation${totalQty ? ` for ${totalQty} participant${totalQty === 1 ? '' : 's'}` : ''}.`;

  return (
    <div className="qt-doc-shell">
      <article
        className="qt-doc"
        style={{ '--qt-navy': navy, '--qt-navy-dark': navy, '--qt-line': '#cfd6de' }}
      >
        <div className="qt-frame">
          <header className="qt-head">
            <div className="qt-brand">
              {logo
                ? <img className="qt-logo" src={logo} alt={`${entity} logo`} />
                : <div className="qt-logo-fallback">{entity}</div>}
              <div className="qt-co">
                <h1>{entity}</h1>
                <p>{settings.address}</p>
                <p>Phone: {settings.phone || '—'} &nbsp;|&nbsp; Web: {settings.website || '—'}</p>
                <p><b>GSTIN:</b> {settings.gstin || '—'} &nbsp;|&nbsp; <b>PAN:</b> {settings.pan || '—'}</p>
              </div>
            </div>
            <div className="qt-title">
              <h2>QUOTATION</h2>
              <small>Original for Recipient</small>
            </div>
          </header>

          <div className="qt-boxes">
            <div className="qt-box">
              <h3>QUOTATION TO</h3>
              <dl>
                <dt>Name</dt><dd className="bold">{customerName}</dd>
                <dt>Address</dt><dd>{customerAddress}</dd>
                <dt>GSTIN</dt><dd>{customerGstin}</dd>
                <dt>Place of Supply</dt><dd>{placeOfSupply} ({stateCode})</dd>
              </dl>
            </div>
            <div className="qt-box">
              <h3>QUOTATION DETAILS</h3>
              <dl>
                <dt>Quotation No.</dt><dd className="bold">{form.invoice_number || 'Auto on save'}</dd>
                <dt>Reference</dt><dd>{form.reference || '—'}</dd>
                <dt>Quotation Date</dt><dd>{dateLabel(form.invoice_date)}</dd>
                <dt>Valid Until</dt><dd>{dateLabel(form.valid_until)}</dd>
              </dl>
            </div>
          </div>

          <p className="qt-subject">Subject: <b>{subject}</b></p>
          <p className="qt-intro">{intro}</p>

          <table className="qt-items">
            <thead>
              <tr>
                <th style={{ width: '32px' }}>Sr.<br />No.</th>
                <th>Description</th>
                <th style={{ width: '58px' }}>SAC</th>
                <th style={{ width: '36px' }}>Qty</th>
                <th style={{ width: '74px' }}>Unit Price<br />({symbol})</th>
                <th style={{ width: '84px' }}>Taxable<br />Value ({symbol})</th>
                {sameState ? (
                  <>
                    <th style={{ width: '68px' }}>CGST {half}%<br />({symbol})</th>
                    <th style={{ width: '68px' }}>SGST {half}%<br />({symbol})</th>
                  </>
                ) : (
                  <th style={{ width: '76px' }}>IGST {gstRate}%<br />({symbol})</th>
                )}
                <th style={{ width: '88px' }}>Total<br />({symbol})</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.no}>
                  <td className="c">{row.no}</td>
                  <td className="desc"><b>{row.title}</b></td>
                  <td className="c">{row.sac}</td>
                  <td className="c">{row.qty}</td>
                  <td className="r">{money(row.rate)}</td>
                  <td className="r">{money(row.taxable)}</td>
                  {sameState ? (
                    <>
                      <td className="r">{money(row.cgst)}</td>
                      <td className="r">{money(row.sgst)}</td>
                    </>
                  ) : (
                    <td className="r">{money(row.igst)}</td>
                  )}
                  <td className="total">{money(row.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="qt-mid">
            <div className="qt-words">
              <h4>Amount in Words</h4>
              <p>{amountInWords(totals.total, doc.currency)}</p>
              <small>Tax Type: {sameState ? 'Intra-State Supply (CGST + SGST)' : 'Inter-State Supply (IGST)'}</small>
              <small>Tax payable on reverse charge: No</small>
            </div>
            <table className="qt-sum">
              <tbody>
                <tr><th>Summary ({totalQty} participant{totalQty === 1 ? '' : 's'})</th><th>Amount ({symbol})</th></tr>
                <tr><td>Training Fee</td><td>{money(totals.subtotal)}</td></tr>
                <tr className="strong"><td>Taxable Value</td><td>{money(totals.subtotal)}</td></tr>
                {sameState ? (
                  <>
                    <tr><td>CGST @ {half}%</td><td>{money(totals.cgst)}</td></tr>
                    <tr><td>SGST @ {half}%</td><td>{money(totals.sgst)}</td></tr>
                  </>
                ) : (
                  <tr><td>IGST @ {gstRate}%</td><td>{money(totals.igst)}</td></tr>
                )}
                <tr className="grand"><td>Grand Total ({symbol})</td><td>{money(totals.total)}</td></tr>
              </tbody>
            </table>
          </div>

          <div className="qt-tb">
            <div>
              <h4>TERMS &amp; CONDITIONS</h4>
              <ol>{terms.map((term, i) => <li key={i}>{term}</li>)}</ol>
            </div>
            <div>
              <h4>BANK DETAILS</h4>
              <dl className="qt-bank">
                <dt>Account Name</dt><dd>{settings.bank_account_name || '—'}</dd>
                <dt>Account No.</dt><dd>{settings.bank_account_number || '—'}</dd>
                <dt>Account Type</dt><dd>{settings.bank_account_type || '—'}</dd>
                <dt>GSTIN</dt><dd>{settings.gstin || '—'}</dd>
                <dt>PAN</dt><dd>{settings.pan || '—'}</dd>
                <dt>SAC</dt><dd>{form.sac || settings.sac || '999293'} – {settings.sac_description || 'Commercial Training & Coaching Services'}</dd>
              </dl>
            </div>
          </div>

          <div className="qt-sign">
            <div className="qt-accept">
              <h4>Customer Acceptance</h4>
              <p>{acceptance}</p>
              <div className="qt-line">Authorised Signature, Name &amp; Date</div>
            </div>
            <div className="qt-auth">
              For <b>{entity}</b>
              <div className="qt-stamp" />
              <b>Authorised Signatory</b>
            </div>
          </div>

          <div className="qt-foot">
            This is a computer-generated quotation and is not a tax invoice. | {entity}, Pune | {settings.website || 'www.neoskills.co.in'} | {settings.phone || ''}
          </div>
        </div>
      </article>
    </div>
  );
}
