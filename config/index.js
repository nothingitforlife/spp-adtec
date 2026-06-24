module.exports = {
  port: process.env.PORT || 3000,
  sessionSecret: process.env.SESSION_SECRET || 'spp-adtec-secret-key-2024-kuala-langat',
  dbName: 'spp-adtec.db',
  uploadDir: 'public/uploads',
  maxFileSize: 10 * 1024 * 1024,
  gradeScale: {
    'A+': { min: 90, max: 100, point: 4.00 },
    'A':  { min: 80, max: 89,  point: 4.00 },
    'A-': { min: 75, max: 79,  point: 3.67 },
    'B+': { min: 70, max: 74,  point: 3.33 },
    'B':  { min: 65, max: 69,  point: 3.00 },
    'B-': { min: 60, max: 64,  point: 2.67 },
    'C+': { min: 55, max: 59,  point: 2.33 },
    'C':  { min: 50, max: 54,  point: 2.00 },
    'C-': { min: 45, max: 49,  point: 1.67 },
    'D':  { min: 40, max: 44,  point: 1.00 },
    'F':  { min: 0,  max: 39,  point: 0.00 }
  },
  college: {
    name: 'ADTEC JTM Kampus Kuala Langat',
    shortName: 'ADTEC KL',
    address: 'ADTEC JTM, Kampung Sungai Bumbun, 42700 Banting, Selangor',
    phone: '03-3187 1888',
    email: 'info@adtec-kl.edu.my',
    logo: '/css/logo-placeholder.png'
  }
};
