// Funzioni pure degli Allenamenti (js/allenamenti-data.js): modulo senza import,
// quindi niente test/setup.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_END_MS, ABBANDONATA, PLAN_LIMITS,
  toMs, parseNum, normReps, normKg, fmtKg, normName, weekdayOf,
  planForDay, normalizePlan, validatePlan, supersetMarks,
  lastTimeFor, formatLastTime, sessionFromPlan,
  effectiveEnd, sessionStatus, isSessionActive, workoutPctItem, sessionStats,
  MOVE_MAX_DAYS, addDays, isMovedAway, isMovedHere, moveSource, moveCheck, buildMove, undoMove, isMoveOrphan, moveOriginOf,
  CARDIO_LIMITS, cardioStato, isCardioDone, splitCardio, cardioPlanStatus, cardioFromForm,
  restRemaining, fmtClock
} from '../js/allenamenti-data.js';

const H = 3600 * 1000, MIN = 60 * 1000;
const NOW = Date.parse('2026-12-01T20:00:00Z');
const iso = ms => new Date(ms).toISOString();
const TODAY = '2026-12-01';          // martedì (2)
const PAST_TUE = '2026-11-24';       // martedì passato
const WED = '2026-12-02';            // mercoledì: nessuna scheda
const THU = '2026-12-03';            // giovedì futuro

const PETTO = {
  id: 'p1', nome: 'Petto', giorni: [2, 4], stato: 'attiva', fonte: 'app', nota_coach: null,
  created_at: '2026-10-01T10:00:00Z', updated_at: '2026-11-01T10:00:00Z',
  esercizi: [
    { id: 'e1', nome: 'Panca piana', gruppo: null, recupero: 120, nota: '',
      serie: [{ reps: 12, kg: 50 }, { reps: 10, kg: 55 }, { reps: 8, kg: 60 }] },   // piramidale
    { id: 'e2', nome: 'Croci', gruppo: 'A', nota: '', serie: [{ reps: 15, kg: 12 }, { reps: 15, kg: 12 }] },
    { id: 'e3', nome: 'Piegamenti', gruppo: 'A', nota: '', serie: [{ reps: 20, kg: 0 }] }
  ]
};
const fatta = (reps, kg, ts = null) => ({ reps, kg, fatto: true, ts });
const daFare = (reps, kg) => ({ reps, kg, fatto: false, ts: null });
const sess = (data, esercizi, extra = {}) => ({
  data, scheda_id: 'p1', scheda_nome: 'Petto', inizio: null, fine: null, riposo: false, nota: '', esercizi, ...extra
});
const ex = (nome, serie, extra = {}) => ({ id: 'x', nome, gruppo: null, recupero: 90, nota: '', serie, ...extra });

// Storico in disordine: le funzioni non devono dipendere dall'ordine dell'array.
const HISTORY = [
  sess('2026-11-28', [ex('Panca piana', [daFare(12, 70), daFare(10, 70)])]),              // nessuna serie fatta
  sess('2026-11-24', [ex('Panca piana', [fatta(12, 50), fatta(10, 55), fatta(8, 60)]),
                      ex('Croci', [fatta(15, 14)])]),
  sess(TODAY, [ex('Panca piana', [fatta(5, 70)])]),                                         // stesso giorno: esclusa
  sess('2026-11-26', [ex('panca  PIANA', [fatta(12, 52.5), fatta(10, 57.5), daFare(6, 62.5)])]),
  sess('2026-11-27', [], { riposo: true })
];

// ── Valori di base ──────────────────────────────────────────────────────────

test('toMs: ISO, millisecondi, cifre come testo e Date; il resto → null', () => {
  assert.equal(toMs('2026-12-01T18:05:00Z'), Date.parse('2026-12-01T18:05:00Z'));
  assert.equal(toMs(NOW), NOW);
  assert.equal(toMs(String(NOW)), NOW);
  assert.equal(toMs(new Date(NOW)), NOW);
  for (const v of [null, undefined, '', 'boh', NaN, Infinity, {}, true]) assert.equal(toMs(v), null);
});

test('parseNum / normReps / normKg / fmtKg: virgola italiana, limiti e arrotondamenti', () => {
  assert.equal(parseNum('62,5'), 62.5);
  assert.equal(parseNum(' 12 '), 12);
  assert.ok(Number.isNaN(parseNum('')));
  assert.ok(Number.isNaN(parseNum(null)));
  assert.equal(normReps(12.6), 13);
  assert.equal(normReps(-3), 0);
  assert.equal(normReps(150), 100);
  assert.equal(normReps('x', 8), 8);
  assert.equal(normKg('62,5'), 62.5);
  assert.equal(normKg(62.25), 62.25);
  assert.equal(normKg(62.3), 62.25);
  assert.equal(normKg(62.4), 62.5);
  assert.equal(normKg(600), 500);
  assert.equal(normKg(-1), 0);
  assert.equal(normKg(null, 20), 20);
  assert.equal(fmtKg(62.5), '62,5');
  assert.equal(fmtKg(62.25), '62,25');
  assert.equal(fmtKg(50), '50');
  assert.equal(fmtKg('boh'), '');
});

test('normName: minuscole, senza accenti, spazi singoli', () => {
  assert.equal(normName('  Pànca   PIANA '), 'panca piana');
  assert.equal(normName('Àccòsciata\tbulgara'), 'accosciata bulgara');
  assert.equal(normName('Lat machine'), normName('lat  Machine'));
  assert.equal(normName(null), '');
  assert.equal(normName(undefined), '');
});

