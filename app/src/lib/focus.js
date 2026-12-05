// Focus trap per fogli e dialog: Tab / Shift+Tab restano dentro node. Ritorna la funzione che lo toglie.
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(node) {
  return [...node.querySelectorAll(FOCUSABLE)].filter(el => !el.closest('[inert]') && el.getClientRects().length);
}

function trapFocus(node) {
  const onKey = e => {
    if (e.key !== 'Tab') return;
    const list = focusables(node);
    if (!list.length) { e.preventDefault(); node.focus(); return; }
    const first = list[0], last = list[list.length - 1];
    if (e.shiftKey && (document.activeElement === first || !node.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !node.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  };
  document.addEventListener('keydown', onKey);
  return () => document.removeEventListener('keydown', onKey);
}

// le animazioni restano sempre attive, anche con "Riduci movimento" del sistema (scelta dell'utente, 5 dic 2026)
const reducedMotion = () => false;

export { trapFocus, focusables, reducedMotion };
