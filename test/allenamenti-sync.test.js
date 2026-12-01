// Cache locale degli Allenamenti (js/allenamenti-sync.js): legata all'utente come la coda di sync,
// usata subito da calcPct (hook workoutPct) e dall'apertura automatica; svuotata al logout.
import './setup.js';
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { todayStr, offsetDate } from '../js/utils.js';
import { sb, setCurUser } from '../js/state.js';
import {
  WK, wkInitUser, wkLogoutData, wkPctFor, wkTodayActive, wkProposals, wkPending,
  setWkSyncHooks, wkLoadAll, wkFlushAll, wkAcceptProposal, wkAddCardio, wkUpdateCardio
} from '../js/allenamenti-sync.js';

const TODAY = todayStr();
const iso = ms => new Date(ms).toISOString();
const plan = (id, stato, giorni = [1, 2, 3, 4, 5, 6, 7]) => ({
  id, nome: 'Scheda ' + id, giorni, stato, fonte: stato === 'proposta' ? 'coach' : 'app', nota_coach: null,
  esercizi: [{ id: 'e1', nome: 'Panca', gruppo: null, recupero: 90, nota: '', serie: [{ reps: 10, kg: 50 }] }]
});
const inCorso = ds => ({
  data: ds, scheda_id: null, scheda_nome: 'Petto', inizio: iso(Date.now() - 20 * 60000), fine: null, riposo: false, nota: '',
  esercizi: [{ id: 'e1', nome: 'Panca', serie: [{ reps: 10, kg: 50, fatto: true, ts: iso(Date.now() - 5 * 60000) }] }]
});

beforeEach(() => { wkLogoutData(); localStorage.clear(); });
const sbFrom = sb.from;
afterEach(() => { sb.from = sbFrom; delete sb.rpc; setCurUser(null); setWkSyncHooks({}); });

// Supabase finto per le tre tabelle: le SELECT restano in volo finché il test non chiama release(rows)
// (rows letti in quel momento); upsert/delete rispondono subito con successo.
function fakeDb() {
  const gates = [];
  const rows = { workout_plans: [], workout_sessions: [], cardio_logs: [] };
  sb.from = table => {
    const st = { op: 'select' };
    const run = () => (st.op === 'select'
      ? new Promise(res => gates.push(() => res({ data: rows[table], error: null })))
      : Promise.resolve({ data: st.op === 'upsert' ? { updated_at: new Date().toISOString() } : null, error: null }));
    const q = {
      select: () => q, eq: () => q, order: () => q,
      upsert: () => { st.op = 'upsert'; return q; },
      delete: () => { st.op = 'delete'; return q; },
      maybeSingle: () => run(),
      then: (res, rej) => run().then(res, rej)
    };
    return q;
  };
  return { release(r) { Object.assign(rows, r); gates.splice(0).forEach(g => g()); } };
}

test('wkInitUser: legge le cache dell\'utente e ignora quelle di un altro', () => {
  localStorage.setItem('dayflow_wk_sessions', JSON.stringify({ uid: 'u1', sessions: { [TODAY]: inCorso(TODAY) }, dirty: [TODAY] }));
  localStorage.setItem('dayflow_wk_plans', JSON.stringify({ uid: 'u1', plans: [plan('a', 'attiva'), plan('b', 'proposta')], dirty: [], deleted: [] }));
  wkInitUser('u2');
  assert.equal(wkTodayActive(), false);
  assert.equal(WK.plans.length, 0);
  wkInitUser('u1');
  assert.equal(wkTodayActive(), true);
  assert.equal(wkProposals().length, 1);
  assert.equal(wkPending(), 1); // la sessione era ancora da salvare: resta in coda
});

test('wkPctFor: voce allenamento dalla cache (in corso 1/0, nessuna scheda 0/0, senza utente null)', () => {
  assert.equal(wkPctFor(TODAY), null);
  localStorage.setItem('dayflow_wk_sessions', JSON.stringify({ uid: 'u1', sessions: { [TODAY]: inCorso(TODAY) }, dirty: [] }));
  wkInitUser('u1');
  assert.deepEqual(wkPctFor(TODAY), { total: 1, done: 0 });
  assert.deepEqual(wkPctFor(offsetDate(TODAY, 1)), { total: 0, done: 0 }); // nessuna scheda attiva
});

