// Test di src/lib/data.js: azioni sui giorni, sync, accesso e uscita con un client Supabase finto (test/setup.js).
// I test sono in sequenza e condividono la sessione (come l'app: avvio → accesso → modifiche → sync → uscita).
import { FAKE } from './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get } from 'svelte/store';
import {
  dataVersion, selectedDate, session, syncState, bootData, login, signup, resetPassword, logout, logoutWarnings,
  getS, dayView, calcPct, todayStr, offsetDate, toggleHabit, toggleHabitSkip, setTaskText, toggleTask, toggleImpegno,
  saveEvento, deleteEvento, setSelectedDate, syncNow, authErrorKey, recovery, setNewPassword, endRecovery, deleteAccount,
} from '../src/lib/data.js';
import { pendingSync } from '../../js/sync.js';
import { curUser, SK } from '../../js/state.js';

const today = todayStr();
const wait = ms => new Promise(r => setTimeout(r, ms));
const ver = () => get(dataVersion);

FAKE.tables.profiles.push({
  id: FAKE.USER.id,
  habits: [
    { id: 'h1', nome: 'Acqua', frequenza: 'giornaliera', targetSettimanale: 7, ordine: 0, attiva: true },
    { id: 'h2', nome: 'Palestra', frequenza: 'settimanale', targetSettimanale: 3, ordine: 1, attiva: true },
  ],
  impegni_ricorrenti: [{ id: 'i1', titolo: 'Farmaco', ora: '08:00', giorniSettimana: [1, 2, 3, 4, 5, 6, 7], ordine: 0, attivo: true }],
});

test('avvio senza sessione → schermata di accesso', async () => {
  await bootData();
  assert.equal(get(session).status, 'out');
});

test('accesso: errori come chiavi i18n', async () => {
  assert.deepEqual(await login('', ''), { ok: false, error: 'auth.errEmpty' });
  const r = await login(FAKE.USER.email, 'sbagliata');
  assert.equal(r.ok, false);
  assert.equal(r.error, 'auth.errInvalid');
  assert.equal((await signup('a@b.it', '123')).error, 'auth.errShort');
  assert.equal((await signup('a@b.it', '123456')).info, 'auth.signupOk');
  assert.equal((await resetPassword('')).error, 'auth.errEmailFirst');
  assert.equal(authErrorKey('Email not confirmed'), 'auth.errNotConfirmed');
  assert.equal(authErrorKey('User already registered'), 'auth.errExists');
  assert.equal(authErrorKey('boh'), 'auth.errGeneric');
  assert.equal(get(session).status, 'out');
});

test('reset password: redirectTo = URL corrente senza hash; PASSWORD_RECOVERY accende lo store recovery', async () => {
  globalThis.location = { origin: 'http://127.0.0.1:5173', pathname: '/dayflow/nuova/', hash: '#/oggi' };
  try {
    assert.equal((await resetPassword(' a@b.it ')).info, 'auth.resetOk');
  } finally { delete globalThis.location; }
  assert.deepEqual(FAKE.lastReset, { email: 'a@b.it', opts: { redirectTo: 'http://127.0.0.1:5173/dayflow/nuova/' } });
  assert.equal(get(recovery), false);
  FAKE.listeners.forEach(cb => cb('PASSWORD_RECOVERY', null));
  assert.equal(get(recovery), true);
});

test('nuova password: controlli locali, errori tradotti, esito', async () => {
  assert.equal((await setNewPassword('', '')).error, 'impostazioni.newpwd.errEmpty');
  assert.equal((await setNewPassword('123', '123')).error, 'auth.errShort');
  assert.equal((await setNewPassword('nuova123', 'nuova124')).error, 'impostazioni.newpwd.errMismatch');
  assert.equal(FAKE.lastUpdate, undefined); // nessuna chiamata finché i controlli locali falliscono
  assert.equal((await setNewPassword('stessa123', 'stessa123')).error, 'impostazioni.newpwd.errSame');
  assert.equal((await setNewPassword('nuova123', 'nuova123')).error, 'impostazioni.newpwd.errExpired'); // nessuna sessione di recupero
  FAKE.recoverySession = true;
  assert.deepEqual(await setNewPassword('nuova123', 'nuova123'), { ok: true });
  assert.equal(FAKE.password, 'nuova123');
  assert.equal(get(recovery), true); // lo chiude la schermata dopo il toast
  endRecovery();
  assert.equal(get(recovery), false);
  FAKE.recoverySession = false;
  FAKE.password = 'segreta1';
});

