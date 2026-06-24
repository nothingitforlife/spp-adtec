const Database = require('better-sqlite3');
const path = require('path');
const bcrypt = require('bcryptjs');

const DB_PATH = path.join(__dirname, '..', 'data', 'spp-adtec.db');

let db;

function getDb() {
  if (!db) {
    const fs = require('fs');
    const dir = path.dirname(DB_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
  }
  return db;
}

function initializeDatabase() {
  const db = getDb();

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin','student','lecturer','supervisor')),
      full_name TEXT NOT NULL,
      email TEXT,
      phone TEXT,
      photo TEXT,
      two_factor_secret TEXT,
      two_factor_enabled INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      last_login TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS programs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      department TEXT,
      duration_semesters INTEGER DEFAULT 6,
      description TEXT,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      ndp TEXT UNIQUE NOT NULL,
      ic_number TEXT,
      gender TEXT CHECK(gender IN ('L','P')),
      race TEXT,
      religion TEXT,
      date_of_birth TEXT,
      address TEXT,
      program_id INTEGER,
      semester INTEGER DEFAULT 1,
      status TEXT DEFAULT 'Aktif' CHECK(status IN ('Aktif','Tidak Aktif','Graduated','Suspension')),
      enrollment_year TEXT,
      parent_name TEXT,
      parent_phone TEXT,
      cgpa REAL DEFAULT 0,
      total_credits INTEGER DEFAULT 0,
      total_grade_points REAL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (program_id) REFERENCES programs(id)
    );

    CREATE TABLE IF NOT EXISTS lecturers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      staff_id TEXT UNIQUE NOT NULL,
      department TEXT,
      specialization TEXT,
      qualification TEXT,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS supervisors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      supervisor_id TEXT UNIQUE NOT NULL,
      department TEXT,
      assigned_students TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      credit INTEGER NOT NULL DEFAULT 3,
      semester INTEGER NOT NULL,
      program_id INTEGER,
      description TEXT,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (program_id) REFERENCES programs(id)
    );

    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      program_id INTEGER,
      semester INTEGER,
      intake TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (program_id) REFERENCES programs(id)
    );

    CREATE TABLE IF NOT EXISTS class_students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (class_id) REFERENCES classes(id),
      FOREIGN KEY (student_id) REFERENCES students(id)
    );

    CREATE TABLE IF NOT EXISTS class_subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL,
      subject_id INTEGER NOT NULL,
      lecturer_id INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (class_id) REFERENCES classes(id),
      FOREIGN KEY (subject_id) REFERENCES subjects(id),
      FOREIGN KEY (lecturer_id) REFERENCES lecturers(id)
    );

    CREATE TABLE IF NOT EXISTS grades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_subject_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      assignment REAL DEFAULT 0,
      quiz REAL DEFAULT 0,
      test REAL DEFAULT 0,
      project REAL DEFAULT 0,
      practical REAL DEFAULT 0,
      final_exam REAL DEFAULT 0,
      assignment_weight REAL DEFAULT 10,
      quiz_weight REAL DEFAULT 10,
      test_weight REAL DEFAULT 10,
      project_weight REAL DEFAULT 10,
      practical_weight REAL DEFAULT 20,
      final_exam_weight REAL DEFAULT 40,
      total_mark REAL DEFAULT 0,
      grade TEXT,
      grade_point REAL DEFAULT 0,
      status TEXT DEFAULT 'Belum Selesai',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (class_subject_id) REFERENCES class_subjects(id),
      FOREIGN KEY (student_id) REFERENCES students(id)
    );

    CREATE TABLE IF NOT EXISTS schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL,
      subject_id INTEGER NOT NULL,
      lecturer_id INTEGER,
      day TEXT NOT NULL CHECK(day IN ('Isnin','Selasa','Rabu','Khamis','Jumaat')),
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      room TEXT,
      building TEXT,
      type TEXT DEFAULT 'Lecture' CHECK(type IN ('Lecture','Tutorial','Practical','Lab')),
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (class_id) REFERENCES classes(id),
      FOREIGN KEY (subject_id) REFERENCES subjects(id),
      FOREIGN KEY (lecturer_id) REFERENCES lecturers(id)
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_subject_id INTEGER NOT NULL,
      student_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      status TEXT DEFAULT 'Tidak Hadir' CHECK(status IN ('Hadir','Tidak Hadir','Sakit','Izin','Late')),
      qr_code TEXT,
      marked_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (class_subject_id) REFERENCES class_subjects(id),
      FOREIGN KEY (student_id) REFERENCES students(id)
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      type TEXT DEFAULT 'Umum' CHECK(type IN ('Umum','Notis','Memo','Penting','Kecemasan')),
      target_role TEXT DEFAULT 'all',
      priority INTEGER DEFAULT 0,
      is_published INTEGER DEFAULT 1,
      author_id INTEGER,
      expires_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (author_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS materials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject_id INTEGER NOT NULL,
      lecturer_id INTEGER,
      title TEXT NOT NULL,
      description TEXT,
      file_path TEXT,
      file_type TEXT,
      category TEXT DEFAULT 'Lain-lain',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (subject_id) REFERENCES subjects(id),
      FOREIGN KEY (lecturer_id) REFERENCES lecturers(id)
    );

    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('Slip Keputusan','Surat Tawaran','Surat Pengesahan','Jadual Semester','Transkrip Akademik')),
      file_path TEXT,
      status TEXT DEFAULT 'Pending' CHECK(status IN ('Pending','Approved','Rejected','Generated')),
      request_date TEXT DEFAULT (datetime('now')),
      processed_date TEXT,
      processed_by INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES students(id),
      FOREIGN KEY (processed_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS course_registrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      subject_id INTEGER NOT NULL,
      semester INTEGER,
      status TEXT DEFAULT 'Pending' CHECK(status IN ('Pending','Approved','Rejected')),
      registration_date TEXT DEFAULT (datetime('now')),
      processed_date TEXT,
      processed_by INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES students(id),
      FOREIGN KEY (subject_id) REFERENCES subjects(id)
    );

    CREATE TABLE IF NOT EXISTS disciplinary_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      offense_type TEXT NOT NULL,
      offense_description TEXT,
      action_taken TEXT,
      severity TEXT DEFAULT 'Minor' CHECK(severity IN ('Minor','Major','Critical')),
      reported_by INTEGER,
      report_date TEXT DEFAULT (datetime('now')),
      status TEXT DEFAULT 'Open' CHECK(status IN ('Open','Under Review','Closed')),
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES students(id),
      FOREIGN KEY (reported_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS industrial_training (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      company_address TEXT,
      supervisor_name TEXT,
      supervisor_phone TEXT,
      start_date TEXT,
      end_date TEXT,
      status TEXT DEFAULT 'Pending' CHECK(status IN ('Pending','Active','Completed','Failed')),
      report_score REAL,
      supervisor_score REAL,
      total_score REAL,
      grade TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (student_id) REFERENCES students(id)
    );

    CREATE TABLE IF NOT EXISTS helpdesk_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_number TEXT UNIQUE NOT NULL,
      user_id INTEGER NOT NULL,
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT DEFAULT 'Umum',
      priority TEXT DEFAULT 'Medium' CHECK(priority IN ('Low','Medium','High','Critical')),
      status TEXT DEFAULT 'Open' CHECK(status IN ('Open','In Progress','Resolved','Closed')),
      assigned_to INTEGER,
      resolution TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (assigned_to) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      action TEXT NOT NULL,
      module TEXT,
      details TEXT,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT UNIQUE NOT NULL,
      value TEXT,
      description TEXT,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS semesters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code TEXT UNIQUE NOT NULL,
      start_date TEXT,
      end_date TEXT,
      is_active INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);

  console.log('Database initialized successfully');
  return db;
}

module.exports = { getDb, initializeDatabase };
