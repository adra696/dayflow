// Test di app/src/i18n (node:test, nessuna dipendenza in più). Eseguire con `npm test` dentro app/.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// localStorage in memoria (prima di usare initLang/setLang)
const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: k => { store.delete(k); },
};

const { t, has, setLang, initLang, detectLang, normalizeLang, fmtDate, fmtTime, fmtNumber, LANGS } = await import('../src/i18n/index.js');
const it = (await import('../src/i18n/it.js')).default;
const en = (await import('../src/i18n/en.js')).default;

beforeEach(() => { store.clear(); setLang('it'); store.clear(); });

test('chiavi annidate e chiave mancante', () => {
  assert.equal(t('nav.oggi'), 'Oggi');
  assert.equal(t('common.soon'), 'In arrivo');
  const warn = console.warn; console.warn = () => {};
  try { assert.equal(t('non.esiste'), 'non.esiste'); } finally { console.warn = warn; }
  assert.equal(has('nav.oggi'), true);
  assert.equal(has('nav'), false);
});

test('interpolazione con parametri, numeri formattati in italiano', () => {
  assert.equal(t('prova.today', { data: 'oggi' }), 'Oggi è oggi');
  // in italiano i numeri di 4 cifre non hanno il separatore delle migliaia (minimumGroupingDigits 2)
  assert.equal(t('prova.number', { n: 1234.5 }), 'Numero: 1234,5');
  assert.equal(t('prova.number', { n: 12345.5 }), 'Numero: 12.345,5');
  // parametro assente: segnaposto lasciato com'è
  assert.equal(t('prova.today'), 'Oggi è {data}');
});

test('plurali con Intl.PluralRules (one/other)', () => {
  assert.equal(t('prova.habits', { count: 1 }), '1 abitudine');
  assert.equal(t('prova.habits', { count: 0 }), '0 abitudini');
  assert.equal(t('prova.habits', { count: 2 }), '2 abitudini');
  assert.equal(t('prova.habits', { count: 10000 }), '10.000 abitudini');
  // senza count: forma other
  assert.equal(t('prova.habits'), '{count} abitudini');
});

test('lingua: normalizzazione, default dal browser con fallback it, salvataggio', () => {
  assert.deepEqual(LANGS, ['it', 'en']);
  assert.equal(normalizeLang('it-IT'), 'it');
  assert.equal(normalizeLang('IT_ch'), 'it');
  assert.equal(normalizeLang('de-DE'), null);
  assert.equal(normalizeLang(''), null);
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    Object.defineProperty(globalThis, 'navigator', { value: { language: 'de-DE', languages: ['de-DE', 'fr'] }, configurable: true });
    assert.equal(detectLang(), 'it');               // nessuna lingua del browser nel catalogo → it
    Object.defineProperty(globalThis, 'navigator', { value: { language: 'fr', languages: ['fr', 'it-IT'] }, configurable: true });
    assert.equal(detectLang(), 'it');               // seconda scelta del browser
    store.set('dayflow_lang', 'xx');
    assert.equal(detectLang(), 'it');               // valore salvato non valido → ignorato
  } finally {
    if (nav) Object.defineProperty(globalThis, 'navigator', nav); else delete globalThis.navigator;
  }
  assert.equal(setLang('de'), 'it');                // lingua senza catalogo → fallback
  assert.equal(store.get('dayflow_lang'), 'it');
  assert.equal(initLang(), 'it');
  assert.equal(setLang('en-US'), 'en');
  assert.equal(initLang(), 'en');                    // scelta salvata
  assert.equal(t('nav.oggi'), 'Today');
  assert.equal(fmtDate('2026-12-02', 'long'), 'Wednesday 2 December');
});

test('date, ore e numeri con Intl sulla lingua corrente', () => {
  assert.equal(fmtDate('2026-12-02', 'long'), 'mercoledì 2 dicembre');
  assert.equal(fmtDate('2026-12-02', 'dayMonth'), '2 dicembre');
  assert.equal(fmtDate(new Date(2026, 11, 2, 9, 5), { month: 'long' }), 'dicembre');
  assert.equal(fmtTime(new Date(2026, 11, 2, 9, 5)), '9:05');
  assert.equal(fmtNumber(52.5), '52,5');
  assert.equal(fmtNumber(0.25, { style: 'percent' }), '25%');
});

test('catalogo: ogni foglia è una stringa o un plurale con other', () => {
  const walk = (node, path) => {
    for (const [k, v] of Object.entries(node)) {
      const p = path ? path + '.' + k : k;
      if (typeof v === 'string') continue;
      assert.equal(typeof v, 'object', p);
      if ('other' in v) {
        assert.equal(typeof v.other, 'string', p);
        for (const f of Object.keys(v)) assert.ok(['zero', 'one', 'two', 'few', 'many', 'other'].includes(f), p + '.' + f);
      } else walk(v, p);
    }
  };
  walk(it, '');
  walk(en, '');
});

// foglie del catalogo: 'a.b.c' → valore (stringa o plurale)
function leaves(node, path = '', out = new Map()) {
  for (const [k, v] of Object.entries(node)) {
    const p = path ? path + '.' + k : k;
    if (typeof v === 'object' && v && !('other' in v)) leaves(v, p, out); else out.set(p, v);
  }
  return out;
}
const params = v => [...new Set((typeof v === 'string' ? [v] : Object.values(v)).flatMap(s => s.match(/\{\w+\}/g) || []))].sort();

test("inglese: stesse chiavi, stessi segnaposto, stesse forme di plurale dell'italiano", () => {
  const a = leaves(it), b = leaves(en);
  assert.deepEqual([...a.keys()].filter(k => !b.has(k)), [], 'chiavi mancanti in en');
  assert.deepEqual([...b.keys()].filter(k => !a.has(k)), [], 'chiavi in più in en');
  for (const [k, v] of a) {
    const w = b.get(k);
    assert.equal(typeof w, typeof v, k);
    if (typeof v === 'object') assert.ok('one' in w || !('one' in v), k + ': manca one');
    // {count} può mancare in una forma singolare ("one day"), gli altri segnaposto no
    const pv = params(v).filter(x => x !== '{count}'), pw = params(w).filter(x => x !== '{count}');
    assert.deepEqual(pw, pv, k);
  }
});
