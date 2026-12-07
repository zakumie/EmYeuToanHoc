import crypto from 'crypto';

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 10;
const LOCK_WINDOW_MS = 15 * 60 * 1000;

const failedAttempts = new Map();

function getConfig() {
  const username = process.env.ADMIN_USER || 'admin';
  const password = process.env.ADMIN_PASSWORD || 'Abcd.1234';
  const secret =
    process.env.AUTH_SECRET ||
    crypto.createHash('sha256').update(`toantuduy:${username}:${password}`).digest('hex');
  return { username, password, secret };
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function sign(payload, secret) {
  return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
}

function createToken(username) {
  const { secret } = getConfig();
  const payload = Buffer.from(
    JSON.stringify({ u: username, exp: Date.now() + TOKEN_TTL_MS })
  ).toString('base64url');
  return `${payload}.${sign(payload, secret)}`;
}

function verifyToken(token) {
  if (typeof token !== 'string') return null;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return null;
  const { secret, username } = getConfig();
  if (!safeEqual(signature, sign(payload, secret))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (data.u !== username || typeof data.exp !== 'number' || data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

function readBearer(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : '';
}

export function isAdminRequest(req) {
  return Boolean(verifyToken(readBearer(req)));
}

export function requireAdmin(req, res, next) {
  if (isAdminRequest(req)) return next();
  return res.status(401).json({ ok: false, error: 'Cần đăng nhập quản trị viên.' });
}

export function loginHandler(req, res) {
  const key = req.ip;
  const now = Date.now();
  const record = failedAttempts.get(key);
  if (record && now - record.first > LOCK_WINDOW_MS) failedAttempts.delete(key);

  const current = failedAttempts.get(key);
  if (current && current.count >= MAX_FAILED_ATTEMPTS) {
    return res
      .status(429)
      .json({ ok: false, error: 'Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.' });
  }

  const { username = '', password = '' } = req.body || {};
  const config = getConfig();
  const userOk = safeEqual(username, config.username);
  const passOk = safeEqual(password, config.password);

  if (!userOk || !passOk) {
    failedAttempts.set(key, {
      first: current?.first || now,
      count: (current?.count || 0) + 1
    });
    return res.status(401).json({ ok: false, error: 'Sai tên đăng nhập hoặc mật khẩu.' });
  }

  failedAttempts.delete(key);
  return res.json({ ok: true, token: createToken(config.username), username: config.username });
}

export function meHandler(req, res) {
  const data = verifyToken(readBearer(req));
  if (!data) return res.status(401).json({ ok: false });
  return res.json({ ok: true, username: data.u });
}