test('weekdayOf: 1 = lunedì … 7 = domenica, ora legale e anni bisestili', () => {
  const settimana = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];
  assert.deepEqual(settimana.map(weekdayOf), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(weekdayOf('2026-03-29'), 7); // inizio ora legale (domenica)
  assert.equal(weekdayOf('2026-10-25'), 7); // fine ora legale (domenica)
  assert.equal(weekdayOf('2027-01-01'), 5); // venerdì
  assert.equal(weekdayOf('2028-02-29'), 2); // bisestile, martedì
  for (const v of ['2026-02-29', '2026-13-01', '2026-12-1', '', null, undefined, 20261201]) {
    assert.equal(weekdayOf(v), null, String(v));
  }
});

// ── Schede ─────────────────────────────────────────────────────────────────

test('planForDay: scheda attiva del giorno della settimana; proposte e archiviate ignorate', () => {
  const plans = [
    PETTO,
    { id: 'p3', nome: 'Proposta', giorni: [1, 2, 3, 4, 5, 6, 7], stato: 'proposta', esercizi: [] },
    { id: 'p4', nome: 'Vecchia', giorni: [5], stato: 'archiviata', esercizi: [] }
  ];
  assert.equal(planForDay(plans, TODAY), PETTO);
  assert.equal(planForDay(plans, THU), PETTO);
  assert.equal(planForDay(plans, '2026-11-30'), null);  // lunedì: solo una proposta
  assert.equal(planForDay(plans, '2026-12-04'), null);  // venerdì: solo un'archiviata
  assert.equal(planForDay(plans, 'boh'), null);
  assert.equal(planForDay(null, TODAY), null);
  assert.equal(planForDay([{ id: 's', stato: 'attiva', giorni: ['2'] }], TODAY).id, 's'); // giorni come testo
});

test('planForDay: due attive sullo stesso giorno → vince la più recente (updated_at, poi created_at)', () => {
  const nuova = { id: 'p2', nome: 'Petto B', giorni: [2], stato: 'attiva', updated_at: '2026-11-20T10:00:00Z', esercizi: [] };
  assert.equal(planForDay([PETTO, nuova], TODAY).id, 'p2');
  assert.equal(planForDay([nuova, PETTO], TODAY).id, 'p2');
  assert.equal(planForDay([PETTO, nuova], THU).id, 'p1');            // giovedì solo PETTO
  // updated_at in millisecondi confrontato con ISO
  const ms = { ...nuova, id: 'p5', updated_at: Date.parse('2026-11-25T00:00:00Z') };
  assert.equal(planForDay([PETTO, nuova, ms], TODAY).id, 'p5');
  // stesso updated_at: decide created_at; senza updated_at vale created_at
  const a = { id: 'a', stato: 'attiva', giorni: [2], updated_at: 1000, created_at: 1 };
  const b = { id: 'b', stato: 'attiva', giorni: [2], updated_at: 1000, created_at: 2 };
  assert.equal(planForDay([b, a], TODAY).id, 'b');
  const c = { id: 'c', stato: 'attiva', giorni: [2], created_at: '2026-11-30T00:00:00Z' };
  assert.equal(planForDay([PETTO, c], TODAY).id, 'c');
});

test('normalizePlan: default, limiti, arrotondamenti; solo le colonne della tabella; input intatto', () => {
  const raw = {
    id: 'p9', nome: '  Gambe   A ', giorni: [3, '1', 3, 9, 0, 2.5], stato: 'boh', fonte: 'x', nota_coach: '  ',
    created_at: '2026-11-01T00:00:00Z', _dirty: true,
    esercizi: [
      { nome: 'Squat', gruppo: '', serie: [{ reps: 12.6, kg: '62,5' }, { reps: -3, kg: 62.3 }, { reps: 150, kg: 600 }, {}] },
      { id: 'e1', nome: 'Affondi', gruppo: '  B ', recupero: 1000, serie: [{ reps: '10', kg: null }] },
      { id: 'e1', nome: 'Stacchi', recupero: '45', serie: Array.from({ length: 12 }, () => ({ reps: 5, kg: 100 })) }
    ]
  };
  const copy = structuredClone(raw);
  const p = normalizePlan(raw);
  assert.deepEqual(raw, copy);
  assert.deepEqual(Object.keys(p), ['id', 'nome', 'giorni', 'esercizi', 'stato', 'fonte', 'nota_coach', 'created_at']);
  assert.equal(p.nome, 'Gambe A');
  assert.deepEqual(p.giorni, [1, 3]);
  assert.equal(p.stato, 'attiva');
  assert.equal(p.fonte, 'app');
  assert.equal(p.nota_coach, null);
  const [squat, affondi, stacchi] = p.esercizi;
  // id: quelli validi restano, mancanti e doppi diventano e2, e3 (e1 è già usato)
  assert.deepEqual(p.esercizi.map(e => e.id), ['e2', 'e1', 'e3']);
  assert.equal(squat.recupero, PLAN_LIMITS.recuperoDefault);     // recupero di default 90
  assert.equal(squat.gruppo, null);
  assert.equal(squat.nota, '');
  assert.deepEqual(squat.serie, [{ reps: 13, kg: 62.5 }, { reps: 0, kg: 62.25 }, { reps: 100, kg: 500 }, { reps: 0, kg: 0 }]);
  assert.equal(affondi.gruppo, 'B');
  assert.equal(affondi.recupero, 600);
  assert.deepEqual(affondi.serie, [{ reps: 10, kg: 0 }]);
  assert.equal(stacchi.recupero, 45);
  assert.equal(stacchi.serie.length, PLAN_LIMITS.serie);
});

test('normalizePlan: tagli a 20 esercizi e 80 caratteri; input vuoto → scheda vuota', () => {
  const tanti = Array.from({ length: 25 }, (_, i) => ({ nome: 'Es ' + i, serie: [{ reps: 10, kg: 10 }] }));
  const p = normalizePlan({ nome: 'x'.repeat(100), esercizi: tanti, stato: 'proposta', fonte: 'coach', nota_coach: ' Ciao ' });
  assert.equal(p.esercizi.length, PLAN_LIMITS.esercizi);
  assert.equal(p.nome.length, PLAN_LIMITS.nome);
  assert.equal(p.stato, 'proposta');
  assert.equal(p.fonte, 'coach');
  assert.equal(p.nota_coach, 'Ciao');
  assert.deepEqual(normalizePlan(null), { nome: '', giorni: [], esercizi: [], stato: 'attiva', fonte: 'app', nota_coach: null });
});

