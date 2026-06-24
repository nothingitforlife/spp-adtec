const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const QRCode = require('qrcode');
const multer = require('multer');
const path = require('path');
const { getDb } = require('../db/postgres');
const { requireAuth, requireRole } = require('../middleware/auth');
const { calculateGrade, calculateWeightedTotal, calculateCGPA } = require('../middleware/gradeCalculator');

const upload = multer({
  storage: multer.diskStorage({
    destination: 'public/uploads/materials',
    filename: (r, f, cb) => cb(null, Date.now() + path.extname(f.originalname))
  }),
  limits: { fileSize: 10 * 1024 * 1024 }
});

router.use(requireAuth, requireRole('lecturer'));

router.get('/', async (req, res) => {
  try {
    const pool = await getDb();
    const lecturerRes = await pool.query('SELECT * FROM lecturers WHERE user_id=$1', [req.session.user.id]);
    const lecturer = lecturerRes.rows[0];
    if (!lecturer) return res.redirect('/logout');

    const myClassesRes = await pool.query(`
      SELECT DISTINCT c.id as class_id, c.name as class_name, c.code as class_code, p.name as program_name
      FROM class_subjects cs
      JOIN classes c ON cs.class_id=c.id
      LEFT JOIN programs p ON c.program_id=p.id
      WHERE cs.lecturer_id=$1
    `, [lecturer.id]);

    const mySubjectsRes = await pool.query(`
      SELECT DISTINCT s.id, s.code, s.name, s.credit, s.semester, c.name as class_name, c.id as class_id, cs.id as class_subject_id
      FROM class_subjects cs
      JOIN subjects s ON cs.subject_id=s.id
      JOIN classes c ON cs.class_id=c.id
      WHERE cs.lecturer_id=$1
    `, [lecturer.id]);

    const todayScheduleRes = await pool.query(`
      SELECT sc.*, sub.name as subject_name, sub.code as subject_code, c.name as class_name
      FROM schedules sc
      JOIN subjects sub ON sc.subject_id=sub.id
      JOIN classes c ON sc.class_id=c.id
      WHERE sc.lecturer_id=$1 AND sc.day=$2
      ORDER BY sc.start_time
    `, [lecturer.id, getDayName()]);

    const totalStudentsRes = await pool.query(`
      SELECT COUNT(DISTINCT cst.student_id) as count
      FROM class_subjects cs
      JOIN class_students cst ON cs.class_id=cst.class_id
      WHERE cs.lecturer_id=$1
    `, [lecturer.id]);

    res.render('lecturer/dashboard', { 
      title: 'Dashboard Pensyarah', 
      lecturer, 
      myClasses: myClassesRes.rows, 
      mySubjects: mySubjectsRes.rows, 
      todaySchedule: todayScheduleRes.rows, 
      totalStudents: parseInt(totalStudentsRes.rows[0]?.count || 0) 
    });
  } catch (err) {
    console.error('Lecturer dashboard error:', err);
    res.redirect('/logout');
  }
});

router.get('/profile', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query('SELECT l.*, u.full_name, u.email, u.phone FROM lecturers l JOIN users u ON l.user_id=u.id WHERE l.user_id=$1', [req.session.user.id]);
  res.render('lecturer/profile', { title: 'Profil Pensyarah', lecturer: result.rows[0] });
});

router.post('/profile', async (req, res) => {
  const pool = await getDb();
  const { full_name, email, phone, department, specialization } = req.body;
  const lecturerRes = await pool.query('SELECT * FROM lecturers WHERE user_id=$1', [req.session.user.id]);
  const lecturer = lecturerRes.rows[0];
  try {
    await pool.query('UPDATE users SET full_name=$1, email=$2, phone=$3 WHERE id=$4', [full_name, email, phone, lecturer.user_id]);
    await pool.query('UPDATE lecturers SET department=$1, specialization=$2 WHERE id=$3', [department, specialization, lecturer.id]);
    req.session.success = 'Profil berjaya dikemaskini.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/lecturer/profile');
});

router.get('/classes', async (req, res) => {
  const pool = await getDb();
  const lecturerRes = await pool.query('SELECT * FROM lecturers WHERE user_id=$1', [req.session.user.id]);
  const lecturer = lecturerRes.rows[0];
  const result = await pool.query(`
    SELECT DISTINCT c.*, p.name as program_name,
      (SELECT COUNT(*) FROM class_students WHERE class_id=c.id) as student_count
    FROM class_subjects cs
    JOIN classes c ON cs.class_id=c.id
    LEFT JOIN programs p ON c.program_id=p.id
    WHERE cs.lecturer_id=$1
    ORDER BY c.code
  `, [lecturer.id]);
  res.render('lecturer/classes', { title: 'Kelas Saya', classes: result.rows, lecturer });
});

