const rateLimit = new Map(); // ip/uid -> { count, resetAt }

function rateLimitMiddleware(req, res, next) {
  const key = req.user?.id ? `uid:${req.user.id}` : `ip:${req.ip}`;
  const now = Date.now();
  const entry = rateLimit.get(key);

  if (!entry || now > entry.resetAt) {
    rateLimit.set(key, { count: 1, resetAt: now + 60000 });
    return next();
  }

  if (entry.count >= 100) {
    return res.status(429).json({ error: 'Rate limit exceeded (100 req/min)' });
  }

  entry.count++;
  next();
}

module.exports = { rateLimitMiddleware };
