const { getDb } = require('../db/postgres');
const config = require('../config');

function calculateGrade(totalMark) {
  const scale = config.gradeScale;
  for (const [grade, info] of Object.entries(scale)) {
    if (totalMark >= info.min && totalMark <= info.max) {
      return { grade, gradePoint: info.point };
    }
  }
  return { grade: 'F', gradePoint: 0.00 };
}

function calculateWeightedTotal(g) {
  return (
    (g.assignment || 0) * (g.assignment_weight || 10) / 100 +
    (g.quiz || 0) * (g.quiz_weight || 10) / 100 +
    (g.test || 0) * (g.test_weight || 10) / 100 +
    (g.project || 0) * (g.project_weight || 10) / 100 +
    (g.practical || 0) * (g.practical_weight || 20) / 100 +
    (g.final_exam || 0) * (g.final_exam_weight || 40) / 100
  );
}

function calculateGPA(grades) {
  let totalPoints = 0;
  let totalCredits = 0;
  for (const g of grades) {
    totalPoints += g.grade_point * g.credit;
    totalCredits += g.credit;
  }
  return totalCredits > 0 ? (totalPoints / totalCredits) : 0;
}

async function calculateCGPA(studentId) {
  const pool = await getDb();
  const result = await pool.query(`
    SELECT g.grade_point, s.credit
    FROM grades g
    JOIN class_subjects cs ON g.class_subject_id = cs.id
    JOIN subjects s ON cs.subject_id = s.id
    WHERE g.student_id = $1 AND g.grade IS NOT NULL
  `, [studentId]);

  let totalPoints = 0;
  let totalCredits = 0;
  for (const r of result.rows) {
    totalPoints += r.grade_point * r.credit;
    totalCredits += r.credit;
  }

  const cgpa = totalCredits > 0 ? (totalPoints / totalCredits) : 0;
  await pool.query(`UPDATE students SET cgpa = $1, total_credits = $2, total_grade_points = $3 WHERE id = $4`,
    [parseFloat(cgpa.toFixed(2)), totalCredits, parseFloat(totalPoints.toFixed(2)), studentId]);

  return { cgpa: parseFloat(cgpa.toFixed(2)), totalCredits, totalGradePoints: parseFloat(totalPoints.toFixed(2)) };
}

module.exports = { calculateGrade, calculateWeightedTotal, calculateGPA, calculateCGPA };
