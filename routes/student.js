const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const QRCode = require('qrcode');
const PDFDocument = require('pdfkit');
const { getDb } = require('../db/postgres');
const { requireAuth, requireRole } = require('../middleware/auth');
const { calculateGrade, calculateWeightedTotal, calculateCGPA } = require('../middleware/gradeCalculator');
const config = require('../config');

router.use(requireAuth, requireRole('student'));

router.get('/', async (req, res) => {
  try {
    const pool = await getDb();
    const studentRes = await pool.query('SELECT s.*, p.name as program_name, p.code as program_code FROM students s LEFT JOIN programs p ON s.program_id=p.id WHERE s.user_id = $1', [req.session.user.id]);
    const student = studentRes.rows[0];
    if (!student) return res.redirect('/logout');

    const announcementsRes = await pool.query("SELECT * FROM announcements WHERE is_published=true AND (target_role='all' OR target_role='student') ORDER BY created_at DESC LIMIT 5");
    const announcements = announcementsRes.rows;

    const currentGradesRes = await pool.query(`
      SELECT g.*, s.name as subject_name, s.code as subject_code, s.credit
      FROM grades g
      JOIN class_subjects cs ON g.class_subject_id=cs.id
      JOIN subjects s ON cs.subject_id=s.id
      WHERE g.student_id=$1 ORDER BY s.code
    `, [student.id]);
    const currentGrades = currentGradesRes.rows;

    const attendanceStatsRes = await pool.query(`
      SELECT COUNT(CASE WHEN status='Hadir' THEN 1 END) as present,
             COUNT(CASE WHEN status='Late' THEN 1 END) as late,
             COUNT(*) as total
      FROM attendance WHERE student_id=$1 AND date >= date_trunc('month', CURRENT_DATE)::date
    `, [student.id]);
    const attendanceStats = attendanceStatsRes.rows[0];

    const classRes = await pool.query('SELECT class_id FROM class_students WHERE student_id=$1 LIMIT 1', [student.id]);
    const classData = classRes.rows[0];
    
    let schedule = [];
    if (classData) {
      const scheduleRes = await pool.query(`
        SELECT sc.*, sub.name as subject_name, sub.code as subject_code, u.full_name as lecturer_name
        FROM schedules sc
        JOIN subjects sub ON sc.subject_id=sub.id
        LEFT JOIN lecturers l ON sc.lecturer_id=l.id
        LEFT JOIN users u ON l.user_id=u.id
        WHERE sc.class_id=$1
        ORDER BY sc.day, sc.start_time
      `, [classData.class_id]);
      schedule = scheduleRes.rows;
    }

    res.render('student/dashboard', { title: 'Dashboard Pelajar', student, announcements, currentGrades, attendanceStats, schedule });
  } catch (err) {
    console.error('Student dashboard error:', err);
    res.redirect('/logout');
  }
});

router.get('/profile', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query('SELECT s.*, p.name as program_name, u.full_name, u.email, u.phone FROM students s JOIN users u ON s.user_id=u.id LEFT JOIN programs p ON s.program_id=p.id WHERE s.user_id=$1', [req.session.user.id]);
  res.render('student/profile', { title: 'Profil Pelajar', student: result.rows[0] });
});

router.post('/profile', async (req, res) => {
  const pool = await getDb();
  const { full_name, email, phone, address, parent_name, parent_phone } = req.body;
  const studentRes = await pool.query('SELECT * FROM students WHERE user_id=$1', [req.session.user.id]);
  const student = studentRes.rows[0];

  try {
    await pool.query('UPDATE users SET full_name=$1, email=$2, phone=$3 WHERE id=$4', [full_name, email, phone, student.user_id]);
    await pool.query('UPDATE students SET address=$1, parent_name=$2, parent_phone=$3 WHERE id=$4', [address, parent_name, parent_phone, student.id]);
    req.session.success = 'Profil berjaya dikemaskini.';
  } catch (err) {
    console.error(err);
    req.session.error = 'Ralat mengemaskini profil.';
  }
  res.redirect('/student/profile');
});