test('validatePlan: scheda corretta → ok; kg decimali, kg mancanti e recupero mancante ammessi', () => {
  assert.deepEqual(validatePlan(PETTO), { ok: true, errors: [] });
  const r = validatePlan({
    nome: 'Spalle', giorni: [4, 2, 2],
    esercizi: [{ nome: 'Lento avanti', serie: [{ reps: 10, kg: 62.5 }, { reps: 8, kg: '62,25' }, { reps: 12 }, { reps: '6', kg: 0.75 }] }]
  });
  assert.deepEqual(r, { ok: true, errors: [] });
});

test('validatePlan: ogni limite violato produce un errore', () => {
  const base = () => structuredClone({ nome: 'X', giorni: [1], esercizi: [{ nome: 'Panca', serie: [{ reps: 10, kg: 50 }] }] });
  const errOf = mutate => { const p = base(); mutate(p); const r = validatePlan(p); assert.equal(r.ok, false); return r.errors.join(' | '); };

  assert.match(errOf(p => { p.nome = '  '; }), /Nome della scheda mancante/);
  assert.match(errOf(p => { p.nome = 'x'.repeat(81); }), /troppo lungo/);
  assert.match(errOf(p => { p.giorni = [0]; }), /Giorni/);
  assert.match(errOf(p => { p.giorni = [8]; }), /Giorni/);
  assert.match(errOf(p => { p.giorni = [1.5]; }), /Giorni/);
  assert.match(errOf(p => { p.giorni = 'lun'; }), /Giorni/);
  assert.match(errOf(p => { p.stato = 'boh'; }), /Stato/);
  assert.match(errOf(p => { p.fonte = 'boh'; }), /Fonte/);
  assert.match(errOf(p => { p.esercizi = []; }), /almeno un esercizio/);
  assert.match(errOf(p => { p.esercizi = Array.from({ length: 21 }, () => p.esercizi[0]); }), /massimo 20/);
  assert.match(errOf(p => { p.esercizi[0].nome = ''; }), /Esercizio 1: nome mancante/);
  assert.match(errOf(p => { p.esercizi[0].serie = []; }), /almeno una serie/);
  assert.match(errOf(p => { p.esercizi[0].serie = Array.from({ length: 11 }, () => ({ reps: 5, kg: 5 })); }), /massimo 10 serie/);
  for (const reps of [12.5, 101, -1, undefined, '']) {
    assert.match(errOf(p => { p.esercizi[0].serie[0].reps = reps; }), /serie 1: ripetizioni/, String(reps));
  }
  for (const kg of [62.3, 501, -2.5, 'tanti']) {
    assert.match(errOf(p => { p.esercizi[0].serie[0].kg = kg; }), /serie 1: kg/, String(kg));
  }
  for (const recupero of [601, 30.5, -10]) {
    assert.match(errOf(p => { p.esercizi[0].recupero = recupero; }), /recupero/, String(recupero));
  }
  assert.match(errOf(p => { p.esercizi[0].gruppo = 1; }), /gruppo/);
  assert.match(errOf(p => { p.esercizi.push('panca'); }), /Esercizio 2: formato non valido/);
  assert.deepEqual(validatePlan(null), { ok: false, errors: ['Scheda mancante'] });
});

test('validatePlan(normalizePlan(x)) è ok quando x ha nome, esercizi e serie', () => {
  const messy = {
    nome: ' Full body ', giorni: [7, 7, 1, 9],
    esercizi: [{ nome: 'Rematore', gruppo: 3, recupero: 999, serie: [{ reps: 200, kg: 63.1 }, { reps: 'abc', kg: -5 }] }]
  };
  assert.equal(validatePlan(messy).ok, false);
  assert.deepEqual(validatePlan(normalizePlan(messy)), { ok: true, errors: [] });
});

test('supersetMarks: gruppo uguale su esercizi consecutivi = superserie', () => {
  const g = gruppi => supersetMarks(gruppi.map(gruppo => ({ nome: 'x', gruppo })));
  assert.deepEqual(g([null, 'A', 'A', 'A', 'B', null, 'C', 'C', 'A']),
    [null, 'inizio', 'centro', 'fine', null, null, 'inizio', 'fine', null]);
  assert.deepEqual(supersetMarks(PETTO.esercizi), [null, 'inizio', 'fine']);
  assert.deepEqual(g(['', '']), [null, null]);
  assert.deepEqual(supersetMarks(null), []);
});

// ── Ultima volta ───────────────────────────────────────────────────────────

test('lastTimeFor: sessione più recente prima del giorno con serie fatte (nome normalizzato)', () => {
  assert.deepEqual(lastTimeFor('Pànca piana', HISTORY, TODAY),
    { data: '2026-11-26', serie: [{ reps: 12, kg: 52.5 }, { reps: 10, kg: 57.5 }] }); // il 28 nessuna serie fatta
  assert.deepEqual(lastTimeFor('Panca piana', HISTORY, '2026-11-26'),
    { data: '2026-11-24', serie: [{ reps: 12, kg: 50 }, { reps: 10, kg: 55 }, { reps: 8, kg: 60 }] });
  assert.equal(lastTimeFor('Panca piana', HISTORY, TODAY).data, '2026-11-26');
  assert.equal(lastTimeFor('Panca piana', HISTORY).data, TODAY);                    // senza limite: anche oggi
  assert.equal(lastTimeFor('Panca piana', HISTORY, '2026-11-24'), null);
  assert.equal(lastTimeFor('Squat', HISTORY, TODAY), null);
  assert.equal(lastTimeFor('', HISTORY, TODAY), null);
  assert.equal(lastTimeFor('Panca piana', null, TODAY), null);
});

