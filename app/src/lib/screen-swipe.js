// Swipe orizzontale fra le schermate della capsula (MAIN_ROUTES, in quell'ordine; niente giro dai capi).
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
const COMMIT = 0.28;   // frazione della larghezza oltre la quale si cambia schermata
const FLICK = 0.45;    // px/ms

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

// Azione Svelte sul contenitore dell'app: use:screenSwipe={() => currentRoute}.
// Durante il trascinamento sposta .route (il figlio con la schermata); al rilascio esce di lato e cambia rotta,
// la nuova schermata entra dal lato opposto (data-enter sul nodo, letto dal CSS di App.svelte).
function screenSwipe(node, getRoute) {
  let get = getRoute;
  let s = null;

  const page = () => node.querySelector(':scope > .route');
  const reset = el => { if (el) { el.style.transition = ''; el.style.transform = ''; el.style.opacity = ''; } };

  function start(e) {
    if (s || e.touches.length !== 1 || e.target.closest?.('nav')) return;
    const i = MAIN_ROUTES.indexOf(get());
    if (i < 0) return;
    const t = e.touches[0];
    const edge = fromEdge(e);
    if (!edge && (e.target.closest('[data-hswipe], input, textarea, select, [contenteditable]') || scrollsX(e.target, document.body))) return;
    if (document.querySelector('[role="dialog"][aria-modal="true"]:not([inert])')) return;
    s = { x: t.clientX, y: t.clientY, dx: 0, lock: null, i, el: page(), w: window.innerWidth, v: [[performance.now(), t.clientX]] };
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
    }
    e.preventDefault();
    // ai capi (prima/ultima schermata) resiste come un elastico
    const blocked = (dx > 0 && s.i === 0) || (dx < 0 && s.i === MAIN_ROUTES.length - 1);
    s.dx = blocked ? dx / 4 : dx;
    s.v.push([performance.now(), t.clientX]); if (s.v.length > 6) s.v.shift();
    if (s.el) {
      s.el.style.transition = 'none';
      s.el.style.transform = `translate3d(${s.dx}px,0,0)`;
      s.el.style.opacity = String(1 - Math.min(Math.abs(s.dx) / s.w, 1) * 0.5);
    }
  }

  function end() {
    if (!s) return;
    const st = s; s = null;
    if (st.lock !== 'x') return;
    // un click subito dopo lo swipe non vale
    const swallow = ev => { ev.preventDefault(); ev.stopPropagation(); };
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 400);

    const a = st.v[0], b = st.v[st.v.length - 1];
    const vel = (b[1] - a[1]) / Math.max(1, b[0] - a[0]);
    const dir = st.dx < 0 ? 1 : -1;  // 1 = schermata a destra
    const to = st.i + dir;
    const ok = to >= 0 && to < MAIN_ROUTES.length &&
      (Math.abs(st.dx) > st.w * COMMIT || (Math.abs(vel) > FLICK && Math.sign(vel) === Math.sign(st.dx)));
    const el = st.el;
    if (!el) { if (ok) go(MAIN_ROUTES[to]); return; }
    if (!ok) {
      el.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1), opacity .22s';
      el.style.transform = ''; el.style.opacity = '';
      setTimeout(() => reset(el), 240);
      return;
    }
    const rest = st.w - Math.abs(st.dx);
    const ms = Math.max(90, Math.min(200, rest / Math.max(Math.abs(vel), 1.2)));
    el.style.transition = `transform ${ms}ms ease-in, opacity ${ms}ms`;
    el.style.transform = `translate3d(${-dir * st.w * 0.5}px,0,0)`;
    el.style.opacity = '0';
    setTimeout(() => {
      node.dataset.enter = dir > 0 ? 'right' : 'left';
      go(MAIN_ROUTES[to]);
      setTimeout(() => { delete node.dataset.enter; }, 400);
    }, ms);
  }

  function cancel() {
    if (!s) return;
    const el = s.el; s = null;
    if (el) {
      el.style.transition = 'transform .2s, opacity .2s';
      el.style.transform = ''; el.style.opacity = '';
      setTimeout(() => reset(el), 220);
    }
  }

  // sul documento: ai bordi il dito può cadere fuori da .app (body, scrollbar, margini delle schermate strette)
  document.addEventListener('touchstart', start, { passive: true });
  document.addEventListener('touchmove', move, { passive: false });
  document.addEventListener('touchend', end);
  document.addEventListener('touchcancel', cancel);
  return {
    update(next) { get = next; },
    destroy() {
      document.removeEventListener('touchstart', start);
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', cancel);
    },
  };
}

export { screenSwipe, fromEdge, EDGE };
