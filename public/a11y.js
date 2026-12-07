// Export Music – תפריט נגישות והצהרת נגישות (זהה לאתר הראשי)
(function () {
  const CSS = ".a11y-btn{touch-action:none;cursor:grab;user-select:none;-webkit-user-select:none;position:fixed;bottom:16px;left:16px;z-index:60;width:56px;height:56px;border-radius:50%;background:#1a56db;color:#fff;border:3px solid #fff;display:flex;align-items:center;justify-content:center;cursor:pointer}\n.a11y-panel{position:fixed;bottom:84px;left:16px;z-index:61;width:min(320px,calc(100vw - 32px));background:#fff;color:#111;border-radius:10px;padding:14px;font-family:Arial,sans-serif;direction:rtl;box-shadow:0 8px 30px rgba(0,0,0,.5)}\n.a11y-panel[hidden],.a11y-st-wrap[hidden]{display:none}\n.a11y-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px}.a11y-head h2{margin:0;font-size:22px;color:#111}\n.a11y-x{background:none;border:0;font-size:33px;line-height:1;cursor:pointer;width:44px;height:44px;color:#111}\n.a11y-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}\n.a11y-panel button[data-a],.a11y-panel button[data-t],.a11y-reset,.a11y-st{min-height:44px;font:600 15px Arial,sans-serif;border:2px solid #1a56db;background:#fff;color:#1a56db;border-radius:8px;cursor:pointer;padding:6px}\n.a11y-panel button[aria-pressed=true]{background:#1a56db;color:#fff}\n.a11y-reset,.a11y-st{width:100%;margin-top:8px}.a11y-reset{border-color:#555;color:#333}\n.a11y-st-wrap{position:fixed;inset:0;z-index:70;background:rgba(0,0,0,.8);display:flex;align-items:center;justify-content:center;padding:16px}\n.a11y-st-box{background:#fff;color:#111;max-width:560px;width:100%;max-height:88vh;overflow:auto;padding:24px 22px;border-radius:10px;font:16px/1.6 Arial,sans-serif;direction:rtl;position:relative}\n.a11y-st-box h2{font-size:26.5px;margin:0 0 10px;color:#111}.a11y-st-box h3{font-size:20px;margin:16px 0 4px;color:#111}.a11y-st-box p,.a11y-st-box li{color:#222!important;font-size:17.5px!important;line-height:1.6!important}.a11y-st-box ul{padding-right:20px;margin:4px 0}.a11y-st-box a{color:#1a56db}\n.st-x{position:absolute;top:6px;left:6px}.st-date{color:#555!important;font-size:15.5px!important}\nhtml.a-contrast{filter:contrast(1.45)}html.a-gray{filter:grayscale(1)}html.a-contrast.a-gray{filter:contrast(1.45) grayscale(1)}\nhtml.a-links a{text-decoration:underline!important;outline:2px dashed #ffd400;outline-offset:2px}\nhtml.a-font body,html.a-font body *{font-family:Arial,Helvetica,sans-serif!important;letter-spacing:0!important}\nhtml.a-still *{animation:none!important;transition:none!important}\nhtml.a-cursor,html.a-cursor *{cursor:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40' viewBox='0 0 24 24'%3E%3Cpath d='M3 2l7 19 2.5-7.5L20 11z' fill='%23000' stroke='%23fff' stroke-width='1.5'/%3E%3C/svg%3E\") 2 2,auto!important}\n.a11y-btn.dragging{cursor:grabbing;transform:scale(1.1);box-shadow:0 6px 20px rgba(0,0,0,.6)}\n\n.a11y-btn.above-nav{bottom:calc(84px + env(safe-area-inset-bottom))}@media print{.a11y-btn,.a11y-panel,.a11y-skip{display:none!important}}.a11y-skip{position:absolute;top:-60px;right:8px;z-index:100;background:#fff;color:#000;padding:10px 14px;border-radius:8px;font-weight:700}.a11y-skip:focus{top:8px}";
  const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s);
  const main = document.querySelector('main');
  if (main) {
    if (!main.id) main.id = 'main';
    const sk = document.createElement('a'); sk.className = 'a11y-skip'; sk.href = '#' + main.id; sk.textContent = 'דילוג לתוכן הראשי';
    document.body.insertBefore(sk, document.body.firstChild);
  }
  const wrap = document.createElement('div');
  wrap.innerHTML = `
<button type="button" class="a11y-btn" id="a11y-btn" aria-label="תפריט נגישות (אפשר לגרור את הכפתור)" aria-expanded="false" aria-controls="a11y-panel">
<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="4" r="2"/><path d="M4 8h16M12 8v6M8 22l4-8 4 8"/></svg>
</button>
<div class="a11y-panel" id="a11y-panel" role="dialog" aria-modal="false" aria-labelledby="a11y-h" hidden>
<div class="a11y-head"><h2 id="a11y-h">כלי נגישות</h2><button type="button" class="a11y-x" id="a11y-close" aria-label="סגירת תפריט הנגישות">×</button></div>
<div class="a11y-grid">
<button type="button" data-a="font-up">הגדלת טקסט</button>
<button type="button" data-a="font-down">הקטנת טקסט</button>
<button type="button" data-t="contrast" aria-pressed="false">ניגודיות גבוהה</button>
<button type="button" data-t="gray" aria-pressed="false">גווני אפור</button>
<button type="button" data-t="links" aria-pressed="false">הדגשת קישורים</button>
<button type="button" data-t="font" aria-pressed="false">גופן קריא</button>
<button type="button" data-t="still" aria-pressed="false">עצירת אנימציות</button>
<button type="button" data-t="cursor" aria-pressed="false">סמן גדול</button>
</div>
<button type="button" class="a11y-reset" data-a="reset">איפוס הגדרות</button>
<button type="button" class="a11y-st" id="a11y-open-st2">הצהרת נגישות</button>
</div>
<div class="a11y-st-wrap" id="a11y-st" role="dialog" aria-modal="true" aria-labelledby="st-h" hidden><div class="a11y-st-box" tabindex="-1">
<button type="button" class="a11y-x st-x" aria-label="סגירת הצהרת הנגישות">×</button>
<h2 id="st-h">הצהרת נגישות</h2>
<p>Export Music רואה חשיבות רבה במתן שירות שוויוני לכלל הלקוחות, ובכלל זה לאנשים עם מוגבלות, ופועלת כדי שפורטל הבוגרים יהיה נגיש ונוח לשימוש לכולם.</p>
<h3>התאמות הנגישות בפורטל</h3>
<p>הפורטל נבנה בהתאם לתקנות שוויון זכויות לאנשים עם מוגבלות (התאמות נגישות לשירות), התשע"ג-2013, ולתקן הישראלי ת"י 5568 המבוסס על הנחיות WCAG 2.1 ברמה AA. בין היתר:</p>
<ul>
<li>הפורטל מותאם לצפייה בטלפון ובמחשב ולתפעול באמצעות מקלדת.</li>
<li>קישור "דילוג לתוכן הראשי" בתחילת העמוד.</li>
<li>טקסט חלופי לתמונות, תוויות לשדות בטפסים, כותרות מסודרות ומבנה עמוד תקני.</li>
<li>תפריט נגישות: הגדלת טקסט, ניגודיות גבוהה, גווני אפור, הדגשת קישורים, גופן קריא, עצירת אנימציות וסמן גדול.</li>
<li>האנימציות נעצרות אוטומטית למי שהגדיר במכשיר "הפחתת תנועה".</li>
</ul>
<p>תכנים שמועלים על ידי בוגרים (תמונות, סרטונים וסטים מוטמעים משירותים חיצוניים כמו Mixcloud, SoundCloud ו-YouTube) עשויים שלא להיות נגישים במלואם. נשמח לסייע בכל בקשה.</p>
<h3>נגישות המקום הפיזי</h3>
<p>האקדמיה נמצאת ברחוב בן יהודה 34, בניין מגדל העיר, ירושלים.</p><ul><li>בבניין יש מעלית.</li><li>יש חניית נכים.</li></ul>
<h3>רכז נגישות</h3>
<p>רכז הנגישות של Export Music: דניאל עמאר.</p>
<h3>נתקלתם בבעיה?</h3>
<p>אם נתקלתם בקושי בגלישה בפורטל או שיש לכם הצעה לשיפור, נשמח לשמוע ולטפל בהקדם:</p>
<ul>
<li>טלפון: <a href="tel:+972555645448">055-5645448</a></li>
<li>דוא"ל: <a href="mailto:exportmusic4@gmail.com">exportmusic4@gmail.com</a></li>
</ul>
<p class="st-date">הצהרה זו עודכנה בתאריך 8.12.2026.</p>
</div></div>`;
  while (wrap.firstChild) document.body.appendChild(wrap.firstChild);

  const H = document.documentElement, P = document.getElementById('a11y-panel'), B = document.getElementById('a11y-btn'), ST = document.getElementById('a11y-st');
  if (document.querySelector('.bnav')) B.classList.add('above-nav');
  let st = { z: 0, t: [] }; try { st = JSON.parse(localStorage.getItem('em-a11y')) || st; } catch (e) {}
  const apply = () => {
    document.body.style.zoom = 1 + st.z * 0.12;
    ['contrast', 'gray', 'links', 'font', 'still', 'cursor'].forEach(k => {
      H.classList.toggle('a-' + k, st.t.includes(k));
      const b = P.querySelector('[data-t="' + k + '"]'); if (b) b.setAttribute('aria-pressed', st.t.includes(k));
    });
    try { localStorage.setItem('em-a11y', JSON.stringify(st)); } catch (e) {}
  };
  apply();
  const openP = o => { P.hidden = !o; B.setAttribute('aria-expanded', o); if (o) P.querySelector('button').focus(); else B.focus(); };
  let drag = null, moved = false;
  const place = (x, y) => { const w = B.offsetWidth, h = B.offsetHeight; x = Math.max(6, Math.min(innerWidth - w - 6, x)); y = Math.max(6, Math.min(innerHeight - h - 6, y)); B.style.left = x + 'px'; B.style.top = y + 'px'; B.style.right = 'auto'; B.style.bottom = 'auto'; return [x, y]; };
  const placeP = () => { const r = B.getBoundingClientRect(), pw = P.offsetWidth || 320, ph = P.offsetHeight || 420; let x = Math.min(Math.max(8, r.left), innerWidth - pw - 8), y = r.top - ph - 10; if (y < 8) y = Math.min(r.bottom + 10, innerHeight - ph - 8); P.style.left = x + 'px'; P.style.top = Math.max(8, y) + 'px'; P.style.bottom = 'auto'; };
  try { const p = JSON.parse(localStorage.getItem('em-a11y-pos')); if (p) place(p[0], p[1]); } catch (e) {}
  B.addEventListener('pointerdown', e => { const r = B.getBoundingClientRect(); drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, sx: e.clientX, sy: e.clientY }; moved = false; B.setPointerCapture(e.pointerId); });
  B.addEventListener('pointermove', e => { if (!drag) return; if (!moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 8) return; moved = true; B.classList.add('dragging'); const p = place(e.clientX - drag.dx, e.clientY - drag.dy); if (!P.hidden) placeP(); drag.last = p; });
  const end = () => { if (drag && moved && drag.last) { try { localStorage.setItem('em-a11y-pos', JSON.stringify(drag.last)); } catch (e) {} } drag = null; B.classList.remove('dragging'); };
  B.addEventListener('pointerup', end); B.addEventListener('pointercancel', end);
  B.addEventListener('click', e => { if (moved) { e.preventDefault(); moved = false; return; } openP(P.hidden); if (!P.hidden) placeP(); });
  addEventListener('resize', () => { const r = B.getBoundingClientRect(); if (B.style.left) place(r.left, r.top); if (!P.hidden) placeP(); });
  document.getElementById('a11y-close').addEventListener('click', () => openP(false));
  P.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const a = b.dataset.a, t = b.dataset.t;
    if (a === 'font-up') st.z = Math.min(st.z + 1, 4); if (a === 'font-down') st.z = Math.max(st.z - 1, -1); if (a === 'reset') st = { z: 0, t: [] };
    if (t) st.t = st.t.includes(t) ? st.t.filter(x => x !== t) : [...st.t, t]; if (a || t) apply();
  });
  const openST = e => { if (e) e.preventDefault(); ST.hidden = false; ST.querySelector('.a11y-st-box').focus(); };
  const closeST = () => { ST.hidden = true; };
  document.getElementById('a11y-open-st2').addEventListener('click', openST);
  document.addEventListener('click', e => { if (e.target.closest('[data-a11y-st]')) openST(e); });
  ST.querySelector('.st-x').addEventListener('click', closeST);
  ST.addEventListener('click', e => { if (e.target === ST) closeST(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeST(); if (!P.hidden) openP(false); } });
})();