test('formatLastTime: kg×reps separati da " · ", virgola decimale, corpo libero solo reps', () => {
  assert.equal(formatLastTime(lastTimeFor('Panca piana', HISTORY, '2026-11-26')), '50×12 · 55×10 · 60×8');
  assert.equal(formatLastTime([{ reps: 8, kg: 62.5 }, { reps: 6, kg: 62.25 }]), '62,5×8 · 62,25×6');
  assert.equal(formatLastTime({ data: TODAY, serie: [{ reps: 20, kg: 0 }, { reps: 15, kg: 10 }] }), '20 · 10×15');
  assert.equal(formatLastTime(null), '');
  assert.equal(formatLastTime({ data: TODAY, serie: [] }), '');
});

// ── Sessione dalla scheda ───────────────────────────────────────────────────

test('sessionFromPlan: copia la scheda e precompila dall\'ultima volta (piramidale, superserie)', () => {
  const planCopy = structuredClone(PETTO), histCopy = structuredClone(HISTORY);
  const s = sessionFromPlan(PETTO, TODAY, HISTORY);
  assert.deepEqual(PETTO, planCopy);
  assert.deepEqual(HISTORY, histCopy);
  assert.equal('id' in s, false);
  assert.deepEqual({ ...s, esercizi: null }, {
    data: TODAY, scheda_id: 'p1', scheda_nome: 'Petto', inizio: null, fine: null, riposo: false, nota: '', esercizi: null
  });
  const [panca, croci, pieg] = s.esercizi;
  // Panca: serie 1-2 dal 26/11 (stessa posizione), serie 3 non fatta il 26 → target; oggi ignorato
  assert.deepEqual(panca.serie, [daFare(12, 52.5), daFare(10, 57.5), daFare(8, 60)]);
  assert.equal(panca.recupero, 120);
  // Croci: una sola serie fatta il 24/11 → la seconda dal target; recupero di default
  assert.deepEqual(croci.serie, [daFare(15, 14), daFare(15, 12)]);
  assert.equal(croci.recupero, 90);
  // Piegamenti: nessuno storico → target
  assert.deepEqual(pieg.serie, [daFare(20, 0)]);
  // superserie copiata
  assert.deepEqual(s.esercizi.map(e => e.gruppo), [null, 'A', 'A']);
  assert.deepEqual(supersetMarks(s.esercizi), [null, 'inizio', 'fine']);
  assert.deepEqual(s.esercizi.map(e => e.id), ['e1', 'e2', 'e3']);
});

test('sessionFromPlan: senza storico copia il target (piramidale intatta); scheda null → sessione libera', () => {
  const s = sessionFromPlan(PETTO, TODAY, []);
  assert.deepEqual(s.esercizi[0].serie, [daFare(12, 50), daFare(10, 55), daFare(8, 60)]);
  const s2 = sessionFromPlan(PETTO, TODAY);
  assert.deepEqual(s2.esercizi[0].serie, s.esercizi[0].serie);
  const libera = sessionFromPlan(null, TODAY, HISTORY);
  assert.equal(libera.scheda_id, null);
  assert.deepEqual(libera.esercizi, []);
});

// ── Fine effettiva e stato ───────────────────────────────────────────────────

test('effectiveEnd: fine esplicita, chiusura automatica dopo 2 h, in corso, non iniziata, riposo', () => {
  const pancaFatta = ts => [ex('Panca', [fatta(12, 50, iso(ts[0])), fatta(10, 55, iso(ts[1])), daFare(8, 60)])];
  assert.equal(AUTO_END_MS, 2 * H);
  // non iniziata / riposo / nulla
  assert.equal(effectiveEnd(sess(TODAY, [ex('Panca', [daFare(12, 50)])]), NOW), null);
  assert.equal(effectiveEnd(sess(TODAY, [], { riposo: true, inizio: iso(NOW - 5 * H) }), NOW), null);
  assert.equal(effectiveEnd(null, NOW), null);
  // fine esplicita (anche con 0 serie: "Termina" è una scelta)
  const fine = iso(NOW - 3 * H);
  assert.equal(effectiveEnd(sess(TODAY, pancaFatta([NOW - 4 * H, NOW - 3.5 * H]), { inizio: iso(NOW - 5 * H), fine }), NOW), Date.parse(fine));
  assert.equal(effectiveEnd(sess(TODAY, [], { inizio: iso(NOW - 10 * MIN), fine: iso(NOW - 5 * MIN) }), NOW), NOW - 5 * MIN);
  // in corso: ultima serie 30 minuti fa
  assert.equal(effectiveEnd(sess(TODAY, pancaFatta([NOW - 40 * MIN, NOW - 30 * MIN]), { inizio: iso(NOW - H) }), NOW), null);
  // chiusura automatica: ultima serie (la più recente, in qualunque ordine) più di 2 h fa
  const last = NOW - 2 * H - MIN;
  assert.equal(effectiveEnd(sess(TODAY, pancaFatta([last, last - 10 * MIN]), { inizio: iso(NOW - 4 * H) }), NOW), last);
  // esattamente 2 h: ancora in corso
  assert.equal(effectiveEnd(sess(TODAY, pancaFatta([NOW - 3 * H, NOW - 2 * H]), { inizio: iso(NOW - 4 * H) }), NOW), null);
  // orari in millisecondi e now come ISO
  const numeri = sess(TODAY, [ex('Panca', [fatta(12, 50, NOW - 3 * H)])], { inizio: NOW - 4 * H });
  assert.equal(effectiveEnd(numeri, iso(NOW)), NOW - 3 * H);
  // serie fatte senza orario: ultima attività = max(inizio, updated_at)
  const senzaTs = sess(TODAY, [ex('Panca', [fatta(12, 50)])], { inizio: iso(NOW - 5 * H), updated_at: iso(NOW - 3 * H) });
  assert.equal(effectiveEnd(senzaTs, NOW), NOW - 3 * H);
  assert.equal(effectiveEnd({ ...senzaTs, updated_at: iso(NOW - H) }, NOW), null);
});

