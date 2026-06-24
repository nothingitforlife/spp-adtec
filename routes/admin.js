const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { getDb } = require('../db/postgres');
const { requireAuth, requireRole, logActivity } = require('../middleware/auth');

router.use(requireAuth, requireRole('admin'));

router.get('/', async (req, res) => {
  try {
    const pool = await getDb();
    const stats = {};
    
    const studentsRes = await pool.query('SELECT COUNT(*) as c FROM students');
    stats.students = parseInt(studentsRes.rows[0].c);
    
    const lecturersRes = await pool.query('SELECT COUNT(*) as c FROM lecturers');
    stats.lecturers = parseInt(lecturersRes.rows[0].c);
    
    const programsRes = await pool.query('SELECT COUNT(*) as c FROM programs WHERE is_active=true');
    stats.programs = parseInt(programsRes.rows[0].c);
    
    const subjectsRes = await pool.query('SELECT COUNT(*) as c FROM subjects WHERE is_active=true');
    stats.subjects = parseInt(subjectsRes.rows[0].c);
    
    const classesRes = await pool.query('SELECT COUNT(*) as c FROM classes');
    stats.classes = parseInt(classesRes.rows[0].c);
    
    const announcementsRes = await pool.query('SELECT COUNT(*) as c FROM announcements WHERE is_published=true');
    stats.announcements = parseInt(announcementsRes.rows[0].c);
    
    const avgCgpaRes = await pool.query('SELECT AVG(cgpa) as avg FROM students WHERE cgpa > 0');
    stats.avgCgpa = avgCgpaRes.rows[0].avg || 0;
    
    const attendanceRes = await pool.query("SELECT COUNT(CASE WHEN status IN ('Hadir','Late') THEN 1 END)*100.0/NULLIF(COUNT(*),0) as pct FROM attendance WHERE date >= date_trunc('month', CURRENT_DATE)::date");
    stats.attendance = attendanceRes.rows[0].pct || 0;

    const recentStudentsRes = await pool.query(`
      SELECT s.*, u.full_name, p.name as program_name 
      FROM students s 
      JOIN users u ON s.user_id=u.id 
      LEFT JOIN programs p ON s.program_id=p.id 
      ORDER BY s.created_at DESC LIMIT 5
    `);
    const recentStudents = recentStudentsRes.rows;
    
    const recentAnnouncementsRes = await pool.query('SELECT * FROM announcements WHERE is_published=true ORDER BY created_at DESC LIMIT 5');
    const recentAnnouncements = recentAnnouncementsRes.rows;
    
    const gradeDistributionRes = await pool.query(`
      SELECT grade, COUNT(*) as count FROM grades WHERE grade IS NOT NULL 
      GROUP BY grade ORDER BY CASE grade 
        WHEN 'A+' THEN 1 WHEN 'A' THEN 2 WHEN 'A-' THEN 3 WHEN 'B+' THEN 4 
        WHEN 'B' THEN 5 WHEN 'B-' THEN 6 WHEN 'C+' THEN 7 WHEN 'C' THEN 8 
        WHEN 'C-' THEN 9 WHEN 'D' THEN 10 ELSE 11 END
    `);
    const gradeDistribution = gradeDistributionRes.rows;

    res.render('admin/dashboard', { title: 'Dashboard Admin', stats, recentStudents, recentAnnouncements, gradeDistribution });
  } catch (err) {
    console.error('Admin dashboard error:', err);
    req.session.error = 'Ralat memuat dashboard.';
    res.render('admin/dashboard', { title: 'Dashboard Admin', stats: {}, recentStudents: [], recentAnnouncements: [], gradeDistribution: [] });
  }
});

// Students Management
router.get('/students', async (req, res) => {
  try {
    const pool = await getDb();
    const result = await pool.query('SELECT s.*, u.full_name, u.email, u.username, p.name as program_name, p.code as program_code FROM students s JOIN users u ON s.user_id=u.id LEFT JOIN programs p ON s.program_id=p.id ORDER BY s.ndp');
    res.render('admin/students', { title: 'Pengurusan Pelajar', students: result.rows });
  } catch (err) {
    console.error(err);
    res.render('admin/students', { title: 'Pengurusan Pelajar', students: [] });
  }
});