router.post('/change-password', async (req, res) => {
  const pool = await getDb();
  const { current_password, new_password } = req.body;
  const userRes = await pool.query('SELECT * FROM users WHERE id=$1', [req.session.user.id]);
  const user = userRes.rows[0];

  if (!bcrypt.compareSync(current_password, user.password)) {
    req.session.error = 'Kata laluan semasa tidak betul.';
    return res.redirect('/student/profile');
  }

  const hashed = bcrypt.hashSync(new_password, 10);
  await pool.query('UPDATE users SET password=$1 WHERE id=$2', [hashed, user.id]);
  req.session.success = 'Kata laluan berjaya ditukar.';
  res.redirect('/student/profile');
});

router.get('/grades', async (req, res) => {
  const pool = await getDb();
  const studentRes = await pool.query('SELECT * FROM students WHERE user_id=$1', [req.session.user.id]);
  const student = studentRes.rows[0];

  const gradesRes = await pool.query(`
    SELECT g.*, s.name as subject_name, s.code as subject_code, s.credit, s.semester
    FROM grades g
    JOIN class_subjects cs ON g.class_subject_id=cs.id
    JOIN subjects s ON cs.subject_id=s.id
    WHERE g.student_id=$1 AND g.grade IS NOT NULL
    ORDER BY s.semester, s.code
  `, [student.id]);

  const semesterData = {};
  let totalPoints = 0, totalCredits = 0;
  for (const g of gradesRes.rows) {
    if (!semesterData[g.semester]) semesterData[g.semester] = { grades: [], gpa: 0, credits: 0 };
    semesterData[g.semester].grades.push(g);
    semesterData[g.semester].credits += g.credit;
    totalPoints += g.grade_point * g.credit;
    totalCredits += g.credit;
  }
  for (const sem of Object.keys(semesterData)) {
    const s = semesterData[sem];
    let pts = 0;
    for (const g of s.grades) pts += g.grade_point * g.credit;
    s.gpa = s.credits > 0 ? (pts / s.credits).toFixed(2) : '0.00';
  }

  const cgpa = totalCredits > 0 ? (totalPoints / totalCredits).toFixed(2) : '0.00';

  res.render('student/grades', { title: 'Keputusan Peperiksaan', semesterData, cgpa, student });
});

router.get('/grades/slip/:semester', async (req, res) => {
  const pool = await getDb();
  const studentRes = await pool.query('SELECT s.*, p.name as program_name, u.full_name, u.email FROM students s JOIN users u ON s.user_id=u.id LEFT JOIN programs p ON s.program_id=p.id WHERE s.user_id=$1', [req.session.user.id]);
  const student = studentRes.rows[0];

  const gradesRes = await pool.query(`
    SELECT g.*, s.name as subject_name, s.code as subject_code, s.credit
    FROM grades g
    JOIN class_subjects cs ON g.class_subject_id=cs.id
    JOIN subjects s ON cs.subject_id=s.id
    WHERE g.student_id=$1 AND s.semester=$2 AND g.grade IS NOT NULL
    ORDER BY s.code
  `, [student.id, req.params.semester]);

  let totalPoints = 0, totalCredits = 0;
  for (const g of gradesRes.rows) { totalPoints += g.grade_point * g.credit; totalCredits += g.credit; }
  const gpa = totalCredits > 0 ? (totalPoints / totalCredits).toFixed(2) : '0.00';

  res.render('student/slip-result', { title: `Slip Keputusan Semester ${req.params.semester}`, student, grades: gradesRes.rows, gpa, semester: req.params.semester, layout: false });
});