test('effectiveEnd: iniziata con 0 serie fatte → ABBANDONATA dopo 2 h, prima null', () => {
  const vuota = inizio => sess(TODAY, [ex('Panca', [daFare(12, 50)])], { inizio: iso(inizio) });
  assert.equal(effectiveEnd(vuota(NOW - 3 * H), NOW), ABBANDONATA);
  assert.equal(effectiveEnd(vuota(NOW - H), NOW), null);
  assert.equal(effectiveEnd(vuota(NOW - 2 * H), NOW), null);
  assert.equal(sessionStatus(vuota(NOW - 3 * H), NOW), 'abbandonata');
  assert.equal(isSessionActive(vuota(NOW - 3 * H), NOW), false);
  assert.equal(isSessionActive(vuota(NOW - H), NOW), true);
});

test('sessionStatus / isSessionActive', () => {
  assert.equal(sessionStatus(null, NOW), 'nessuna');
  assert.equal(sessionStatus(sess(TODAY, [], { riposo: true }), NOW), 'riposo');
  assert.equal(sessionStatus(sess(TODAY, [ex('Panca', [daFare(12, 50)])]), NOW), 'da_iniziare');
  assert.equal(sessionStatus(sess(TODAY, [ex('Panca', [fatta(12, 50, iso(NOW - MIN))])]), NOW), 'in_corso'); // primo tap senza inizio
  assert.equal(sessionStatus(sess(TODAY, [], { inizio: iso(NOW - H), fine: iso(NOW) }), NOW), 'finita');
  assert.equal(isSessionActive(sess(TODAY, [], { inizio: iso(NOW - 10 * MIN) }), NOW), true);
  assert.equal(isSessionActive(sess(TODAY, [], { inizio: iso(NOW - 10 * MIN), fine: iso(NOW) }), NOW), false);
  assert.equal(isSessionActive(null, NOW), false);
});

// ── Percentuale del giorno ─────────────────────────────────────────────────

test('workoutPctItem: riposo, finita, in corso, senza sessione (oggi/futuro/passato), abbandonata', () => {
  const plans = [PETTO]; // martedì e giovedì
  const pct = (ds, session) => workoutPctItem(ds, TODAY, session, plans, NOW);
  const finita = ds => sess(ds, [ex('Panca', [fatta(12, 50, iso(NOW - 3 * H))])], { inizio: iso(NOW - 4 * H) });
  const inCorso = sess(TODAY, [ex('Panca', [fatta(12, 50, iso(NOW - 5 * MIN))])], { inizio: iso(NOW - 20 * MIN) });
  const abbandonata = ds => sess(ds, [ex('Panca', [daFare(12, 50)])], { inizio: iso(NOW - 3 * H) });
  const ZERO = { total: 0, done: 0 }, UNA = { total: 1, done: 0 }, FATTA = { total: 1, done: 1 };

  assert.deepEqual(pct(TODAY, sess(TODAY, [], { riposo: true })), ZERO);
  assert.deepEqual(pct(PAST_TUE, sess(PAST_TUE, [], { riposo: true })), ZERO);
  assert.deepEqual(pct(TODAY, finita(TODAY)), FATTA);
  assert.deepEqual(pct(PAST_TUE, finita(PAST_TUE)), FATTA);
  assert.deepEqual(pct(WED, finita(WED)), FATTA);                    // anche fuori dai giorni della scheda
  assert.deepEqual(pct(TODAY, inCorso), UNA);
  assert.deepEqual(pct(TODAY, null), UNA);                           // oggi con scheda assegnata
  assert.deepEqual(pct(THU, null), UNA);                             // futuro con scheda assegnata
  assert.deepEqual(pct(WED, null), ZERO);                            // nessuna scheda quel giorno
  assert.deepEqual(pct(PAST_TUE, null), ZERO);                       // passato senza sessione
  assert.deepEqual(pct(PAST_TUE, abbandonata(PAST_TUE)), ZERO);      // passato: abbandonata non pesa
  assert.deepEqual(pct(TODAY, abbandonata(TODAY)), UNA);             // oggi: si può ancora allenarsi
  assert.deepEqual(workoutPctItem(TODAY, TODAY, null, [], NOW), ZERO);
});

test('workoutPctItem: sessione non iniziata (scheda scelta) e oggi di default', () => {
  const plans = [PETTO];
  const scelta = ds => sess(ds, [ex('Squat', [daFare(5, 100)])], { scheda_id: 'p7' });
  const vuota = ds => sess(ds, [], { scheda_id: null });
  assert.deepEqual(workoutPctItem(WED, TODAY, scelta(WED), plans, NOW), { total: 1, done: 0 });
  assert.deepEqual(workoutPctItem(WED, TODAY, vuota(WED), plans, NOW), { total: 0, done: 0 });
  assert.deepEqual(workoutPctItem(TODAY, TODAY, vuota(TODAY), plans, NOW), { total: 1, done: 0 }); // vale la scheda del giorno
  assert.deepEqual(workoutPctItem(PAST_TUE, TODAY, scelta(PAST_TUE), plans, NOW), { total: 0, done: 0 });
  // todayDs mancante → data locale di now
  const d = new Date(NOW);
  const locale = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const tutti = [{ id: 'all', stato: 'attiva', giorni: [1, 2, 3, 4, 5, 6, 7], esercizi: [] }];
  assert.deepEqual(workoutPctItem(locale, undefined, null, tutti, NOW), { total: 1, done: 0 });
  assert.deepEqual(workoutPctItem('2026-11-01', undefined, null, tutti, NOW), { total: 0, done: 0 });
});