router.get('/students/add', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query('SELECT * FROM programs WHERE is_active=true ORDER BY name');
  res.render('admin/student-form', { title: 'Tambah Pelajar', student: null, programs: result.rows });
});

router.post('/students/add', async (req, res) => {
  const pool = await getDb();
  const { ndp, full_name, email, phone, ic_number, gender, race, religion, date_of_birth, address, program_id, semester, status, enrollment_year, parent_name, parent_phone } = req.body;
  const password = bcrypt.hashSync(ndp, 10);

  try {
    const userResult = await pool.query(
      'INSERT INTO users (username, password, role, full_name, email, phone) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [ndp, password, 'student', full_name, email, phone]
    );
    const userId = userResult.rows[0].id;
    
    await pool.query(
      'INSERT INTO students (user_id, ndp, ic_number, gender, race, religion, date_of_birth, address, program_id, semester, status, enrollment_year, parent_name, parent_phone) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)',
      [userId, ndp, ic_number, gender, race, religion, date_of_birth, address, program_id, semester || 1, status || 'Aktif', enrollment_year, parent_name, parent_phone]
    );
    
    const logFn = await logActivity(pool);
    await logFn(req.session.user.id, 'CREATE', 'Student', `Added student ${ndp} - ${full_name}`, req);

    req.session.success = 'Pelajar berjaya ditambah.';
    res.redirect('/admin/students');
  } catch (err) {
    console.error(err);
    req.session.error = 'Ralat menambah pelajar.';
    res.redirect('/admin/students');
  }
});

router.get('/students/edit/:id', async (req, res) => {
  const pool = await getDb();
  try {
    const studentRes = await pool.query('SELECT s.*, u.full_name, u.email, u.phone, u.username FROM students s JOIN users u ON s.user_id=u.id WHERE s.id = $1', [req.params.id]);
    const student = studentRes.rows[0];
    const programsRes = await pool.query('SELECT * FROM programs WHERE is_active=true ORDER BY name');
    
    if (!student) {
      req.session.error = 'Pelajar tidak dijumpai.';
      return res.redirect('/admin/students');
    }
    res.render('admin/student-form', { title: 'Kemaskini Pelajar', student, programs: programsRes.rows });
  } catch (err) {
    console.error(err);
    req.session.error = 'Ralat memuat pelajar.';
    res.redirect('/admin/students');
  }
});

router.post('/students/edit/:id', async (req, res) => {
  const pool = await getDb();
  const { full_name, email, phone, ic_number, gender, race, religion, date_of_birth, address, program_id, semester, status, enrollment_year, parent_name, parent_phone } = req.body;

  try {
    const studentRes = await pool.query('SELECT * FROM students WHERE id = $1', [req.params.id]);
    const student = studentRes.rows[0];
    
    await pool.query('UPDATE users SET full_name=$1, email=$2, phone=$3 WHERE id=$4', [full_name, email, phone, student.user_id]);
    await pool.query('UPDATE students SET ic_number=$1, gender=$2, race=$3, religion=$4, date_of_birth=$5, address=$6, program_id=$7, semester=$8, status=$9, enrollment_year=$10, parent_name=$11, parent_phone=$12 WHERE id=$13',
      [ic_number, gender, race, religion, date_of_birth, address, program_id, semester, status, enrollment_year, parent_name, parent_phone, req.params.id]);

    req.session.success = 'Maklumat pelajar berjaya dikemaskini.';
    res.redirect('/admin/students');
  } catch (err) {
    console.error(err);
    req.session.error = 'Ralat mengemaskini pelajar.';
    res.redirect('/admin/students');
  }
});

