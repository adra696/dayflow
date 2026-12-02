// Funzioni pure del Coach (js/coach-data.js): modulo senza import, quindi niente test/setup.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COACH_MSGS_MAX, COACH_NOTE_TITLE_MAX, COACH_NOTE_TEXT_MAX, COACH_SUGGESTIONS,
  escCoach, normalizeAction, normalizeActions, actionLabel, actionTarget, isWorkoutAction, shortDs,
  normalizeMessage, sortMessages, mergeHistory, appendMessages,
  coachTextBlocks, coachTextHTML, coachErrorMessage,
  ambitoLabel, normalizeNote, normalizeNotes, validateNoteDraft, coachModelValue
} from '../js/coach-data.js';

const T = s => `2026-12-01T10:00:${String(s).padStart(2, '0')}.000Z`;
const msg = (id, ruolo, s, extra = {}) => ({ id, ruolo, testo: `${ruolo} ${s}`, azioni: [], created_at: T(s), ...extra });

// ── escape e blocchi ──
test('escCoach: tutti i caratteri pericolosi', () => {
  assert.equal(escCoach(`<img src=x onerror="a('b')">&`), '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;');
  assert.equal(escCoach(null), '');
});

test('coachTextBlocks: paragrafi, elenchi puntati e numerati, titoletti', () => {
  const b = coachTextBlocks('Ciao!\nSeconda riga\n\n- uno\n* due\n• tre\n\n1. primo\n2) secondo\n\n## Note\nFine');
  assert.deepEqual(b, [
    { type: 'p', text: 'Ciao!\nSeconda riga' },
    { type: 'ul', items: ['uno', 'due', 'tre'] },
    { type: 'ol', items: ['primo', 'secondo'] },
    { type: 'h', text: 'Note' },
    { type: 'p', text: 'Fine' }
  ]);
});

test('coachTextBlocks: elenco subito dopo un paragrafo, riga rientrata = continuazione, CRLF', () => {
  assert.deepEqual(coachTextBlocks('Ecco:\r\n- a\r\n  segue\r\n- b\r\nDopo'), [
    { type: 'p', text: 'Ecco:' },
    { type: 'ul', items: ['a segue', 'b'] },
    { type: 'p', text: 'Dopo' }
  ]);
  assert.deepEqual(coachTextBlocks(''), []);
  // "**grassetto**" a inizio riga non è un elenco; "-5 kg" nemmeno
  assert.deepEqual(coachTextBlocks('**Squat** 3x8\n-5 kg'), [{ type: 'p', text: '**Squat** 3x8\n-5 kg' }]);
});

test('coachTextHTML: tutto escapato, solo grassetto e struttura come HTML', () => {
  const h = coachTextHTML('<script>alert(1)</script> **forte**\n\n- <b>x</b>\n- "y"');
  assert.equal(h, '<p>&lt;script&gt;alert(1)&lt;/script&gt; <strong>forte</strong></p><ul><li>&lt;b&gt;x&lt;/b&gt;</li><li>&quot;y&quot;</li></ul>');
  assert.ok(!/<(script|b|img)/i.test(coachTextHTML('<img src=x onerror=alert(1)>\n- <b>z</b>')));
  assert.equal(coachTextHTML('a\nb'), '<p>a<br>b</p>');
  assert.equal(coachTextHTML('## <i>T</i>'), '<p class="coach-h">&lt;i&gt;T&lt;/i&gt;</p>');
});

// ── azioni ──
test('normalizeAction: proposta, nota con op, tipi sconosciuti scartati', () => {
  assert.deepEqual(normalizeAction({ tipo: 'proposta', id: 'p1', titolo: ' Gambe B ' }), { tipo: 'proposta', id: 'p1', titolo: 'Gambe B' });
  assert.deepEqual(normalizeAction({ tipo: 'nota', id: 'n1', titolo: 'Spalla', op: 'aggiornata' }), { tipo: 'nota', id: 'n1', titolo: 'Spalla', op: 'aggiornata' });
  assert.equal(normalizeAction({ tipo: 'nota', id: 'n1', titolo: 'x', op: 'boh' }).op, 'salvata');
  assert.equal(normalizeAction({ tipo: 'pasto', id: 'x' }), null);
  assert.equal(normalizeAction(null), null);
  assert.deepEqual(normalizeActions([{ tipo: 'x' }, { tipo: 'proposta', id: 'a', titolo: 'A' }]), [{ tipo: 'proposta', id: 'a', titolo: 'A' }]);
  assert.deepEqual(normalizeActions('no'), []);
});