test('accesso riuscito: profilo e finestra di giorni dal cloud', async () => {
  FAKE.tables.days.push({ user_id: FAKE.USER.id, data: offsetDate(today, -1), abitudini: { h1: { completato: true } },
    attivita_del_giorno: { compiti: ['Ieri', '', ''], altaPriorita: [false, false, false], completatiTask: [true, false, false] },
    impegni_ricorrenti_completati: {}, eventi: [], note: '', timestamp: 1000 });
  const v0 = ver();
  const r = await login(FAKE.USER.email, FAKE.password);
  assert.deepEqual(r, { ok: true });
  const s = get(session);
  assert.equal(s.status, 'in');
  assert.equal(s.user.id, FAKE.USER.id);
  assert.equal(s.loaded, true);
  assert.ok(ver() > v0);
  assert.equal(getS().habits.length, 2);
  const ieri = dayView(offsetDate(today, -1));
  assert.equal(ieri.exists, true);
  assert.equal(ieri.tasks[0].testo, 'Ieri');
  assert.equal(get(syncState).status, 'ok');
});

test('dayView di un giorno mai aperto: non lo crea, pct null', () => {
  const ds = offsetDate(today, 30);
  const v = dayView(ds);
  assert.equal(v.exists, false);
  assert.equal(v.pct, null);
  assert.equal(v.habits.length, 2);
  assert.equal(getS().days[ds], undefined);
});

test('abitudini: completa/annulla, salta solo le settimanali', () => {
  const v0 = ver();
  assert.equal(toggleHabit(today, 'h1'), true);
  assert.ok(ver() > v0);
  assert.ok(pendingSync.has(today));
  assert.ok(getS().days[today].timestamp > 0);
  assert.equal(get(syncState).queued >= 1, true);
  assert.equal(toggleHabit(today, 'h1'), false);
  assert.equal(toggleHabit(today, 'h1', true), true);

  assert.equal(toggleHabitSkip(today, 'h1'), false); // giornaliera: niente salto
  assert.equal(getS().days[today].abitudini.h1.saltato, undefined);

  toggleHabit(today, 'h2', true);
  assert.equal(toggleHabitSkip(today, 'h2'), true);
  assert.deepEqual(getS().days[today].abitudini.h2, { completato: false, saltato: true });
  assert.equal(toggleHabit(today, 'h2'), false); // saltata: il tocco non la completa
  assert.equal(getS().days[today].abitudini.h2.completato, false);
  const v = dayView(today);
  assert.equal(v.habits.find(h => h.id === 'h2').saltato, true);
  // h1 fatta, h2 saltata (fuori dal totale), impegno i1 da fare → 1/2
  assert.equal(calcPct(today), 50);
});

test('compiti del giorno e impegni ricorrenti', () => {
  assert.equal(setTaskText(today, 0, 'Spesa'), true);
  assert.equal(setTaskText(today, 9, 'x'), false);
  assert.equal(toggleTask(today, 0), true);
  assert.equal(toggleImpegno(today, 'i1'), true);
  const v = dayView(today);
  assert.equal(v.tasks[0].testo, 'Spesa');
  assert.equal(v.tasks[0].fatto, true);
  assert.equal(v.tasksDone, 1);
  assert.equal(v.impegni[0].fatto, true);
  assert.equal(calcPct(today), 100);
  assert.equal(toggleImpegno(today, 'i1'), false);
  assert.equal(getS().days[today].impegniRicorrentiCompletati.i1, undefined);
  assert.equal(calcPct(today), 67);
});