router.post('/students/delete/:id', async (req, res) => {
  const pool = await getDb();
  try {
    const studentRes = await pool.query('SELECT * FROM students WHERE id = $1', [req.params.id]);
    const student = studentRes.rows[0];
    if (student) {
      await pool.query('DELETE FROM grades WHERE student_id = $1', [student.id]);
      await pool.query('DELETE FROM attendance WHERE student_id = $1', [student.id]);
      await pool.query('DELETE FROM class_students WHERE student_id = $1', [student.id]);
      await pool.query('DELETE FROM students WHERE id = $1', [student.id]);
      await pool.query('DELETE FROM users WHERE id = $1', [student.user_id]);
    }
    req.session.success = 'Pelajar berjaya dipadam.';
  } catch (err) {
    console.error(err);
    req.session.error = 'Ralat memadam pelajar.';
  }
  res.redirect('/admin/students');
});

// Lecturers Management
router.get('/lecturers', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query('SELECT l.*, u.full_name, u.email, u.username FROM lecturers l JOIN users u ON l.user_id=u.id ORDER BY l.staff_id');
  res.render('admin/lecturers', { title: 'Pengurusan Pensyarah', lecturers: result.rows });
});

router.get('/lecturers/add', (req, res) => {
  res.render('admin/lecturer-form', { title: 'Tambah Pensyarah', lecturer: null });
});

router.post('/lecturers/add', async (req, res) => {
  const pool = await getDb();
  const { staff_id, full_name, email, phone, department, specialization, qualification } = req.body;
  const password = bcrypt.hashSync(staff_id, 10);

  try {
    const userResult = await pool.query(
      'INSERT INTO users (username, password, role, full_name, email, phone) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [staff_id, password, 'lecturer', full_name, email, phone]
    );
    const userId = userResult.rows[0].id;
    await pool.query(
      'INSERT INTO lecturers (user_id, staff_id, department, specialization, qualification) VALUES ($1, $2, $3, $4, $5)',
      [userId, staff_id, department, specialization, qualification]
    );
    req.session.success = 'Pensyarah berjaya ditambah.';
  } catch (err) {
    console.error(err);
    req.session.error = 'Ralat menambah pensyarah.';
  }
  res.redirect('/admin/lecturers');
});

router.get('/lecturers/edit/:id', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query('SELECT l.*, u.full_name, u.email, u.phone FROM lecturers l JOIN users u ON l.user_id=u.id WHERE l.id = $1', [req.params.id]);
  const lecturer = result.rows[0];
  if (!lecturer) {
    req.session.error = 'Pensyarah tidak dijumpai.';
    return res.redirect('/admin/lecturers');
  }
  res.render('admin/lecturer-form', { title: 'Kemaskini Pensyarah', lecturer });
});

router.post('/lecturers/edit/:id', async (req, res) => {
  const pool = await getDb();
  const { full_name, email, phone, department, specialization, qualification } = req.body;
  try {
    const lecturerRes = await pool.query('SELECT * FROM lecturers WHERE id = $1', [req.params.id]);
    const lecturer = lecturerRes.rows[0];
    await pool.query('UPDATE users SET full_name=$1, email=$2, phone=$3 WHERE id=$4', [full_name, email, phone, lecturer.user_id]);
    await pool.query('UPDATE lecturers SET department=$1, specialization=$2, qualification=$3 WHERE id=$4', [department, specialization, qualification, req.params.id]);
    req.session.success = 'Maklumat pensyarah berjaya dikemaskini.';
  } catch (err) {
    console.error(err);
    req.session.error = 'Ralat mengemaskini pensyarah.';
  }
  res.redirect('/admin/lecturers');
});

router.post('/lecturers/delete/:id', async (req, res) => {
  const pool = await getDb();
  try {
    const lecturerRes = await pool.query('SELECT * FROM lecturers WHERE id = $1', [req.params.id]);
    const lecturer = lecturerRes.rows[0];
    if (lecturer) {
      await pool.query('DELETE FROM lecturers WHERE id = $1', [lecturer.id]);
      await pool.query('DELETE FROM users WHERE id = $1', [lecturer.user_id]);
    }
    req.session.success = 'Pensyarah berjaya dipadam.';
  } catch (err) {
    console.error(err);
    req.session.error = 'Ralat memadam pensyarah.';
  }
  res.redirect('/admin/lecturers');
});

