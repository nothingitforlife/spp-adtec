const bcrypt = require('bcryptjs');
const { initializeDatabase, pool } = require('./postgres');
const { calculateGrade, calculateWeightedTotal, calculateCGPA } = require('../middleware/gradeCalculator');

async function seed() {
  await initializeDatabase();
  const client = await pool.connect();

  const password = bcrypt.hashSync('123456', 10);
  console.log('Seeding database...');

  // Clear existing data
  await client.query('DELETE FROM audit_logs');
  await client.query('DELETE FROM settings');
  await client.query('DELETE FROM semesters');
  await client.query('DELETE FROM announcements');
  await client.query('DELETE FROM schedules');
  await client.query('DELETE FROM attendance');
  await client.query('DELETE FROM grades');
  await client.query('DELETE FROM class_subjects');
  await client.query('DELETE FROM class_students');
  await client.query('DELETE FROM classes');
  await client.query('DELETE FROM subjects');
  await client.query('DELETE FROM students');
  await client.query('DELETE FROM lecturers');
  await client.query('DELETE FROM supervisors');
  await client.query('DELETE FROM programs');
  await client.query('DELETE FROM users');

  // Reset sequences
  await client.query("SELECT setval('users_id_seq', 1, false)");
  await client.query("SELECT setval('programs_id_seq', 1, false)");
  await client.query("SELECT setval('students_id_seq', 1, false)");
  await client.query("SELECT setval('lecturers_id_seq', 1, false)");
  await client.query("SELECT setval('subjects_id_seq', 1, false)");
  await client.query("SELECT setval('classes_id_seq', 1, false)");
  await client.query("SELECT setval('class_subjects_id_seq', 1, false)");
  await client.query("SELECT setval('class_students_id_seq', 1, false)");

  // Admin
  await client.query('INSERT INTO users (username, password, role, full_name, email, phone) VALUES ($1, $2, $3, $4, $5, $6)',
    ['admin', password, 'admin', 'Pentadbir Sistem', 'admin@adtec-kl.edu.my', '03-31871888']);

  // Programs
  const programs = [
    ['TKR', 'Teknologi Komputer Rangkaian', 'Jabatan Teknologi Maklumat', 6, 'Program berkaitan rangkaian komputer dan infrastruktur IT'],
    ['TPN', 'Teknologi Perisian', 'Jabatan Teknologi Maklumat', 6, 'Program pembangunan perisian dan aplikasi'],
    ['TMK', 'Teknologi Mekatronik', 'Jabatan Kejuruteraan', 6, 'Program gabungan mekanikal dan elektronik'],
    ['TAT', 'Teknologi Automotif', 'Jabatan Kejuruteraan', 6, 'Program teknologi automotif dan kenderaan'],
    ['TEL', 'Teknologi Elektrik', 'Jabatan Kejuruteraan', 6, 'Program sistem elektrik dan kuasa']
  ];
  for (const p of programs) {
    await client.query('INSERT INTO programs (code, name, department, duration_semesters, description) VALUES ($1, $2, $3, $4, $5)', p);
  }

  // Subjects
  const subjects = [
    ['TKR101', 'Network Fundamental', 3, 1, 1], ['TKR102', 'Computer Hardware & Software', 3, 1, 1],
    ['TKR103', 'Mathematics for Computing', 3, 1, 1], ['TKR104', 'Programming Fundamentals', 4, 1, 1],
    ['TKR201', 'Server Essential', 3, 2, 1], ['TKR202', 'Routing & Switching', 4, 2, 1],
    ['TKR203', 'Database Management', 3, 2, 1], ['TKR301', 'Computer & Network Security', 4, 3, 1],
    ['TKR302', 'Wireless Networking', 3, 3, 1], ['TKR303', 'System Administration', 3, 3, 1],
    ['TKR401', 'Project Management', 3, 4, 1], ['TKR402', 'Cloud Computing', 4, 4, 1],
    ['TPN101', 'Web Development Basics', 3, 1, 2], ['TPN102', 'Programming Logic', 4, 1, 2],
    ['TPN201', 'Object Oriented Programming', 4, 2, 2], ['TPN202', 'Mobile App Development', 3, 2, 2],
    ['TPN301', 'Software Engineering', 4, 3, 2],
    ['TMK101', 'Engineering Drawing', 3, 1, 3], ['TMK102', 'Basic Electronics', 4, 1, 3],
    ['TMK201', 'PLC Programming', 4, 2, 3],
    ['TAT101', 'Automotive Fundamentals', 3, 1, 4], ['TAT102', 'Engine Systems', 4, 1, 4],
    ['TEL101', 'Circuit Theory', 3, 1, 5], ['TEL102', 'Electrical Installation', 4, 1, 5],
    ['TEL201', 'Power Systems', 4, 2, 5]
  ];
  for (const s of subjects) {
    await client.query('INSERT INTO subjects (code, name, credit, semester, program_id) VALUES ($1, $2, $3, $4, $5)', s);
  }

  // Lecturers
  const lecturers = [
    ['L001', 'Ahmad Bin Abdullah', 'ahmad@adtec-kl.edu.my', '012-3456789', 'Jabatan Teknologi Maklumat', 'Rangkaian Komputer', 'MSc. IT'],
    ['L002', 'Siti Aminah Binti Hassan', 'siti@adtec-kl.edu.my', '012-3456790', 'Jabatan Teknologi Maklumat', 'Pembangunan Perisian', 'PhD. CS'],
    ['L003', 'Mohd Razif Bin Omar', 'razif@adtec-kl.edu.my', '012-3456791', 'Jabatan Kejuruteraan', 'Mekatronik', 'MSc. Engineering'],
    ['L004', 'Nurul Huda Binti Yusof', 'nurul@adtec-kl.edu.my', '012-3456792', 'Jabatan Kejuruteraan', 'Elektrik & Elektronik', 'MSc. EEE'],
    ['L005', 'Kumar a/l Raju', 'kumar@adtec-kl.edu.my', '012-3456793', 'Jabatan Teknologi Maklumat', 'Keselamatan Siber', 'MSc. Security']
  ];

  for (const l of lecturers) {
    const userRes = await client.query('INSERT INTO users (username, password, role, full_name, email, phone) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [l[0], password, 'lecturer', l[1], l[2], l[3]]);
    await client.query('INSERT INTO lecturers (user_id, staff_id, department, specialization, qualification) VALUES ($1, $2, $3, $4, $5)',
      [userRes.rows[0].id, l[0], l[4], l[5], l[6]]);
  }

  // Students
  const studentData = [
    ['S001', 'Muhammad Ali Bin Ahmad', 'ali@student.adtec-kl.edu.my', '019-1111111', 'L', 'Melayu', 'Islam', '2004-03-15', 1, 1],
    ['S002', 'Nurul Aisyah Binti Ramli', 'aisyah@student.adtec-kl.edu.my', '019-2222222', 'P', 'Melayu', 'Islam', '2004-05-20', 1, 1],
    ['S003', 'Lim Wei Ming', 'weiming@student.adtec-kl.edu.my', '019-3333333', 'L', 'Cina', 'Buddha', '2004-01-10', 1, 1],
    ['S004', 'Priya a/p Krishnan', 'priya@student.adtec-kl.edu.my', '019-4444444', 'P', 'India', 'Hindu', '2004-07-22', 1, 1],
    ['S005', 'Ahmad Zaki Bin Ismail', 'zaki@student.adtec-kl.edu.my', '019-5555555', 'L', 'Melayu', 'Islam', '2003-11-08', 2, 1],
    ['S006', 'Fatimah Binti Osman', 'fatimah@student.adtec-kl.edu.my', '019-6666666', 'P', 'Melayu', 'Islam', '2003-09-14', 2, 1],
    ['S007', 'Tan Kai Sheng', 'kaisheng@student.adtec-kl.edu.my', '019-7777777', 'L', 'Cina', 'Kristian', '2003-04-30', 2, 2],
    ['S008', 'Siva kumar a/l Muthu', 'siva@student.adtec-kl.edu.my', '019-8888888', 'L', 'India', 'Hindu', '2003-06-18', 3, 3],
    ['S009', 'Aminah Binti Yusof', 'aminah@student.adtec-kl.edu.my', '019-9999999', 'P', 'Melayu', 'Islam', '2004-02-28', 1, 2],
    ['S010', 'Rajesh a/l Ganesh', 'rajesh@student.adtec-kl.edu.my', '019-0000000', 'L', 'India', 'Hindu', '2004-08-05', 1, 4],
    ['S011', 'Hafiz Bin Kamal', 'hafiz@student.adtec-kl.edu.my', '018-1111111', 'L', 'Melayu', 'Islam', '2003-12-01', 3, 1],
    ['S012', 'Mei Ling', 'meiling@student.adtec-kl.edu.my', '018-2222222', 'P', 'Cina', 'Buddha', '2003-10-15', 3, 2],
    ['S013', 'Zainab Binti Hassan', 'zainab@student.adtec-kl.edu.my', '018-3333333', 'P', 'Melayu', 'Islam', '2004-04-20', 2, 3],
    ['S014', 'Arjun a/l Vijay', 'arjun@student.adtec-kl.edu.my', '018-4444444', 'L', 'India', 'Hindu', '2004-06-12', 2, 5],
    ['S015', 'Khairul Anuar Bin Rashid', 'khairul@student.adtec-kl.edu.my', '018-5555555', 'L', 'Melayu', 'Islam', '2003-08-25', 4, 1]
  ];

  for (const s of studentData) {
    const userRes = await client.query('INSERT INTO users (username, password, role, full_name, email, phone) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [s[0], password, 'student', s[1], s[2], s[3]]);
    await client.query('INSERT INTO students (user_id, ndp, ic_number, gender, race, religion, date_of_birth, program_id, semester, status, enrollment_year) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)',
      [userRes.rows[0].id, s[0], '04' + Math.floor(Math.random() * 9000000 + 1000000), s[4], s[5], s[6], s[7], s[8], s[9], 'Aktif', '2023']);
  }

  // Classes
  const classes = [
    ['TKR-SEM1-A', 'TKR Semester 1 - A', 1, 1, 'Jan 2024'],
    ['TKR-SEM2-A', 'TKR Semester 2 - A', 1, 2, 'Jul 2023'],
    ['TPN-SEM1-A', 'TPN Semester 1 - A', 2, 1, 'Jan 2024'],
    ['TMK-SEM1-A', 'TMK Semester 1 - A', 3, 1, 'Jan 2024'],
    ['TAT-SEM1-A', 'TAT Semester 1 - A', 4, 1, 'Jan 2024']
  ];
  for (const c of classes) {
    await client.query('INSERT INTO classes (code, name, program_id, semester, intake) VALUES ($1, $2, $3, $4, $5)', c);
  }

  // Assign students to classes
  const studentsRes = await client.query('SELECT id, ndp FROM students');
  const classAssignments = {
    'S001': 1, 'S002': 1, 'S003': 1, 'S004': 1, 'S005': 2, 'S006': 2,
    'S007': 3, 'S008': 4, 'S009': 3, 'S010': 5, 'S011': 2, 'S012': 3,
    'S013': 4, 'S014': 5, 'S015': 2
  };
  for (const s of studentsRes.rows) {
    const classId = classAssignments[s.ndp];
    if (classId) {
      await client.query('INSERT INTO class_students (class_id, student_id) VALUES ($1, $2)', [classId, s.id]);
    }
  }

  // Assign subjects to classes with lecturers
  const classSubjects = [
    [1, 1, 1], [1, 2, 1], [1, 3, 2], [1, 4, 2],
    [2, 5, 1], [2, 6, 1], [2, 7, 2],
    [3, 13, 2], [3, 14, 2],
    [4, 18, 3], [4, 19, 3],
    [5, 21, 4], [5, 22, 4]
  ];
  for (const cs of classSubjects) {
    await client.query('INSERT INTO class_subjects (class_id, subject_id, lecturer_id) VALUES ($1, $2, $3)', cs);
  }

  // Schedules
  const scheduleData = [
    [1, 1, 1, 'Isnin', '08:00', '09:00', 'Makmal 1', 'Bangunan A', 'Lecture'],
    [1, 2, 1, 'Isnin', '09:00', '10:00', 'Makmal 1', 'Bangunan A', 'Lecture'],
    [1, 3, 2, 'Isnin', '10:00', '11:00', 'Bilik Kuliah 1', 'Bangunan A', 'Lecture'],
    [1, 4, 2, 'Isnin', '11:00', '12:00', 'Bilik Kuliah 1', 'Bangunan A', 'Lecture'],
    [1, 1, 1, 'Selasa', '08:00', '10:00', 'Makmal Rangkaian', 'Bangunan B', 'Practical'],
    [1, 2, 1, 'Selasa', '10:00', '12:00', 'Makmal Rangkaian', 'Bangunan B', 'Practical'],
    [1, 3, 2, 'Rabu', '08:00', '09:00', 'Bilik Kuliah 2', 'Bangunan A', 'Tutorial'],
    [1, 4, 2, 'Rabu', '09:00', '11:00', 'Makmal Komputer', 'Bangunan B', 'Lab'],
    [1, 1, 1, 'Khamis', '08:00', '09:00', 'Makmal 1', 'Bangunan A', 'Lecture'],
    [1, 2, 1, 'Khamis', '14:00', '15:00', 'Bilik Kuliah 1', 'Bangunan A', 'Tutorial'],
    [1, 3, 2, 'Jumaat', '08:00', '10:00', 'Makmal Komputer', 'Bangunan B', 'Lab']
  ];
  for (const s of scheduleData) {
    await client.query('INSERT INTO schedules (class_id, subject_id, lecturer_id, day, start_time, end_time, room, building, type) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', s);
  }

  // Announcements
  const announcements = [
    ['Selamat Datang ke Semester Baru!', 'Assalamualaikum dan salam sejahtera. Selamat datang kepada semua pelajar untuk semester baru. Sila pastikan pendaftaran kursus telah dibuat sebelum tarikh akhir.', 'Penting', 'all', 1],
    ['Jadual Peperiksaan Akhir', 'Jadual peperiksaan akhir semester akan dikeluarkan pada minggu hadapan. Sila semak jadual anda secara berkala.', 'Notis', 'student', 0],
    ['Penutupan Pejabat Sempena Cuti Umum', 'Pejabat pentadbiran akan ditutup sempena cuti umum pada hari Isnin.', 'Umum', 'all', 0]
  ];
  for (const a of announcements) {
    await client.query('INSERT INTO announcements (title, content, type, target_role, priority, author_id) VALUES ($1, $2, $3, $4, $5, 1)', a);
  }

  // Grades for class 1 students
  const gradeData = [
    [85, 90, 78, 88, 82, 75],
    [70, 65, 72, 68, 75, 60],
    [92, 88, 95, 90, 85, 92],
    [55, 60, 50, 58, 65, 45]
  ];

  const class1SubjectsRes = await client.query('SELECT id FROM class_subjects WHERE class_id=1');
  const class1StudentsRes = await client.query('SELECT student_id FROM class_students WHERE class_id=1');

  for (const cs of class1SubjectsRes.rows) {
    for (let i = 0; i < class1StudentsRes.rows.length && i < gradeData.length; i++) {
      const gd = gradeData[i];
      const input = { assignment: gd[0], quiz: gd[1], test: gd[2], project: gd[3], practical: gd[4], final_exam: gd[5], assignment_weight: 10, quiz_weight: 10, test_weight: 10, project_weight: 10, practical_weight: 20, final_exam_weight: 40 };
      const total = calculateWeightedTotal(input);
      const { grade, gradePoint } = calculateGrade(total);
      await client.query('INSERT INTO grades (class_subject_id, student_id, assignment, quiz, test, project, practical, final_exam, assignment_weight, quiz_weight, test_weight, project_weight, practical_weight, final_exam_weight, total_mark, grade, grade_point, status) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 10, 10, 10, 10, 20, 40, $9, $10, $11, $12)',
        [cs.id, class1StudentsRes.rows[i].student_id, gd[0], gd[1], gd[2], gd[3], gd[4], gd[5], total, grade, gradePoint, total >= 40 ? 'Lulus' : 'Gagal']);
    }
  }

  // Calculate CGPA for all students
  const allStudentsRes = await client.query('SELECT id FROM students');
  for (const s of allStudentsRes.rows) {
    await calculateCGPA(s.id);
  }

  // Semesters
  await client.query("INSERT INTO semesters (name, code, start_date, end_date, is_active) VALUES ($1, $2, $3, $4, $5)", ['Semester 1 2024/2025', 'SEM-2024-1', '2024-09-01', '2025-01-31', true]);
  await client.query("INSERT INTO semesters (name, code, start_date, end_date, is_active) VALUES ($1, $2, $3, $4, $5)", ['Semester 2 2023/2024', 'SEM-2023-2', '2024-02-01', '2024-07-31', false]);

  // Settings
  const settings = [
    ['college_name', 'ADTEC JTM Kampus Kuala Langat'],
    ['college_address', 'ADTEC JTM, Kampung Sungai Bumbun, 42700 Banting, Selangor'],
    ['college_phone', '03-3187 1888'],
    ['college_email', 'info@adtec-kl.edu.my']
  ];
  for (const s of settings) {
    await client.query('INSERT INTO settings (key, value) VALUES ($1, $2)', s);
  }

  client.release();
  console.log('Seed data inserted successfully!');
  console.log('');
  console.log('Demo Accounts:');
  console.log('  Admin:      admin / 123456');
  console.log('  Student:    S001 / 123456');
  console.log('  Lecturer:   L001 / 123456');
  
  await pool.end();
}

seed().catch(err => {
  console.error('Seed error:', err);
  process.exit(1);
});