test('eventi: titolo obbligatorio, crea, modifica, sposta, elimina', () => {
  assert.deepEqual(saveEvento(today, { titolo: '  ' }), { ok: false, error: 'data.errTitle' });
  const r = saveEvento(today, { titolo: 'Dentista', ora: '15:30', durata: 45 });
  assert.equal(r.ok, true);
  const id = r.evento.id;
  assert.deepEqual(dayView(today).eventi.map(e => [e.titolo, e.ora, e.durata, e.tuttoIlGiorno]), [['Dentista', '15:30', 45, false]]);
  saveEvento(today, { ...r.evento, titolo: 'Dentista (controllo)' });
  assert.equal(dayView(today).eventi.length, 1);
  assert.equal(dayView(today).eventi[0].titolo, 'Dentista (controllo)');
  const dom = offsetDate(today, 1);
  saveEvento(dom, { ...r.evento, ora: 'boh' }, today); // ora malformata → tutto il giorno
  assert.equal(dayView(today).eventi.length, 0);
  assert.equal(dayView(dom).eventi[0].tuttoIlGiorno, true);
  assert.ok(pendingSync.has(dom));
  assert.equal(deleteEvento(dom, 'non-esiste'), false);
  assert.equal(deleteEvento(dom, id), true);
  assert.equal(dayView(dom).eventi.length, 0);
});

test('Sincronizza ora: carica la coda su Supabase', async () => {
  const r = await syncNow();
  assert.deepEqual(r, { ok: true, had: true });
  assert.equal(pendingSync.size, 0);
  const st = get(syncState);
  assert.equal(st.status, 'ok');
  assert.equal(st.queued, 0);
  const row = FAKE.tables.days.find(d => d.data === today);
  assert.equal(row.abitudini.h1.completato, true);
  assert.equal(row.attivita_del_giorno.compiti[0], 'Spesa');
});

test('Sincronizza ora offline: errore, la coda resta', async () => {
  toggleHabit(today, 'h1');
  FAKE.offline = true;
  const r = await syncNow();
  assert.equal(r.ok, false);
  assert.ok(pendingSync.has(today));
  assert.equal(get(syncState).status, 'err');
  FAKE.offline = false;
  assert.equal((await syncNow()).ok, true);
});

test('cambio giorno: carica in background la finestra remota e aggiorna dataVersion', async () => {
  const ds = offsetDate(today, 10);
  FAKE.tables.days.push({ user_id: FAKE.USER.id, data: ds, abitudini: { h1: { completato: true } },
    attivita_del_giorno: { compiti: ['Dal cloud', '', ''], altaPriorita: [false, false, false] }, impegni_ricorrenti_completati: {}, eventi: [], note: '', timestamp: 5 });
  setSelectedDate(ds);
  assert.equal(get(selectedDate), ds);
  const v0 = ver();
  await wait(30);
  assert.ok(ver() > v0);
  assert.equal(dayView(ds).tasks[0].testo, 'Dal cloud');
  setSelectedDate('non-una-data');
  assert.equal(get(selectedDate), ds);
});

test('uscita: dati locali e coda rimossi, sessione chiusa', async () => {
  assert.deepEqual(logoutWarnings(), { localEvents: false });
  toggleHabit(today, 'h1');
  await logout();
  assert.equal(get(session).status, 'out');
  assert.equal(curUser, null);
  assert.equal(getS().habits.length, 0);
  assert.deepEqual(getS().days, {});
  assert.equal(pendingSync.size, 0);
  assert.equal(localStorage.getItem(SK), null);
  assert.equal(localStorage.getItem('dayflow_pending_sync'), null);
});

test('eliminazione account: errore del server → resta dentro; riuscita → funzione chiamata, tutto pulito', async () => {
  assert.deepEqual(await deleteAccount(), { ok: false, error: 'account.delete.errAuth' }); // senza sessione
  assert.equal((await login(FAKE.USER.email, FAKE.password)).ok, true);
  await wait(30);
  assert.equal(get(session).status, 'in');
  FAKE.fnError = { message: 'boom' };
  assert.deepEqual(await deleteAccount(), { ok: false, error: 'account.delete.errServer' });
  assert.equal(get(session).status, 'in');
  FAKE.fnError = null;
  localStorage.setItem('dayflow_feed_votes', '{}');
  localStorage.setItem('altro', '1');
  FAKE.invoked.length = 0;
  assert.deepEqual(await deleteAccount(), { ok: true });
  assert.deepEqual(FAKE.invoked, [{ name: 'account', body: { conferma: 'ELIMINA' } }]);
  assert.equal(get(session).status, 'out');
  assert.equal(curUser, null);
  assert.deepEqual(getS().days, {});
  assert.equal(localStorage.getItem('dayflow_feed_votes'), null);
  assert.equal(localStorage.getItem('altro'), '1');
});