test('actionLabel / actionTarget', () => {
  assert.equal(actionLabel({ tipo: 'proposta', id: 'p', titolo: 'Gambe B' }), '📋 Proposta scheda «Gambe B»');
  assert.equal(actionLabel({ tipo: 'nota', id: 'n', titolo: 'Spalla', op: 'salvata' }), '📝 Nota salvata «Spalla»');
  assert.equal(actionLabel({ tipo: 'nota', id: 'n', titolo: 'Spalla', op: 'archiviata' }), '📝 Nota archiviata «Spalla»');
  assert.equal(actionLabel({ tipo: 'nota', id: 'n', titolo: '', op: 'aggiornata' }), '📝 Nota aggiornata');
  assert.equal(actionTarget({ tipo: 'proposta' }), 'schede');
  assert.equal(actionTarget({ tipo: 'nota' }), 'note');
  assert.equal(actionTarget({ tipo: 'altro' }), null);
});

test('azioni v39: scheda modificata/archiviata, allenamento e cardio con data', () => {
  assert.deepEqual(normalizeAction({ tipo: 'scheda', id: 's1', titolo: 'Petto', op: 'archiviata' }), { tipo: 'scheda', id: 's1', titolo: 'Petto', op: 'archiviata' });
  assert.equal(normalizeAction({ tipo: 'scheda', id: 's1', titolo: 'Petto', op: 'cancellata' }).op, 'modificata');
  assert.deepEqual(normalizeAction({ tipo: 'allenamento', id: 'x', data: '2026-12-01', titolo: 'Petto' }), { tipo: 'allenamento', id: 'x', data: '2026-12-01', titolo: 'Petto', op: 'registrato' });
  assert.equal(normalizeAction({ tipo: 'allenamento', data: '2026-02-30' }).data, '');
  assert.deepEqual(normalizeAction({ tipo: 'cardio', id: 'c', data: '2026-12-03', titolo: 'Corsa', op: 'previsto' }), { tipo: 'cardio', id: 'c', data: '2026-12-03', titolo: 'Corsa', op: 'previsto' });
  assert.equal(normalizeAction({ tipo: 'cardio', op: 'boh' }).op, 'registrato');

  const T = '2026-12-01';
  assert.equal(actionLabel({ tipo: 'scheda', titolo: 'Petto', op: 'modificata' }, T), '✏️ Scheda modificata «Petto»');
  assert.equal(actionLabel({ tipo: 'scheda', titolo: 'Petto', op: 'archiviata' }, T), '🗄️ Scheda archiviata «Petto»');
  assert.equal(actionLabel({ tipo: 'allenamento', data: '2026-12-01', titolo: 'Petto' }, T), '🏋️ Allenamento registrato · 1 dic');
  assert.equal(actionLabel({ tipo: 'cardio', data: '2026-12-03', titolo: 'Corsa', op: 'previsto' }, T), '🏃 Cardio previsto · 3 dic «Corsa»');
  assert.equal(actionLabel({ tipo: 'cardio', data: '2025-11-28', titolo: 'Bici', op: 'registrato' }, T), '🏃 Cardio registrato · 28 nov 2025 «Bici»');
  assert.equal(actionLabel({ tipo: 'allenamento', data: '' }, T), '🏋️ Allenamento registrato');

  assert.equal(actionTarget({ tipo: 'scheda' }), 'schede');
  assert.equal(actionTarget({ tipo: 'allenamento' }), 'giorno');
  assert.equal(actionTarget({ tipo: 'cardio' }), 'giorno');
  assert.deepEqual(['proposta', 'scheda', 'allenamento', 'cardio', 'nota', 'x'].map(t => isWorkoutAction({ tipo: t })), [true, true, true, true, false, false]);
  assert.equal(isWorkoutAction(null), false);
  assert.equal(shortDs('2026-01-09', T), '9 gen');
  assert.equal(shortDs('boh', T), '');
});

// ── messaggi e cronologia ──
test('azioni v40: allenamento spostato ed eliminato', () => {
  const T = '2026-12-01';
  assert.deepEqual(normalizeAction({ tipo: 'spostamento', da: '2026-12-02', a: '2026-12-03', titolo: ' Push A ' }),
    { tipo: 'spostamento', id: '', da: '2026-12-02', a: '2026-12-03', data: '2026-12-03', titolo: 'Push A' });
  assert.equal(normalizeAction({ tipo: 'spostamento', da: 'x', a: '2026-02-30' }).data, '');
  assert.equal(actionLabel(normalizeAction({ tipo: 'spostamento', da: '2026-12-02', a: '2026-12-03', titolo: 'Push A' }), T), '↪️ Allenamento spostato · 2 dic → 3 dic «Push A»');
  assert.equal(actionLabel(normalizeAction({ tipo: 'spostamento', a: '2026-12-03' }), T), '↪️ Allenamento spostato · 3 dic');
  assert.deepEqual(normalizeAction({ tipo: 'allenamento', op: 'eliminato', data: '2026-12-02' }), { tipo: 'allenamento', id: '', data: '2026-12-02', titolo: '', op: 'eliminato' });
  assert.equal(normalizeAction({ tipo: 'allenamento', op: 'boh' }).op, 'registrato');
  assert.equal(actionLabel(normalizeAction({ tipo: 'allenamento', op: 'eliminato', data: '2026-12-02' }), T), '🗑️ Allenamento eliminato · 2 dic');
  assert.equal(actionTarget({ tipo: 'spostamento' }), 'giorno');
  assert.equal(isWorkoutAction({ tipo: 'spostamento' }), true);
});

