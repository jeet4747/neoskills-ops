// One-off backfill: April-July 2026 invoices (receipts only) from the
// company-wise Tally "Sales Summary Report" CSV exports.
//
// Scope (agreed):
//   - Creates receipts only. No enrollments, students, payments or GST invoices.
//   - Rows dated outside the selected window (default 2026-04-01..2026-07-31)
//     are ignored, so the August rows in the exports never double-count.
//   - Known duplicate rows are skipped (see EXCLUSIONS).
//   - Receipt numbers use a historical prefix, e.g. NEO-HIST-2026-0194, so the
//     live NEO/CV/FRO sequences are left untouched.
//
// Usage:
//   node server/scripts/import_apr_jul_2026_invoices.cjs                 # dry run
//   node server/scripts/import_apr_jul_2026_invoices.cjs --commit        # write
//   node server/scripts/import_apr_jul_2026_invoices.cjs --dir ~/Downloads
//
// Optional flags:
//   --from YYYY-MM-DD / --to YYYY-MM-DD   window (default 2026-04-01..2026-07-31)
//   --created-by <user id>                defaults to the manager who created the
//                                         existing receipts (preeti@neoskills.co.in)
//   --keep-duplicate cv|fro               which side of the Chandru/Muthulakshmi
//                                         pair to keep (default fro = Frolics)
//   --out <path>                          plan CSV output path
//
// Re-running is safe: rows whose receipt_number already exists are skipped.

require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const fs = require('fs');
const os = require('os');
const path = require('path');
const { query, withTransaction } = require('../db.cjs');

const COMPANY_PREFIX = { neoskills: 'NEO', careervue: 'CV', frolics: 'FRO' };
const COMPANY_LABEL = {
  neoskills: 'Neoskills Learning Solutions',
  careervue: 'CareerVUE',
  frolics: 'Frolics Solutions',
};

const SOURCES = [
  { company: 'neoskills', file: 'neoskill_learning_solutions_invoice_report.csv' },
  { company: 'careervue', file: 'careervue_invoice_report.csv' },
  { company: 'frolics', file: 'frolics_solutions_invoice_report.csv' },
];

// Rows that must not be imported. Reasons are written to the plan CSV.
const EXCLUSIONS = [
  {
    company: 'neoskills', invoiceNo: '276', student: 'Tushar Khaire',
    reason: 'Duplicate of invoice 259 (same customer, amount and date)',
  },
  {
    company: 'careervue', invoiceNo: '276', student: 'Sanjeevani Shere',
    reason: 'Same deal already in the app as NEO-2026-0109 (30,000 on 2026-05-08)',
  },
];

const DUPLICATE_PAIRS = [
  {
    student: 'Chandru Kanna Siva',
    careervue: '306',
    frolics: '161',
    reason: 'Same customer, amount and date recorded under two companies',
  },
  {
    student: 'Muthulakshmi',
    careervue: '307',
    frolics: '162',
    reason: 'Same customer, amount and date recorded under two companies',
  },
];

function parseArgs(argv) {
  const args = { dir: path.join(os.homedir(), 'Downloads'), commit: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--commit') args.commit = true;
    else if (a === '--dir') args.dir = argv[++i];
    else if (a === '--from') args.from = argv[++i];
    else if (a === '--to') args.to = argv[++i];
    else if (a === '--created-by') args.createdBy = Number(argv[++i]);
    else if (a === '--keep-duplicate') args.keepDuplicate = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--help' || a === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  args.from = args.from || '2026-04-01';
  args.to = args.to || '2026-07-31';
  args.keepDuplicate = (args.keepDuplicate || 'fro').toLowerCase();
  if (!['cv', 'fro'].includes(args.keepDuplicate)) {
    throw new Error('--keep-duplicate must be "cv" or "fro"');
  }
  args.out = args.out || path.join(os.tmpdir(), `apr_jul_2026_invoice_plan_${args.keepDuplicate}.csv`);
  return args;
}

// Minimal RFC4180 parser: handles quoted fields, embedded commas/newlines and
// doubled quotes. Returns an array of string arrays.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i += 1; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field); field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = []; field = '';
    } else {
      field += ch;
    }
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