// ── Statistiche e timer ────────────────────────────────────────────────────

test('sessionStats: serie, durata fino alla fine effettiva, volume con kg decimali', () => {
  const s = sess(PAST_TUE, [
    ex('Panca', [fatta(12, 50), fatta(10, 55), fatta(8, 62.5)]),
    ex('Croci', [fatta(15, 12), daFare(15, 12)], { gruppo: 'A' }),
    ex('Piegamenti', [fatta(20, 0)], { gruppo: 'A' }),
    ex('Curl', [fatta(3, 52.25)])
  ], { inizio: iso(NOW - 3 * H), fine: iso(NOW - H) });
  assert.deepEqual(sessionStats(s, NOW), { serieFatte: 6, serieTotali: 7, durataMs: 2 * H, volumeKg: 600 + 550 + 500 + 180 + 156.75 });
  // chiusura automatica: durata fino all'ultima serie
  const auto = sess(TODAY, [ex('Panca', [fatta(10, 40, iso(NOW - 3 * H))])], { inizio: iso(NOW - 3.5 * H) });
  assert.equal(sessionStats(auto, NOW).durataMs, 30 * MIN);
  // in corso, abbandonata, nulla → durata null
  const inCorso = sess(TODAY, [ex('Panca', [fatta(10, 40, iso(NOW - MIN))])], { inizio: iso(NOW - 10 * MIN) });
  assert.equal(sessionStats(inCorso, NOW).durataMs, null);
  assert.equal(sessionStats(sess(TODAY, [ex('Panca', [daFare(1, 1)])], { inizio: iso(NOW - 3 * H) }), NOW).durataMs, null);
  assert.deepEqual(sessionStats(null, NOW), { serieFatte: 0, serieTotali: 0, durataMs: null, volumeKg: 0 });
});

test('restRemaining: countdown arrotondato per eccesso, "finito da N s", endsAt ISO o ms', () => {
  assert.deepEqual(restRemaining(NOW + 61500, NOW), { ms: 61500, secs: 62, done: false, overSecs: 0 });
  assert.deepEqual(restRemaining(iso(NOW - 40000), NOW), { ms: 0, secs: 0, done: true, overSecs: 40 });
  assert.deepEqual(restRemaining(NOW, NOW), { ms: 0, secs: 0, done: true, overSecs: 0 });
  assert.equal(restRemaining(null, NOW), null);
  assert.equal(restRemaining('boh', NOW), null);
});

test('fmtClock: m:ss sotto l\'ora, h:mm:ss sopra', () => {
  assert.equal(fmtClock(0), '0:00');
  assert.equal(fmtClock(59999), '0:59');
  assert.equal(fmtClock(65000), '1:05');
  assert.equal(fmtClock(H + 125000), '1:02:05');
  assert.equal(fmtClock(-5), '0:00');
  assert.equal(fmtClock(NaN), '0:00');
});

// ── Cardio (v39: stato 'fatto' | 'previsto') ──
test('cardioStato / isCardioDone: senza stato (righe vecchie, cache) = fatto', () => {
  assert.equal(cardioStato({ id: 'a' }), 'fatto');
  assert.equal(cardioStato({ id: 'a', stato: 'fatto' }), 'fatto');
  assert.equal(cardioStato({ id: 'a', stato: 'previsto' }), 'previsto');
  assert.equal(cardioStato({ id: 'a', stato: 'boh' }), 'fatto');
  assert.equal(cardioStato(null), 'fatto');
  assert.equal(isCardioDone({ stato: 'previsto' }), false);
  assert.equal(isCardioDone({}), true);
  assert.equal(isCardioDone(null), false);
});

test('splitCardio: fatti e previsti di un giorno, in ordine; senza ds tutti i giorni', () => {
  const list = [
    { id: '1', data: TODAY, tipo: 'Corsa' },
    { id: '2', data: TODAY, tipo: 'Bici', stato: 'previsto' },
    { id: '3', data: THU, tipo: 'Nuoto', stato: 'previsto' },
    { id: '4', data: TODAY, tipo: 'Camminata', stato: 'fatto' },
    null
  ];
  const t = splitCardio(list, TODAY);
  assert.deepEqual(t.fatti.map(c => c.id), ['1', '4']);
  assert.deepEqual(t.previsti.map(c => c.id), ['2']);
  assert.deepEqual(splitCardio(list, WED), { fatti: [], previsti: [] });
  const all = splitCardio(list);
  assert.deepEqual(all.previsti.map(c => c.id), ['2', '3']);
  assert.deepEqual(splitCardio('no', TODAY), { fatti: [], previsti: [] });
});

test('cardioPlanStatus: previsto oggi/futuro, non_fatto nel passato, fatto resta fatto', () => {
  assert.equal(cardioPlanStatus({ data: PAST_TUE, stato: 'previsto' }, TODAY), 'non_fatto');
  assert.equal(cardioPlanStatus({ data: TODAY, stato: 'previsto' }, TODAY), 'previsto');
  assert.equal(cardioPlanStatus({ data: THU, stato: 'previsto' }, TODAY), 'previsto');
  assert.equal(cardioPlanStatus({ data: PAST_TUE }, TODAY), 'fatto');
  assert.equal(cardioPlanStatus({ data: PAST_TUE, stato: 'fatto' }, TODAY), 'fatto');
});

