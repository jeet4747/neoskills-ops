require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const webPush = require('web-push');
const { query, withTransaction } = require('./db.cjs');
const { generateReceipt } = require('./receipt.cjs');
const { generateInvoice } = require('./invoice.cjs');
const { buildGst, fiscalYearParts, toWords } = require('./gst.cjs');
const { generateGstInvoice } = require('./gst_invoice.cjs');
const { generateGstQuotation } = require('./gst_quotation.cjs');
const { BRANDS } = require('./brands.cjs');
const { renderCertificatePdf } = require('./certificate_pdf.cjs');
const { MODULE_GROUPS, matchKey, canonicalModule } = require('./module-groups.cjs');

// Loaded on demand: the Excel export pulls in a native image renderer that is
// architecture-specific. Requiring it at boot used to crash the entire API
// when that platform's binary was missing (e.g. an arm64 Mac with only the
// x64 build installed), which made every local login fail with a proxy error.
let attendanceWorkbookBuilder = null;
function getAttendanceWorkbookBuilder() {
  if (!attendanceWorkbookBuilder) {
    attendanceWorkbookBuilder = require('./attendance_export.cjs').buildAttendanceWorkbook;
  }
  return attendanceWorkbookBuilder;
}

// Collection months should reflect when money was actually received (IST),
// never the server's timezone (Render runs UTC) or the batch's training month.
const istMonthStr = (d) => new Date(d ?? Date.now()).toLocaleString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);

// Kanban columns, in board order. "fixed" holds standing/repeating tasks.
const TASK_STATUSES = ['todo', 'in_progress', 'done', 'fixed'];
const TASK_STATUS_LABELS = { todo: 'To Do', in_progress: 'In Progress', done: 'Done', fixed: 'Fixed Task' };

const app = express();
const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET || 'neosecret2026';

// Removed employees keep their historical records, but their existing tokens
// must stop working immediately. Populated from the DB on startup.
const removedUserIds = new Set();

function normalizeJoinedDate(value) {
  if (value === undefined || value === null || value === '') return { ok: true, value: null };
  const text = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return { ok: false };
  const parsed = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) return { ok: false };
  return { ok: true, value: text };
}

function normPhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (!digits) return '';
  // keep last 10 digits for Indian mobile comparisons when possible
  return digits.length > 10 ? digits.slice(-10) : digits;
}

async function findStudentByContact(client, { phone, email }) {
  const q = client || { query };
  const np = normPhone(phone);
  if (np) {
    const byPhone = await q.query(
      `SELECT * FROM students
       WHERE RIGHT(regexp_replace(COALESCE(phone,''),'[^0-9]','','g'), 10) = $1
       ORDER BY id DESC LIMIT 1`,
      [np]
    );
    if (byPhone.rows.length) return byPhone.rows[0];
  }
  const em = String(email || '').trim().toLowerCase();
  if (em) {
    const byEmail = await q.query('SELECT * FROM students WHERE LOWER(TRIM(email)) = $1 ORDER BY id DESC LIMIT 1', [em]);
    if (byEmail.rows.length) return byEmail.rows[0];
  }
  return null;
}

const COMPANY_PREFIX = { neoskills: 'NEO', careervue: 'CV', frolics: 'FRO' };

app.use(cors({ origin: true }));
app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /^image\/(jpe?g|png|gif|webp)$/i;
    if (!file.mimetype || !allowed.test(file.mimetype)) {
      return cb(new Error('Only JPG, PNG, GIF or WEBP screenshots are allowed'));
    }
    cb(null, true);
  },
});

const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || '';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';
const VAPID_SUBJECT = 'mailto:admin@neoskills.co.in';

if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  webPush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
}

async function sendPushNotification(userId, title, body, notificationId) {
  try {
    if (!VAPID_PUBLIC_KEY) return;
    const subs = await query('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1', [userId]);
    for (const sub of subs.rows) {
      try {
        await webPush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify({ title, body, data: { url: '/tasks', notificationId } })
        );
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) {
          await query('DELETE FROM push_subscriptions WHERE endpoint = $1', [sub.endpoint]);
        }
      }
    }
  } catch (e) { /* silent */ }
}

function auth(roles = []) {
  return async (req, res, next) => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer '))
      return res.status(401).json({ error: 'No token' });
    let user;
    try {
      user = jwt.verify(header.split(' ')[1], JWT_SECRET);
    } catch {
      return res.status(401).json({ error: 'Invalid token' });
    }
    try {
      // Use the live role from the DB so admin changes (role switches,
      // removals) apply immediately instead of waiting for a new token.
      const fresh = await query('SELECT role, can_sell, can_create_batches, removed_at FROM users WHERE id = $1', [user.id]);
      if (!fresh.rows.length || fresh.rows[0].removed_at) {
        removedUserIds.add(user.id);
        return res.status(401).json({ error: 'Employee has been removed' });
      }
      removedUserIds.delete(user.id);
      const accountRole = fresh.rows[0].role;
      const isTechSupport = accountRole === 'tech_support';
      user.account_role = accountRole;
      // Tech Support accounts receive admin-equivalent authorization while
      // retaining their actual role separately for display and auditing.
      user.role = isTechSupport ? 'admin' : accountRole;
      user.can_sell = !!fresh.rows[0].can_sell;
      user.can_create_batches = !!fresh.rows[0].can_create_batches;

      if (roles.length && !roles.includes(accountRole) && !isTechSupport)
        return res.status(403).json({ error: 'Forbidden' });
      req.user = user;
      next();
    } catch {
      return res.status(401).json({ error: 'Invalid token' });
    }
  };
}

function ensureDb(req, res, next) {
  if (!process.env.DATABASE_URL)
    return res.status(503).json({ error: 'Database not configured' });
  next();
}

app.get('/api/health', async (req, res) => {
  try {
    if (process.env.DATABASE_URL) {
      await query('SELECT 1');
      res.json({ status: 'ok', db: 'connected' });
    } else {
      res.json({ status: 'ok', db: 'not configured' });
    }
  } catch (e) {
    res.status(500).json({ status: 'error', message: e.message });
  }
});

const certificateDate = (value) => {
  const iso = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
};
const validateCertificate = (data) => {
  if (!['candidate', 'course', 'start', 'end', 'hours'].every((key) => String(data?.[key] || '').trim()))
    return 'Complete all certificate details.';
  return '';
};
function makeCertificatePdf(data) {
  return renderCertificatePdf({ ...data, startLabel: certificateDate(data.start), endLabel: certificateDate(data.end) });
}