function clean(value) {
  return String(value == null ? '' : value)
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseDate(value) {
  const raw = clean(value);
  let m = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) return `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
  m = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  return null;
}

function parseMoney(value) {
  const n = Number(clean(value).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

function readExport(filePath, company) {
  const rows = parseCsv(fs.readFileSync(filePath, 'utf8'));
  const headerIndex = rows.findIndex((r) => clean(r[0]).toLowerCase() === 'invoice no');
  if (headerIndex === -1) throw new Error(`${path.basename(filePath)}: header row "Invoice No" not found`);
  const header = rows[headerIndex].map(clean);
  const out = [];
  for (const cells of rows.slice(headerIndex + 1)) {
    const rec = {};
    header.forEach((key, i) => { rec[key] = clean(cells[i]); });
    if (!rec['Invoice No']) continue;
    out.push({
      company,
      sourceFile: path.basename(filePath),
      invoiceNo: rec['Invoice No'],
      invoiceDate: parseDate(rec['Invoice Date']),
      student: rec['Contact Name'],
      amount: parseMoney(rec['Amount']),
      remaining: parseMoney(rec['Remaining Amount']),
      status: rec['Invoice Status'],
      paymentType: rec['Payment Type'],
      createdBy: rec['Created by'],
    });
  }
  return out;
}

function money(n) {
  return Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function pad4(value) {
  return String(value).padStart(4, '0');
}

function csvCell(value) {
  const s = value == null ? '' : String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function resolveCreatedBy(explicitId) {
  if (explicitId) {
    const r = await query('SELECT id, name FROM users WHERE id = $1', [explicitId]);
    if (!r.rows.length) throw new Error(`--created-by ${explicitId} does not exist`);
    return r.rows[0];
  }
  const byEmail = await query(
    "SELECT id, name FROM users WHERE lower(email) = 'preeti@neoskills.co.in' LIMIT 1",
  );
  if (byEmail.rows.length) return byEmail.rows[0];
  const fallback = await query(
    "SELECT id, name FROM users WHERE role IN ('admin','manager') AND status = 'active' ORDER BY id LIMIT 1",
  );
  if (!fallback.rows.length) throw new Error('No admin/manager user found for created_by');
  return fallback.rows[0];
}

async function existingReceiptNumbers() {
  const r = await query('SELECT receipt_number FROM receipts');
  return new Set(r.rows.map((x) => x.receipt_number));
}

async function existingReceiptKeys() {
  // Exact business key used to catch the same invoice already present under a
  // different number (only meaningful inside the imported window).
  const r = await query(
    `SELECT student_name, total_amount, to_char(created_at, 'YYYY-MM-DD') AS created_day,
            CASE WHEN receipt_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
                 THEN substring(receipt_date from 1 for 10) END AS receipt_day
     FROM receipts`,
  );
  const set = new Set();
  for (const row of r.rows) {
    const name = clean(row.student_name).toLowerCase();
    const day = row.receipt_day || row.created_day;
    set.add(`${name}|${Number(row.total_amount).toFixed(2)}|${day}`);
  }
  return set;
}

function buildPlan(records, args, alreadyNumbered, alreadyKeyed) {
  const exclusions = new Map(EXCLUSIONS.map((e) => [`${e.company}|${e.invoiceNo}`, e.reason]));
  for (const pair of DUPLICATE_PAIRS) {
    const droppedCompany = args.keepDuplicate === 'fro' ? 'careervue' : 'frolics';
    const droppedInvoice = args.keepDuplicate === 'fro' ? pair.careervue : pair.frolics;
    exclusions.set(`${droppedCompany}|${droppedInvoice}`, pair.reason);
  }

  const plan = [];
  const counts = { read: 0, outside: 0, excluded: 0, already: 0, ready: 0 };
  for (const rec of records) {
    counts.read += 1;
    const base = {
      company: rec.company,
      sourceFile: rec.sourceFile,
      sourceInvoice: rec.invoiceNo,
      date: rec.invoiceDate,
      student: rec.student,
      amount: rec.amount,
      remaining: rec.remaining,
      status: rec.status,
      paymentType: rec.paymentType,
      include: false,
      reason: '',
    };
    if (!rec.invoiceDate) { base.reason = 'Unreadable invoice date'; counts.excluded += 1; plan.push(base); continue; }
    if (rec.invoiceDate < args.from || rec.invoiceDate > args.to) {
      base.reason = `Outside ${args.from}..${args.to}`;
      counts.outside += 1;
      plan.push(base);
      continue;
    }
    if (rec.amount == null || rec.remaining == null || rec.amount <= 0) {
      base.reason = 'Missing or non-positive amount';
      counts.excluded += 1;
      plan.push(base);
      continue;
    }
    if (!/^\d+$/.test(rec.invoiceNo)) {
      base.reason = 'Invoice number is not numeric';
      counts.excluded += 1;
      plan.push(base);
      continue;
    }
    const excludedReason = exclusions.get(`${rec.company}|${rec.invoiceNo}`);
    if (excludedReason) {
      base.reason = excludedReason;
      counts.excluded += 1;
      plan.push(base);
      continue;
    }
    const year = rec.invoiceDate.slice(0, 4);
    const prefix = `${COMPANY_PREFIX[rec.company]}-HIST`;
    const receiptNumber = `${prefix}-${year}-${pad4(rec.invoiceNo)}`;
    base.receiptNumber = receiptNumber;
    if (alreadyNumbered.has(receiptNumber)) {
      base.reason = 'Receipt number already exists';
      counts.already += 1;
      plan.push(base);
      continue;
    }
    const key = `${clean(rec.student).toLowerCase()}|${rec.amount.toFixed(2)}|${rec.invoiceDate}`;
    if (alreadyKeyed.has(key)) {
      base.reason = 'Same customer, amount and date already in receipts';
      counts.already += 1;
      plan.push(base);
      continue;
    }
    base.include = true;
    counts.ready += 1;
    plan.push(base);
  }
  return { plan, counts };
}

function totalsByCompanyMonth(rows) {
  const out = new Map();
  for (const r of rows) {
    const key = `${r.company}|${r.date.slice(0, 7)}`;
    const t = out.get(key) || { company: r.company, month: r.date.slice(0, 7), count: 0, total: 0, received: 0, balance: 0 };
    t.count += 1;
    t.total += r.amount;
    t.received += r.amount - r.remaining;
    t.balance += r.remaining;
    out.set(key, t);
  }
  return [...out.values()].sort((a, b) => (a.company === b.company ? a.month.localeCompare(b.month) : a.company.localeCompare(b.company)));
}

async function verifyCommitted(client, ready, args, createdBy) {
  const expected = totalsByCompanyMonth(ready);
  const res = await client.query(
    `SELECT company,
            to_char(COALESCE(substring(receipt_date from 1 for 10)::date, created_at::date), 'YYYY-MM') AS month,
            COUNT(*)::int AS n,
            COALESCE(SUM(total_amount), 0)::float8 AS total,
            COALESCE(SUM(received_amount), 0)::float8 AS received,
            COALESCE(SUM(balance_amount), 0)::float8 AS balance
     FROM receipts
     WHERE prefix LIKE '%-HIST'
       AND CASE WHEN receipt_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
                THEN substring(receipt_date from 1 for 10)::date ELSE created_at::date END
           BETWEEN $1 AND $2
     GROUP BY company, month
     ORDER BY company, month`,
    [args.from, args.to],
  );
  const actual = new Map(res.rows.map((r) => [`${r.company}|${r.month}`, r]));
  const problems = [];
  for (const e of expected) {
    const a = actual.get(`${e.company}|${e.month}`);
    if (!a) { problems.push(`missing ${e.company} ${e.month}`); continue; }
    if (a.n !== e.count) problems.push(`${e.company} ${e.month}: count ${a.n} != ${e.count}`);
    for (const field of ['total', 'received', 'balance']) {
      if (Math.abs(Number(a[field]) - e[field]) > 0.01) {
        problems.push(`${e.company} ${e.month}: ${field} ${money(a[field])} != ${money(e[field])}`);
      }
    }
  }
  if (actual.size !== expected.length) problems.push(`month groups ${actual.size} != ${expected.length}`);
  const byCreator = await client.query(
    `SELECT COUNT(*)::int AS n FROM receipts WHERE prefix LIKE '%-HIST' AND created_by = $1`,
    [createdBy.id],
  );
  if (byCreator.rows[0].n !== ready.length) {
    problems.push(`created_by rows ${byCreator.rows[0].n} != ${ready.length}`);
  }
  return { problems, rows: res.rows };
}

function printPlan(plan, counts, ready, args, createdBy) {
  console.log(`Window: ${args.from} .. ${args.to}`);
  console.log(`Duplicate policy: keep ${args.keepDuplicate === 'fro' ? 'Frolics' : 'CareerVUE'} side`);
  console.log(`Created by: #${createdBy.id} ${createdBy.name}`);
  console.log('');
  console.log('Source rows read :', counts.read);
  console.log('Outside window  :', counts.outside);
  console.log('Excluded        :', counts.excluded);
  console.log('Already imported:', counts.already);
  console.log('Ready to insert :', counts.ready);
  console.log('');

  const skipped = plan.filter((r) => !r.include && !/^Outside/.test(r.reason));
  if (skipped.length) {
    console.log('Skipped rows:');
    for (const r of skipped) {
      console.log(`  ${r.company.padEnd(10)} #${String(r.sourceInvoice).padEnd(5)} ${r.date || '----------'} ${r.student} — ${r.reason}`);
    }
    console.log('');
  }

  const totals = totalsByCompanyMonth(ready);
  console.log('Company / month'.padEnd(24), 'Invoices'.padStart(8), 'Billed'.padStart(16), 'Received'.padStart(16), 'Balance'.padStart(14));
  let sum = { count: 0, total: 0, received: 0, balance: 0 };
  let lastCompany = null;
  for (const t of totals) {
    if (lastCompany && t.company !== lastCompany) console.log('');
    console.log(`${(COMPANY_LABEL[t.company] + ' / ' + t.month).padEnd(24)} ${String(t.count).padStart(8)} ${money(t.total).padStart(16)} ${money(t.received).padStart(16)} ${money(t.balance).padStart(14)}`);
    sum.count += t.count; sum.total += t.total; sum.received += t.received; sum.balance += t.balance;
    lastCompany = t.company;
  }
  console.log(''.padEnd(24, '-'));
  console.log(`${'TOTAL'.padEnd(24)} ${String(sum.count).padStart(8)} ${money(sum.total).padStart(16)} ${money(sum.received).padStart(16)} ${money(sum.balance).padStart(14)}`);
  console.log('');
  if (ready.length) {
    console.log('Numbering sample:', ready[0].receiptNumber, '...', ready[ready.length - 1].receiptNumber);
  }
}