test('normalizeMessage: ruolo, testo, azioni solo sul coach, id e data validi', () => {
  assert.deepEqual(normalizeMessage({ id: 'a', ruolo: 'coach', testo: 'ok', azioni: [{ tipo: 'proposta', id: 'p', titolo: 'X' }, { tipo: 'zzz' }], created_at: T(1) }),
    { id: 'a', ruolo: 'coach', testo: 'ok', azioni: [{ tipo: 'proposta', id: 'p', titolo: 'X' }], created_at: T(1) });
  assert.deepEqual(normalizeMessage({ id: null, ruolo: 'utente', testo: 'ciao', azioni: [{ tipo: 'proposta', id: 'p' }], created_at: 'boh' }),
    { id: null, ruolo: 'utente', testo: 'ciao', azioni: [], created_at: null });
  assert.equal(normalizeMessage({ ruolo: 'admin', testo: 'x' }), null);
  assert.equal(normalizeMessage({ ruolo: 'coach' }), null);
  assert.equal(normalizeMessage({ ruolo: 'coach', testo: 'x'.repeat(9000) }).testo.length, 8000);
});

test('sortMessages: ordine cronologico, a parità utente prima del coach', () => {
  const out = sortMessages([msg('c', 'coach', 5), msg('u', 'utente', 5), msg('z', 'coach', 1)]);
  assert.deepEqual(out.map(m => m.id), ['z', 'u', 'c']);
});

test('mergeHistory: il remoto è autorevole, restano le righe senza id e quelle in keepIds', () => {
  const cache = [msg('a', 'utente', 1), msg('b', 'coach', 2), msg(null, 'utente', 3), msg(null, 'coach', 4), msg('n1', 'utente', 9), msg('n2', 'coach', 10)];
  const remote = [msg('a', 'utente', 1), msg('b', 'coach', 2, { testo: 'remota' })];
  const out = mergeHistory(cache, remote, { keepIds: new Set(['n1', 'n2']) });
  assert.deepEqual(out.map(m => m.id), ['a', 'b', null, null, 'n1', 'n2']);
  assert.equal(out[1].testo, 'remota'); // a parità di id vince il remoto
  // senza keepIds le righe con id assenti dal remoto (cancellate altrove) spariscono
  assert.deepEqual(mergeHistory(cache, remote).map(m => m.id), ['a', 'b', null, null]);
  // chat svuotata altrove: remoto vuoto
  assert.deepEqual(mergeHistory([msg('a', 'utente', 1)], []), []);
});

test('mergeHistory: dedupe per id, righe non valide scartate, ultime max', () => {
  const remote = [msg('a', 'utente', 1), msg('a', 'utente', 1), { ruolo: 'x' }];
  assert.deepEqual(mergeHistory([], remote).map(m => m.id), ['a']);
  const many = Array.from({ length: 70 }, (_, i) => ({ id: 'm' + i, ruolo: i % 2 ? 'coach' : 'utente', testo: 't', created_at: new Date(Date.parse(T(0)) + i * 1000).toISOString() }));
  const out = mergeHistory(null, many);
  assert.equal(out.length, COACH_MSGS_MAX);
  assert.equal(out[0].id, 'm20');
  assert.equal(mergeHistory([], many, { max: 3 }).length, 3);
});

test('appendMessages: aggiunge in coda senza doppioni, ultime max', () => {
  const base = [msg('a', 'utente', 1), msg('b', 'coach', 2)];
  const out = appendMessages(base, [msg('b', 'coach', 2), msg('c', 'utente', 3), msg(null, 'coach', 4), { bad: 1 }]);
  assert.deepEqual(out.map(m => m.id), ['a', 'b', 'c', null]);
  assert.equal(appendMessages(base, [msg('c', 'utente', 3)], 2).length, 2);
});