// Supervisors Management
router.get('/supervisors', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query('SELECT sv.*, u.full_name, u.email FROM supervisors sv JOIN users u ON sv.user_id=u.id ORDER BY sv.supervisor_id');
  res.render('admin/supervisors', { title: 'Pengurusan Penyelia', supervisors: result.rows });
});

router.get('/supervisors/add', (req, res) => {
  res.render('admin/supervisor-form', { title: 'Tambah Penyelia', supervisor: null });
});

router.post('/supervisors/add', async (req, res) => {
  const pool = await getDb();
  const { supervisor_id, full_name, email, phone, department } = req.body;
  const password = bcrypt.hashSync(supervisor_id, 10);
  try {
    const userResult = await pool.query(
      'INSERT INTO users (username, password, role, full_name, email, phone) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [supervisor_id, password, 'supervisor', full_name, email, phone]
    );
    const userId = userResult.rows[0].id;
    await pool.query('INSERT INTO supervisors (user_id, supervisor_id, department) VALUES ($1, $2, $3)', [userId, supervisor_id, department]);
    req.session.success = 'Penyelia berjaya ditambah.';
  } catch (err) {
    console.error(err);
    req.session.error = 'Ralat menambah penyelia.';
  }
  res.redirect('/admin/supervisors');
});

router.post('/supervisors/delete/:id', async (req, res) => {
  const pool = await getDb();
  try {
    const svRes = await pool.query('SELECT * FROM supervisors WHERE id = $1', [req.params.id]);
    const sv = svRes.rows[0];
    if (sv) {
      await pool.query('DELETE FROM supervisors WHERE id = $1', [sv.id]);
      await pool.query('DELETE FROM users WHERE id = $1', [sv.user_id]);
    }
    req.session.success = 'Penyelia berjaya dipadam.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/admin/supervisors');
});

// Programs Management
router.get('/programs', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query(`
    SELECT p.*, 
      (SELECT COUNT(*) FROM students WHERE program_id=p.id) as student_count, 
      (SELECT COUNT(*) FROM subjects WHERE program_id=p.id) as subject_count 
    FROM programs p ORDER BY p.code
  `);
  res.render('admin/programs', { title: 'Pengurusan Program', programs: result.rows });
});

router.get('/programs/add', (req, res) => {
  res.render('admin/program-form', { title: 'Tambah Program', program: null });
});

router.post('/programs/add', async (req, res) => {
  const pool = await getDb();
  const { code, name, department, duration_semesters, description } = req.body;
  try {
    await pool.query('INSERT INTO programs (code, name, department, duration_semesters, description) VALUES ($1, $2, $3, $4, $5)', 
      [code, name, department, duration_semesters || 6, description]);
    req.session.success = 'Program berjaya ditambah.';
  } catch (err) {
    console.error(err);
    req.session.error = 'Ralat menambah program.';
  }
  res.redirect('/admin/programs');
});

router.get('/programs/edit/:id', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query('SELECT * FROM programs WHERE id = $1', [req.params.id]);
  const program = result.rows[0];
  if (!program) {
    req.session.error = 'Program tidak dijumpai.';
    return res.redirect('/admin/programs');
  }
  res.render('admin/program-form', { title: 'Kemaskini Program', program });
});

router.post('/programs/edit/:id', async (req, res) => {
  const pool = await getDb();
  const { code, name, department, duration_semesters, description, is_active } = req.body;
  try {
    await pool.query('UPDATE programs SET code=$1, name=$2, department=$3, duration_semesters=$4, description=$5, is_active=$6 WHERE id=$7',
      [code, name, department, duration_semesters, description, is_active === 'on' || is_active === '1' || is_active === true, req.params.id]);
    req.session.success = 'Program berjaya dikemaskini.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/admin/programs');
});

