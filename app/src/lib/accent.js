// Accento della nuova UI (Aspetto = solo accento). Salvato per dispositivo in localStorage 'dayflow_accent'.
// Applicato come data-accent su <html>; terracotta (default) = nessun attributo, così :root resta la sola fonte.
import { writable } from 'svelte/store';
import { refreshBarColor } from './theme.js';

// 6 dic 2026: salvia e blu tolti (un valore salvato non valido torna a terracotta)
const ACCENTS = ['terracotta', 'indaco', 'prugna', 'lavanda'];
const DEFAULT_ACCENT = 'terracotta';
const LS_KEY = 'dayflow_accent';

const accent = writable(DEFAULT_ACCENT);

function normalizeAccent(v) { return ACCENTS.includes(v) ? v : DEFAULT_ACCENT; }

function applyAccent(v) {
  const el = globalThis.document && globalThis.document.documentElement;
  if (!el) return;
  if (v === DEFAULT_ACCENT) el.removeAttribute('data-accent'); else el.setAttribute('data-accent', v);
  refreshBarColor();
}

function initAccent() {
  let v = DEFAULT_ACCENT;
  try { v = normalizeAccent(globalThis.localStorage.getItem(LS_KEY)); } catch { /* ignora */ }
  accent.set(v);
  applyAccent(v);
  return v;
}

function setAccent(v) {
  v = normalizeAccent(v);
  try { globalThis.localStorage.setItem(LS_KEY, v); } catch { /* ignora */ }
  accent.set(v);
  applyAccent(v);
  return v;
}

export { ACCENTS, DEFAULT_ACCENT, accent, initAccent, setAccent, normalizeAccent };
