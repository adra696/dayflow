// Tema della nuova UI (Impostazioni → Aspetto): 'auto' (segue il sistema), 'light', 'dark'. Salvato per dispositivo
// in localStorage 'dayflow_theme' (default 'auto').
// Su <html>: data-mode="dark" = palette scura attiva (tokens.css), accesa se il tema risolto è scuro OPPURE se il Focus
// è acceso; data-focus = Focus acceso. Il Focus usa gli stessi colori dello scuro: lo distinguono la cornice d'accento
// (App.svelte) e la data piena (DawnBand), così resta riconoscibile anche col tema scuro (decisione 6 dic 2026).
// Focus (si accende/spegne toccando "% fatto" in Oggi): vale in tutta l'app finché non lo spegni; Oggi in più nasconde
// le voci fatte. Salvato in 'dayflow_focus_nuova' ('1' | '0'; 'true' accettato, scritto dalle versioni precedenti).
// Modalità Focus disponibile (Impostazioni → Oggi): 'dayflow_focus_disponibile' ('1' = accesa; default SPENTA, 6 dic 2026);
// spenta, il tocco su "% fatto" non fa niente e un Focus acceso si spegne. In prova: Andrea decide se tenerla.
import { writable } from 'svelte/store';

const THEMES = ['auto', 'light', 'dark'];
const DEFAULT_THEME = 'auto';
const LS_KEY = 'dayflow_theme';
// colore della barra di stato (meta theme-color): token --bar-color (tono centrale della fascia del tema in chiaro, nero in scuro)
const BAR_FALLBACK = { light: '#f9b58f', dark: '#000000' };

const FOCUS_LS = 'dayflow_focus_nuova';
const FOCUS_AVAIL_LS = 'dayflow_focus_disponibile';

const theme = writable(DEFAULT_THEME);
const focus = writable(false);
const focusAvailable = writable(false);
let current = DEFAULT_THEME;
let focusOn = false;
let focusAvail = false;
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
  refreshBarColor();
}

// meta theme-color = --bar-color del tema e della modalità attivi (chiamata anche da accent.js)
function refreshBarColor() {
  const doc = globalThis.document;
  const el = doc && doc.documentElement;
  const meta = doc && doc.querySelector && doc.querySelector('meta[name="theme-color"]');
  if (!el || !meta) return;
  let c = '';
  try { c = globalThis.getComputedStyle(el).getPropertyValue('--bar-color').trim(); } catch { /* ignora */ }
  meta.setAttribute('content', c || BAR_FALLBACK[el.dataset.mode === 'dark' ? 'dark' : 'light']);
}

function lsGet(k) { try { return globalThis.localStorage.getItem(k); } catch { return null; } }
function lsSet(k, v) { try { globalThis.localStorage.setItem(k, v); } catch { /* ignora */ } }

function initTheme() {
  const v = normalizeTheme(lsGet(LS_KEY));
  current = v;
  theme.set(v);
  focusAvail = lsGet(FOCUS_AVAIL_LS) === '1';
  focusAvailable.set(focusAvail);
  const f = lsGet(FOCUS_LS);
  focusOn = focusAvail && (f === '1' || f === 'true');
  focus.set(focusOn);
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
  lsSet(LS_KEY, v);
  current = v;
  theme.set(v);
  apply();
  return v;
}

// acceso/spento dal tocco su "% fatto" in Oggi; ignorato (resta spento) se la modalità non è disponibile
function setFocus(on) {
  focusOn = !!on && focusAvail;
  lsSet(FOCUS_LS, focusOn ? '1' : '0');
  focus.set(focusOn);
  apply();
  return focusOn;
}

function setFocusAvailable(v) {
  focusAvail = !!v;
  lsSet(FOCUS_AVAIL_LS, focusAvail ? '1' : '0');
  focusAvailable.set(focusAvail);
  if (!focusAvail && focusOn) setFocus(false);
  return focusAvail;
}

export {
  THEMES, DEFAULT_THEME, FOCUS_LS, FOCUS_AVAIL_LS, theme, focus, focusAvailable,
  initTheme, setTheme, refreshBarColor, setFocus, setFocusAvailable, normalizeTheme, resolveTheme,
};