router.post('/programs/delete/:id', async (req, res) => {
  const pool = await getDb();
  try {
    await pool.query('DELETE FROM programs WHERE id = $1', [req.params.id]);
    req.session.success = 'Program berjaya dipadam.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/admin/programs');
});

// Subjects Management
router.get('/subjects', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query('SELECT s.*, p.name as program_name, p.code as program_code FROM subjects s LEFT JOIN programs p ON s.program_id=p.id ORDER BY s.code');
  res.render('admin/subjects', { title: 'Pengurusan Subjek', subjects: result.rows });
});

router.get('/subjects/add', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query('SELECT * FROM programs WHERE is_active=true ORDER BY name');
  res.render('admin/subject-form', { title: 'Tambah Subjek', subject: null, programs: result.rows });
});

router.post('/subjects/add', async (req, res) => {
  const pool = await getDb();
  const { code, name, credit, semester, program_id, description } = req.body;
  try {
    await pool.query('INSERT INTO subjects (code, name, credit, semester, program_id, description) VALUES ($1, $2, $3, $4, $5, $6)',
      [code, name, credit, semester, program_id || null, description]);
    req.session.success = 'Subjek berjaya ditambah.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/admin/subjects');
});

router.get('/subjects/edit/:id', async (req, res) => {
  const pool = await getDb();
  const subjectRes = await pool.query('SELECT * FROM subjects WHERE id = $1', [req.params.id]);
  const programsRes = await pool.query('SELECT * FROM programs WHERE is_active=true ORDER BY name');
  res.render('admin/subject-form', { title: 'Kemaskini Subjek', subject: subjectRes.rows[0], programs: programsRes.rows });
});

router.post('/subjects/edit/:id', async (req, res) => {
  const pool = await getDb();
  const { code, name, credit, semester, program_id, description } = req.body;
  try {
    await pool.query('UPDATE subjects SET code=$1, name=$2, credit=$3, semester=$4, program_id=$5, description=$6 WHERE id=$7',
      [code, name, credit, semester, program_id || null, description, req.params.id]);
    req.session.success = 'Subjek berjaya dikemaskini.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/admin/subjects');
});

router.post('/subjects/delete/:id', async (req, res) => {
  const pool = await getDb();
  try {
    await pool.query('DELETE FROM subjects WHERE id = $1', [req.params.id]);
    req.session.success = 'Subjek berjaya dipadam.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/admin/subjects');
});

// Classes Management
router.get('/classes', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query('SELECT c.*, p.name as program_name FROM classes c LEFT JOIN programs p ON c.program_id=p.id ORDER BY c.code');
  res.render('admin/classes', { title: 'Pengurusan Kelas', classes: result.rows });
});

router.get('/classes/add', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query('SELECT * FROM programs WHERE is_active=true ORDER BY name');
  res.render('admin/class-form', { title: 'Tambah Kelas', cls: null, programs: result.rows });
});

router.post('/classes/add', async (req, res) => {
  const pool = await getDb();
  const { code, name, program_id, semester, intake } = req.body;
  try {
    await pool.query('INSERT INTO classes (code, name, program_id, semester, intake) VALUES ($1, $2, $3, $4, $5)',
      [code, name, program_id, semester, intake]);
    req.session.success = 'Kelas berjaya ditambah.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/admin/classes');
});

router.get('/classes/edit/:id', async (req, res) => {
  const pool = await getDb();
  const clsRes = await pool.query('SELECT * FROM classes WHERE id = $1', [req.params.id]);
  const programsRes = await pool.query('SELECT * FROM programs WHERE is_active=true ORDER BY name');
  res.render('admin/class-form', { title: 'Kemaskini Kelas', cls: clsRes.rows[0], programs: programsRes.rows });
});

router.post('/classes/edit/:id', async (req, res) => {
  const pool = await getDb();
  const { code, name, program_id, semester, intake } = req.body;
  try {
    await pool.query('UPDATE classes SET code=$1, name=$2, program_id=$3, semester=$4, intake=$5 WHERE id=$6',
      [code, name, program_id, semester, intake, req.params.id]);
    req.session.success = 'Kelas berjaya dikemaskini.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/admin/classes');
});