router.get('/grades/:classSubjectId', async (req, res) => {
  const pool = await getDb();
  const lecturerRes = await pool.query('SELECT * FROM lecturers WHERE user_id=$1', [req.session.user.id]);
  const lecturer = lecturerRes.rows[0];
  const classSubjectRes = await pool.query(`
    SELECT cs.*, s.name as subject_name, s.code as subject_code, s.credit, c.name as class_name
    FROM class_subjects cs
    JOIN subjects s ON cs.subject_id=s.id
    JOIN classes c ON cs.class_id=c.id
    WHERE cs.id=$1 AND cs.lecturer_id=$2
  `, [req.params.classSubjectId, lecturer.id]);

  const classSubject = classSubjectRes.rows[0];
  if (!classSubject) { req.session.error = 'Kelas tidak dijumpai.'; return res.redirect('/lecturer/classes'); }

  const studentsRes = await pool.query(`
    SELECT st.id, st.ndp, u.full_name
    FROM class_students cst
    JOIN students st ON cst.student_id=st.id
    JOIN users u ON st.user_id=u.id
    WHERE cst.class_id=$1
    ORDER BY u.full_name
  `, [classSubject.class_id]);

  const studentsWithGrades = [];
  for (const s of studentsRes.rows) {
    const gradeRes = await pool.query('SELECT * FROM grades WHERE class_subject_id=$1 AND student_id=$2', [req.params.classSubjectId, s.id]);
    studentsWithGrades.push({ ...s, grade: gradeRes.rows[0] || null });
  }

  res.render('lecturer/grades', { title: `Markah - ${classSubject.subject_code}`, classSubject, students: studentsWithGrades });
});

