const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { formatINR, toWords } = require('./invoice.cjs');

const LOGO_PATH = path.join(__dirname, '../public/logo/nsl-logo-cropped.png');
const FONT_PATH = path.join(__dirname, 'assets/fonts/DejaVuSans.ttf');
const FONT_BOLD_PATH = path.join(__dirname, 'assets/fonts/DejaVuSans-Bold.ttf');

const NAVY = '#1b3a5c';
const NAVY_DARK = '#16304d';
const LINE = '#cfd6de';
const MUTED = '#666666';
const TEXT = '#222222';
const SOFT = '#f1f4f7';

const INR = '₹';
const PAGE_MARGIN = 30;
const FRAME_PAD = 16;

function fmtDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

function money(value) {
  return `${INR} ${formatINR(Number(value) || 0)}`;
}

function parseTerms(data) {
  if (Array.isArray(data.terms)) return data.terms;
  if (typeof data.terms === 'string' && data.terms.trim()) {
    try { return JSON.parse(data.terms); } catch { return data.terms.split('\n').filter(Boolean); }
  }
  return [];
}

function generateGstQuotation(data) {
  const doc = new PDFDocument({ size: 'A4', margin: PAGE_MARGIN, bufferPages: true });
  doc.registerFont('DV', FONT_PATH);
  doc.registerFont('DVB', FONT_BOLD_PATH);

  const chunks = [];
  doc.on('data', (c) => chunks.push(c));

  const pageW = doc.page.width;
  const pageH = doc.page.height;
  const frameX = PAGE_MARGIN;
  const frameY = PAGE_MARGIN;
  const frameW = pageW - PAGE_MARGIN * 2;
  const frameH = pageH - PAGE_MARGIN * 2;
  const contentX = frameX + FRAME_PAD;
  const contentW = frameW - FRAME_PAD * 2;

  const entity = data.entity_name || 'NeoSkills';
  const address = data.supplier_address || '';
  const phone = data.phone || '';
  const website = data.website || 'www.neoskills.co.in';
  const gstin = data.supplier_gstin || '';
  const pan = data.pan || '';

  const customerName = data.student_name || data.company || 'Customer';
  const locationText = String(data.location || '').trim();
  const cityText = String(data.city || '').trim();
  const customerAddress = [
    locationText,
    cityText && !locationText.toLowerCase().includes(cityText.toLowerCase()) ? cityText : '',
  ].filter(Boolean).join(', ') || '—';
  const customerGstin = data.customer_gstin || '—';
  const placeOfSupply = data.state || '—';
  const customerStateCode = data.state_code || '—';

  const gstRate = Number(data.tax_rate) || 18;
  const half = round2(gstRate / 2);
  const sameState = data.gst_type === 'cgst_sgst';
  const subtotal = Number(data.subtotal) || 0;
  const totalTax = round2((Number(data.cgst) || 0) + (Number(data.sgst) || 0) + (Number(data.igst) || 0));
  const total = Number(data.total_amount) || 0;

  const items = (data.items || []).map((item, index) => ({
    no: index + 1,
    title: item.description || `Line item ${index + 1}`,
    sac: data.sac || item.sac || '999293',
    qty: Number(item.participants) || 1,
    rate: Number(item.unit_price) || 0,
    amount: Number(item.amount) || 0,
  }));
  const gross = items.reduce((sum, item) => sum + item.amount, 0);
  const factor = gross > 0 ? subtotal / gross : 1;
  const rows = items.map((item) => {
    const taxable = round2(item.amount * factor);
    const gst = subtotal > 0 ? round2(totalTax * (taxable / subtotal)) : 0;
    const cgst = sameState ? round2(gst / 2) : 0;
    const sgst = sameState ? round2(gst - cgst) : 0;
    return { ...item, taxable, cgst, sgst, igst: sameState ? 0 : gst, total: round2(taxable + gst) };
  });
  const totalQty = rows.reduce((sum, row) => sum + row.qty, 0);

  const defaultSubject = `Quotation for Training Services for ${customerName} Team Members`;
  const subject = data.subject || defaultSubject;
  const intro = data.intro_text
    || `Dear Sir/Madam, thank you for your enquiry. We are pleased to submit our quotation for training services for ${customerName}, as detailed below.`;
  const acceptance = data.acceptance_text
    || `We accept this quotation${totalQty ? ` for ${totalQty} participant${totalQty === 1 ? '' : 's'}` : ''}.`;
  const terms = parseTerms(data);

  let y = frameY;

  function drawFrame() {
    doc.rect(frameX, frameY, frameW, frameH).strokeColor(NAVY).lineWidth(1).stroke();
  }

  function newPage() {
    doc.addPage();
    drawFrame();
    y = frameY + FRAME_PAD;
  }

  function ensureSpace(height) {
    if (y + height <= frameY + frameH - 46) return false;
    newPage();
    return true;
  }

  function sectionTitle(text, x, top) {
    doc.font('DVB').fontSize(8.5).fillColor(NAVY).text(text, x, top);
  }

  drawFrame();
  y = frameY + FRAME_PAD;

  // ---------- Header ----------
  if (fs.existsSync(LOGO_PATH)) {
    doc.image(LOGO_PATH, contentX, y, { fit: [78, 48], align: 'left' });
  } else {
    doc.font('DVB').fontSize(24).fillColor(NAVY).text(entity, contentX, y + 6);
  }

  const companyX = contentX + 90;
  const companyW = contentW - 90 - 165;
  doc.font('DVB').fontSize(13).fillColor(NAVY).text(entity, companyX, y);
  let headerY = y + 18;
  doc.font('DV').fontSize(7.5).fillColor(MUTED)
    .text(address, companyX, headerY, { width: companyW, lineGap: 1.5 });
  headerY += doc.heightOfString(address, { width: companyW, lineGap: 1.5 }) + 2;
  doc.text(`Phone: ${phone}  |  Web: ${website}`, companyX, headerY, { width: companyW });
  headerY += 10;
  doc.font('DVB').fontSize(7.5).fillColor(TEXT)
    .text(`GSTIN: ${gstin}  |  PAN: ${pan}`, companyX, headerY, { width: companyW });

  doc.font('DVB').fontSize(24).fillColor(NAVY)
    .text('QUOTATION', contentX + contentW - 165, y + 2, { width: 165, align: 'right' });
  doc.font('DV').fontSize(8).fillColor(MUTED)
    .text('Original for Recipient', contentX + contentW - 165, y + 31, { width: 165, align: 'right' });

  y = Math.max(y + 56, headerY + 12);
  doc.moveTo(contentX, y).lineTo(contentX + contentW, y).strokeColor(NAVY).lineWidth(2.5).stroke();
  y += 10;

  // ---------- Quotation to / details ----------
  const boxW = (contentW - 10) / 2;
  const boxH = 104;
  const boxTop = y;

  function drawBox(x, title, entries) {
    doc.rect(x, boxTop, boxW, boxH).strokeColor(LINE).lineWidth(0.8).stroke();
    doc.rect(x, boxTop, boxW, 22).fill(NAVY);
    doc.font('DVB').fontSize(7.8).fillColor('#ffffff').text(title, x + 10, boxTop + 7, { width: boxW - 20 });
    let ly = boxTop + 32;
    entries.forEach(([label, value]) => {
      doc.font('DV').fontSize(8).fillColor(MUTED).text(label, x + 10, ly, { width: 72 });
      doc.font('DVB').fontSize(8).fillColor(TEXT).text(value || '—', x + 84, ly, { width: boxW - 94 });
      ly += 16;
    });
  }

  drawBox(contentX, 'QUOTATION TO', [
    ['Name', customerName],
    ['Address', customerAddress],
    ['GSTIN', customerGstin],
    ['Place of Supply', `${placeOfSupply} (${customerStateCode})`],
  ]);
  drawBox(contentX + boxW + 10, 'QUOTATION DETAILS', [
    ['Quotation No.', data.invoice_number || 'Draft'],
    ['Reference', data.reference || '—'],
    ['Quotation Date', fmtDate(data.invoice_date)],
    ['Valid Until', fmtDate(data.valid_until)],
  ]);

  y = boxTop + boxH + 14;

  // ---------- Subject / intro ----------
  sectionTitle('Subject:', contentX, y);
  doc.font('DVB').fontSize(9.5).fillColor(TEXT)
    .text(subject, contentX + 38, y - 1, { width: contentW - 38 });
  y += doc.heightOfString(subject, { width: contentW - 38 }) + 7;
  doc.font('DV').fontSize(8.5).fillColor(MUTED)
    .text(intro, contentX, y, { width: contentW, lineGap: 2 });
  y += doc.heightOfString(intro, { width: contentW, lineGap: 2 }) + 10;

  // ---------- Items table ----------
  const widths = sameState
    ? [24, 132, 38, 24, 48, 58, 57, 57, 65]
    : [24, 158, 38, 24, 50, 60, 68, 81];
  const headers = sameState
    ? ['Sr.\nNo.', 'Description', 'SAC', 'Qty', `Unit Price\n(${INR})`, `Taxable\n(${INR})`, `CGST ${half}%\n(${INR})`, `SGST ${half}%\n(${INR})`, `Total\n(${INR})`]
    : ['Sr.\nNo.', 'Description', 'SAC', 'Qty', `Unit Price\n(${INR})`, `Taxable\n(${INR})`, `IGST ${gstRate}%\n(${INR})`, `Total\n(${INR})`];
  const colX = [];
  let accX = contentX;
  widths.forEach((w) => { colX.push(accX); accX += w; });

  const tableHeaderH = 31;
  const rowMinH = 26;

  function drawTableHeader() {
    doc.rect(contentX, y, contentW, tableHeaderH).fill(NAVY);
    doc.font('DVB').fontSize(7).fillColor('#ffffff');
    headers.forEach((header, i) => {
      doc.text(header, colX[i] + 3, y + 6, { width: widths[i] - 6, align: 'center', lineGap: 1 });
    });
    y += tableHeaderH;
  }

  drawTableHeader();

  rows.forEach((row, index) => {
    doc.font('DV').fontSize(8);
    const descH = doc.heightOfString(row.title, { width: widths[1] - 10, lineGap: 1.5 });
    const rowH = Math.max(rowMinH, descH + 12);
    if (y + rowH > frameY + frameH - 44) {
      newPage();
      drawTableHeader();
    }
    if (index % 2 === 0) doc.rect(contentX, y, contentW, rowH).fill('#fafbfc');
    doc.rect(contentX, y, contentW, rowH).strokeColor(LINE).lineWidth(0.6).stroke();

    const cellMoney = (value) => formatINR(Number(value) || 0);
    const values = sameState
      ? [String(row.no), null, row.sac, String(row.qty), cellMoney(row.rate), cellMoney(row.taxable), cellMoney(row.cgst), cellMoney(row.sgst), cellMoney(row.total)]
      : [String(row.no), null, row.sac, String(row.qty), cellMoney(row.rate), cellMoney(row.taxable), cellMoney(row.igst), cellMoney(row.total)];

    let x = contentX;
    widths.forEach((w, i) => {
      if (i > 0) doc.moveTo(x, y).lineTo(x, y + rowH).strokeColor(LINE).lineWidth(0.6).stroke();
      if (i === 1) {
        doc.font('DVB').fontSize(8.5).fillColor(TEXT).text(row.title, x + 5, y + 6, { width: w - 10, lineGap: 1.5 });
      } else if (values[i] != null) {
        const align = i === 0 || i === 2 || i === 3 ? 'center' : 'right';
        doc.font(i === values.length - 1 ? 'DVB' : 'DV')
          .fontSize(i === 4 ? 6.9 : 6.8)
          .fillColor(i === values.length - 1 ? NAVY : TEXT)
          .text(values[i], x + 3, y + 9, { width: w - 6, align });
      }
      x += w;
    });
    y += rowH;
  });
  y += 10;

  // ---------- Words + summary ----------
  const summaryW = contentW * 0.46;
  const wordsW = contentW - summaryW - 14;
  const summaryX = contentX + wordsW + 14;
  const summaryH = 120;

  ensureSpace(summaryH + 10);

  const wordsTop = y;
  doc.font('DVB').fontSize(9).fillColor(NAVY).text('Amount in Words', contentX, wordsTop);
  doc.font('DV').fontSize(9).fillColor(TEXT)
    .text(data.amount_in_words || toWords(total), contentX, wordsTop + 14, { width: wordsW, lineGap: 2 });
  doc.font('DV').fontSize(7.5).fillColor(MUTED)
    .text(`Tax Type: ${sameState ? 'Intra-State Supply (CGST + SGST)' : 'Inter-State Supply (IGST)'}`, contentX, wordsTop + 52, { width: wordsW });
  doc.text('Tax payable on reverse charge: No', contentX, wordsTop + 63, { width: wordsW });

  doc.rect(summaryX, y, summaryW, summaryH).strokeColor(LINE).lineWidth(0.8).stroke();
  doc.rect(summaryX, y, summaryW, 20).fill(SOFT);
  doc.font('DVB').fontSize(7.8).fillColor(NAVY)
    .text(`Summary (${totalQty} participant${totalQty === 1 ? '' : 's'})`, summaryX + 8, y + 6, { width: summaryW / 2 });
  doc.text(`Amount (${INR})`, summaryX + summaryW / 2, y + 6, { width: summaryW / 2 - 8, align: 'right' });

  let sy = y + 25;
  const summaryLine = (label, value, options = {}) => {
    if (options.grand) {
      doc.rect(summaryX, sy - 4, summaryW, 22).fill(NAVY_DARK);
      doc.font('DVB').fontSize(8.5).fillColor('#ffffff')
        .text(label, summaryX + 8, sy + 1, { width: summaryW * 0.58 });
      doc.text(value, summaryX + summaryW * 0.58, sy + 1, { width: summaryW * 0.42 - 8, align: 'right' });
      sy += 22;
      return;
    }
    doc.font(options.bold ? 'DVB' : 'DV').fontSize(options.bold ? 8.2 : 7.8).fillColor(TEXT)
      .text(label, summaryX + 8, sy, { width: summaryW * 0.58 });
    doc.text(value, summaryX + summaryW * 0.58, sy, { width: summaryW * 0.42 - 8, align: 'right' });
    sy += 15;
  };

  summaryLine('Training Fee', money(subtotal));
  summaryLine('Taxable Value', money(subtotal), { bold: true });
  if (sameState) {
    summaryLine(`CGST @ ${half}%`, money(data.cgst));
    summaryLine(`SGST @ ${half}%`, money(data.sgst));
  } else {
    summaryLine(`IGST @ ${gstRate}%`, money(data.igst));
  }
  summaryLine(`Grand Total (${INR})`, money(total), { grand: true });

  y = wordsTop + Math.max(summaryH, 78) + 16;

  // ---------- Terms & bank ----------
  const termsW = contentW * 0.56;
  const bankW = contentW - termsW;
  const bankX = contentX + termsW;

  doc.font('DV').fontSize(7.8);
  let termsHeight = 0;
  terms.forEach((term) => { termsHeight += doc.heightOfString(`${term}`, { width: termsW - 24, lineGap: 1.5 }) + 3; });
  const tbH = Math.max(118, termsHeight + 30);

  ensureSpace(tbH + 16);

  const tbTop = y;
  doc.rect(contentX, tbTop, contentW, tbH).strokeColor(LINE).lineWidth(0.8).stroke();
  doc.moveTo(bankX, tbTop).lineTo(bankX, tbTop + tbH).strokeColor(LINE).lineWidth(0.8).stroke();

  doc.font('DVB').fontSize(8).fillColor(NAVY).text('TERMS & CONDITIONS', contentX + 10, tbTop + 8);
  let ty = tbTop + 24;
  terms.forEach((term) => {
    doc.font('DV').fontSize(6.9).fillColor(TEXT).text(`${term}`, contentX + 10, ty, { width: termsW - 24, lineGap: 1.5 });
    ty += doc.heightOfString(`${term}`, { width: termsW - 24, lineGap: 1.5 }) + 3;
  });

  doc.font('DVB').fontSize(8).fillColor(NAVY).text('BANK DETAILS', bankX + 10, tbTop + 8);
  const bank = [
    ['Account Name', data.bank_account_name],
    ['Account No.', data.bank_account_number],
    ['Account Type', data.bank_account_type || '—'],
    ['GSTIN', gstin],
    ['PAN', pan],
    ['SAC', `${data.sac || '999293'} – ${data.sac_description || 'Commercial Training & Coaching Services'}`],
  ];
  let by = tbTop + 25;
  bank.forEach(([label, value]) => {
    doc.font('DV').fontSize(6.9).fillColor(MUTED).text(label, bankX + 10, by, { width: 60 });
    doc.font('DV').fontSize(6.9).fillColor(TEXT).text(value || '—', bankX + 72, by, { width: bankW - 82 });
    by += 13;
  });

  y = tbTop + tbH + 18;

  // ---------- Signature ----------
  const signH = 84;
  ensureSpace(signH + 10);
  const signTop = y;
  doc.font('DVB').fontSize(8).fillColor(NAVY).text('Customer Acceptance', contentX, signTop);
  doc.font('DV').fontSize(8).fillColor(TEXT).text(acceptance, contentX, signTop + 13, { width: contentW * 0.55 });
  doc.moveTo(contentX, signTop + 54).lineTo(contentX + 165, signTop + 54).strokeColor('#888888').lineWidth(0.8).stroke();
  doc.font('DV').fontSize(7).fillColor(MUTED).text('Authorised Signature, Name & Date', contentX, signTop + 58);

  const authX = contentX + contentW - 150;
  doc.font('DV').fontSize(8).fillColor(TEXT).text(`For ${entity}`, authX, signTop + 2, { width: 150, align: 'center' });
  doc.rect(authX + 45, signTop + 18, 60, 44).strokeColor(LINE).lineWidth(0.6).stroke();
  doc.font('DVB').fontSize(8).fillColor(TEXT).text('Authorised Signatory', authX, signTop + 68, { width: 150, align: 'center' });

  // ---------- Footer ----------
  const footer = `This is a computer-generated quotation and is not a tax invoice. | ${entity}, Pune | ${website} | ${phone}`;
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    doc.font('DV').fontSize(7).fillColor(MUTED)
      .text(footer, contentX, frameY + frameH - 24, { width: contentW, align: 'center' });
    doc.font('DV').fontSize(6.5).fillColor('#9ca3af')
      .text(`Page ${i + 1} of ${range.count}`, contentX, frameY + frameH - 12, { width: contentW, align: 'right' });
  }

  doc.end();
  return new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}

module.exports = { generateGstQuotation };
