// Export Music – פורטל בוגרים
// שרת Node בלי תלויות חיצוניות (אין צורך ב-npm install)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const PUBLIC_DIR = path.join(__dirname, 'public');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const CONTACT_EMAIL = process.env.CONTACT_EMAIL || 'mailto:admin@example.com';
const MAX_VIDEO_MB = Number(process.env.MAX_VIDEO_MB || 60);
const MAX_PHOTOS = 40, MAX_VIDEOS = 8, MAX_SETS = 12;

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ---------- מאגר נתונים (קובץ JSON על הדיסק) ----------
let db = {
  grads: [], suppliers: [], events: [], reviews: [], bookings: [], products: [], orders: [],
  sessions: {}, invites: {}, pushSubs: [], vapid: null,
  settings: { joinCode: rid(10) }
};
if (fs.existsSync(DB_FILE)) {
  try { db = Object.assign(db, JSON.parse(fs.readFileSync(DB_FILE, 'utf8'))); }
  catch (e) { console.error('db.json פגום – לא נטען', e); process.exit(1); }
}
if (!db.products) db.products = [];
if (!db.orders) db.orders = [];
if (!db.settings.store) db.settings.store = { open: false, payLink: '', shipPrice: 35, freeShipFrom: 0, pickupNote: 'איסוף מהאקדמיה: בן יהודה 34, מגדל העיר, ירושלים. א׳–ה׳ 09:00–21:00' };
let saveTimer = null;
function flush() {
  clearTimeout(saveTimer); saveTimer = null;
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DB_FILE);
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 200);
}
// שמירה לפני כיבוי (עדכון גרסה ב-Render) כדי שלא יאבד שום שינוי
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { try { if (saveTimer) flush(); } finally { process.exit(0); } });
function rid(n = 12) {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  const b = crypto.randomBytes(n); let s = '';
  for (let i = 0; i < n; i++) s += a[b[i] % a.length];
  return s;
}
const now = () => Date.now();

// ---------- סיסמאות וסשנים ----------
function hashPass(p) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(String(p), salt, 32).toString('hex');
}
function checkPass(p, h) {
  if (!h) return false;
  const [salt, hex] = h.split(':');
  const a = crypto.scryptSync(String(p), salt, 32), b = Buffer.from(hex, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function newSession(role, id) {
  const t = crypto.randomBytes(32).toString('hex');
  db.sessions[t] = { role, id, exp: now() + 1000 * 60 * 60 * 24 * 60 };
  save(); return t;
}
function getSession(req) {
  const m = /(?:^|;\s*)em_s=([a-f0-9]{64})/.exec(req.headers.cookie || '');
  if (!m) return null;
  const s = db.sessions[m[1]];
  if (!s || s.exp < now()) return null;
  if (s.role === 'grad') { const g = db.grads.find(x => x.id === s.id); if (!g || g.status === 'blocked') return null; }
  if (s.role === 'supplier') { const x = db.suppliers.find(v => v.id === s.id); if (!x || x.disabled) return null; }
  return Object.assign({ token: m[1] }, s);
}
function setCookie(req, res, token, maxAge) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `em_s=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`);
}