router.post('/grades/:classSubjectId/save', async (req, res) => {
  const pool = await getDb();
  const lecturerRes = await pool.query('SELECT * FROM lecturers WHERE user_id=$1', [req.session.user.id]);
  const lecturer = lecturerRes.rows[0];
  const classSubjectRes = await pool.query('SELECT * FROM class_subjects WHERE id=$1 AND lecturer_id=$2', [req.params.classSubjectId, lecturer.id]);
  if (!classSubjectRes.rows[0]) { req.session.error = 'Akses ditolak.'; return res.redirect('/lecturer/classes'); }

  const { students: gradesData } = req.body;
  const parsedGrades = typeof gradesData === 'string' ? JSON.parse(gradesData) : gradesData;

  try {
    for (const sd of parsedGrades) {
      const gradeInput = {
        assignment: parseFloat(sd.assignment) || 0,
        quiz: parseFloat(sd.quiz) || 0,
        test: parseFloat(sd.test) || 0,
        project: parseFloat(sd.project) || 0,
        practical: parseFloat(sd.practical) || 0,
        final_exam: parseFloat(sd.final_exam) || 0,
        assignment_weight: 10, quiz_weight: 10, test_weight: 10,
        project_weight: 10, practical_weight: 20, final_exam_weight: 40
      };
      const totalMark = calculateWeightedTotal(gradeInput);
      const { grade, gradePoint } = calculateGrade(totalMark);
      const status = totalMark >= 40 ? 'Lulus' : 'Gagal';

      const existingRes = await pool.query('SELECT id FROM grades WHERE class_subject_id=$1 AND student_id=$2', [req.params.classSubjectId, sd.student_id]);
      if (existingRes.rows.length > 0) {
        await pool.query(`UPDATE grades SET assignment=$1, quiz=$2, test=$3, project=$4, practical=$5, final_exam=$6,
          total_mark=$7, grade=$8, grade_point=$9, status=$10, updated_at=CURRENT_TIMESTAMP
          WHERE class_subject_id=$11 AND student_id=$12`,
          [gradeInput.assignment, gradeInput.quiz, gradeInput.test, gradeInput.project, gradeInput.practical, gradeInput.final_exam,
            totalMark, grade, gradePoint, status, req.params.classSubjectId, sd.student_id]);
      } else {
        await pool.query(`INSERT INTO grades (class_subject_id, student_id, assignment, quiz, test, project, practical, final_exam,
          assignment_weight, quiz_weight, test_weight, project_weight, practical_weight, final_exam_weight,
          total_mark, grade, grade_point, status)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
          [req.params.classSubjectId, sd.student_id,
            gradeInput.assignment, gradeInput.quiz, gradeInput.test, gradeInput.project, gradeInput.practical, gradeInput.final_exam,
            gradeInput.assignment_weight, gradeInput.quiz_weight, gradeInput.test_weight, gradeInput.project_weight, gradeInput.practical_weight, gradeInput.final_exam_weight,
            totalMark, grade, gradePoint, status]);
      }

      await calculateCGPA(sd.student_id);
    }
    req.session.success = 'Markah pelajar berjaya disimpan.';
  } catch (err) {
    console.error(err);
    req.session.error = 'Ralat menyimpan markah.';
  }
  res.redirect(`/lecturer/grades/${req.params.classSubjectId}`);
});

router.get('/attendance/:classSubjectId', async (req, res) => {
  const pool = await getDb();
  const lecturerRes = await pool.query('SELECT * FROM lecturers WHERE user_id=$1', [req.session.user.id]);
  const lecturer = lecturerRes.rows[0];
  const classSubjectRes = await pool.query(`
    SELECT cs.*, s.name as subject_name, s.code as subject_code, c.name as class_name, c.id as class_id
    FROM class_subjects cs JOIN subjects s ON cs.subject_id=s.id JOIN classes c ON cs.class_id=c.id
    WHERE cs.id=$1 AND cs.lecturer_id=$2
  `, [req.params.classSubjectId, lecturer.id]);

  const classSubject = classSubjectRes.rows[0];
  if (!classSubject) { req.session.error = 'Kelas tidak dijumpai.'; return res.redirect('/lecturer/classes'); }

  const today = new Date().toISOString().split('T')[0];
  const studentsRes = await pool.query(`
    SELECT st.id, st.ndp, u.full_name,
      (SELECT status FROM attendance WHERE class_subject_id=$1 AND student_id=st.id AND date=$2) as today_status
    FROM class_students cst
    JOIN students st ON cst.student_id=st.id
    JOIN users u ON st.user_id=u.id
    WHERE cst.class_id=$3
    ORDER BY u.full_name
  `, [req.params.classSubjectId, today, classSubject.class_id]);

  const attendanceHistoryRes = await pool.query(`
    SELECT date, COUNT(CASE WHEN status IN ('Hadir','Late') THEN 1 END) as present, COUNT(*) as total
    FROM attendance WHERE class_subject_id=$1 GROUP BY date ORDER BY date DESC LIMIT 20
  `, [req.params.classSubjectId]);

  res.render('lecturer/attendance', { title: `Kehadiran - ${classSubject.subject_code}`, classSubject, students: studentsRes.rows, attendanceHistory: attendanceHistoryRes.rows, today });
});

router.post('/attendance/:classSubjectId/save', async (req, res) => {
  const pool = await getDb();
  const lecturerRes = await pool.query('SELECT * FROM lecturers WHERE user_id=$1', [req.session.user.id]);
  const lecturer = lecturerRes.rows[0];
  const classSubjectRes = await pool.query('SELECT * FROM class_subjects WHERE id=$1 AND lecturer_id=$2', [req.params.classSubjectId, lecturer.id]);
  if (!classSubjectRes.rows[0]) return res.redirect('/lecturer/classes');

  const { date, records } = req.body;
  const parsedRecords = typeof records === 'string' ? JSON.parse(records) : records;

  try {
    for (const r of parsedRecords) {
      await pool.query('INSERT INTO attendance (class_subject_id, student_id, date, status, marked_at) VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP) ON CONFLICT (class_subject_id, student_id, date) DO UPDATE SET status=$4, marked_at=CURRENT_TIMESTAMP',
        [req.params.classSubjectId, r.student_id, date, r.status]);
    }
    req.session.success = 'Kehadiran berjaya disimpan.';
  } catch (err) {
    console.error(err);
  }
  res.redirect(`/lecturer/attendance/${req.params.classSubjectId}`);
});

router.get('/attendance/:classSubjectId/qrcode', async (req, res) => {
  const pool = await getDb();
  const lecturerRes = await pool.query('SELECT * FROM lecturers WHERE user_id=$1', [req.session.user.id]);
  const lecturer = lecturerRes.rows[0];
  const classSubjectRes = await pool.query('SELECT cs.*, s.name as subject_name FROM class_subjects cs JOIN subjects s ON cs.subject_id=s.id WHERE cs.id=$1 AND cs.lecturer_id=$2', [req.params.classSubjectId, lecturer.id]);
  const classSubject = classSubjectRes.rows[0];
  if (!classSubject) return res.status(404).send('Not found');

  const today = new Date().toISOString().split('T')[0];
  const token = Date.now().toString(36);
  const qrData = `${req.params.classSubjectId}|${today}|${token}`;

  try {
    const qrImage = await QRCode.toDataURL(qrData, { width: 300, margin: 2 });
    res.render('lecturer/qr-code', { title: 'QR Kod Kehadiran', classSubject, qrImage, qrData, today });
  } catch (e) {
    res.status(500).send('Error generating QR');
  }
});

router.get('/materials', async (req, res) => {
  const pool = await getDb();
  const lecturerRes = await pool.query('SELECT * FROM lecturers WHERE user_id=$1', [req.session.user.id]);
  const lecturer = lecturerRes.rows[0];
  const materialsRes = await pool.query(`
    SELECT m.*, s.name as subject_name, s.code as subject_code
    FROM materials m
    JOIN subjects s ON m.subject_id=s.id
    WHERE m.lecturer_id=$1
    ORDER BY m.created_at DESC
  `, [lecturer.id]);
  const subjectsRes = await pool.query(`
    SELECT DISTINCT s.* FROM subjects s
    JOIN class_subjects cs ON s.id=cs.subject_id
    WHERE cs.lecturer_id=$1
  `, [lecturer.id]);
  res.render('lecturer/materials', { title: 'Bahan Pembelajaran', materials: materialsRes.rows, subjects: subjectsRes.rows });
});

router.post('/materials/upload', upload.single('file'), async (req, res) => {
  const pool = await getDb();
  const lecturerRes = await pool.query('SELECT * FROM lecturers WHERE user_id=$1', [req.session.user.id]);
  const lecturer = lecturerRes.rows[0];
  const { subject_id, title, description, category } = req.body;
  const filePath = req.file ? `/uploads/materials/${req.file.filename}` : null;
  const fileType = req.file ? req.file.mimetype : null;

  try {
    await pool.query('INSERT INTO materials (subject_id, lecturer_id, title, description, file_path, file_type, category) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [subject_id, lecturer.id, title, description, filePath, fileType, category || 'Lain-lain']);
    req.session.success = 'Bahan berjaya dimuat naik.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/lecturer/materials');
});

router.get('/schedule', async (req, res) => {
  const pool = await getDb();
  const lecturerRes = await pool.query('SELECT * FROM lecturers WHERE user_id=$1', [req.session.user.id]);
  const lecturer = lecturerRes.rows[0];
  const result = await pool.query(`
    SELECT sc.*, sub.name as subject_name, sub.code as subject_code, c.name as class_name
    FROM schedules sc
    JOIN subjects sub ON sc.subject_id=sub.id
    JOIN classes c ON sc.class_id=c.id
    WHERE sc.lecturer_id=$1
    ORDER BY sc.day, sc.start_time
  `, [lecturer.id]);
  res.render('lecturer/schedule', { title: 'Jadual Mengajar', schedule: result.rows });
});

router.get('/reports/:classSubjectId', async (req, res) => {
  const pool = await getDb();
  const lecturerRes = await pool.query('SELECT * FROM lecturers WHERE user_id=$1', [req.session.user.id]);
  const lecturer = lecturerRes.rows[0];
  const classSubjectRes = await pool.query(`
    SELECT cs.*, s.name as subject_name, s.code as subject_code, c.name as class_name
    FROM class_subjects cs JOIN subjects s ON cs.subject_id=s.id JOIN classes c ON cs.class_id=c.id
    WHERE cs.id=$1 AND cs.lecturer_id=$2
  `, [req.params.classSubjectId, lecturer.id]);
  const classSubject = classSubjectRes.rows[0];
  if (!classSubject) return res.redirect('/lecturer/classes');

  const resultsRes = await pool.query(`
    SELECT g.*, st.ndp, u.full_name
    FROM grades g
    JOIN students st ON g.student_id=st.id
    JOIN users u ON st.user_id=u.id
    WHERE g.class_subject_id=$1
    ORDER BY g.total_mark DESC
  `, [req.params.classSubjectId]);

  const results = resultsRes.rows;
  const stats = {
    total: results.length,
    passed: results.filter(r => r.grade_point >= 1).length,
    failed: results.filter(r => r.grade_point < 1).length,
    avg: results.length > 0 ? (results.reduce((a, r) => a + r.total_mark, 0) / results.length).toFixed(1) : 0,
    highest: results.length > 0 ? Math.max(...results.map(r => r.total_mark)).toFixed(1) : 0,
    lowest: results.length > 0 ? Math.min(...results.map(r => r.total_mark)).toFixed(1) : 0
  };

  res.render('lecturer/class-report', { title: `Laporan Kelas - ${classSubject.subject_code}`, classSubject, results, stats });
});

function getDayName() {
  const days = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu'];
  return days[new Date().getDay()];
}

module.exports = router;