test('wkPctFor: scheda attiva per domani → voce da fare; proposta e archiviata non contano', () => {
  const tomorrow = offsetDate(TODAY, 1);
  localStorage.setItem('dayflow_wk_plans', JSON.stringify({ uid: 'u1', plans: [plan('p', 'proposta'), plan('x', 'archiviata')], dirty: [], deleted: [] }));
  wkInitUser('u1');
  assert.deepEqual(wkPctFor(tomorrow), { total: 0, done: 0 });
  wkLogoutData();
  localStorage.setItem('dayflow_wk_plans', JSON.stringify({ uid: 'u1', plans: [plan('a', 'attiva')], dirty: [], deleted: [] }));
  wkInitUser('u1');
  assert.deepEqual(wkPctFor(tomorrow), { total: 1, done: 0 });
});

test('wkLogoutData: svuota memoria e cache (compreso il recupero in corso)', () => {
  localStorage.setItem('dayflow_wk_sessions', JSON.stringify({ uid: 'u1', sessions: { [TODAY]: inCorso(TODAY) }, dirty: [TODAY] }));
  localStorage.setItem('dayflow_wk_rest', JSON.stringify({ endsAt: Date.now() + 60000 }));
  localStorage.setItem('dayflow_wk_sound', '0'); // preferenza del dispositivo: resta
  wkInitUser('u1');
  wkLogoutData();
  assert.equal(WK.uid, null);
  assert.equal(wkTodayActive(), false);
  assert.equal(wkPending(), 0);
  for (const k of ['dayflow_wk_sessions', 'dayflow_wk_plans', 'dayflow_wk_cardio', 'dayflow_wk_rest']) assert.equal(localStorage.getItem(k), null, k);
  assert.equal(localStorage.getItem('dayflow_wk_sound'), '0');
});

test('wkLogoutData(true) (uscita non chiesta): memoria a zero, cache dei dati conservate, recupero cancellato', () => {
  localStorage.setItem('dayflow_wk_sessions', JSON.stringify({ uid: 'u1', sessions: { [TODAY]: inCorso(TODAY) }, dirty: [TODAY] }));
  localStorage.setItem('dayflow_wk_rest', JSON.stringify({ endsAt: Date.now() + 60000 }));
  wkInitUser('u1');
  wkLogoutData(true);
  assert.equal(WK.uid, null);
  assert.equal(wkPending(), 0);
  assert.equal(localStorage.getItem('dayflow_wk_rest'), null);
  wkInitUser('u1'); // stesso utente di nuovo: la sessione non ancora salvata è ancora in coda
  assert.equal(wkTodayActive(), true);
  assert.equal(wkPending(), 1);
});

test('wkInitUser: onUserReset solo passando da un utente a un altro (non al primo avvio, non dopo il logout)', () => {
  let n = 0;
  setWkSyncHooks({ onUserReset: () => { n++; } });
  wkInitUser('u1'); assert.equal(n, 0);
  wkInitUser('u1'); assert.equal(n, 0);
  wkInitUser('u2'); assert.equal(n, 1);
  wkLogoutData(); wkInitUser('u1'); assert.equal(n, 1);
});

test('race: sessione caricata mentre una SELECT partita prima è in volo → la riga locale non sparisce', async () => {
  localStorage.setItem('dayflow_wk_sessions', JSON.stringify({ uid: 'u1', sessions: { [TODAY]: inCorso(TODAY) }, dirty: [TODAY] }));
  wkInitUser('u1'); setCurUser({ id: 'u1' });
  const db = fakeDb();
  const load = wkLoadAll(true);           // SELECT in volo, senza la riga di oggi
  assert.equal(await wkFlushAll(), true); // upload riuscito: la riga non è più dirty
  db.release({ workout_sessions: [] });
  await load;
  assert.equal(wkTodayActive(), true);
  assert.ok(WK.sessions[TODAY]);
});

test('race: cardio cancellato mentre una SELECT partita prima è in volo → non ricompare', async () => {
  const row = { id: 'c1', data: TODAY, tipo: 'Corsa', min: 30, km: 5, kcal: null, nota: '', fonte: 'app', created_at: null };
  localStorage.setItem('dayflow_wk_cardio', JSON.stringify({ uid: 'u1', items: [], add: [], del: ['c1'] }));
  wkInitUser('u1'); setCurUser({ id: 'u1' });
  const db = fakeDb();
  const load = wkLoadAll(true);
  assert.equal(await wkFlushAll(), true);
  db.release({ cardio_logs: [row] }); // la SELECT ha letto la riga prima della delete
  await load;
  assert.equal(WK.cardio.length, 0);
});

test('race: scheda salvata mentre una SELECT partita prima è in volo → resta la versione locale', async () => {
  const a = Object.assign(plan('a', 'attiva'), { nome: 'Nuovo nome' });
  localStorage.setItem('dayflow_wk_plans', JSON.stringify({ uid: 'u1', plans: [a], dirty: ['a'], deleted: [] }));
  wkInitUser('u1'); setCurUser({ id: 'u1' });
  const db = fakeDb();
  const load = wkLoadAll(true);
  assert.equal(await wkFlushAll(), true);
  db.release({ workout_plans: [plan('a', 'attiva')] }); // versione vecchia sul server
  await load;
  assert.equal(WK.plans.find(p => p.id === 'a').nome, 'Nuovo nome');
});