router.post('/classes/delete/:id', async (req, res) => {
  const pool = await getDb();
  try {
    await pool.query('DELETE FROM classes WHERE id = $1', [req.params.id]);
    req.session.success = 'Kelas berjaya dipadam.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/admin/classes');
});

// Announcements
router.get('/announcements', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query('SELECT a.*, u.full_name as author_name FROM announcements a LEFT JOIN users u ON a.author_id=u.id ORDER BY a.created_at DESC');
  res.render('admin/announcements', { title: 'Pengurusan Pengumuman', announcements: result.rows });
});

router.get('/announcements/add', (req, res) => {
  res.render('admin/announcement-form', { title: 'Tambah Pengumuman', announcement: null });
});

router.post('/announcements/add', async (req, res) => {
  const pool = await getDb();
  const { title, content, type, target_role, priority, expires_at } = req.body;
  try {
    await pool.query('INSERT INTO announcements (title, content, type, target_role, priority, author_id, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [title, content, type, target_role || 'all', priority || 0, req.session.user.id, expires_at || null]);
    req.session.success = 'Pengumuman berjaya diterbitkan.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/admin/announcements');
});

router.post('/announcements/delete/:id', async (req, res) => {
  const pool = await getDb();
  try {
    await pool.query('DELETE FROM announcements WHERE id = $1', [req.params.id]);
    req.session.success = 'Pengumuman berjaya dipadam.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/admin/announcements');
});

// Schedule Management
router.get('/schedules', async (req, res) => {
  const pool = await getDb();
  const classesRes = await pool.query('SELECT c.*, p.name as program_name FROM classes c LEFT JOIN programs p ON c.program_id=p.id ORDER BY c.code');
  const schedulesRes = await pool.query(`
    SELECT sc.*, sub.name as subject_name, sub.code as subject_code, u.full_name as lecturer_name, c.name as class_name
    FROM schedules sc
    LEFT JOIN subjects sub ON sc.subject_id=sub.id
    LEFT JOIN lecturers l ON sc.lecturer_id=l.id
    LEFT JOIN users u ON l.user_id=u.id
    LEFT JOIN classes c ON sc.class_id=c.id
    ORDER BY sc.day, sc.start_time
  `);
  res.render('admin/schedules', { title: 'Pengurusan Jadual', classes: classesRes.rows, schedules: schedulesRes.rows });
});

router.post('/schedules/add', async (req, res) => {
  const pool = await getDb();
  const { class_id, subject_id, lecturer_id, day, start_time, end_time, room, building, type } = req.body;
  try {
    await pool.query('INSERT INTO schedules (class_id, subject_id, lecturer_id, day, start_time, end_time, room, building, type) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
      [class_id, subject_id, lecturer_id || null, day, start_time, end_time, room, building, type || 'Lecture']);
    req.session.success = 'Jadual berjaya ditambah.';
  } catch (err) {
    console.error(err);
    req.session.error = 'Ralat menambah jadual.';
  }
  res.redirect('/admin/schedules');
});

router.post('/schedules/delete/:id', async (req, res) => {
  const pool = await getDb();
  try {
    await pool.query('DELETE FROM schedules WHERE id = $1', [req.params.id]);
    req.session.success = 'Jadual berjaya dipadam.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/admin/schedules');
});

// Semesters
router.get('/semesters', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query('SELECT * FROM semesters ORDER BY start_date DESC');
  res.render('admin/semesters', { title: 'Pengurusan Semester', semesters: result.rows });
});

router.post('/semesters/add', async (req, res) => {
  const pool = await getDb();
  const { name, code, start_date, end_date } = req.body;
  try {
    await pool.query('INSERT INTO semesters (name, code, start_date, end_date) VALUES ($1, $2, $3, $4)', [name, code, start_date, end_date]);
    req.session.success = 'Semester berjaya ditambah.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/admin/semesters');
});

