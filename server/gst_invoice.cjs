const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { formatINR, toWords } = require('./invoice.cjs');

const LOGO_PATH = path.join(__dirname, '../public/logo/nsl-logo-cropped.png');
const STAMP_PATH = path.join(__dirname, '../public/certificate-signature.png');
const FONT_PATH = path.join(__dirname, 'assets/fonts/DejaVuSans.ttf');
const FONT_BOLD_PATH = path.join(__dirname, 'assets/fonts/DejaVuSans-Bold.ttf');

const CURRENCY = { INR: 'Rs. ', USD: '$ ', EUR: 'EUR ', GBP: 'GBP ' };
const DEFAULT_COLOR = '#1f4e79';
const DARK = '#111827';
const GRAY = '#4b5563';
const MUTED = '#6b7280';
const BORDER = '#d1d5db';
const LIGHT = '#f8fafc';

function hexToRgb(hex, fallback = [31, 78, 121]) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
  if (!m) return fallback;
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

function fmtDate(d) {
  if (!d) return '';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return String(d);
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

function docMeta(docType) {
  const v = String(docType || '').toLowerCase();
  if (v === 'quotation' || v.includes('quotation')) {
    return { key: 'quotation', heading: 'QUOTATION', numberLabel: 'Quotation No.', subtitle: 'Quotation for Training Services' };
  }
  if (v === 'proforma' || v.includes('proforma')) {
    return { key: 'proforma', heading: 'PROFORMA INVOICE', numberLabel: 'Proforma No.', subtitle: 'Proforma Invoice for Recipient' };
  }
  return { key: 'invoice', heading: 'TAX INVOICE', numberLabel: 'Invoice No.', subtitle: 'Original for Recipient' };
}

function money(symbol, value) {
  const n = Number(value || 0);
  return symbol + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function ensureSpace(doc, y, needed, bottom = 60) {
  const limit = doc.page.height - doc.page.margins.bottom - bottom;
  if (y + needed <= limit) return y;
  doc.addPage();
  return doc.page.margins.top;
}

function generateGstInvoice(data) {
  const doc = new PDFDocument({ size: 'A4', margin: 36 });
  doc.registerFont('DV', FONT_PATH);
  doc.registerFont('DVB', FONT_BOLD_PATH);

  const chunks = [];
  doc.on('data', (c) => chunks.push(c));

  const m = doc.page.margins.left;
  const W = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const pageBottom = () => doc.page.height - doc.page.margins.bottom;
  const accent = data.doc_color || '#1f4e79';
  const headerBg = '#f5f7fa';
  const headerFg = GRAY;
  const accentRgb = accent;
  const symbol = CURRENCY[String(data.currency || 'INR').toUpperCase()] || 'Rs. ';
  const meta = docMeta(data.doc_type);
  const isInvoice = meta.key === 'invoice';
  const status = String(data.status || '').toLowerCase();
  const isRefunded = !!(data.is_refunded || status === 'refunded');

  const items = (data.items || []).map((it) => ({
    description: it.description || '',
    participants: Number(it.participants) || 1,
    unit_price: Number(it.unit_price) || 0,
    amount: Number(it.amount) || 0,
  }));

  let y = m;

  // top accent bar
  doc.rect(m, y, W, 4).fill(accentRgb);
  y += 14;

  // header: logo + brand + contact
  const logoW = 82;
  const logoH = 34;
  if (fs.existsSync(LOGO_PATH)) {
    try { doc.image(LOGO_PATH, m, y, { fit: [logoW, logoH] }); } catch (_) {}
  }
  const brandX = m + logoW + 10;
  doc.font('DVB').fontSize(18).fillColor(DARK).text(data.entity_name || 'NeoSkills', brandX, y - 2, { width: W - logoW - 180 });
  doc.font('DV').fontSize(8.2).fillColor(MUTED).text(data.sac_description || 'Commercial Training & Coaching Services', brandX, y + 20, { width: W - logoW - 180 });

  const contactX = m + W - 250;
  doc.font('DV').fontSize(7.5).fillColor(GRAY);
  doc.text(data.supplier_address || '', contactX, y - 2, { width: 250, align: 'right', lineGap: 1.5 });
  const contactLine2 = [data.website, data.phone].filter(Boolean).join('  ·  ');
  const afterAddrY = doc.y + 2;
  doc.text(contactLine2, contactX, afterAddrY, { width: 250, align: 'right' });
  doc.font('DVB').fontSize(7.2).fillColor(DARK).text(`GSTIN ${data.supplier_gstin || '-'}  |  PAN ${data.pan || '-'}`, contactX, doc.y + 2, { width: 250, align: 'right' });

  y = Math.max(y + logoH, doc.y) + 14;
  doc.moveTo(m, y).lineTo(m + W, y).strokeColor(BORDER).lineWidth(0.8).stroke();
  y += 12;

  // title row
  doc.font('DVB').fontSize(22).fillColor(accentRgb).text(meta.heading, m, y, { continued: false });
  const titleBottom = doc.y;
  doc.font('DV').fontSize(8.5).fillColor(MUTED).text(meta.subtitle, m, titleBottom + 2);
  const subBottom = doc.y;

  if (isInvoice && status) {
    const badge = status.toUpperCase();
    const badgeW = doc.widthOfString(badge) + 20;
    const badgeH = 18;
    const bx = m + W - badgeW;
    const by = y + 4;
    const paid = status === 'paid';
    const cancelled = status === 'cancelled' || isRefunded;
    const badgeBg = paid ? '#dcfce7' : cancelled ? '#fee2e2' : '#fef3c7';
    const badgeFg = paid ? '#166534' : cancelled ? '#991b1b' : '#92400e';
    doc.roundedRect(bx, by, badgeW, badgeH, 9).fill(badgeBg);
    doc.font('DVB').fontSize(8).fillColor(badgeFg).text(badge, bx, by + 5, { width: badgeW, align: 'center' });
  }

  y = subBottom + 14;

  if (isRefunded) {
    const bannerH = 44;
    doc.roundedRect(m, y, W, bannerH, 4).fill('#fef2f2').strokeColor('#fca5a5').lineWidth(1).stroke();
    doc.rect(m, y, 5, bannerH).fill('#dc2626');
    const refundAmt = Number(data.refunded_amount) || 0;
    doc.font('DVB').fontSize(10.5).fillColor('#991b1b')
      .text('REFUND ISSUED TO CANDIDATE', m + 14, y + 8, { width: W - 28 });
    doc.font('DV').fontSize(8.2).fillColor('#7f1d1d').text(
      refundAmt > 0
        ? `Refunded amount: ${money(symbol, refundAmt)} · Net received: ${money(symbol, 0)}. This invoice has been refunded in full and is no longer payable.`
        : 'Payment has been refunded to the candidate in full. This invoice is no longer payable.',
      m + 14, y + 23, { width: W - 28 }
    );
    y += bannerH + 14;
  }

  // two boxes: BILLED TO / DOCUMENT DETAILS
  const gap = 14;
  const boxW = (W - gap) / 2;
  const boxPad = 10;
  const leftX = m;
  const rightX = m + boxW + gap;

  // measure heights
  const partyLines = [
    data.student_name || 'Customer name',
    data.company || '',
    [data.location, data.city].filter(Boolean).join(', '),
    data.state_name ? `${data.state_name}${data.state_code ? ` (${data.state_code})` : ''}` : '',
    `GSTIN: ${data.customer_gstin || '-'}`,
  ].filter((v, i) => i === 0 || i === 4 || String(v).trim());
  const docRows = [
    [meta.numberLabel, data.invoice_number || (data.id ? `#${data.id}` : 'Draft')],
    ['Date', fmtDate(data.invoice_date)],
    ...(meta.key === 'quotation' ? [['Valid Until', fmtDate(data.valid_until)]] : []),
    ['Reference', data.reference || '-'],
    ['Place of Supply', `${data.state_name || data.state || '-'} (${data.state_code || data.state || '00'})`],
  ];
  const leftH = 24 + partyLines.length * 13 + boxPad;
  const rightH = 24 + docRows.length * 14 + boxPad;
  const boxH = Math.max(leftH, rightH, 90);

  // left box
  doc.roundedRect(leftX, y, boxW, boxH, 4).lineWidth(0.8).strokeColor(BORDER).stroke();
  doc.rect(leftX, y, boxW, 20).fill(headerBg);
  doc.font('DVB').fontSize(7.5).fillColor(headerFg).text('BILLED TO', leftX + boxPad, y + 6);
  let ly = y + 28;
  partyLines.forEach((line, idx) => {
    const isName = idx === 0;
    const isGstin = String(line).startsWith('GSTIN:');
    doc.font(isName ? 'DVB' : 'DV').fontSize(isName ? 9.5 : 8.2).fillColor(isName ? DARK : (isGstin ? MUTED : GRAY))
      .text(line, leftX + boxPad, ly, { width: boxW - boxPad * 2 });
    ly = doc.y + 2;
  });

  // right box
  doc.roundedRect(rightX, y, boxW, boxH, 4).lineWidth(0.8).strokeColor(BORDER).stroke();
  doc.rect(rightX, y, boxW, 20).fill(headerBg);
  doc.font('DVB').fontSize(7.5).fillColor(headerFg).text('DOCUMENT DETAILS', rightX + boxPad, y + 6);
  let ry = y + 28;
  docRows.forEach(([label, value]) => {
    doc.font('DV').fontSize(8).fillColor(MUTED).text(label, rightX + boxPad, ry, { width: 85 });
    doc.font('DVB').fontSize(8).fillColor(DARK).text(String(value || '-'), rightX + boxPad + 90, ry, { width: boxW - boxPad * 2 - 90, align: 'right' });
    ry += 14;
  });

  y += boxH + 16;

  // items table
  const cols = [
    { key: 'sr', label: 'Sr.', x: m, w: 28, align: 'center' },
    { key: 'desc', label: 'Description', x: m + 28, w: W - 28 - 78 - 42 - 90 - 95, align: 'left' },
    { key: 'sac', label: 'SAC / HSN', x: 0, w: 78, align: 'center' },
    { key: 'qty', label: 'Qty', x: 0, w: 42, align: 'center' },
    { key: 'rate', label: 'Rate', x: 0, w: 90, align: 'right' },
    { key: 'amt', label: 'Amount', x: 0, w: 95, align: 'right' },
  ];
  // compute x positions from widths
  let cx = m;
  for (const c of cols) { c.x = cx; cx += c.w; }

  const drawTableHeader = () => {
    doc.rect(m, y, W, 20).fill(accentRgb);
    doc.font('DVB').fontSize(7.5).fillColor('#ffffff');
    cols.forEach((c) => {
      const pad = c.align === 'left' ? 6 : 4;
      doc.text(c.label, c.x + pad, y + 6, { width: c.w - pad * 2, align: c.align });
    });
    y += 20;
  };

  drawTableHeader();

  const sac = data.sac || '999293';
  items.forEach((it, i) => {
    const descH = Math.max(16, doc.heightOfString(it.description || '—', { width: cols[1].w - 12, font: 'DV', size: 8.3 }));
    const rowH = Math.max(24, descH + 10);
    if (y + rowH > pageBottom() - 170) { doc.addPage(); y = doc.page.margins.top; drawTableHeader(); }
    if (i % 2 === 1) doc.rect(m, y, W, rowH).fill('#f9fafb');
    doc.strokeColor('#eef2f7').lineWidth(0.5).moveTo(m, y + rowH).lineTo(m + W, y + rowH).stroke();
    doc.fillColor(DARK).font('DV').fontSize(8.3);
    doc.text(String(i + 1), cols[0].x, y + 7, { width: cols[0].w, align: 'center' });
    doc.text(it.description || '—', cols[1].x + 6, y + 7, { width: cols[1].w - 12 });
    doc.text(sac, cols[2].x, y + 7, { width: cols[2].w, align: 'center' });
    doc.text(String(it.participants), cols[3].x, y + 7, { width: cols[3].w, align: 'center' });
    doc.text(money(symbol, it.unit_price), cols[4].x + 4, y + 7, { width: cols[4].w - 8, align: 'right' });
    doc.font('DVB').text(money(symbol, it.amount), cols[5].x + 4, y + 7, { width: cols[5].w - 8, align: 'right' });
    y += rowH;
  });
  doc.moveTo(m, y).lineTo(m + W, y).strokeColor(BORDER).lineWidth(0.8).stroke();
  y += 12;

  // summary: words (left) + totals (right)
  y = ensureSpace(doc, y, 110, 50);
  const totalsW = 260;
  const wordsW = W - totalsW - 16;
  const wordsX = m;
  const totX = m + W - totalsW;

  doc.font('DVB').fontSize(7.5).fillColor(MUTED).text('Amount in Words', wordsX, y);
  doc.font('DVB').fontSize(8.8).fillColor(DARK).text(toWords(data.total_amount || 0), wordsX, y + 14, { width: wordsW, lineGap: 2 });
  doc.font('DV').fontSize(7.5).fillColor(MUTED).text('Tax payable under reverse charge: No', wordsX, doc.y + 8, { width: wordsW });

  const totRows = [];
  totRows.push(['Taxable Value', money(symbol, data.subtotal || 0)]);
  if (data.gst_type === 'cgst_sgst') {
    totRows.push([`CGST @ ${data.cgst_rate}%`, money(symbol, data.cgst || 0)]);
    totRows.push([`SGST @ ${data.sgst_rate}%`, money(symbol, data.sgst || 0)]);
  } else if (data.gst_type === 'igst') {
    totRows.push([`IGST @ ${data.igst_rate}%`, money(symbol, data.igst || 0)]);
  } else {
    totRows.push(['IGST (0%) — Export / Zero Rated', money(symbol, 0)]);
  }
  const ro = Number(data.round_off) || 0;
  if (Math.abs(ro) > 0.001) totRows.push(['Round Off', `${ro > 0 ? '+' : '-'}${money(symbol, Math.abs(ro))}`]);

  let ty = y;
  totRows.forEach(([label, value]) => {
    doc.font('DV').fontSize(8.3).fillColor(GRAY).text(label, totX, ty, { width: 140 });
    doc.font('DVB').fontSize(8.3).fillColor(DARK).text(value, totX + 140, ty, { width: totalsW - 140, align: 'right' });
    ty += 16;
  });
  // total bar
  doc.rect(totX, ty + 2, totalsW, 22).fill(accentRgb);
  doc.font('DVB').fontSize(9.5).fillColor('#ffffff').text('Total Amount', totX + 8, ty + 7, { width: 120 });
  doc.text(money(symbol, data.total_amount || 0), totX + 128, ty + 7, { width: totalsW - 136, align: 'right' });
  ty += 30;

  y = Math.max(doc.y, ty) + 14;

  // bank details + signature
  const footH = 96;
  y = ensureSpace(doc, y, footH + 14, 40);
  const bankW = (W - gap) * 0.58;
  const sigW = W - gap - bankW;
  const bankX = m;
  const sigX = m + bankW + gap;
  doc.roundedRect(bankX, y, bankW, footH, 4).lineWidth(0.8).strokeColor(BORDER).stroke();
  doc.rect(bankX, y, bankW, 20).fill(headerBg);
  doc.font('DVB').fontSize(7.5).fillColor(headerFg).text('BANK DETAILS', bankX + boxPad, y + 6);
  const bankLines = [
    `Account Name: ${data.bank_account_name || '-'}`,
    `Account No.: ${data.bank_account_number || '-'}`,
    `IFSC Code: ${data.bank_ifsc || '-'}`,
    data.bank_account_type ? `Account Type: ${data.bank_account_type}` : '',
  ].filter(Boolean);
  let by = y + 28;
  doc.font('DV').fontSize(8.2).fillColor(DARK);
  bankLines.forEach((line) => { doc.text(line, bankX + boxPad, by, { width: bankW - boxPad * 2 }); by += 13; });

  // signature + stamp
  doc.font('DVB').fontSize(8.5).fillColor(DARK).text(`For ${data.entity_name || 'NeoSkills'}`, sigX, y + 4, { width: sigW, align: 'right' });
  if (data.poc) doc.font('DV').fontSize(7.5).fillColor(MUTED).text(`POC: ${data.poc}`, sigX, y + 16, { width: sigW, align: 'right' });
  const stampW = 92;
  const stampH = 42;
  const stampX = sigX + sigW - stampW;
  const stampY = y + 28;
  if (fs.existsSync(STAMP_PATH)) {
    try { doc.image(STAMP_PATH, stampX, stampY, { fit: [stampW, stampH], align: 'right' }); } catch (_) {}
  }
  const sigLineY = y + 74;
  doc.moveTo(sigX + 28, sigLineY).lineTo(sigX + sigW, sigLineY).strokeColor('#9ca3af').lineWidth(0.8).stroke();
  doc.font('DVB').fontSize(8).fillColor(DARK).text('Authorised Signatory', sigX, sigLineY + 3, { width: sigW, align: 'right' });
  doc.font('DV').fontSize(6.6).fillColor(MUTED).text('System-generated document; no physical signature required.', sigX, sigLineY + 13, { width: sigW, align: 'right' });

  y += footH + 8;

  if (!isInvoice) {
    y = ensureSpace(doc, y, 20, 100);
    doc.font('DVB').fontSize(8.5).fillColor('#92400e').text('Note: This is not a tax invoice.', m, y);
    y += 18;
  }

  // terms
  const terms = Array.isArray(data.terms) ? data.terms : [];
  if (terms.length) {
    const termsH = 16 + terms.length * 11;
    y = ensureSpace(doc, y, Math.min(termsH, 60), 30);
    doc.font('DVB').fontSize(8.2).fillColor(DARK).text('Terms & Conditions', m, y);
    y += 13;
    terms.forEach((t, i) => {
      y = ensureSpace(doc, y, 12, 30);
      doc.font('DV').fontSize(7.1).fillColor(GRAY).text(`${i + 1}. ${t}`, m, y, { width: W, lineGap: 1.2 });
      y = doc.y + 1;
    });
  }

  // footer on every page (draw inside bottom margin)
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const fy = doc.page.height - doc.page.margins.bottom - 18;
    doc.save();
    doc.moveTo(m, fy).lineTo(m + W, fy).strokeColor(BORDER).lineWidth(0.6).stroke();
    doc.font('DV').fontSize(7.2).fillColor(MUTED).text(`${data.entity_name || 'NeoSkills'} · ${data.website || 'www.neoskills.co.in'}`, m, fy + 4, { width: W / 2, lineBreak: false });
    doc.text(`Page ${i - range.start + 1} of ${range.count}`, m + W / 2, fy + 4, { width: W / 2, align: 'right', lineBreak: false });
    doc.restore();
  }

  doc.end();
  return new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}

module.exports = { generateGstInvoice };