// ---------- Web Push (VAPID + aes128gcm, בלי ספריות) ----------
const b64u = b => Buffer.from(b).toString('base64url');
function vapid() {
  if (!db.vapid) {
    const k = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    db.vapid = { jwk: k.privateKey.export({ format: 'jwk' }) };
    save();
  }
  const jwk = db.vapid.jwk;
  const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]);
  return { key: crypto.createPrivateKey({ key: jwk, format: 'jwk' }), pub };
}
function encryptPush(sub, payload) {
  const uaPub = Buffer.from(sub.keys.p256dh, 'base64url');
  const auth = Buffer.from(sub.keys.auth, 'base64url');
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const asPub = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPub);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, auth, keyInfo, 32));
  const salt = crypto.randomBytes(16);
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ct = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, ct]);
}
async function sendPush(sub, data) {
  const { key, pub } = vapid();
  const aud = new URL(sub.endpoint).origin;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud, exp: Math.floor(now() / 1000) + 12 * 3600, sub: CONTACT_EMAIL }));
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key, dsaEncoding: 'ieee-p1363' });
  const jwt = head + '.' + body + '.' + b64u(sig);
  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${jwt}, k=${b64u(pub)}`,
      'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
      TTL: '86400', Urgency: 'high'
    },
    body: encryptPush(sub, JSON.stringify(data))
  });
  return r.status;
}
function notify(role, userId, data) {
  const subs = db.pushSubs.filter(s => s.role === role && (userId == null || s.userId === userId));
  for (const s of subs) {
    sendPush(s.sub, data).then(st => {
      if (st === 404 || st === 410) { db.pushSubs = db.pushSubs.filter(x => x !== s); save(); }
    }).catch(e => console.error('push', e.message));
  }
}

// ---------- עזרי HTTP ----------
function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
const ok = (res, o = {}) => send(res, 200, Object.assign({ ok: true }, o));
const fail = (res, code, msg) => send(res, code, { ok: false, error: msg });
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(Object.assign(new Error('גדול מדי'), { code: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function json(req) {
  if (!/application\/json/.test(req.headers['content-type'] || '')) throw Object.assign(new Error('bad content type'), { code: 415 });
  const b = await readBody(req, 1024 * 1024);
  try { return JSON.parse(b.toString('utf8') || '{}'); } catch { throw Object.assign(new Error('JSON שגוי'), { code: 400 }); }
}
const str = (v, max = 200) => String(v == null ? '' : v).trim().slice(0, max);
const arr = (v, max = 12) => (Array.isArray(v) ? v : []).map(x => str(x, 40)).filter(Boolean).slice(0, max);
const phoneNorm = p => {
  let d = String(p || '').replace(/[^\d]/g, '');
  if (d.startsWith('972')) d = '0' + d.slice(3).replace(/^0+/, '');
  return d;
};
const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + 'T12:00:00Z'));
function ageOf(bd) {
  if (!isDate(bd || '')) return null;
  const b = new Date(bd + 'T12:00:00Z'), n = new Date();
  let a = n.getUTCFullYear() - b.getUTCFullYear();
  if (n.getUTCMonth() < b.getUTCMonth() || (n.getUTCMonth() === b.getUTCMonth() && n.getUTCDate() < b.getUTCDate())) a--;
  return a;
}
// תאריך סיום ותאריך לידה – חובה בהרשמה
function readDates(b, required) {
  const gradDate = str(b.gradDate, 10), birthDate = str(b.birthDate, 10);
  const today = new Date().toISOString().slice(0, 10);
  if (required || gradDate) { if (!isDate(gradDate) || gradDate > today || gradDate < '2000-01-01') throw Object.assign(new Error('צריך תאריך סיום קורס תקין'), { code: 400 }); }
  if (required || birthDate) { const a = ageOf(birthDate); if (a == null || a < 12 || a > 90) throw Object.assign(new Error('צריך תאריך לידה תקין'), { code: 400 }); }
  return { gradDate, birthDate, gradYear: gradDate ? gradDate.slice(0, 4) : '' };
}

// הגבלת קצב לטפסים ציבוריים
const hits = new Map();
function limited(req, key, max) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const k = key + ':' + ip, t = now();
  const list = (hits.get(k) || []).filter(x => t - x < 3600e3);
  list.push(t); hits.set(k, list);
  return list.length > max;
}

// ---------- העלאת קבצים ----------
function sniff(buf) {
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return { kind: 'image', ext: 'jpg' };
  if (buf.slice(0, 4).toString('hex') === '89504e47') return { kind: 'image', ext: 'png' };
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return { kind: 'image', ext: 'webp' };
  if (buf.slice(4, 8).toString() === 'ftyp') {
    const brand = buf.slice(8, 12).toString();
    return { kind: 'video', ext: brand.startsWith('qt') ? 'mov' : 'mp4' };
  }
  return null;
}
function delUpload(file) {
  if (!file || !/^[a-z0-9]+\.(jpg|png|webp|mp4|mov)$/.test(file)) return;
  fs.rm(path.join(UPLOAD_DIR, file), () => {});
}
async function takeUpload(req, allowVideo) {
  const max = allowVideo ? MAX_VIDEO_MB * 1024 * 1024 : 8 * 1024 * 1024;
  const buf = await readBody(req, max);
  const t = sniff(buf);
  if (!t || (t.kind === 'video' && !allowVideo)) throw Object.assign(new Error('סוג קובץ לא נתמך'), { code: 415 });
  const file = rid(16) + '.' + t.ext;
  fs.writeFileSync(path.join(UPLOAD_DIR, file), buf);
  return { file, kind: t.kind };
}

// ---------- סטים: רק Mixcloud / SoundCloud / YouTube ----------
function parseSet(url) {
  let u; try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const h = u.hostname.replace(/^www\.|^m\./, '');
  if (h === 'mixcloud.com') {
    return { provider: 'Mixcloud', url: u.href, embed: 'https://www.mixcloud.com/widget/iframe/?hide_cover=1&light=0&feed=' + encodeURIComponent(u.pathname) };
  }
  if (h === 'soundcloud.com' || h === 'on.soundcloud.com') {
    return { provider: 'SoundCloud', url: u.href, embed: 'https://w.soundcloud.com/player/?color=%23e10600&visual=false&url=' + encodeURIComponent(u.href) };
  }
  let yt = null;
  if (h === 'youtu.be') yt = u.pathname.slice(1);
  else if (h === 'youtube.com' || h === 'music.youtube.com') yt = u.searchParams.get('v') || (u.pathname.match(/^\/(?:live|shorts|embed)\/([\w-]+)/) || [])[1];
  if (yt && /^[\w-]{6,20}$/.test(yt)) return { provider: 'YouTube', url: u.href, embed: 'https://www.youtube-nocookie.com/embed/' + yt };
  return null;
}

// ---------- תצוגות ----------
function reviewStats(gid) {
  const r = db.reviews.filter(x => x.gradId === gid && x.status === 'approved');
  return { count: r.length, avg: r.length ? Math.round(r.reduce((a, x) => a + x.rating, 0) / r.length * 10) / 10 : null };
}
function publicGrad(g, full) {
  const o = {
    slug: g.slug, name: g.name, photo: g.photo ? '/uploads/' + g.photo : null, city: g.city,
    track: g.track, gradYear: g.gradYear, genres: g.genres || [], eventTypes: g.eventTypes || [],
    certNo: g.certNo || null, reviews: reviewStats(g.id)
  };
  if (full) {
    o.bio = g.bio || '';
    o.sets = (g.sets || []).map(s => ({ title: s.title, provider: s.provider, embed: s.embed, url: s.url }));
    o.media = (g.media || []).filter(m => !m.hidden).map(m => ({ src: '/uploads/' + m.file, kind: m.kind, caption: m.caption }));
    o.reviewList = db.reviews.filter(x => x.gradId === g.id && x.status === 'approved')
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(x => ({ name: x.name, eventType: x.eventType, rating: x.rating, text: x.text, createdAt: x.createdAt }));
  }
  return o;
}
function gradSelf(g) {
  return Object.assign(publicGrad(g, true), {
    id: g.id, phone: g.phone, status: g.status, gradDate: g.gradDate || '', birthDate: g.birthDate || '', age: ageOf(g.birthDate),
    sets: g.sets || [], media: (g.media || []).map(m => Object.assign({}, m, { src: '/uploads/' + m.file })),
    reviewList: db.reviews.filter(x => x.gradId === g.id).sort((a, b) => b.createdAt - a.createdAt)
  });
}
function eventView(e, forRole, gid) {
  const sup = db.suppliers.find(s => s.id === e.supplierId);
  const o = {
    id: e.id, venue: e.venue, address: e.address, date: e.date, time: e.time, durationHours: e.durationHours,
    music: e.music, pay: e.pay, equipment: e.equipment, notes: e.notes, status: e.status, createdAt: e.createdAt,
    supplierName: sup ? sup.name : 'האקדמיה', private: !!e.private, past: e.date < new Date().toISOString().slice(0, 10)
  };
  const assigned = e.assignedGradId && db.grads.find(g => g.id === e.assignedGradId);
  if (forRole === 'grad') {
    const r = e.requests.find(x => x.gradId === gid);
    o.myRequest = r ? (e.assignedGradId === gid ? 'approved' : e.assignedGradId ? 'rejected' : 'pending') : null;
    if (e.assignedGradId === gid && sup) { o.supplierPhone = sup.phone; }
    if (e.assignedGradId === gid) { o.mine = true; if (e.clientName) o.clientName = e.clientName; if (e.clientPhone) o.clientPhone = e.clientPhone; }
    o.taken = e.status === 'assigned' && e.assignedGradId !== gid;
    o.requestCount = e.requests.length;
  }
  if (forRole === 'supplier') {
    o.requestCount = e.requests.length;
    o.assigned = assigned ? { name: assigned.name, phone: assigned.phone, slug: assigned.slug } : null;
  }
  if (forRole === 'admin') {
    o.supplierId = e.supplierId; o.clientName = e.clientName || ''; o.clientPhone = e.clientPhone || '';
    o.assigned = assigned ? { id: assigned.id, name: assigned.name, phone: assigned.phone } : null;
    o.requests = e.requests.map(r => {
      const g = db.grads.find(x => x.id === r.gradId);
      return g ? { gradId: g.id, name: g.name, phone: g.phone, slug: g.slug, age: ageOf(g.birthDate), note: r.note, at: r.at, reviews: reviewStats(g.id) } : null;
    }).filter(Boolean);
  }
  return o;
}
function readEvent(b) {
  const e = {
    venue: str(b.venue, 80), address: str(b.address, 160), date: str(b.date, 10), time: str(b.time, 5),
    durationHours: Math.max(0.5, Math.min(24, Number(b.durationHours) || 0)), music: str(b.music, 120),
    pay: Math.max(0, Math.round(Number(b.pay) || 0)), equipment: b.equipment === 'dj' ? 'dj' : 'venue', notes: str(b.notes, 600)
  };
  if (!e.venue || !e.address || !/^\d{4}-\d{2}-\d{2}$/.test(e.date) || !/^\d{2}:\d{2}$/.test(e.time) || !e.music || !e.pay)
    throw Object.assign(new Error('חסרים פרטים באירוע'), { code: 400 });
  return e;
}
function publishEvent(e) {
  db.events.push(e); save();
  const equip = e.equipment === 'dj' ? 'צריך להביא הגברה' : 'יש הגברה במקום';
  notify('grad', null, {
    title: `אירוע חדש: ${e.venue} · ${e.pay} ₪`,
    body: `${fmtDate(e.date)} ${e.time} · ${e.durationHours} שעות · ${e.music} · ${equip}`,
    url: '/app#events'
  });
}
function fmtDate(d) { const [y, m, dd] = d.split('-'); return `${dd}/${m}`; }
function inviteLink(req, kind, refId) {
  const t = rid(24);
  db.invites[t] = { kind, refId, exp: now() + 1000 * 60 * 60 * 24 * 14 };
  save();
  return origin(req) + '/join?t=' + t;
}
function origin(req) {
  const proto = req.headers['x-forwarded-proto'] || 'http';
  return proto.split(',')[0] + '://' + req.headers.host;
}

// ---------- נתיבים ----------
const routes = [];
const route = (method, pattern, role, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), role, fn });

// התחברות
route('POST', '/api/login', null, async (req, res) => {
  const b = await json(req);
  if (limited(req, 'login', 30)) return fail(res, 429, 'יותר מדי ניסיונות, נסה שוב בעוד שעה');
  if (str(b.phone).toLowerCase() === 'admin') {
    if (!ADMIN_PASSWORD || str(b.password, 200) !== ADMIN_PASSWORD) return fail(res, 401, 'פרטים שגויים');
    setCookie(req, res, newSession('admin', 'admin'), 5184000); return ok(res, { role: 'admin' });
  }
  const ph = phoneNorm(b.phone);
  const g = db.grads.find(x => x.phone === ph);
  if (g && checkPass(b.password, g.passHash)) {
    if (g.status === 'blocked') return fail(res, 403, 'החשבון חסום. פנה לאקדמיה');
    setCookie(req, res, newSession('grad', g.id), 5184000); return ok(res, { role: 'grad' });
  }
  const s = db.suppliers.find(x => x.phone === ph);
  if (s && !s.disabled && checkPass(b.password, s.passHash)) {
    setCookie(req, res, newSession('supplier', s.id), 5184000); return ok(res, { role: 'supplier' });
  }
  fail(res, 401, 'טלפון או סיסמה שגויים');
});
route('POST', '/api/logout', null, async (req, res) => {
  const s = getSession(req); if (s) { delete db.sessions[s.token]; save(); }
  setCookie(req, res, '', 0); ok(res);
});
route('GET', '/api/me', null, async (req, res) => {
  const s = getSession(req);
  if (!s) return ok(res, { role: null });
  if (s.role === 'admin') return ok(res, { role: 'admin', name: 'מנהל' });
  if (s.role === 'grad') return ok(res, { role: 'grad', me: gradSelf(db.grads.find(g => g.id === s.id)) });
  const sup = db.suppliers.find(x => x.id === s.id);
  ok(res, { role: 'supplier', me: { name: sup.name, venue: sup.venue, address: sup.address, phone: sup.phone } });
});

// הצטרפות
route('GET', '/api/join/info', null, async (req, res, p, q) => {
  if (q.get('code')) return ok(res, { kind: 'grad', valid: q.get('code') === db.settings.joinCode });
  const inv = db.invites[q.get('t') || ''];
  if (!inv || inv.exp < now()) return ok(res, { valid: false });
  const who = inv.kind === 'supplier' ? db.suppliers.find(s => s.id === inv.refId) : db.grads.find(g => g.id === inv.refId);
  if (!who) return ok(res, { valid: false });
  ok(res, { valid: true, kind: inv.kind, name: who.name, phone: who.phone });
});
route('POST', '/api/join/grad', null, async (req, res) => {
  const b = await json(req);
  if (limited(req, 'join', 10)) return fail(res, 429, 'יותר מדי ניסיונות');
  if (b.code !== db.settings.joinCode) return fail(res, 403, 'הקישור כבר לא בתוקף. בקש קישור חדש מהאקדמיה');
  const name = str(b.name, 60), ph = phoneNorm(b.phone), pw = String(b.password || '');
  if (!name || ph.length < 9 || pw.length < 6) return fail(res, 400, 'מלא שם, טלפון וסיסמה של 6 תווים לפחות');
  if (db.grads.some(g => g.phone === ph) || db.suppliers.some(s => s.phone === ph)) return fail(res, 409, 'הטלפון כבר רשום. התחבר במקום להירשם');
  const dates = readDates(b, true);
  const g = {
    id: rid(), slug: rid(6), name, phone: ph, passHash: hashPass(pw), status: 'pending',
    track: str(b.track, 30), ...dates, certNo: '', city: '', bio: '',
    genres: [], eventTypes: [], sets: [], media: [], photo: null, createdAt: now()
  };
  db.grads.push(g); save();
  notify('admin', null, { title: 'בוגר חדש נרשם לפורטל', body: `${name} מחכה לאישור שלך`, url: '/app#grads' });
  setCookie(req, res, newSession('grad', g.id), 5184000);
  ok(res);
});
route('POST', '/api/join/token', null, async (req, res) => {
  const b = await json(req);
  const inv = db.invites[b.t || ''];
  if (!inv || inv.exp < now()) return fail(res, 403, 'הקישור לא בתוקף');
  const pw = String(b.password || '');
  if (pw.length < 6) return fail(res, 400, 'סיסמה של 6 תווים לפחות');
  const list = inv.kind === 'supplier' ? db.suppliers : db.grads;
  const who = list.find(x => x.id === inv.refId);
  if (!who) return fail(res, 404, 'החשבון לא נמצא');
  who.passHash = hashPass(pw);
  for (const [k, s] of Object.entries(db.sessions)) if (s.id === who.id) delete db.sessions[k];
  delete db.invites[b.t]; save();
  setCookie(req, res, newSession(inv.kind, who.id), 5184000);
  ok(res, { role: inv.kind });
});

// ציבורי
route('GET', '/api/public/djs', null, async (req, res) => {
  // רוטציה שבועית: כל שבוע עשרת הראשונים מתחלפים, כך שכל בוגר מגיע לראש הרשימה בתורו
  const list = db.grads.filter(g => g.status === 'active').sort((a, b) => a.createdAt - b.createdAt);
  const week = Math.floor((now() + 3 * 864e5) / (7 * 864e5)); // שבוע שמתחיל ביום ראשון
  const shift = list.length ? (week * 10) % list.length : 0;
  const rotated = list.slice(shift).concat(list.slice(0, shift));
  ok(res, { djs: rotated.map(g => publicGrad(g, false)), week });
});
route('GET', '/api/public/dj/:slug', null, async (req, res, p) => {
  const g = db.grads.find(x => x.slug === p.slug && x.status === 'active');
  if (!g) return fail(res, 404, 'הפרופיל לא נמצא');
  ok(res, { dj: publicGrad(g, true) });
});
route('POST', '/api/public/review/:slug', null, async (req, res, p) => {
  const b = await json(req);
  const g = db.grads.find(x => x.slug === p.slug && x.status === 'active');
  if (!g) return fail(res, 404, 'הפרופיל לא נמצא');
  if (b.website) return ok(res); // מלכודת לבוטים
  if (limited(req, 'review', 5)) return fail(res, 429, 'שלחת כבר כמה ביקורות. נסה שוב מאוחר יותר');
  const r = {
    id: rid(), gradId: g.id, name: str(b.name, 50), eventType: str(b.eventType, 40),
    rating: Math.max(1, Math.min(5, Math.round(Number(b.rating) || 0))), text: str(b.text, 800),
    status: 'pending', createdAt: now()
  };
  if (!r.name || !r.text || !b.rating) return fail(res, 400, 'מלא שם, דירוג וכמה מילים');
  db.reviews.push(r); save();
  notify('admin', null, { title: 'ביקורת חדשה מחכה לאישור', body: `${r.name} על ${g.name} · ${'★'.repeat(r.rating)}`, url: '/app#reviews' });
  notify('grad', g.id, { title: 'קיבלת ביקורת חדשה!', body: 'היא תופיע בפרופיל אחרי אישור האקדמיה', url: '/app#reviews' });
  ok(res);
});
route('POST', '/api/public/booking', null, async (req, res) => {
  const b = await json(req);
  if (b.website) return ok(res);
  if (limited(req, 'booking', 6)) return fail(res, 429, 'נסה שוב מאוחר יותר');
  const g = b.slug ? db.grads.find(x => x.slug === b.slug && x.status === 'active') : null;
  const k = {
    id: rid(), gradId: g ? g.id : null, name: str(b.name, 60), phone: phoneNorm(b.phone),
    eventType: str(b.eventType, 40), date: str(b.date, 10), notes: str(b.notes, 600), done: false, createdAt: now()
  };
  if (!k.name || k.phone.length < 9) return fail(res, 400, 'מלא שם וטלפון');
  db.bookings.push(k); save();
  notify('admin', null, { title: 'בקשת הזמנת דיג\'יי', body: `${k.name} · ${k.eventType || 'אירוע'}${g ? ' · ' + g.name : ''}`, url: '/app#bookings' });
  ok(res);
});
route('GET', '/api/public/cert/:slug', null, async (req, res, p) => {
  const g = db.grads.find(x => x.slug === p.slug && x.status === 'active');
  if (!g) return fail(res, 404, 'לא נמצא');
  ok(res, { cert: { name: g.name, track: g.track, gradYear: g.gradYear, gradDate: g.gradDate || '', certNo: g.certNo, slug: g.slug, signature: db.settings.signature ? '/uploads/' + db.settings.signature : null } });
});

// בוגר
route('PUT', '/api/grad/profile', 'grad', async (req, res, p, q, s) => {
  const b = await json(req); const g = db.grads.find(x => x.id === s.id);
  g.bio = str(b.bio, 700); g.city = str(b.city, 40); g.genres = arr(b.genres); g.eventTypes = arr(b.eventTypes);
  save(); ok(res, { me: gradSelf(g) });
});
route('POST', '/api/grad/photo', 'grad', async (req, res, p, q, s) => {
  const g = db.grads.find(x => x.id === s.id);
  const u = await takeUpload(req, false);
  delUpload(g.photo); g.photo = u.file; save(); ok(res, { me: gradSelf(g) });
});
route('POST', '/api/grad/media', 'grad', async (req, res, p, q, s) => {
  const g = db.grads.find(x => x.id === s.id);
  const kind = q.get('kind') === 'video' ? 'video' : 'image';
  const count = g.media.filter(m => m.kind === kind).length;
  if (kind === 'image' && count >= MAX_PHOTOS) return fail(res, 400, `אפשר עד ${MAX_PHOTOS} תמונות`);
  if (kind === 'video' && count >= MAX_VIDEOS) return fail(res, 400, `אפשר עד ${MAX_VIDEOS} סרטונים`);
  const u = await takeUpload(req, kind === 'video');
  g.media.unshift({ id: rid(), file: u.file, kind: u.kind, caption: str(q.get('caption'), 120), hidden: false, createdAt: now() });
  save(); ok(res, { me: gradSelf(g) });
});
route('DELETE', '/api/grad/media/:id', 'grad', async (req, res, p, q, s) => {
  const g = db.grads.find(x => x.id === s.id); const m = g.media.find(x => x.id === p.id);
  if (m) { delUpload(m.file); g.media = g.media.filter(x => x !== m); save(); }
  ok(res, { me: gradSelf(g) });
});
route('POST', '/api/grad/sets', 'grad', async (req, res, p, q, s) => {
  const b = await json(req); const g = db.grads.find(x => x.id === s.id);
  if (g.sets.length >= MAX_SETS) return fail(res, 400, `אפשר עד ${MAX_SETS} סטים`);
  const set = parseSet(str(b.url, 400));
  if (!set) return fail(res, 400, 'צריך קישור מ-Mixcloud, SoundCloud או YouTube');
  g.sets.push(Object.assign({ id: rid(), title: str(b.title, 80) || 'סט' }, set)); save(); ok(res, { me: gradSelf(g) });
});
route('DELETE', '/api/grad/sets/:id', 'grad', async (req, res, p, q, s) => {
  const g = db.grads.find(x => x.id === s.id); g.sets = g.sets.filter(x => x.id !== p.id); save(); ok(res, { me: gradSelf(g) });
});
route('GET', '/api/grad/events', 'grad', async (req, res, p, q, s) => {
  const since = new Date(now() - 60 * 864e5).toISOString().slice(0, 10);
  const list = db.events.filter(e => e.assignedGradId === s.id || (!e.private && (e.date >= since || e.requests.some(r => r.gradId === s.id))))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  ok(res, { events: list.map(e => eventView(e, 'grad', s.id)) });
});
route('POST', '/api/grad/events/:id/request', 'grad', async (req, res, p, q, s) => {
  const b = await json(req); const g = db.grads.find(x => x.id === s.id);
  if (g.status !== 'active') return fail(res, 403, 'החשבון שלך עדיין מחכה לאישור האקדמיה');
  const e = db.events.find(x => x.id === p.id);
  if (!e || e.status !== 'open') return fail(res, 400, 'האירוע כבר לא פתוח');
  if (!e.requests.some(r => r.gradId === s.id)) {
    e.requests.push({ gradId: s.id, note: str(b.note, 300), at: now() }); save();
    notify('admin', null, { title: `בקשה לאירוע ב${e.venue}`, body: `${g.name} רוצה לקחת את ${fmtDate(e.date)} ${e.time}`, url: '/app#events' });
  }
  ok(res);
});
route('DELETE', '/api/grad/events/:id/request', 'grad', async (req, res, p, q, s) => {
  const e = db.events.find(x => x.id === p.id);
  if (e && e.status === 'open') { e.requests = e.requests.filter(r => r.gradId !== s.id); save(); }
  ok(res);
});

// ספק (בעל בר / מועדון)
route('GET', '/api/supplier/events', 'supplier', async (req, res, p, q, s) => {
  ok(res, { events: db.events.filter(e => e.supplierId === s.id).sort((a, b) => b.createdAt - a.createdAt).map(e => eventView(e, 'supplier')) });
});
route('POST', '/api/supplier/events', 'supplier', async (req, res, p, q, s) => {
  const b = await json(req);
  const e = Object.assign({ id: rid(), supplierId: s.id, status: 'open', requests: [], assignedGradId: null, createdAt: now() }, readEvent(b));
  publishEvent(e);
  const sup = db.suppliers.find(x => x.id === s.id);
  notify('admin', null, { title: `${sup.name} פרסם אירוע`, body: `${e.venue} · ${fmtDate(e.date)} · ${e.pay} ₪`, url: '/app#events' });
  ok(res);
});
route('POST', '/api/supplier/events/:id/cancel', 'supplier', async (req, res, p, q, s) => {
  const e = db.events.find(x => x.id === p.id && x.supplierId === s.id);
  if (!e) return fail(res, 404, 'לא נמצא');
  e.status = 'cancelled'; save();
  notify('admin', null, { title: 'אירוע בוטל ע"י הספק', body: `${e.venue} · ${fmtDate(e.date)}`, url: '/app#events' });
  if (e.assignedGradId) notify('grad', e.assignedGradId, { title: 'האירוע בוטל', body: `${e.venue} · ${fmtDate(e.date)}`, url: '/app#events' });
  ok(res);
});

// מנהל
route('GET', '/api/admin/overview', 'admin', async (req, res) => {
  ok(res, {
    joinLink: origin(req) + '/join?code=' + db.settings.joinCode,
    signature: db.settings.signature ? '/uploads/' + db.settings.signature : null,
    grads: db.grads.map(g => Object.assign(gradSelf(g), { createdAt: g.createdAt })),
    suppliers: db.suppliers.map(s => ({ id: s.id, name: s.name, venue: s.venue, phone: s.phone, address: s.address, active: !!s.passHash, disabled: !!s.disabled })),
    events: db.events.slice().sort((a, b) => b.createdAt - a.createdAt).map(e => eventView(e, 'admin')),
    reviews: db.reviews.slice().sort((a, b) => b.createdAt - a.createdAt).map(r => Object.assign({}, r, { gradName: (db.grads.find(g => g.id === r.gradId) || {}).name })),
    products: db.products.map(x => Object.assign(productPublic(x), { active: x.active, files: x.images || [] })),
    orders: db.orders.slice().sort((a, b) => b.createdAt - a.createdAt),
    store: db.settings.store, cats: CATS,
    bookings: db.bookings.slice().sort((a, b) => b.createdAt - a.createdAt).map(k => Object.assign({}, k, { gradName: k.gradId ? (db.grads.find(g => g.id === k.gradId) || {}).name : null }))
  });
});
route('POST', '/api/admin/signature', 'admin', async (req, res) => {
  const u = await takeUpload(req, false);
  delUpload(db.settings.signature); db.settings.signature = u.file; save(); ok(res);
});
route('DELETE', '/api/admin/signature', 'admin', async (req, res) => { delUpload(db.settings.signature); db.settings.signature = null; save(); ok(res); });
route('POST', '/api/admin/joincode', 'admin', async (req, res) => { db.settings.joinCode = rid(10); save(); ok(res); });
route('POST', '/api/admin/grads/:id/status', 'admin', async (req, res, p) => {
  const b = await json(req); const g = db.grads.find(x => x.id === p.id);
  if (!g || !['active', 'blocked', 'pending'].includes(b.status)) return fail(res, 400, 'שגוי');
  const was = g.status; g.status = b.status;
  if (b.status === 'active' && !g.certNo) g.certNo = 'EM-' + new Date().getFullYear() + '-' + String(db.grads.filter(x => x.certNo).length + 1).padStart(4, '0');
  if (b.status === 'blocked') for (const [k, s] of Object.entries(db.sessions)) if (s.id === g.id) delete db.sessions[k];
  save();
  if (was !== 'active' && b.status === 'active') notify('grad', g.id, { title: 'החשבון אושר!', body: 'הפרופיל שלך עלה לאתר. עכשיו אפשר לקחת אירועים', url: '/app' });
  ok(res);
});
route('PUT', '/api/admin/grads/:id', 'admin', async (req, res, p) => {
  const b = await json(req); const g = db.grads.find(x => x.id === p.id);
  if (!g) return fail(res, 404, 'לא נמצא');
  const ph = phoneNorm(b.phone);
  if (ph && ph !== g.phone && (db.grads.some(x => x.phone === ph) || db.suppliers.some(x => x.phone === ph))) return fail(res, 409, 'הטלפון כבר רשום');
  g.name = str(b.name, 60) || g.name; if (ph) g.phone = ph;
  const dates = readDates(b, false);
  g.track = str(b.track, 30); if (dates.gradDate) Object.assign(g, { gradDate: dates.gradDate, gradYear: dates.gradYear }); if (dates.birthDate) g.birthDate = dates.birthDate; g.certNo = str(b.certNo, 30);
  if (b.bio != null) g.bio = str(b.bio, 700);
  save(); ok(res);
});
route('POST', '/api/admin/grads', 'admin', async (req, res) => {
  const b = await json(req); const ph = phoneNorm(b.phone); const name = str(b.name, 60);
  if (!name || ph.length < 9) return fail(res, 400, 'שם וטלפון');
  if (db.grads.some(g => g.phone === ph) || db.suppliers.some(s => s.phone === ph)) return fail(res, 409, 'הטלפון כבר רשום');
  const g = { id: rid(), slug: rid(6), name, phone: ph, passHash: null, status: 'active', track: str(b.track, 30), ...readDates(b, true), certNo: '', city: '', bio: '', genres: [], eventTypes: [], sets: [], media: [], photo: null, createdAt: now() };
  g.certNo = 'EM-' + new Date().getFullYear() + '-' + String(db.grads.filter(x => x.certNo).length + 1).padStart(4, '0');
  db.grads.push(g); save();
  ok(res, { link: inviteLink(req, 'grad', g.id) });
});
route('POST', '/api/admin/grads/:id/link', 'admin', async (req, res, p) => {
  const g = db.grads.find(x => x.id === p.id); if (!g) return fail(res, 404, 'לא נמצא');
  ok(res, { link: inviteLink(req, 'grad', g.id) });
});
route('DELETE', '/api/admin/grads/:id/photo', 'admin', async (req, res, p) => {
  const g = db.grads.find(x => x.id === p.id); if (g) { delUpload(g.photo); g.photo = null; save(); } ok(res);
});
route('DELETE', '/api/admin/grads/:id', 'admin', async (req, res, p) => {
  const g = db.grads.find(x => x.id === p.id); if (!g) return ok(res);
  delUpload(g.photo); (g.media || []).forEach(m => delUpload(m.file));
  db.grads = db.grads.filter(x => x !== g); db.reviews = db.reviews.filter(r => r.gradId !== g.id);
  db.pushSubs = db.pushSubs.filter(s => !(s.role === 'grad' && s.userId === g.id));
  for (const [k, s] of Object.entries(db.sessions)) if (s.id === g.id) delete db.sessions[k];
  save(); ok(res);
});
route('POST', '/api/admin/grads/:id/media/:mid', 'admin', async (req, res, p) => {
  const b = await json(req); const g = db.grads.find(x => x.id === p.id); const m = g && g.media.find(x => x.id === p.mid);
  if (m) { m.hidden = !!b.hidden; save(); } ok(res);
});
route('DELETE', '/api/admin/grads/:id/media/:mid', 'admin', async (req, res, p) => {
  const g = db.grads.find(x => x.id === p.id); const m = g && g.media.find(x => x.id === p.mid);
  if (m) { delUpload(m.file); g.media = g.media.filter(x => x !== m); save(); } ok(res);
});
route('DELETE', '/api/admin/grads/:id/sets/:sid', 'admin', async (req, res, p) => {
  const g = db.grads.find(x => x.id === p.id); if (g) { g.sets = g.sets.filter(x => x.id !== p.sid); save(); } ok(res);
});
route('POST', '/api/admin/reviews/:id/approve', 'admin', async (req, res, p) => {
  const r = db.reviews.find(x => x.id === p.id); if (!r) return fail(res, 404, 'לא נמצא');
  r.status = 'approved'; save();
  notify('grad', r.gradId, { title: 'ביקורת חדשה עלתה לפרופיל שלך', body: `${r.name}: ${'★'.repeat(r.rating)}`, url: '/app#reviews' });
  ok(res);
});
route('DELETE', '/api/admin/reviews/:id', 'admin', async (req, res, p) => { db.reviews = db.reviews.filter(x => x.id !== p.id); save(); ok(res); });
route('POST', '/api/admin/suppliers', 'admin', async (req, res) => {
  const b = await json(req); const ph = phoneNorm(b.phone);
  const s = { id: rid(), name: str(b.name, 60), venue: str(b.venue, 80), phone: ph, address: str(b.address, 160), passHash: null, createdAt: now() };
  if (!s.name || !s.venue || ph.length < 9) return fail(res, 400, 'שם, שם המקום וטלפון');
  if (db.suppliers.some(x => x.phone === ph) || db.grads.some(x => x.phone === ph)) return fail(res, 409, 'הטלפון כבר רשום');
  db.suppliers.push(s); save();
  ok(res, { link: inviteLink(req, 'supplier', s.id) });
});
route('POST', '/api/admin/suppliers/:id/link', 'admin', async (req, res, p) => {
  const s = db.suppliers.find(x => x.id === p.id); if (!s) return fail(res, 404, 'לא נמצא');
  ok(res, { link: inviteLink(req, 'supplier', s.id) });
});
route('POST', '/api/admin/suppliers/:id/disable', 'admin', async (req, res, p) => {
  const b = await json(req); const s = db.suppliers.find(x => x.id === p.id); if (!s) return fail(res, 404, 'לא נמצא');
  s.disabled = !!b.disabled;
  if (s.disabled) for (const [k, x] of Object.entries(db.sessions)) if (x.id === s.id) delete db.sessions[k];
  save(); ok(res);
});
route('POST', '/api/admin/events', 'admin', async (req, res) => {
  const b = await json(req);
  const sup = b.supplierId ? db.suppliers.find(x => x.id === b.supplierId) : null;
  const e = Object.assign({ id: rid(), supplierId: sup ? sup.id : null, status: 'open', requests: [], assignedGradId: null, createdAt: now(),
    clientName: str(b.clientName, 60), clientPhone: phoneNorm(b.clientPhone) }, readEvent(b));
  if (b.bookingId) { const k = db.bookings.find(x => x.id === b.bookingId); if (k) { k.done = true; e.bookingId = k.id; } }
  if (b.assignTo) {
    // שיבוץ ישיר לבוגר אחד – האירוע פרטי ולא נשלח לשאר הבוגרים
    const g = db.grads.find(x => x.id === b.assignTo && x.status === 'active');
    if (!g) return fail(res, 404, 'הבוגר לא נמצא');
    Object.assign(e, { private: true, status: 'assigned', assignedGradId: g.id, requests: [{ gradId: g.id, note: 'שובץ ישירות ע"י המנהל', at: now() }] });
    db.events.push(e); save();
    notify('grad', g.id, { title: 'שובצת לאירוע! 🎧', body: `${e.venue} · ${fmtDate(e.date)} ${e.time} · ${e.pay} ₪`, url: '/app#events' });
    return ok(res, { id: e.id, grad: { name: g.name, phone: g.phone } });
  }
  publishEvent(e); ok(res, { id: e.id });
});
route('POST', '/api/admin/events/:id/assign', 'admin', async (req, res, p) => {
  const b = await json(req); const e = db.events.find(x => x.id === p.id);
  const g = db.grads.find(x => x.id === b.gradId && x.status === 'active');
  if (!e || !g) return fail(res, 404, 'לא נמצא');
  const prev = e.assignedGradId;
  e.assignedGradId = g.id; e.status = 'assigned';
  if (!e.requests.some(r => r.gradId === g.id)) e.requests.push({ gradId: g.id, note: 'שובץ ע"י המנהל', at: now() });
  save();
  notify('grad', g.id, { title: 'קיבלת את האירוע! 🎧', body: `${e.venue} · ${fmtDate(e.date)} ${e.time} · ${e.pay} ₪`, url: '/app#events' });
  for (const r of e.requests) if (r.gradId !== g.id) notify('grad', r.gradId, { title: 'האירוע נסגר', body: `${e.venue} ${fmtDate(e.date)} שובץ לבוגר אחר. בהצלחה בפעם הבאה`, url: '/app#events' });
  if (prev && prev !== g.id) notify('grad', prev, { title: 'שינוי בשיבוץ', body: `${e.venue} ${fmtDate(e.date)} הועבר לבוגר אחר`, url: '/app#events' });
  if (e.supplierId) notify('supplier', e.supplierId, { title: 'נקבע דיג\'יי לאירוע', body: `${g.name} · ${fmtDate(e.date)} ${e.time}`, url: '/app' });
  ok(res);
});
route('POST', '/api/admin/events/:id/status', 'admin', async (req, res, p) => {
  const b = await json(req); const e = db.events.find(x => x.id === p.id); if (!e) return fail(res, 404, 'לא נמצא');
  if (b.status === 'cancelled') {
    e.status = 'cancelled'; save();
    if (e.assignedGradId) notify('grad', e.assignedGradId, { title: 'האירוע בוטל', body: `${e.venue} · ${fmtDate(e.date)}`, url: '/app#events' });
    if (e.supplierId) notify('supplier', e.supplierId, { title: 'האירוע בוטל ע"י האקדמיה', body: `${e.venue} · ${fmtDate(e.date)}`, url: '/app' });
  } else if (b.status === 'open') {
    e.status = 'open'; e.assignedGradId = null; save();
  }
  ok(res);
});
route('DELETE', '/api/admin/events/:id', 'admin', async (req, res, p) => { db.events = db.events.filter(x => x.id !== p.id); save(); ok(res); });
route('POST', '/api/admin/bookings/:id/done', 'admin', async (req, res, p) => {
  const b = await json(req); const k = db.bookings.find(x => x.id === p.id); if (k) { k.done = !!b.done; save(); } ok(res);
});
route('DELETE', '/api/admin/bookings/:id', 'admin', async (req, res, p) => { db.bookings = db.bookings.filter(x => x.id !== p.id); save(); ok(res); });


// ---------- חנות ----------
const CATS = ['קונטרולרים', 'אוזניות', 'רמקולים', 'מיקסרים', 'אביזרים', 'כבלים', 'אחר'];
const money = n => Math.max(0, Math.round(Number(n) * 100) / 100 || 0);
function productPublic(x) {
  return { id: x.id, name: x.name, cat: x.cat, price: x.price, oldPrice: x.oldPrice || null, desc: x.desc, images: (x.images || []).map(f => '/uploads/' + f), stock: x.stock, brand: x.brand || '' };
}
function readProduct(b) {
  const o = {
    name: str(b.name, 100), brand: str(b.brand, 40), cat: CATS.includes(b.cat) ? b.cat : 'אחר', price: money(b.price),
    oldPrice: b.oldPrice ? money(b.oldPrice) : null, desc: str(b.desc, 2000), stock: Math.max(0, Math.floor(Number(b.stock) || 0)), active: b.active !== false && b.active !== 'false'
  };
  if (!o.name || !o.price) throw Object.assign(new Error('צריך שם ומחיר'), { code: 400 });
  if (o.oldPrice && o.oldPrice <= o.price) o.oldPrice = null;
  return o;
}
function storeSettingsPublic() {
  const t = db.settings.store;
  return { open: !!t.open, shipPrice: t.shipPrice, freeShipFrom: t.freeShipFrom || 0, pickupNote: t.pickupNote, cats: CATS };
}
route('GET', '/api/public/store', null, async (req, res) => {
  const s = getSession(req);
  const preview = s && s.role === 'admin';
  const t = storeSettingsPublic();
  if (!t.open && !preview) return ok(res, { settings: t, products: [] });
  ok(res, { settings: t, preview: !t.open && preview, products: db.products.filter(x => x.active).map(productPublic) });
});
route('POST', '/api/public/order', null, async (req, res) => {
  const b = await json(req);
  if (b.website) return ok(res);
  const t = db.settings.store, s = getSession(req);
  if (!t.open && !(s && s.role === 'admin')) return fail(res, 403, 'החנות עדיין לא פתוחה');
  if (limited(req, 'order', 8)) return fail(res, 429, 'יותר מדי הזמנות, נסה שוב מאוחר יותר');
  const name = str(b.name, 60), phone = phoneNorm(b.phone), email = str(b.email, 100);
  const delivery = b.delivery === 'ship' ? 'ship' : 'pickup';
  const address = str(b.address, 160), city = str(b.city, 60);
  if (!name || phone.length < 9) return fail(res, 400, 'מלא שם וטלפון');
  if (delivery === 'ship' && (!address || !city)) return fail(res, 400, 'למשלוח צריך כתובת ועיר');
  if (!b.terms) return fail(res, 400, 'צריך לאשר את תקנון החנות');
  const items = [];
  for (const it of (Array.isArray(b.items) ? b.items : []).slice(0, 30)) {
    const p = db.products.find(x => x.id === it.id && x.active);
    const qty = Math.max(1, Math.min(20, Math.floor(Number(it.qty) || 0)));
    if (!p) return fail(res, 400, 'אחד המוצרים כבר לא זמין. רענן את הדף');
    if (p.stock < qty) return fail(res, 400, `נשארו רק ${p.stock} יחידות של ${p.name}`);
    items.push({ id: p.id, name: p.name, price: p.price, qty });
  }
  if (!items.length) return fail(res, 400, 'העגלה ריקה');
  const sub = money(items.reduce((a, i) => a + i.price * i.qty, 0));
  const ship = delivery === 'ship' ? (t.freeShipFrom && sub >= t.freeShipFrom ? 0 : money(t.shipPrice)) : 0;
  for (const i of items) db.products.find(x => x.id === i.id).stock -= i.qty;
  const no = 1001 + db.orders.length;
  const o = { id: rid(), no, name, phone, email, delivery, address, city, notes: str(b.notes, 600), items, sub, ship, total: money(sub + ship), status: 'new', createdAt: now() };
  db.orders.push(o); save();
  notify('admin', null, { title: `הזמנה חדשה בחנות #${no}`, body: `${name} · ${o.total} ₪ · ${delivery === 'ship' ? 'משלוח' : 'איסוף'}`, url: '/app#orders' });
  ok(res, { order: { no, total: o.total, sub, ship, delivery }, payLink: t.payLink || null });
});
route('PUT', '/api/admin/store', 'admin', async (req, res) => {
  const b = await json(req), t = db.settings.store;
  t.open = !!b.open; t.shipPrice = money(b.shipPrice); t.freeShipFrom = money(b.freeShipFrom);
  t.pickupNote = str(b.pickupNote, 300);
  const link = str(b.payLink, 500);
  if (link && !/^https:\/\//.test(link)) return fail(res, 400, 'קישור הסליקה צריך להתחיל ב-https://');
  t.payLink = link; save(); ok(res);
});
route('POST', '/api/admin/products', 'admin', async (req, res) => {
  const b = await json(req);
  const x = Object.assign({ id: rid(), images: [], createdAt: now() }, readProduct(b));
  db.products.push(x); save(); ok(res, { id: x.id });
});
route('PUT', '/api/admin/products/:id', 'admin', async (req, res, p) => {
  const b = await json(req); const x = db.products.find(v => v.id === p.id);
  if (!x) return fail(res, 404, 'לא נמצא');
  Object.assign(x, readProduct(b)); save(); ok(res);
});
route('DELETE', '/api/admin/products/:id', 'admin', async (req, res, p) => {
  const x = db.products.find(v => v.id === p.id);
  if (x) { (x.images || []).forEach(delUpload); db.products = db.products.filter(v => v !== x); save(); }
  ok(res);
});
route('POST', '/api/admin/products/:id/image', 'admin', async (req, res, p) => {
  const x = db.products.find(v => v.id === p.id); if (!x) return fail(res, 404, 'לא נמצא');
  if ((x.images || []).length >= 6) return fail(res, 400, 'עד 6 תמונות למוצר');
  const u = await takeUpload(req, false);
  x.images = (x.images || []).concat(u.file); save(); ok(res);
});
route('DELETE', '/api/admin/products/:id/image/:i', 'admin', async (req, res, p) => {
  const x = db.products.find(v => v.id === p.id); const i = Number(p.i);
  if (x && x.images && x.images[i]) { delUpload(x.images[i]); x.images.splice(i, 1); save(); }
  ok(res);
});
route('POST', '/api/admin/products/:id/cover/:i', 'admin', async (req, res, p) => {
  const x = db.products.find(v => v.id === p.id); const i = Number(p.i);
  if (x && x.images && x.images[i]) { x.images.unshift(x.images.splice(i, 1)[0]); save(); }
  ok(res);
});
const ORDER_ST = ['new', 'paid', 'ready', 'shipped', 'done', 'cancelled'];
route('POST', '/api/admin/orders/:id/status', 'admin', async (req, res, p) => {
  const b = await json(req); const o = db.orders.find(v => v.id === p.id);
  if (!o || !ORDER_ST.includes(b.status)) return fail(res, 400, 'שגוי');
  const restock = d => o.items.forEach(i => { const x = db.products.find(v => v.id === i.id); if (x) x.stock = Math.max(0, x.stock + d * i.qty); });
  if (b.status === 'cancelled' && o.status !== 'cancelled') restock(1);
  if (o.status === 'cancelled' && b.status !== 'cancelled') restock(-1);
  o.status = b.status; save(); ok(res);
});

// התראות פוש
route('GET', '/api/push/key', null, async (req, res) => ok(res, { key: b64u(vapid().pub) }));
route('POST', '/api/push/subscribe', 'any', async (req, res, p, q, s) => {
  const b = await json(req); const sub = b.sub;
  if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return fail(res, 400, 'מנוי שגוי');
  db.pushSubs = db.pushSubs.filter(x => x.sub.endpoint !== sub.endpoint);
  db.pushSubs.push({ role: s.role, userId: s.id, sub: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } } });
  save(); ok(res);
});
route('POST', '/api/push/test', 'any', async (req, res, p, q, s) => {
  notify(s.role, s.id, { title: 'ההתראות עובדות ✔', body: 'מעכשיו תקבל כאן עדכונים מ-Export Music', url: '/app' });
  ok(res);
});

