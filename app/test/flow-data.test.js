// Test di src/lib/flow-data.js: cronologia (cache + cloud), invio con fetch finto, errori, svuota, utente, azioni → card.
// In sequenza, con il client Supabase finto di test/setup.js (accesso come nell'app).
import { FAKE } from './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get } from 'svelte/store';
import { setLang } from '../src/i18n/index.js';
import { bootData, login, logout, todayStr, offsetDate, getS } from '../src/lib/data.js';
import {
  flow, flowInitUser, loadHistory, sendFlow, retryText, clearFlowChat, flowModel, setFlowModel, flowError, actionCard,
  newConversation, undoLive, normalizeMessage, clearFlowError, MSGS_LS, PENDING_LS, APPLIED_LS, CONV_LS,
} from '../src/lib/flow-data.js';
import { sb, SUPA_URL } from '../../js/state.js';

const wait = ms => new Promise(r => setTimeout(r, ms));
const today = todayStr();
const UID = FAKE.USER.id;
const iso = n => new Date(Date.UTC(2026, 11, 1, 10, 0, n)).toISOString();

// fetch finto: ogni test imposta reply (funzione (url, init) → risposta) e legge calls
let calls = [];
let reply = null;
globalThis.fetch = async (url, init) => {
  calls.push({ url, init, body: JSON.parse(init.body) });
  return reply(url, init);
};
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('prima dell\'accesso: nessun utente, invio rifiutato', async () => {
  await bootData();
  assert.equal(get(flow).uid, null);
  assert.deepEqual(await sendFlow('ciao'), { ok: false, reason: 'out' });
  assert.deepEqual(await sendFlow('   '), { ok: false, reason: 'empty' });
});

test('accesso: la cache dayflow_coach_msgs dell\'utente si vede subito, quella di un altro no', async () => {
  localStorage.setItem(MSGS_LS, JSON.stringify({ uid: 'altro', msgs: [{ id: 'x', ruolo: 'utente', testo: 'non mio', created_at: iso(0) }] }));
  flowInitUser('u-x'); flowInitUser(null);
  assert.equal(get(flow).msgs.length, 0);
  localStorage.setItem(MSGS_LS, JSON.stringify({ uid: UID, msgs: [
    { id: 'm1', ruolo: 'utente', testo: 'ciao', created_at: iso(1) },
    { id: 'm2', ruolo: 'coach', testo: 'ciao a te', azioni: [], created_at: iso(2) },
    { id: null, ruolo: 'utente', testo: 'non salvato', created_at: iso(3) },
  ] }));
  assert.deepEqual(await login(FAKE.USER.email, FAKE.password), { ok: true });
  const s = get(flow);
  assert.equal(s.uid, UID);
  assert.deepEqual(s.msgs.map(m => m.testo), ['ciao', 'ciao a te', 'non salvato']);
});

test('cronologia dal cloud: remoto autorevole, righe senza id della cache restano', async () => {
  // il finto non ordina: righe già dalla più recente (come order desc)
  FAKE.tables.coach_messages = [
    { id: 'm3', user_id: UID, ruolo: 'coach', testo: 'tre', azioni: [], created_at: iso(5) },
    { id: 'm1', user_id: UID, ruolo: 'utente', testo: 'ciao', azioni: [], created_at: iso(1) },
    { id: 'zz', user_id: 'altro', ruolo: 'utente', testo: 'di un altro', azioni: [], created_at: iso(4) },
  ];
  assert.equal(await loadHistory(true), true);
  // m2 è sparita dal remoto (cancellata altrove) → via; la riga senza id resta
  assert.deepEqual(get(flow).msgs.map(m => m.testo), ['ciao', 'non salvato', 'tre']);
  const cache = JSON.parse(localStorage.getItem(MSGS_LS));
  assert.equal(cache.uid, UID);
  assert.equal(cache.msgs.length, 3);
  // non forzata entro 5 s: niente lettura
  assert.equal(await loadHistory(false), false);
});

