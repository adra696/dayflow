import { curScreen } from './state.js';

// ── MENU SCHERMATE (launcher) ──────────────────────────────
// Registro delle schermate dell'app. Le "main" sono le tab del carosello #screen-area, in quest'ordine
// (= ordine delle pagine nel DOM). Le altre sono secondarie: un `.screen.screen-secondary` accanto a
// #screen-area dentro #screen-stack, sopra il carosello a tutta altezza (sotto la nav), aperto da goScreen(id);
// il carosello resta fermo sull'ultima tab (lastMainScreen in state.js).
// Schermata secondaria nuova = una riga qui + il suo markup `#screen-<id>` in index.html (+ voce sidebar
// `#nav-<id>`) + il suo render registrato da app.js con setLauncherHooks({ secondaryRenders: { <id>: fn } }).
const SCREENS = [
  { id: 'plan', label: 'Pianifica', icon: '📝', main: true },
  { id: 'oggi', label: 'Oggi', icon: '☀️', main: true },
  { id: 'recap', label: 'Discover', icon: '📰', main: true },
  { id: 'calendario', label: 'Calendario', icon: '📅', main: true },
  { id: 'allenamenti', label: 'Allenamenti', icon: '🏋️', main: false },
  { id: 'coach', label: 'Coach', icon: '💬', main: false }
];

function screenById(id) { return SCREENS.find(s => s.id === id) || null; }
function isMainScreen(id) { const s = screenById(id); return !!(s && s.main); }
function isSecondaryScreen(id) { const s = screenById(id); return !!(s && !s.main); }
function mainScreenIds() { return SCREENS.filter(s => s.main).map(s => s.id); }
function secondaryScreens() { return SCREENS.filter(s => !s.main); }

// Dipendenze verso l'alto (app.js): goScreen e i render delle secondarie, registrati con setLauncherHooks()
// in cima ad app.js. secondaryRenders = { id: fn(reason) } si somma a quelli già registrati.
let goScreenHook = null;
const SECONDARY_RENDERS = {};
function setLauncherHooks(h) {
  if (!h) return;
  if (typeof h.goScreen === 'function') goScreenHook = h.goScreen;
  if (h.secondaryRenders) Object.assign(SECONDARY_RENDERS, h.secondaryRenders);
}
// Render della secondaria id tramite il registro. reason: 'show' = appena aperta da goScreen();
// 'remote' = dati ricaricati dal cloud mentre è aperta (initApp, sync.js): in quel caso il render registrato
// deve essere non distruttivo (niente reset di un campo in scrittura né del timer).
// Ritorna true se ha chiamato un render (false per le tab principali o se la secondaria non ne ha uno).
function renderSecondary(id, reason = 'show') {
  if (!isSecondaryScreen(id)) return false;
  const fn = SECONDARY_RENDERS[id];
  if (typeof fn !== 'function') return false;
  fn(reason);
  return true;
}

const $ = id => document.getElementById(id);

// Mostra la secondaria id (null = nessuna). Il carosello sotto diventa inert (niente Tab/lettore schermo
// su contenuto coperto); la maniglia mostra il puntino finché una secondaria è aperta.
function showSecondaryScreen(id) {
  const sec = isSecondaryScreen(id) ? id : null;
  secondaryScreens().forEach(s => { const el = $('screen-' + s.id); if (el) el.hidden = s.id !== sec; });
  const area = $('screen-area');
  if (area) area.toggleAttribute('inert', !!sec);
  const h = $('launch-handle');
  if (h) {
    h.classList.toggle('on-secondary', !!sec);
    h.setAttribute('aria-label', sec ? `Altre schermate (aperta: ${screenById(sec).label})` : 'Altre schermate');
  }
}