app.post('/api/certificates/pdf', auth(['admin', 'manager', 'tech_support']), async (req, res) => {
  try {
    const error = validateCertificate(req.body);
    if (error) return res.status(400).json({ error });
    const pdf = await makeCertificatePdf(req.body);
    const filename = `Certificate-${String(req.body.candidate).replace(/[^a-z0-9]+/gi, '-')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', pdf.length);
    res.send(pdf);
  } catch (e) {
    console.error('Certificate PDF error:', e.message);
    res.status(500).json({ error: 'Could not generate the certificate PDF.' });
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password)
      return res.status(400).json({ error: 'Name, email, password required' });
    const existing = await query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rows.length)
      return res.status(409).json({ error: 'Email already registered' });
    const hash = await bcrypt.hash(password, 10);
    const result = await query(
      'INSERT INTO users (name, email, password, role, status) VALUES ($1, $2, $3, $4, $5) RETURNING id, name, email, role, status',
      [name, email, hash, 'sales', 'pending']
    );
    res.status(201).json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password)
      return res.status(400).json({ error: 'Email and password required' });
    const result = await query('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [email]);
    const user = result.rows[0];
    if (!user) return res.status(401).json({ error: 'Invalid credentials' });
    if (user.status !== 'active') {
      const msg = user.status === 'on_leave'
        ? 'Your account is currently on leave.'
        : user.status === 'inactive'
          ? 'Your account has been deactivated by admin.'
          : user.status === 'rejected'
            ? 'Your account request was rejected. Contact admin.'
            : 'Account not yet approved. Contact admin.';
      return res.status(403).json({ error: msg });
    }
    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(401).json({ error: 'Invalid credentials' });
    const token = jwt.sign(
      { id: user.id, name: user.name, email: user.email, role: user.role, can_sell: !!user.can_sell, can_create_batches: !!user.can_create_batches },
      JWT_SECRET,
      { expiresIn: '7d' }
    );
    res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role, can_sell: !!user.can_sell, can_create_batches: !!user.can_create_batches } });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/auth/me', auth(), (req, res) => {
  res.json(req.user);
});

app.put('/api/auth/change-password', auth(), async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword)
      return res.status(400).json({ error: 'Current and new password are required' });
    if (String(newPassword).length < 6)
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    if (currentPassword === newPassword)
      return res.status(400).json({ error: 'New password must be different from the current password' });
    const result = await query('SELECT password FROM users WHERE id = $1', [req.user.id]);
    if (!result.rows.length) return res.status(404).json({ error: 'User not found' });
    const match = await bcrypt.compare(currentPassword, result.rows[0].password);
    if (!match) return res.status(400).json({ error: 'Current password is incorrect' });
    const hash = await bcrypt.hash(newPassword, 10);
    await query('UPDATE users SET password = $1 WHERE id = $2', [hash, req.user.id]);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/auth/pending-users', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const result = await query(
      "SELECT id, name, email, role, status, created_at FROM users WHERE status = 'pending' ORDER BY created_at DESC"
    );
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/auth/approve/:id', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const { action } = req.body;
    const status = action === 'reject' ? 'rejected' : 'active';
    await query('UPDATE users SET status = $1 WHERE id = $2', [status, req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/users', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const result = await query(`
      SELECT
        u.id, u.name, u.email, u.role, u.status, u.phone, u.city, u.can_sell, u.created_at,
        to_char(COALESCE(u.joined_date, u.created_at::date), 'YYYY-MM-DD') AS joined_date,
        (SELECT COUNT(*) FROM enrollments e WHERE e.sales_user_id = u.id) as enrollments,
        (SELECT COALESCE(SUM(p.amount_paid), 0) FROM payments p WHERE p.sales_user_id = u.id AND p.status = 'approved') as collected,
        (SELECT COALESCE(SUM(
           GREATEST(e.total_amount - COALESCE((
             SELECT SUM(p2.amount_paid) FROM payments p2
             WHERE p2.enrollment_id = e.id AND p2.status = 'approved'
           ), 0), 0)
         ), 0)
         FROM enrollments e WHERE e.sales_user_id = u.id) as pending,
        (SELECT COUNT(*) FROM payments p WHERE p.sales_user_id = u.id AND p.status = 'pending_approval') as pending_approvals
      FROM users u
      WHERE u.removed_at IS NULL
      ORDER BY u.role, u.name
    `);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/users/list', auth(), async (req, res) => {
  try {
    const result = await query(
      "SELECT id, name, role FROM users WHERE status = 'active' ORDER BY name"
    );
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/users', auth(['admin']), async (req, res) => {
  try {
    const { name, email, password, role = 'sales', status = 'active', phone, city, joined_date } = req.body;
    if (!name || !email) return res.status(400).json({ error: 'Name and email are required' });
    if (!['sales', 'manager', 'admin', 'ops', 'hr', 'tech_support'].includes(role)) return res.status(400).json({ error: 'Invalid role' });
    if (!['active', 'pending', 'rejected', 'on_leave', 'inactive'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
    const joined = normalizeJoinedDate(joined_date);
    if (!joined.ok) return res.status(400).json({ error: 'Invalid joined date' });
    const existing = await query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [email]);
    if (existing.rows.length) return res.status(409).json({ error: 'Email already registered' });
    const hash = await bcrypt.hash(password || 'neoskills@123', 10);
    const result = await query(
      `INSERT INTO users (name, email, password, role, status, phone, city, joined_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, name, email, role, status, to_char(joined_date, 'YYYY-MM-DD') AS joined_date`,
      [name, email, hash, role, status, phone || null, city || null, joined.value]
    );
    res.status(201).json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/users/:id', auth(['admin']), async (req, res) => {
  try {
    const { role, status, can_sell, joined_date } = req.body;
    if (role && !['sales', 'manager', 'admin', 'ops', 'hr', 'tech_support'].includes(role))
      return res.status(400).json({ error: 'Invalid role' });
    if (status && !['active', 'pending', 'rejected', 'on_leave', 'inactive'].includes(status))
      return res.status(400).json({ error: 'Invalid status' });
    let joined = null;
    if (joined_date !== undefined) {
      joined = normalizeJoinedDate(joined_date);
      if (!joined.ok) return res.status(400).json({ error: 'Invalid joined date' });
    }
    if (role && String(req.params.id) === String(req.user.id))
      return res.status(400).json({ error: 'You cannot change your own role' });
    const fields = [];
    const params = [];
    if (role) { fields.push(`role = $${params.length + 1}`); params.push(role); }
    if (status) { fields.push(`status = $${params.length + 1}`); params.push(status); }
    if (can_sell !== undefined) { fields.push(`can_sell = $${params.length + 1}`); params.push(!!can_sell); }
    if (joined_date !== undefined) { fields.push(`joined_date = $${params.length + 1}`); params.push(joined.value); }
    if (!fields.length) return res.status(400).json({ error: 'Nothing to update' });
    params.push(req.params.id);
    const result = await query(`UPDATE users SET ${fields.join(', ')} WHERE id = $${params.length} RETURNING id, name, email, role, status, can_sell, to_char(joined_date, 'YYYY-MM-DD') AS joined_date`, params);
    if (!result.rows.length) return res.status(404).json({ error: 'User not found' });
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/users/:id', auth(['admin']), async (req, res) => {
  try {
    if (String(req.params.id) === String(req.user.id))
      return res.status(400).json({ error: 'You cannot remove yourself' });

    const target = await query('SELECT id, name, role FROM users WHERE id = $1 AND removed_at IS NULL', [req.params.id]);
    if (!target.rows.length) return res.status(404).json({ error: 'Team member not found' });
    const member = target.rows[0];

    if (member.role === 'admin') {
      const admins = await query("SELECT COUNT(*)::int AS n FROM users WHERE role = 'admin' AND status = 'active' AND removed_at IS NULL");
      if (admins.rows[0].n <= 1) return res.status(400).json({ error: 'Cannot remove the last active admin' });
    }

    // Soft delete: keep every historical record linked to this user intact.
    const result = await query(
      `UPDATE users SET status = 'inactive', can_sell = false, removed_at = NOW()
       WHERE id = $1 AND removed_at IS NULL
       RETURNING id, name, email, status, removed_at`,
      [req.params.id]
    );
    removedUserIds.add(Number(req.params.id));
    res.json({ ok: true, user: result.rows[0] });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/users/:id/password', auth(['admin']), async (req, res) => {
  try {
    const { password } = req.body;
    if (!password || String(password).length < 6)
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    const hash = await bcrypt.hash(password, 10);
    const result = await query(
      'UPDATE users SET password = $1 WHERE id = $2 RETURNING id, name, email',
      [hash, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'User not found' });
    res.json({ ok: true, user: result.rows[0] });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/team/analytics', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const m = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : new Date().toISOString().slice(0, 7);
    const result = await query(`
      SELECT
        u.id, u.name, u.email, u.role, u.status, u.can_sell, u.created_at,
        (SELECT COUNT(*) FROM enrollments e WHERE e.sales_user_id = u.id) as enrollments,
        (SELECT COUNT(*) FROM enrollments e WHERE e.sales_user_id = u.id AND e.status IN ('active', 'waiting_approval')) as active_enrollments,
        (SELECT COALESCE(SUM(p.amount_paid), 0) FROM payments p WHERE p.sales_user_id = u.id AND p.status = 'approved') as collected,
        (SELECT COALESCE(SUM(
           GREATEST(e.total_amount - COALESCE((
             SELECT SUM(p2.amount_paid) FROM payments p2
             WHERE p2.enrollment_id = e.id AND p2.status = 'approved'
           ), 0), 0)
         ), 0)
         FROM enrollments e WHERE e.sales_user_id = u.id) as pending,
        (SELECT COUNT(*) FROM payments p WHERE p.sales_user_id = u.id AND p.status = 'pending_approval') as pending_approvals,
        (SELECT COALESCE(SUM(p.amount_paid), 0) FROM payments p WHERE p.sales_user_id = u.id AND p.status = 'approved'
          AND p.collection_month = $1) as month_collected,
        (SELECT COUNT(*) FROM enrollments e WHERE e.sales_user_id = u.id
          AND to_char(e.created_at, 'YYYY-MM') = $1) as month_enrollments,
        (SELECT COUNT(*) FROM enrollments e WHERE e.sales_user_id = u.id
          AND to_char(e.created_at, 'YYYY-MM') = $1
          AND e.status = 'completed') as month_completed
      FROM users u
      WHERE (u.role = 'sales' OR u.role = 'manager' OR u.can_sell = true)
      ORDER BY collected DESC, enrollments DESC
    `, [m]);
    const users = result.rows.map((u) => ({
      ...u,
      collected: Number(u.collected) || 0,
      pending: Number(u.pending) || 0,
      enrollments: Number(u.enrollments) || 0,
      active_enrollments: Number(u.active_enrollments) || 0,
      month_collected: Number(u.month_collected) || 0,
      avg_deal_size: Number(u.collected) && Number(u.enrollments) ? Math.round(Number(u.collected) / Number(u.enrollments)) : 0,
    }));
    const totals = users.reduce((acc, u) => ({
      collected: acc.collected + u.collected,
      pending: acc.pending + u.pending,
      enrollments: acc.enrollments + u.enrollments,
      pending_approvals: acc.pending_approvals + Number(u.pending_approvals) || 0,
      month_collected: acc.month_collected + u.month_collected,
      active: acc.active + (u.status === 'active' ? 1 : 0),
      on_leave: acc.on_leave + (u.status === 'on_leave' ? 1 : 0),
    }), { collected: 0, pending: 0, enrollments: 0, pending_approvals: 0, month_collected: 0, active: 0, on_leave: 0 });
    res.json({ users, totals });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/users/:id/profile', auth(), async (req, res) => {
  try {
    const userResult = await query('SELECT id, name, email, role FROM users WHERE id = $1', [req.params.id]);
    if (!userResult.rows.length) return res.status(404).json({ error: 'User not found' });

    const stats = await query(`
      SELECT
        (SELECT COALESCE(SUM(e.total_amount), 0) FROM enrollments e WHERE e.sales_user_id = u.id) as total_business,
        (SELECT COALESCE(SUM(p.amount_paid), 0) FROM payments p WHERE p.sales_user_id = u.id AND p.status = 'approved') as collected,
        (SELECT COALESCE(SUM(
           GREATEST(e.total_amount - COALESCE((
             SELECT SUM(p2.amount_paid) FROM payments p2
             WHERE p2.enrollment_id = e.id AND p2.status = 'approved'
           ), 0), 0)
         ), 0)
         FROM enrollments e WHERE e.sales_user_id = u.id) as pending,
        (SELECT COUNT(*) FROM enrollments e WHERE e.sales_user_id = u.id) as enrollments,
        (SELECT COUNT(*) FROM payments p WHERE p.sales_user_id = u.id AND p.status = 'pending_approval') as pending_approvals
      FROM users u
      WHERE u.id = $1
    `, [req.params.id]);

    res.json({ ...userResult.rows[0], ...stats.rows[0] });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/users/:id/analytics', auth(), async (req, res) => {
  try {
    const userId = parseInt(req.params.id);
    const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : new Date().toISOString().slice(0, 7);

    const userResult = await query('SELECT id, name, email, role FROM users WHERE id = $1', [userId]);
    if (!userResult.rows.length) return res.status(404).json({ error: 'User not found' });

    const byCategory = await query(`
      SELECT
        e.category,
        COUNT(*) as enrollments,
        COALESCE(SUM(e.total_amount), 0) as total_amount,
        COALESCE(SUM(
          GREATEST(e.total_amount - COALESCE((
            SELECT SUM(p2.amount_paid) FROM payments p2
            WHERE p2.enrollment_id = e.id AND p2.status = 'approved'
          ), 0), 0)
        ), 0) as pending_amount
      FROM enrollments e
      WHERE e.sales_user_id = $1 AND to_char(e.created_at, 'YYYY-MM') = $2
      GROUP BY e.category
      ORDER BY enrollments DESC
    `, [userId, month]);

    const bySource = await query(`
      SELECT e.source, COUNT(*) as enrollments,
             COALESCE(SUM(e.total_amount), 0) as total_amount
      FROM enrollments e
      WHERE e.sales_user_id = $1 AND to_char(e.created_at, 'YYYY-MM') = $2 AND e.source IS NOT NULL AND e.source <> ''
      GROUP BY e.source
      ORDER BY enrollments DESC
    `, [userId, month]);

    const collectedByCategory = await query(`
      SELECT
        e.category,
        COUNT(p.id) as payments,
        COALESCE(SUM(p.amount_paid), 0) as collected
      FROM payments p
      JOIN enrollments e ON p.enrollment_id = e.id
      WHERE p.sales_user_id = $1 AND p.status = 'approved' AND p.collection_month = $2
      GROUP BY e.category
      ORDER BY collected DESC
    `, [userId, month]);

    const monthly = await query(`
      SELECT
        to_char(e.created_at, 'YYYY-MM') as month,
        COUNT(*) as enrollments,
        COALESCE(SUM(e.total_amount), 0) as total_amount
      FROM enrollments e
      WHERE e.sales_user_id = $1
      GROUP BY to_char(e.created_at, 'YYYY-MM')
      ORDER BY month DESC
      LIMIT 12
    `, [userId]);

    const summary = await query(`
      SELECT
        (SELECT COUNT(*) FROM enrollments e WHERE e.sales_user_id = $1 AND to_char(e.created_at, 'YYYY-MM') = $2) as month_enrollments,
        (SELECT COALESCE(SUM(e.total_amount), 0) FROM enrollments e WHERE e.sales_user_id = $1 AND to_char(e.created_at, 'YYYY-MM') = $2) as month_business,
        (SELECT COALESCE(SUM(p.amount_paid), 0) FROM payments p WHERE p.sales_user_id = $1 AND p.status = 'approved' AND p.collection_month = $2) as month_collected,
        (SELECT COUNT(*) FROM payments p WHERE p.sales_user_id = $1 AND p.status = 'pending_approval' AND p.collection_month = $2) as month_pending_approvals
    `, [userId, month]);

    res.json({
      user: userResult.rows[0],
      month,
      byCategory: byCategory.rows,
      bySource: bySource.rows,
      collectedByCategory: collectedByCategory.rows,
      monthly: monthly.rows,
      ...summary.rows[0],
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/students', auth(), async (req, res) => {
  try {
    const { search } = req.query;
    let sql = 'SELECT * FROM students ORDER BY created_at DESC';
    let params = [];
    if (search) {
      sql = 'SELECT * FROM students WHERE name ILIKE $1 OR email ILIKE $1 OR phone ILIKE $1 ORDER BY created_at DESC';
      params = [`%${search}%`];
    }
    const result = await query(sql, params);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/students', auth(), async (req, res) => {
  try {
    const { name, email, phone, city } = req.body;
    if (!name) return res.status(400).json({ error: 'Name is required' });

    const existing = await findStudentByContact(null, { phone, email });
    if (existing) {
      // Keep contact details fresh but don't create duplicate student records.
      const upd = await query(
        `UPDATE students
         SET name = COALESCE(NULLIF($1,''), name),
             email = COALESCE(NULLIF($2,''), email),
             phone = COALESCE(NULLIF($3,''), phone),
             city = COALESCE(NULLIF($4,''), city)
         WHERE id = $5 RETURNING *`,
        [String(name || '').trim(), String(email || '').trim(), String(phone || '').trim(), String(city || '').trim(), existing.id]
      );
      return res.json(upd.rows[0] || existing);
    }

    const result = await query(
      'INSERT INTO students (name, email, phone, city) VALUES ($1, $2, $3, $4) RETURNING *',
      [String(name).trim(), String(email || '').trim() || null, String(phone || '').trim() || null, city || null]
    );
    res.status(201).json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Refund is a boolean flag on enrollments and tax invoices. Marking it refunds
// the payment in full: net collected drops to 0, the fee shows as outstanding,
// and every linked GST tax invoice carries a visible REFUNDED status/note.
async function setEnrollmentRefund(enrollmentId, refunded) {
  return withTransaction(async (client) => {
    const enRes = await client.query('SELECT * FROM enrollments WHERE id = $1 FOR UPDATE', [enrollmentId]);
    if (!enRes.rows.length) return null;
    const en = enRes.rows[0];
    const updated = await client.query(
      'UPDATE enrollments SET is_refunded = $1 WHERE id = $2 RETURNING *',
      [!!refunded, enrollmentId]
    );
    if (refunded) {
      await client.query(
        `UPDATE gst_invoices SET is_refunded = true, status = 'refunded',
           status_before_refund = COALESCE(status_before_refund, status)
         WHERE enrollment_id = $1 AND doc_type = 'invoice'`,
        [enrollmentId]
      );
    } else {
      await client.query(
        `UPDATE gst_invoices SET is_refunded = false,
           status = COALESCE(status_before_refund,
             CASE WHEN COALESCE((SELECT SUM(p.amount_paid) FROM payments p
                                 WHERE p.enrollment_id = $1 AND p.status = 'approved'), 0) >= $2
                  THEN 'paid' ELSE 'unpaid' END),
           status_before_refund = NULL
         WHERE enrollment_id = $1 AND doc_type = 'invoice'`,
        [enrollmentId, en.total_amount]
      );
    }
    return updated.rows[0];
  });
}

async function syncEnrollmentRefundFromInvoices(client, enrollmentId) {
  if (!enrollmentId) return;
  await client.query(
    `UPDATE enrollments SET is_refunded = EXISTS (
       SELECT 1 FROM gst_invoices
       WHERE enrollment_id = $1 AND doc_type = 'invoice' AND is_refunded = true
     ) WHERE id = $1`,
    [enrollmentId]
  );
}

async function setInvoiceRefund(invoiceId, refunded) {
  return withTransaction(async (client) => {
    const invRes = await client.query('SELECT * FROM gst_invoices WHERE id = $1 FOR UPDATE', [invoiceId]);
    if (!invRes.rows.length) return null;
    const inv = invRes.rows[0];
    if (normalizeGstDocType(inv.doc_type) !== 'invoice') {
      const err = new Error('Only tax invoices can be marked as refunded');
      err.status = 400;
      throw err;
    }
    const updated = refunded
      ? await client.query(
          `UPDATE gst_invoices SET is_refunded = true, status = 'refunded',
             status_before_refund = COALESCE(status_before_refund, status)
           WHERE id = $1 RETURNING *`, [invoiceId])
      : await client.query(
          `UPDATE gst_invoices SET is_refunded = false,
             status = COALESCE(status_before_refund, 'unpaid'), status_before_refund = NULL
           WHERE id = $1 RETURNING *`, [invoiceId]);
    await syncEnrollmentRefundFromInvoices(client, inv.enrollment_id);
    return updated.rows[0];
  });
}

app.post('/api/enrollments', auth(), async (req, res) => {
  try {
    const { student_id, course_name, deal_type, category, training_fee, exam_fee, total_amount, source, batch_name, support_included, telecrm_link, is_advance } = req.body;
    if (!student_id || !course_name || !total_amount)
      return res.status(400).json({ error: 'student_id, course_name, total_amount required' });
    if (!telecrm_link || !String(telecrm_link).trim())
      return res.status(400).json({ error: 'TeleCRM link is required' });
    const result = await query(
      `INSERT INTO enrollments (student_id, sales_user_id, course_name, deal_type, category, training_fee, exam_fee, total_amount, support_included, source, batch_name, telecrm_link, is_advance)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *`,
      [student_id, req.user.id, course_name, deal_type || 'bundle', category, training_fee || 0, exam_fee || 0, total_amount, !!support_included, source, batch_name, telecrm_link || null, !!is_advance]
    );
    res.status(201).json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/enrollments/combined', auth(), async (req, res) => {
  try {
    const { student_name, student_email, student_phone, course_name, category, deal_type,
            training_fee, exam_fee, total_amount, training_month, support_included, source, batch_name, telecrm_link, is_advance,
            amount_paid, payment_mode, payment_date, bank_account_id, transaction_id } = req.body;

    if (!student_name || !course_name)
      return res.status(400).json({ error: 'student_name and course_name required' });
    if (!student_email || !String(student_email).trim())
      return res.status(400).json({ error: 'Email is required' });
    if (!telecrm_link || !String(telecrm_link).trim())
      return res.status(400).json({ error: 'TeleCRM link is required' });
    if (!amount_paid || parseFloat(amount_paid) <= 0)
      return res.status(400).json({ error: 'Enter payment received amount' });
    if (parseFloat(amount_paid) > parseFloat(total_amount))
      return res.status(400).json({ error: 'Received amount cannot exceed total fee' });

    const result = await withTransaction(async (client) => {
      let student = await findStudentByContact(client, { phone: student_phone, email: student_email });
      if (student) {
        const updated = await client.query(
          `UPDATE students
           SET name = COALESCE(NULLIF($1,''), name),
               email = COALESCE(NULLIF($2,''), email),
               phone = COALESCE(NULLIF($3,''), phone)
           WHERE id = $4 RETURNING *`,
          [String(student_name || '').trim(), String(student_email || '').trim(), String(student_phone || '').trim(), student.id]
        );
        student = updated.rows[0] || student;
      } else {
        const created = await client.query(
          'INSERT INTO students (name, email, phone) VALUES ($1, $2, $3) RETURNING *',
          [String(student_name).trim(), String(student_email || '').trim() || null, String(student_phone || '').trim() || null]
        );
        student = created.rows[0];
      }

      // Guard against accidental double-submit / repeated nomination for same candidate+course+amount today.
      const dup = await client.query(
        `SELECT id FROM enrollments
         WHERE student_id = $1 AND sales_user_id = $2
           AND LOWER(TRIM(course_name)) = LOWER(TRIM($3))
           AND ABS(total_amount::numeric - $4::numeric) < 0.01
           AND (created_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date
         LIMIT 1`,
        [student.id, req.user.id, String(course_name || ''), parseFloat(total_amount) || 0]
      );
      if (dup.rows.length) {
        const err = new Error('This nomination already exists for this candidate (same course and amount added today). Please check before adding again.');
        err.statusCode = 409;
        throw err;
      }

      const enroll = await client.query(
        `INSERT INTO enrollments (student_id, sales_user_id, course_name, deal_type, category, training_fee, exam_fee, total_amount, support_included, source, batch_name, telecrm_link, training_month, is_advance)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING *`,
        [student.id, req.user.id, String(course_name).trim(), deal_type || 'bundle', category, training_fee || 0, exam_fee || 0, total_amount, !!support_included, source, batch_name, telecrm_link || null, training_month || null, !!is_advance]
      );
      const enrollment = enroll.rows[0];

      const paid = parseFloat(amount_paid);
      const prior = await client.query(
        `SELECT COALESCE(SUM(amount_paid), 0) as paid_so_far FROM payments
         WHERE enrollment_id = $1 AND status IN ('pending_approval', 'approved')`,
        [enrollment.id]
      );
      const paidSoFar = parseFloat(prior.rows[0].paid_so_far);
      const pending = Math.max(0, parseFloat(total_amount) - (paidSoFar + paid));

      const payStatus = req.user.role === 'admin' ? 'approved' : 'pending_approval';
      const cm = /^\d{4}-\d{2}/.test(String(payment_date || ''))
        ? String(payment_date).slice(0, 7)
        : istMonthStr();
      const pay = await client.query(
        `INSERT INTO payments (enrollment_id, student_id, sales_user_id, amount_paid, pending_amount, payment_mode, bank_account_id, transaction_id, status, collection_month, approved_by, approved_at, payment_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *`,
        [enrollment.id, student.id, req.user.id, paid, pending, payment_mode, bank_account_id || null, transaction_id || null, payStatus, cm, req.user.role === 'admin' ? req.user.id : null, payStatus === 'approved' ? new Date() : null, payment_date || null]
      );

      const enrollStatus = payStatus === 'approved' ? (pending <= 0 ? 'completed' : 'active') : 'waiting_approval';
      await client.query("UPDATE enrollments SET status = $1 WHERE id = $2", [enrollStatus, enrollment.id]);
      enrollment.status = enrollStatus;

      return { student, enrollment, payment: pay.rows[0] };
    });

    res.status(201).json(result);
  } catch (e) {
    res.status(e.statusCode || 500).json({ error: e.message });
  }
});

app.get('/api/enrollments', auth(), async (req, res) => {
  try {
    const role = req.user.role;
    let sql = `
      SELECT e.*, s.name as student_name, s.email as student_email, s.phone as student_phone, u.name as salesperson_name,
        CASE WHEN e.is_refunded THEN 0 ELSE COALESCE((
          SELECT SUM(p.amount_paid) FROM payments p
          WHERE p.enrollment_id = e.id AND p.status = 'approved'
        ), 0) END as paid_amount,
        CASE WHEN e.is_refunded THEN e.total_amount ELSE GREATEST(e.total_amount - COALESCE((
          SELECT SUM(p.amount_paid) FROM payments p
          WHERE p.enrollment_id = e.id AND p.status = 'approved'
        ), 0), 0) END as pending_amount,
        CASE WHEN e.is_refunded THEN COALESCE((
          SELECT SUM(p.amount_paid) FROM payments p
          WHERE p.enrollment_id = e.id AND p.status = 'approved'
        ), 0) ELSE 0 END as refunded_amount,
        lp.id as last_payment_id,
        lp.bank_account_id as bank_account_id,
        lp.bank_account_name as bank_account_name
      FROM enrollments e
      JOIN students s ON e.student_id = s.id
      JOIN users u ON e.sales_user_id = u.id
      LEFT JOIN LATERAL (
        SELECT p.id, p.bank_account_id, ba.account_name as bank_account_name
        FROM payments p
        LEFT JOIN bank_accounts ba ON p.bank_account_id = ba.id
        WHERE p.enrollment_id = e.id
        ORDER BY p.created_at DESC
        LIMIT 1
      ) lp ON true
    `;
    let params = [];
    const conditions = [];
    const isSeller = role === 'sales' || (role === 'hr' && req.user.can_sell);

    if (isSeller) {
      conditions.push(`e.sales_user_id = $${params.length + 1}`);
      params.push(req.user.id);
    } else if (role === 'ops' || role === 'tech_support') {
      conditions.push(`e.sales_user_id NOT IN (SELECT id FROM users WHERE role = 'admin')`);
    }

    if (req.query.status) {
      conditions.push(`e.status = $${params.length + 1}`);
      params.push(req.query.status);
    }

    if (req.query.sales_user_id) {
      conditions.push(`e.sales_user_id = $${params.length + 1}`);
      params.push(parseInt(req.query.sales_user_id));
    }

    if (req.query.month && /^\d{4}-\d{2}$/.test(req.query.month)) {
      conditions.push(`to_char(e.created_at, 'YYYY-MM') = $${params.length + 1}`);
      params.push(req.query.month);
    }

    if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ');
    sql += ' ORDER BY e.created_at DESC';

    const result = await query(sql, params);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/enrollments/:id', auth(), async (req, res) => {
  try {
    const result = await query(
      `SELECT e.*, s.name as student_name, s.email as student_email, s.phone as student_phone, u.name as salesperson_name,
         CASE WHEN e.is_refunded THEN 0 ELSE COALESCE((
           SELECT SUM(p.amount_paid) FROM payments p
           WHERE p.enrollment_id = e.id AND p.status = 'approved'
         ), 0) END as paid_amount,
         CASE WHEN e.is_refunded THEN e.total_amount ELSE GREATEST(e.total_amount - COALESCE((
           SELECT SUM(p.amount_paid) FROM payments p
           WHERE p.enrollment_id = e.id AND p.status = 'approved'
         ), 0), 0) END as pending_amount,
         CASE WHEN e.is_refunded THEN COALESCE((
           SELECT SUM(p.amount_paid) FROM payments p
           WHERE p.enrollment_id = e.id AND p.status = 'approved'
         ), 0) ELSE 0 END as refunded_amount
       FROM enrollments e
       JOIN students s ON e.student_id = s.id
       JOIN users u ON e.sales_user_id = u.id
       WHERE e.id = $1`,
      [req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const MODE_LABELS = {
  upi: 'UPI', card: 'Card', neft: 'NEFT/RTGS', cash: 'Cash',
  cheque: 'Cheque', bank_transfer: 'Bank Transfer',
};

app.get('/api/enrollments/:id/receipt', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const enrollResult = await query(
      `SELECT e.*, s.name as student_name, s.email as student_email, s.phone as student_phone, s.city as student_city, u.name as salesperson_name
       FROM enrollments e
       JOIN students s ON e.student_id = s.id
       JOIN users u ON e.sales_user_id = u.id
       WHERE e.id = $1`,
      [req.params.id]
    );
    if (!enrollResult.rows.length) return res.status(404).json({ error: 'Enrollment not found' });
    const e = enrollResult.rows[0];

    const paysResult = await query(
      `SELECT p.*, ba.account_name as bank_account_name
       FROM payments p
       LEFT JOIN bank_accounts ba ON p.bank_account_id = ba.id
       WHERE p.enrollment_id = $1
       ORDER BY p.created_at ASC`,
      [req.params.id]
    );

    const considered = paysResult.rows.filter((p) => p.status === 'approved');
    const grossPaid = considered.reduce((s, p) => s + parseFloat(p.amount_paid), 0);
    const isRefunded = !!e.is_refunded;
    const totalPaid = isRefunded ? 0 : grossPaid;
    const totalPending = isRefunded ? parseFloat(e.total_amount) : Math.max(0, parseFloat(e.total_amount) - totalPaid);
    const lastPayment = considered[considered.length - 1] || null;

    const receiptData = {
      is_refunded: isRefunded,
      refunded_amount: isRefunded ? grossPaid : 0,
      receipt_number: `NEO-${String(e.id).padStart(6, '0')}`,
      date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
      enrollment_id: e.id,
      batch_name: e.batch_name,
      course_name: e.course_name,
      category: e.category || e.deal_type,
      student_name: e.student_name,
      student_email: e.student_email,
      student_phone: e.student_phone,
      student_city: e.student_city,
      salesperson_name: e.salesperson_name,
      training_fee: e.training_fee,
      exam_fee: e.exam_fee,
      support_included: e.support_included,
      total_amount: e.total_amount,
      total_paid: totalPaid,
      total_pending: totalPending,
      amount_paid: lastPayment ? lastPayment.amount_paid : 0,
      payment_mode_label: lastPayment ? (MODE_LABELS[lastPayment.payment_mode] || lastPayment.payment_mode) : '—',
      payment_status: isRefunded ? 'Refunded' : totalPending > 0 ? 'Partially Paid' : 'Fully Paid',
      payments: paysResult.rows.map((p) => ({
        date: new Date(p.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
        mode_label: MODE_LABELS[p.payment_mode] || p.payment_mode,
        transaction_id: p.transaction_id,
        bank_account_name: p.bank_account_name,
        amount_paid: p.amount_paid,
        status_label: p.status === 'approved' ? 'Approved' : p.status === 'rejected' ? 'Rejected' : 'Pending Approval',
      })),
    };

    const pdf = await generateReceipt(receiptData);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="NeoSkills-Receipt-${e.id}.pdf"`);
    res.send(pdf);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/enrollments/:id', auth(), async (req, res) => {
  try {
    const existing = await query('SELECT * FROM enrollments WHERE id = $1', [req.params.id]);
    if (!existing.rows.length) return res.status(404).json({ error: 'Enrollment not found' });

    const enroll = existing.rows[0];
    const isManager = req.user.role === 'manager' || req.user.role === 'admin' || req.user.role === 'ops';
    if (!isManager && enroll.sales_user_id !== req.user.id)
      return res.status(403).json({ error: 'You can only edit your own enrollments' });

    const { student_id, course_name, deal_type, category, training_fee, exam_fee, total_amount, training_month, support_included, source, batch_name, telecrm_link, sales_user_id, is_advance } = req.body;

    // POC reassignment (full enrollment shift) is restricted to admins
    let salesUserId = enroll.sales_user_id;
    if (req.user.role === 'admin' && sales_user_id !== undefined && sales_user_id !== '' && parseInt(sales_user_id, 10) !== enroll.sales_user_id) {
      const target = await query('SELECT id FROM users WHERE id = $1', [parseInt(sales_user_id, 10)]);
      if (!target.rows.length) return res.status(400).json({ error: 'Selected POC not found' });
      salesUserId = target.rows[0].id;
    }

    const newTotal = total_amount !== undefined
      ? parseFloat(total_amount)
      : (parseFloat(training_fee) || 0) + (parseFloat(exam_fee) || 0);

    const updateEnroll = await query(
      `UPDATE enrollments SET
         course_name = $1, deal_type = $2, category = $3,
         training_fee = $4, exam_fee = $5, total_amount = $6,
         support_included = $7, source = $8, batch_name = $9, telecrm_link = $10, training_month = $11, sales_user_id = $12, is_advance = $13
       WHERE id = $14 RETURNING *`,
      [
        course_name || enroll.course_name,
        deal_type || enroll.deal_type,
        category !== undefined ? category : enroll.category,
        training_fee !== undefined ? parseFloat(training_fee) : enroll.training_fee,
        exam_fee !== undefined ? parseFloat(exam_fee) : enroll.exam_fee,
        newTotal,
        support_included !== undefined ? !!support_included : enroll.support_included,
        source !== undefined ? source : enroll.source,
        batch_name !== undefined ? batch_name : enroll.batch_name,
        telecrm_link !== undefined ? telecrm_link : enroll.telecrm_link,
        training_month !== undefined ? training_month : enroll.training_month,
        salesUserId,
        is_advance !== undefined ? !!is_advance : enroll.is_advance,
        req.params.id,
      ]
    );

    // Move every payment on this enrollment too, so nothing stays with the old POC
    if (salesUserId !== enroll.sales_user_id) {
      await query('UPDATE payments SET sales_user_id = $1 WHERE enrollment_id = $2', [salesUserId, req.params.id]);
    }

    let studentResult = null;
    if (student_id) {
      studentResult = await query(
        `UPDATE students SET name = COALESCE($1, name), email = COALESCE($2, email), phone = COALESCE($3, phone) WHERE id = $4 RETURNING *`,
        [req.body.student_name || null, req.body.student_email || null, req.body.student_phone || null, student_id]
      );
    }

    res.json({ ...updateEnroll.rows[0], student: studentResult?.rows[0] });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/enrollments/:id/refund', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const refunded = req.body?.refunded !== undefined ? !!req.body.refunded : true;
    const updated = await setEnrollmentRefund(req.params.id, refunded);
    if (!updated) return res.status(404).json({ error: 'Enrollment not found' });
    res.json(updated);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

app.delete('/api/enrollments/:id', auth(['admin', 'manager']), async (req, res) => {
  try {
    const { reason } = req.body;
    if (!reason || !reason.trim())
      return res.status(400).json({ error: 'Reason is required to delete an enrollment' });

    const enroll = await query(
      `SELECT e.id, e.course_name, e.total_amount, e.sales_user_id,
              s.name as student_name, u.name as salesperson_name
       FROM enrollments e
       JOIN students s ON e.student_id = s.id
       JOIN users u ON e.sales_user_id = u.id
       WHERE e.id = $1`,
      [req.params.id]
    );
    if (!enroll.rows.length) return res.status(404).json({ error: 'Enrollment not found' });
    const e = enroll.rows[0];

    const message = `${e.student_name} — ${e.course_name} (₹${Number(e.total_amount).toLocaleString()}). Deleted by ${req.user.name}. Reason: ${reason.trim()}`;

    await withTransaction(async (client) => {
      await client.query('DELETE FROM payments WHERE enrollment_id = $1', [e.id]);
      await client.query('DELETE FROM receipts WHERE enrollment_id = $1', [e.id]);
      await client.query('DELETE FROM gst_invoices WHERE enrollment_id = $1', [e.id]);
      await client.query('DELETE FROM enrollments WHERE id = $1', [e.id]);
      const notifRes = await client.query(
        `INSERT INTO notifications (user_id, type, title, message) VALUES ($1, 'enrollment_deleted', 'Enrollment Deleted', $2) RETURNING id`,
        [e.sales_user_id, message]
      );
      sendPushNotification(e.sales_user_id, 'Enrollment Deleted', message, notifRes.rows[0].id);
    });

    res.json({ message: 'Enrollment deleted' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/enrollments/:id/request-deletion', auth(), async (req, res) => {
  try {
    const { reason } = req.body;
    if (!reason || !reason.trim())
      return res.status(400).json({ error: 'Reason is required' });
    const existing = await query(
      `SELECT e.id, e.course_name, e.total_amount, e.sales_user_id, s.name as student_name
       FROM enrollments e JOIN students s ON e.student_id = s.id WHERE e.id = $1`,
      [req.params.id]
    );
    if (!existing.rows.length) return res.status(404).json({ error: 'Enrollment not found' });
    const e = existing.rows[0];
    if (req.user.role === 'sales' && e.sales_user_id !== req.user.id)
      return res.status(403).json({ error: 'You can only request deletion of your own enrollments' });
    const dup = await query(
      `SELECT id FROM enrollment_deletion_requests WHERE enrollment_id = $1 AND status = 'pending'`,
      [req.params.id]
    );
    if (dup.rows.length) return res.status(400).json({ error: 'A pending deletion request already exists for this enrollment' });
    const result = await query(
      `INSERT INTO enrollment_deletion_requests (enrollment_id, requested_by, reason)
       VALUES ($1, $2, $3) RETURNING *`,
      [req.params.id, req.user.id, reason.trim()]
    );
    const managers = await query(`SELECT id FROM users WHERE role IN ('admin', 'manager') AND status = 'active'`);
    for (const m of managers.rows) {
      const notifRes = await query(
        `INSERT INTO notifications (user_id, type, title, message)
         VALUES ($1, 'deletion_request', 'Enrollment Deletion Request',
                 $2) RETURNING id`,
        [m.id, `${req.user.name} requested deletion of ${e.student_name} — ${e.course_name} (₹${Number(e.total_amount).toLocaleString()}). Reason: ${reason.trim()}`]
      );
      sendPushNotification(m.id, 'Enrollment Deletion Request', `${req.user.name} requested deletion of ${e.student_name} — ${e.course_name}`, notifRes.rows[0].id);
    }
    res.status(201).json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/deletion-requests', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const status = req.query.status || 'pending';
    const result = await query(
      `SELECT dr.*, e.course_name, e.total_amount, e.status as enrollment_status,
              s.name as student_name, u.name as requested_by_name
       FROM enrollment_deletion_requests dr
       JOIN enrollments e ON e.id = dr.enrollment_id
       JOIN students s ON s.id = e.student_id
       JOIN users u ON u.id = dr.requested_by
       WHERE dr.status = $1
       ORDER BY dr.created_at DESC`,
      [status]
    );
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/deletion-requests/:id/approve', auth(['admin', 'manager']), async (req, res) => {
  try {
    const { review_note } = req.body;
    const reqResult = await query(
      `SELECT dr.*, e.course_name, e.total_amount, e.sales_user_id, s.name as student_name
       FROM enrollment_deletion_requests dr
       JOIN enrollments e ON e.id = dr.enrollment_id
       JOIN students s ON s.id = e.student_id
       WHERE dr.id = $1 AND dr.status = 'pending'`,
      [req.params.id]
    );
    if (!reqResult.rows.length) return res.status(404).json({ error: 'Pending request not found' });
    const dr = reqResult.rows[0];
    await withTransaction(async (client) => {
      await client.query('DELETE FROM payments WHERE enrollment_id = $1', [dr.enrollment_id]);
      await client.query('DELETE FROM receipts WHERE enrollment_id = $1', [dr.enrollment_id]);
      await client.query('DELETE FROM gst_invoices WHERE enrollment_id = $1', [dr.enrollment_id]);
      await client.query('DELETE FROM batch_members WHERE enrollment_id = $1', [dr.enrollment_id]);
      await client.query('DELETE FROM enrollments WHERE id = $1', [dr.enrollment_id]);
      await client.query(
        `UPDATE enrollment_deletion_requests SET status = 'approved', reviewed_by = $1, reviewed_at = NOW(), review_note = $2 WHERE id = $3`,
        [req.user.id, review_note || null, dr.id]
      );
    });
    const notifRes = await query(
      `INSERT INTO notifications (user_id, type, title, message)
       VALUES ($1, 'deletion_approved', 'Deletion Request Approved',
               $2) RETURNING id`,
      [dr.requested_by, `Your deletion request for ${dr.student_name} — ${dr.course_name} (₹${Number(dr.total_amount).toLocaleString()}) has been approved by ${req.user.name}.`]
    );
    sendPushNotification(dr.requested_by, 'Deletion Request Approved', `Your deletion request for ${dr.student_name} has been approved.`, notifRes.rows[0].id);
    res.json({ message: 'Enrollment deleted' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/deletion-requests/:id/reject', auth(['admin', 'manager']), async (req, res) => {
  try {
    const { review_note } = req.body;
    const reqResult = await query(
      `SELECT dr.*, e.course_name, e.total_amount, e.sales_user_id, s.name as student_name
       FROM enrollment_deletion_requests dr
       JOIN enrollments e ON e.id = dr.enrollment_id
       JOIN students s ON s.id = e.student_id
       WHERE dr.id = $1 AND dr.status = 'pending'`,
      [req.params.id]
    );
    if (!reqResult.rows.length) return res.status(404).json({ error: 'Pending request not found' });
    const dr = reqResult.rows[0];
    await query(
      `UPDATE enrollment_deletion_requests SET status = 'rejected', reviewed_by = $1, reviewed_at = NOW(), review_note = $2 WHERE id = $3`,
      [req.user.id, review_note || null, dr.id]
    );
    const notifRes = await query(
      `INSERT INTO notifications (user_id, type, title, message)
       VALUES ($1, 'deletion_rejected', 'Deletion Request Rejected',
               $2) RETURNING id`,
      [dr.requested_by, `Your deletion request for ${dr.student_name} — ${dr.course_name} (₹${Number(dr.total_amount).toLocaleString()}) has been rejected by ${req.user.name}.${review_note ? ' Note: ' + review_note : ''}`]
    );
    sendPushNotification(dr.requested_by, 'Deletion Request Rejected', `Your deletion request for ${dr.student_name} has been rejected.`, notifRes.rows[0].id);
    res.json({ message: 'Request rejected' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/tasks', auth(), async (req, res) => {
  try {
    const { title, description, assignee_id, priority, due_date, status } = req.body;
    if (!title || !title.trim()) return res.status(400).json({ error: 'Title is required' });
    const isSelfScoped = ['sales', 'ops', 'tech_support'].includes(req.user.role);
    let finalAssignee = isSelfScoped ? (assignee_id ? parseInt(assignee_id) : req.user.id) : (assignee_id || null);
    const assignedToOther = finalAssignee && finalAssignee !== req.user.id;
    const initialStatus = TASK_STATUSES.includes(status) ? status : 'todo';
    const result = await query(
      `INSERT INTO tasks (title, description, status, priority, assignee_id, created_by, due_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [title.trim(), description || null, initialStatus, priority || 'medium', finalAssignee, req.user.id, due_date || null]
    );
    if (finalAssignee && finalAssignee !== req.user.id) {
      const assignee = await query('SELECT name FROM users WHERE id = $1', [finalAssignee]);
      if (assignee.rows.length) {
        const notifResult = await query(
          `INSERT INTO notifications (user_id, type, title, message)
           VALUES ($1, 'task_assigned', 'New Task Assigned', $2) RETURNING id`,
          [finalAssignee, `${req.user.name} assigned you a task: ${title.trim()}`]
        );
        sendPushNotification(finalAssignee, 'New Task Assigned', `${req.user.name} assigned you: ${title.trim()}`, notifResult.rows[0].id);
      }
    }
    await query(
      'INSERT INTO task_activities (task_id, user_id, action, details) VALUES ($1, $2, $3, $4)',
      [result.rows[0].id, req.user.id, 'created', `Created task "${title.trim()}"`]
    );
    res.status(201).json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/tasks', auth(), async (req, res) => {
  try {
    const role = req.user.role;
    let sql = `
      SELECT t.*, u.name AS assignee_name, c.name AS created_by_name,
        COALESCE(
          (SELECT json_agg(json_build_object('id', tl.id, 'name', tl.name, 'color', tl.color))
           FROM task_task_labels ttl JOIN task_labels tl ON tl.id = ttl.label_id
           WHERE ttl.task_id = t.id), '[]'
        ) AS labels
      FROM tasks t
      LEFT JOIN users u ON u.id = t.assignee_id
      LEFT JOIN users c ON c.id = t.created_by
    `;
    const params = [];
    if (role === 'sales') {
      sql += ' WHERE (t.assignee_id = $1 OR t.created_by = $1)';
      params.push(req.user.id);
    }
    sql += ' ORDER BY t.created_at DESC';
    const result = await query(sql, params);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/tasks/:id', auth(), async (req, res) => {
  try {
    const existing = await query('SELECT * FROM tasks WHERE id = $1', [req.params.id]);
    if (!existing.rows.length) return res.status(404).json({ error: 'Task not found' });
    const task = existing.rows[0];
    const isManager = req.user.role === 'admin' || req.user.role === 'manager';
    if (!isManager && task.created_by !== req.user.id && task.assignee_id !== req.user.id)
      return res.status(403).json({ error: 'Not authorized to edit this task' });
    const { title, description, assignee_id, priority, due_date } = req.body;
    const newAssignee = assignee_id ? parseInt(assignee_id) : (assignee_id === null || assignee_id === '' ? null : task.assignee_id);
    const assigneeChanged = newAssignee !== task.assignee_id;
    const reassignedToOther = assigneeChanged && newAssignee && newAssignee !== req.user.id;
    let newStatus = task.status;
    const result = await query(
      `UPDATE tasks SET
         title = COALESCE($1, title),
         description = COALESCE($2, description),
         assignee_id = $3,
         status = $4,
         priority = COALESCE($5, priority),
         due_date = $6,
         updated_at = NOW()
       WHERE id = $7 RETURNING *`,
      [title || null, description !== undefined ? description : null, newAssignee, newStatus, priority || null, due_date || null, req.params.id]
    );
    if (assigneeChanged && newAssignee && newAssignee !== req.user.id) {
      const assignee = await query('SELECT name FROM users WHERE id = $1', [newAssignee]);
      if (assignee.rows.length) {
        const notifResult = await query(
          `INSERT INTO notifications (user_id, type, title, message)
           VALUES ($1, 'task_assigned', 'Task Assigned', $2) RETURNING id`,
          [newAssignee, `${req.user.name} assigned you a task: ${result.rows[0].title}`]
        );
        sendPushNotification(newAssignee, 'Task Assigned', `${req.user.name} assigned you: ${result.rows[0].title}`, notifResult.rows[0].id);
      }
    }
    await query(
      'INSERT INTO task_activities (task_id, user_id, action, details) VALUES ($1, $2, $3, $4)',
      [req.params.id, req.user.id, 'edited', `Updated task "${result.rows[0].title}"`]
    );
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/tasks/:id/status', auth(), async (req, res) => {
  try {
    const { status } = req.body;
    const valid = TASK_STATUSES;
    if (!valid.includes(status)) return res.status(400).json({ error: 'Invalid status' });
    const existing = await query('SELECT * FROM tasks WHERE id = $1', [req.params.id]);
    if (!existing.rows.length) return res.status(404).json({ error: 'Task not found' });
    const task = existing.rows[0];
    const result = await query(
      'UPDATE tasks SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [status, req.params.id]
    );
    if (status === 'done' && task.assignee_id && task.assignee_id !== req.user.id) {
      const notifRes = await query(
        `INSERT INTO notifications (user_id, type, title, message)
         VALUES ($1, 'task_completed', 'Task Completed', $2) RETURNING id`,
        [task.assignee_id, `"${task.title}" has been marked as done by ${req.user.name}.`]
      );
      sendPushNotification(task.assignee_id, 'Task Completed', `"${task.title}" marked as done.`, notifRes.rows[0].id);
    }
    const statusLabels = TASK_STATUS_LABELS;
    await query(
      'INSERT INTO task_activities (task_id, user_id, action, details) VALUES ($1, $2, $3, $4)',
      [req.params.id, req.user.id, 'moved', `Moved from "${statusLabels[task.status]}" to "${statusLabels[status]}"`]
    );
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/tasks/:id', auth(), async (req, res) => {
   try {
     const existing = await query('SELECT * FROM tasks WHERE id = $1', [req.params.id]);
     if (!existing.rows.length) return res.status(404).json({ error: 'Task not found' });
     await query('DELETE FROM tasks WHERE id = $1', [req.params.id]);
     res.json({ message: 'Task deleted' });
   } catch (e) {
     res.status(500).json({ error: e.message });
   }
 });

// Daily "Office or Work From Home?" check-in shown after login.
const istDateStr = () => new Date(Date.now()).toLocaleString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 10);

app.get('/api/work-mode/today', auth(), async (req, res) => {
  try {
    const result = await query(
      'SELECT mode, date FROM work_modes WHERE user_id = $1 AND date = $2',
      [req.user.id, istDateStr()]
    );
    res.json({ mode: result.rows[0]?.mode || null, date: istDateStr() });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/work-mode', auth(), async (req, res) => {
  try {
    const { mode } = req.body;
    if (!['office', 'wfh'].includes(mode)) return res.status(400).json({ error: 'Mode must be office or wfh' });
    const result = await query(
      `INSERT INTO work_modes (user_id, date, mode) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, date) DO UPDATE SET mode = EXCLUDED.mode, created_at = NOW()
       RETURNING *`,
      [req.user.id, istDateStr(), mode]
    );
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/task-labels', auth(), async (req, res) => {
  try {
    const result = await query('SELECT * FROM task_labels ORDER BY name');
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/task-labels', auth(['admin', 'manager']), async (req, res) => {
  try {
    const { name, color } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ error: 'Label name is required' });
    const result = await query(
      'INSERT INTO task_labels (name, color) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING RETURNING *',
      [name.trim(), color || '#6366f1']
    );
    res.status(201).json(result.rows[0] || { name: name.trim(), color: color || '#6366f1' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/tasks/:id/labels', auth(), async (req, res) => {
  try {
    const { label_ids } = req.body;
    if (!Array.isArray(label_ids)) return res.status(400).json({ error: 'label_ids must be an array' });
    await withTransaction(async (client) => {
      await client.query('DELETE FROM task_task_labels WHERE task_id = $1', [req.params.id]);
      for (const lid of label_ids) {
        await client.query(
          'INSERT INTO task_task_labels (task_id, label_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [req.params.id, lid]
        );
      }
    });
    res.json({ message: 'Labels updated' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/tasks/:id/comments', auth(), async (req, res) => {
  try {
    const result = await query(
      `SELECT tc.*, u.name AS user_name
       FROM task_comments tc JOIN users u ON u.id = tc.user_id
       WHERE tc.task_id = $1 ORDER BY tc.created_at ASC`,
      [req.params.id]
    );
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/tasks/:id/comments', auth(), async (req, res) => {
  try {
    const { body } = req.body;
    if (!body || !body.trim()) return res.status(400).json({ error: 'Comment is required' });
    const result = await query(
      'INSERT INTO task_comments (task_id, user_id, body) VALUES ($1, $2, $3) RETURNING *',
      [req.params.id, req.user.id, body.trim()]
    );
    const full = await query(
      `SELECT tc.*, u.name AS user_name FROM task_comments tc JOIN users u ON u.id = tc.user_id WHERE tc.id = $1`,
      [result.rows[0].id]
    );
    res.status(201).json(full.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/tasks/:id/activities', auth(), async (req, res) => {
  try {
    const result = await query(
      `SELECT ta.*, u.name AS user_name
       FROM task_activities ta JOIN users u ON u.id = ta.user_id
       WHERE ta.task_id = $1 ORDER BY ta.created_at DESC LIMIT 50`,
      [req.params.id]
    );
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/notifications', auth(), async (req, res) => {
  try {
    const result = await query(
      `SELECT id, type, title, message, is_read, created_at
       FROM notifications WHERE user_id = $1
       ORDER BY created_at DESC LIMIT 30`,
      [req.user.id]
    );
    const unread = result.rows.filter((n) => !n.is_read).length;
    res.json({ items: result.rows, unread });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/notifications/read', auth(), async (req, res) => {
  try {
    await query('UPDATE notifications SET is_read = true WHERE user_id = $1', [req.user.id]);
    res.json({ message: 'Marked as read' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/push/vapid-key', auth(), (req, res) => {
  res.json({ publicKey: VAPID_PUBLIC_KEY || '' });
});

app.post('/api/push/subscribe', auth(), async (req, res) => {
  try {
    const { endpoint, p256dh, auth: subAuth } = req.body;
    if (!endpoint) return res.status(400).json({ error: 'Endpoint required' });
    await query(
      `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = $1, p256dh = $3, auth = $4`,
      [req.user.id, endpoint, p256dh, subAuth]
    );
    res.json({ message: 'Subscribed' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/push/subscribe', auth(), async (req, res) => {
  try {
    const { endpoint } = req.body;
    if (endpoint) {
      await query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2', [endpoint, req.user.id]);
    } else {
      await query('DELETE FROM push_subscriptions WHERE user_id = $1', [req.user.id]);
    }
    res.json({ message: 'Unsubscribed' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

function adminOnly(req, res, next) {
  if (req.user.email !== 'contact@neoskills.co.in' && req.user.account_role !== 'tech_support') {
    return res.status(403).json({ error: 'Only admin can broadcast notifications' });
  }
  next();
}

app.post('/api/push/broadcast', auth(), adminOnly, async (req, res) => {
  try {
    const { title, body: msgBody, url } = req.body;
    if (!title || !title.trim()) return res.status(400).json({ error: 'Title is required' });
    if (!msgBody || !msgBody.trim()) return res.status(400).json({ error: 'Message body is required' });
    const subs = await query(`
      SELECT ps.endpoint, ps.p256dh, ps.auth, ps.user_id
      FROM push_subscriptions ps
      JOIN users u ON u.id = ps.user_id
      WHERE u.status = 'active'
    `);
    let sent = 0;
    let failed = 0;
    for (const sub of subs.rows) {
      try {
        await webPush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify({ title: title.trim(), body: msgBody.trim(), data: { url: url || '/' } })
        );
        sent++;
      } catch (err) {
        failed++;
        if (err.statusCode === 404 || err.statusCode === 410) {
          await query('DELETE FROM push_subscriptions WHERE endpoint = $1', [sub.endpoint]);
        }
      }
    }
    const uniqueUsers = [...new Set(subs.rows.map(s => s.user_id))].length;
    res.json({ message: `Broadcast sent`, sent, failed, totalSubscriptions: subs.rows.length, uniqueUsers });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const BATCH_STATS = `
  COALESCE(m.cnt, 0) AS student_count,
  COALESCE(m.total_fee, 0) AS total_fee,
  COALESCE(m.received, 0) AS received,
  COALESCE(m.pending_approval, 0) AS pending_approval
`;
const BATCH_STATS_JOIN = `
  LEFT JOIN (
    SELECT bm.batch_id,
      COUNT(*) AS cnt,
      SUM(e.total_amount) AS total_fee,
      COALESCE(SUM(p.amount_paid) FILTER (WHERE p.status = 'approved'), 0) AS received,
      COALESCE(SUM(p.amount_paid) FILTER (WHERE p.status = 'pending_approval'), 0) AS pending_approval
    FROM batch_members bm
    JOIN enrollments e ON e.id = bm.enrollment_id
    LEFT JOIN payments p ON p.enrollment_id = e.id
    GROUP BY bm.batch_id
  ) m ON m.batch_id = b.id
`;
const BATCH_STATUS = `
  CASE
    WHEN b.end_date IS NOT NULL AND b.end_date < CURRENT_DATE THEN 'completed'
    WHEN b.status = 'completed' THEN 'completed'
    WHEN b.start_date IS NOT NULL AND b.start_date <= CURRENT_DATE THEN 'started'
    ELSE 'planned'
  END AS derived_status
`;

app.get('/api/batches', auth(), async (req, res) => {
  try {
    const result = await query(
      `SELECT b.*, ${BATCH_STATUS}, ${BATCH_STATS} FROM batches b ${BATCH_STATS_JOIN} ORDER BY b.created_at DESC`
    );
    result.rows.forEach((r) => { r.status = r.derived_status; delete r.derived_status; });
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/exams', auth(), async (req, res) => {
  try {
    const hasFullAccess = ['admin', 'manager', 'tech_support'].includes(req.user.role);
    const result = hasFullAccess
      ? await query('SELECT * FROM exams ORDER BY exam_date DESC, exam_time DESC, id DESC')
      : await query('SELECT * FROM exams WHERE poc_user_id = $1 ORDER BY exam_date DESC, exam_time DESC, id DESC', [req.user.id]);
    res.json(result.rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/exams/pocs', auth(['admin', 'manager', 'tech_support']), async (req, res) => {
  try {
    const result = await query(
      `SELECT id, TRIM(name) AS name FROM users
       WHERE role = 'sales' AND status = 'active' AND removed_at IS NULL
       ORDER BY TRIM(name)`
    );
    res.json(result.rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/exams', auth(['admin', 'manager', 'tech_support']), async (req, res) => {
  try {
    const { candidate_name, exam_module, exam_date, exam_time, poc_name, poc_user_id, exam_location } = req.body;
    if (![candidate_name, exam_module, exam_date, exam_time, poc_name, exam_location].every((v) => typeof v === 'string' && v.trim()))
      return res.status(400).json({ error: 'Please complete all exam details' });
    if (!['Home', 'Office'].includes(exam_location))
      return res.status(400).json({ error: 'Exam location must be Home or Office' });
    const poc = poc_user_id ? await query(
      `SELECT id, TRIM(name) AS name FROM users
       WHERE id = $1 AND role = 'sales' AND status = 'active' AND removed_at IS NULL`,
      [poc_user_id]
    ) : null;
    if (poc_user_id && !poc?.rows.length) return res.status(400).json({ error: 'Select an active POC account' });
    const result = await query(
      `INSERT INTO exams (candidate_name, exam_module, exam_date, exam_time, poc_name, poc_user_id, exam_location, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [candidate_name.trim(), exam_module.trim(), exam_date, exam_time, poc?.rows[0]?.name || poc_name.trim(), poc?.rows[0]?.id || null, exam_location, req.user.id]
    );
    res.status(201).json(result.rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/exams/:id', auth(['admin', 'manager', 'tech_support']), async (req, res) => {
  try {
    const { candidate_name, exam_module, exam_date, exam_time, poc_name, poc_user_id, exam_location } = req.body;
    if (![candidate_name, exam_module, exam_date, exam_time, poc_name, exam_location].every((v) => typeof v === 'string' && v.trim()))
      return res.status(400).json({ error: 'Please complete all exam details' });
    if (!['Home', 'Office'].includes(exam_location))
      return res.status(400).json({ error: 'Exam location must be Home or Office' });
    const poc = poc_user_id ? await query(
      `SELECT id, TRIM(name) AS name FROM users
       WHERE id = $1 AND role = 'sales' AND status = 'active' AND removed_at IS NULL`,
      [poc_user_id]
    ) : null;
    if (poc_user_id && !poc?.rows.length) return res.status(400).json({ error: 'Select an active POC account' });
    const result = await query(
      `UPDATE exams SET candidate_name = $1, exam_module = $2, exam_date = $3, exam_time = $4,
       poc_name = $5, poc_user_id = $6, exam_location = $7 WHERE id = $8 RETURNING *`,
      [candidate_name.trim(), exam_module.trim(), exam_date, exam_time, poc?.rows[0]?.name || poc_name.trim(), poc?.rows[0]?.id || null, exam_location, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Exam not found' });
    res.json(result.rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/exams/:id', auth(['admin', 'manager', 'tech_support']), async (req, res) => {
  try {
    const result = await query('DELETE FROM exams WHERE id = $1 RETURNING id', [req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: 'Exam not found' });
    res.json({ message: 'Exam deleted' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/batches/:id', auth(), async (req, res) => {
  try {
    const batch = await query(
      `SELECT b.*, ${BATCH_STATUS}, ${BATCH_STATS} FROM batches b ${BATCH_STATS_JOIN} WHERE b.id = $1`,
      [req.params.id]
    );
    if (!batch.rows.length) return res.status(404).json({ error: 'Batch not found' });
    const row = { ...batch.rows[0], status: batch.rows[0].derived_status };
    delete row.derived_status;
    const members = await query(
      `SELECT e.id AS enrollment_id, e.course_name, e.total_amount, e.status AS enrollment_status,
              s.name AS student_name, s.phone AS student_phone, s.email AS student_email,
              u.name AS salesperson_name,
              COALESCE(SUM(p.amount_paid) FILTER (WHERE p.status = 'approved'), 0) AS received,
              COALESCE(SUM(p.amount_paid) FILTER (WHERE p.status = 'pending_approval'), 0) AS pending_approval
       FROM batch_members bm
       JOIN enrollments e ON e.id = bm.enrollment_id
       JOIN students s ON s.id = e.student_id
       JOIN users u ON u.id = e.sales_user_id
       LEFT JOIN payments p ON p.enrollment_id = e.id
       WHERE bm.batch_id = $1
       GROUP BY e.id, s.id, u.name
       ORDER BY s.name`,
      [req.params.id]
    );
    res.json({ ...row, members: members.rows });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/batches', auth(), async (req, res) => {
  try {
    const { name, course_name, trainer_name, start_date, end_date, zoom_link } = req.body;
    if (!name || !name.trim())
      return res.status(400).json({ error: 'Batch name is required' });
    const result = await query(
      `INSERT INTO batches (name, course_name, trainer_name, start_date, end_date, status, zoom_link, created_by)
       VALUES ($1, $2, $3, $4, $5,
               CASE WHEN $4::date IS NOT NULL AND $4::date <= CURRENT_DATE THEN 'started' ELSE 'planned' END,
               $6, $7) RETURNING *`,
      [name.trim(), course_name || null, trainer_name || null, start_date || null, end_date || null, zoom_link || null, req.user.id]
    );
    res.status(201).json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/batches/:id', auth(), async (req, res) => {
  try {
    const { name, course_name, trainer_name, start_date, end_date, zoom_link } = req.body;
    const existing = await query('SELECT id FROM batches WHERE id = $1', [req.params.id]);
    if (!existing.rows.length) return res.status(404).json({ error: 'Batch not found' });
    const result = await query(
      `UPDATE batches SET
         name = COALESCE($1, name),
         course_name = COALESCE($2, course_name),
         trainer_name = COALESCE($3, trainer_name),
         start_date = COALESCE($4, start_date),
         end_date = COALESCE($5, end_date),
         zoom_link = COALESCE($6, zoom_link)
       WHERE id = $7 RETURNING *`,
      [name?.trim() || null, course_name || null, trainer_name || null, start_date || null, end_date || null, zoom_link || null, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/batches/:id', auth(), async (req, res) => {
  try {
    const result = await query('DELETE FROM batches WHERE id = $1 RETURNING id', [req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: 'Batch not found' });
    res.json({ message: 'Batch deleted' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/batches/:id/members', auth(['admin', 'manager', 'ops', 'sales']), async (req, res) => {
  try {
    const batch = await query('SELECT id FROM batches WHERE id = $1', [req.params.id]);
    if (!batch.rows.length) return res.status(404).json({ error: 'Batch not found' });
    const ids = Array.isArray(req.body.enrollment_ids) ? req.body.enrollment_ids : [];
    const valid = ids.filter((x) => Number.isInteger(x) || /^\d+$/.test(String(x)));
    if (!valid.length) return res.status(400).json({ error: 'Select at least one enrollment' });
    if (req.user.role === 'sales') {
      const ownership = await query(
        `SELECT id FROM enrollments WHERE id = ANY($1) AND sales_user_id = $2`,
        [valid.map(Number), req.user.id]
      );
      if (ownership.rows.length !== valid.length)
        return res.status(403).json({ error: 'You can only add your own enrollments' });
    }
    await withTransaction(async (client) => {
      for (const id of valid) {
        await client.query(
          `INSERT INTO batch_members (batch_id, enrollment_id)
           VALUES ($1, $2)
           ON CONFLICT (batch_id, enrollment_id) DO NOTHING`,
          [req.params.id, Number(id)]
        );
      }
    });
    res.status(201).json({ message: `Added ${valid.length} student(s)` });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/batches/:id/members/:enrollmentId', auth(), async (req, res) => {
  try {
    const result = await query(
      'DELETE FROM batch_members WHERE batch_id = $1 AND enrollment_id = $2 RETURNING id',
      [req.params.id, req.params.enrollmentId]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Student not in batch' });
    res.json({ message: 'Student removed from batch' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Training Calendar ──
app.get('/api/training-calendar', auth(), async (req, res) => {
  try {
    const { month } = req.query;
    let dateFilter = '';
    const params = [];
    if (month) {
      const [y, m] = month.split('-').map(Number);
      const lastDay = new Date(y, m, 0).getDate();
      params.push(`${month}-01`);
      params.push(`${month}-${String(lastDay).padStart(2, '0')}`);
      dateFilter = `AND ts.session_date BETWEEN $1 AND $2`;
    }
    const sessions = await query(
      `SELECT ts.id, ts.course_name, ts.timing, ts.zoom_link, ts.whatsapp_group_link, ts.status, ts.batch_id, ts.created_by,
        ts.created_at, ts.updated_at,
        to_char(ts.session_date, 'YYYY-MM-DD') AS session_date,
        b.name AS batch_name,
        u.name AS created_by_name
       FROM training_sessions ts
       LEFT JOIN batches b ON b.id = ts.batch_id
       LEFT JOIN users u ON u.id = ts.created_by
       WHERE 1=1 ${dateFilter}
       ORDER BY ts.session_date ASC, ts.created_at ASC`,
      params
    );
    const sessionIds = sessions.rows.map((s) => s.id);
    let nominations = { rows: [] };
    let enrollments = { rows: [] };
    if (sessionIds.length) {
      [nominations, enrollments] = await Promise.all([
        query(
          `SELECT sn.session_id, sn.user_id, sn.tentative_count, u.name AS user_name
           FROM session_nominations sn
           JOIN users u ON u.id = sn.user_id
           WHERE sn.session_id = ANY($1) AND sn.tentative_count > 0`,
          [sessionIds]
        ),
        query(
          `SELECT se.session_id, se.enrollment_id, se.user_id, e.course_name AS enrollment_name,
                  e.batch_name AS module, e.training_fee, e.sales_user_id,
                  u.name AS user_name, s.name AS student_name, s.phone AS student_phone, s.email AS student_email,
                  COALESCE((SELECT SUM(p.amount_paid) FROM payments p WHERE p.enrollment_id = e.id AND p.status = 'approved'), 0) AS paid_amount,
                  GREATEST(e.total_amount - COALESCE((SELECT SUM(p.amount_paid) FROM payments p WHERE p.enrollment_id = e.id AND p.status = 'approved'), 0), 0) AS pending_amount,
                  CASE WHEN EXISTS (SELECT 1 FROM payments p WHERE p.enrollment_id = e.id AND p.status = 'pending_approval') THEN true ELSE false END AS has_pending_payment,
                  (SELECT u2.name FROM users u2 WHERE u2.id = e.sales_user_id) AS poc_name
           FROM session_enrollments se
           JOIN enrollments e ON e.id = se.enrollment_id
           JOIN users u ON u.id = se.user_id
           LEFT JOIN students s ON s.id = e.student_id
           WHERE se.session_id = ANY($1)`,
          [sessionIds]
        )
      ]);
    }
    const nomMap = {};
    for (const n of nominations.rows) {
      if (!nomMap[n.session_id]) nomMap[n.session_id] = [];
      nomMap[n.session_id].push({ user_id: n.user_id, user_name: n.user_name, tentative_count: n.tentative_count });
    }
    const enrollMap = {};
    for (const e of enrollments.rows) {
      if (!enrollMap[e.session_id]) enrollMap[e.session_id] = [];
      enrollMap[e.session_id].push({ enrollment_id: e.enrollment_id, user_id: e.user_id, enrollment_name: e.enrollment_name, module: e.module, user_name: e.user_name, student_name: e.student_name, student_phone: e.student_phone, student_email: e.student_email, training_fee: e.training_fee, paid_amount: e.paid_amount, pending_amount: e.pending_amount, has_pending_payment: e.has_pending_payment, poc_name: e.poc_name, sales_user_id: e.sales_user_id });
    }
    const istToday = new Date(Date.now()).toLocaleString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 10);
    const result = sessions.rows.map((s) => {
      const enrollments = enrollMap[s.id] || [];
      const pendingEnrollments = enrollments.filter((e) => e.pending_amount > 0 || e.has_pending_payment);
      const totalPending = enrollments.reduce((sum, e) => sum + (parseFloat(e.pending_amount) || 0), 0);
      let status = s.status;
      if (status !== 'canceled') {
        if (!s.session_date || String(s.session_date) > istToday) status = 'in_future';
        else if (status === 'completed' && pendingEnrollments.length > 0) status = 'batch_started';
        else if (status === 'completed') status = 'completed';
        else if (String(s.session_date) <= istToday) status = 'batch_started';
        else status = 'in_future';
      }
      const row = { ...s, status };
      return {
        ...row,
        nominations: nomMap[s.id] || [],
        total_tentative: (nomMap[s.id] || []).reduce((sum, n) => sum + n.tentative_count, 0),
        confirmed_enrollments: enrollments,
        confirmed_count: enrollments.length,
        pending_collections_count: pendingEnrollments.length,
        pending_collections_total: totalPending,
      };
    });
    res.json(result);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/training-calendar/my-enrollments', auth(), async (req, res) => {
  try {
    const isAdmin = req.user.role === 'admin' || req.user.role === 'manager';
    let result;
    if (isAdmin) {
      result = await query(
        `SELECT e.id, e.course_name, e.batch_name, e.sales_user_id, s.name AS student_name, s.phone AS student_phone,
                u.name AS poc_name
         FROM enrollments e
         LEFT JOIN students s ON s.id = e.student_id
         LEFT JOIN users u ON u.id = e.sales_user_id
         ORDER BY e.course_name`
      );
    } else {
      result = await query(
        `SELECT e.id, e.course_name, e.batch_name, e.sales_user_id, s.name AS student_name, s.phone AS student_phone,
                u.name AS poc_name
         FROM enrollments e
         LEFT JOIN students s ON s.id = e.student_id
         LEFT JOIN users u ON u.id = e.sales_user_id
         WHERE e.sales_user_id = $1
         ORDER BY e.course_name`,
        [req.user.id]
      );
    }
    res.json(result.rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/training-calendar', auth(), async (req, res) => {
  try {
    const { session_date, course_name, timing, batch_id, status, zoom_link, whatsapp_group_link } = req.body;
    if (!session_date || !course_name || !course_name.trim())
      return res.status(400).json({ error: 'Date and course name are required' });
    const result = await query(
      `INSERT INTO training_sessions (session_date, course_name, timing, batch_id, status, zoom_link, whatsapp_group_link, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [session_date, course_name.trim(), timing || null, batch_id || null, status || 'in_future', zoom_link || null, whatsapp_group_link || null, req.user.id]
    );
    res.status(201).json(result.rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/training-calendar/:id', auth(), async (req, res) => {
  try {
    const { session_date, course_name, timing, batch_id, status, zoom_link, whatsapp_group_link } = req.body;
    const result = await query(
      `UPDATE training_sessions SET
        session_date = COALESCE($1, session_date),
        course_name = COALESCE($2, course_name),
        timing = $3,
        batch_id = $4,
        status = COALESCE($5, status),
        zoom_link = COALESCE($6, zoom_link),
        whatsapp_group_link = COALESCE($7, whatsapp_group_link),
        updated_at = NOW()
       WHERE id = $8 RETURNING *`,
      [session_date, course_name, timing || null, batch_id || null, status || null, zoom_link || null, whatsapp_group_link || null, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Session not found' });
    res.json(result.rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/training-calendar/:id', auth(), async (req, res) => {
  try {
    const result = await query('DELETE FROM training_sessions WHERE id = $1 RETURNING id', [req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: 'Session not found' });
    res.json({ message: 'Deleted' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/training-calendar/:id/nominations', auth(), async (req, res) => {
  try {
    const { nominations } = req.body;
    if (!Array.isArray(nominations))
      return res.status(400).json({ error: 'nominations array required' });
    const session = await query('SELECT id FROM training_sessions WHERE id = $1', [req.params.id]);
    if (!session.rows.length) return res.status(404).json({ error: 'Session not found' });
    for (const nom of nominations) {
      if (nom.user_id && nom.tentative_count >= 0) {
        await query(
          `INSERT INTO session_nominations (session_id, user_id, tentative_count)
           VALUES ($1, $2, $3)
           ON CONFLICT (session_id, user_id) DO UPDATE SET tentative_count = $3, updated_at = NOW()`,
          [req.params.id, nom.user_id, nom.tentative_count]
        );
      }
    }
    const updated = await query(
      `SELECT sn.session_id, sn.user_id, sn.tentative_count, u.name AS user_name
       FROM session_nominations sn JOIN users u ON u.id = sn.user_id
       WHERE sn.session_id = $1 AND sn.tentative_count > 0`,
      [req.params.id]
    );
    res.json(updated.rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/training-calendar/:id/enrollments', auth(), async (req, res) => {
  try {
    const { enrollment_id } = req.body;
    if (!enrollment_id) return res.status(400).json({ error: 'enrollment_id required' });
    const session = await query('SELECT id FROM training_sessions WHERE id = $1', [req.params.id]);
    if (!session.rows.length) return res.status(404).json({ error: 'Session not found' });
    const isAdmin = req.user.role === 'admin' || req.user.role === 'manager';
    if (!isAdmin) {
      const enrollCheck = await query('SELECT sales_user_id FROM enrollments WHERE id = $1', [enrollment_id]);
      if (!enrollCheck.rows.length) return res.status(404).json({ error: 'Enrollment not found' });
      if (enrollCheck.rows[0].sales_user_id !== req.user.id) {
        return res.status(403).json({ error: 'You can only add your own enrollments' });
      }
    }
    await query(
      `INSERT INTO session_enrollments (session_id, enrollment_id, user_id) VALUES ($1, $2, $3)
       ON CONFLICT (session_id, enrollment_id) DO NOTHING`,
      [req.params.id, enrollment_id, req.user.id]
    );
    res.json({ message: 'Added' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/training-calendar/:sessionId/enrollments/:enrollmentId', auth(), async (req, res) => {
  try {
    const isAdmin = req.user.role === 'admin' || req.user.role === 'manager';
    if (!isAdmin) {
      const enrollCheck = await query('SELECT sales_user_id FROM enrollments WHERE id = $1', [req.params.enrollmentId]);
      if (!enrollCheck.rows.length) return res.status(404).json({ error: 'Enrollment not found' });
      if (enrollCheck.rows[0].sales_user_id !== req.user.id) {
        return res.status(403).json({ error: 'You can only remove your own enrollments' });
      }
    }
    const result = await query(
      'DELETE FROM session_enrollments WHERE session_id = $1 AND enrollment_id = $2 RETURNING id',
      [req.params.sessionId, req.params.enrollmentId]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Not found' });
    res.json({ message: 'Removed' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/bank-accounts', auth(), async (req, res) => {
  try {
    const result = await query('SELECT * FROM bank_accounts WHERE is_active = true ORDER BY bank_name');
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/bank-accounts', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const { account_name, account_number, bank_name, ifsc, branch } = req.body;
    if (!account_name || !account_number || !bank_name)
      return res.status(400).json({ error: 'account_name, account_number, bank_name required' });
    const result = await query(
      'INSERT INTO bank_accounts (account_name, account_number, bank_name, ifsc, branch) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [account_name, account_number, bank_name, ifsc, branch]
    );
    res.status(201).json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/bank-accounts/:id', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const { account_name, account_number, bank_name, ifsc, branch } = req.body;
    const result = await query(
      `UPDATE bank_accounts SET account_name = $1, account_number = $2, bank_name = $3, ifsc = $4, branch = $5
       WHERE id = $6 AND is_active = true RETURNING *`,
      [account_name, account_number, bank_name, ifsc, branch, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Bank account not found' });
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/bank-accounts/:id', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const result = await query('UPDATE bank_accounts SET is_active = false WHERE id = $1 RETURNING id', [req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: 'Bank account not found' });
    res.json({ message: 'Deleted' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/payments', auth(), async (req, res) => {
  try {
    const { enrollment_id, student_id, amount_paid, payment_mode, payment_date, bank_account_id, transaction_id, collection_month } = req.body;
    if (!enrollment_id || !amount_paid)
      return res.status(400).json({ error: 'enrollment_id and amount_paid required' });

    const enroll = await query('SELECT total_amount, training_month, created_at FROM enrollments WHERE id = $1', [enrollment_id]);
    if (!enroll.rows.length) return res.status(404).json({ error: 'Enrollment not found' });

    const total = parseFloat(enroll.rows[0].total_amount);
    const paid = parseFloat(amount_paid);

    const prior = await query(
      `SELECT COALESCE(SUM(amount_paid), 0) as paid_so_far FROM payments
       WHERE enrollment_id = $1 AND status IN ('pending_approval', 'approved')`,
      [enrollment_id]
    );
    const paidSoFar = parseFloat(prior.rows[0].paid_so_far);
    if (paidSoFar + paid > total) {
      return res.status(400).json({ error: `Amount exceeds pending balance. Already paid ₹${paidSoFar}, pending ₹${Math.max(0, total - paidSoFar)}` });
    }
    const pending = Math.max(0, total - (paidSoFar + paid));

    const payDateMonth = String(payment_date || '').slice(0, 7);
    const cm = /^\d{4}-\d{2}$/.test(collection_month || '')
      ? collection_month
      : /^\d{4}-\d{2}$/.test(payDateMonth)
        ? payDateMonth
        : istMonthStr();

    const payStatus = req.user.role === 'admin' ? 'approved' : 'pending_approval';
    const result = await query(
      `INSERT INTO payments (enrollment_id, student_id, sales_user_id, amount_paid, pending_amount, payment_mode, bank_account_id, transaction_id, status, collection_month, approved_by, approved_at, payment_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *`,
      [enrollment_id, student_id, req.user.id, paid, pending, payment_mode, bank_account_id, transaction_id, payStatus, cm, req.user.role === 'admin' ? req.user.id : null, payStatus === 'approved' ? new Date() : null, payment_date || null]
    );
    await refreshEnrollmentStatus(enrollment_id);
    res.status(201).json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/payments', auth(), async (req, res) => {
  try {
    const role = req.user.role;
    // Never select receipt_url / receipt_urls here: they hold base64 screenshots
    // (~62 MB for the whole table). Return only a count and fetch images on demand.
    let sql = `
      SELECT p.id, p.enrollment_id, p.student_id, p.sales_user_id, p.amount_paid, p.pending_amount,
             p.payment_mode, p.bank_account_id, p.transaction_id, p.status, p.approved_by, p.approved_at,
             p.rejection_reason, p.created_at, p.payment_date, p.collection_month,
             CASE
               WHEN jsonb_typeof(p.receipt_urls) = 'array' AND jsonb_array_length(p.receipt_urls) > 0
                 THEN jsonb_array_length(p.receipt_urls)
               WHEN p.receipt_url IS NOT NULL THEN 1
               ELSE 0
             END AS receipt_count,
             s.name as student_name, s.email as student_email, e.course_name, e.total_amount,
              u.name as salesperson_name,
             ba.account_name as bank_account_name
      FROM payments p
      JOIN students s ON p.student_id = s.id
      JOIN enrollments e ON p.enrollment_id = e.id
      JOIN users u ON p.sales_user_id = u.id
      LEFT JOIN bank_accounts ba ON p.bank_account_id = ba.id
    `;
    let params = [];
    const conditions = [];

    if (role === 'sales') {
      conditions.push(`p.sales_user_id = $${params.length + 1}`);
      params.push(req.user.id);
    } else if (role === 'ops' || role === 'tech_support') {
      conditions.push(`p.sales_user_id NOT IN (SELECT id FROM users WHERE role = 'admin')`);
    }

    if (req.query.status) {
      conditions.push(`p.status = $${params.length + 1}`);
      params.push(req.query.status);
    }

    if (req.query.sales_user_id) {
      conditions.push(`p.sales_user_id = $${params.length + 1}`);
      params.push(parseInt(req.query.sales_user_id));
    }

    if (req.query.month && /^\d{4}-\d{2}$/.test(req.query.month)) {
      conditions.push(`p.collection_month = $${params.length + 1}`);
      params.push(req.query.month);
    }

    if (req.query.enrollment_id) {
      conditions.push(`p.enrollment_id = $${params.length + 1}`);
      params.push(parseInt(req.query.enrollment_id));
    }

    if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ');
    sql += ' ORDER BY p.created_at DESC';

    const result = await query(sql, params);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/payments/:id', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const { amount_paid, payment_mode, payment_date, bank_account_id, transaction_id, collection_month, sales_user_id } = req.body;
    const existing = await query('SELECT * FROM payments WHERE id = $1', [req.params.id]);
    if (!existing.rows.length) return res.status(404).json({ error: 'Payment not found' });
    const payment = existing.rows[0];

    const amount = amount_paid !== undefined && amount_paid !== '' ? parseFloat(amount_paid) : parseFloat(payment.amount_paid);
    if (isNaN(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Enter a valid amount' });
    }

    const enroll = await query('SELECT total_amount FROM enrollments WHERE id = $1', [payment.enrollment_id]);
    if (!enroll.rows.length) return res.status(404).json({ error: 'Enrollment not found' });
    const total = parseFloat(enroll.rows[0].total_amount);

    const prior = await query(
      `SELECT COALESCE(SUM(amount_paid), 0) as paid_so_far FROM payments
       WHERE enrollment_id = $1 AND status IN ('pending_approval', 'approved') AND id <> $2`,
      [payment.enrollment_id, payment.id]
    );
    const paidSoFar = parseFloat(prior.rows[0].paid_so_far);
    if (paidSoFar + amount > total) {
      return res.status(400).json({ error: `Amount exceeds pending balance. Already paid ₹${paidSoFar}, pending ₹${Math.max(0, total - paidSoFar)}` });
    }
    const pending = Math.max(0, total - (paidSoFar + amount));

    // POC reassignment (full enrollment shift) is restricted to admins only
    const pocChangeAllowed = req.user.role === 'admin';
    let salesUserId = payment.sales_user_id;
    if (pocChangeAllowed && sales_user_id !== undefined && sales_user_id !== '' && parseInt(sales_user_id, 10) !== payment.sales_user_id) {
      const target = await query('SELECT id FROM users WHERE id = $1', [parseInt(sales_user_id, 10)]);
      if (!target.rows.length) return res.status(400).json({ error: 'Selected POC not found' });
      salesUserId = target.rows[0].id;
    }

    const result = await query(
      `UPDATE payments SET amount_paid = $1, pending_amount = $2, payment_mode = $3, payment_date = $4, bank_account_id = $5, transaction_id = $6, collection_month = $7, sales_user_id = $8
       WHERE id = $9 RETURNING *`,
      [amount, pending, payment_mode !== undefined ? payment_mode : payment.payment_mode,
       payment_date !== undefined ? payment_date : payment.payment_date,
       bank_account_id !== undefined ? bank_account_id : payment.bank_account_id,
       transaction_id !== undefined ? transaction_id : payment.transaction_id,
       collection_month !== undefined && /^\d{4}-\d{2}$/.test(collection_month) ? collection_month : payment.collection_month,
       salesUserId,
       payment.id]
    );
    if (salesUserId !== payment.sales_user_id) {
      // Shift the whole enrollment to the new POC: the sale owner and every
      // payment on it, so nothing stays attributed to the old POC.
      await query('UPDATE enrollments SET sales_user_id = $1 WHERE id = $2', [salesUserId, payment.enrollment_id]);
      await query('UPDATE payments SET sales_user_id = $1 WHERE enrollment_id = $2', [salesUserId, payment.enrollment_id]);
    }
    await refreshEnrollmentStatus(payment.enrollment_id);
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/approvals/:id/approve', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const result = await query(
      `UPDATE payments SET status = 'approved', approved_by = $1, approved_at = NOW() WHERE id = $2 AND status = 'pending_approval' RETURNING *`,
      [req.user.id, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Payment not found or already processed' });

    const payment = result.rows[0];
    await refreshEnrollmentStatus(payment.enrollment_id);

    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/approvals/:id/reject', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const { reason } = req.body;
    const result = await query(
      `UPDATE payments SET status = 'rejected', approved_by = $1, rejection_reason = $2 WHERE id = $3 AND status = 'pending_approval' RETURNING *`,
      [req.user.id, reason || 'No reason provided', req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Payment not found or already processed' });
    const rejected = result.rows[0];
    await refreshEnrollmentStatus(rejected.enrollment_id);
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/approvals/candidates', auth(['admin', 'manager', 'ops', 'tech_support']), async (req, res) => {
  try {
    const result = await query(
      `SELECT e.id AS enrollment_id, s.name AS student_name, e.course_name,
              e.sales_user_id, u.name AS salesperson_name,
              CASE WHEN BOOL_OR(p.status = 'pending_approval') THEN 'Pending approval' ELSE 'Approved' END AS approval_status,
              MAX(COALESCE(p.approved_at, p.created_at)) AS approval_date
       FROM payments p
       JOIN enrollments e ON e.id = p.enrollment_id
       JOIN students s ON s.id = e.student_id
       JOIN users u ON u.id = e.sales_user_id
       WHERE p.status IN ('pending_approval', 'approved')
       GROUP BY e.id, e.course_name, e.sales_user_id, s.id, u.name
       ORDER BY s.name, e.course_name`
    );
    res.json(result.rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/approvals/pending', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const role = req.user.role;
    const adminHidden = role === 'ops' ? " AND p.sales_user_id NOT IN (SELECT id FROM users WHERE role = 'admin')" : '';
    const result = await query(
      `SELECT p.*, s.name as student_name, s.email as student_email, s.phone as student_phone,
              e.course_name, e.telecrm_link, e.total_amount, e.created_at as enrollment_created_at,
              e.is_refunded, u.name as salesperson_name, ba.account_name as bank_account_name
       FROM payments p
       JOIN students s ON p.student_id = s.id
       JOIN enrollments e ON p.enrollment_id = e.id
       JOIN users u ON p.sales_user_id = u.id
       LEFT JOIN bank_accounts ba ON p.bank_account_id = ba.id
       WHERE p.status = 'pending_approval'${adminHidden}
       ORDER BY p.created_at ASC`
    );
    const approvals = result.rows;
    if (approvals.length) {
      // Load non-image history for every enrollment with a pending approval.
      // Amounts/dates are computed from actual approved payments so older
      // enrollments (where payment_date or pending_amount may be missing/stale)
      // show the same accurate breakdown.
      const enrollmentIds = [...new Set(approvals.map((a) => a.enrollment_id))];
      const histRes = await query(
        `SELECT p.id, p.enrollment_id, p.status, p.amount_paid, p.pending_amount,
                p.payment_mode, p.transaction_id, p.payment_date, p.created_at, p.approved_at,
                p.rejection_reason,
                COALESCE(p.payment_date, p.approved_at, p.created_at) AS effective_date,
                CASE
                  WHEN jsonb_typeof(p.receipt_urls) = 'array' AND jsonb_array_length(p.receipt_urls) > 0
                    THEN jsonb_array_length(p.receipt_urls)
                  WHEN p.receipt_url IS NOT NULL THEN 1
                  ELSE 0
                END AS receipt_count,
                ba.account_name as bank_account_name
         FROM payments p
         LEFT JOIN bank_accounts ba ON ba.id = p.bank_account_id
         WHERE p.enrollment_id = ANY($1::int[])
         ORDER BY p.enrollment_id, COALESCE(p.payment_date, p.approved_at, p.created_at), p.id`,
        [enrollmentIds]
      );
      const byEnrollment = new Map();
      for (const h of histRes.rows) {
        if (!byEnrollment.has(h.enrollment_id)) byEnrollment.set(h.enrollment_id, []);
        byEnrollment.get(h.enrollment_id).push(h);
      }
      for (const a of approvals) {
        const history = byEnrollment.get(a.enrollment_id) || [];
        const total = Number(a.total_amount) || 0;
        const priorApproved = history
          .filter((h) => h.status === 'approved' && h.id !== a.id)
          .reduce((sum, h) => sum + (Number(h.amount_paid) || 0), 0);
        const counted = history.filter((h) => h.status !== 'rejected');
        const idx = counted.findIndex((h) => h.id === a.id);
        a.payment_history = history.map((h) => ({ ...h, is_current: h.id === a.id }));
        a.prior_approved_amount = priorApproved;
        a.paid_after = priorApproved + (Number(a.amount_paid) || 0);
        a.pending_before = Math.max(0, total - priorApproved);
        a.pending_after = Math.max(0, total - (priorApproved + (Number(a.amount_paid) || 0)));
        a.payment_number = idx >= 0 ? idx + 1 : counted.length + 1;
        a.total_payments = counted.length;
        a.effective_date = a.payment_date || a.created_at;
      }
    }
    res.json(approvals);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/approvals/count', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const role = req.user.role;
    const adminHidden = role === 'ops' ? " AND sales_user_id NOT IN (SELECT id FROM users WHERE role = 'admin')" : '';
    const result = await query(
      `SELECT COUNT(*) as count FROM payments WHERE status = 'pending_approval'${adminHidden}`
    );
    res.json({ count: parseInt(result.rows[0].count) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Single payment's screenshots, fetched only when the user opens a receipt.
app.get('/api/payments/:id/receipts', auth(), async (req, res) => {
  try {
    const result = await query(
      'SELECT id, sales_user_id, receipt_url, receipt_urls FROM payments WHERE id = $1',
      [req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Payment not found' });
    const p = result.rows[0];
    if (req.user.role === 'sales' && p.sales_user_id !== req.user.id)
      return res.status(403).json({ error: 'Not allowed' });
    const urls = Array.isArray(p.receipt_urls) && p.receipt_urls.length
      ? p.receipt_urls
      : (p.receipt_url ? [p.receipt_url] : []);
    res.json({ receipt_urls: urls });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/payments/:id/receipt', auth(), upload.array('receipts', 6), async (req, res) => {
  try {
    if (!req.files || !req.files.length) return res.status(400).json({ error: 'No file uploaded' });
    const urls = req.files.map((f) => `data:${f.mimetype};base64,${f.buffer.toString('base64')}`);
    await query('UPDATE payments SET receipt_url = $1, receipt_urls = $2 WHERE id = $3', [urls[0], JSON.stringify(urls), req.params.id]);
    res.json({ receipt_url: urls[0], receipt_urls: urls });
  } catch (e) {
    if (e.message && e.message.includes('Only JPG')) return res.status(400).json({ error: e.message });
    res.status(500).json({ error: e.message });
  }
});

// ---------- Customizable receipts (mybillbook-style) ----------
app.get('/api/brands', auth(['admin', 'manager', 'ops']), (req, res) => {
  res.json(Object.values(BRANDS).map(({ key, name }) => ({ key, name })));
});

app.get('/api/receipts', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const { page = 1, limit = 20, search = '' } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);
    const conditions = [];
    const params = [];
    const receiptDate = `COALESCE(CASE WHEN r.receipt_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN substring(r.receipt_date from 1 for 10)::date END, r.created_at::date)`;
    if (search) {
      conditions.push(`(r.receipt_number ILIKE $${params.length + 1} OR r.student_name ILIKE $${params.length + 1} OR r.course_name ILIKE $${params.length + 1})`);
      params.push(`%${search}%`);
    }
    if (req.query.month && /^\d{4}-\d{2}$/.test(req.query.month)) {
      conditions.push(`to_char(${receiptDate}, 'YYYY-MM') = $${params.length + 1}`);
      params.push(req.query.month);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '')) {
      conditions.push(`${receiptDate} >= $${params.length + 1}`);
      params.push(req.query.from);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '')) {
      conditions.push(`${receiptDate} <= $${params.length + 1}`);
      params.push(req.query.to);
    }
    if (req.user.role === 'ops') {
      conditions.push(`r.created_by NOT IN (SELECT id FROM users WHERE role = 'admin')`);
    }
    // Company cards always show every company for the active search/date filters,
    // so keep a copy of the filters before narrowing to one company.
    const summaryConditions = [...conditions];
    const summaryParams = [...params];
    if (req.query.company) {
      conditions.push(`r.company = $${params.length + 1}`);
      params.push(req.query.company);
    }
    let where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    const summaryWhere = summaryConditions.length ? 'WHERE ' + summaryConditions.join(' AND ') : '';
    const countRes = await query(`SELECT COUNT(*) as count FROM receipts r ${where}`, params);
    const summaryRes = await query(
      `SELECT r.company,
              COUNT(*)::int AS invoices,
              COALESCE(SUM(r.total_amount), 0) AS total_amount,
              COALESCE(SUM(r.received_amount), 0) AS received_amount,
              COALESCE(SUM(r.balance_amount), 0) AS balance_amount
       FROM receipts r
       ${summaryWhere}
       GROUP BY r.company
       ORDER BY total_amount DESC`,
      summaryParams
    );
    const result = await query(
      `SELECT r.*, u.name as created_by_name, e.total_amount as enrollment_total
       FROM receipts r
       LEFT JOIN users u ON r.created_by = u.id
       LEFT JOIN enrollments e ON r.enrollment_id = e.id
       ${where}
       ORDER BY r.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parseInt(limit), offset]
    );
    res.json({
      receipts: result.rows,
      total: parseInt(countRes.rows[0].count),
      page: parseInt(page),
      limit: parseInt(limit),
      summary: summaryRes.rows.map((r) => ({
        company: r.company,
        invoices: Number(r.invoices) || 0,
        total_amount: Number(r.total_amount) || 0,
        received_amount: Number(r.received_amount) || 0,
        balance_amount: Number(r.balance_amount) || 0,
      })),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/receipts/next-number', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const { prefix } = req.query;
    const { number, seq } = await nextReceiptNumber(prefix);
    res.json({ number, prefix: prefix || 'NEO', sequence: seq });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/receipts/pending', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const result = await query(`
      SELECT e.id, e.student_id, e.course_name, e.category, e.total_amount, e.status, e.created_at,
        s.name as student_name, s.phone as student_phone, s.email as student_email, s.city as student_city,
        u.name as salesperson_name,
        COALESCE((
          SELECT SUM(p.amount_paid) FROM payments p
          WHERE p.enrollment_id = e.id AND p.status = 'approved'
        ), 0) as paid_amount,
        GREATEST(e.total_amount - COALESCE((
          SELECT SUM(p.amount_paid) FROM payments p
          WHERE p.enrollment_id = e.id AND p.status = 'approved'
        ), 0), 0) as pending_amount,
        (SELECT COUNT(*) FROM payments p WHERE p.enrollment_id = e.id AND p.status = 'approved') as payment_count,
        (SELECT ba.account_name FROM payments p LEFT JOIN bank_accounts ba ON p.bank_account_id = ba.id
         WHERE p.enrollment_id = e.id AND p.status = 'approved' ORDER BY p.id DESC LIMIT 1) as bank_account_name
      FROM enrollments e
      JOIN students s ON e.student_id = s.id
      JOIN users u ON e.sales_user_id = u.id
      WHERE NOT EXISTS (SELECT 1 FROM receipts r WHERE r.enrollment_id = e.id)
      ORDER BY e.created_at ASC
    `);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/receipts/:id', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    if (req.user.role === 'ops') {
      const check = await query(`SELECT 1 FROM receipts WHERE id = $1 AND created_by NOT IN (SELECT id FROM users WHERE role = 'admin')`, [req.params.id]);
      if (!check.rows.length) return res.status(404).json({ error: 'Receipt not found' });
    }
    const result = await query('SELECT * FROM receipts WHERE id = $1', [req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: 'Receipt not found' });
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

async function nextReceiptNumber(prefix) {
  const pre = prefix || 'NEO';
  const year = new Date().getFullYear();
  const res = await query(
    `SELECT COALESCE(MAX(sequence), 0) + 1 as next_seq FROM receipts WHERE prefix = $1 AND EXTRACT(YEAR FROM created_at) = $2`,
    [pre, year]
  );
  const seq = parseInt(res.rows[0].next_seq);
  const number = `${pre}-${year}-${String(seq).padStart(4, '0')}`;
  return { number, seq };
}

app.post('/api/receipts', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const b = req.body;
    const prefix = COMPANY_PREFIX[b.company] || b.prefix || 'NEO';
    const { number, seq } = await nextReceiptNumber(prefix);
    const items = JSON.stringify(b.items || []);
    const result = await query(
      `INSERT INTO receipts (
         receipt_number, prefix, sequence, enrollment_id,
         student_name, student_phone, student_email, student_city, course_name,
         items, company, tax_rate, discount, subtotal, tax_amount, total_amount,
         received_amount, balance_amount, payment_mode, transaction_id,
         bank_account_name, bank_account_number, bank_name, bank_ifsc, notes,
         receipt_date, created_by
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, $14, $15,
         $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27
       ) RETURNING *`,
      [number, prefix, seq, b.enrollment_id || null,
       b.student_name, b.student_phone, b.student_email, b.student_city, b.course_name,
       items, b.company || 'neoskills', b.tax_rate || 0, b.discount || 0, b.subtotal || 0, b.tax_amount || 0, b.total_amount || 0,
       b.received_amount || 0, b.balance_amount || 0, b.payment_mode, b.transaction_id,
       b.bank_account_name, b.bank_account_number, b.bank_name, b.bank_ifsc, b.notes,
       b.receipt_date || new Date().toISOString().slice(0, 10), req.user.id]
    );
    res.status(201).json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/receipts/:id', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const b = req.body;
    const existing = await query('SELECT * FROM receipts WHERE id = $1', [req.params.id]);
    if (!existing.rows.length) return res.status(404).json({ error: 'Receipt not found' });
    const cur = existing.rows[0];

    const newCompany = b.company || cur.company || 'neoskills';
    const expectedPrefix = COMPANY_PREFIX[newCompany] || cur.prefix || 'NEO';
    let prefix = cur.prefix;
    let number = cur.receipt_number;
    let seq = cur.sequence;
    if (newCompany !== cur.company || prefix !== expectedPrefix) {
      const n = await nextReceiptNumber(expectedPrefix);
      prefix = expectedPrefix;
      number = n.number;
      seq = n.seq;
    }

    const items = JSON.stringify(b.items || []);
    const result = await query(
      `UPDATE receipts SET
         enrollment_id = $1, student_name = $2, student_phone = $3, student_email = $4,
         student_city = $5, course_name = $6, items = $7::jsonb, company = $8,
         tax_rate = $9, discount = $10, subtotal = $11, tax_amount = $12, total_amount = $13,
         received_amount = $14, balance_amount = $15, payment_mode = $16, transaction_id = $17,
         bank_account_name = $18, bank_account_number = $19, bank_name = $20, bank_ifsc = $21,
         notes = $22, receipt_date = COALESCE($23, receipt_date),
         receipt_number = $24, prefix = $25, sequence = $26
       WHERE id = $27 RETURNING *`,
      [b.enrollment_id || null, b.student_name, b.student_phone, b.student_email,
       b.student_city, b.course_name, items, newCompany, b.tax_rate || 0, b.discount || 0, b.subtotal || 0,
       b.tax_amount || 0, b.total_amount || 0, b.received_amount || 0, b.balance_amount || 0,
       b.payment_mode, b.transaction_id, b.bank_account_name, b.bank_account_number,
       b.bank_name, b.bank_ifsc, b.notes, b.receipt_date || null, number, prefix, seq, req.params.id]
    );
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/receipts/:id', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const result = await query('DELETE FROM receipts WHERE id = $1 RETURNING id', [req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: 'Receipt not found' });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/receipts/:id/pdf', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const result = await query('SELECT * FROM receipts WHERE id = $1', [req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: 'Receipt not found' });
    const r = result.rows[0];
    const receiptDate = (() => {
      if (!r.receipt_date) return new Date(r.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
      const parts = String(r.receipt_date).split('-');
      if (parts.length !== 3) return r.receipt_date;
      const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      return `${parts[2]} ${months[parseInt(parts[1], 10) - 1] || parts[1]} ${parts[0]}`;
    })();
    const pdf = await generateInvoice({
      ...r,
      items: r.items,
      date: receiptDate,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="Receipt-${r.receipt_number}.pdf"`);
    res.send(pdf);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Receipt templates
app.get('/api/receipt-templates', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const result = await query('SELECT * FROM receipt_templates ORDER BY name');
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/receipt-templates', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const b = req.body;
    const result = await query(
      `INSERT INTO receipt_templates (name, prefix, payment_mode, bank_account_name, bank_account_number, bank_name, bank_ifsc, notes, company, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [b.name, b.prefix || 'NEO', b.payment_mode, b.bank_account_name, b.bank_account_number, b.bank_name, b.bank_ifsc, b.notes, b.company || 'neoskills', req.user.id]
    );
    res.status(201).json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/receipt-templates/:id', auth(['admin']), async (req, res) => {
  try {
    await query('DELETE FROM receipt_templates WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ---------- GST Invoicing ----------
async function refreshEnrollmentStatus(enrollmentId) {
  const r = await query(`
    SELECT e.total_amount,
      COALESCE(SUM(p.amount_paid) FILTER (WHERE p.status = 'approved'), 0) as approved,
      COUNT(*) FILTER (WHERE p.status = 'pending_approval') as pending_count
    FROM enrollments e
    LEFT JOIN payments p ON p.enrollment_id = e.id
    WHERE e.id = $1
    GROUP BY e.id
  `, [enrollmentId]);
  if (!r.rows.length) return;
  const { total_amount, approved, pending_count } = r.rows[0];
  let status;
  if (Number(pending_count) > 0) status = 'waiting_approval';
  else if (parseFloat(approved) >= parseFloat(total_amount)) status = 'completed';
  else status = 'active';
  await query('UPDATE enrollments SET status = $1 WHERE id = $2', [status, enrollmentId]);
}

async function getGstSettings() {
  const r = await query('SELECT * FROM gst_settings WHERE id = 1');
  if (r.rows.length) return r.rows[0];
  await query('INSERT INTO gst_settings (id) VALUES (1)');
  return (await query('SELECT * FROM gst_settings WHERE id = 1')).rows[0];
}

const GST_DOC_TYPES = {
  invoice: { prefix: 'NS', statuses: ['unpaid', 'paid', 'cancelled', 'refunded'], defaultStatus: 'paid' },
  proforma: { prefix: 'PI', statuses: ['draft', 'sent'], defaultStatus: 'draft' },
  quotation: { prefix: 'QT', statuses: ['draft', 'sent', 'accepted', 'rejected'], defaultStatus: 'draft' },
};

function normalizeGstDocType(value) {
  const v = String(value || '').trim().toLowerCase();
  if (v === 'quotation') return 'quotation';
  if (v === 'proforma' || v === 'proforma invoice' || v === 'proforma_invoice') return 'proforma';
  return 'invoice';
}

// Payments received into these accounts are GST payments and need a tax invoice.
// Matches the dedicated GST accounts plus any account explicitly named as GST
// (while ignoring the "Non GST" credit-card account).
const GST_BANK_CONDITION = `(ba.account_number IN ('GST-ACCT', 'CARD-GST')
  OR (ba.account_name ILIKE '%GST%' AND ba.account_name NOT ILIKE '%non%GST%'))`;

function gstDocPrefix(docType, settings) {
  if (docType === 'proforma') return 'PI';
  if (docType === 'quotation') return 'QT';
  return settings?.prefix || 'NS';
}

function addDaysISO(value, days) {
  const d = new Date(value || Date.now());
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function validateCustomGstInvoiceNumber(value, excludeId = null) {
  const custom = String(value || '').trim();
  if (!custom) return null;
  const dup = await query(
    `SELECT id FROM gst_invoices WHERE LOWER(invoice_number) = LOWER($1) AND ($2::int IS NULL OR id <> $2) LIMIT 1`,
    [custom, excludeId]
  );
  if (dup.rows.length) {
    const e = new Error(`Invoice number "${custom}" already exists`);
    e.status = 409;
    throw e;
  }
  return custom;
}

async function nextGstInvoiceNumber(docType, fyLabel, settings) {
  const prefix = gstDocPrefix(docType, settings);
  const res = await query(
    `INSERT INTO gst_invoice_sequences (prefix, fiscal_year, last_sequence)
     VALUES ($1, $2, 1)
     ON CONFLICT (prefix, fiscal_year)
     DO UPDATE SET last_sequence = gst_invoice_sequences.last_sequence + 1
     RETURNING last_sequence`,
    [prefix, fyLabel]
  );
  const seq = parseInt(res.rows[0].last_sequence, 10);
  return { number: `${prefix}-${fyLabel}/${String(seq).padStart(4, '0')}`, seq, prefix };
}

function computeGstInvoice(b, settings) {
  const rate = Number(b.tax_rate) || Number(settings.tax_rate) || 18;
  const inclusive = b.tax_mode === 'inclusive';
  const exportBill = String(b.state_code || '') === '99';
  const sameState = !exportBill && (String(b.state_code || '') === String(settings.state_code || ''));
  const items = (b.items || []).map((it) => {
    const participants = Number(it.participants) || 1;
    const unit_price = Number(it.unit_price) || 0;
    return { description: it.description || '', participants, unit_price, amount: Math.round((participants * unit_price) * 100) / 100 };
  });
  const gross = items.reduce((s, it) => s + it.amount, 0);
  const g = buildGst({
    taxable: gross,
    rate,
    sameState,
    exportBill,
    inclusiveTotal: inclusive ? gross : null,
  });
  return { items, ...g, rate, sameState, exportBill };
}

async function insertGstInvoice({ body, settings, docType, invoiceDate, status, createdBy, sourceInvoiceId }) {
  const type = GST_DOC_TYPES[docType] ? docType : 'invoice';
  const date = invoiceDate || body.invoice_date || new Date();
  const fy = fiscalYearParts(date);
  const customNumber = await validateCustomGstInvoiceNumber(body.invoice_number);
  // Always consume the next auto sequence so a later auto-generated number
  // can never collide with a manually entered invoice number.
  const { number: autoNumber, seq, prefix } = await nextGstInvoiceNumber(type, fy.label, settings);
  const number = customNumber || autoNumber;
  const c = computeGstInvoice(body, settings);
  const validUntil = type === 'quotation'
    ? (body.valid_until || addDaysISO(date, 15))
    : null;

  // For GST enrollments use the bank account the money actually landed in,
  // so the invoice shows the correct (GST) account details.
  let bankName = settings.bank_account_name;
  let bankNumber = settings.bank_account_number;
  let bankIfsc = settings.bank_ifsc;
  let enrollmentRefunded = false;
  if (body.enrollment_id) {
    const enRes = await query('SELECT is_refunded FROM enrollments WHERE id = $1', [body.enrollment_id]);
    enrollmentRefunded = !!enRes.rows[0]?.is_refunded;
    const bankRes = await query(
      `SELECT ba.account_name, ba.account_number, ba.ifsc
       FROM payments p JOIN bank_accounts ba ON ba.id = p.bank_account_id
       WHERE p.enrollment_id = $1 AND p.status = 'approved'
       ORDER BY p.id DESC LIMIT 1`,
      [body.enrollment_id]
    );
    if (bankRes.rows.length) {
      const ba = bankRes.rows[0];
      bankName = ba.account_name || bankName;
      bankNumber = ba.account_number || bankNumber;
      bankIfsc = ba.ifsc || '';
    }
  }

  const isRefunded = type === 'invoice' && (status === 'refunded' || !!body.is_refunded || enrollmentRefunded);
  const finalStatus = isRefunded ? 'refunded' : status;
  const statusBeforeRefund = isRefunded
    ? (body.status_before_refund || (status !== 'refunded' ? status : 'paid'))
    : null;

  const result = await query(
    `INSERT INTO gst_invoices (
       invoice_number, prefix, sequence, fiscal_year, invoice_date, reference,
       student_name, company, location, city, state, state_code, customer_gstin, poc, status,
       items, sac, gst_type, cgst_rate, cgst, sgst_rate, sgst, igst_rate, igst,
       subtotal, round_off, total_amount, amount_in_words,
       supplier_gstin, supplier_address, bank_account_name, bank_account_number, bank_ifsc,
       doc_type, tax_mode, tax_rate, currency, theme_color, font_size, logo_data, terms_override,
       subject, intro_text, acceptance_text,
       enrollment_id, created_by, valid_until, source_invoice_id, is_refunded, status_before_refund
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17,$18,
       $19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45,$46,$47,$48,$49,$50
     ) RETURNING *`,
    [number, prefix, seq, fy.label, date, body.reference,
     body.student_name, body.company, body.location, body.city, body.state, body.state_code, body.customer_gstin, body.poc, finalStatus,
     JSON.stringify(c.items), body.sac || settings.sac, c.gst_type,
     c.cgstRate, c.cgst, c.sgstRate, c.sgst, c.igstRate, c.igst,
     c.subtotal, c.round_off, c.total, toWords(c.total),
     settings.gstin, settings.address, bankName, bankNumber, bankIfsc,
     type, body.tax_mode || 'exclusive', body.tax_rate || settings.tax_rate || 18,
     body.currency || 'INR', body.theme_color || '#1f4e79', body.font_size || 13, body.logo_data || null, body.terms_override || null,
     body.subject || null, body.intro_text || null, body.acceptance_text || null,
     body.enrollment_id || null, createdBy, validUntil, sourceInvoiceId || null, isRefunded, statusBeforeRefund]
  );
  const saved = result.rows[0];
  if (isRefunded && body.enrollment_id) {
    await query('UPDATE enrollments SET is_refunded = true WHERE id = $1', [body.enrollment_id]);
  }

  // A tax invoice generated from an enrollment should also produce its payment
  // receipt, so the enrollment stops showing in Pending Receipts.
  if (type === 'invoice' && saved.enrollment_id) {
    try {
      saved.receipt = await ensureEnrollmentReceipt(saved.enrollment_id, createdBy, date);
    } catch (e) {
      console.error('Auto receipt creation failed:', e.message);
    }
  }

  return saved;
}

// Creates the payment receipt for an enrollment if it does not have one yet.
async function ensureEnrollmentReceipt(enrollmentId, createdBy, receiptDate) {
  if (!enrollmentId) return null;
  const existing = await query('SELECT id FROM receipts WHERE enrollment_id = $1 LIMIT 1', [enrollmentId]);
  if (existing.rows.length) return null;

  const enRes = await query(
    `SELECT e.id, e.course_name, e.total_amount,
       s.name AS student_name, s.phone AS student_phone, s.email AS student_email, s.city AS student_city,
       COALESCE((SELECT SUM(p.amount_paid) FROM payments p
         WHERE p.enrollment_id = e.id AND p.status = 'approved'), 0) AS paid_amount,
       (SELECT row_to_json(x) FROM (
          SELECT p.payment_mode, p.transaction_id, p.payment_date,
                 ba.account_name, ba.account_number, ba.bank_name, ba.ifsc
          FROM payments p LEFT JOIN bank_accounts ba ON ba.id = p.bank_account_id
          WHERE p.enrollment_id = e.id AND p.status = 'approved'
          ORDER BY p.id DESC LIMIT 1
        ) x) AS last_payment
     FROM enrollments e JOIN students s ON s.id = e.student_id
     WHERE e.id = $1`,
    [enrollmentId]
  );
  if (!enRes.rows.length) return null;
  const en = enRes.rows[0];
  const paid = Number(en.paid_amount) || 0;
  if (paid <= 0) return null;

  const prefix = 'NEO';
  const { number, seq } = await nextReceiptNumber(prefix);
  const total = Number(en.total_amount) || 0;
  const lp = en.last_payment || {};
  const items = JSON.stringify([{
    description: en.course_name || 'Course Fee',
    qty: 1,
    rate: total,
    amount: total,
  }]);
  const result = await query(
    `INSERT INTO receipts (
       receipt_number, prefix, sequence, enrollment_id,
       student_name, student_phone, student_email, student_city, course_name,
       items, company, tax_rate, discount, subtotal, tax_amount, total_amount,
       received_amount, balance_amount, payment_mode, transaction_id,
       bank_account_name, bank_account_number, bank_name, bank_ifsc, notes,
       receipt_date, created_by
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, $14, $15,
       $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27
     ) RETURNING *`,
    [number, prefix, seq, en.id,
     en.student_name, en.student_phone, en.student_email, en.student_city, en.course_name,
     items, 'neoskills', 0, 0, total, 0, total,
     paid, Math.max(0, total - paid), lp.payment_mode, lp.transaction_id,
     lp.account_name, lp.account_number, lp.bank_name, lp.ifsc,
     'Auto-generated with GST tax invoice',
     receiptDate || new Date().toISOString().slice(0, 10), createdBy]
  );
  return result.rows[0];
}

app.get('/api/gst-settings', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    res.json(await getGstSettings());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/gst-settings', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const b = req.body;
    const result = await query(
      `UPDATE gst_settings SET
        entity_name = $1, gstin = $2, pan = $3, sac = $4, sac_description = $5,
        address = $6, website = $7, city = $8, state = $9, state_code = $10,
        phone = $11, bank_account_name = $12, bank_account_number = $13,
        bank_ifsc = $14, bank_account_type = $15, jurisdiction = $16,
        tax_rate = $17, inclusive = $18, prefix = $19, terms = $20::jsonb,
        updated_at = NOW()
       WHERE id = 1 RETURNING *`,
      [b.entity_name, b.gstin, b.pan, b.sac, b.sac_description,
       b.address, b.website, b.city, b.state, b.state_code,
       b.phone, b.bank_account_name, b.bank_account_number,
       b.bank_ifsc, b.bank_account_type, b.jurisdiction,
       b.tax_rate || 18, b.inclusive !== false, b.prefix || 'NS',
       JSON.stringify(b.terms || [])]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Settings not found' });
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/gst-invoices', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const { page = 1, limit = 20, search = '', type = '' } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);
    const conditions = [];
    const params = [];
    if (search) {
      conditions.push(`(i.invoice_number ILIKE $${params.length + 1} OR i.reference ILIKE $${params.length + 1} OR i.student_name ILIKE $${params.length + 1} OR i.company ILIKE $${params.length + 1})`);
      params.push(`%${search}%`);
    }
    if (type && GST_DOC_TYPES[type]) {
      conditions.push(`i.doc_type = $${params.length + 1}`);
      params.push(type);
    }
    if (req.user.role === 'ops') {
      conditions.push(`i.created_by NOT IN (SELECT id FROM users WHERE role = 'admin')`);
    }
    let where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    const countRes = await query(`SELECT COUNT(*) as count FROM gst_invoices i ${where}`, params);
    const result = await query(
      `SELECT i.*, u.name as created_by_name
       FROM gst_invoices i
       LEFT JOIN users u ON i.created_by = u.id
       ${where}
       ORDER BY i.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parseInt(limit), offset]
    );
    res.json({ invoices: result.rows, total: parseInt(countRes.rows[0].count), page: parseInt(page), limit: parseInt(limit) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Enrollments whose money came into a GST bank account and still need a tax
// invoice. Drives the "awaiting tax invoice" list on the Tax Invoices tab.
app.get('/api/gst-invoices/pending-enrollments', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const result = await query(`
      SELECT e.id, e.student_id, e.course_name, e.category, e.total_amount, e.status, e.created_at,
        s.name AS student_name, s.phone AS student_phone, s.email AS student_email, s.city AS student_city,
        u.name AS salesperson_name,
        COALESCE((
          SELECT SUM(p.amount_paid) FROM payments p
          WHERE p.enrollment_id = e.id AND p.status = 'approved'
        ), 0) AS paid_amount,
        GREATEST(e.total_amount - COALESCE((
          SELECT SUM(p.amount_paid) FROM payments p
          WHERE p.enrollment_id = e.id AND p.status = 'approved'
        ), 0), 0) AS pending_amount,
        lp.payment_id, lp.payment_date, lp.payment_mode, lp.last_payment_amount,
        lp.bank_account_name, lp.bank_account_number, lp.bank_name, lp.bank_ifsc,
        (SELECT i.invoice_number FROM gst_invoices i
         WHERE i.enrollment_id = e.id AND i.doc_type = 'invoice'
         ORDER BY i.id DESC LIMIT 1) AS invoice_number
      FROM enrollments e
      JOIN students s ON s.id = e.student_id
      LEFT JOIN users u ON u.id = e.sales_user_id
      JOIN LATERAL (
        SELECT p.id AS payment_id, p.payment_date, p.payment_mode, p.amount_paid AS last_payment_amount,
               ba.account_name AS bank_account_name, ba.account_number AS bank_account_number, ba.bank_name, ba.ifsc AS bank_ifsc
        FROM payments p JOIN bank_accounts ba ON ba.id = p.bank_account_id
        WHERE p.enrollment_id = e.id AND p.status = 'approved' AND ${GST_BANK_CONDITION}
        ORDER BY p.id DESC LIMIT 1
      ) lp ON true
      WHERE NOT e.is_refunded AND NOT EXISTS (
        SELECT 1 FROM gst_invoices i
        WHERE i.enrollment_id = e.id AND i.doc_type = 'invoice'
      )
      ORDER BY lp.payment_date DESC NULLS LAST, e.id DESC
    `);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/gst-invoices/:id', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const result = await query('SELECT * FROM gst_invoices WHERE id = $1', [req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: 'Invoice not found' });
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/gst-invoices', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const b = req.body;
    const settings = await getGstSettings();
    const docType = normalizeGstDocType(b.doc_type);
    const statuses = GST_DOC_TYPES[docType].statuses;
    const status = statuses.includes(b.status) ? b.status : GST_DOC_TYPES[docType].defaultStatus;
    const saved = await insertGstInvoice({
      body: b, settings, docType, invoiceDate: b.invoice_date, status, createdBy: req.user.id,
    });
    res.status(201).json(saved);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

app.put('/api/gst-invoices/:id', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const b = req.body;
    const settings = await getGstSettings();
    const existingRes = await query('SELECT * FROM gst_invoices WHERE id = $1', [req.params.id]);
    if (!existingRes.rows.length) return res.status(404).json({ error: 'Invoice not found' });
    const existing = existingRes.rows[0];
    const oldType = normalizeGstDocType(existing.doc_type);
    const docType = normalizeGstDocType(b.doc_type ?? existing.doc_type);
    const invoiceDate = b.invoice_date || existing.invoice_date;
    const fy = fiscalYearParts(invoiceDate);
    const statuses = GST_DOC_TYPES[docType].statuses;
    let status = statuses.includes(b.status)
      ? b.status
      : (statuses.includes(existing.status) ? existing.status : GST_DOC_TYPES[docType].defaultStatus);
    const isInvoice = docType === 'invoice';
    let isRefunded = isInvoice && (b.is_refunded !== undefined ? !!b.is_refunded : status === 'refunded');
    if (isRefunded) status = 'refunded';
    else if (status === 'refunded') status = b.status_before_refund || existing.status_before_refund || 'unpaid';
    const statusBeforeRefund = isRefunded
      ? (existing.status_before_refund || (existing.status !== 'refunded' ? existing.status : (b.status_before_refund || 'paid')))
      : null;
    const c = computeGstInvoice(b, settings);

    let invoiceNumber = existing.invoice_number;
    let prefix = existing.prefix;
    let sequence = existing.sequence;
    let fiscalYear = existing.fiscal_year;
    const typeOrFyChanged = docType !== oldType || fy.label !== existing.fiscal_year;
    const rawNumber = b.invoice_number === undefined ? null : String(b.invoice_number).trim();
    const typedNewNumber = !!rawNumber
      && rawNumber.toLowerCase() !== String(existing.invoice_number || '').trim().toLowerCase();
    const customNumber = typedNewNumber
      ? await validateCustomGstInvoiceNumber(rawNumber, existing.id)
      : null;
    const clearedToAuto = rawNumber === '';
    if (typeOrFyChanged || clearedToAuto) {
      const next = await nextGstInvoiceNumber(docType, fy.label, settings);
      invoiceNumber = next.number;
      prefix = next.prefix;
      sequence = next.seq;
      fiscalYear = fy.label;
    } else if (customNumber) {
      invoiceNumber = customNumber;
    }

    const validUntil = docType === 'quotation'
      ? (b.valid_until || (oldType === 'quotation' ? existing.valid_until : null) || addDaysISO(invoiceDate, 15))
      : null;

    const result = await query(
      `UPDATE gst_invoices SET
         invoice_number = $1, prefix = $2, sequence = $3, fiscal_year = $4,
         invoice_date = $5, reference = $6, student_name = $7, company = $8,
         location = $9, city = $10, state = $11, state_code = $12, customer_gstin = $13,
         poc = $14, status = $15, items = $16::jsonb, sac = $17, gst_type = $18,
         cgst_rate = $19, cgst = $20, sgst_rate = $21, sgst = $22, igst_rate = $23, igst = $24,
         subtotal = $25, round_off = $26, total_amount = $27, amount_in_words = $28,
         doc_type = $29, tax_mode = $30, tax_rate = $31, currency = $32,
         theme_color = $33, font_size = $34, logo_data = $35, terms_override = $36,
         subject = $37, intro_text = $38, acceptance_text = $39, valid_until = $40,
         enrollment_id = COALESCE($41, enrollment_id), is_refunded = $43, status_before_refund = $44
       WHERE id = $42 RETURNING *`,
      [invoiceNumber, prefix, sequence, fiscalYear,
       invoiceDate, b.reference, b.student_name, b.company,
       b.location, b.city, b.state, b.state_code, b.customer_gstin,
       b.poc, status, JSON.stringify(c.items), b.sac || settings.sac, c.gst_type,
       c.cgstRate, c.cgst, c.sgstRate, c.sgst, c.igstRate, c.igst,
       c.subtotal, c.round_off, c.total, toWords(c.total),
       docType, b.tax_mode || 'exclusive', b.tax_rate || settings.tax_rate || 18,
       b.currency || 'INR', b.theme_color || '#1f4e79', b.font_size || 13, b.logo_data || null, b.terms_override || null,
       b.subject || null, b.intro_text || null, b.acceptance_text || null,
       validUntil, b.enrollment_id || null, req.params.id, isRefunded, statusBeforeRefund]
    );
    await syncEnrollmentRefundFromInvoices({ query }, result.rows[0].enrollment_id);
    res.json(result.rows[0]);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

app.post('/api/gst-invoices/:id/refund', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const refunded = req.body?.refunded !== undefined ? !!req.body.refunded : true;
    const updated = await setInvoiceRefund(req.params.id, refunded);
    if (!updated) return res.status(404).json({ error: 'Invoice not found' });
    res.json(updated);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

app.post('/api/gst-invoices/:id/convert', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const srcRes = await query('SELECT * FROM gst_invoices WHERE id = $1', [req.params.id]);
    if (!srcRes.rows.length) return res.status(404).json({ error: 'Document not found' });
    const src = srcRes.rows[0];
    if (normalizeGstDocType(src.doc_type) === 'invoice') {
      return res.status(400).json({ error: 'Only quotations or proformas can be converted' });
    }
    const settings = await getGstSettings();
    const today = new Date().toISOString().slice(0, 10);
    const saved = await insertGstInvoice({
      body: {
        ...src,
        invoice_date: today,
        invoice_number: undefined,
        reference: src.reference || `Converted from ${src.invoice_number}`,
      },
      settings,
      docType: 'invoice',
      invoiceDate: today,
      status: 'unpaid',
      createdBy: req.user.id,
      sourceInvoiceId: src.id,
    });
    res.status(201).json(saved);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/gst-invoices/:id', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const result = await query('DELETE FROM gst_invoices WHERE id = $1 RETURNING id', [req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: 'Invoice not found' });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/gst-invoices/:id/pdf', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const result = await query('SELECT * FROM gst_invoices WHERE id = $1', [req.params.id]);
    if (!result.rows.length) return res.status(404).json({ error: 'Invoice not found' });
    const inv = result.rows[0];
    const settings = await getGstSettings();
    const docType = normalizeGstDocType(inv.doc_type);
    let refundedAmount = 0;
    if (inv.is_refunded || inv.status === 'refunded') {
      if (inv.enrollment_id) {
        const paidRes = await query(
          `SELECT COALESCE(SUM(amount_paid), 0) AS gross_paid FROM payments
           WHERE enrollment_id = $1 AND status = 'approved'`,
          [inv.enrollment_id]
        );
        refundedAmount = Number(paidRes.rows[0]?.gross_paid) || 0;
      }
      if (refundedAmount <= 0) refundedAmount = Number(inv.total_amount) || 0;
    }
    const payload = {
      ...inv,
      is_refunded: !!(inv.is_refunded || inv.status === 'refunded'),
      refunded_amount: refundedAmount,
      items: inv.items,
      currency: inv.currency || 'INR',
      doc_color: inv.theme_color || '#1f4e79',
      entity_name: settings.entity_name,
      supplier_address: inv.supplier_address || settings.address,
      phone: settings.phone,
      website: settings.website,
      pan: settings.pan,
      sac: inv.sac || settings.sac,
      sac_description: settings.sac_description,
      jurisdiction: settings.jurisdiction,
      bank_account_name: inv.bank_account_name || settings.bank_account_name,
      bank_account_number: inv.bank_account_number || settings.bank_account_number,
      bank_ifsc: inv.bank_ifsc || settings.bank_ifsc,
      bank_account_type: settings.bank_account_type,
      terms: inv.terms_override
        ? String(inv.terms_override).split('\n').map((line) => line.replace(/^\s*\d+[.)]\s*/, '')).filter(Boolean)
        : settings.terms,
    };
    const pdf = docType === 'quotation'
      ? await generateGstQuotation(payload)
      : await generateGstInvoice(payload);
    res.setHeader('Content-Type', 'application/pdf');
    const fileLabel = docType === 'quotation' ? 'Quotation' : docType === 'proforma' ? 'Proforma' : 'GST';
    res.setHeader('Content-Disposition', `attachment; filename="${fileLabel}-${inv.invoice_number}.pdf"`);
    res.send(pdf);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/dashboard/summary', auth(), async (req, res) => {
  try {
    const role = req.user.role;
    const isSeller = role === 'sales' || (role === 'hr' && req.user.can_sell);
    let userFilter = '';
    let enrollFilter = '';
    let params = [];
    if (isSeller) {
      userFilter = 'AND p.sales_user_id = $1';
      enrollFilter = 'AND e.sales_user_id = $1';
      params.push(req.user.id);
    } else if (role === 'ops' || role === 'tech_support') {
      userFilter = "AND p.sales_user_id NOT IN (SELECT id FROM users WHERE role = 'admin')";
      enrollFilter = "AND e.sales_user_id NOT IN (SELECT id FROM users WHERE role = 'admin')";
    }
    const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : new Date().toISOString().slice(0, 7);
    const prevDate = new Date(month + '-01');
    prevDate.setMonth(prevDate.getMonth() - 1);
    const prevMonth = prevDate.toISOString().slice(0, 7);
    params.push(month);
    const collectionFilter = ` AND p.collection_month = $${params.length} `;
    const createdFilter = ` AND to_char(e.created_at, 'YYYY-MM') = $${params.length} `;
    params.push(prevMonth);
    const prevCollectionFilter = ` AND p.collection_month = $${params.length} `;
    const prevCreatedFilter = ` AND to_char(e.created_at, 'YYYY-MM') = $${params.length} `;

    const kpi = await query(`
      SELECT
        (SELECT COALESCE(SUM(p.amount_paid), 0) FROM payments p WHERE p.status = 'approved' ${userFilter} ${collectionFilter}) as total_revenue,
        (SELECT COALESCE(SUM(
           GREATEST(e.total_amount - COALESCE((
             SELECT SUM(p2.amount_paid) FROM payments p2
             WHERE p2.enrollment_id = e.id AND p2.status = 'approved'
           ), 0), 0)
         ), 0)
         FROM enrollments e WHERE 1=1 ${enrollFilter} ${createdFilter}) as total_pending,
        (SELECT COUNT(*) FROM enrollments e WHERE e.status IN ('active', 'waiting_approval') ${enrollFilter} ${createdFilter}) as active_enrollments,
        (SELECT COUNT(*) FROM enrollments e WHERE 1=1 ${enrollFilter} ${createdFilter}) as total_enrollments,
        (SELECT COUNT(*) FROM enrollments e WHERE 1=1 ${enrollFilter} ${createdFilter}) as month_total_enrollments,
        (SELECT COALESCE(SUM(e.total_amount), 0) FROM enrollments e WHERE 1=1 ${enrollFilter} ${createdFilter}) as total_business,
        (SELECT COUNT(*) FROM payments p WHERE p.status = 'pending_approval' ${userFilter} ${collectionFilter}) as pending_approvals,
        (SELECT COALESCE(SUM(p.amount_paid), 0) FROM payments p WHERE p.status = 'approved' ${userFilter} ${prevCollectionFilter}) as prev_revenue,
        (SELECT COALESCE(SUM(
           GREATEST(e.total_amount - COALESCE((
             SELECT SUM(p2.amount_paid) FROM payments p2
             WHERE p2.enrollment_id = e.id AND p2.status = 'approved'
           ), 0), 0)
         ), 0)
         FROM enrollments e WHERE 1=1 ${enrollFilter} ${prevCreatedFilter}) as prev_pending,
        (SELECT COUNT(*) FROM enrollments e WHERE 1=1 ${enrollFilter} ${prevCreatedFilter}) as prev_total_enrollments,
        (SELECT COALESCE(SUM(e.total_amount), 0) FROM enrollments e WHERE 1=1 ${enrollFilter} ${prevCreatedFilter}) as prev_business
    `, params);

    res.json(kpi.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/dashboard/team', auth(['admin', 'manager', 'ops', 'sales', 'tech_support']), async (req, res) => {
  try {
    const { month } = req.query;
    const m = /^\d{4}-\d{2}$/.test(month || '') ? month : new Date().toISOString().slice(0, 7);
    const monthE = `AND to_char(e.created_at, 'YYYY-MM') = $1`;
    const monthP = `AND p.collection_month = $1`;
    const params = [m];
    const result = await query(`
      SELECT
        u.id, u.name, u.email, u.role, u.can_sell,
        (SELECT COUNT(*) FROM enrollments e WHERE e.sales_user_id = u.id ${monthE}) as deals_closed,
        (SELECT COALESCE(SUM(p.amount_paid), 0) FROM payments p WHERE p.sales_user_id = u.id AND p.status = 'approved' ${monthP}) as revenue,
        (SELECT COALESCE(SUM(
           GREATEST(e.total_amount - COALESCE((
             SELECT SUM(p2.amount_paid) FROM payments p2
             WHERE p2.enrollment_id = e.id AND p2.status = 'approved'
           ), 0), 0)
         ), 0)
         FROM enrollments e WHERE e.sales_user_id = u.id ${monthE}) as pending,
        (SELECT COUNT(*) FROM payments p WHERE p.sales_user_id = u.id AND p.status = 'pending_approval' ${monthP}) as pending_approvals,
        (SELECT COALESCE(SUM(a.connected_calls), 0) FROM attendance a
          WHERE a.user_id = u.id AND to_char(a.date, 'YYYY-MM') = $1) as connected_calls
      FROM users u
      WHERE (u.role = 'sales' OR u.can_sell = true OR u.role = 'admin') AND u.status = 'active'
      ORDER BY deals_closed DESC, revenue DESC
    `, params);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

function istTodayStr() {
  return new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// Live "Performer of the Day" for today (IST). Ranked continuously by real
// activity: new nominations (enrollments) + payments added today (pending/approved).
// No 5 PM wait and no manual daily-report dependency.
// NOTE: scope intentionally matches existing rule (role='sales', active, not removed).
// HR users with canSell can create enrollments/payments but are not included here.
app.get('/api/dashboard/performer-today', auth(), async (req, res) => {
  try {
    const day = istTodayStr();
    const result = await query(`
      WITH included AS (
        SELECT id, name FROM users
        WHERE role = 'sales' AND status = 'active' AND removed_at IS NULL
      ),
      noms AS (
        SELECT e.sales_user_id AS id, COUNT(*)::int AS nominations
        FROM enrollments e
        JOIN included u ON u.id = e.sales_user_id
        WHERE (e.created_at AT TIME ZONE 'Asia/Kolkata')::date = $1::date
        GROUP BY e.sales_user_id
      ),
      pays AS (
        SELECT p.sales_user_id AS id,
               COUNT(*)::int AS payments_added,
               COUNT(*) FILTER (WHERE p.status = 'pending_approval')::int AS pending_payments,
               COALESCE(SUM(p.amount_paid) FILTER (WHERE p.status = 'approved'), 0) AS approved_amount,
               COALESCE(SUM(p.amount_paid) FILTER (WHERE p.status = 'pending_approval'), 0) AS pending_amount
        FROM payments p
        JOIN included u ON u.id = p.sales_user_id
        WHERE (p.created_at AT TIME ZONE 'Asia/Kolkata')::date = $1::date
        GROUP BY p.sales_user_id
      ),
      calls AS (
        SELECT a.user_id AS id, COALESCE(SUM(a.connected_calls), 0)::int AS calls
        FROM attendance a
        JOIN included u ON u.id = a.user_id
        WHERE a.date = $1::date
        GROUP BY a.user_id
      )
      SELECT u.id, u.name,
             COALESCE(n.nominations, 0)::int AS nominations,
             COALESCE(p.payments_added, 0)::int AS payments_added,
             COALESCE(p.pending_payments, 0)::int AS pending_payments,
             COALESCE(p.approved_amount, 0) AS approved_amount,
             COALESCE(p.pending_amount, 0) AS pending_amount,
             COALESCE(c.calls, 0)::int AS calls
      FROM included u
      LEFT JOIN noms n ON n.id = u.id
      LEFT JOIN pays p ON p.id = u.id
      LEFT JOIN calls c ON c.id = u.id
      WHERE (COALESCE(n.nominations, 0) > 0 OR COALESCE(p.payments_added, 0) > 0 OR COALESCE(c.calls, 0) > 0)
      ORDER BY nominations DESC, payments_added DESC, pending_payments DESC, calls DESC, u.name
    `, [day]);

    const feedRes = await query(`
      SELECT e.id, e.created_at, e.course_name, e.batch_name, e.total_amount, e.status,
             s.name AS candidate_name,
             u.name AS nominated_by,
             COALESCE(ap.paid_amount, 0) AS paid_amount,
             GREATEST(e.total_amount - COALESCE(ap.paid_amount, 0), 0) AS balance_amount
      FROM enrollments e
      JOIN users u ON u.id = e.sales_user_id
      JOIN students s ON s.id = e.student_id
      LEFT JOIN (
        SELECT enrollment_id, COALESCE(SUM(amount_paid), 0) AS paid_amount
        FROM payments
        WHERE status = 'approved'
        GROUP BY enrollment_id
      ) ap ON ap.enrollment_id = e.id
      WHERE u.role = 'sales' AND u.status = 'active' AND u.removed_at IS NULL
        AND (e.created_at AT TIME ZONE 'Asia/Kolkata')::date = $1::date
      ORDER BY e.created_at DESC, e.id DESC
    `, [day]);

    const rows = result.rows.map((r) => ({
      id: r.id,
      name: String(r.name || '').trim(),
      nominations: Number(r.nominations) || 0,
      payments_added: Number(r.payments_added) || 0,
      pending_payments: Number(r.pending_payments) || 0,
      approved_amount: Number(r.approved_amount) || 0,
      pending_amount: Number(r.pending_amount) || 0,
      calls: Number(r.calls) || 0,
    }));
    const nominations_feed = feedRes.rows.map((r) => ({
      id: r.id,
      created_at: r.created_at,
      nominated_by: String(r.nominated_by || '').trim(),
      candidate_name: String(r.candidate_name || '').trim(),
      course_name: r.course_name || '',
      batch_name: r.batch_name || '',
      total_amount: Number(r.total_amount) || 0,
      amount_paid: Number(r.paid_amount) || 0,
      balance: Number(r.balance_amount) || 0,
      status: r.status || '',
    }));
    // When there is no activity today, surface the most recent active
    // counsellor so the card is never empty. Today's totals/rows stay truthful.
    let lastActivity = null;
    if (!rows.length) {
      const lastRes = await query(`
        SELECT name, activity_type, at FROM (
          SELECT u.name, 'nomination' AS activity_type, e.created_at AS at
          FROM enrollments e
          JOIN users u ON u.id = e.sales_user_id
          WHERE u.role = 'sales' AND u.status = 'active' AND u.removed_at IS NULL
          UNION ALL
          SELECT u.name, 'payment' AS activity_type, p.created_at AS at
          FROM payments p
          JOIN users u ON u.id = p.sales_user_id
          WHERE u.role = 'sales' AND u.status = 'active' AND u.removed_at IS NULL
        ) latest
        ORDER BY at DESC
        LIMIT 1
      `);
      if (lastRes.rows.length) {
        const last = lastRes.rows[0];
        lastActivity = {
          name: String(last.name || '').trim(),
          activity_type: last.activity_type,
          at: last.at,
          date: new Date(new Date(last.at).getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10),
        };
      }
    }

    res.json({
      date: day,
      total_nominations: nominations_feed.length,
      total_payments_added: rows.reduce((s, r) => s + r.payments_added, 0),
      total_payments_pending: rows.reduce((s, r) => s + r.pending_payments, 0),
      total_approved_amount: rows.reduce((s, r) => s + r.approved_amount, 0),
      total_pending_amount: rows.reduce((s, r) => s + r.pending_amount, 0),
      total_calls: rows.reduce((s, r) => s + r.calls, 0),
      active_counsellors: rows.filter((r) => r.nominations > 0 || r.payments_added > 0 || r.calls > 0).length,
      last_activity: lastActivity,
      rows,
      nominations_feed,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Daily shortlist of counsellors who need a management review. Based on live
// today's call log/nominations plus this month's performance. Only actual
// counsellors (role "sales") are considered; route is management-only.
app.get('/api/dashboard/review-needed', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const day = istTodayStr();
    const month = day.slice(0, 7);
    const m = Number(day.slice(5, 7));
    const y = Number(day.slice(0, 4));
    const dayLabel = new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', {
      day: '2-digit', month: 'short', timeZone: 'UTC',
    });
    const result = await query(`
      SELECT u.id, u.name, u.role,
        (SELECT COUNT(*) FROM enrollments e
          WHERE e.sales_user_id = u.id AND to_char(e.created_at, 'YYYY-MM') = $1)::int AS deals,
        (SELECT COALESCE(SUM(p.amount_paid), 0) FROM payments p
          WHERE p.sales_user_id = u.id AND p.status = 'approved' AND p.collection_month = $1) AS revenue,
        (SELECT COALESCE(SUM(a.connected_calls), 0) FROM attendance a
          WHERE a.user_id = u.id AND to_char(a.date, 'YYYY-MM') = $1)::int AS calls,
        (SELECT COALESCE(SUM(a.connected_calls), 0) FROM attendance a
          WHERE a.user_id = u.id AND a.date = $2::date)::int AS calls_day,
        (SELECT COUNT(*) FROM enrollments e
          WHERE e.sales_user_id = u.id AND (e.created_at AT TIME ZONE 'Asia/Kolkata')::date = $2::date)::int AS nominations_day,
        (SELECT COUNT(*) FROM payments p
          WHERE p.sales_user_id = u.id AND (p.created_at AT TIME ZONE 'Asia/Kolkata')::date = $2::date)::int AS payments_day,
        (SELECT COUNT(*) FROM payments p
          WHERE p.sales_user_id = u.id AND p.status = 'pending_approval' AND p.collection_month = $1)::int AS pending_approvals,
        (SELECT COUNT(*) FROM attendance a
          WHERE a.user_id = u.id AND to_char(a.date, 'YYYY-MM') = $1 AND a.late_login = true)::int AS late_logins,
        (SELECT t.target_amount FROM sales_targets t
          WHERE t.user_id = u.id AND t.month = $3 AND t.year = $4 LIMIT 1) AS target
      FROM users u
      WHERE u.role = 'sales'
        AND u.status = 'active' AND u.removed_at IS NULL
    `, [month, day, m, y]);

    const rows = result.rows.map((r) => ({
      id: r.id,
      name: String(r.name || '').trim(),
      deals: Number(r.deals) || 0,
      revenue: Number(r.revenue) || 0,
      calls: Number(r.calls) || 0,
      calls_day: Number(r.calls_day) || 0,
      nominations_day: Number(r.nominations_day) || 0,
      payments_day: Number(r.payments_day) || 0,
      pending_approvals: Number(r.pending_approvals) || 0,
      late_logins: Number(r.late_logins) || 0,
      target: r.target == null ? null : Number(r.target),
    }));

    const average = (key) => (rows.length ? rows.reduce((s, r) => s + r[key], 0) / rows.length : 0);
    const avgCalls = average('calls');
    const avgDeals = average('deals');
    const avgRevenue = average('revenue');

    const gap = (value, avg) => (avg > 0 ? Math.max(-0.5, Math.min(1.5, (avg - value) / avg)) : 0);
    const money = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

    const scored = rows.map((r) => {
      const reasons = [];
      if (r.nominations_day === 0) reasons.push(`No nominations today (${dayLabel})`);
      if (r.payments_day === 0) reasons.push(`No payments added today (${dayLabel})`);
      if (r.calls_day === 0) reasons.push(`No calls logged today (${dayLabel})`);
      if (avgDeals > 0 && r.deals < avgDeals) reasons.push(`${r.deals} nominations vs avg ${Math.round(avgDeals)} this month`);
      if (avgRevenue > 0 && r.revenue < avgRevenue) reasons.push(`Low business ${money(r.revenue)} vs ${money(avgRevenue)}`);
      if (r.pending_approvals > 0) reasons.push(`${r.pending_approvals} payment approval${r.pending_approvals === 1 ? '' : 's'} pending`);
      if (r.late_logins >= 3) reasons.push(`${r.late_logins} late logins this month`);
      if (r.target && r.deals / r.target < 0.5) {
        reasons.push(`${Math.round((r.deals / r.target) * 100)}% of monthly target`);
      }
      if (!reasons.length) reasons.push('Below team average on activity');

      const score = gap(r.calls, avgCalls) * 0.15
        + gap(r.deals, avgDeals) * 0.30
        + gap(r.revenue, avgRevenue) * 0.20
        + (r.nominations_day === 0 ? 0.15 : 0)
        + (r.payments_day === 0 ? 0.10 : 0)
        + (r.calls_day === 0 ? 0.08 : 0)
        + (r.deals === 0 ? 0.05 : 0)
        + (r.late_logins >= 3 ? 0.04 : 0)
        + (r.pending_approvals >= 3 ? 0.04 : 0);

      return { ...r, reasons, score, flagged: reasons.some((x) => !x.startsWith('Below team average on activity')) || score > 0 };
    }).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

    // Return every counsellor who meets an existing flagging reason (not just top 4).
    // Fallback: keep top 4 if no explicit flags exist (preserves prior behaviour).
    const flagged = scored.filter((r) => r.flagged && !(r.reasons.length === 1 && r.reasons[0] === 'Below team average on activity'));
    const rowsOut = flagged.length ? flagged : scored.slice(0, 4);

    res.json({
      date: day,
      month,
      day_label: dayLabel,
      averages: {
        calls: Math.round(avgCalls),
        deals: Math.round(avgDeals),
        revenue: Math.round(avgRevenue),
      },
      rows: rowsOut,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/dashboard/trends', auth(), async (req, res) => {
  try {
    const role = req.user.role;
    let userFilter = '';
    let params = [];
    if (role === 'sales') {
      userFilter = 'AND p.sales_user_id = $1';
      params.push(req.user.id);
    }

    // Optional month anchor: return the 12 months ending at that month so the
    // dashboard's month selector also drives the trend chart.
    let rangeFilter = '';
    if (/^\d{4}-\d{2}$/.test(req.query.month || '')) {
      const end = req.query.month;
      const d = new Date(end + '-01');
      d.setMonth(d.getMonth() - 11);
      const start = d.toISOString().slice(0, 7);
      params.push(start);
      const startP = `$${params.length}`;
      params.push(end);
      const endP = `$${params.length}`;
      rangeFilter = `AND p.collection_month BETWEEN ${startP} AND ${endP}`;
    }

    const result = await query(`
      SELECT
        collection_month as month,
        COALESCE(SUM(p.amount_paid) FILTER (WHERE p.status = 'approved'), 0) as revenue,
        COUNT(DISTINCT p.enrollment_id) FILTER (WHERE p.status = 'approved') as deals
      FROM payments p
      WHERE 1=1 ${userFilter} ${rangeFilter}
      GROUP BY collection_month
      ORDER BY collection_month DESC
      LIMIT 12
    `, params);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/dashboard/source-analytics', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : null;
    const params = [];
    let dateFilter = '';
    if (month) {
      params.push(month);
      dateFilter = `AND to_char(e.created_at, 'YYYY-MM') = $1`;
    }
    const roleFilter = req.user.role === 'ops'
      ? "AND e.sales_user_id NOT IN (SELECT id FROM users WHERE role = 'admin')"
      : '';
    const result = await query(`
      SELECT COALESCE(NULLIF(TRIM(e.source), ''), 'Not recorded') as source,
             COUNT(*) as count, COUNT(DISTINCT e.id) as enrollments,
             COALESCE(SUM(e.total_amount), 0) as amount
      FROM enrollments e
      WHERE 1=1 ${dateFilter} ${roleFilter}
      GROUP BY 1
      ORDER BY amount DESC, count DESC
    `, params);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/dashboard/pending-collections', auth(), async (req, res) => {
  try {
    const role = req.user.role;
    const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : new Date().toISOString().slice(0, 7);
    let salesFilter = '';
    let params = [];
    if (role === 'sales') {
      salesFilter = `AND e.sales_user_id = $${params.length + 1}`;
      params.push(req.user.id);
    } else if (role === 'ops') {
      salesFilter = `AND e.sales_user_id NOT IN (SELECT id FROM users WHERE role = 'admin')`;
    }
    params.push(month);
    const monthFilter = ` AND to_char(e.created_at, 'YYYY-MM') = $${params.length} `;
    const result = await query(`
      SELECT e.id as enrollment_id, s.name as student_name, s.phone as student_phone,
             s.email as student_email, s.city as student_city, e.course_name, e.batch_name,
             u.name as salesperson_name, e.total_amount,
             COALESCE((
               SELECT SUM(p2.amount_paid) FROM payments p2
               WHERE p2.enrollment_id = e.id AND p2.status = 'approved'
             ), 0) as paid_amount,
             GREATEST(e.total_amount - COALESCE((
               SELECT SUM(p2.amount_paid) FROM payments p2
               WHERE p2.enrollment_id = e.id AND p2.status = 'approved'
             ), 0), 0) as pending_amount
      FROM enrollments e
      JOIN students s ON e.student_id = s.id
      JOIN users u ON e.sales_user_id = u.id
      WHERE 1=1 ${salesFilter} ${monthFilter}
        AND GREATEST(e.total_amount - COALESCE((
             SELECT SUM(p2.amount_paid) FROM payments p2
             WHERE p2.enrollment_id = e.id AND p2.status = 'approved'
           ), 0), 0) > 0
      ORDER BY pending_amount DESC, e.created_at DESC
    `, params);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/targets', auth(), async (req, res) => {
  try {
    const { month, year, user_id } = req.query;
    const m = month || new Date().getMonth() + 1;
    const y = year || new Date().getFullYear();
    let sql = `SELECT t.*, u.name as user_name
               FROM sales_targets t JOIN users u ON u.id = t.user_id
               WHERE t.month = $1 AND t.year = $2`;
    const params = [m, y];
    if (user_id) {
      sql += ' AND t.user_id = $3';
      params.push(user_id);
    }
    sql += ' ORDER BY u.name';
    const result = await query(sql, params);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/targets', auth(), async (req, res) => {
  try {
    const { month, year, target_amount, user_id } = req.body;
    const m = month || new Date().getMonth() + 1;
    const y = year || new Date().getFullYear();
    const target = parseFloat(target_amount);
    if (!target || target <= 0) return res.status(400).json({ error: 'Target amount must be greater than 0' });
    const isManager = ['admin', 'manager', 'ops'].includes(req.user.role);
    const uid = isManager && user_id ? user_id : req.user.id;
    const result = await query(
      `INSERT INTO sales_targets (user_id, month, year, target_amount)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, month, year) DO UPDATE SET target_amount = $4
       RETURNING *`,
      [uid, m, y, target]
    );
    res.status(201).json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/targets/:id', auth(['admin', 'manager']), async (req, res) => {
  try {
    await query('DELETE FROM sales_targets WHERE id = $1', [req.params.id]);
    res.json({ message: 'Target deleted' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const ATTENDANCE_EXCLUDED_IDS = [13];
const ATTENDANCE_REPORT_IDS = [4, 13, 19, 12];
const ATTENDANCE_MONTHLY_IDS = [4, 13];
const canViewAttendanceGrid = (user) => user?.role === 'admin' || ATTENDANCE_MONTHLY_IDS.includes(user?.id);
const ATTENDANCE_EOD_HOUR = 23;
const ATTENDANCE_EOD_MINUTE = 59;
const HIRING_IDS = [19];
const BROADCAST_IDS = [14];
const LEAVE_MANAGER_ROLES = ['admin', 'manager', 'hr'];
const PLANNED_LEAVE_TYPES = ['planned', 'casual', 'sick', 'unpaid', 'other'];

async function settleEodLeaves(dateStr) {
  const d = dateStr || new Date().toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  if (d > today) return;
  if (d === today) {
    const now = new Date();
    if (now.getHours() < ATTENDANCE_EOD_HOUR || (now.getHours() === ATTENDANCE_EOD_HOUR && now.getMinutes() < ATTENDANCE_EOD_MINUTE)) return;
  }
  await query(
    `INSERT INTO attendance (user_id, date, status)
     SELECT u.id, $1::date, 'on_leave'
     FROM users u
     WHERE u.status = 'active' AND u.id <> ALL($2)
       AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.user_id = u.id AND a.date = $1::date)`,
    [d, ATTENDANCE_EXCLUDED_IDS]
  );
}

function isLeaveManager(user) {
  return LEAVE_MANAGER_ROLES.includes(user?.role);
}

function isValidDateStr(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function parseLeaveInput(body) {
  const { user_id, start_date, end_date, leave_type = 'planned', reason } = body || {};
  if (!isValidDateStr(start_date) || !isValidDateStr(end_date))
    return { error: 'Valid start and end dates are required' };
  if (end_date < start_date)
    return { error: 'End date cannot be before the start date' };
  const days = Math.round((new Date(`${end_date}T00:00:00Z`) - new Date(`${start_date}T00:00:00Z`)) / 86400000) + 1;
  if (days > 120) return { error: 'A planned leave cannot be longer than 120 days' };
  if (!PLANNED_LEAVE_TYPES.includes(leave_type))
    return { error: 'Invalid leave type' };
  const trimmedReason = typeof reason === 'string' ? reason.trim().slice(0, 500) : '';
  return {
    user_id: user_id ? parseInt(user_id, 10) : null,
    start_date,
    end_date,
    leave_type,
    reason: trimmedReason || null,
  };
}

async function releasePlannedLeaveAttendance(run, leaveId) {
  await run(
    `DELETE FROM attendance
     WHERE planned_leave_id = $1 AND punch_in IS NULL AND status = 'on_leave'`,
    [leaveId]
  );
}

async function applyPlannedLeaveAttendance(run, leave) {
  await run(
    `INSERT INTO attendance (user_id, date, status, planned_leave_id)
     SELECT $1::integer, d::date, 'on_leave', $4::integer
     FROM generate_series($2::date, $3::date, interval '1 day') AS d
     ON CONFLICT (user_id, date) DO UPDATE
       SET status = 'on_leave',
           planned_leave_id = $4::integer
       WHERE attendance.punch_in IS NULL
         AND COALESCE(attendance.status, '') <> 'holiday'`,
    [leave.user_id, leave.start_date, leave.end_date, leave.id]
  );
}

async function findPlannedLeaveOverlap(run, userId, startDate, endDate, excludeId = 0) {
  const result = await run(
    `SELECT to_char(start_date, 'YYYY-MM-DD') AS start_date,
            to_char(end_date, 'YYYY-MM-DD') AS end_date
     FROM planned_leaves
     WHERE user_id = $1 AND id <> $2
       AND start_date <= $4::date AND end_date >= $3::date
     LIMIT 1`,
    [userId, excludeId, startDate, endDate]
  );
  return result.rows[0] || null;
}

const PLANNED_LEAVE_SELECT = `
  SELECT pl.id, pl.user_id, pl.leave_type, pl.reason, pl.created_by, pl.created_at,
         to_char(pl.start_date, 'YYYY-MM-DD') AS start_date,
         to_char(pl.end_date, 'YYYY-MM-DD') AS end_date,
         u.name, u.role, cb.name AS created_by_name
  FROM planned_leaves pl
  JOIN users u ON u.id = pl.user_id
  LEFT JOIN users cb ON cb.id = pl.created_by`;

function hiringOnly(req, res, next) {
  if (!HIRING_IDS.includes(req.user.id) && req.user.account_role !== 'tech_support' && req.user.role !== 'admin')
    return res.status(403).json({ error: 'Not authorized' });
  next();
}

app.get('/api/attendance/status', auth(), async (req, res) => {
  // Attendance status changes during the day and is user-specific. Avoid a
  // browser or proxy replaying yesterday's Late Login state after refresh.
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  try {
    const { date } = req.query;
    const d = date || istDateStr();
    const result = await query(
      `SELECT a.id, a.punch_in, a.punch_out, a.status, a.break_start, a.break_end,
              a.total_break_minutes, a.connected_calls, a.nominations, a.summary, a.late_login,
              wm.mode AS work_mode
       FROM attendance a
       LEFT JOIN work_modes wm ON wm.user_id = a.user_id AND wm.date = a.date
       WHERE a.user_id = $1 AND a.date = $2`,
      [req.user.id, d]
    );
    let row = result.rows[0] || null;
    if (!row) {
      // The person may have answered the work-mode prompt before punching in.
      const wm = await query('SELECT mode FROM work_modes WHERE user_id = $1 AND date = $2', [req.user.id, d]);
      if (wm.rows.length) row = { work_mode: wm.rows[0].mode };
    }
    res.json(row);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/attendance/punch-in', auth(), async (req, res) => {
  try {
    if (ATTENDANCE_EXCLUDED_IDS.includes(req.user.id))
      return res.status(403).json({ error: 'Punch in not available' });
    const d = istDateStr();
    const now = new Date().toISOString();
    const result = await query(
      `INSERT INTO attendance (user_id, date, punch_in)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, date) DO UPDATE SET punch_in = COALESCE(attendance.punch_in, $3)
       RETURNING id, punch_in, punch_out, connected_calls, nominations, summary`,
      [req.user.id, d, now]
    );
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/attendance/punch-out', auth(), async (req, res) => {
  try {
    if (ATTENDANCE_EXCLUDED_IDS.includes(req.user.id))
      return res.status(403).json({ error: 'Punch out not available' });
    const d = istDateStr();
    const now = new Date().toISOString();
    const { connected_calls, nominations, summary } = req.body || {};
    const result = await query(
      `INSERT INTO attendance (user_id, date, punch_out, connected_calls, nominations, summary)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, date) DO UPDATE
         SET punch_out = $3,
             connected_calls = $4,
             nominations = $5,
             summary = $6
       RETURNING id, punch_in, punch_out, connected_calls, nominations, summary`,
      [req.user.id, d, now, parseInt(connected_calls, 10) || 0, parseInt(nominations, 10) || 0, summary || null]
    );
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/attendance/action', auth(), async (req, res) => {
  try {
    if (ATTENDANCE_EXCLUDED_IDS.includes(req.user.id))
      return res.status(403).json({ error: 'Not available' });
    const { action, connected_calls, nominations, summary, late_login, login_time } = req.body || {};
    const d = istDateStr();
    const now = new Date().toISOString();
    const cols = 'id, punch_in, punch_out, status, break_start, break_end, total_break_minutes, connected_calls, nominations, summary, late_login';
    let sql, params;
    if (action === 'punch_in') {
      sql = `INSERT INTO attendance (user_id, date, punch_in, status, break_start, break_end, total_break_minutes, late_login)
             VALUES ($1, $2, $3, 'punch_in', NULL, NULL, 0, $4)
             ON CONFLICT (user_id, date) DO UPDATE
               SET status = 'punch_in',
                   punch_in = COALESCE(attendance.punch_in, $3),
                   break_start = NULL,
                   break_end = NULL,
                   total_break_minutes = COALESCE(attendance.total_break_minutes, 0),
                   late_login = $4
              RETURNING ${cols}`;
      let loginTs = now;
      if (login_time) {
        const t = new Date(login_time);
        if (!Number.isNaN(t.getTime()) && t.getTime() <= Date.now() + 5 * 60 * 1000) loginTs = t.toISOString();
      }
      params = [req.user.id, d, loginTs, !!late_login];
    } else if (action === 'on_break' || action === 'on_leave') {
      sql = `INSERT INTO attendance (user_id, date, status, break_start)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (user_id, date) DO UPDATE
               SET status = $3,
                   break_start = COALESCE(attendance.break_start, $4)
             RETURNING ${cols}`;
      params = [req.user.id, d, action, now];
    } else if (action === 'resume') {
      sql = `INSERT INTO attendance (user_id, date, status, break_end, total_break_minutes)
             VALUES ($1, $2, 'punch_in', $3, 0)
             ON CONFLICT (user_id, date) DO UPDATE
               SET status = 'punch_in',
                   break_end = $3,
                   total_break_minutes = COALESCE(attendance.total_break_minutes, 0) +
                     COALESCE(GREATEST(ROUND(EXTRACT(EPOCH FROM ($3 - attendance.break_start)::interval) / 60), 0), 0),
                   break_start = NULL
             RETURNING ${cols}`;
      params = [req.user.id, d, now];
    } else if (action === 'early_logout' || action === 'punch_out') {
      sql = `INSERT INTO attendance (user_id, date, punch_out, status, break_end, connected_calls, nominations, summary, total_break_minutes)
             VALUES ($1, $2, $3, $4, $3, $5, $6, $7, 0)
             ON CONFLICT (user_id, date) DO UPDATE
               SET punch_out = $3,
                   status = $4,
                   break_end = COALESCE(attendance.break_end, $3),
                   total_break_minutes = COALESCE(attendance.total_break_minutes, 0) +
                     CASE WHEN attendance.break_start IS NOT NULL
                       THEN COALESCE(GREATEST(ROUND(EXTRACT(EPOCH FROM ($3 - attendance.break_start)::interval) / 60), 0), 0)
                       ELSE 0 END,
                   break_start = NULL,
                   connected_calls = $5,
                   nominations = $6,
                   summary = $7
             RETURNING ${cols}`;
      params = [req.user.id, d, now, action, parseInt(connected_calls, 10) || 0, parseInt(nominations, 10) || 0, summary || null];
    } else {
      return res.status(400).json({ error: 'Invalid action' });
    }
    const result = await query(sql, params);
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Daily 5 PM report: counsellors/salespeople submit today's connected calls and
// nominations. This feeds the live "Performer of the Day" and "Review Needed"
// dashboard cards so managers can act after 5 PM IST.
app.post('/api/attendance/daily-report', auth(), async (req, res) => {
  try {
    if (ATTENDANCE_EXCLUDED_IDS.includes(req.user.id))
      return res.status(403).json({ error: 'Not available' });
    const { connected_calls, nominations } = req.body || {};
    const calls = Math.max(0, parseInt(connected_calls, 10) || 0);
    const noms = Math.max(0, parseInt(nominations, 10) || 0);
    const d = istDateStr();
    const result = await query(
      `INSERT INTO attendance (user_id, date, connected_calls, nominations)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, date) DO UPDATE
         SET connected_calls = $3,
             nominations = $4
       RETURNING id, user_id, date, connected_calls, nominations`,
      [req.user.id, d, calls, noms]
    );
    const row = result.rows[0];
    res.json({
      ...row,
      date: typeof row.date === 'string' ? row.date.slice(0, 10) : new Date(row.date).toISOString().slice(0, 10),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/attendance/update', auth(), async (req, res) => {
  try {
    if (!canViewAttendanceGrid(req.user))
      return res.status(403).json({ error: 'Not authorized' });
    const { user_id, date, punch_in, punch_out, status, late_login } = req.body || {};
    if (!user_id || !/^\d{4}-\d{2}-\d{2}$/.test(date || ''))
      return res.status(400).json({ error: 'user_id and date are required' });
    const allowed = ['punch_in', 'on_break', 'on_leave', 'early_logout', 'punch_out'];
    let st = allowed.includes(status) ? status : null;
    if (!st && punch_in) st = punch_out ? 'punch_out' : 'punch_in';
    if (!punch_in && st !== 'on_leave')
      return res.status(400).json({ error: 'Login time is required (or set status to On Leave)' });
    const result = await query(
      `INSERT INTO attendance (user_id, date, punch_in, punch_out, status, late_login)
       VALUES ($1, $2::date, $3::timestamptz, $4::timestamptz, $5, $6)
       ON CONFLICT (user_id, date) DO UPDATE
         SET punch_in = EXCLUDED.punch_in,
             punch_out = EXCLUDED.punch_out,
             status = EXCLUDED.status,
             late_login = EXCLUDED.late_login
       RETURNING user_id, date, punch_in, punch_out, status, late_login`,
      [user_id, date, punch_in || null, punch_out || null, st, !!late_login]
    );
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/attendance/monthly', auth(), async (req, res) => {
  try {
    if (!canViewAttendanceGrid(req.user))
      return res.status(403).json({ error: 'Not authorized' });
    const { month } = req.query;
    const m = month || new Date().toISOString().slice(0, 7);
    const result = await query(
      `SELECT a.id, a.date, a.user_id, u.name, u.role, a.punch_in, a.punch_out, a.status,
              a.break_start, a.break_end, a.total_break_minutes,
              a.connected_calls, a.nominations, a.summary, a.late_login
       FROM attendance a JOIN users u ON u.id = a.user_id
       WHERE to_char(a.date, 'YYYY-MM') = $1 AND a.user_id <> ALL($2)
       ORDER BY a.date, u.name`,
      [m, ATTENDANCE_EXCLUDED_IDS]
    );
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/attendance/export', auth(), async (req, res) => {
  try {
    if (!canViewAttendanceGrid(req.user))
      return res.status(403).json({ error: 'Not authorized' });
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month || '')
      ? req.query.month
      : new Date().toISOString().slice(0, 7);
    const [rowsRes, usersRes] = await Promise.all([
      query(
        `SELECT a.date, a.user_id, u.name, u.role, a.punch_in, a.punch_out, a.status, a.late_login,
                a.total_break_minutes, a.connected_calls, a.nominations, a.summary
         FROM attendance a JOIN users u ON u.id = a.user_id
         WHERE to_char(a.date, 'YYYY-MM') = $1 AND a.user_id <> ALL($2)
         ORDER BY a.date, u.name`,
        [month, ATTENDANCE_EXCLUDED_IDS]
      ),
      query(
        `SELECT id, name, role FROM users
         WHERE status = 'active' AND id <> ALL($1)
         ORDER BY name`,
        [ATTENDANCE_EXCLUDED_IDS]
      ),
    ]);
    const buffer = await getAttendanceWorkbookBuilder()(month, rowsRes.rows, usersRes.rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="attendance-${month}.xlsx"`);
    res.send(buffer);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/attendance/daily', auth(), async (req, res) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const isFull = canViewAttendanceGrid(req.user);
    const d = req.query.date || today;
    if (!isFull && d !== today) return res.status(403).json({ error: 'Not authorized' });
    await settleEodLeaves(d);
    const result = await query(
      `SELECT u.id AS user_id, u.name, u.role,
              a.punch_in, a.punch_out, a.status, a.late_login,
              a.break_start, a.break_end, a.total_break_minutes,
              a.connected_calls, a.nominations, wm.mode AS work_mode
       FROM users u
       LEFT JOIN attendance a ON a.user_id = u.id AND a.date = $1::date
       LEFT JOIN work_modes wm ON wm.user_id = u.id AND wm.date = $1::date
       WHERE u.status = 'active' AND u.id <> ALL($2)
       ORDER BY u.name`,
      [d, ATTENDANCE_EXCLUDED_IDS]
    );
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/attendance/today', auth(), async (req, res) => {
  try {
    const d = new Date().toISOString().slice(0, 10);
    const result = await query(
      `SELECT a.user_id, u.name, u.role, a.punch_in, a.punch_out, a.status, a.late_login, a.break_start, a.total_break_minutes, a.connected_calls, a.nominations, wm.mode AS work_mode
       FROM attendance a JOIN users u ON u.id = a.user_id
       LEFT JOIN work_modes wm ON wm.user_id = a.user_id AND wm.date = a.date
       WHERE a.date = $1 AND a.user_id <> ALL($2)
       ORDER BY a.punch_in`,
      [d, ATTENDANCE_EXCLUDED_IDS]
    );
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/attendance/daily-report', auth(), async (req, res) => {
  try {
    if (req.user.role !== 'admin' && !ATTENDANCE_REPORT_IDS.includes(req.user.id))
      return res.status(403).json({ error: 'Not authorized' });
    const { from, to } = req.query;
    let sql = `
      SELECT a.date, a.user_id, u.name, a.punch_in, a.punch_out, a.status, a.late_login, a.break_start, a.break_end, a.total_break_minutes, a.connected_calls, a.nominations, a.summary
      FROM attendance a JOIN users u ON u.id = a.user_id
      WHERE a.user_id <> ALL($1)`;
    const params = [ATTENDANCE_EXCLUDED_IDS];
    if (from && to) {
      sql += ` AND a.date BETWEEN $2 AND $3`;
      params.push(from, to);
    }
    sql += ` ORDER BY a.date DESC, u.name`;
    const result = await query(sql, params);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/planned-leaves', auth(), async (req, res) => {
  try {
    const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : istMonthStr();
    const params = [`${month}-01`];
    let where = `pl.start_date < ($1::date + INTERVAL '1 month') AND pl.end_date >= $1::date`;
    // The leave calendar is shared: everyone can see who is on leave.
    // Only managers can narrow it down to one team member.
    if (isLeaveManager(req.user)) {
      const filterId = parseInt(req.query.user_id, 10);
      if (filterId) {
        params.push(filterId);
        where += ` AND pl.user_id = $${params.length}`;
      }
    }
    const result = await query(
      `${PLANNED_LEAVE_SELECT} WHERE ${where} ORDER BY pl.start_date, pl.end_date, u.name`,
      params
    );
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/planned-leaves', auth(), async (req, res) => {
  try {
    const input = parseLeaveInput(req.body);
    if (input.error) return res.status(400).json({ error: input.error });
    const targetId = isLeaveManager(req.user) && input.user_id ? input.user_id : req.user.id;
    const target = await query(
      "SELECT id FROM users WHERE id = $1 AND status IN ('active', 'on_leave')",
      [targetId]
    );
    if (!target.rows.length) return res.status(404).json({ error: 'Team member not found' });
    const overlap = await findPlannedLeaveOverlap(query, targetId, input.start_date, input.end_date);
    if (overlap)
      return res.status(409).json({
        error: `Overlaps an existing planned leave (${overlap.start_date} to ${overlap.end_date})`,
      });

    const created = await withTransaction(async (client) => {
      const run = (sql, params) => client.query(sql, params);
      const inserted = await run(
        `INSERT INTO planned_leaves (user_id, start_date, end_date, leave_type, reason, created_by)
         VALUES ($1, $2::date, $3::date, $4, $5, $6)
         RETURNING id`,
        [targetId, input.start_date, input.end_date, input.leave_type, input.reason, req.user.id]
      );
      const leave = {
        id: inserted.rows[0].id,
        user_id: targetId,
        start_date: input.start_date,
        end_date: input.end_date,
      };
      await applyPlannedLeaveAttendance(run, leave);
      const row = await run(`${PLANNED_LEAVE_SELECT} WHERE pl.id = $1`, [leave.id]);
      return row.rows[0];
    });
    res.status(201).json(created);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/planned-leaves/:id', auth(), async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: 'Invalid planned leave' });
    const existing = await query('SELECT * FROM planned_leaves WHERE id = $1', [id]);
    if (!existing.rows.length) return res.status(404).json({ error: 'Planned leave not found' });
    const leave = existing.rows[0];
    if (!isLeaveManager(req.user) && leave.user_id !== req.user.id)
      return res.status(403).json({ error: 'Not authorized' });

    const input = parseLeaveInput(req.body);
    if (input.error) return res.status(400).json({ error: input.error });
    const targetId = isLeaveManager(req.user) && input.user_id ? input.user_id : leave.user_id;
    const target = await query(
      "SELECT id FROM users WHERE id = $1 AND status IN ('active', 'on_leave')",
      [targetId]
    );
    if (!target.rows.length) return res.status(404).json({ error: 'Team member not found' });
    const overlap = await findPlannedLeaveOverlap(query, targetId, input.start_date, input.end_date, id);
    if (overlap)
      return res.status(409).json({
        error: `Overlaps an existing planned leave (${overlap.start_date} to ${overlap.end_date})`,
      });

    const updated = await withTransaction(async (client) => {
      const run = (sql, params) => client.query(sql, params);
      await releasePlannedLeaveAttendance(run, id);
      await run(
        `UPDATE planned_leaves
         SET user_id = $1, start_date = $2::date, end_date = $3::date,
             leave_type = $4, reason = $5, updated_at = NOW()
         WHERE id = $6`,
        [targetId, input.start_date, input.end_date, input.leave_type, input.reason, id]
      );
      await applyPlannedLeaveAttendance(run, {
        id,
        user_id: targetId,
        start_date: input.start_date,
        end_date: input.end_date,
      });
      const row = await run(`${PLANNED_LEAVE_SELECT} WHERE pl.id = $1`, [id]);
      return row.rows[0];
    });
    res.json(updated);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/planned-leaves/:id', auth(), async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: 'Invalid planned leave' });
    const existing = await query('SELECT user_id FROM planned_leaves WHERE id = $1', [id]);
    if (!existing.rows.length) return res.status(404).json({ error: 'Planned leave not found' });
    if (!isLeaveManager(req.user) && existing.rows[0].user_id !== req.user.id)
      return res.status(403).json({ error: 'Not authorized' });

    await withTransaction(async (client) => {
      const run = (sql, params) => client.query(sql, params);
      await releasePlannedLeaveAttendance(run, id);
      await run('DELETE FROM planned_leaves WHERE id = $1', [id]);
    });
    res.json({ message: 'Planned leave removed' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/dashboard/hr-overview', auth(), async (req, res) => {
  try {
    const isHR = req.user.role === 'hr';
    if (!isHR) return res.status(403).json({ error: 'HR only' });
    const [teamRes, tasksRes, enrollmentsRes, recentActivity] = await Promise.all([
      query(`SELECT id, name, email, role, status, phone, city, created_at FROM users WHERE role IN ('sales','manager','admin','ops','hr','tech_support') ORDER BY name`),
      query(`SELECT status, COUNT(*) as count FROM tasks GROUP BY status`),
      query(`SELECT COUNT(*) as total, COUNT(*) FILTER (WHERE status = 'active') as active, COUNT(*) FILTER (WHERE status = 'completed') as completed FROM enrollments`),
      query(`SELECT ta.*, u.name as user_name FROM task_activities ta LEFT JOIN users u ON u.id = ta.user_id ORDER BY ta.created_at DESC LIMIT 20`),
    ]);
    res.json({
      team: teamRes.rows,
      tasks: tasksRes.rows,
      enrollments: enrollmentsRes.rows[0],
      recentActivity: recentActivity.rows,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/hiring/overview', auth(), async (req, res) => {
  try {
    if (!HIRING_IDS.includes(req.user.id) && req.user.account_role !== 'tech_support' && req.user.role !== 'admin')
      return res.status(403).json({ error: 'Not authorized' });
    const [compan, open, cand] = await Promise.all([
      query(`SELECT c.*, (SELECT COUNT(*) FROM job_openings o WHERE o.company_id = c.id) as openings FROM hiring_companies c WHERE c.is_active = true ORDER BY c.name`),
      query(`SELECT o.*, c.name as company_name FROM job_openings o JOIN hiring_companies c ON c.id = o.company_id ORDER BY o.created_at DESC`),
      query(`SELECT cc.*, c.name as company_name, o.title as opening_title, o.company_id as opening_company_id
             FROM hiring_candidates cc
             LEFT JOIN hiring_companies c ON c.id = cc.company_id
             LEFT JOIN job_openings o ON o.id = cc.opening_id
             ORDER BY cc.created_at DESC`),
    ]);
    const openings = open.rows;
    const candidates = cand.rows;
    res.json({
      companies: compan.rows,
      openings,
      candidates,
      stats: {
        companies: compan.rows.length,
        open_openings: openings.filter((o) => o.status === 'open').length,
        total_openings: openings.length,
        candidates: candidates.length,
        screening: candidates.filter((c) => ['applied', 'screening'].includes(c.status)).length,
        shortlisted: candidates.filter((c) => c.status === 'shortlisted').length,
        forwarded: candidates.filter((c) => c.status === 'forwarded').length,
        hired: candidates.filter((c) => c.status === 'hired').length,
      },
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/hiring/companies', auth(), hiringOnly, async (req, res) => {
  try {
    const { name, contact_person, email, phone } = req.body;
    if (!name) return res.status(400).json({ error: 'Company name required' });
    const result = await query(
      `INSERT INTO hiring_companies (name, contact_person, email, phone) VALUES ($1, $2, $3, $4) RETURNING *`,
      [name, contact_person, email, phone]
    );
    res.status(201).json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/hiring/openings', auth(), hiringOnly, async (req, res) => {
  try {
    const { company_id, title, location, experience, salary, skills, openings_count, status } = req.body;
    if (!company_id || !title) return res.status(400).json({ error: 'company_id and title required' });
    const result = await query(
      `INSERT INTO job_openings (company_id, title, location, experience, salary, skills, openings_count, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [company_id, title, location, experience, salary, skills, openings_count || 1, status || 'open']
    );
    res.status(201).json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/hiring/openings/:id/status', auth(), hiringOnly, async (req, res) => {
  try {
    const { status } = req.body;
    if (!['open', 'on_hold', 'filled', 'closed'].includes(status))
      return res.status(400).json({ error: 'Invalid status' });
    const result = await query(
      `UPDATE job_openings SET status = $1 WHERE id = $2 RETURNING *`,
      [status, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Opening not found' });
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/hiring/candidates', auth(), hiringOnly, async (req, res) => {
  try {
    const { name, email, phone, resume_url, opening_id, company_id, source, status, screening_note } = req.body;
    if (!name) return res.status(400).json({ error: 'Candidate name required' });
    const result = await query(
      `INSERT INTO hiring_candidates (name, email, phone, resume_url, opening_id, company_id, source, status, screening_note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [name, email, phone, resume_url, opening_id, company_id, source, status || 'applied', screening_note]
    );
    res.status(201).json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/hiring/candidates/:id', auth(), hiringOnly, async (req, res) => {
  try {
    const { status, screening_note } = req.body;
    const result = await query(
      `UPDATE hiring_candidates SET status = $1, screening_note = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
      [status || 'applied', screening_note || null, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Candidate not found' });
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/hiring/candidates/:id/forward', auth(), hiringOnly, async (req, res) => {
  try {
    const result = await query(
      `UPDATE hiring_candidates SET status = 'forwarded', forwarded_at = NOW(), updated_at = NOW() WHERE id = $1 RETURNING *`,
      [req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Candidate not found' });
    res.json(result.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/hiring/candidates/:id', auth(), hiringOnly, async (req, res) => {
  try {
    await query('DELETE FROM hiring_candidates WHERE id = $1', [req.params.id]);
    res.json({ message: 'Deleted' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/reports/certification-nominations', auth(['admin', 'manager', 'ops', 'tech_support']), async (req, res) => {
  try {
    const { from, to, sales_user_id, granularity = 'month' } = req.query;
    if ((from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) || (to && !/^\d{4}-\d{2}-\d{2}$/.test(to)))
      return res.status(400).json({ error: 'Dates must use YYYY-MM-DD format' });
    if (from && to && from > to)
      return res.status(400).json({ error: 'Start date must be before end date' });

    const params = [];
    const conditions = ["e.status IN ('active', 'completed', 'waiting_approval')"];
    if (from) { params.push(from); conditions.push(`e.created_at::date >= $${params.length}::date`); }
    if (to) { params.push(to); conditions.push(`e.created_at::date <= $${params.length}::date`); }
    if (sales_user_id) { params.push(parseInt(sales_user_id, 10)); conditions.push(`e.sales_user_id = $${params.length}`); }
    const where = conditions.join(' AND ');
    const certification = `CASE
      WHEN e.course_name ILIKE '%pmp%' OR e.course_name ILIKE '%project management professional%' OR e.course_name ILIKE '%project management%' THEN 'PMP'
      WHEN e.course_name ILIKE '%itil%' THEN 'ITIL'
      WHEN e.course_name ILIKE '%aws%' OR e.course_name ILIKE '%amazon web services%' THEN 'AWS'
      WHEN e.course_name ILIKE '%azure%' OR e.course_name ILIKE 'az-%' THEN 'Microsoft Azure'
      WHEN e.course_name ILIKE '%google cloud%' OR e.course_name ILIKE '%gcp%' THEN 'Google Cloud'
      WHEN e.course_name ILIKE '%prince2%' OR e.course_name ILIKE '%prince 2%' THEN 'PRINCE2'
      WHEN e.course_name ILIKE '%cissp%' THEN 'CISSP'
      WHEN e.course_name ILIKE '%cisa%' THEN 'CISA'
      WHEN e.course_name ILIKE '%cism%' THEN 'CISM'
      WHEN e.course_name ILIKE '%security+%' OR e.course_name ILIKE '%cyber security%' OR e.course_name ILIKE '%cybersecurity%' THEN 'Cybersecurity'
      WHEN e.course_name ILIKE '%scrum%' OR e.course_name ILIKE '%psm%' OR e.course_name ILIKE '%csm%' THEN 'Scrum'
      WHEN e.course_name ILIKE '%six sigma%' OR e.course_name ILIKE '%six-sigma%' THEN 'Six Sigma'
      WHEN e.course_name ILIKE '%ccna%' OR e.course_name ILIKE '%ccnp%' OR e.course_name ILIKE '%cisco%' THEN 'Cisco'
      WHEN e.course_name ILIKE '%oracle%' THEN 'Oracle'
      ELSE COALESCE(NULLIF(TRIM(e.course_name), ''), 'Unspecified')
    END`;
    const totals = await query(
      `SELECT ${certification} AS certification, COUNT(*)::int AS nominations
       FROM enrollments e WHERE ${where}
       GROUP BY ${certification} ORDER BY nominations DESC, certification`,
      params
    );
    const trendBucket = granularity === 'year' ? "date_trunc('year', e.created_at)" : "date_trunc('month', e.created_at)";
    const trendFormat = granularity === 'year' ? 'YYYY' : 'YYYY-MM';
    const trend = await query(
      `SELECT to_char(${trendBucket}, '${trendFormat}') AS period,
              ${certification} AS certification, COUNT(*)::int AS nominations
       FROM enrollments e WHERE ${where}
       GROUP BY ${trendBucket}, ${certification}
       ORDER BY ${trendBucket}, certification`,
      params
    );
    const range = await query(
      `SELECT MIN(e.created_at::date)::text AS first_date, MAX(e.created_at::date)::text AS last_date,
              COUNT(*)::int AS total
       FROM enrollments e WHERE ${where}`,
      params
    );
    const pocs = await query(
      `SELECT id, TRIM(name) AS name FROM users
       WHERE role = 'sales' AND status = 'active' AND removed_at IS NULL ORDER BY TRIM(name)`
    );
    const years = await query(
      `SELECT DISTINCT EXTRACT(YEAR FROM created_at)::int AS year
       FROM enrollments
       WHERE status IN ('active', 'completed', 'waiting_approval')
       ORDER BY year DESC`
    );
    const total = Number(range.rows[0]?.total || 0);
    const start = from || range.rows[0]?.first_date;
    const end = to || range.rows[0]?.last_date;
    const months = start && end
      ? Math.max(1, (Number(end.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + Number(end.slice(5, 7)) - Number(start.slice(5, 7)) + 1)
      : 0;
    const rows = totals.rows.map((row) => ({
      ...row,
      share: total ? Math.round(Number(row.nominations) * 1000 / total) / 10 : 0,
      monthly_average: months ? Math.round(Number(row.nominations) * 10 / months) / 10 : 0,
    }));
    res.json({
      summary: {
        total_nominations: total,
        certification_count: rows.length,
        top_certification: rows[0]?.certification || '',
        monthly_average: months ? Math.round(total * 10 / months) / 10 : 0,
        months_in_range: months,
        first_date: range.rows[0]?.first_date || null,
        last_date: range.rows[0]?.last_date || null,
      },
      rows,
      trend: trend.rows,
      pocs: pocs.rows,
      years: years.rows.map((row) => row.year),
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/reports/salesperson', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const m = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : new Date().toISOString().slice(0, 7);
    const result = await query(`
      SELECT
        u.id,
        u.name as salesperson,
        (SELECT COUNT(*) FROM enrollments e WHERE e.sales_user_id = u.id AND to_char(e.created_at, 'YYYY-MM') = $1) as enrollments,
        (SELECT COALESCE(SUM(p.amount_paid), 0) FROM payments p WHERE p.sales_user_id = u.id AND p.status = 'approved' AND p.collection_month = $1) as collected,
        (SELECT COALESCE(SUM(
           GREATEST(e.total_amount - COALESCE((
             SELECT SUM(p2.amount_paid) FROM payments p2
             WHERE p2.enrollment_id = e.id AND p2.status = 'approved'
           ), 0), 0)
         ), 0)
         FROM enrollments e WHERE e.sales_user_id = u.id AND to_char(e.created_at, 'YYYY-MM') = $1) as pending_collection,
        (SELECT COUNT(*) FROM payments p WHERE p.sales_user_id = u.id AND p.status = 'pending_approval' AND p.collection_month = $1) as pending_approvals
      FROM users u
      WHERE (u.role = 'sales' OR u.can_sell = true OR u.role = 'admin') AND u.status = 'active'
      ORDER BY collected DESC
    `, [m]);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Month-wise business matrix: one row per salesperson, one column per month
// that has recorded activity, plus an overall total for each row and month.
app.get('/api/reports/salesperson-matrix', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const [businessRes, collectedRes, rangeRes, usersRes] = await Promise.all([
      query(`
        SELECT e.sales_user_id AS id,
               to_char(e.created_at, 'YYYY-MM') AS month,
               COUNT(*)::int AS enrollments,
               COALESCE(SUM(e.total_amount), 0) AS amount
        FROM enrollments e
        GROUP BY 1, 2
      `),
      query(`
        SELECT p.sales_user_id AS id,
               p.collection_month AS month,
               COUNT(*)::int AS payments,
               COALESCE(SUM(p.amount_paid), 0) AS amount
        FROM payments p
        WHERE p.status = 'approved' AND p.collection_month ~ '^\\d{4}-\\d{2}$'
        GROUP BY 1, 2
      `),
      query(`
        SELECT MIN(month) AS first, MAX(month) AS last FROM (
          SELECT to_char(created_at, 'YYYY-MM') AS month FROM enrollments
          UNION ALL
          SELECT collection_month FROM payments
          WHERE status = 'approved' AND collection_month ~ '^\\d{4}-\\d{2}$'
        ) t
      `),
      query(`SELECT id, name, role, can_sell, status, removed_at FROM users`),
    ]);

    const monthAdd = (ym, delta) => {
      const [y, m] = ym.split('-').map(Number);
      return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
    };
    const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthLabel = (ym) => {
      const [y, m] = ym.split('-').map(Number);
      return `${MONTH_NAMES[m - 1]} ${y}`;
    };

    const nowIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 7);
    const first = rangeRes.rows[0]?.first;
    const last = rangeRes.rows[0]?.last;
    const to = [last, nowIst].filter(Boolean).sort().pop();
    const earliest = first && first < to ? first : to;
    // Keep the matrix readable: at most the latest 12 months of activity.
    const from = earliest < monthAdd(to, -11) ? monthAdd(to, -11) : earliest;

    const months = [];
    for (let m = from; m <= to; m = monthAdd(m, 1)) {
      const [, mm] = m.split('-').map(Number);
      months.push({ key: m, label: monthLabel(m), short: MONTH_NAMES[mm - 1] });
    }

    const inRange = (m) => m >= from && m <= to;
    const blankMonths = () => Object.fromEntries(months.map((m) => [m.key, 0]));

    const eligible = new Map();
    for (const u of usersRes.rows) {
      const sells = u.role === 'sales' || u.role === 'admin' || u.can_sell;
      if (sells && !u.removed_at && u.status === 'active') eligible.set(String(u.id), String(u.name || '').trim());
    }

    const rows = new Map();
    const ensureRow = (rawId, name) => {
      const id = rawId == null ? 'unassigned' : String(rawId);
      if (!rows.has(id)) {
        rows.set(id, {
          id,
          salesperson: id === 'unassigned' ? 'Unassigned' : (eligible.get(id) || String(name || '').trim() || `User #${id}`),
          business: blankMonths(),
          collected: blankMonths(),
          enrollments: blankMonths(),
          business_total: 0,
          collected_total: 0,
          enrollments_total: 0,
        });
      }
      if (id !== 'unassigned' && !eligible.has(id)) eligible.set(id, rows.get(id).salesperson);
      return rows.get(id);
    };
    for (const [id, name] of eligible) ensureRow(id, name);

    const totals = {
      business: blankMonths(),
      collected: blankMonths(),
      enrollments: blankMonths(),
      business_total: 0,
      collected_total: 0,
      enrollments_total: 0,
    };

    for (const b of businessRes.rows) {
      if (!inRange(b.month)) continue;
      const row = ensureRow(b.id);
      const amount = Number(b.amount) || 0;
      row.business[b.month] += amount;
      row.business_total += amount;
      row.enrollments[b.month] += Number(b.enrollments) || 0;
      row.enrollments_total += Number(b.enrollments) || 0;
      totals.business[b.month] += amount;
      totals.business_total += amount;
      totals.enrollments[b.month] += Number(b.enrollments) || 0;
      totals.enrollments_total += Number(b.enrollments) || 0;
    }

    for (const c of collectedRes.rows) {
      if (!inRange(c.month)) continue;
      const row = ensureRow(c.id);
      const amount = Number(c.amount) || 0;
      row.collected[c.month] += amount;
      row.collected_total += amount;
      totals.collected[c.month] += amount;
      totals.collected_total += amount;
    }

    res.json({
      range: { from, to, label: `${monthLabel(from)} – ${monthLabel(to)}` },
      months,
      rows: [...rows.values()],
      totals,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/reports/bank-wise', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const m = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : new Date().toISOString().slice(0, 7);
    const result = await query(`
      SELECT ba.account_name, ba.bank_name, ba.account_number,
             COUNT(p.id) as transactions,
             COALESCE(SUM(p.amount_paid) FILTER (WHERE p.status = 'approved'), 0) as total_collected
      FROM bank_accounts ba
      LEFT JOIN payments p ON p.bank_account_id = ba.id AND p.collection_month = $1
      GROUP BY ba.id, ba.account_name, ba.bank_name, ba.account_number
      ORDER BY total_collected DESC
    `, [m]);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/reports/pending-payments', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const m = /^\d{4}-\d{2}$/.test(req.query.month || '') ? req.query.month : new Date().toISOString().slice(0, 7);
    const result = await query(`
      SELECT s.name as student_name, s.phone, e.course_name, u.name as salesperson, e.training_month,
             GREATEST(e.total_amount - COALESCE((
               SELECT SUM(p2.amount_paid) FROM payments p2
               WHERE p2.enrollment_id = e.id AND p2.status = 'approved'
             ), 0), 0) as pending_amount,
             (SELECT MAX(p3.created_at) FROM payments p3 WHERE p3.enrollment_id = e.id) as last_payment_date
      FROM enrollments e
      JOIN students s ON e.student_id = s.id
      JOIN users u ON e.sales_user_id = u.id
      WHERE to_char(e.created_at, 'YYYY-MM') = $1
        AND GREATEST(e.total_amount - COALESCE((
                SELECT SUM(p2.amount_paid) FROM payments p2
                WHERE p2.enrollment_id = e.id AND p2.status = 'approved'
              ), 0), 0) > 0
      ORDER BY pending_amount DESC
    `, [m]);
    res.json(result.rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/reports/category', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const { category, status, from, to, sales_user_id } = req.query;
    const role = req.user.role;
    const conditions = [];
    const params = [];

    if (req.query.month && /^\d{4}-\d{2}$/.test(req.query.month)) {
      conditions.push(`to_char(e.created_at, 'YYYY-MM') = $${params.length + 1}`);
      params.push(req.query.month);
    }

    if (role === 'sales') {
      conditions.push(`e.sales_user_id = $${params.length + 1}`);
      params.push(req.user.id);
    } else if (role === 'ops' || role === 'tech_support') {
      conditions.push(`e.sales_user_id NOT IN (SELECT id FROM users WHERE role = 'admin')`);
    }
    if (category) {
      conditions.push(`e.category = $${params.length + 1}`);
      params.push(category);
    }
    if (sales_user_id) {
      conditions.push(`e.sales_user_id = $${params.length + 1}`);
      params.push(parseInt(sales_user_id));
    }
    if (status) {
      conditions.push(`e.status = $${params.length + 1}`);
      params.push(status);
    }
    if (from) {
      conditions.push(`e.created_at >= $${params.length + 1}`);
      params.push(new Date(from));
    }
    if (to) {
      conditions.push(`e.created_at <= $${params.length + 1}`);
      params.push(new Date(to));
    }
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

    const result = await query(`
      WITH base AS (
        SELECT e.id, COALESCE(NULLIF(e.category, ''), 'Training') as category,
               e.total_amount, e.created_at,
               COALESCE((
                 SELECT SUM(p.amount_paid) FROM payments p
                 WHERE p.enrollment_id = e.id AND p.status = 'approved'
               ), 0) as paid
        FROM enrollments e
        ${where}
      )
      SELECT category,
             COUNT(*) as enrollments,
             COALESCE(SUM(total_amount), 0) as total_amount,
             COALESCE(SUM(paid), 0) as collected,
             COALESCE(SUM(GREATEST(total_amount - paid, 0)), 0) as pending
      FROM base
      GROUP BY category
      ORDER BY enrollments DESC, category ASC
    `, params);

    const totals = result.rows.reduce((a, r) => ({
      enrollments: a.enrollments + Number(r.enrollments),
      total_amount: a.total_amount + Number(r.total_amount),
      collected: a.collected + Number(r.collected),
      pending: a.pending + Number(r.pending),
    }), { enrollments: 0, total_amount: 0, collected: 0, pending: 0 });

    res.json({ rows: result.rows, totals });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/reports/pending-annual', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const rangeResult = await query(`
      SELECT to_char(MIN(created_at), 'YYYY-MM-DD') AS from_date,
             to_char(MAX(created_at), 'YYYY-MM-DD') AS to_date
      FROM enrollments
    `);
    const result = await query(`
      WITH base AS (
        SELECT e.id,
               to_char(e.created_at, 'YYYY')::int AS yr,
               e.sales_user_id,
               COALESCE(NULLIF(u.name, ''), 'Unassigned') AS salesperson,
               e.total_amount::numeric AS total_amount,
               COALESCE((
                 SELECT SUM(p.amount_paid) FROM payments p
                 WHERE p.enrollment_id = e.id AND p.status = 'approved'
               ), 0)::numeric AS paid
        FROM enrollments e
        LEFT JOIN users u ON u.id = e.sales_user_id
      ),
      per_person AS (
        SELECT yr, sales_user_id, salesperson,
               COUNT(*)::int AS enrollments,
               COUNT(*) FILTER (WHERE GREATEST(total_amount - paid, 0) > 0)::int AS pending_enrollments,
               COALESCE(SUM(total_amount), 0)::numeric AS total_amount,
               COALESCE(SUM(paid), 0)::numeric AS collected,
               COALESCE(SUM(GREATEST(total_amount - paid, 0)), 0)::numeric AS pending
        FROM base
        GROUP BY yr, sales_user_id, salesperson
      ),
      details AS (
        SELECT b.yr, b.sales_user_id, b.salesperson,
               s.name AS student_name, s.phone, e.course_name,
               to_char(e.created_at, 'YYYY-MM-DD') AS enrolled_on,
               b.total_amount, b.paid,
               GREATEST(b.total_amount - b.paid, 0) AS pending,
               to_char((
                 SELECT MAX(p.created_at) FROM payments p WHERE p.enrollment_id = e.id
               ), 'YYYY-MM-DD') AS last_payment_date
        FROM base b
        LEFT JOIN enrollments e ON e.id = b.id
        LEFT JOIN students s ON s.id = e.student_id
        WHERE GREATEST(b.total_amount - b.paid, 0) > 0
      )
      SELECT pp.*, COALESCE(d.items, '[]'::json) AS details
      FROM per_person pp
      LEFT JOIN (
        SELECT yr, sales_user_id,
               json_agg(json_build_object(
                 'student_name', student_name, 'phone', phone, 'course_name', course_name,
                 'salesperson', salesperson, 'enrolled_on', enrolled_on,
                 'total_amount', total_amount, 'paid', paid, 'pending', pending,
                 'last_payment_date', last_payment_date
               ) ORDER BY pending DESC) AS items
        FROM details
        GROUP BY yr, sales_user_id
      ) d ON d.yr = pp.yr AND d.sales_user_id IS NOT DISTINCT FROM pp.sales_user_id
      ORDER BY pp.yr DESC, pp.pending DESC, pp.salesperson ASC
    `);

    const numeric = ['enrollments', 'pending_enrollments', 'total_amount', 'collected', 'pending'];
    const people = result.rows.map((r) => {
      const row = { ...r, is_company: false };
      numeric.forEach((k) => { row[k] = Number(r[k]) || 0; });
      row.details = Array.isArray(r.details) ? r.details : (() => { try { return JSON.parse(r.details || '[]'); } catch { return []; } })();
      return row;
    });

    const byYear = people.reduce((acc, r) => {
      if (!acc[r.yr]) acc[r.yr] = [];
      acc[r.yr].push(r);
      return acc;
    }, {});

    const company = Object.keys(byYear).map((yr) => {
      const list = byYear[yr];
      const totals = numeric.reduce((a, k) => ({ ...a, [k]: list.reduce((s, r) => s + r[k], 0) }), {});
      return {
        yr: Number(yr),
        salesperson: 'Company Total',
        is_company: true,
        ...totals,
        details: list.flatMap((r) => r.details).sort((a, b) => Number(b.pending) - Number(a.pending)),
      };
    }).sort((a, b) => b.yr - a.yr);

    const overall = company.reduce((a, c) => {
      const next = { ...a };
      numeric.forEach((k) => { next[k] = (a[k] || 0) + c[k]; });
      return next;
    }, {});
    numeric.forEach((k) => { overall[k] = Number(overall[k]) || 0; });

    const rows = company.flatMap((c) => [
      ...byYear[c.yr].sort((a, b) => b.pending - a.pending),
      c,
    ]);

    res.json({
      range: rangeResult.rows[0] || { from_date: null, to_date: null },
      years: company.map((c) => c.yr),
      company,
      overall,
      rows,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/reports/sme', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    // Whole dataset — no month filter. Based on actual enrollments only.
    // Raw module names are mapped to the FINAL canonical names BEFORE
    // aggregating: a person's enrollments across all variants of a group are
    // summed, then the person with the most enrollments becomes the SME.
    // Everything outside the final list becomes "Other Courses".
    const [result, enrollmentResult] = await Promise.all([
      query(`
        SELECT trim(e.course_name) AS module_name, e.sales_user_id,
               COALESCE(NULLIF(u.name, ''), 'Unassigned') AS person,
               COUNT(*)::int AS enrollments
        FROM enrollments e
        LEFT JOIN users u ON u.id = e.sales_user_id
        WHERE COALESCE(trim(e.course_name), '') <> ''
        GROUP BY 1, 2, 3
        ORDER BY 1, 2
      `),
      query(`
        SELECT e.id, trim(e.course_name) AS module_name, e.sales_user_id,
               COALESCE(NULLIF(u.name, ''), 'Unassigned') AS salesperson,
               to_char(e.created_at, 'YYYY-MM-DD') AS enrolled_on,
               s.name AS student_name, s.phone,
               e.total_amount::numeric AS total_amount,
               COALESCE((
                 SELECT SUM(p.amount_paid) FROM payments p
                 WHERE p.enrollment_id = e.id AND p.status = 'approved'
               ), 0)::numeric AS paid,
               to_char((
                 SELECT MAX(p.created_at) FROM payments p WHERE p.enrollment_id = e.id
               ), 'YYYY-MM-DD') AS last_payment_date
        FROM enrollments e
        LEFT JOIN students s ON s.id = e.student_id
        LEFT JOIN users u ON u.id = e.sales_user_id
        WHERE COALESCE(trim(e.course_name), '') <> ''
        ORDER BY e.created_at DESC
      `),
    ]);

    const groupKeyFor = (raw) => {
      const finalName = canonicalModule(raw);
      return finalName ? matchKey(finalName) : 'other';
    };

    // key -> { module, is_canonical, is_other, variants:Set, people:Map }
    const groups = new Map();
    const ensureGroup = (key) => {
      if (!groups.has(key)) {
        const finalName = MODULE_GROUPS.find((g) => matchKey(g.final) === key)?.final;
        groups.set(key, {
          key,
          module: finalName || 'Other Courses',
          is_canonical: Boolean(finalName),
          is_other: key === 'other',
          variants: new Set(),
          people: new Map(),
        });
      }
      return groups.get(key);
    };
    for (const r of result.rows) {
      const raw = String(r.module_name || '').trim();
      const g = ensureGroup(groupKeyFor(raw));
      g.variants.add(raw);
      const pid = r.sales_user_id == null ? `na-${r.person}` : String(r.sales_user_id);
      if (!g.people.has(pid)) {
        g.people.set(pid, {
          user_id: r.sales_user_id ?? null,
          name: r.person || 'Unassigned',
          enrollments: 0,
        });
      }
      g.people.get(pid).enrollments += Number(r.enrollments) || 0;
    }

    // Enrolment-level details for the SME of each module.
    const enrollmentsByGroup = new Map();
    for (const e of enrollmentResult.rows) {
      const key = groupKeyFor(String(e.module_name || ''));
      if (!enrollmentsByGroup.has(key)) enrollmentsByGroup.set(key, new Map());
      const byPerson = enrollmentsByGroup.get(key);
      const pid = e.sales_user_id == null ? `na-${e.salesperson}` : String(e.sales_user_id);
      if (!byPerson.has(pid)) byPerson.set(pid, []);
      byPerson.get(pid).push({
        id: e.id,
        student_name: e.student_name || '-',
        phone: e.phone || '-',
        course_name: e.module_name,
        enrolled_on: e.enrolled_on,
        total_amount: Number(e.total_amount) || 0,
        paid: Number(e.paid) || 0,
        pending: Math.max((Number(e.total_amount) || 0) - (Number(e.paid) || 0), 0),
        last_payment_date: e.last_payment_date || null,
      });
    }

    const modules = [...groups.values()].map((g) => {
      const people = [...g.people.values()]
        .map((p) => ({ ...p }))
        .sort((a, b) => b.enrollments - a.enrollments || a.name.localeCompare(b.name));
      people.forEach((p, i) => { p.is_sme = i === 0; });
      const sme = people[0] || {};
      const smePid = sme.user_id == null ? `na-${sme.name}` : String(sme.user_id);
      const smeEnrollments = enrollmentsByGroup.get(g.key)?.get(smePid) || [];
      return {
        key: g.key,
        module: g.module,
        is_canonical: g.is_canonical,
        is_other: g.is_other,
        variants: [...g.variants].sort((a, b) => a.localeCompare(b)),
        total_enrollments: people.reduce((n, p) => n + p.enrollments, 0),
        people,
        sme_user_id: sme.user_id ?? null,
        sme_name: sme.name || 'Unassigned',
        sme_enrollments: smeEnrollments,
        sme_enrollment_count: smeEnrollments.length,
      };
    }).sort((a, b) => (
      (a.is_other ? 1 : 0) - (b.is_other ? 1 : 0)
      || b.total_enrollments - a.total_enrollments
      || a.module.localeCompare(b.module)
    ));

    const peopleMap = new Map();
    for (const m of modules) {
      for (const p of m.people) {
        if (!peopleMap.has(p.user_id)) {
          peopleMap.set(p.user_id, { user_id: p.user_id, name: p.name, enrollments: 0, modules: 0 });
        }
        const agg = peopleMap.get(p.user_id);
        agg.enrollments += p.enrollments;
        agg.modules += 1;
      }
    }
    const people = [...peopleMap.values()].sort((a, b) => b.enrollments - a.enrollments || a.name.localeCompare(b.name));

    const summary = modules.reduce((a, m) => ({
      modules: a.modules + 1,
      enrollments: a.enrollments + m.total_enrollments,
    }), { modules: 0, enrollments: 0 });

    res.json({ summary, modules, people, canonical_modules: MODULE_GROUPS.length });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
// ---------- Company-wise CA audit report ----------
const AUDIT_COMPANY_ORDER = ['neoskills', 'careervue', 'frolics', 'other'];

function auditDateParam(value) {
  const s = String(value || '').trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

function auditDateLabel(value) {
  if (!value) return '';
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function auditCompanyMeta(key, gstSettings) {
  const brand = BRANDS[key];
  return {
    key,
    name: brand?.name || 'Other / Unspecified',
    address: brand?.address || '',
    pan: brand?.pan || '',
    // Only the Neoskills entity has GST registration details stored in the app.
    gstin: key === 'neoskills' ? (gstSettings?.gstin || '') : '',
  };
}

async function loadCompanyAudit({ from, to }) {
  const conditions = [];
  const params = [];
  const auditDate = `COALESCE(CASE WHEN r.receipt_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN substring(r.receipt_date from 1 for 10)::date END, r.created_at::date)`;
  if (from) {
    params.push(from);
    conditions.push(`${auditDate} >= $${params.length}`);
  }
  if (to) {
    params.push(to);
    conditions.push(`${auditDate} <= $${params.length}`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  // GST bank ledger: approved payments collected into the dedicated GST bank
  // account (GST-ACCT) across every company. Date bounds use the payment date.
  const gstConditions = [];
  const gstParams = [];
  if (from) {
    gstParams.push(from);
    gstConditions.push(`COALESCE(p.payment_date, p.created_at::date) >= $${gstParams.length}`);
  }
  if (to) {
    gstParams.push(to);
    gstConditions.push(`COALESCE(p.payment_date, p.created_at::date) <= $${gstParams.length}`);
  }
  const gstWhere = gstConditions.length ? `AND ${gstConditions.join(' AND ')}` : '';

  const [receiptsRes, settingsRes, gstPaymentsRes, gstBankRes] = await Promise.all([
    query(
      `SELECT r.id, r.receipt_number, r.prefix, r.sequence, r.company,
              ${auditDate}::text AS invoice_date,
              r.student_name, r.student_phone, r.student_email, r.student_city,
              r.course_name, r.items, r.tax_rate, r.discount, r.subtotal, r.tax_amount,
              r.total_amount, r.received_amount, r.balance_amount, r.payment_mode,
              r.transaction_id, r.bank_account_name, r.bank_account_number, r.bank_name,
              r.bank_ifsc, r.notes, r.enrollment_id, r.created_at,
              u.name AS created_by_name,
              e.status AS enrollment_status, e.total_amount AS enrollment_total,
              e.created_at AS enrolled_at,
              COALESCE(NULLIF(su.name, ''), 'Unassigned') AS salesperson,
              (SELECT i.invoice_number FROM gst_invoices i
               WHERE i.enrollment_id = r.enrollment_id AND i.doc_type = 'invoice'
               ORDER BY i.id DESC LIMIT 1) AS gst_invoice_number,
              COALESCE((SELECT SUM(p.amount_paid) FROM payments p
                        WHERE p.enrollment_id = r.enrollment_id AND p.status = 'approved'), 0) AS paid_total,
              (SELECT COUNT(*) FROM payments p WHERE p.enrollment_id = r.enrollment_id) AS payment_count
       FROM receipts r
       LEFT JOIN users u ON u.id = r.created_by
       LEFT JOIN enrollments e ON e.id = r.enrollment_id
       LEFT JOIN users su ON su.id = e.sales_user_id
       ${where}
       ORDER BY r.company, ${auditDate}, r.receipt_number`,
      params
    ),
    query('SELECT entity_name, gstin, pan, address, sac FROM gst_settings WHERE id = 1').catch(() => ({ rows: [] })),
    query(
      `SELECT e.id AS enrollment_id,
              COALESCE(NULLIF(s.name, ''), r.student_name, '') AS customer_name,
              COALESCE(NULLIF(e.course_name, ''), r.course_name, '') AS course_name,
              COALESCE(r.company, '') AS company,
              COALESCE(r.receipt_number, '') AS receipt_number,
              COUNT(p.id)::int AS payment_count,
              SUM(p.amount_paid) AS amount_paid,
              string_agg(DISTINCT COALESCE(NULLIF(p.payment_mode, ''), 'Not recorded'), ', ') AS payment_mode,
              to_char(MAX(COALESCE(p.payment_date, p.created_at::date)), 'YYYY-MM-DD') AS last_payment_date
       FROM payments p
       JOIN bank_accounts ba ON ba.id = p.bank_account_id
       LEFT JOIN enrollments e ON e.id = p.enrollment_id
       LEFT JOIN students s ON s.id = e.student_id
       LEFT JOIN LATERAL (
         SELECT rr.receipt_number, rr.company, rr.course_name, rr.student_name
         FROM receipts rr
         WHERE rr.enrollment_id = p.enrollment_id
         ORDER BY rr.id DESC
         LIMIT 1
       ) r ON true
       WHERE p.status = 'approved' AND ba.account_number = 'GST-ACCT' ${gstWhere}
       GROUP BY e.id, s.name, r.student_name, e.course_name, r.course_name, r.company, r.receipt_number
       ORDER BY last_payment_date DESC, customer_name`,
      gstParams
    ).catch(() => ({ rows: [] })),
    query(
      `SELECT id, account_name, account_number, bank_name
       FROM bank_accounts
       WHERE account_number = 'GST-ACCT'
       ORDER BY id LIMIT 1`
    ).catch(() => ({ rows: [] })),
  ]);

  const gstSettings = settingsRes.rows[0] || null;
  const receiptIds = receiptsRes.rows.map((r) => r.id);
  let paymentRows = [];
  if (receiptIds.length) {
    const payRes = await query(
      `SELECT r.id AS receipt_id, r.receipt_number, r.company, r.student_name AS customer_name,
              p.id, p.amount_paid, p.payment_mode, p.transaction_id, p.status,
              to_char(p.payment_date, 'YYYY-MM-DD') AS payment_date,
              p.collection_month, p.created_at, p.approved_at,
              ba.account_name, ba.account_number, ba.bank_name, ba.ifsc
       FROM receipts r
       JOIN payments p ON p.enrollment_id = r.enrollment_id
       LEFT JOIN bank_accounts ba ON ba.id = p.bank_account_id
       WHERE r.id = ANY($1::int[])
       ORDER BY r.company, p.payment_date NULLS LAST, p.id`,
      [receiptIds]
    );
    paymentRows = payRes.rows;
  }
  const paymentsByReceipt = new Map();
  // A payment belongs to its enrollment, not to every receipt of that enrollment.
  // Attach each payment to the newest receipt only so it can never be counted
  // twice in the company registers if an enrollment ends up with two invoices.
  const paymentReceiptChoice = new Map();
  for (const p of paymentRows) {
    const current = paymentReceiptChoice.get(p.id);
    if (!current || p.receipt_id > current.receipt_id) paymentReceiptChoice.set(p.id, p);
  }
  for (const p of paymentReceiptChoice.values()) {
    if (!paymentsByReceipt.has(p.receipt_id)) paymentsByReceipt.set(p.receipt_id, []);
    paymentsByReceipt.get(p.receipt_id).push({
      id: p.id,
      amount_paid: Number(p.amount_paid) || 0,
      payment_mode: p.payment_mode || '',
      transaction_id: p.transaction_id || '',
      status: p.status || '',
      payment_date: p.payment_date || '',
      collection_month: p.collection_month || '',
      created_at: p.created_at,
      approved_at: p.approved_at,
      bank_name: p.bank_name || '',
      account_name: p.account_name || '',
      account_number: p.account_number || '',
      ifsc: p.ifsc || '',
    });
  }

  const groups = new Map();
  for (const raw of receiptsRes.rows) {
    const rawKey = String(raw.company || '').trim().toLowerCase();
    const key = BRANDS[rawKey] ? rawKey : 'other';
    if (!groups.has(key)) groups.set(key, { ...auditCompanyMeta(key, gstSettings), rows: [], payments: [] });
    const items = Array.isArray(raw.items) ? raw.items : [];
    const row = {
      id: raw.id,
      invoice_number: raw.receipt_number,
      invoice_date: raw.invoice_date,
      company: key,
      customer_name: raw.student_name || '',
      phone: raw.student_phone || '',
      email: raw.student_email || '',
      city: raw.student_city || '',
      course: raw.course_name || '',
      salesperson: raw.salesperson || 'Unassigned',
      enrollment_id: raw.enrollment_id,
      enrollment_status: raw.enrollment_status || '',
      enrollment_total: Number(raw.enrollment_total) || 0,
      enrolled_at: raw.enrolled_at,
      items,
      subtotal: Number(raw.subtotal) || 0,
      discount: Number(raw.discount) || 0,
      tax_rate: Number(raw.tax_rate) || 0,
      tax_amount: Number(raw.tax_amount) || 0,
      total_amount: Number(raw.total_amount) || 0,
      received_amount: Number(raw.received_amount) || 0,
      balance_amount: Number(raw.balance_amount) || 0,
      payment_mode: raw.payment_mode || '',
      transaction_id: raw.transaction_id || '',
      bank_account_name: raw.bank_account_name || '',
      bank_account_number: raw.bank_account_number || '',
      bank_name: raw.bank_name || '',
      bank_ifsc: raw.bank_ifsc || '',
      notes: raw.notes || '',
      gst_invoice_number: raw.gst_invoice_number || '',
      created_by_name: raw.created_by_name || '',
      created_at: raw.created_at,
      paid_total: Number(raw.paid_total) || 0,
      payment_count: Number(raw.payment_count) || 0,
      payments: paymentsByReceipt.get(raw.id) || [],
    };
    groups.get(key).rows.push(row);
  }

  const companies = AUDIT_COMPANY_ORDER
    .filter((key) => groups.has(key))
    .map((key) => {
      const g = groups.get(key);
      const totals = g.rows.reduce((acc, r) => ({
        invoices: acc.invoices + 1,
        taxable: acc.taxable + r.subtotal,
        discount: acc.discount + r.discount,
        tax: acc.tax + r.tax_amount,
        total: acc.total + r.total_amount,
        received: acc.received + r.received_amount,
        balance: acc.balance + r.balance_amount,
      }), { invoices: 0, taxable: 0, discount: 0, tax: 0, total: 0, received: 0, balance: 0 });
      const payments = g.rows.flatMap((r) => r.payments.map((p) => ({
        ...p,
        invoice_number: r.invoice_number,
        customer_name: r.customer_name,
      })));
      return { ...g, totals, payments };
    });

  const totals = companies.reduce((acc, c) => ({
    invoices: acc.invoices + c.totals.invoices,
    taxable: acc.taxable + c.totals.taxable,
    discount: acc.discount + c.totals.discount,
    tax: acc.tax + c.totals.tax,
    total: acc.total + c.totals.total,
    received: acc.received + c.totals.received,
    balance: acc.balance + c.totals.balance,
  }), { invoices: 0, taxable: 0, discount: 0, tax: 0, total: 0, received: 0, balance: 0 });

  const gstBank = gstBankRes.rows[0] || null;

  const gstCompanyMap = new Map();
  const gstTotals = { invoices: 0, payments: 0, total: 0, received: 0 };
  for (const r of gstPaymentsRes.rows) {
    const amount = Number(r.amount_paid) || 0;
    const paymentCount = Number(r.payment_count) || 0;
    // Attribute a GST-bank collection to the company of its invoice. Payments
    // without an invoice stay in their own bucket: they must never be defaulted
    // into a company, otherwise that company's GST figure is overstated.
    const companyKey = companies.some((c) => c.key === r.company) ? r.company : '';
    const companyName = companies.find((c) => c.key === companyKey)?.name
      || 'Not linked to an invoice';
    const mapKey = companyKey || '__unallocated';
    const entry = gstCompanyMap.get(mapKey) || {
      key: companyKey,
      name: companyName,
      invoices: 0,
      payments: 0,
      collected: 0,
    };
    entry.invoices += 1;
    entry.payments += paymentCount;
    entry.collected += amount;
    gstCompanyMap.set(mapKey, entry);
    gstTotals.invoices += 1;
    gstTotals.payments += paymentCount;
    gstTotals.total += amount;
    gstTotals.received += amount;
  }

  // Keep every company visible, even when it has no GST-bank collections yet.
  for (const c of companies) {
    if (!gstCompanyMap.has(c.key)) {
      gstCompanyMap.set(c.key, { key: c.key, name: c.name, invoices: 0, payments: 0, collected: 0 });
    }
  }

  const gstByCompany = [...gstCompanyMap.values()].sort((a, b) => {
    if (!a.key && b.key) return 1;
    if (a.key && !b.key) return -1;
    const ai = AUDIT_COMPANY_ORDER.indexOf(a.key);
    const bi = AUDIT_COMPANY_ORDER.indexOf(b.key);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });

  const gst = {
    entity_name: gstSettings?.entity_name || 'Neoskills',
    gstin: gstSettings?.gstin || '',
    pan: gstSettings?.pan || '',
    address: gstSettings?.address || '',
    sac: gstSettings?.sac || '',
    bank: gstBank,
    byCompany: gstByCompany,
    totals: gstTotals,
  };

  const periodLabel = from && to
    ? `${auditDateLabel(from)} to ${auditDateLabel(to)}`
    : from
      ? `From ${auditDateLabel(from)}`
      : to
        ? `Up to ${auditDateLabel(to)}`
        : 'All time';

  return {
    range: { from: from || null, to: to || null },
    periodLabel,
    generated_at: new Date().toISOString(),
    generatedLabel: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
    companies,
    totals,
    gst,
  };
}

app.get('/api/reports/company-audit', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const from = auditDateParam(req.query.from);
    const to = auditDateParam(req.query.to);
    const data = await loadCompanyAudit({ from, to });
    data.companies = data.companies.map((c) => ({ ...c, periodLabel: data.periodLabel }));
    res.json(data);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/reports/company-audit/export', auth(['admin', 'manager', 'ops']), async (req, res) => {
  try {
    const from = auditDateParam(req.query.from);
    const to = auditDateParam(req.query.to);
    const data = await loadCompanyAudit({ from, to });
    const subtitle = [data.periodLabel, `Generated ${data.generatedLabel}`].filter(Boolean).join('  |  ');
    data.subtitle = subtitle;
    data.companies = data.companies.map((c) => ({ ...c, periodLabel: data.periodLabel }));
    const builder = require('./company_audit_export.cjs').buildCompanyAuditWorkbook;
    const buffer = await builder(data);
    const label = `${from || 'all'}-to-${to || 'all'}`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="CA-audit-company-wise-${label}.xlsx"`);
    res.send(buffer);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.use(express.static('dist'));
app.use((req, res) => {
  if (!req.path.startsWith('/api')) {
    res.sendFile(path.resolve('dist/index.html'));
  }
});

async function init() {
  if (!process.env.DATABASE_URL) {
    console.log('No DATABASE_URL set. Running in mock mode.');
    return;
  }
  try {
    await query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        role TEXT DEFAULT 'sales' CHECK (role IN ('sales', 'manager', 'admin', 'ops', 'hr', 'tech_support')),
        status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'rejected')),
        phone TEXT,
        city TEXT,
        can_sell BOOLEAN DEFAULT false,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS students (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT,
        phone TEXT,
        city TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS enrollments (
        id SERIAL PRIMARY KEY,
        student_id INTEGER REFERENCES students(id),
        sales_user_id INTEGER REFERENCES users(id),
        course_name TEXT NOT NULL,
        deal_type TEXT CHECK (deal_type IN ('training', 'exam', 'bundle')),
        category TEXT,
        training_fee DECIMAL(10,2) DEFAULT 0,
        exam_fee DECIMAL(10,2) DEFAULT 0,
        total_amount DECIMAL(10,2) NOT NULL,
        support_included BOOLEAN DEFAULT false,
        source TEXT,
        batch_name TEXT,
        status TEXT DEFAULT 'active' CHECK (status IN ('active', 'completed')),
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS bank_accounts (
        id SERIAL PRIMARY KEY,
        account_name TEXT NOT NULL,
        account_number TEXT NOT NULL,
        bank_name TEXT NOT NULL,
        ifsc TEXT,
        branch TEXT,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS payments (
        id SERIAL PRIMARY KEY,
        enrollment_id INTEGER REFERENCES enrollments(id),
        student_id INTEGER REFERENCES students(id),
        sales_user_id INTEGER REFERENCES users(id),
        amount_paid DECIMAL(10,2) NOT NULL,
        pending_amount DECIMAL(10,2) DEFAULT 0,
        payment_mode TEXT CHECK (payment_mode IN ('upi', 'card', 'neft', 'cash', 'cheque')),
        bank_account_id INTEGER REFERENCES bank_accounts(id),
        transaction_id TEXT,
        receipt_url TEXT,
        status TEXT DEFAULT 'pending_approval' CHECK (status IN ('pending_approval', 'approved', 'rejected')),
        collection_month TEXT,
        approved_by INTEGER REFERENCES users(id),
        approved_at TIMESTAMPTZ,
        rejection_reason TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS sales_targets (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id),
        month INTEGER NOT NULL,
        year INTEGER NOT NULL,
        target_amount DECIMAL(10,2) NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS receipts (
        id SERIAL PRIMARY KEY,
        receipt_number TEXT UNIQUE NOT NULL,
        prefix TEXT DEFAULT 'NEO',
        sequence INTEGER NOT NULL DEFAULT 0,
        enrollment_id INTEGER REFERENCES enrollments(id),
        student_name TEXT,
        student_phone TEXT,
        student_email TEXT,
        student_city TEXT,
        course_name TEXT,
        items JSONB DEFAULT '[]'::jsonb,
        company TEXT DEFAULT 'neoskills',
        tax_rate DECIMAL(5,2) DEFAULT 0,
        discount DECIMAL(10,2) DEFAULT 0,
        subtotal DECIMAL(10,2) DEFAULT 0,
        tax_amount DECIMAL(10,2) DEFAULT 0,
        total_amount DECIMAL(10,2) DEFAULT 0,
        received_amount DECIMAL(10,2) DEFAULT 0,
        balance_amount DECIMAL(10,2) DEFAULT 0,
        payment_mode TEXT,
        transaction_id TEXT,
        bank_account_name TEXT,
        bank_account_number TEXT,
        bank_name TEXT,
        bank_ifsc TEXT,
        notes TEXT,
        receipt_date TEXT,
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS receipt_templates (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        prefix TEXT DEFAULT 'NEO',
        payment_mode TEXT,
        bank_account_name TEXT,
        bank_account_number TEXT,
        bank_name TEXT,
        bank_ifsc TEXT,
        notes TEXT,
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS gst_settings (
        id INTEGER PRIMARY KEY DEFAULT 1,
        entity_name TEXT DEFAULT 'Neoskills',
        gstin TEXT DEFAULT '27AAQFN8793B1ZP',
        pan TEXT DEFAULT 'AAQFN8793B',
        sac TEXT DEFAULT '999293',
        sac_description TEXT DEFAULT 'Commercial Training & Coaching Services',
        address TEXT DEFAULT 'Opp Sadanand Hotel Baner, Near Westside Mall, Near DMart, Laxman Nagar, Baner, Pune, Maharashtra 411045',
        website TEXT DEFAULT 'www.neoskills.co.in',
        city TEXT DEFAULT 'Pune',
        state TEXT DEFAULT 'Maharashtra',
        state_code TEXT DEFAULT '27',
        phone TEXT DEFAULT '+91-9767865254 / +91-8983690231',
        bank_account_name TEXT DEFAULT 'NeoSkills',
        bank_account_number TEXT DEFAULT '919020077472602',
        bank_ifsc TEXT DEFAULT 'UTIB0003284',
        bank_account_type TEXT DEFAULT 'Current Account',
        jurisdiction TEXT DEFAULT 'Pune, Maharashtra',
        tax_rate NUMERIC(5,2) DEFAULT 18,
        inclusive BOOLEAN DEFAULT true,
        prefix TEXT DEFAULT 'NS',
        terms JSONB DEFAULT '[
          "GST charged as applicable under SAC Code 999293 - Commercial Training & Coaching Services.",
          "Non-refundable and non-transferable once payment is made.",
          "Interest @18% p.a. applicable on delayed payments.",
          "Accuracy of GST details is the responsibility of the recipient for ITC eligibility.",
          "All disputes subject to Pune, Maharashtra jurisdiction.",
          "This is a system-generated invoice and does not require a physical signature."
        ]'::jsonb,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS gst_invoices (
        id SERIAL PRIMARY KEY,
        invoice_number TEXT UNIQUE NOT NULL,
        prefix TEXT DEFAULT 'NS',
        sequence INTEGER NOT NULL DEFAULT 0,
        fiscal_year TEXT NOT NULL,
        invoice_date DATE DEFAULT NOW(),
        reference TEXT,
        student_name TEXT,
        company TEXT,
        location TEXT,
        city TEXT,
        state TEXT,
        state_code TEXT,
        customer_gstin TEXT,
        poc TEXT,
        status TEXT DEFAULT 'paid' CHECK (status IN ('paid', 'unpaid', 'cancelled', 'draft', 'sent', 'accepted', 'rejected')),
        items JSONB DEFAULT '[]'::jsonb,
        sac TEXT DEFAULT '999293',
        gst_type TEXT DEFAULT 'igst',
        cgst_rate NUMERIC(5,2) DEFAULT 0,
        cgst NUMERIC(12,2) DEFAULT 0,
        sgst_rate NUMERIC(5,2) DEFAULT 0,
        sgst NUMERIC(12,2) DEFAULT 0,
        igst_rate NUMERIC(5,2) DEFAULT 0,
        igst NUMERIC(12,2) DEFAULT 0,
        subtotal NUMERIC(12,2) DEFAULT 0,
        round_off NUMERIC(12,2) DEFAULT 0,
        total_amount NUMERIC(12,2) DEFAULT 0,
        amount_in_words TEXT,
        supplier_gstin TEXT,
        supplier_address TEXT,
        bank_account_name TEXT,
        bank_account_number TEXT,
        bank_ifsc TEXT,
        doc_type TEXT DEFAULT 'invoice',
        tax_mode TEXT DEFAULT 'exclusive',
        tax_rate NUMERIC(5,2) DEFAULT 18,
        currency TEXT DEFAULT 'INR',
        theme_color TEXT DEFAULT '#1f4e79',
        font_size INTEGER DEFAULT 13,
        logo_data TEXT,
        terms_override TEXT,
        subject TEXT,
        intro_text TEXT,
        acceptance_text TEXT,
        enrollment_id INTEGER REFERENCES enrollments(id),
        valid_until DATE,
        source_invoice_id INTEGER REFERENCES gst_invoices(id),
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS gst_invoice_sequences (
        prefix TEXT NOT NULL,
        fiscal_year TEXT NOT NULL,
        last_sequence INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (prefix, fiscal_year)
      );
      CREATE TABLE IF NOT EXISTS notifications (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id),
        type TEXT DEFAULT 'enrollment_deleted',
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        is_read BOOLEAN DEFAULT false,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS batches (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        course_name TEXT,
        trainer_name TEXT,
        start_date DATE,
        end_date DATE,
        status TEXT DEFAULT 'planned' CHECK (status IN ('active', 'planned', 'started', 'completed')),
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS exams (
        id SERIAL PRIMARY KEY,
        candidate_name TEXT NOT NULL,
        exam_module TEXT NOT NULL,
        exam_date DATE NOT NULL,
        exam_time TIME NOT NULL,
        poc_name TEXT NOT NULL,
        poc_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        exam_location TEXT NOT NULL CHECK (exam_location IN ('Home', 'Office')),
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS batch_members (
        id SERIAL PRIMARY KEY,
        batch_id INTEGER REFERENCES batches(id) ON DELETE CASCADE,
        enrollment_id INTEGER REFERENCES enrollments(id) ON DELETE CASCADE,
        added_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE (batch_id, enrollment_id)
      );
      CREATE TABLE IF NOT EXISTS enrollment_deletion_requests (
        id SERIAL PRIMARY KEY,
        enrollment_id INTEGER REFERENCES enrollments(id) ON DELETE CASCADE,
        requested_by INTEGER REFERENCES users(id),
        reason TEXT NOT NULL,
        status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
        reviewed_by INTEGER REFERENCES users(id),
        reviewed_at TIMESTAMPTZ,
        review_note TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS tasks (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT,
        status TEXT DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done', 'fixed')),
        priority TEXT DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
        assignee_id INTEGER REFERENCES users(id),
        created_by INTEGER REFERENCES users(id),
        due_date DATE,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS task_comments (
        id SERIAL PRIMARY KEY,
        task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id),
        body TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS task_labels (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        color TEXT DEFAULT '#6366f1',
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS task_task_labels (
        task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
        label_id INTEGER REFERENCES task_labels(id) ON DELETE CASCADE,
        PRIMARY KEY (task_id, label_id)
      );
      CREATE TABLE IF NOT EXISTS task_activities (
        id SERIAL PRIMARY KEY,
        task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id),
        action TEXT NOT NULL,
        details TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS work_modes (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        date DATE NOT NULL,
        mode TEXT NOT NULL CHECK (mode IN ('office', 'wfh')),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE (user_id, date)
      );
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        endpoint TEXT NOT NULL UNIQUE,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS training_sessions (
        id SERIAL PRIMARY KEY,
        session_date DATE NOT NULL,
        course_name TEXT NOT NULL,
        timing TEXT,
        zoom_link TEXT,
        whatsapp_group_link TEXT,
        status TEXT DEFAULT 'in_future',
        batch_id INTEGER REFERENCES batches(id) ON DELETE SET NULL,
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS session_nominations (
        id SERIAL PRIMARY KEY,
        session_id INTEGER REFERENCES training_sessions(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id),
        tentative_count INTEGER DEFAULT 0,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE (session_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS session_enrollments (
        id SERIAL PRIMARY KEY,
        session_id INTEGER REFERENCES training_sessions(id) ON DELETE CASCADE,
        enrollment_id INTEGER REFERENCES enrollments(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE (session_id, enrollment_id)
      );
      CREATE TABLE IF NOT EXISTS planned_leaves (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        leave_type TEXT NOT NULL DEFAULT 'planned',
        reason TEXT,
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        CHECK (end_date >= start_date)
      );
      CREATE INDEX IF NOT EXISTS idx_planned_leaves_user_dates
        ON planned_leaves (user_id, start_date, end_date);
      CREATE TABLE IF NOT EXISTS attendance (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id),
        date DATE NOT NULL,
        punch_in TIMESTAMPTZ,
        punch_out TIMESTAMPTZ,
        status TEXT,
        break_start TIMESTAMPTZ,
        break_end TIMESTAMPTZ,
        total_break_minutes INTEGER DEFAULT 0,
        connected_calls INTEGER DEFAULT 0,
        nominations INTEGER DEFAULT 0,
        summary TEXT,
        late_login BOOLEAN DEFAULT false,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE (user_id, date)
      );
      CREATE TABLE IF NOT EXISTS hiring_companies (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        contact_person TEXT,
        email TEXT,
        phone TEXT,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS job_openings (
        id SERIAL PRIMARY KEY,
        company_id INTEGER REFERENCES hiring_companies(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        location TEXT,
        experience TEXT,
        salary TEXT,
        skills TEXT,
        openings_count INTEGER DEFAULT 1,
        status TEXT DEFAULT 'open' CHECK (status IN ('open', 'on_hold', 'filled', 'closed')),
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS hiring_candidates (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT,
        phone TEXT,
        resume_url TEXT,
        opening_id INTEGER REFERENCES job_openings(id) ON DELETE SET NULL,
        company_id INTEGER REFERENCES hiring_companies(id) ON DELETE SET NULL,
        source TEXT,
        status TEXT DEFAULT 'applied' CHECK (status IN ('applied', 'screening', 'shortlisted', 'forwarded', 'rejected', 'hired')),
        screening_note TEXT,
        forwarded_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);
    console.log('Database tables created');

    try {
      await query(`ALTER TABLE receipts ADD COLUMN IF NOT EXISTS company TEXT DEFAULT 'neoskills'`);
      await query(`ALTER TABLE receipt_templates ADD COLUMN IF NOT EXISTS company TEXT DEFAULT 'neoskills'`);
      await query(`ALTER TABLE enrollments ADD COLUMN IF NOT EXISTS category TEXT`);
      await query(`ALTER TABLE enrollments ADD COLUMN IF NOT EXISTS support_included BOOLEAN DEFAULT false`);
      await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS can_sell BOOLEAN DEFAULT false`);
      await query(`ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_payment_mode_check`);
      await query(`ALTER TABLE payments ADD CONSTRAINT payments_payment_mode_check CHECK (payment_mode IN ('upi', 'card', 'neft', 'cash', 'cheque', 'bank_transfer'))`);
      await query(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check`);
      await query(`ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('sales', 'manager', 'admin', 'ops', 'hr', 'tech_support'))`);
      await query(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_status_check`);
      await query(`ALTER TABLE users ADD CONSTRAINT users_status_check CHECK (status IN ('active', 'pending', 'rejected', 'on_leave', 'inactive'))`);
      await query(`ALTER TABLE enrollments DROP CONSTRAINT IF EXISTS enrollments_status_check`);
      await query(`ALTER TABLE enrollments ADD CONSTRAINT enrollments_status_check CHECK (status IN ('active', 'completed', 'waiting_approval'))`);
      await query(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS receipt_urls JSONB`);
      await query(`ALTER TABLE enrollments ADD COLUMN IF NOT EXISTS telecrm_link TEXT`);
      await query(`ALTER TABLE enrollments ADD COLUMN IF NOT EXISTS is_advance BOOLEAN DEFAULT false`);
      await query(`ALTER TABLE enrollments ADD COLUMN IF NOT EXISTS is_refunded BOOLEAN DEFAULT false`);
      await query(`ALTER TABLE gst_invoices ADD COLUMN IF NOT EXISTS is_refunded BOOLEAN DEFAULT false`);
      await query(`ALTER TABLE gst_invoices ADD COLUMN IF NOT EXISTS status_before_refund TEXT`);
      await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS can_create_batches BOOLEAN DEFAULT false`);
      await query(`ALTER TABLE exams ADD COLUMN IF NOT EXISTS poc_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL`);
      await query(`
        UPDATE exams e SET poc_user_id = matches.id
        FROM (
          SELECT MIN(id) AS id, LOWER(TRIM(name)) AS normalized_name
          FROM users
          WHERE role = 'sales' AND status = 'active' AND removed_at IS NULL
          GROUP BY LOWER(TRIM(name)) HAVING COUNT(*) = 1
        ) matches
        WHERE e.poc_user_id IS NULL AND LOWER(TRIM(e.poc_name)) = matches.normalized_name
      `);
      await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS joined_date DATE`);
      await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS removed_at TIMESTAMPTZ`);
      await query(`ALTER TABLE gst_invoices ADD COLUMN IF NOT EXISTS doc_type TEXT DEFAULT 'invoice'`);
      await query(`ALTER TABLE gst_invoices ADD COLUMN IF NOT EXISTS tax_mode TEXT DEFAULT 'exclusive'`);
      await query(`ALTER TABLE gst_invoices ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(5,2) DEFAULT 18`);
      await query(`ALTER TABLE gst_invoices ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'INR'`);
      await query(`ALTER TABLE gst_invoices ADD COLUMN IF NOT EXISTS theme_color TEXT DEFAULT '#1f4e79'`);
      await query(`ALTER TABLE gst_invoices ADD COLUMN IF NOT EXISTS font_size INTEGER DEFAULT 13`);
      await query(`ALTER TABLE gst_invoices ADD COLUMN IF NOT EXISTS logo_data TEXT`);
      await query(`ALTER TABLE gst_invoices ADD COLUMN IF NOT EXISTS terms_override TEXT`);
      await query(`ALTER TABLE gst_invoices ADD COLUMN IF NOT EXISTS subject TEXT`);
      await query(`ALTER TABLE gst_invoices ADD COLUMN IF NOT EXISTS intro_text TEXT`);
      await query(`ALTER TABLE gst_invoices ADD COLUMN IF NOT EXISTS acceptance_text TEXT`);
      await query(`ALTER TABLE gst_invoices ADD COLUMN IF NOT EXISTS valid_until DATE`);
      await query(`ALTER TABLE gst_invoices ADD COLUMN IF NOT EXISTS source_invoice_id INTEGER REFERENCES gst_invoices(id)`);
      await query(`CREATE TABLE IF NOT EXISTS gst_invoice_sequences (
        prefix TEXT NOT NULL, fiscal_year TEXT NOT NULL,
        last_sequence INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (prefix, fiscal_year)
      )`);
      await query(`UPDATE gst_invoices SET doc_type = 'quotation' WHERE LOWER(doc_type) = 'quotation'`);
      await query(`UPDATE gst_invoices SET doc_type = 'proforma' WHERE LOWER(doc_type) IN ('proforma', 'proforma invoice', 'proforma_invoice')`);
      await query(`UPDATE gst_invoices SET doc_type = 'invoice' WHERE doc_type IS NULL OR doc_type NOT IN ('invoice', 'proforma', 'quotation')`);
      await query(`ALTER TABLE gst_invoices ALTER COLUMN doc_type SET DEFAULT 'invoice'`);
      await query(`INSERT INTO gst_invoice_sequences (prefix, fiscal_year, last_sequence)
        SELECT prefix, fiscal_year, MAX(sequence) FROM gst_invoices
        WHERE prefix IS NOT NULL AND sequence > 0
        GROUP BY prefix, fiscal_year
        ON CONFLICT (prefix, fiscal_year) DO UPDATE
        SET last_sequence = GREATEST(gst_invoice_sequences.last_sequence, EXCLUDED.last_sequence)`);
      await query(`ALTER TABLE gst_invoices DROP CONSTRAINT IF EXISTS gst_invoices_status_check`);
      await query(`ALTER TABLE gst_invoices ADD CONSTRAINT gst_invoices_status_check CHECK (status IN ('paid', 'unpaid', 'cancelled', 'draft', 'sent', 'accepted', 'rejected', 'refunded'))`);
      await query(`UPDATE users SET joined_date = created_at::date WHERE joined_date IS NULL`);
      const removed = await query('SELECT id FROM users WHERE removed_at IS NOT NULL');
      for (const row of removed.rows) removedUserIds.add(Number(row.id));
      await query(`UPDATE tasks SET status = 'todo' WHERE status = 'queued'`);
      await query(`ALTER TABLE tasks ALTER COLUMN status SET DEFAULT 'todo'`);
      await query(`UPDATE tasks SET status = 'todo' WHERE status IN ('backlog', 'in_review')`);
      await query(`ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_status_check`);
      await query(`ALTER TABLE tasks ADD CONSTRAINT tasks_status_check CHECK (status IN ('todo', 'in_progress', 'done', 'fixed'))`);
      await query(`ALTER TABLE enrollments ADD COLUMN IF NOT EXISTS training_month TEXT`);
      await query(`UPDATE enrollments SET training_month = to_char(created_at, 'YYYY-MM') WHERE training_month IS NULL OR training_month = ''`);
      await query(`ALTER TABLE batches ADD COLUMN IF NOT EXISTS zoom_link TEXT`);
      await query(`ALTER TABLE batches ADD COLUMN IF NOT EXISTS end_date DATE`);
      await query(`ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'in_future'`);
      await query(`ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS zoom_link TEXT`);
      await query(`ALTER TABLE training_sessions ADD COLUMN IF NOT EXISTS whatsapp_group_link TEXT`);
      await query(`ALTER TABLE receipts ADD COLUMN IF NOT EXISTS receipt_date TEXT`);
      await query(`ALTER TABLE payments ADD COLUMN IF NOT EXISTS collection_month TEXT`);
      await query(`ALTER TABLE attendance ADD COLUMN IF NOT EXISTS connected_calls INTEGER DEFAULT 0`);
      await query(`ALTER TABLE attendance ADD COLUMN IF NOT EXISTS nominations INTEGER DEFAULT 0`);
      await query(`ALTER TABLE attendance ADD COLUMN IF NOT EXISTS summary TEXT`);
      await query(`ALTER TABLE attendance ADD COLUMN IF NOT EXISTS status TEXT`);
      await query(`ALTER TABLE attendance ADD COLUMN IF NOT EXISTS break_start TIMESTAMPTZ`);
      await query(`ALTER TABLE attendance ADD COLUMN IF NOT EXISTS break_end TIMESTAMPTZ`);
      await query(`ALTER TABLE attendance ADD COLUMN IF NOT EXISTS total_break_minutes INTEGER DEFAULT 0`);
      await query(`ALTER TABLE attendance ADD COLUMN IF NOT EXISTS late_login BOOLEAN DEFAULT false`);
      await query(`ALTER TABLE attendance ADD COLUMN IF NOT EXISTS planned_leave_id INTEGER`);
      await query(`ALTER TABLE batches DROP CONSTRAINT IF EXISTS batches_status_check`);
      await query(`ALTER TABLE batches ADD CONSTRAINT batches_status_check CHECK (status IN ('active', 'planned', 'started', 'completed'))`);
      await query(`UPDATE payments SET collection_month = to_char(created_at, 'YYYY-MM') WHERE collection_month IS NULL`);
      await query(`UPDATE enrollments e SET status = 'waiting_approval'
                   FROM payments p
                   WHERE p.enrollment_id = e.id AND p.status = 'pending_approval'`);
      console.log('Enrollment columns migrated');
    } catch (e) {
      console.log('Migration note:', e.message);
    }

    try {
      await query(`ALTER TABLE gst_invoices DROP CONSTRAINT IF EXISTS gst_invoices_doc_type_check`);
      await query(`ALTER TABLE gst_invoices ADD CONSTRAINT gst_invoices_doc_type_check
        CHECK (doc_type IN ('invoice', 'proforma', 'quotation'))`);
    } catch (e) {
      console.log('GST document type constraint note:', e.message);
    }

    try {
      await query(`CREATE UNIQUE INDEX IF NOT EXISTS gst_invoices_series_seq_idx
        ON gst_invoices (prefix, fiscal_year, sequence)`);
    } catch (e) {
      console.log('GST invoice sequence index note:', e.message);
    }

    try {
      const s = await query('SELECT id FROM gst_settings WHERE id = 1');
      if (!s.rows.length) {
        await query('INSERT INTO gst_settings (id) VALUES (1)');
      }
    } catch (e) {
      console.log('GST settings note:', e.message);
    }

    const defaultAccounts = [
      { account_name: 'NSL HDFC', account_number: 'NSL-HDFC', bank_name: 'HDFC Bank' },
      { account_name: 'CareerVU HDFC', account_number: 'CV-HDFC', bank_name: 'HDFC Bank' },
      { account_name: 'Cash', account_number: 'CASH', bank_name: 'Cash' },
      { account_name: 'Credit Card (GST)', account_number: 'CARD-GST', bank_name: 'Credit Card' },
      { account_name: 'Credit Card (Non GST)', account_number: 'CARD-NONGST', bank_name: 'Credit Card' },
    ];
    for (const acc of defaultAccounts) {
      const exists = await query('SELECT id FROM bank_accounts WHERE LOWER(account_name) = LOWER($1)', [acc.account_name]);
      if (!exists.rows.length) {
        await query(
          'INSERT INTO bank_accounts (account_name, account_number, bank_name) VALUES ($1, $2, $3)',
          [acc.account_name, acc.account_number, acc.bank_name]
        );
      }
    }
    console.log('Default bank accounts ensured');

    const adminExists = await query("SELECT id FROM users WHERE role = 'admin' LIMIT 1");
    if (!adminExists.rows.length) {
      const hash = await bcrypt.hash('admin123', 10);
      await query(
        "INSERT INTO users (name, email, password, role, status) VALUES ($1, $2, $3, $4, $5)",
        ['Admin', 'admin@neoskills.co.in', hash, 'admin', 'active']
      );
      console.log('Default admin created: admin@neoskills.co.in / admin123');
    }
  } catch (e) {
    console.error('DB init error:', e.message);
  }
}

init().then(() => {
  app.listen(PORT, () => {
    console.log(`NeoOps server running on port ${PORT}`);
  });
});