test('invio riuscito: header e corpo come feedFnFetch, messaggi del server, cache, ricarica allenamenti', async () => {
  calls = [];
  setFlowModel('gemini-2.5-pro');
  reply = () => json(200, {
    testo: 'Fatto.', model: 'gemini-2.5-pro',
    azioni: [{ tipo: 'proposta', id: 'p1', titolo: 'Push' }],
    messaggi: [
      { id: 's1', ruolo: 'utente', testo: 'Fammi una scheda', azioni: [], created_at: iso(10) },
      { id: 's2', ruolo: 'coach', testo: 'Fatto.', azioni: [{ tipo: 'proposta', id: 'p1', titolo: 'Push' }], created_at: iso(11) },
    ],
  });
  FAKE.log.length = 0;
  const p = sendFlow('Fammi una scheda');   // bolla ottimistica subito, prima di qualunque await
  assert.equal(get(flow).sending, true);
  assert.deepEqual(get(flow).pending, { testo: 'Fammi una scheda' });
  assert.deepEqual(await p, { ok: true });
  assert.equal(calls.length, 1);
  const c = calls[0];
  assert.equal(c.url, SUPA_URL + '/functions/v1/flow');
  assert.equal(c.init.method, 'POST');
  assert.equal(c.init.headers.Authorization, 'Bearer fake');
  assert.ok(c.init.headers.apikey);
  assert.equal(c.body.mode, undefined);
  assert.equal(c.body.text, 'Fammi una scheda');
  assert.equal(c.body.model, 'gemini-2.5-pro');
  assert.equal(c.body.lang, 'it');
  assert.equal(c.body.oggi, today);
  assert.ok(Array.isArray(c.body.contesto.giorni));
  assert.equal(localStorage.getItem(PENDING_LS), null);
  const s = get(flow);
  assert.equal(s.sending, false);
  assert.equal(s.pending, null);
  assert.deepEqual(s.msgs.slice(-2).map(m => m.id), ['s1', 's2']);
  assert.equal(s.msgs.at(-1).azioni[0].tipo, 'proposta');
  assert.ok(JSON.parse(localStorage.getItem(MSGS_LS)).msgs.some(m => m.id === 's2'));
  // azione su allenamenti → wkLoadAll(true): lettura delle tabelle
  await wait(30);
  assert.ok(FAKE.log.some(l => l.table === 'workout_plans' && l.op === 'select'));
  // le righe arrivate dall'invio sopravvivono a una lettura partita prima (keepIds)
  FAKE.tables.coach_messages = [];
  assert.equal(await loadHistory(true), true);
  setFlowModel('');
});

test('risposta senza messaggi: righe ricostruite senza id', async () => {
  reply = () => json(200, { testo: 'Ok', azioni: [] });
  const n = get(flow).msgs.length;
  assert.deepEqual(await sendFlow('altro'), { ok: true });
  const last = get(flow).msgs.slice(-2);
  assert.equal(get(flow).msgs.length, n + 2);
  assert.deepEqual(last.map(m => [m.id, m.ruolo, m.testo]), [[null, 'utente', 'altro'], [null, 'coach', 'Ok']]);
});