// ── Pannello (solo mobile, < 768px) ──
// Maniglia #launch-handle (pillola sul bordo alto della nav, fuori dalla griglia delle 4 tab): tap → apre.
// Col dito il tap vale solo se il punto del touchstart è davvero nell'area della maniglia (lpHandleHit, aperto
// in lpTouchEnd) e il click sintetico del tocco viene ignorato: il fuzzy targeting del browser (touch adjustment
// di Chrome, click approssimato di WebKit iOS) sposta sulla maniglia anche i tap su spazio non cliccabile lì
// vicino. Tastiera, mouse e VoiceOver usano il click.
// Trascinamento in su che parte da un punto qualsiasi di #nav (maniglia o tab): il pannello #launch-sheet
// segue il dito (translate3d in rAF), rilascio oltre LP_COMMIT dell'altezza o flick > LP_VEL px/ms verso
// l'alto → apre, altrimenti torna giù. Il gesto è della nav solo se, superati LP_LOCK px, va in su e più in
// verticale che in orizzontale: sotto soglia, in giù o in orizzontale nessun effetto e il tap sulla tab resta
// un tap normale (nessun preventDefault prima del blocco, nessun ritardo sul click; dopo un trascinamento
// vero il touchend è annullato, così non parte il click sulla tab sotto il dito).
// Chiusura: trascinamento in giù sul pannello (stesse soglie), tap sullo sfondo, Esc (app.js), scelta di
// una schermata. touchmove non passivo, preventDefault solo dopo il blocco verticale (soglia LP_LOCK px,
// come pgBind in calendario.js); orizzontale → gesto lasciato (la riga di icone può scorrere); due dita →
// annullato. Rilascio animato dalla posizione corrente (var(--ease-out), LP_MS scalato sulla distanza).
// prefers-reduced-motion: niente inseguimento, al rilascio apre o chiude all'istante.
// Accessibilità: role="dialog" + aria-modal, Tab intrappolato (app.js), focus sull'icona della schermata
// attiva all'apertura e di nuovo sulla maniglia alla chiusura.
const LP_LOCK = 6, LP_COMMIT = .3, LP_VEL = .4, LP_MS = 280;
const LAUNCH = { open: false, drag: null, raf: 0, anim: null, animUntil: 0, noClickT: 0, lastTouch: 0 };

const lpReduce = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const lpDesktop = () => !!(window.matchMedia && matchMedia('(min-width: 768px)').matches);
function isLauncherOpen() { return LAUNCH.open; }

function renderLauncherRow() {
  const row = $('launch-row'); if (!row) return;
  row.innerHTML = SCREENS.map(s => {
    const on = s.id === curScreen;
    return `<button class="launch-item${on ? ' on' : ''}" type="button" data-screen="${s.id}"${on ? ' aria-current="page"' : ''}>`
      + `<span class="launch-ico" aria-hidden="true">${s.icon}</span><span class="launch-lbl">${s.label}</span></button>`;
  }).join('');
}

function openLauncher() {
  const ov = $('launch-panel');
  if (!ov || LAUNCH.open || lpDesktop()) return;
  lpReset();
  renderLauncherRow();
  ov.classList.add('show');
  void ov.offsetHeight; // la transizione parte dalla posizione chiusa
  lpSetOpen(true);
}
// restoreFocus=false quando il pannello sparisce per altri motivi (logout, passaggio a desktop)
function closeLauncher(restoreFocus = true, instant = false) {
  const ov = $('launch-panel'); if (!ov) return;
  lpReset();
  const was = LAUNCH.open;
  LAUNCH.open = false;
  lpAria(false);
  if (!ov.classList.contains('show')) return;
  ov.classList.remove('open');
  if (restoreFocus && was) lpFocusHandle();
  if (instant || lpReduce()) ov.classList.remove('show');
  else lpAfter($('launch-sheet'), LP_MS, () => ov.classList.remove('show'));
}
// Scelta di un'icona: chiude e va alla schermata (niente se è già quella attiva)
function chooseLauncherScreen(id) {
  if (!screenById(id)) return;
  closeLauncher(true);
  if (id !== curScreen && goScreenHook) goScreenHook(id);
}

