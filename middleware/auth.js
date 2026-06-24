function requireAuth(req, res, next) {
  if (!req.session.user) {
    req.session.error = 'Sila log masuk terlebih dahulu.';
    return res.redirect('/login');
  }
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session.user) {
      req.session.error = 'Sila log masuk terlebih dahulu.';
      return res.redirect('/login');
    }
    if (!roles.includes(req.session.user.role)) {
      req.session.error = 'Anda tidak mempunyai akses ke halaman ini.';
      return res.redirect('/');
    }
    next();
  };
}

async function logActivity(pool) {
  return async (userId, action, module, details, req) => {
    try {
      await pool.query(
        'INSERT INTO audit_logs (user_id, action, module, details, ip_address, user_agent) VALUES ($1, $2, $3, $4, $5, $6)',
        [userId, action, module, details, req?.ip || '', req?.headers['user-agent'] || '']
      );
    } catch (e) {
      console.error('Audit log error:', e);
    }
  };
}

module.exports = { requireAuth, requireRole, logActivity };
