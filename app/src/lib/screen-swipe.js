// Swipe orizzontale fra le schermate della capsula (MAIN_ROUTES, in quell'ordine; niente giro dai capi), come un
// pager iOS: mentre il dito trascina, la schermata vicina (montata al momento in .peek da App.svelte) entra dal lato
// attaccata a quella attuale; al rilascio le due finiscono la corsa alla velocità del gesto, o tornano indietro.
// Regola dei comandi:
// - un tocco che parte entro EDGE px dal bordo sinistro o destro dello schermo è sempre del cambio schermata;
//   i gesti orizzontali interni (fascia della data in Oggi, passi di Pianifica, settimana/mese e timeline del
//   Calendario) lì non partono: chiedono fromEdge(e) e lasciano perdere;
// - altrove il cambio schermata parte solo se il tocco non nasce dentro [data-hswipe] (zone con un loro swipe
//   orizzontale) né dentro un elemento che scorre in orizzontale.
// Blocco della direzione a 6px; preventDefault solo dopo il blocco orizzontale, così un tocco resta un click
// e lo scorrimento verticale non cambia.
import { MAIN_ROUTES, go } from './router.js';

const EDGE = 30;
const LOCK = 6;
const COMMIT = 0.35;   // frazione della larghezza oltre la quale si cambia schermata
const FLICK = 0.4;     // px/ms
const EASE = 'cubic-bezier(.25,.8,.25,1)';

function fromEdge(e) {
  const x = e.touches ? e.touches[0].clientX : e.clientX;
  return x <= EDGE || x >= window.innerWidth - EDGE;
}

function scrollsX(el, stop) {
  for (let n = el; n && n !== stop; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 1) {
      const ox = getComputedStyle(n).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
  }
  return false;
}

// Azione Svelte sul contenitore dell'app: use:screenSwipe={{ route: () => id, peek: id => … }}.
// peek(id) monta la schermata id nel livello .peek (figlio diretto del nodo), peek(null) la smonta.
function screenSwipe(node, opts) {
  let o = opts;
  let s = null;
  let busy = false;   // corsa finale in atto: nuovi tocchi ignorati

  const page = () => node.querySelector(':scope > .route');
  const peekEl = () => node.querySelector(':scope > .peek');
  const clear = el => { if (el) { el.style.transition = ''; el.style.transform = ''; } };

  function paint() {
    if (!s) return;
    s.raf = 0;
    const off = s.dx;
    if (s.el) s.el.style.transform = `translate3d(${off}px,0,0)`;
    const p = peekEl();
    if (p && s.to != null) { p.style.transition = 'none'; p.style.transform = `translate3d(${off + (s.dir > 0 ? s.w : -s.w)}px,0,0)`; }
    else if (s.to != null) s.raf = requestAnimationFrame(paint);   // .peek non ancora montato: riprova al frame dopo
  }

  function start(e) {
    if (busy || s || e.touches.length !== 1 || e.target.closest?.('nav')) return;
    const i = MAIN_ROUTES.indexOf(o.route());
    if (i < 0) return;
    const t = e.touches[0];
    const edge = fromEdge(e);
    if (!edge && (e.target.closest('[data-hswipe], input, textarea, select, [contenteditable]') || scrollsX(e.target, document.body))) return;
    if (document.querySelector('[role="dialog"][aria-modal="true"]:not([inert])')) return;
    s = { x: t.clientX, y: t.clientY, dx: 0, lock: null, i, el: null, w: window.innerWidth, v: [[performance.now(), t.clientX]], to: null, dir: 0, raf: 0 };
  }

  function move(e) {
    if (!s) return;
    if (e.touches.length !== 1) { cancel(); return; }
    const t = e.touches[0];
    const dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (!s.lock) {
      if (Math.hypot(dx, dy) < LOCK) return;
      s.lock = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (s.lock === 'y') { s = null; return; }
      s.el = page();
      if (s.el) s.el.style.transition = 'none';
    }
    e.preventDefault();
    // schermata vicina nella direzione del dito (cambia se il dito torna indietro oltre il punto di partenza)
    const dir = dx < 0 ? 1 : -1;
    const to = s.i + dir;
    const valid = to >= 0 && to < MAIN_ROUTES.length;
    if (dir !== s.dir) {
      s.dir = dir;
      s.to = valid ? to : null;
      o.peek(valid ? MAIN_ROUTES[to] : null);
    }
    // ai capi (prima/ultima schermata) resiste come un elastico
    s.dx = valid ? dx : dx / 4;
    s.v.push([performance.now(), t.clientX]); if (s.v.length > 6) s.v.shift();
    if (!s.raf) s.raf = requestAnimationFrame(paint);
  }

  function settle(el, p, xEl, xP, ms, done) {
    const tr = `transform ${ms}ms ${EASE}`;
    if (el) { el.style.transition = tr; el.style.transform = `translate3d(${xEl}px,0,0)`; }
    if (p) { p.style.transition = tr; p.style.transform = `translate3d(${xP}px,0,0)`; }
    setTimeout(done, ms + 20);
  }

  function end() {
    if (!s) return;
    const st = s; s = null;
    if (st.raf) cancelAnimationFrame(st.raf);
    if (st.lock !== 'x') return;
    // un click subito dopo lo swipe non vale
    const swallow = ev => { ev.preventDefault(); ev.stopPropagation(); };
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 400);

    const a = st.v[0], b = st.v[st.v.length - 1];
    const vel = (b[1] - a[1]) / Math.max(1, b[0] - a[0]);
    const flick = Math.abs(vel) > FLICK && Math.sign(vel) === Math.sign(st.dx);
    const against = Math.abs(vel) > FLICK && Math.sign(vel) !== Math.sign(st.dx);
    const ok = st.to != null && !against && (Math.abs(st.dx) > st.w * COMMIT || flick);
    const el = st.el, p = peekEl();
    const side = st.dir > 0 ? st.w : -st.w;
    busy = true;
    if (!ok) {
      const ms = Math.round(Math.max(160, Math.min(280, Math.abs(st.dx) / 1.2)));
      settle(el, p, 0, side, ms, () => { clear(el); o.peek(null); busy = false; });
      return;
    }
    // corsa finale: durata dalla distanza che resta e dalla velocità del dito, fra 160 e 320 ms
    const rest = st.w - Math.abs(st.dx);
    const ms = Math.round(Math.max(160, Math.min(320, rest / Math.max(Math.abs(vel), 1.1))));
    settle(el, p, -side, 0, ms, () => {
      // la nuova schermata vera prende il posto di quella in .peek (identica, senza animazione d'entrata)
      node.dataset.enter = 'swipe';
      go(MAIN_ROUTES[st.to]);
      setTimeout(() => { o.peek(null); delete node.dataset.enter; busy = false; }, 80);
    });
  }

  function cancel() {
    if (!s) return;
    const st = s; s = null;
    if (st.raf) cancelAnimationFrame(st.raf);
    if (st.lock !== 'x') return;
    busy = true;
    settle(st.el, peekEl(), 0, st.dir > 0 ? st.w : -st.w, 200, () => { clear(st.el); o.peek(null); busy = false; });
  }

  // sul documento: ai bordi il dito può cadere fuori da .app (body, scrollbar, margini delle schermate strette)
  document.addEventListener('touchstart', start, { passive: true });
  document.addEventListener('touchmove', move, { passive: false });
  document.addEventListener('touchend', end);
  document.addEventListener('touchcancel', cancel);
  return {
    update(next) { o = next; },
    destroy() {
      document.removeEventListener('touchstart', start);
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', cancel);
    },
  };
}

export { screenSwipe, fromEdge, EDGE };