function writePlanCsv(plan, filePath) {
  const header = ['receipt_number', 'company', 'invoice_date', 'customer', 'total', 'received', 'balance', 'source_invoice', 'source_status', 'source_payment_type', 'include', 'reason'];
  const lines = [header.join(',')];
  for (const r of plan) {
    lines.push([
      r.receiptNumber || '',
      r.company,
      r.date || '',
      r.student,
      r.amount != null ? r.amount.toFixed(2) : '',
      r.remaining != null ? (r.amount - r.remaining).toFixed(2) : '',
      r.remaining != null ? r.remaining.toFixed(2) : '',
      r.sourceInvoice,
      r.status,
      r.paymentType,
      r.include ? 'yes' : 'no',
      r.reason,
    ].map(csvCell).join(','));
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, lines.join('\n'), 'utf8');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(fs.readFileSync(__filename, 'utf8').split('// Usage:')[0]);
    return;
  }

  const records = [];
  for (const src of SOURCES) {
    const full = path.join(args.dir, src.file);
    if (!fs.existsSync(full)) throw new Error(`Missing source file: ${full}`);
    records.push(...readExport(full, src.company));
  }
  if (!records.length) throw new Error('No rows parsed from source files');

  const createdBy = await resolveCreatedBy(args.createdBy);
  const alreadyNumbered = await existingReceiptNumbers();
  const alreadyKeyed = await existingReceiptKeys();
  const { plan, counts } = buildPlan(records, args, alreadyNumbered, alreadyKeyed);
  const ready = plan.filter((r) => r.include);

  writePlanCsv(plan, args.out);
  printPlan(plan, counts, ready, args, createdBy);
  console.log('Plan CSV:', args.out);

  if (!args.commit) {
    console.log('\nDRY RUN — nothing written. Re-run with --commit to import.');
    return;
  }
  if (!ready.length) {
    console.log('\nNothing to import (everything already present or excluded).');
    return;
  }

  const inserted = await withTransaction(async (client) => {
    let n = 0;
    for (const r of ready) {
      const received = Number((r.amount - r.remaining).toFixed(2));
      const balance = Number(r.remaining.toFixed(2));
      const items = JSON.stringify([
        { description: 'Course fee', qty: 1, rate: r.amount, amount: r.amount },
      ]);
      const paymentMode = r.paymentType === 'cash' ? 'cash' : null;
      const notes = [
        `Migrated from ${COMPANY_LABEL[r.company]} Sales Summary Report.`,
        `Source invoice ${r.sourceInvoice}; status ${r.status || 'n/a'}; payment type ${r.paymentType || 'n/a'}.`,
        'Course, salesperson, phone and bank details were not part of the source export.',
      ].join(' ');
      await client.query(
        `INSERT INTO receipts (
           receipt_number, prefix, sequence, enrollment_id,
           student_name, course_name, items, company,
           tax_rate, discount, subtotal, tax_amount, total_amount,
           received_amount, balance_amount, payment_mode, notes,
           receipt_date, created_by, created_at
         ) VALUES (
           $1, $2, $3, NULL,
           $4, NULL, $5::jsonb, $6,
           0, 0, $7, 0, $7,
           $8, $9, $10, $11,
           $12, $13, $14::timestamptz
         )`,
        [
          r.receiptNumber,
          `${COMPANY_PREFIX[r.company]}-HIST`,
          Number(r.sourceInvoice),
          r.student,
          items,
          r.company,
          r.amount,
          received,
          balance,
          paymentMode,
          notes,
          r.date,
          createdBy.id,
          `${r.date}T12:00:00+05:30`,
        ],
      );
      n += 1;
    }

    const check = await verifyCommitted(client, ready, args, createdBy);
    if (check.problems.length) {
      throw new Error(`Post-insert verification failed, rolling back:\n  ${check.problems.join('\n  ')}`);
    }
    return { n, rows: check.rows };
  });

  console.log(`\nCommitted ${inserted.n} receipts in a single transaction.`);
  console.log('Verified against the source totals; database matches the plan exactly.');
}

main().catch((err) => {
  console.error('\nFAILED:', err.message);
  process.exitCode = 1;
});
