'use strict';
// ViaDigital.kz — backend (тек Node.js кіріктірілген модульдері, сыртқы пакет қажет емес)
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const PROD = process.env.NODE_ENV === 'production';
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUBLIC = path.join(__dirname, 'public');
fs.mkdirSync(DATA, { recursive: true });

const db = new DatabaseSync(path.join(DATA, 'viadigital.db'));
db.exec(`
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  pass TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS articles(
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, text TEXT NOT NULL, cat TEXT NOT NULL,
  emoji TEXT NOT NULL, orange INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS projects(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL, cat TEXT NOT NULL, price INTEGER, info TEXT NOT NULL, emoji TEXT NOT NULL DEFAULT '⭐', created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS reviews(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL, text TEXT NOT NULL, created INTEGER NOT NULL);
`);

// Бастапқы мазмұн (әкімші кейін өзгертеді). Жалған пікірлер қосылмайды.
if (db.prepare('SELECT COUNT(*) c FROM articles').get().c === 0) {
  const now = Date.now();
  const ins = db.prepare('INSERT INTO articles(title,text,cat,emoji,orange,created) VALUES(?,?,?,?,?,?)');
  [
    ['Altyn Baq: кеңістікті өзгертетін жасыл әсемдік', 'Altyn Baq — Алматыдағы өсімдіктер питомнигі. Жасыл туялар, ландшафттық дизайн және экология.', 'business', '🌲', 0],
    ['IT-стартапты нөлден қалай бастау керек?', 'Идеядан MVP-ге дейін: команда, бюджет және алғашқы клиентті табу жолдары.', 'digital', '🚀', 1],
    ['18 жаста алғашқы табыс табу жолдары', 'Студенттерге арналған 5 нақты идея және қадамдық жоспар.', 'business', '💰', 0],
    ['Гастрономия: студенттік кафе қалай ашуға болады?', 'Шағын бюджетпен бастау, меню және алғашқы клиенттер.', 'gastro', '🍽️', 1],
    ['Жас дизайнерге арналған портфолио жасау', 'Алғашқы жобаларды қалай рәсімдеу және тапсырыс табу керек.', 'design', '🎨', 0],
    ['Электромобильдер: Қазақстан нарығындағы үрдістер', 'Жастар үшін көлік саласындағы жаңа бизнес-мүмкіндіктер.', 'auto', '🚗', 1],
    ['Студентке қажетті 5 гаджет', 'Оқу мен жұмысқа көмектесетін қолжетімді құрылғылар шолуы.', 'gadget', '📱', 0],
    ['Сессия кезінде денсаулықты қалай сақтауға болады?', 'Ұйқы, тамақтану және күйзелістен қорғану бойынша қарапайым кеңестер.', 'health', '🩺', 1],
  ].forEach((a, i) => ins.run(a[0], a[1], a[2], a[3], a[4], now - i * 1000));
  const pins = db.prepare('INSERT INTO projects(user_id,title,cat,price,info,emoji,created) VALUES(NULL,?,?,?,?,?,?)');
  pins.run('StudyMate — оқу платформасы', 'digital', 25000, 'АГЭУ • 3-курс', '💻', now - 3000);
  pins.run('LUMA — қолдан жасалған сыйлықтар', 'design', 8500, 'Колледж • 2-курс', '🎨', now - 2000);
  pins.run('EcoBox — экологиялық қаптама', 'business', 12000, 'АГЭУ • 2-курс • Демо', '🌱', now - 1000);
}

const CATS = ['auto', 'digital', 'business', 'gadget', 'gastro', 'design', 'health'];
const MAX_BODY = 50 * 1024;
const SESSION_MS = 14 * 24 * 3600 * 1000;

// ---------- көмекші функциялар ----------
const scrypt = (pw, salt) => new Promise((res, rej) =>
  crypto.scrypt(pw, salt, 64, (e, k) => (e ? rej(e) : res(k))));
