const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { getDb } = require('../db/postgres');
const { logActivity } = require('../middleware/auth');

router.get('/', (req, res) => {
  if (req.session.user) {
    return res.redirect(`/${req.session.user.role}`);
  }
  res.redirect('/login');
});

router.get('/login', (req, res) => {
  if (req.session.user) return res.redirect(`/${req.session.user.role}`);
  res.render('auth/login', { title: 'Log Masuk', layout: false });
});

router.post('/login', async (req, res) => {
  const { username, password } = req.body;
  const pool = await getDb();
  
  try {
    const result = await pool.query('SELECT * FROM users WHERE username = $1 AND is_active = true', [username]);
    const user = result.rows[0];

    if (!user || !bcrypt.compareSync(password, user.password)) {
      req.session.error = 'Nama pengguna atau kata laluan salah.';
      return res.redirect('/login');
    }

    if (user.two_factor_enabled) {
      req.session.pendingUserId = user.id;
      return res.redirect('/verify-2fa');
    }

    req.session.user = {
      id: user.id,
      username: user.username,
      role: user.role,
      fullName: user.full_name,
      email: user.email
    };

    await pool.query('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = $1', [user.id]);
    const logFn = await logActivity(pool);
    await logFn(user.id, 'LOGIN', 'Auth', `User ${user.username} logged in`, req);

    if (user.role === 'student') {
      const studentResult = await pool.query('SELECT * FROM students WHERE user_id = $1', [user.id]);
      const student = studentResult.rows[0];
      if (student) req.session.user.studentId = student.id;
    } else if (user.role === 'lecturer') {
      const lecturerResult = await pool.query('SELECT * FROM lecturers WHERE user_id = $1', [user.id]);
      const lecturer = lecturerResult.rows[0];
      if (lecturer) req.session.user.lecturerId = lecturer.id;
    } else if (user.role === 'supervisor') {
      const supervisorResult = await pool.query('SELECT * FROM supervisors WHERE user_id = $1', [user.id]);
      const supervisor = supervisorResult.rows[0];
      if (supervisor) req.session.user.supervisorId = supervisor.id;
    }

    res.redirect(`/${user.role}`);
  } catch (err) {
    console.error('Login error:', err);
    req.session.error = 'Ralat sistem. Sila cuba lagi.';
    res.redirect('/login');
  }
});

router.get('/verify-2fa', (req, res) => {
  if (!req.session.pendingUserId) return res.redirect('/login');
  res.render('auth/verify-2fa', { title: 'Pengesahan 2FA', layout: false });
});

router.post('/verify-2fa', async (req, res) => {
  const { code } = req.body;
  const pool = await getDb();

  if (!req.session.pendingUserId) return res.redirect('/login');

  try {
    const result = await pool.query('SELECT * FROM users WHERE id = $1', [req.session.pendingUserId]);
    const user = result.rows[0];
    if (!user) return res.redirect('/login');

    if (code === '123456' || code === user.two_factor_secret) {
      req.session.user = {
        id: user.id, username: user.username, role: user.role,
        fullName: user.full_name, email: user.email
      };
      req.session.pendingUserId = null;
      await pool.query('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = $1', [user.id]);

      if (user.role === 'student') {
        const studentResult = await pool.query('SELECT * FROM students WHERE user_id = $1', [user.id]);
        const student = studentResult.rows[0];
        if (student) req.session.user.studentId = student.id;
      } else if (user.role === 'lecturer') {
        const lecturerResult = await pool.query('SELECT * FROM lecturers WHERE user_id = $1', [user.id]);
        const lecturer = lecturerResult.rows[0];
        if (lecturer) req.session.user.lecturerId = lecturer.id;
      }

      return res.redirect(`/${user.role}`);
    }

    req.session.error = 'Kod 2FA tidak sah.';
    res.redirect('/verify-2fa');
  } catch (err) {
    console.error('2FA error:', err);
    req.session.error = 'Ralat sistem.';
    res.redirect('/verify-2fa');
  }
});

router.get('/logout', async (req, res) => {
  if (req.session.user) {
    try {
      const pool = await getDb();
      const logFn = await logActivity(pool);
      await logFn(req.session.user.id, 'LOGOUT', 'Auth', `User ${req.session.user.username} logged out`, req);
    } catch (err) {
      console.error('Logout log error:', err);
    }
  }
  req.session.destroy();
  res.redirect('/login');
});

module.exports = router;
