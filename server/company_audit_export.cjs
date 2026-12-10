// Company-wise invoice / payment register for CA audit.
// One workbook with a summary, one register sheet per company, a payment
// register and an item-level sheet. All figures come from the receipts and
// payments tables; nothing is hard-coded.
const ExcelJS = require('exceljs');

const NAVY = 'FF1F4E79';
const NAVY_LIGHT = 'FFEAF1F8';
const BORDER = 'FFD6DEE8';
const INK = 'FF111827';
const MUTED = 'FF6B7280';
const INR_FMT = '#,##,##0.00';

const money = (v) => Number(v) || 0;
const text = (v) => (v == null ? '' : String(v));

function dateLabel(value) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

// ISO day for sorting regardless of whether pg returned a DATE string or a
// JS Date (payment_date can be null, so created_at is the fallback).
function paymentDateKey(p) {
  const value = p.payment_date || p.created_at;
  if (!value) return '';
  return (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10);
}

function sheetName(name, used) {
  const base = text(name || 'Company').replace(/[\\/*?:[\]]/g, ' ').trim() || 'Company';
  let candidate = base.slice(0, 31);
  let i = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` (${i})`;
    candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    i += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function titleRow(ws, title, subtitle, cols = 6) {
  ws.mergeCells(1, 1, 1, cols);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = { bold: true, size: 16, color: { argb: NAVY } };
  titleCell.alignment = { vertical: 'middle' };
  ws.getRow(1).height = 26;

  if (subtitle) {
    ws.mergeCells(2, 1, 2, cols);
    const sub = ws.getCell(2, 1);
    sub.value = subtitle;
    sub.font = { size: 10, color: { argb: MUTED } };
    ws.getRow(2).height = 18;
  }
}

function styleHeader(row) {
  row.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: BORDER } },
      left: { style: 'thin', color: { argb: BORDER } },
      bottom: { style: 'thin', color: { argb: BORDER } },
      right: { style: 'thin', color: { argb: BORDER } },
    };
  });
  row.height = 30;
}

function styleDataRow(row, index, numCols = []) {
  row.eachCell((cell, col) => {
    cell.font = { size: 10, color: { argb: INK } };
    cell.alignment = { vertical: 'top', wrapText: false };
    cell.border = {
      top: { style: 'thin', color: { argb: BORDER } },
      left: { style: 'thin', color: { argb: BORDER } },
      bottom: { style: 'thin', color: { argb: BORDER } },
      right: { style: 'thin', color: { argb: BORDER } },
    };
    if (index % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAFCFE' } };
    if (numCols.includes(col)) {
      cell.numFmt = INR_FMT;
      cell.alignment = { vertical: 'top', horizontal: 'right' };
    }
  });
}

function styleTotalRow(row, span) {
  for (let c = 1; c <= span; c += 1) {
    const cell = row.getCell(c);
    cell.font = { bold: true, size: 10, color: { argb: INK } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY_LIGHT } };
    cell.border = {
      top: { style: 'medium', color: { argb: NAVY } },
      left: { style: 'thin', color: { argb: BORDER } },
      bottom: { style: 'thin', color: { argb: BORDER } },
      right: { style: 'thin', color: { argb: BORDER } },
    };
  }
}

function setWidths(ws, widths) {
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
}

function addSummarySheet(wb, data) {
  const ws = wb.addWorksheet('Summary', { views: [{ state: 'frozen', ySplit: 4 }] });
  setWidths(ws, [6, 30, 22, 16, 10, 14, 12, 12, 15, 14, 13]);

  titleRow(ws, 'Company-wise Invoice Register — CA Audit', data.subtitle, 11);

  const meta = ws.addRow([]);
  meta.getCell(1).value = 'Period';
  meta.getCell(2).value = data.periodLabel;
  meta.getCell(4).value = 'Generated';
  meta.getCell(5).value = data.generatedLabel;
  meta.eachCell((cell) => { cell.font = { size: 10, color: { argb: MUTED } }; });

  const header = ws.addRow([
    'Sr', 'Company', 'GSTIN', 'PAN', 'Invoices', 'Taxable Value', 'Discount', 'GST', 'Total Billed', 'Received', 'Balance',
  ]);
  styleHeader(header);

  let sr = 0;
  data.companies.forEach((c, idx) => {
    const t = c.totals;
    const row = ws.addRow([
      ++sr, c.name, c.gstin || 'Not recorded', c.pan || 'Not recorded',
      t.invoices, t.taxable, t.discount, t.tax, t.total, t.received, t.balance,
    ]);
    styleDataRow(row, idx, [6, 7, 8, 9, 10, 11]);
    row.getCell(5).alignment = { horizontal: 'center' };
  });

  const gt = data.totals;
  const total = ws.addRow([null, 'TOTAL', null, null, gt.invoices, gt.taxable, gt.discount, gt.tax, gt.total, gt.received, gt.balance]);
  styleTotalRow(total, 11);
  [6, 7, 8, 9, 10, 11].forEach((c) => {
    total.getCell(c).numFmt = INR_FMT;
    total.getCell(c).alignment = { horizontal: 'right' };
  });
  total.getCell(5).alignment = { horizontal: 'center' };

  ws.addRow([]);
  const note = ws.addRow(['Note: Figures are based on receipts issued in the selected period. Payment details are listed company-wise on the Payment Register sheet; item-level details are on Invoice Items.']);
  ws.mergeCells(note.number, 1, note.number, 11);
  note.getCell(1).font = { italic: true, size: 9, color: { argb: MUTED } };
  note.getCell(1).alignment = { wrapText: true, vertical: 'top' };
  ws.getRow(note.number).height = 28;

  return ws;
}

function addCompanySheet(wb, company, usedNames) {
  const ws = wb.addWorksheet(sheetName(company.name, usedNames), {
    views: [{ state: 'frozen', ySplit: 4, xSplit: 5 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1 },
  });
  setWidths(ws, [
    6, 18, 13, 24, 16, 22, 14, 26, 18, 10,
    14, 11, 8, 12, 14, 14, 12, 12, 16, 20, 16, 8, 16, 28, 18, 16,
  ]);

  const details = [
    company.pan ? `PAN: ${company.pan}` : null,
    company.gstin ? `GSTIN: ${company.gstin}` : null,
    company.address || null,
  ].filter(Boolean).join(' · ');
  titleRow(ws, company.name, [details, `Period: ${company.periodLabel}`].filter(Boolean).join('  |  '), 26);

  ws.addRow([]);
  const header = ws.addRow([
    'Sr', 'Invoice No', 'Invoice Date', 'Customer', 'Phone', 'Email', 'City', 'Course', 'Salesperson',
    'Enrollment ID', 'Taxable Value', 'Discount', 'GST %', 'GST', 'Total', 'Received', 'Balance',
    'Payment Mode', 'Transaction ID', 'Bank Account', 'Bank', 'GST Invoice No', 'Receipt Notes',
    'Created By', 'Created On', 'Enrollment Status',
  ]);
  styleHeader(header);

  company.rows.forEach((r, idx) => {
    const row = ws.addRow([
      idx + 1,
      r.invoice_number,
      dateLabel(r.invoice_date),
      r.customer_name,
      r.phone,
      r.email,
      r.city,
      r.course,
      r.salesperson,
      r.enrollment_id || '',
      money(r.subtotal),
      money(r.discount),
      money(r.tax_rate),
      money(r.tax_amount),
      money(r.total_amount),
      money(r.received_amount),
      money(r.balance_amount),
      r.payment_mode,
      r.transaction_id,
      r.bank_account_name,
      r.bank_name,
      r.gst_invoice_number,
      r.notes,
      r.created_by_name,
      r.created_at ? new Date(r.created_at) : '',
      r.enrollment_status,
    ]);
    styleDataRow(row, idx, [11, 12, 14, 15, 16, 17]);
    row.getCell(13).numFmt = '0.00';
    row.getCell(13).alignment = { horizontal: 'right' };
    row.getCell(25).numFmt = 'dd-mmm-yyyy hh:mm';
  });

  const t = company.totals;
  const total = ws.addRow([
    null, 'TOTAL', `${t.invoices} invoice${t.invoices === 1 ? '' : 's'}`, null, null, null, null, null, null, null,
    t.taxable, t.discount, null, t.tax, t.total, t.received, t.balance,
  ]);
  styleTotalRow(total, 26);
  [11, 12, 14, 15, 16, 17].forEach((c) => {
    total.getCell(c).numFmt = INR_FMT;
    total.getCell(c).alignment = { horizontal: 'right' };
  });

  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: 26 } };
  return ws;
}

function addPaymentSheet(wb, companies) {
  const ws = wb.addWorksheet('Payment Register', {
    views: [{ state: 'frozen', ySplit: 4 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1 },
  });
  setWidths(ws, [6, 30, 20, 15, 26, 14, 10, 64, 30]);

  titleRow(
    ws,
    'Payment Register — company-wise, one row per invoice',
    'Approved payments are combined per invoice; each company has its own section and subtotal.',
    9,
  );

  ws.addRow([]);
  const header = ws.addRow([
    'Sr', 'Company', 'Invoice No', 'Invoice Date', 'Customer',
    'Total Paid', 'Payments', 'Payment History', 'Bank Accounts',
  ]);
  styleHeader(header);

  // Prepare one aggregated entry per invoice, then group by company so the
  // sheet reads as separate company registers with their own subtotals.
  const sections = companies.map((company) => {
    const invoices = [];
    let paymentCount = 0;
    let amount = 0;
    company.rows.forEach((r) => {
      const approved = (r.payments || [])
        .filter((p) => String(p.status).toLowerCase() === 'approved')
        .sort((a, b) => paymentDateKey(a).localeCompare(paymentDateKey(b)));
      if (!approved.length) return;
      const total = approved.reduce((sum, p) => sum + money(p.amount_paid), 0);
      paymentCount += approved.length;
      amount += total;
      invoices.push({ receipt: r, approved, total });
    });
    return { company, invoices, paymentCount, amount };
  }).filter((section) => section.invoices.length);

  let sr = 0;
  let amountTotal = 0;
  let paymentCountTotal = 0;

  sections.forEach(({ company, invoices, paymentCount, amount }) => {
    const meta = [
      company.name,
      company.gstin ? `GSTIN ${company.gstin}` : company.pan ? `PAN ${company.pan}` : null,
      `${invoices.length} invoice${invoices.length === 1 ? '' : 's'}`,
      `${paymentCount} payment${paymentCount === 1 ? '' : 's'}`,
      `Total Paid ₹${amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`,
    ].filter(Boolean).join('  ·  ');

    const band = ws.addRow([meta]);
    ws.mergeCells(band.number, 1, band.number, 9);
    const bandCell = band.getCell(1);
    bandCell.font = { bold: true, size: 11, color: { argb: NAVY } };
    bandCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY_LIGHT } };
    bandCell.alignment = { vertical: 'middle' };
    bandCell.border = {
      top: { style: 'thin', color: { argb: BORDER } },
      bottom: { style: 'thin', color: { argb: BORDER } },
    };
    band.height = 22;

    invoices.forEach(({ receipt: r, approved, total }, i) => {
      const history = approved.map((p) => {
        const parts = [
          dateLabel(p.payment_date || p.created_at),
          `₹${Number(p.amount_paid || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`,
          p.payment_mode || '—',
        ];
        if (p.transaction_id) parts.push(`Txn ${p.transaction_id}`);
        if (p.collection_month) parts.push(p.collection_month);
        return parts.join(' · ');
      }).join('\n');
      const banks = [...new Set(approved
        .map((p) => [p.account_name, p.bank_name, p.account_number].filter(Boolean).join(' / '))
        .filter(Boolean))].join('; ');

      const row = ws.addRow([
        ++sr,
        company.name,
        r.invoice_number,
        dateLabel(r.invoice_date),
        r.customer_name,
        total,
        approved.length,
        history,
        banks,
      ]);
      styleDataRow(row, i, [6]);
      row.getCell(6).numFmt = INR_FMT;
      row.getCell(7).alignment = { horizontal: 'center', vertical: 'top' };
      row.getCell(8).alignment = { vertical: 'top', wrapText: true };
      row.getCell(9).alignment = { vertical: 'top', wrapText: true };
      row.height = Math.max(18, 15 * approved.length);
    });

    const subtotal = ws.addRow([
      null,
      `${company.name} — subtotal`,
      `${invoices.length} invoice${invoices.length === 1 ? '' : 's'}`,
      null,
      `${paymentCount} payment${paymentCount === 1 ? '' : 's'}`,
      amount,
    ]);
    styleTotalRow(subtotal, 9, '');
    subtotal.getCell(2).font = { bold: true, size: 10, color: { argb: NAVY } };
    subtotal.getCell(6).numFmt = INR_FMT;
    subtotal.getCell(6).alignment = { horizontal: 'right' };

    ws.addRow([]);
    amountTotal += amount;
    paymentCountTotal += paymentCount;
  });

  if (!sections.length) {
    const empty = ws.addRow(['No approved payments in the selected period.']);
    ws.mergeCells(empty.number, 1, empty.number, 9);
    empty.getCell(1).font = { italic: true, size: 10, color: { argb: MUTED } };
  }

  const total = ws.addRow([
    null,
    'TOTAL',
    `${sr} invoice${sr === 1 ? '' : 's'}`,
    null,
    `${paymentCountTotal} payment${paymentCountTotal === 1 ? '' : 's'}`,
    amountTotal,
  ]);
  styleTotalRow(total, 9);
  total.getCell(6).numFmt = INR_FMT;
  total.getCell(6).alignment = { horizontal: 'right' };

  return ws;
}

function addItemsSheet(wb, companies) {
  const ws = wb.addWorksheet('Invoice Items', {
    views: [{ state: 'frozen', ySplit: 4 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1 },
  });
  setWidths(ws, [6, 30, 20, 14, 20, 18, 10, 14, 14, 26, 12]);

  titleRow(ws, 'Invoice Items — line-level details', 'Values as recorded on each receipt.', 11);

  ws.addRow([]);
  const header = ws.addRow([
    'Sr', 'Company', 'Invoice No', 'Invoice Date', 'Customer', 'Course', 'Qty', 'Rate', 'Amount', 'Description', 'Enrollment ID',
  ]);
  styleHeader(header);

  let sr = 0;
  let amountTotal = 0;
  let idx = 0;
  companies.forEach((c) => {
    c.rows.forEach((r) => {
      (r.items || []).forEach((item) => {
        idx += 1;
        const qty = Number(item.qty ?? item.participants ?? 1) || 1;
        const rate = Number(item.rate ?? item.unit_price ?? 0) || 0;
        const amount = Number(item.amount ?? qty * rate) || 0;
        amountTotal += amount;
        const row = ws.addRow([
          ++sr, c.name, r.invoice_number, dateLabel(r.invoice_date), r.customer_name,
          r.course, qty, rate, amount, item.description, r.enrollment_id || '',
        ]);
        styleDataRow(row, idx, [8, 9]);
        row.getCell(7).numFmt = '0.##';
        row.getCell(7).alignment = { horizontal: 'right' };
      });
    });
  });

  const total = ws.addRow([null, 'TOTAL', `${sr} line item${sr === 1 ? '' : 's'}`, null, null, null, null, null, amountTotal]);
  styleTotalRow(total, 11);
  total.getCell(9).numFmt = INR_FMT;
  total.getCell(9).alignment = { horizontal: 'right' };

  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: 11 } };
  return ws;
}

async function buildCompanyAuditWorkbook(data) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'NeoOps';
  wb.created = new Date();
  wb.subject = 'Company-wise invoice register for CA audit';
  wb.title = 'CA Audit — Company-wise Invoices';

  const usedNames = new Set(['summary', 'payment register', 'invoice items']);
  addSummarySheet(wb, data);
  data.companies.forEach((company) => addCompanySheet(wb, company, usedNames));
  addPaymentSheet(wb, data.companies);
  addItemsSheet(wb, data.companies);

  return Buffer.from(await wb.xlsx.writeBuffer());
}

module.exports = { buildCompanyAuditWorkbook };