function lpSetOpen(anim) {
  const ov = $('launch-panel');
  ov.classList.add('show', 'open');
  LAUNCH.open = true;
  if (anim) LAUNCH.animUntil = performance.now() + LP_MS + 40; // niente trascinamento durante la salita
  lpAria(true);
  const sel = ov.querySelector('.launch-item.on') || ov.querySelector('.launch-item');
  if (sel) sel.focus({ preventScroll: true });
}
function lpAria(open) { const h = $('launch-handle'); if (h) h.setAttribute('aria-expanded', String(open)); }
function lpFocusHandle() { const h = $('launch-handle'); if (h && document.contains(h)) h.focus({ preventScroll: true }); }

// y = spostamento del pannello verso il basso rispetto alla posizione aperta (0 = aperto, h = chiuso)
function lpPaint(y, h) {
  const sheet = $('launch-sheet'), bd = $('launch-backdrop');
  if (sheet) sheet.style.transform = `translate3d(0,${y}px,0)`;
  if (bd) bd.style.opacity = String(Math.max(0, Math.min(1, 1 - y / h)));
}
function lpClearInline() {
  const sheet = $('launch-sheet'), bd = $('launch-backdrop');
  if (sheet) { sheet.style.transform = ''; sheet.style.transition = ''; }
  if (bd) { bd.style.opacity = ''; bd.style.transition = ''; }
}
// fn al termine della transizione di transform di el (con rete di sicurezza se transitionend non arriva)
function lpAfter(el, ms, fn) {
  lpCancelAnim();
  if (!el) { fn(); return; }
  const a = { timer: 0, off: null };
  const fin = () => { if (LAUNCH.anim !== a) return; lpCancelAnim(); fn(); };
  const onEnd = e => { if (e.target === el && e.propertyName === 'transform') fin(); };
  el.addEventListener('transitionend', onEnd);
  a.off = () => el.removeEventListener('transitionend', onEnd);
  a.timer = setTimeout(fin, ms + 80);
  LAUNCH.anim = a;
}
function lpCancelAnim() {
  const a = LAUNCH.anim; if (!a) return;
  LAUNCH.anim = null; a.off(); clearTimeout(a.timer);
}
// Toglie ogni traccia di gesto/animazione (stato, rAF, stili inline, classe .dragging)
function lpReset() {
  LAUNCH.drag = null;
  if (LAUNCH.raf) { cancelAnimationFrame(LAUNCH.raf); LAUNCH.raf = 0; }
  lpCancelAnim();
  const ov = $('launch-panel'); if (ov) ov.classList.remove('dragging');
  lpClearInline();
}