test('cardioFromForm: numeri dal modulo, limiti, kcal null per i previsti, vuoto → null', () => {
  assert.deepEqual(cardioFromForm({ tipo: '  Corsa   lenta ', min: '32,4', km: '5,555', kcal: '310', nota: ' ok ' }),
    { tipo: 'Corsa lenta', min: 32, km: 5.56, kcal: 310, nota: 'ok', stato: 'fatto' });
  assert.deepEqual(cardioFromForm({ tipo: 'Bici', min: '', km: '20', kcal: '500', nota: '' }, 'previsto'),
    { tipo: 'Bici', min: null, km: 20, kcal: null, nota: '', stato: 'previsto' });
  assert.deepEqual(cardioFromForm({ tipo: '', min: '-5', km: 'x', kcal: '-1', nota: '' }), null);
  assert.equal(cardioFromForm({ tipo: '', min: '10' }).min, 10);
  assert.equal(cardioFromForm({ tipo: 'x'.repeat(60) }).tipo.length, CARDIO_LIMITS.tipo);
  assert.equal(cardioFromForm({ tipo: 'Corsa', nota: 'n'.repeat(400) }).nota.length, CARDIO_LIMITS.nota);
  assert.equal(cardioFromForm(null), null);
});

// ── Spostare un allenamento (v40, §4c) ──
// TODAY = martedì 1 dic (Petto), THU = giovedì 3 dic (Petto), WED = mercoledì 2 dic (niente scheda)
const GAMBE = { id: 'p2', nome: 'Gambe', giorni: [3], stato: 'attiva', fonte: 'app', updated_at: '2026-11-02T10:00:00Z',
  esercizi: [{ id: 'g1', nome: 'Squat', recupero: 150, serie: [{ reps: 8, kg: 80 }] }] };

test('addDays: anche a cavallo di mese/anno; data non valida → stringa vuota', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2026-10-24', 7), '2026-10-31'); // ora legale
  assert.equal(addDays('boh', 1), '');
  assert.equal(MOVE_MAX_DAYS, 7);
});

test('moveCheck: partenza e arrivo validi o no, con il motivo', () => {
  const ok = (f, t, ss = {}, plans = [PETTO]) => moveCheck(f, t, TODAY, ss, plans, NOW);
  assert.deepEqual(ok(TODAY, WED), { ok: true, error: null });
  assert.equal(ok(TODAY, addDays(TODAY, 7)).ok, true);
  assert.match(ok(TODAY, addDays(TODAY, 8)).error, /7 giorni/);
  assert.match(ok(TODAY, TODAY).error, /7 giorni/);
  assert.match(ok(TODAY, PAST_TUE).error, /7 giorni/);
  // partenza passata: l'arrivo non può essere nel passato rispetto a oggi
  assert.match(ok(PAST_TUE, '2026-11-28').error, /passato/);
  assert.equal(ok('2026-11-30', TODAY).ok, false); // lunedì: niente scheda
  assert.equal(ok(PAST_TUE, TODAY).ok, true);
  // nessuna scheda da spostare
  assert.match(ok(WED, THU).error, /Nessuna scheda/);
  // partenza iniziata / riposo / già spostata / già arrivo
  assert.match(ok(TODAY, WED, { [TODAY]: sess(TODAY, [ex('Panca', [daFare(8, 60)])], { inizio: iso(NOW - H) }) }).error, /già iniziato/);
  assert.match(ok(TODAY, WED, { [TODAY]: sess(TODAY, [], { riposo: true }) }).error, /riposo/);
  assert.match(ok(TODAY, WED, { [TODAY]: sess(TODAY, [], { spostata_a: THU }) }).error, /già spostato/);
  assert.match(ok(TODAY, WED, { [TODAY]: sess(TODAY, [ex('Panca', [daFare(8, 60)])], { spostata_da: '2026-11-30' }) }).error, /già arrivato/);
  // arrivo iniziato / spostato altrove / già arrivo di un altro
  assert.match(ok(TODAY, THU, { [THU]: sess(THU, [ex('Panca', [fatta(8, 60)])], { inizio: iso(NOW) }) }).error, /già un allenamento iniziato/);
  assert.match(ok(TODAY, THU, { [THU]: sess(THU, [], { spostata_a: '2026-12-04' }) }).error, /spostato/);
  assert.match(ok(TODAY, THU, { [THU]: sess(THU, [ex('Squat', [daFare(8, 80)])], { spostata_da: WED }) }).error, /già un allenamento spostato/);
  // arrivo con riposo o con una scheda scelta e non iniziata: si sostituisce
  assert.equal(ok(TODAY, THU, { [THU]: sess(THU, [], { riposo: true }) }).ok, true);
  assert.equal(ok(TODAY, THU, { [THU]: sess(THU, [ex('Squat', [daFare(8, 80)])]) }).ok, true);
  assert.equal(moveCheck('x', THU, TODAY, {}, [PETTO]).ok, false);
});

test('moveSource: riga non iniziata con esercizi, se no la scheda attiva del giorno', () => {
  const row = sess(WED, [ex('Squat', [daFare(8, 80)])], { scheda_id: 'p2', scheda_nome: 'Gambe' });
  assert.equal(moveSource(WED, { [WED]: row }, [PETTO]).kind, 'row');
  assert.equal(moveSource(TODAY, {}, [PETTO]).plan.id, 'p1');
  assert.equal(moveSource(WED, {}, [PETTO]), null);
  assert.equal(moveSource(TODAY, { [TODAY]: sess(TODAY, [], { riposo: true }) }, [PETTO]), null);
});

