const express = require('express');
const router = express.Router();
const { getDb } = require('../db/postgres');

router.get('/stats', async (req, res) => {
  try {
    const pool = await getDb();
    const studentsRes = await pool.query('SELECT COUNT(*) as c FROM students');
    const lecturersRes = await pool.query('SELECT COUNT(*) as c FROM lecturers');
    const programsRes = await pool.query('SELECT COUNT(*) as c FROM programs WHERE is_active=true');
    const subjectsRes = await pool.query('SELECT COUNT(*) as c FROM subjects WHERE is_active=true');
    const avgCgpaRes = await pool.query('SELECT ROUND(AVG(cgpa),2) as avg FROM students WHERE cgpa > 0');

    const stats = {
      students: parseInt(studentsRes.rows[0].c),
      lecturers: parseInt(lecturersRes.rows[0].c),
      programs: parseInt(programsRes.rows[0].c),
      subjects: parseInt(subjectsRes.rows[0].c),
      avgCgpa: avgCgpaRes.rows[0].avg || 0
    };
    res.json(stats);
  } catch (err) {
    res.json({ error: 'Database error' });
  }
});

router.get('/students/:id', async (req, res) => {
  try {
    const pool = await getDb();
    const result = await pool.query(`
      SELECT s.*, u.full_name, u.email, p.name as program_name
      FROM students s JOIN users u ON s.user_id=u.id LEFT JOIN programs p ON s.program_id=p.id
      WHERE s.id=$1
    `, [req.params.id]);
    res.json(result.rows[0] || { error: 'Not found' });
  } catch (err) {
    res.json({ error: 'Database error' });
  }
});

module.exports = router;