async function hashPw(pw) {
  const salt = crypto.randomBytes(16);
  return salt.toString('hex') + ':' + (await scrypt(pw, salt)).toString('hex');
}
async function checkPw(pw, stored) {
  const [s, h] = stored.split(':');
  const k = await scrypt(pw, Buffer.from(s, 'hex'));
  const hb = Buffer.from(h, 'hex');
  return hb.length === k.length && crypto.timingSafeEqual(hb, k);
}
const send = (res, code, obj, headers = {}) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(obj));
};
const fail = (res, code, msg) => send(res, code, { error: msg });
function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(new Error('big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}')); } catch { reject(new Error('json')); } });
    req.on('error', reject);
  });
}
function cookies(req) {
  const o = {};
  (req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return o;
}
function currentUser(req) {
  const t = cookies(req).vd_session;
  if (!t) return null;
  return db.prepare('SELECT u.id,u.name,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?').get(t, Date.now()) || null;
}
function cookieHeader(token, maxAgeSec) {
  return `vd_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}${PROD ? '; Secure' : ''}`;
}
function startSession(res, userId, extra) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(token, userId, Date.now() + SESSION_MS);
  return cookieHeader(token, SESSION_MS / 1000);
}
const hits = new Map();
function limited(ip, max = 10, windowMs = 10 * 60 * 1000) {
  const now = Date.now(); const h = hits.get(ip);
  if (!h || h.reset < now) { hits.set(ip, { n: 1, reset: now + windowMs }); return false; }
  return ++h.n > max;
}
setInterval(() => { const n = Date.now(); for (const [k, v] of hits) if (v.reset < n) hits.delete(k); db.prepare('DELETE FROM sessions WHERE expires<?').run(n); }, 3600 * 1000).unref();
const str = (v, min, max) => (typeof v === 'string' && v.trim().length >= min && v.trim().length <= max ? v.trim() : null);
const clientIp = req => (PROD && req.headers['x-forwarded-for'] ? req.headers['x-forwarded-for'].split(',')[0].trim() : req.socket.remoteAddress);