test('buildMove: partenza vuota con spostata_a, arrivo = sessionFromPlan + spostata_da', () => {
  const history = [sess(PAST_TUE, [ex('Panca piana', [fatta(12, 52.5), fatta(10, 57.5)])], { inizio: iso(NOW - 200 * H), fine: iso(NOW - 199 * H) })];
  const r = buildMove(TODAY, WED, TODAY, {}, [PETTO, GAMBE], history, NOW);
  assert.deepEqual(r.from, { data: TODAY, scheda_id: 'p1', scheda_nome: 'Petto', inizio: null, fine: null, riposo: false, nota: '', esercizi: [], spostata_a: WED, spostata_da: null });
  const exp = sessionFromPlan(PETTO, WED, history);
  assert.deepEqual(r.to, { ...exp, spostata_a: null, spostata_da: TODAY });
  assert.equal(r.to.esercizi[0].serie[0].kg, 52.5); // "ultima volta"
  // da una riga scelta con "Cambia scheda": copia degli esercizi con serie non fatte
  const row = sess(TODAY, [ex('Squat', [{ reps: 8, kg: 82.5, fatto: false, ts: null }])], { scheda_id: 'p2', scheda_nome: 'Gambe' });
  const r2 = buildMove(TODAY, THU, TODAY, { [TODAY]: row }, [PETTO], [], NOW);
  assert.equal(r2.to.scheda_nome, 'Gambe');
  assert.deepEqual(r2.to.esercizi[0].serie, [{ reps: 8, kg: 82.5, fatto: false, ts: null }]);
  assert.equal(r2.to.spostata_da, TODAY);
  assert.equal(r2.from.scheda_nome, 'Gambe');
  // non permesso → null
  assert.equal(buildMove(WED, THU, TODAY, {}, [PETTO], [], NOW), null);
});

test('spostamento: stato e percentuale (partenza come il riposo, arrivo voce normale)', () => {
  const r = buildMove(TODAY, WED, TODAY, {}, [PETTO], [], NOW);
  assert.equal(isMovedAway(r.from), true);
  assert.equal(isMovedHere(r.to), true);
  assert.equal(sessionStatus(r.from, NOW), 'spostata');
  assert.equal(isSessionActive(r.from, NOW), false);
  assert.equal(sessionStatus(r.to, NOW), 'da_iniziare');
  assert.deepEqual(workoutPctItem(TODAY, TODAY, r.from, [PETTO], NOW), { total: 0, done: 0 });
  assert.deepEqual(workoutPctItem(WED, TODAY, r.to, [PETTO], NOW), { total: 1, done: 0 });
  // senza la riga il mercoledì non ha voce
  assert.deepEqual(workoutPctItem(WED, TODAY, null, [PETTO], NOW), { total: 0, done: 0 });
});

test('undoMove: partenza sempre, arrivo solo se è ancora suo e non iniziato', () => {
  const r = buildMove(TODAY, WED, TODAY, {}, [PETTO], [], NOW);
  assert.deepEqual(undoMove(TODAY, { [TODAY]: r.from, [WED]: r.to }, NOW), { del: [TODAY, WED], to: WED });
  const started = { ...r.to, inizio: iso(NOW - MIN) };
  assert.deepEqual(undoMove(TODAY, { [TODAY]: r.from, [WED]: started }, NOW), { del: [TODAY], to: WED });
  assert.deepEqual(undoMove(TODAY, { [TODAY]: r.from }, NOW), { del: [TODAY], to: WED });
  assert.deepEqual(undoMove(TODAY, { [TODAY]: r.from, [WED]: { ...r.to, spostata_da: '2026-11-30' } }, NOW), { del: [TODAY], to: WED });
  assert.equal(undoMove(TODAY, {}, NOW), null);
});

test('isMoveOrphan: partenza il cui arrivo non è più suo (eliminato, riposo, altro spostamento)', () => {
  const r = buildMove(TODAY, WED, TODAY, {}, [PETTO], [], NOW);
  assert.equal(isMoveOrphan(TODAY, { [TODAY]: r.from, [WED]: r.to }), false);
  // arrivo iniziato: resta suo
  assert.equal(isMoveOrphan(TODAY, { [TODAY]: r.from, [WED]: { ...r.to, inizio: iso(NOW - MIN) } }), false);
  // arrivo con un'altra scheda scelta (pickPlan mantiene spostata_da): resta suo
  assert.equal(isMoveOrphan(TODAY, { [TODAY]: r.from, [WED]: { ...r.to, scheda_id: 'p2', scheda_nome: 'Gambe' } }), false);
  assert.equal(isMoveOrphan(TODAY, { [TODAY]: r.from }), true); // eliminato (anche dal Coach)
  assert.equal(isMoveOrphan(TODAY, { [TODAY]: r.from, [WED]: { ...r.to, riposo: true } }), true);
  assert.equal(isMoveOrphan(TODAY, { [TODAY]: r.from, [WED]: { ...r.to, spostata_da: null } }), true);
  assert.equal(isMoveOrphan(TODAY, { [TODAY]: r.from, [WED]: { ...r.to, spostata_da: '2026-11-30' } }), true);
  assert.equal(isMoveOrphan(TODAY, { [TODAY]: r.from, [WED]: { ...r.to, spostata_da: null, spostata_a: THU } }), true);
  // non è una partenza
  assert.equal(isMoveOrphan(WED, { [TODAY]: r.from, [WED]: r.to }), false);
  assert.equal(isMoveOrphan(TODAY, {}), false);
  assert.equal(isMoveOrphan(TODAY, null), false);
});

test('moveOriginOf: partenza dell\'arrivo solo se punta ancora qui', () => {
  const r = buildMove(TODAY, WED, TODAY, {}, [PETTO], [], NOW);
  assert.equal(moveOriginOf(WED, { [TODAY]: r.from, [WED]: r.to }), TODAY);
  // anche iniziato (Elimina allenamento sull'arrivo annulla lo spostamento)
  assert.equal(moveOriginOf(WED, { [TODAY]: r.from, [WED]: { ...r.to, inizio: iso(NOW - MIN) } }), TODAY);
  assert.equal(moveOriginOf(WED, { [WED]: r.to }), null); // partenza già annullata
  assert.equal(moveOriginOf(WED, { [TODAY]: { ...r.from, spostata_a: THU }, [WED]: r.to }), null);
  assert.equal(moveOriginOf(TODAY, { [TODAY]: r.from, [WED]: r.to }), null); // non è un arrivo
  assert.equal(moveOriginOf(WED, {}), null);
  assert.equal(moveOriginOf(WED, undefined), null);
});
