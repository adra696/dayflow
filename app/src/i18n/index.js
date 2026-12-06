// i18n della nuova UI. Nessun testo visibile nei componenti: tutto passa da t('chiave', { parametri }).
//
// - Catalogo per lingua (./it.js, poi en.js…): oggetti annidati, chiavi puntate ('nav.oggi').
// - Interpolazione: '{nome}' → params.nome. I numeri passati come parametro si formattano con fmtNumber.
// - Plurali: il valore è un oggetto { one, other } (forme di Intl.PluralRules; 'zero'/'few'/'many' facoltative)
//   e la forma si sceglie con params.count.
// - Lingua corrente in un solo store (lang), salvata in localStorage 'dayflow_lang'; default dal browser, fallback 'it'.
//   Cambiare lingua ricrea l'albero dell'app ({#key $lang} in App.svelte), quindi t() può restare una funzione semplice.
import { writable } from 'svelte/store';
import it from './it.js';
import en from './en.js';
import { DEV_TOOLS } from '../lib/features.js';

const CATALOGS = { it, en };
const FALLBACK = 'it';
const LS_KEY = 'dayflow_lang';
// tag completi per Intl (la lingua del catalogo è il sottotag base)
const LOCALES = { it: 'it-IT', en: 'en-GB' };

const LANGS = Object.keys(CATALOGS);

function normalizeLang(v) {
  if (typeof v !== 'string' || !v) return null;
  const base = v.trim().toLowerCase().split(/[-_]/)[0];
  return CATALOGS[base] ? base : null;
}

// lingua iniziale: scelta salvata > lingue del browser > it
function detectLang() {
  try {
    const saved = normalizeLang(globalThis.localStorage && globalThis.localStorage.getItem(LS_KEY));
    if (saved) return saved;
  } catch { /* localStorage non disponibile */ }
  const nav = globalThis.navigator;
  const list = nav ? (nav.languages && nav.languages.length ? nav.languages : [nav.language]) : [];
  for (const l of list) { const n = normalizeLang(l); if (n) return n; }
  return FALLBACK;
}

const lang = writable(FALLBACK);
let cur = FALLBACK;
lang.subscribe(v => { cur = v; });

function applyDocLang(l) {
  const doc = globalThis.document;
  if (doc && doc.documentElement) doc.documentElement.lang = l;
}

function initLang() {
  const l = detectLang();
  lang.set(l);
  applyDocLang(l);
  return l;
}

function setLang(v) {
  const l = normalizeLang(v) || FALLBACK;
  try { globalThis.localStorage && globalThis.localStorage.setItem(LS_KEY, l); } catch { /* ignora */ }
  lang.set(l);
  applyDocLang(l);
  return l;
}

function locale(l = cur) { return LOCALES[l] || l; }

function lookup(catalog, key) {
  let node = catalog;
  for (const part of key.split('.')) {
    if (node == null || typeof node !== 'object') return undefined;
    node = node[part];
  }
  return node;
}

const pluralCache = new Map();
function pluralForm(l, n) {
  let pr = pluralCache.get(l);
  if (!pr) { pr = new Intl.PluralRules(locale(l)); pluralCache.set(l, pr); }
  return pr.select(n);
}

function interpolate(str, params, l) {
  if (!params) return str;
  return str.replace(/\{(\w+)\}/g, (m, name) => {
    if (!(name in params)) return m;
    const v = params[name];
    return typeof v === 'number' ? fmtNumber(v, undefined, l) : String(v);
  });
}

function resolveIn(l, key, params) {
  let v = lookup(CATALOGS[l], key);
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    // plurale: { one, other, … } scelto con params.count
    if (!params || typeof params.count !== 'number') return v.other;
    v = v[pluralForm(l, params.count)] ?? v.other;
  }
  return typeof v === 'string' ? v : undefined;
}

// Versione tester (DEV_TOOLS spento): i messaggi da sviluppatore ("serve lo SQL 0N", migrazioni da eseguire) diventano
// un testo semplice per chi prova l'app. Le chiavi originali restano per la versione di Andrea.
const TESTER_KEYS = {
  'flow.off': 'tester.flowOff',
  'flow.err.off': 'tester.flowOff',
  'flow.convOff': 'tester.convOff',
  'impostazioni.wk.status.sql07': 'impostazioni.wk.status.pending',
  'impostazioni.wk.status.sql08': 'impostazioni.wk.status.pending',
  'impostazioni.wk.foot.missing': 'tester.serverMissing',
  'impostazioni.wk.foot.sql07': 'tester.serverPartial',
  'impostazioni.wk.foot.sql08': 'tester.serverPartial',
  'allenamento.sync.missing': 'tester.serverMissing',
};
function testerKey(key, devTools = DEV_TOOLS) { return (!devTools && TESTER_KEYS[key]) || key; }

function t(key, params) {
  key = testerKey(key);
  let s = resolveIn(cur, key, params);
  if (s === undefined && cur !== FALLBACK) s = resolveIn(FALLBACK, key, params);
  if (s === undefined) {
    if (globalThis.console) console.warn('[i18n] chiave mancante:', key);
    return key;
  }
  return interpolate(s, params, cur);
}

function has(key) { return resolveIn(cur, key, { count: 1 }) !== undefined || resolveIn(FALLBACK, key, { count: 1 }) !== undefined; }

// ── Formattazione con Intl sulla lingua corrente ─────────────
function toDate(d) {
  if (d instanceof Date) return d;
  // 'YYYY-MM-DD' = giorno locale (a mezzogiorno, come la vecchia app, per non cadere nel giorno prima)
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) return new Date(d + 'T12:00:00');
  return new Date(d);
}

const DATE_STYLES = {
  long: { weekday: 'long', day: 'numeric', month: 'long' },      // mercoledì 2 dicembre
  full: { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
  short: { weekday: 'short', day: 'numeric', month: 'short' },   // mer 2 dic
  dayMonth: { day: 'numeric', month: 'long' },                    // 2 dicembre
};

function fmtDate(d, style = 'long', l = cur) {
  const opts = typeof style === 'string' ? (DATE_STYLES[style] || DATE_STYLES.long) : style;
  return new Intl.DateTimeFormat(locale(l), opts).format(toDate(d));
}

function fmtTime(d, opts = { hour: 'numeric', minute: '2-digit' }, l = cur) {
  return new Intl.DateTimeFormat(locale(l), opts).format(toDate(d));
}

function fmtNumber(n, opts, l = cur) {
  return new Intl.NumberFormat(locale(l), opts).format(n);
}

export { TESTER_KEYS, testerKey, t, has, lang, LANGS, initLang, setLang, detectLang, normalizeLang, locale, fmtDate, fmtTime, fmtNumber };