function lpTouch(list, id) {
  for (let i = 0; i < list.length; i++) if (list[i].identifier === id) return list[i];
  return null;
}
// Il punto (x, y) è davvero sulla maniglia (pillola o area ::after, geometria letta dal CSS calcolato)?
// Il touch adjustment di Chrome assegna alla maniglia anche i tocchi su spazio non cliccabile fino a ~12px fuori
// dalla sua area: le coordinate del tocco restano quelle vere, il target no.
function lpHandleHit(x, y) {
  const h = $('launch-handle'); if (!h) return false;
  const r = h.getBoundingClientRect(), cs = getComputedStyle(h, '::after');
  const w = parseFloat(cs.width) || 0, ht = parseFloat(cs.height) || 0, bottom = r.bottom - (parseFloat(cs.bottom) || 0);
  const cx = r.left + r.width / 2, tol = 1;
  const inPill = x >= r.left - tol && x <= r.right + tol && y >= r.top - tol && y <= r.bottom + tol;
  const inAfter = x >= cx - w / 2 - tol && x <= cx + w / 2 + tol && y >= bottom - ht - tol && y <= bottom + tol;
  return inPill || inAfter;
}
// mode 'open' = dalla nav o dalla maniglia (pannello chiuso), 'close' = sul pannello aperto
function lpTouchStart(e, mode) {
  if (e.touches.length !== 1) { if (LAUNCH.drag) lpDragEnd(true); return; } // secondo dito: annulla
  if (lpDesktop()) return;
  if (mode === 'open' ? LAUNCH.open : (!LAUNCH.open || LAUNCH.anim || performance.now() < LAUNCH.animUntil)) return;
  const t = e.touches[0];
  const onHandle = mode === 'open' && !!(e.target && e.target.closest && e.target.closest('#launch-handle')) && lpHandleHit(t.clientX, t.clientY);
  LAUNCH.drag = { mode, id: t.identifier, x0: t.clientX, y0: t.clientY, lock: null, h: 1, y: 0,
    lastY: t.clientY, lastT: performance.now(), v: 0, reduce: false, onHandle };
}
function lpTouchMove(e) {
  const d = LAUNCH.drag; if (!d) return;
  if (e.touches.length > 1) { lpDragEnd(true); return; }
  const t = lpTouch(e.touches, d.id); if (!t) return;
  const dx = t.clientX - d.x0, dy = t.clientY - d.y0;
  if (!d.lock) {
    if (dx * dx + dy * dy < LP_LOCK * LP_LOCK) return; // sotto soglia nessun preventDefault: un tap resta un tap
    // orizzontale, o in giù col pannello chiuso: non è nostro (il tocco resta della tab / del browser)
    if (Math.abs(dx) >= Math.abs(dy) || (d.mode === 'open' && dy > 0)) { LAUNCH.drag = null; return; }
    d.lock = 'y';
    lpDragBegin(d);
  }
  if (e.cancelable) e.preventDefault();
  d.y = Math.max(0, Math.min(d.h, d.mode === 'open' ? d.h + dy : dy));
  const now = performance.now(), dt = now - d.lastT;
  if (dt > 0) { d.v = .8 * ((t.clientY - d.lastY) / dt) + .2 * d.v; d.lastY = t.clientY; d.lastT = now; }
  if (!d.reduce && !LAUNCH.raf) LAUNCH.raf = requestAnimationFrame(lpFrame);
}
function lpTouchEnd(e) {
  const d = LAUNCH.drag;
  if (!d || !lpTouch(e.changedTouches, d.id)) return;
  // trascinamento vero: niente click sintetico sulla tab / maniglia / icona sotto il dito
  if (d.lock === 'y' && e.cancelable) e.preventDefault();
  const handleTap = !d.lock && d.onHandle && e.type === 'touchend';
  lpDragEnd(e.type === 'touchcancel');
  // tap (sotto la soglia di blocco) iniziato sulla maniglia: apre qui, il click sintetico non serve
  if (handleTap) { if (e.cancelable) e.preventDefault(); openLauncher(); }
}
// Blocco verticale: pannello visibile (se si apre dalla maniglia) e transizioni CSS spente
function lpDragBegin(d) {
  const ov = $('launch-panel'), sheet = $('launch-sheet');
  d.reduce = lpReduce();
  if (d.mode === 'open') { lpCancelAnim(); lpClearInline(); renderLauncherRow(); ov.classList.add('show'); }
  d.h = (sheet && sheet.offsetHeight) || 1;
  if (d.reduce) return;
  ov.classList.add('dragging');
  lpPaint(d.mode === 'open' ? d.h : 0, d.h);
}
function lpFrame() {
  LAUNCH.raf = 0;
  const d = LAUNCH.drag;
  if (d && d.lock === 'y') lpPaint(d.y, d.h);
}
function lpDragEnd(cancelled) {
  const d = LAUNCH.drag;
  LAUNCH.drag = null;
  if (LAUNCH.raf) { cancelAnimationFrame(LAUNCH.raf); LAUNCH.raf = 0; }
  if (!d || d.lock !== 'y') return;
  LAUNCH.noClickT = performance.now() + 400; // niente click sulla maniglia o su un'icona dopo il trascinamento
  const v = performance.now() - d.lastT > 100 ? 0 : d.v; // px/ms, + = verso il basso; dito fermo = niente flick
  let open;
  if (cancelled) open = d.mode === 'close'; // torna com'era
  else if (d.mode === 'open') open = v < -LP_VEL || (d.h - d.y > d.h * LP_COMMIT && v < LP_VEL);
  else open = !(v > LP_VEL || (d.y > d.h * LP_COMMIT && v > -LP_VEL));
  lpSettle(d, open);
}
// Completa il gesto (aperto o chiuso) animando dalla posizione corrente
function lpSettle(d, open) {
  const ov = $('launch-panel'), sheet = $('launch-sheet'), bd = $('launch-backdrop');
  const done = () => {
    ov.classList.add('dragging'); // le classi prendono il posto degli stili inline senza transizioni
    lpClearInline();
    if (open) { if (!LAUNCH.open) lpSetOpen(false); }
    else {
      const was = LAUNCH.open;
      ov.classList.remove('open', 'show');
      LAUNCH.open = false;
      lpAria(false);
      if (was) lpFocusHandle();
    }
    void ov.offsetHeight;
    ov.classList.remove('dragging');
  };
  if (d.reduce || !sheet || !bd) { done(); return; }
  const target = open ? 0 : d.h;
  ov.classList.remove('dragging');
  lpPaint(d.y, d.h);
  void sheet.offsetHeight; // la transizione parte dalla posizione appena dipinta
  const ms = Math.round(Math.max(150, LP_MS * Math.abs(target - d.y) / d.h));
  sheet.style.transition = `transform ${ms}ms var(--ease-out)`;
  bd.style.transition = `opacity ${ms}ms var(--ease-out)`;
  lpPaint(target, d.h);
  lpAfter(sheet, ms, done);
}