router.get('/grades/pdf/:semester', async (req, res) => {
  const pool = await getDb();
  const studentRes = await pool.query('SELECT s.*, p.name as program_name, p.code as program_code, u.full_name FROM students s JOIN users u ON s.user_id=u.id LEFT JOIN programs p ON s.program_id=p.id WHERE s.user_id=$1', [req.session.user.id]);
  const student = studentRes.rows[0];

  const gradesRes = await pool.query(`
    SELECT g.*, s.name as subject_name, s.code as subject_code, s.credit
    FROM grades g JOIN class_subjects cs ON g.class_subject_id=cs.id JOIN subjects s ON cs.subject_id=s.id
    WHERE g.student_id=$1 AND s.semester=$2 AND g.grade IS NOT NULL ORDER BY s.code
  `, [student.id, req.params.semester]);

  let totalPoints = 0, totalCredits = 0;
  for (const g of gradesRes.rows) { totalPoints += g.grade_point * g.credit; totalCredits += g.credit; }
  const gpa = totalCredits > 0 ? (totalPoints / totalCredits).toFixed(2) : '0.00';

  const doc = new PDFDocument({ margin: 50 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename=slip-keputusan-sem${req.params.semester}-${student.ndp || student.id}.pdf`);
  doc.pipe(res);

  doc.fontSize(18).text('ADTEC JTM KAMPUS KUALA LANGAT', { align: 'center' });
  doc.fontSize(14).text('SLIP KEPUTUSAN PEPERIKSAAN', { align: 'center' });
  doc.fontSize(10).text(`Semester ${req.params.semester}`, { align: 'center' });
  doc.moveDown();

  doc.fontSize(10);
  doc.text(`Nama: ${student.full_name}`);
  doc.text(`NDP: ${student.ndp || '-'}`);
  doc.text(`Program: ${student.program_name || '-'}`);
  doc.moveDown();

  const tableTop = doc.y;
  doc.font('Helvetica-Bold');
  doc.text('Kod', 50, tableTop);
  doc.text('Subjek', 150, tableTop);
  doc.text('Kredit', 350, tableTop);
  doc.text('Markah', 400, tableTop);
  doc.text('Gred', 460, tableTop);
  doc.text('Mata', 510, tableTop);
  doc.font('Helvetica');

  let y = tableTop + 20;
  for (const g of gradesRes.rows) {
    doc.text(g.subject_code, 50, y);
    doc.text(g.subject_name, 150, y);
    doc.text(String(g.credit), 350, y);
    doc.text(g.total_mark.toFixed(1), 400, y);
    doc.text(g.grade, 460, y);
    doc.text(g.grade_point.toFixed(2), 510, y);
    y += 18;
  }

  y += 10;
  doc.font('Helvetica-Bold');
  doc.text(`PNGS: ${gpa}`, 400, y);
  doc.text(`PNGK: ${student.cgpa || gpa}`, 400, y + 18);
  doc.font('Helvetica');

  y += 50;
  doc.fontSize(8).text('Dokumen ini dijana secara automatik oleh Sistem Pengurusan Pelajar ADTEC.', 50, y, { align: 'center' });
  doc.text(`Tarikh Cetak: ${new Date().toLocaleDateString('ms-MY')}`, 50, y + 12, { align: 'center' });

  doc.end();
});

router.get('/schedule', async (req, res) => {
  const pool = await getDb();
  const studentRes = await pool.query('SELECT * FROM students WHERE user_id=$1', [req.session.user.id]);
  const student = studentRes.rows[0];
  const classRes = await pool.query('SELECT class_id FROM class_students WHERE student_id=$1 LIMIT 1', [student.id]);
  const classData = classRes.rows[0];

  let schedule = [];
  if (classData) {
    const scheduleRes = await pool.query(`
      SELECT sc.*, sub.name as subject_name, sub.code as subject_code, u.full_name as lecturer_name
      FROM schedules sc
      JOIN subjects sub ON sc.subject_id=sub.id
      LEFT JOIN lecturers l ON sc.lecturer_id=l.id
      LEFT JOIN users u ON l.user_id=u.id
      WHERE sc.class_id=$1
      ORDER BY sc.day, sc.start_time
    `, [classData.class_id]);
    schedule = scheduleRes.rows;
  }

  res.render('student/schedule', { title: 'Jadual Kelas', schedule, student });
});

router.get('/attendance', async (req, res) => {
  const pool = await getDb();
  const studentRes = await pool.query('SELECT * FROM students WHERE user_id=$1', [req.session.user.id]);
  const student = studentRes.rows[0];

  const attendanceRes = await pool.query(`
    SELECT a.*, s.name as subject_name, s.code as subject_code
    FROM attendance a
    JOIN class_subjects cs ON a.class_subject_id=cs.id
    JOIN subjects s ON cs.subject_id=s.id
    WHERE a.student_id=$1
    ORDER BY a.date DESC LIMIT 100
  `, [student.id]);

  const summaryRes = await pool.query(`
    SELECT s.name as subject_name, s.code as subject_code,
           COUNT(CASE WHEN a.status IN ('Hadir','Late') THEN 1 END) as present,
           COUNT(*) as total,
           ROUND(COUNT(CASE WHEN a.status IN ('Hadir','Late') THEN 1 END)*100.0/NULLIF(COUNT(*),0),1) as percentage
    FROM attendance a
    JOIN class_subjects cs ON a.class_subject_id=cs.id
    JOIN subjects s ON cs.subject_id=s.id
    WHERE a.student_id=$1
    GROUP BY s.id, s.name, s.code
  `, [student.id]);

  res.render('student/attendance', { title: 'Kehadiran', attendance: attendanceRes.rows, summary: summaryRes.rows, student });
});

router.post('/attendance/scan', async (req, res) => {
  const pool = await getDb();
  const studentRes = await pool.query('SELECT * FROM students WHERE user_id=$1', [req.session.user.id]);
  const student = studentRes.rows[0];
  const { qr_code } = req.body;

  if (!qr_code) {
    req.session.error = 'Kod QR tidak sah.';
    return res.redirect('/student/attendance');
  }

  const parts = qr_code.split('|');
  if (parts.length < 3) {
    req.session.error = 'Kod QR tidak sah.';
    return res.redirect('/student/attendance');
  }

  const [classSubjectId, date, token] = parts;
  const today = new Date().toISOString().split('T')[0];

  try {
    const existingRes = await pool.query('SELECT * FROM attendance WHERE class_subject_id=$1 AND student_id=$2 AND date=$3', [classSubjectId, student.id, today]);
    if (existingRes.rows.length > 0) {
      req.session.error = 'Anda sudah menandakan kehadiran hari ini.';
      return res.redirect('/student/attendance');
    }

    await pool.query('INSERT INTO attendance (class_subject_id, student_id, date, status, qr_code, marked_at) VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)',
      [classSubjectId, student.id, today, 'Hadir', qr_code]);
    req.session.success = 'Kehadiran berjaya direkodkan!';
  } catch (err) {
    console.error(err);
    req.session.error = 'Ralat merekod kehadiran.';
  }
  res.redirect('/student/attendance');
});

router.get('/announcements', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query("SELECT a.*, u.full_name as author_name FROM announcements a LEFT JOIN users u ON a.author_id=u.id WHERE a.is_published=true AND (a.target_role='all' OR a.target_role='student') ORDER BY a.created_at DESC");
  res.render('student/announcements', { title: 'Pengumuman', announcements: result.rows });
});

router.get('/documents', async (req, res) => {
  const pool = await getDb();
  const studentRes = await pool.query('SELECT * FROM students WHERE user_id=$1', [req.session.user.id]);
  const student = studentRes.rows[0];
  const result = await pool.query('SELECT * FROM documents WHERE student_id=$1 ORDER BY created_at DESC', [student.id]);
  res.render('student/documents', { title: 'Dokumen', documents: result.rows, student });
});

router.post('/documents/request', async (req, res) => {
  const pool = await getDb();
  const studentRes = await pool.query('SELECT * FROM students WHERE user_id=$1', [req.session.user.id]);
  const student = studentRes.rows[0];
  const { type } = req.body;
  try {
    await pool.query('INSERT INTO documents (student_id, type) VALUES ($1, $2)', [student.id, type]);
    req.session.success = 'Permintaan dokumen berjaya dihantar.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/student/documents');
});

router.get('/materials', async (req, res) => {
  const pool = await getDb();
  const studentRes = await pool.query('SELECT * FROM students WHERE user_id=$1', [req.session.user.id]);
  const student = studentRes.rows[0];
  const classRes = await pool.query('SELECT class_id FROM class_students WHERE student_id=$1 LIMIT 1', [student.id]);
  const classData = classRes.rows[0];

  let materials = [];
  if (classData) {
    const subjectIdsRes = await pool.query('SELECT subject_id FROM class_subjects WHERE class_id=$1', [classData.class_id]);
    const subjectIds = subjectIdsRes.rows.map(r => r.subject_id);
    if (subjectIds.length > 0) {
      const materialsRes = await pool.query(`
        SELECT m.*, s.name as subject_name, s.code as subject_code, u.full_name as lecturer_name
        FROM materials m
        JOIN subjects s ON m.subject_id=s.id
        LEFT JOIN lecturers l ON m.lecturer_id=l.id
        LEFT JOIN users u ON l.user_id=u.id
        WHERE m.subject_id = ANY($1)
        ORDER BY m.created_at DESC
      `, [subjectIds]);
      materials = materialsRes.rows;
    }
  }

  res.render('student/materials', { title: 'Bahan Pembelajaran', materials });
});

router.get('/course-registration', async (req, res) => {
  const pool = await getDb();
  const studentRes = await pool.query('SELECT * FROM students WHERE user_id=$1', [req.session.user.id]);
  const student = studentRes.rows[0];
  const registrationsRes = await pool.query(`
    SELECT cr.*, s.name as subject_name, s.code as subject_code, s.credit
    FROM course_registrations cr
    JOIN subjects s ON cr.subject_id=s.id
    WHERE cr.student_id=$1 ORDER BY cr.created_at DESC
  `, [student.id]);
  const availableSubjectsRes = await pool.query('SELECT * FROM subjects WHERE is_active=true AND semester=$1 ORDER BY code', [student.semester]);

  res.render('student/course-registration', { title: 'Pendaftaran Kursus', registrations: registrationsRes.rows, availableSubjects: availableSubjectsRes.rows, student });
});

router.post('/course-registration/register', async (req, res) => {
  const pool = await getDb();
  const studentRes = await pool.query('SELECT * FROM students WHERE user_id=$1', [req.session.user.id]);
  const student = studentRes.rows[0];
  const { subject_id } = req.body;

  try {
    const existingRes = await pool.query('SELECT * FROM course_registrations WHERE student_id=$1 AND subject_id=$2', [student.id, subject_id]);
    if (existingRes.rows.length > 0) {
      req.session.error = 'Anda sudah mendaftar subjek ini.';
      return res.redirect('/student/course-registration');
    }

    await pool.query('INSERT INTO course_registrations (student_id, subject_id, semester) VALUES ($1, $2, $3)', [student.id, subject_id, student.semester]);
    req.session.success = 'Pendaftaran kursus berjaya dihantar.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/student/course-registration');
});

router.get('/helpdesk', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query('SELECT * FROM helpdesk_tickets WHERE user_id=$1 ORDER BY created_at DESC', [req.session.user.id]);
  res.render('student/helpdesk', { title: 'Helpdesk', tickets: result.rows });
});

router.post('/helpdesk/create', async (req, res) => {
  const pool = await getDb();
  const { subject: subj, description, category, priority } = req.body;
  const ticketNumber = 'TKT-' + Date.now().toString(36).toUpperCase();
  try {
    await pool.query('INSERT INTO helpdesk_tickets (ticket_number, user_id, subject, description, category, priority) VALUES ($1, $2, $3, $4, $5, $6)',
      [ticketNumber, req.session.user.id, subj, description, category || 'Umum', priority || 'Medium']);
    req.session.success = `Tiket ${ticketNumber} berjaya dicipta.`;
  } catch (err) {
    console.error(err);
  }
  res.redirect('/student/helpdesk');
});

module.exports = router;
