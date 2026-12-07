// עזרים משותפים לכל הדפים
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
async function api(method, url, body, raw) {
  const opt = { method, headers: {}, credentials: 'same-origin' };
  if (raw) { opt.body = raw; opt.headers['Content-Type'] = raw.type || 'application/octet-stream'; }
  else if (body !== undefined) { opt.body = JSON.stringify(body); opt.headers['Content-Type'] = 'application/json'; }
  let r;
  try { r = await fetch(url, opt); } catch { throw new Error('אין חיבור לאינטרנט'); }
  const j = await r.json().catch(() => ({ ok: false, error: r.status === 413 ? 'הקובץ גדול מדי' : 'שגיאה' }));
  if (!j.ok) throw new Error(j.error || 'שגיאה');
  return j;
}
function toast(msg, err) {
  const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg;
  t.setAttribute('role', 'status'); document.body.appendChild(t); setTimeout(() => t.remove(), 3200);
}
const stars = n => '★★★★★'.slice(0, Math.round(n)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(n));
function fmtDate(d) {
  if (!d) return '';
  const dt = new Date(d + 'T12:00:00');
  return dt.toLocaleDateString('he-IL', { weekday: 'short', day: 'numeric', month: 'numeric' });
}
function initials(name) { return esc(String(name || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('')); }
function avatar(src, name, size) {
  return src ? `<img class="avatar" src="${esc(src)}" alt="" style="width:${size}px;height:${size}px">`
    : `<div class="avatar" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .4)}px" aria-hidden="true">${initials(name)}</div>`;
}
const CHECK = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#E10600" stroke-width="3.5" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>';

// כיווץ תמונה בדפדפן לפני העלאה (עד 1600px, JPEG)
async function shrinkImage(file, max = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.82));
  } catch { throw new Error('לא הצלחתי לקרוא את התמונה'); }
  finally { URL.revokeObjectURL(url); }
}

// התראות פוש
async function enablePush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    const ios = /iPhone|iPad/.test(navigator.userAgent);
    throw new Error(ios ? 'באייפון: לחץ על "שיתוף" ← "הוסף למסך הבית", פתח את הפורטל מהאייקון ונסה שוב' : 'הדפדפן לא תומך בהתראות');
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('לא אושרו התראות. אפשר לאשר בהגדרות הטלפון');
  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const { key } = await api('GET', '/api/push/key');
  const pad = '='.repeat((4 - key.length % 4) % 4);
  const raw = atob((key + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const appKey = Uint8Array.from(raw, c => c.charCodeAt(0));
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey });
  await api('POST', '/api/push/subscribe', { sub: sub.toJSON() });
  await api('POST', '/api/push/test', {});
}
async function pushState() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || Notification.permission !== 'granted') return false;
  const reg = await navigator.serviceWorker.getRegistration('/sw.js');
  return !!(reg && await reg.pushManager.getSubscription());
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast('הקישור הועתק'); }
  catch { prompt('העתק את הקישור:', t); }
}
async function shareLink(url, text) {
  if (navigator.share) { try { await navigator.share({ url, text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  copyText(url);
}
const EVENT_TYPES = ['חתונות', 'בר / בת מצווה', 'מסיבות חברה', 'ימי הולדת', 'חינות', 'מועדונים וברים'];
const GENRES = ['מזרחית', 'ים תיכוני', 'מיינסטרים', 'לועזי להיטים', 'האוס', 'טכנו', 'היפ הופ', 'רגאטון', 'אפרו', 'טראנס', 'רמיקסים ומאשאפים', 'שנות ה-80/90'];
