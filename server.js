const express = require('express');
const session = require('express-session');
const path = require('path');
const config = require('./config');
const { initializeDatabase } = require('./db/postgres');

const app = express();

// Initialize database and start server
initializeDatabase().then(() => {
  console.log('Database ready, starting server...');
  
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));

  app.use(express.static(path.join(__dirname, 'public')));
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  // Use memory store for sessions (for production, use Redis or similar)
  app.use(session({
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 24 * 60 * 60 * 1000 }
  }));

  app.use((req, res, next) => {
    res.locals.currentUser = req.session.user || null;
    res.locals.college = config.college;
    res.locals.success = req.session.success;
    res.locals.error = req.session.error;
    req.session.success = null;
    req.session.error = null;
    next();
  });

  app.use('/', require('./routes/auth'));
  app.use('/admin', require('./routes/admin'));
  app.use('/student', require('./routes/student'));
  app.use('/lecturer', require('./routes/lecturer'));
  app.use('/supervisor', require('./routes/supervisor'));
  app.use('/api', require('./routes/api'));

  app.use((req, res) => {
    res.status(404).render('error', { title: '404', message: 'Halaman tidak dijumpai', code: 404 });
  });

  app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).render('error', { title: '500', message: 'Ralat Pelayan', code: 500 });
  });

  const PORT = process.env.PORT || config.port;
  app.listen(PORT, () => {
    console.log(`SPP-ADTEC running at http://localhost:${PORT}`);
  });
}).catch(err => {
  console.error('Failed to initialize database:', err);
  process.exit(1);
});