// ---------- קבצים סטטיים ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.ico': 'image/x-icon' };
function serveFile(req, res, file, cache) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('לא נמצא'); }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const lm = st.mtime.toUTCString();
    const headers = { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': cache, 'Accept-Ranges': 'bytes', 'Last-Modified': lm };
    const ims = req.headers['if-modified-since'];
    if (ims && !req.headers.range && Math.floor(st.mtimeMs / 1000) <= Math.floor(Date.parse(ims) / 1000)) { res.writeHead(304, headers); return res.end(); }
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range) {
      let start = range[1] ? Number(range[1]) : st.size - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : st.size - 1;
      if (start < 0 || start >= st.size || end < start) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      end = Math.min(end, st.size - 1);
      res.writeHead(206, Object.assign(headers, { 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 }));
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, Object.assign(headers, { 'Content-Length': st.size }));
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}
const PAGES = [[/^\/$/, 'index.html'], [/^\/dj\/[a-z0-9]+$/, 'dj.html'], [/^\/review\/[a-z0-9]+$/, 'review.html'], [/^\/cert\/[a-z0-9]+$/, 'cert.html'], [/^\/join$/, 'join.html'], [/^\/login$/, 'login.html'], [/^\/app$/, 'app.html'], [/^\/privacy$/, 'privacy.html'], [/^\/store$/, 'store.html'], [/^\/terms$/, 'terms.html']];

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  const u = new URL(req.url, 'http://x');
  const pathname = decodeURIComponent(u.pathname);
  try {
    if (pathname.startsWith('/api/')) {
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.re.exec(pathname); if (!m) continue;
        let s = null;
        if (r.role) {
          s = getSession(req);
          if (!s || (r.role !== 'any' && s.role !== r.role)) return fail(res, 401, 'צריך להתחבר');
        }
        if (req.method !== 'GET' && req.headers.origin && req.headers.origin !== origin(req)) return fail(res, 403, 'מקור לא מורשה');
        return await r.fn(req, res, m.groups || {}, u.searchParams, s);
      }
      return fail(res, 404, 'לא נמצא');
    }
    if (pathname.startsWith('/uploads/')) {
      const f = pathname.slice(9);
      if (!/^[a-z0-9]+\.(jpg|png|webp|mp4|mov)$/.test(f)) return fail(res, 404, 'לא נמצא');
      return serveFile(req, res, path.join(UPLOAD_DIR, f), 'public, max-age=31536000, immutable');
    }
    for (const [re, page] of PAGES) if (re.test(pathname)) return serveFile(req, res, path.join(PUBLIC_DIR, page), 'no-cache');
    const f = path.normalize(path.join(PUBLIC_DIR, pathname));
    if (!f.startsWith(PUBLIC_DIR + path.sep)) return fail(res, 404, 'לא נמצא');
    serveFile(req, res, f, /\.(png|jpg|webp|svg|ico)$/.test(f) ? 'public, max-age=86400' : 'no-cache');
  } catch (e) {
    if (!res.headersSent) fail(res, e.code && e.code >= 400 && e.code < 600 ? e.code : 500, e.code ? e.message : 'שגיאת שרת');
    if (!e.code) console.error(e);
  }
});
server.listen(PORT, () => {
  vapid();
  console.log('Export Music graduates portal on :' + PORT);
  if (!ADMIN_PASSWORD) console.warn('⚠ לא הוגדר ADMIN_PASSWORD – כניסת מנהל חסומה');
});
module.exports = { encryptPush, parseSet };