// Da chiamare una volta da app.js (bootstrap): listener di nav/maniglia, pannello e breakpoint
let launcherInited = false;
function initLauncher() {
  if (launcherInited) return;
  const nav = $('nav'), handle = $('launch-handle'), ov = $('launch-panel'), sheet = $('launch-sheet'), bd = $('launch-backdrop'), row = $('launch-row');
  if (!nav || !handle || !ov || !sheet) return;
  launcherInited = true;
  handle.addEventListener('click', () => {
    if (performance.now() < LAUNCH.noClickT) { LAUNCH.noClickT = 0; return; }
    if (performance.now() - LAUNCH.lastTouch < 800) return; // click sintetico di un tocco: lo gestisce lpTouchEnd
    if (LAUNCH.open) closeLauncher(); else openLauncher();
  });
  // ora dell'ultimo tocco ovunque (anche fuori dalla nav): serve a riconoscere i click sintetici sulla maniglia
  document.addEventListener('touchend', () => { LAUNCH.lastTouch = performance.now(); }, { capture: true, passive: true });
  // apertura col gesto: tutta la nav (la maniglia ne è figlia, il suo touchstart arriva qui per bubbling)
  nav.addEventListener('touchstart', e => lpTouchStart(e, 'open'), { passive: true });
  sheet.addEventListener('touchstart', e => lpTouchStart(e, 'close'), { passive: true });
  [nav, sheet].forEach(el => {
    el.addEventListener('touchmove', lpTouchMove, { passive: false });
    el.addEventListener('touchend', lpTouchEnd, { passive: false }); // preventDefault solo dopo un trascinamento
    el.addEventListener('touchcancel', lpTouchEnd, { passive: true });
  });
  sheet.addEventListener('click', e => {
    if (performance.now() < LAUNCH.noClickT) { e.stopPropagation(); e.preventDefault(); LAUNCH.noClickT = 0; }
  }, true);
  if (bd) bd.addEventListener('click', () => closeLauncher());
  if (row) row.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-screen]');
    if (b) chooseLauncherScreen(b.dataset.screen);
  });
  // da 768px niente pannello (sidebar con la sezione "Altro"): se era aperto si chiude
  if (window.matchMedia) {
    const mq = matchMedia('(min-width: 768px)');
    const onMq = () => { if (mq.matches) closeLauncher(false, true); };
    if (mq.addEventListener) mq.addEventListener('change', onMq); else if (mq.addListener) mq.addListener(onMq);
  }
  // gesto interrotto senza touchend (app in background): torna com'era
  document.addEventListener('visibilitychange', () => { if (document.hidden && LAUNCH.drag) lpDragEnd(true); });
}

export {
  SCREENS, LAUNCH, setLauncherHooks, initLauncher,
  screenById, isMainScreen, isSecondaryScreen, mainScreenIds, secondaryScreens,
  renderSecondary, showSecondaryScreen,
  openLauncher, closeLauncher, isLauncherOpen, chooseLauncherScreen
};
