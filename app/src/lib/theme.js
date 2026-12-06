// Tema della nuova UI (Impostazioni → Aspetto): 'auto' (segue il sistema), 'light', 'dark'. Salvato per dispositivo
// in localStorage 'dayflow_theme' (default 'auto').
// Su <html>: data-mode="dark" = palette scura attiva (tokens.css), accesa se il tema risolto è scuro OPPURE se Oggi è in
// Focus; data-focus = Focus acceso (segnale: cornice e data piena, vedi Oggi.svelte). Il Focus usa gli stessi colori
// dello scuro: è la cornice a distinguerlo, così resta riconoscibile anche col tema scuro (decisione 6 dic 2026).
import { writable } from 'svelte/store';

const THEMES = ['auto', 'light', 'dark'];
const DEFAULT_THEME = 'auto';
const LS_KEY = 'dayflow_theme';
// colore della barra di stato (meta theme-color): alba in chiaro, nero in scuro
const BAR_COLOR = { light: '#f3c7a6', dark: '#000000' };

const theme = writable(DEFAULT_THEME);
let current = DEFAULT_THEME;
let focusOn = false;
let mql = null;

function normalizeTheme(v) { return THEMES.includes(v) ? v : DEFAULT_THEME; }

function systemDark() {
  return !!(mql ? mql.matches : globalThis.matchMedia?.('(prefers-color-scheme: dark)')?.matches);
}

// tema effettivo, senza il Focus: 'light' | 'dark'
function resolveTheme(v = current, sysDark = systemDark()) {
  v = normalizeTheme(v);
  if (v === 'auto') return sysDark ? 'dark' : 'light';
  return v;
}

function apply() {
  const doc = globalThis.document;
  const el = doc && doc.documentElement;
  if (!el) return;
  const dark = focusOn || resolveTheme() === 'dark';
  if (dark) el.dataset.mode = 'dark'; else delete el.dataset.mode;
  if (focusOn) el.dataset.focus = ''; else delete el.dataset.focus;
  const meta = doc.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', BAR_COLOR[dark ? 'dark' : 'light']);
}

function initTheme() {
  let v = DEFAULT_THEME;
  try { v = normalizeTheme(globalThis.localStorage.getItem(LS_KEY)); } catch { /* ignora */ }
  current = v;
  theme.set(v);
  if (!mql && globalThis.matchMedia) {
    mql = globalThis.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => { if (current === 'auto') apply(); };
    if (mql.addEventListener) mql.addEventListener('change', onChange); else mql.addListener?.(onChange);
  }
  apply();
  return v;
}

function setTheme(v) {
  v = normalizeTheme(v);
  try { globalThis.localStorage.setItem(LS_KEY, v); } catch { /* ignora */ }
  current = v;
  theme.set(v);
  apply();
  return v;
}

// Oggi accende/spegne il Focus (e lo spegne quando la schermata si smonta)
function setFocusMode(on) {
  focusOn = !!on;
  apply();
}

export { THEMES, DEFAULT_THEME, theme, initTheme, setTheme, setFocusMode, normalizeTheme, resolveTheme };