// Audit Logs
router.get('/audit-logs', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query('SELECT al.*, u.full_name FROM audit_logs al LEFT JOIN users u ON al.user_id=u.id ORDER BY al.created_at DESC LIMIT 200');
  res.render('admin/audit-logs', { title: 'Log Audit', logs: result.rows });
});

// Settings
router.get('/settings', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query('SELECT * FROM settings ORDER BY key');
  res.render('admin/settings', { title: 'Tetapan Sistem', settings: result.rows });
});

router.post('/settings', async (req, res) => {
  const pool = await getDb();
  const entries = Object.entries(req.body);
  try {
    for (const [k, v] of entries) {
      await pool.query('INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, CURRENT_TIMESTAMP) ON CONFLICT (key) DO UPDATE SET value=$2, updated_at=CURRENT_TIMESTAMP', [k, v]);
    }
    req.session.success = 'Tetapan berjaya dikemaskini.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/admin/settings');
});

// Reports
router.get('/reports', async (req, res) => {
  const pool = await getDb();
  const studentsByProgramRes = await pool.query('SELECT p.name, COUNT(s.id) as count FROM programs p LEFT JOIN students s ON p.id=s.program_id GROUP BY p.id, p.name ORDER BY p.name');
  const studentsBySemesterRes = await pool.query('SELECT semester, COUNT(*) as count FROM students GROUP BY semester ORDER BY semester');
  const gradeAnalysisRes = await pool.query(`
    SELECT grade, COUNT(*) as count FROM grades WHERE grade IS NOT NULL 
    GROUP BY grade ORDER BY CASE grade 
      WHEN 'A+' THEN 1 WHEN 'A' THEN 2 WHEN 'A-' THEN 3 WHEN 'B+' THEN 4 
      WHEN 'B' THEN 5 WHEN 'B-' THEN 6 WHEN 'C+' THEN 7 WHEN 'C' THEN 8 
      WHEN 'C-' THEN 9 WHEN 'D' THEN 10 ELSE 11 END
  `);
  const topStudentsRes = await pool.query('SELECT s.ndp, u.full_name, p.name as program_name, s.cgpa, s.semester FROM students s JOIN users u ON s.user_id=u.id LEFT JOIN programs p ON s.program_id=p.id WHERE s.cgpa > 0 ORDER BY s.cgpa DESC LIMIT 20');
  const atRiskStudentsRes = await pool.query('SELECT s.ndp, u.full_name, p.name as program_name, s.cgpa, s.semester FROM students s JOIN users u ON s.user_id=u.id LEFT JOIN programs p ON s.program_id=p.id WHERE s.cgpa > 0 AND s.cgpa < 2.00 ORDER BY s.cgpa ASC');

  res.render('admin/reports', { 
    title: 'Laporan', 
    studentsByProgram: studentsByProgramRes.rows, 
    studentsBySemester: studentsBySemesterRes.rows, 
    gradeAnalysis: gradeAnalysisRes.rows, 
    topStudents: topStudentsRes.rows, 
    atRiskStudents: atRiskStudentsRes.rows 
  });
});

// Helpdesk
router.get('/helpdesk', async (req, res) => {
  const pool = await getDb();
  const result = await pool.query('SELECT h.*, u.full_name FROM helpdesk_tickets h LEFT JOIN users u ON h.user_id=u.id ORDER BY h.created_at DESC');
  res.render('admin/helpdesk', { title: 'Helpdesk', tickets: result.rows });
});

router.post('/helpdesk/update/:id', async (req, res) => {
  const pool = await getDb();
  const { status, resolution } = req.body;
  try {
    await pool.query('UPDATE helpdesk_tickets SET status=$1, resolution=$2, updated_at=CURRENT_TIMESTAMP WHERE id=$3', [status, resolution, req.params.id]);
    req.session.success = 'Tiket berjaya dikemaskini.';
  } catch (err) {
    console.error(err);
  }
  res.redirect('/admin/helpdesk');
});

module.exports = router;