// ---------- API ----------
async function api(req, res, url) {
  const method = req.method; const p = url.pathname; const user = currentUser(req);
  if (method !== 'GET' && !(req.headers['content-type'] || '').includes('application/json') && method !== 'DELETE')
    return fail(res, 415, 'JSON қажет');

  if (p === '/api/me' && method === 'GET') return send(res, 200, { user });

  if (p === '/api/stats' && method === 'GET') {
    const c = t => db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
    return send(res, 200, { projects: c('projects'), users: c('users'), articles: c('articles') });
  }

  if (p === '/api/register' && method === 'POST') {
    if (limited(clientIp(req))) return fail(res, 429, 'Тым көп әрекет. Кейінірек қайталаңыз.');
    const b = await readJson(req);
    const name = str(b.name, 2, 60), email = str(b.email, 5, 120)?.toLowerCase(), pw = typeof b.password === 'string' ? b.password : '';
    if (!name) return fail(res, 400, 'Аты-жөніңізді енгізіңіз (2–60 таңба).');
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail(res, 400, 'Email дұрыс емес.');
    if (pw.length < 6 || pw.length > 100) return fail(res, 400, 'Құпиясөз кемінде 6 таңба болуы керек.');
    if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) return fail(res, 409, 'Бұл email тіркелген. «Кіру» бөліміне өтіңіз.');
    const r = db.prepare('INSERT INTO users(name,email,pass,created) VALUES(?,?,?,?)').run(name, email, await hashPw(pw), Date.now());
    return send(res, 201, { user: { id: Number(r.lastInsertRowid), name, email } }, { 'Set-Cookie': startSession(res, Number(r.lastInsertRowid)) });
  }

  if (p === '/api/login' && method === 'POST') {
    if (limited(clientIp(req))) return fail(res, 429, 'Тым көп әрекет. Кейінірек қайталаңыз.');
    const b = await readJson(req);
    const email = str(b.email, 3, 120)?.toLowerCase(); const pw = typeof b.password === 'string' ? b.password : '';
    const u = email && db.prepare('SELECT * FROM users WHERE email=?').get(email);
    if (!u || !(await checkPw(pw, u.pass))) return fail(res, 401, 'Email немесе құпиясөз қате.');
    return send(res, 200, { user: { id: u.id, name: u.name, email: u.email } }, { 'Set-Cookie': startSession(res, u.id) });
  }

  if (p === '/api/logout' && method === 'POST') {
    const t = cookies(req).vd_session;
    if (t) db.prepare('DELETE FROM sessions WHERE token=?').run(t);
    return send(res, 200, { ok: true }, { 'Set-Cookie': cookieHeader('', 0) });
  }

  if (p === '/api/articles' && method === 'GET')
    return send(res, 200, db.prepare('SELECT id,title,text,cat,emoji,orange FROM articles ORDER BY created DESC').all());

  if (p === '/api/projects' && method === 'GET') {
    const rows = db.prepare('SELECT p.id,p.title,p.cat,p.price,p.info,p.emoji,p.user_id,u.name author FROM projects p LEFT JOIN users u ON u.id=p.user_id ORDER BY p.created DESC').all();
    return send(res, 200, rows.map(r => ({ id: r.id, title: r.title, cat: r.cat, price: r.price, info: r.info, emoji: r.emoji, author: r.author || null, mine: !!user && r.user_id === user.id })));
  }
  if (p === '/api/projects' && method === 'POST') {
    if (!user) return fail(res, 401, 'Алдымен жүйеге кіріңіз.');
    const b = await readJson(req);
    const title = str(b.title, 2, 60), info = str(b.info || 'Менің жобам', 1, 80);
    const price = b.price === '' || b.price == null ? null : Number(b.price);
    if (!title) return fail(res, 400, 'Жоба атауын енгізіңіз (2–60 таңба).');
    if (!info) return fail(res, 400, 'Сипаттама тым ұзын (80 таңбаға дейін).');
    if (!CATS.includes(b.cat)) return fail(res, 400, 'Санат дұрыс емес.');
    if (price !== null && (!Number.isInteger(price) || price < 0 || price > 1e9)) return fail(res, 400, 'Баға дұрыс емес.');
    if (db.prepare('SELECT COUNT(*) c FROM projects WHERE user_id=?').get(user.id).c >= 20) return fail(res, 400, 'Жобалар саны шектен асты (20).');
    const r = db.prepare('INSERT INTO projects(user_id,title,cat,price,info,created) VALUES(?,?,?,?,?,?)').run(user.id, title, b.cat, price, info, Date.now());
    return send(res, 201, { id: Number(r.lastInsertRowid) });
  }
  let m;
  if ((m = p.match(/^\/api\/projects\/(\d+)$/)) && method === 'DELETE') {
    if (!user) return fail(res, 401, 'Алдымен жүйеге кіріңіз.');
    const r = db.prepare('DELETE FROM projects WHERE id=? AND user_id=?').run(Number(m[1]), user.id);
    return r.changes ? send(res, 200, { ok: true }) : fail(res, 404, 'Жоба табылмады.');
  }

  if (p === '/api/reviews' && method === 'GET')
    return send(res, 200, db.prepare('SELECT r.id,r.rating,r.text,u.name FROM reviews r JOIN users u ON u.id=r.user_id ORDER BY r.created DESC LIMIT 60').all());
  if (p === '/api/reviews' && method === 'POST') {
    if (!user) return fail(res, 401, 'Пікір қалдыру үшін жүйеге кіріңіз.');
    const b = await readJson(req); const rating = Number(b.rating); const text = str(b.text, 5, 500);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return fail(res, 400, 'Бағаны 1-ден 5-ке дейін таңдаңыз.');
    if (!text) return fail(res, 400, 'Пікір 5–500 таңба болуы керек.');
    if (db.prepare('SELECT COUNT(*) c FROM reviews WHERE user_id=?').get(user.id).c >= 3) return fail(res, 400, 'Бір қолданушы 3 пікірден артық қалдыра алмайды.');
    db.prepare('INSERT INTO reviews(user_id,rating,text,created) VALUES(?,?,?,?)').run(user.id, rating, text, Date.now());
    return send(res, 201, { ok: true });
  }
  return fail(res, 404, 'Табылмады');
}

// ---------- статикалық файлдар ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.txt': 'text/plain' };
function serveStatic(req, res, url) {
  let rel; try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end(); }
  if (rel === '/') rel = '/index.html';
  const file = path.join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404 — бет табылмады'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'public, max-age=300' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; img-src 'self' data:");
  if (PROD) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    return serveStatic(req, res, url);
  } catch (e) {
    if (e.message === 'big') return fail(res, 413, 'Сұраныс тым үлкен');
    if (e.message === 'json') return fail(res, 400, 'JSON қате');
    console.error(e);
    return fail(res, 500, 'Сервер қатесі');
  }
});
server.listen(PORT, () => console.log(`ViaDigital іске қосылды: http://localhost:${PORT}`));
