// Gesti di Oggi: "tieni premuto" per segnare fatto, e l'uscita di lato di una voce appena spuntata in Focus.
import { reducedMotion } from '../../lib/focus.js';
import { HOLD_MS } from '../../lib/oggi-data.js';

const SLOP = 10; // px di movimento oltre i quali la pressione è uno scorrimento, non un "tieni premuto"

// Azione Svelte: use:hold={() => …}. Durante la pressione l'elemento riceve .pressing (il CSS riempie il cerchio);
// allo scadere di HOLD_MS chiama onhold(node). Con tastiera o tecnologie assistive (click con detail 0, cioè non
// generato da un puntatore) chiama subito onhold: un tocco veloce con il dito non fa nulla.
function hold(node, onhold) {
  let fn = onhold;
  let timer = null, sx = 0, sy = 0;
  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    node.classList.remove('pressing');
  };
  const down = e => {
    if (e.button > 0 || e.isPrimary === false) return;
    stop();
    sx = e.clientX; sy = e.clientY;
    node.classList.add('pressing');
    timer = setTimeout(() => {
      timer = null;
      node.classList.remove('pressing');
      if (globalThis.navigator && navigator.vibrate) navigator.vibrate(12);
      fn(node);
    }, HOLD_MS);
  };
  const move = e => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > SLOP) stop(); };
  const click = e => { if (e.detail === 0) fn(node); };
  const ctx = e => e.preventDefault(); // niente menu di pressione lunga del browser
  node.addEventListener('pointerdown', down);
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerup', stop);
  node.addEventListener('pointercancel', stop);
  node.addEventListener('pointerleave', stop);
  node.addEventListener('click', click);
  node.addEventListener('contextmenu', ctx);
  return {
    update(next) { fn = next; },
    destroy() {
      stop();
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', stop);
      node.removeEventListener('pointercancel', stop);
      node.removeEventListener('pointerleave', stop);
      node.removeEventListener('click', click);
      node.removeEventListener('contextmenu', ctx);
    },
  };
}

// Voce appena fatta in Focus: si vede spuntata un attimo (classe .exiting), esce di lato; le righe poi si richiudono,
// i cerchi lasciano scorrere la griglia. Con movimento ridotto non c'è animazione.
async function exitAway(node, collapse) {
  if (reducedMotion() || !node.animate) return;
  node.classList.add('exiting');
  await new Promise(r => setTimeout(r, 120));
  await node.animate([{ transform: 'translateX(0)', opacity: 1 }, { transform: 'translateX(110%)', opacity: 0 }],
    { duration: 420, easing: 'cubic-bezier(.5,0,.75,.4)', fill: 'forwards' }).finished.catch(() => {});
  if (collapse) {
    const cs = getComputedStyle(node);
    node.style.overflow = 'hidden';
    await node.animate([{ height: node.offsetHeight + 'px', paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom },
      { height: '0px', paddingTop: '0px', paddingBottom: '0px' }], { duration: 240, easing: 'ease-out', fill: 'forwards' }).finished.catch(() => {});
  }
}

export { hold, exitAway };