// ── errori ──
test('coachErrorMessage: codici del server, rete, timeout', () => {
  const m = (e, o) => coachErrorMessage(e, o).msg;
  assert.match(m({ code: 'http', status: 503, detail: 'dayflow-coach-off' }), /supabase\/sql\/06-coach\.sql/);
  assert.match(m({ code: 'http', status: 429, detail: 'dayflow-rate' }), /Troppi messaggi/);
  assert.match(m({ code: 'http', status: 401, detail: 'dayflow-auth' }), /Sessione scaduta/);
  assert.equal(coachErrorMessage({ code: 'http', status: 401 }).retry, false);
  assert.match(m({ code: 'network' }, { online: false }), /Sei offline/);
  assert.match(m({ code: 'network' }), /Supabase irraggiungibile/);
  assert.match(m({ code: 'timeout' }), /non ha risposto/);
  assert.match(m({ code: 'http', status: 504, detail: 'Gemini non ha risposto in tempo' }), /in tempo/);
  assert.match(m({ code: 'http', status: 429, detail: 'Resource exhausted' }), /Gemini/);
  assert.match(m({ code: 'http', status: 400, detail: 'testo mancante' }), /testo mancante/);
  assert.match(m({ code: 'http', status: 502 }), /server \(502\)/);
  // cause specifiche, con la riga tecnica
  assert.match(m({ code: 'http', status: 200, detail: 'dayflow-fn-old' }), /non è aggiornata/);
  assert.match(m({ code: 'http', status: 429, detail: 'You exceeded your current quota, please check your plan and billing details' }), /Crediti o quota/);
  assert.match(m({ code: 'http', status: 429, detail: 'Your prepayment credits are depleted' }), /Crediti o quota/);
  assert.match(m({ code: 'http', status: 502, detail: 'API key not valid. Please pass a valid API key.' }), /chiave Gemini del server/);
  assert.match(m({ code: 'http', status: 500, detail: 'GEMINI_API_KEY mancante nei segreti' }), /GEMINI_API_KEY/);
  assert.match(m({ code: 'http', status: 502, detail: 'Gemini non raggiungibile' }), /raggiungere Gemini/);
  assert.match(m({ code: 'http', status: 404 }), /non trovata/);
  assert.equal(coachErrorMessage({ code: 'http', status: 503, detail: 'boom' }).tech, 'HTTP 503 · boom');
  assert.equal(coachErrorMessage({ code: 'network' }).tech, 'network');
  assert.match(m(null), /storto/);
  // il server che risponde "coach off" vince anche se il dispositivo si dice offline
  assert.match(m({ code: 'http', status: 503, detail: 'dayflow-coach-off' }, { online: false }), /06-coach/);
});

// ── note ──
test('normalizeNote / normalizeNotes: ambito valido, limiti, più recenti prima', () => {
  assert.deepEqual(normalizeNote({ id: 'n', ambito: 'boh', titolo: '  T  ', testo: 'x', archiviata: 1, created_at: T(1) }),
    { id: 'n', ambito: 'generale', titolo: 'T', testo: 'x', archiviata: true, created_at: T(1), updated_at: T(1) });
  assert.equal(normalizeNote({ titolo: 'senza id' }), null);
  assert.equal(normalizeNote({ id: 'n', titolo: 'x'.repeat(200), testo: 'y'.repeat(5000) }).titolo.length, COACH_NOTE_TITLE_MAX);
  const list = normalizeNotes([{ id: 'a', titolo: 'A', updated_at: T(1) }, null, { id: 'b', titolo: 'B', updated_at: T(5) }]);
  assert.deepEqual(list.map(n => n.id), ['b', 'a']);
  assert.equal(ambitoLabel('nutrizione'), 'Nutrizione');
  assert.equal(ambitoLabel('x'), 'Generale');
});

test('validateNoteDraft: titolo obbligatorio, limiti della tabella', () => {
  assert.deepEqual(validateNoteDraft({ titolo: ' Spalla ', testo: ' dolore ', ambito: 'allenamento' }),
    { ok: true, errors: [], value: { titolo: 'Spalla', testo: 'dolore', ambito: 'allenamento' } });
  assert.equal(validateNoteDraft({ titolo: '', testo: '' }).ok, false);
  assert.equal(validateNoteDraft({ titolo: 'x'.repeat(COACH_NOTE_TITLE_MAX + 1) }).ok, false);
  assert.equal(validateNoteDraft({ titolo: 'x', testo: 'y'.repeat(COACH_NOTE_TEXT_MAX + 1) }).ok, false);
  assert.equal(validateNoteDraft({ titolo: 'x', ambito: 'boh' }).value.ambito, 'generale');
});

test('coachModelValue: regex del server, vuoto = come Discover', () => {
  assert.equal(coachModelValue('gemini-2.5-flash'), 'gemini-2.5-flash');
  assert.equal(coachModelValue(' gemini-3-pro-preview '), 'gemini-3-pro-preview');
  assert.equal(coachModelValue(''), '');
  assert.equal(coachModelValue('../evil'), '');
  assert.equal(coachModelValue(null), '');
});

test('COACH_SUGGESTIONS: i tre suggerimenti dello stato vuoto', () => {
  assert.equal(COACH_SUGGESTIONS.length, 3);
});
