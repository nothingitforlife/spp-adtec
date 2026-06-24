const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

let dbInitialized = false;

async function getDb() {
  return pool;
}

async function initializeDatabase() {
  if (dbInitialized) return pool;

  try {
    const client = await pool.connect();
    
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(255) UNIQUE NOT NULL,
        password TEXT NOT NULL,
        role VARCHAR(50) NOT NULL CHECK(role IN ('admin','student','lecturer','supervisor')),
        full_name TEXT NOT NULL,
        email TEXT,
        phone TEXT,
        photo TEXT,
        two_factor_secret TEXT,
        two_factor_enabled BOOLEAN DEFAULT false,
        is_active BOOLEAN DEFAULT true,
        last_login TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS programs (
        id SERIAL PRIMARY KEY,
        code VARCHAR(50) UNIQUE NOT NULL,
        name TEXT NOT NULL,
        department TEXT,
        duration_semesters INTEGER DEFAULT 6,
        description TEXT,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS students (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id),
        ndp VARCHAR(50) UNIQUE NOT NULL,
        ic_number TEXT,
        gender VARCHAR(1) CHECK(gender IN ('L','P')),
        race TEXT,
        religion TEXT,
        date_of_birth TEXT,
        address TEXT,
        program_id INTEGER REFERENCES programs(id),
        semester INTEGER DEFAULT 1,
        status VARCHAR(50) DEFAULT 'Aktif' CHECK(status IN ('Aktif','Tidak Aktif','Graduated','Suspension')),
        enrollment_year TEXT,
        parent_name TEXT,
        parent_phone TEXT,
        cgpa REAL DEFAULT 0,
        total_credits INTEGER DEFAULT 0,
        total_grade_points REAL DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS lecturers (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id),
        staff_id VARCHAR(50) UNIQUE NOT NULL,
        department TEXT,
        specialization TEXT,
        qualification TEXT,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS supervisors (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id),
        supervisor_id VARCHAR(50) UNIQUE NOT NULL,
        department TEXT,
        assigned_students TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS subjects (
        id SERIAL PRIMARY KEY,
        code VARCHAR(50) UNIQUE NOT NULL,
        name TEXT NOT NULL,
        credit INTEGER NOT NULL DEFAULT 3,
        semester INTEGER NOT NULL,
        program_id INTEGER REFERENCES programs(id),
        description TEXT,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS classes (
        id SERIAL PRIMARY KEY,
        code VARCHAR(50) UNIQUE NOT NULL,
        name TEXT NOT NULL,
        program_id INTEGER REFERENCES programs(id),
        semester INTEGER,
        intake TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS class_students (
        id SERIAL PRIMARY KEY,
        class_id INTEGER NOT NULL REFERENCES classes(id),
        student_id INTEGER NOT NULL REFERENCES students(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(class_id, student_id)
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS class_subjects (
        id SERIAL PRIMARY KEY,
        class_id INTEGER NOT NULL REFERENCES classes(id),
        subject_id INTEGER NOT NULL REFERENCES subjects(id),
        lecturer_id INTEGER REFERENCES lecturers(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(class_id, subject_id)
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS grades (
        id SERIAL PRIMARY KEY,
        class_subject_id INTEGER NOT NULL REFERENCES class_subjects(id),
        student_id INTEGER NOT NULL REFERENCES students(id),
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
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(class_subject_id, student_id)
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS schedules (
        id SERIAL PRIMARY KEY,
        class_id INTEGER NOT NULL REFERENCES classes(id),
        subject_id INTEGER NOT NULL REFERENCES subjects(id),
        lecturer_id INTEGER REFERENCES lecturers(id),
        day TEXT NOT NULL CHECK(day IN ('Isnin','Selasa','Rabu','Khamis','Jumaat')),
        start_time TEXT NOT NULL,
        end_time TEXT NOT NULL,
        room TEXT,
        building TEXT,
        type TEXT DEFAULT 'Lecture' CHECK(type IN ('Lecture','Tutorial','Practical','Lab')),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS attendance (
        id SERIAL PRIMARY KEY,
        class_subject_id INTEGER NOT NULL REFERENCES class_subjects(id),
        student_id INTEGER NOT NULL REFERENCES students(id),
        date TEXT NOT NULL,
        status TEXT DEFAULT 'Tidak Hadir' CHECK(status IN ('Hadir','Tidak Hadir','Sakit','Izin','Late')),
        qr_code TEXT,
        marked_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(class_subject_id, student_id, date)
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS announcements (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        type TEXT DEFAULT 'Umum' CHECK(type IN ('Umum','Notis','Memo','Penting','Kecemasan')),
        target_role TEXT DEFAULT 'all',
        priority INTEGER DEFAULT 0,
        is_published BOOLEAN DEFAULT true,
        author_id INTEGER REFERENCES users(id),
        expires_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS materials (
        id SERIAL PRIMARY KEY,
        subject_id INTEGER NOT NULL REFERENCES subjects(id),
        lecturer_id INTEGER REFERENCES lecturers(id),
        title TEXT NOT NULL,
        description TEXT,
        file_path TEXT,
        file_type TEXT,
        category TEXT DEFAULT 'Lain-lain',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS documents (
        id SERIAL PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES students(id),
        type TEXT NOT NULL CHECK(type IN ('Slip Keputusan','Surat Tawaran','Surat Pengesahan','Jadual Semester','Transkrip Akademik')),
        file_path TEXT,
        status TEXT DEFAULT 'Pending' CHECK(status IN ('Pending','Approved','Rejected','Generated')),
        request_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        processed_date TIMESTAMP,
        processed_by INTEGER REFERENCES users(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS course_registrations (
        id SERIAL PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES students(id),
        subject_id INTEGER NOT NULL REFERENCES subjects(id),
        semester INTEGER,
        status TEXT DEFAULT 'Pending' CHECK(status IN ('Pending','Approved','Rejected')),
        registration_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        processed_date TIMESTAMP,
        processed_by INTEGER,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS disciplinary_records (
        id SERIAL PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES students(id),
        offense_type TEXT NOT NULL,
        offense_description TEXT,
        action_taken TEXT,
        severity TEXT DEFAULT 'Minor' CHECK(severity IN ('Minor','Major','Critical')),
        reported_by INTEGER REFERENCES users(id),
        report_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        status TEXT DEFAULT 'Open' CHECK(status IN ('Open','Under Review','Closed')),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS industrial_training (
        id SERIAL PRIMARY KEY,
        student_id INTEGER NOT NULL REFERENCES students(id),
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
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS helpdesk_tickets (
        id SERIAL PRIMARY KEY,
        ticket_number TEXT UNIQUE NOT NULL,
        user_id INTEGER NOT NULL REFERENCES users(id),
        subject TEXT NOT NULL,
        description TEXT NOT NULL,
        category TEXT DEFAULT 'Umum',
        priority TEXT DEFAULT 'Medium' CHECK(priority IN ('Low','Medium','High','Critical')),
        status TEXT DEFAULT 'Open' CHECK(status IN ('Open','In Progress','Resolved','Closed')),
        assigned_to INTEGER REFERENCES users(id),
        resolution TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER,
        action TEXT NOT NULL,
        module TEXT,
        details TEXT,
        ip_address TEXT,
        user_agent TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS settings (
        id SERIAL PRIMARY KEY,
        key TEXT UNIQUE NOT NULL,
        value TEXT,
        description TEXT,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS semesters (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        code TEXT UNIQUE NOT NULL,
        start_date TEXT,
        end_date TEXT,
        is_active BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    client.release();
    dbInitialized = true;
    console.log('PostgreSQL database initialized successfully');
    return pool;
  } catch (err) {
    console.error('Database initialization error:', err);
    throw err;
  }
}

module.exports = { getDb, initializeDatabase, pool };