test('errori: SQL mancante (503), funzione vecchia, timeout, offline; Riprova', async () => {
  reply = () => json(503, { error: 'dayflow-coach-off' });
  assert.equal((await sendFlow('uno')).reason, 'error');
  let s = get(flow);
  assert.equal(s.off, true);
  assert.equal(s.error.key, 'flow.err.off');
  assert.equal(s.error.text, 'uno');
  assert.equal(s.pending, null);
  assert.equal(s.sending, false);
  assert.equal(retryText(''), 'uno');
  assert.equal(retryText(' scritto '), 'scritto');

  reply = () => json(200, { inserted: 3 });
  await sendFlow('due');
  s = get(flow);
  assert.equal(s.error.key, null);
  assert.match(s.error.msg, /non è aggiornata/);
  assert.equal(s.error.retry, false);

  reply = (url, init) => new Promise((res, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted'))));
  await sendFlow('tre', { timeoutMs: 20 });
  assert.equal(get(flow).error.key, 'flow.err.timeout');

  navigator.onLine = false;
  calls = [];
  await sendFlow('quattro');
  navigator.onLine = true;
  assert.equal(calls.length, 0);
  assert.equal(get(flow).error.key, 'flow.err.offline');

  // un invio riuscito toglie l'errore e l'avviso SQL
  reply = () => json(200, { testo: 'ok', azioni: [] });
  await sendFlow('cinque');
  assert.equal(get(flow).error, null);
  assert.equal(get(flow).off, false);
});

test('flowError: chiavi i18n per i casi comuni, testo della vecchia app per la configurazione', () => {
  assert.equal(flowError({ code: 'http', status: 429, detail: 'dayflow-rate' }).key, 'flow.err.rate');
  assert.equal(flowError({ code: 'http', status: 429, detail: 'dayflow-cap' }).key, 'flow.err.cap');
  assert.equal(flowError({ code: 'http', status: 401, detail: 'dayflow-auth' }).key, 'flow.err.auth');
  assert.equal(flowError({ code: 'network' }).key, 'flow.err.network');
  assert.equal(flowError({ code: 'http', status: 429, detail: '' }).key, 'flow.err.busy');
  assert.deepEqual(flowError({ code: 'http', status: 502, detail: '' }).params, { status: '502' });
  assert.equal(flowError({}).key, 'flow.err.generic');
  const k = flowError({ code: 'http', status: 500, detail: 'GEMINI_API_KEY mancante' });
  assert.equal(k.key, null);
  assert.match(k.msg, /GEMINI_API_KEY/);
});

test('troppo lungo: niente invio', async () => {
  calls = [];
  const r = await sendFlow('x'.repeat(2001));
  assert.equal(r.reason, 'tooLong');
  assert.equal(calls.length, 0);
});

test('modello: dayflow_coach_model, altrimenti quello di Discover, altrimenti nessuno', () => {
  assert.equal(flowModel(), '');
  localStorage.setItem('dayflow_gemini_model', 'gemini-2.5-flash');
  assert.equal(flowModel(), 'gemini-2.5-flash');
  assert.equal(setFlowModel('gemini-3-pro'), 'gemini-3-pro');
  assert.equal(flowModel(), 'gemini-3-pro');
  assert.equal(setFlowModel('nome non valido!'), '');
  assert.equal(localStorage.getItem('dayflow_coach_model'), null);
  localStorage.removeItem('dayflow_gemini_model');
});

test('svuota: delete filtrato per user_id, cronologia e cache vuote', async () => {
  const seen = [];
  const from = sb.from;
  sb.from = table => {
    const q = from(table);
    const del = q.delete;
    q.delete = () => { seen.push({ table, op: 'delete' }); del(); return q; };
    const eq = q.eq;
    q.eq = (k, v) => { seen.push({ eq: [k, v] }); return eq(k, v); };
    return q;
  };
  try {
    assert.deepEqual(await clearFlowChat(), { ok: true });
  } finally { sb.from = from; }
  assert.deepEqual(seen, [{ table: 'coach_messages', op: 'delete' }, { eq: ['user_id', UID] }]);
  assert.equal(get(flow).msgs.length, 0);
  assert.deepEqual(JSON.parse(localStorage.getItem(MSGS_LS)).msgs, []);
});

test('uscita durante un invio: risposta scartata, stato e cache a zero', async () => {
  let release;
  reply = () => new Promise(res => { release = () => res(json(200, { testo: 'tardi', azioni: [] })); });
  const p = sendFlow('lento');
  await wait(20);
  assert.equal(get(flow).sending, true);
  await logout();
  const s = get(flow);
  assert.equal(s.uid, null);
  assert.equal(s.sending, false);
  if (release) release();
  const r = await p;
  assert.equal(r.ok, false);
  assert.equal(get(flow).msgs.length, 0);
  assert.equal(localStorage.getItem(MSGS_LS), null);
});

test('azioni → card: tipo, date, link (contratto con Allenamento), modulo spento senza link', () => {
  const on = { allenamenti: true }, off = { allenamenti: false };
  const d2 = offsetDate(today, 2);
  let c = actionCard({ tipo: 'spostamento', id: '', da: today, a: d2, data: d2, titolo: 'Push A' }, today, on);
  assert.equal(c.kind, 'move');
  assert.equal(c.from, today);
  assert.equal(c.to, d2);
  assert.equal(c.href, '#/allenamento?d=' + d2);
  c = actionCard({ tipo: 'allenamento', id: 'x', data: '', titolo: '', op: 'registrato' }, today, on);
  assert.equal(c.kind, 'date');
  assert.equal(c.ds, today);
  assert.equal(c.title, '');
  assert.equal(c.titleKey, 'flow.card.tAllenamento');
  assert.equal(actionCard({ tipo: 'allenamento', op: 'eliminato', data: today }, today, on).kicker, 'flow.card.kAllenamentoDel');
  assert.equal(actionCard({ tipo: 'cardio', op: 'previsto', data: d2, titolo: 'Corsa' }, today, on).foot, 'flow.card.fCardioPrev');
  c = actionCard({ tipo: 'proposta', id: 'p', titolo: 'Gambe' }, today, on);
  assert.equal(c.kind, 'plan');
  assert.equal(c.href, '#/allenamento?vista=schede');
  assert.equal(actionCard({ tipo: 'scheda', op: 'archiviata', titolo: 'A' }, today, on).kicker, 'flow.card.kSchedaArch');
  c = actionCard({ tipo: 'nota', op: 'aggiornata', titolo: 'Spalla' }, today, off);
  assert.equal(c.kicker, 'flow.card.kNota.aggiornata');
  assert.equal(c.href, '#/impostazioni');
  assert.equal(actionCard({ tipo: 'proposta', titolo: 'X' }, today, off).href, null);
  assert.equal(actionCard({ tipo: 'cardio', data: today }, today, off).href, null);
  assert.equal(actionCard({ tipo: 'sconosciuto' }, today, on), null);
});

test('azioni sulle giornate → card: compito, abitudine (link a Oggi), spostamento chiesto al client', () => {
  const on = { allenamenti: true }, off = { allenamenti: false };
  const d2 = offsetDate(today, 2);
  let c = actionCard({ tipo: 'compito', id: 'c1', data: d2, testo: 'Fattura' }, today, off);
  assert.equal(c.kind, 'task');
  assert.equal(c.title, 'Fattura');
  assert.equal(c.ds, d2);
  assert.equal(c.kicker, 'flow.card.kCompito');
  assert.equal(c.foot, 'flow.card.fCompito');
  assert.equal(c.href, '#/oggi');
  c = actionCard({ tipo: 'abitudine', id: 'h1', data: today, abitudine_id: 'x', nome: 'Lettura', stato: 'saltata' }, today, off);
  assert.equal(c.kind, 'habit');
  assert.equal(c.title, 'Lettura');
  assert.equal(c.kicker, 'flow.card.kAbitudineSaltata');
  assert.equal(c.href, '#/oggi');
  assert.equal(actionCard({ tipo: 'abitudine', id: 'h2', data: today, nome: 'Corsa', stato: 'fatta' }, today, off).kicker, 'flow.card.kAbitudine');
  c = actionCard({ tipo: 'allenamento_sposta', id: 'm1', da: today, a: d2, titolo: 'Push A' }, today, on);
  assert.equal(c.kind, 'move');
  assert.equal(c.to, d2);
  assert.equal(c.href, '#/allenamento?d=' + d2);
  assert.equal(actionCard({ tipo: 'allenamento_sposta', id: 'm1', da: today, a: d2, titolo: 'Push A' }, today, off).href, null);
});

// ── Flow sulle giornate: mode 'flow', conversazioni, azioni applicate, recupero ──
const compiti = ds => ((getS().days[ds] || {}).attivitaDelGiorno || { compiti: [] }).compiti.filter(x => x.trim());
const nowIso = (ms = 0) => new Date(Date.now() + ms).toISOString();

test('sends mode flow with context and conversation', async () => {
  assert.deepEqual(await login(FAKE.USER.email, FAKE.password), { ok: true });
  globalThis.__noConv = false;
  assert.deepEqual(await newConversation(), { ok: true });
  const conv = get(flow).conv;
  assert.match(conv, /^[0-9a-f-]{36}$/);
  assert.deepEqual(JSON.parse(localStorage.getItem(CONV_LS)), { uid: UID, id: conv });
  calls = [];
  reply = () => json(200, { testo: 'Ok', azioni: [] });
  assert.deepEqual(await sendFlow('ciao'), { ok: true });
  const b = calls[0].body;
  assert.equal(b.mode, undefined);
  assert.equal(b.conversazione, conv);
  assert.ok(Array.isArray(b.contesto.giorni));
  assert.equal(b.contesto.oggi, today);
});

test('sends the UI language chosen in Impostazioni', async () => {
  assert.deepEqual(await login(FAKE.USER.email, FAKE.password), { ok: true });
  reply = () => json(200, { testo: 'Ok', azioni: [] });
  try {
    assert.equal(setLang('en'), 'en');
    calls = [];
    assert.deepEqual(await sendFlow('hi'), { ok: true });
    assert.equal(calls[0].body.lang, 'en');
  } finally { setLang('it'); }
});

test('sends a voice note as audio instead of text and shows the transcription', async () => {
  assert.deepEqual(await login(FAKE.USER.email, FAKE.password), { ok: true });
  const audio = { mime: 'audio/mp4', data: 'AAAA', ms: 4200 };
  // risposta senza messaggi (salvataggio fallito sul server): righe ricostruite con la trascrizione
  reply = () => json(200, { testo: 'Fatto', azioni: [], trascrizione: 'chiama la banca' });
  calls = [];
  const p = sendFlow('', { audio });
  assert.equal(get(flow).pending.vocale, 4200);
  assert.deepEqual(await p, { ok: true });
  assert.deepEqual(calls[0].body.audio, audio);
  assert.equal('text' in calls[0].body, false);
  const u = get(flow).msgs.at(-2);
  assert.equal(u.ruolo, 'utente');
  assert.equal(u.testo, 'chiama la banca');
  assert.equal(u.vocale, 4200);
  // riga salvata dal server: il vocale è segnato nelle azioni del messaggio utente
  assert.equal(normalizeMessage({ id: 'v1', ruolo: 'utente', testo: 'ciao', azioni: [{ tipo: 'vocale', ms: 3000 }], created_at: nowIso() }).vocale, 3000);
  assert.equal(normalizeMessage({ id: 'v2', ruolo: 'utente', testo: 'ciao', azioni: [], created_at: nowIso() }).vocale, undefined);
  // un errore tiene l'audio per "Riprova"
  reply = () => json(500, { error: { message: 'boom' } });
  assert.equal((await sendFlow('', { audio })).reason, 'error');
  assert.deepEqual(get(flow).error.audio, audio);
  clearFlowError();
});

test('applies live immediate actions once', async () => {
  const act = { tipo: 'compito', id: 'c1', data: today, testo: 'Banca' };
  reply = () => json(200, { testo: 'Aggiunto', azioni: [act], messaggi: [
    { id: 'f1', ruolo: 'utente', testo: 'ricordami la banca', azioni: [], created_at: nowIso() },
    { id: 'f2', ruolo: 'coach', testo: 'Aggiunto', azioni: [act], created_at: nowIso(1) },
  ] });
  assert.deepEqual(await sendFlow('ricordami la banca'), { ok: true });
  assert.deepEqual(compiti(today), ['Banca']);
  assert.ok(JSON.parse(localStorage.getItem(APPLIED_LS)).ids.includes('c1'));
  assert.equal(get(flow).live.c1.result.ok, true);
  assert.equal(get(flow).msgs.at(-1).azioni[0].tipo, 'compito');
  // la stessa risposta riletta dal cloud non riapplica
  FAKE.tables.coach_messages = [
    { id: 'f2', user_id: UID, conversazione: get(flow).conv, ruolo: 'coach', testo: 'Aggiunto', azioni: [act], created_at: nowIso(1) },
    { id: 'f1', user_id: UID, conversazione: get(flow).conv, ruolo: 'utente', testo: 'ricordami la banca', azioni: [], created_at: nowIso() },
  ];
  await loadHistory(true);
  assert.deepEqual(compiti(today), ['Banca']);
  assert.equal(undoLive('c1'), 'done');
  assert.deepEqual(compiti(today), []);
  assert.equal(undoLive('c1'), 'gone');
});

test('recovers pending actions once', async () => {
  const conv = get(flow).conv;
  const act = { tipo: 'compito', id: 'c2', data: today, testo: 'Lavatrice' };
  localStorage.setItem(PENDING_LS, JSON.stringify({ uid: UID, conv, text: 'Ricordami la lavatrice', at: Date.now() - 1000 }));
  FAKE.tables.coach_messages = [
    { id: 'r2', user_id: UID, conversazione: conv, ruolo: 'coach', testo: 'Fatto', azioni: [act], created_at: nowIso(1) },
    { id: 'r1', user_id: UID, conversazione: conv, ruolo: 'utente', testo: 'Ricordami la lavatrice', azioni: [], created_at: nowIso() },
  ];
  await loadHistory(true);
  assert.deepEqual(compiti(today), ['Lavatrice']);
  assert.equal(localStorage.getItem(PENDING_LS), null);
  localStorage.setItem(PENDING_LS, JSON.stringify({ uid: UID, conv, text: 'Ricordami la lavatrice', at: Date.now() - 1000 }));
  await loadHistory(true);
  assert.deepEqual(compiti(today), ['Lavatrice']);
});

test('recovered reply clears the network error of that send', async () => {
  const conv = get(flow).conv;
  reply = () => { throw new Error('offline'); };
  const r = await sendFlow('Ricordami il pane');
  assert.equal(r.ok, false);
  assert.equal(get(flow).error.text, 'Ricordami il pane');
  const act = { tipo: 'compito', id: 'c4', data: today, testo: 'Pane' };
  FAKE.tables.coach_messages = [
    { id: 'p2', user_id: UID, conversazione: conv, ruolo: 'coach', testo: 'Fatto', azioni: [act], created_at: nowIso(1) },
    { id: 'p1', user_id: UID, conversazione: conv, ruolo: 'utente', testo: 'Ricordami il pane', azioni: [], created_at: nowIso() },
  ];
  await loadHistory(true);
  assert.ok(compiti(today).includes('Pane'));
  assert.equal(get(flow).error, null);
});

test('pending recovered with device clock 5 min ahead', async () => {
  const conv = get(flow).conv;
  const act = { tipo: 'compito', id: 'c5', data: today, testo: 'Latte' };
  localStorage.setItem(PENDING_LS, JSON.stringify({ uid: UID, conv, text: 'Ricordami il latte', at: Date.now() + 5 * 60000 }));
  FAKE.tables.coach_messages = [
    { id: 'l2', user_id: UID, conversazione: conv, ruolo: 'coach', testo: 'Fatto', azioni: [act], created_at: nowIso(1) },
    { id: 'l1', user_id: UID, conversazione: conv, ruolo: 'utente', testo: 'Ricordami il latte', azioni: [], created_at: nowIso() },
  ];
  await loadHistory(true);
  assert.ok(compiti(today).includes('Latte'));
});

test('stale pending is dropped', async () => {
  const conv = get(flow).conv;
  const act = { tipo: 'compito', id: 'c3', data: today, testo: 'Vecchio' };
  localStorage.setItem(PENDING_LS, JSON.stringify({ uid: UID, conv, text: 'vecchio', at: Date.now() - 25 * 3600000 }));
  FAKE.tables.coach_messages = [
    { id: 'v2', user_id: UID, conversazione: conv, ruolo: 'coach', testo: 'ok', azioni: [act], created_at: nowIso(1) },
    { id: 'v1', user_id: UID, conversazione: conv, ruolo: 'utente', testo: 'vecchio', azioni: [], created_at: nowIso() },
  ];
  await loadHistory(true);
  assert.ok(!compiti(today).includes('Vecchio'));
  assert.equal(localStorage.getItem(PENDING_LS), null);
});

test('new conversation keeps old messages', async () => {
  const before = FAKE.tables.coach_messages.length;
  const old = get(flow).conv;
  FAKE.log.length = 0;
  assert.deepEqual(await newConversation(), { ok: true });
  assert.notEqual(get(flow).conv, old);
  assert.equal(get(flow).msgs.length, 0);
  assert.equal(FAKE.tables.coach_messages.length, before);
  assert.ok(!FAKE.log.some(l => l.op === 'delete'));
});

test('new conversation without column', async () => {
  globalThis.__noConv = true;
  try {
    FAKE.log.length = 0;
    const conv = get(flow).conv;
    assert.deepEqual(await newConversation(), { ok: false, error: 'off' });
    assert.equal(get(flow).inline.key, 'flow.convOff');
    assert.equal(get(flow).convOff, true);
    assert.equal(get(flow).conv, conv);
    assert.ok(!FAKE.log.some(l => l.op === 'delete'));
    // l'invio funziona lo stesso, senza conversazione
    calls = [];
    reply = () => json(200, { testo: 'Ok', azioni: [] });
    assert.deepEqual(await sendFlow('senza colonna'), { ok: true });
    assert.equal('conversazione' in calls[0].body, false);
    assert.equal(await loadHistory(true), true);
  } finally { globalThis.__noConv = false; }
});

test('history of the old conversation', async () => {
  localStorage.removeItem(CONV_LS);
  flowInitUser(null); flowInitUser(UID);
  assert.equal(get(flow).conv, null);
  FAKE.log.length = 0;
  await loadHistory(true);
  const sel = FAKE.log.find(l => l.table === 'coach_messages' && l.op === 'select');
  assert.deepEqual(sel.where.find(w => w[1] === 'conversazione'), ['is', 'conversazione', null]);
});
