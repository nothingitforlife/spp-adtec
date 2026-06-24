const express = require('express');
const router = express.Router();
const { getDb } = require('../db/postgres');
const { requireAuth, requireRole } = require('../middleware/auth');

router.use(requireAuth, requireRole('supervisor'));

router.get('/', async (req, res) => {
  try {
    const pool = await getDb();
    const supervisorRes = await pool.query('SELECT * FROM supervisors WHERE user_id=$1', [req.session.user.id]);
    const supervisor = supervisorRes.rows[0];
    if (!supervisor) return res.redirect('/logout');

    const assignedStudents = supervisor.assigned_students ? JSON.parse(supervisor.assigned_students) : [];
    let students = [];
    if (assignedStudents.length > 0) {
      const placeholders = assignedStudents.map((_, i) => `$${i + 1}`).join(',');
      const studentsRes = await pool.query(`
        SELECT s.*, u.full_name, p.name as program_name
        FROM students s
        JOIN users u ON s.user_id=u.id
        LEFT JOIN programs p ON s.program_id=p.id
        WHERE s.id IN (${placeholders})
      `, assignedStudents);
      students = studentsRes.rows;
    }

    const announcementsRes = await pool.query("SELECT * FROM announcements WHERE is_published=true AND (target_role='all' OR target_role='supervisor') ORDER BY created_at DESC LIMIT 5");

    res.render('supervisor/dashboard', { title: 'Dashboard Penyelia', supervisor, students, announcements: announcementsRes.rows });
  } catch (err) {
    console.error('Supervisor dashboard error:', err);
    res.redirect('/logout');
  }
});

router.get('/students/:studentId', async (req, res) => {
  const pool = await getDb();
  try {
    const studentRes = await pool.query(`
      SELECT s.*, u.full_name, u.email, p.name as program_name
      FROM students s JOIN users u ON s.user_id=u.id LEFT JOIN programs p ON s.program_id=p.id
      WHERE s.id=$1
    `, [req.params.studentId]);

    const student = studentRes.rows[0];
    if (!student) { req.session.error = 'Pelajar tidak dijumpai.'; return res.redirect('/supervisor'); }

    const gradesRes = await pool.query(`
      SELECT g.*, s.name as subject_name, s.code as subject_code, s.credit, s.semester
      FROM grades g
      JOIN class_subjects cs ON g.class_subject_id=cs.id
      JOIN subjects s ON cs.subject_id=s.id
      WHERE g.student_id=$1 AND g.grade IS NOT NULL
      ORDER BY s.semester, s.code
    `, [student.id]);

    const attendanceRes = await pool.query(`
      SELECT s.name as subject_name,
        COUNT(CASE WHEN a.status IN ('Hadir','Late') THEN 1 END) as present,
        COUNT(*) as total,
        ROUND(COUNT(CASE WHEN a.status IN ('Hadir','Late') THEN 1 END)*100.0/NULLIF(COUNT(*),0),1) as percentage
      FROM attendance a
      JOIN class_subjects cs ON a.class_subject_id=cs.id
      JOIN subjects s ON cs.subject_id=s.id
      WHERE a.student_id=$1
      GROUP BY s.id, s.name
    `, [student.id]);

    res.render('supervisor/student-detail', { title: `Maklumat Pelajar - ${student.ndp}`, student, grades: gradesRes.rows, attendance: attendanceRes.rows });
  } catch (err) {
    console.error(err);
    req.session.error = 'Ralat memuat maklumat pelajar.';
    res.redirect('/supervisor');
  }
});

router.post('/students/:studentId/comment', async (req, res) => {
  const pool = await getDb();
  const { comment } = req.body;
  try {
    const studentRes = await pool.query('SELECT * FROM students WHERE id=$1', [req.params.studentId]);
    const student = studentRes.rows[0];
    if (student) {
      await pool.query('INSERT INTO audit_logs (user_id, action, module, details) VALUES ($1, $2, $3, $4)',
        [req.session.user.id, 'SUPERVISOR_COMMENT', 'Student', `Comment on student ${student.ndp}: ${comment}`]);
    }
    req.session.success = 'Ulasan berjaya dihantar.';
  } catch (err) {
    console.error(err);
  }
  res.redirect(`/supervisor/students/${req.params.studentId}`);
});

module.exports = router;