test('race: Accetta con una SELECT partita prima in volo → la scheda archiviata dal server resta archiviata', async () => {
  localStorage.setItem('dayflow_wk_plans', JSON.stringify({ uid: 'u1', plans: [plan('a', 'attiva', [1]), plan('p', 'proposta', [1])], dirty: [], deleted: [] }));
  wkInitUser('u1'); setCurUser({ id: 'u1' });
  const db = fakeDb();
  sb.rpc = async (name, args) => ({ data: [Object.assign(plan(args.p_id, 'attiva', [1]))], error: null });
  const load = wkLoadAll(true);
  assert.deepEqual(await wkAcceptProposal('p'), { ok: true }); // il suo wkLoadAll si aggancia a quello in volo
  db.release({ workout_plans: [plan('a', 'attiva', [1]), plan('p', 'proposta', [1])] }); // stato di prima della rpc
  await load;
  assert.equal(WK.plans.find(p => p.id === 'a').stato, 'archiviata');
  assert.equal(WK.plans.find(p => p.id === 'p').stato, 'attiva');
});

// ── Cardio previsto (v39) ──
// Supabase finto che registra gli upsert di cardio_logs; noStato = server senza la colonna stato (sql/07 non eseguito)
function cardioDb({ noStato = false } = {}) {
  const ups = [];
  sb.from = () => {
    const st = { op: 'select', payload: null };
    const run = async () => {
      if (st.op !== 'upsert') return { data: [], error: null };
      ups.push(st.payload);
      if (noStato && 'stato' in st.payload) return { data: null, error: { code: 'PGRST204', message: "Could not find the 'stato' column of 'cardio_logs' in the schema cache" } };
      return { data: null, error: null };
    };
    const q = {
      select: () => q, eq: () => q, order: () => q,
      upsert: p => { st.op = 'upsert'; st.payload = p; return q; },
      delete: () => { st.op = 'delete'; return q; },
      maybeSingle: () => run(),
      then: (res, rej) => run().then(res, rej)
    };
    return q;
  };
  return ups;
}

test('cardio previsto: wkUpdateCardio rende fatta la STESSA riga (upsert su id, stato incluso)', async () => {
  wkInitUser('u1'); setCurUser({ id: 'u1' });
  const ups = cardioDb();
  const c = wkAddCardio({ data: TODAY, tipo: 'Corsa', km: 5, min: null, kcal: null, nota: '', stato: 'previsto' });
  assert.equal(await wkFlushAll(), true);
  assert.equal(ups[0].stato, 'previsto');
  wkUpdateCardio(c.id, { tipo: 'Corsa', km: 5.2, min: 31, kcal: 300, nota: '', stato: 'fatto' });
  assert.equal(await wkFlushAll(), true);
  assert.equal(ups.length, 2);
  assert.equal(ups[1].id, c.id);
  assert.equal(ups[1].stato, 'fatto');
  assert.equal(ups[1].km, 5.2);
  assert.equal(WK.cardio.length, 1);
  assert.equal(wkUpdateCardio('nessuno', { stato: 'fatto' }), null);
  // la cache conserva lo stato
  assert.equal(JSON.parse(localStorage.getItem('dayflow_wk_cardio')).items[0].stato, 'fatto');
});

test('cardio senza colonna stato sul server: i fatti partono senza stato, i previsti restano in locale', async () => {
  wkInitUser('u1'); setCurUser({ id: 'u1' });
  const ups = cardioDb({ noStato: true });
  wkAddCardio({ data: TODAY, tipo: 'Corsa', km: 5, stato: 'fatto' });
  assert.equal(await wkFlushAll(), true);
  assert.equal(WK.noStato, true);
  assert.deepEqual(ups.map(p => 'stato' in p), [true, false]); // primo tentativo con stato, poi senza
  const prev = wkAddCardio({ data: offsetDate(TODAY, 2), tipo: 'Bici', stato: 'previsto' });
  assert.equal(await wkFlushAll(), false); // resta da salvare
  assert.equal(ups.length, 2);             // nessun nuovo upsert
  assert.equal(wkPending(), 1);
  assert.equal(WK.sync.status === 'err', false);
  wkUpdateCardio(prev.id, { stato: 'fatto' }); // segnato fatto: ora parte (senza stato)
  assert.equal(await wkFlushAll(), true);
  assert.equal(ups.length, 3);
  assert.equal('stato' in ups[2], false);
});
