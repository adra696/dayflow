// Allenamenti: funzioni pure (niente DOM, rete né localStorage).
// Le usano la schermata Allenamenti, calcPct (via hook da state.js) e, in fase 2, il Coach.
// Design: docs/allenamenti-design.md §2-3.
//
// Forme dei dati:
//   scheda    { id, nome, giorni: [1..7], esercizi: [esercizio], stato, fonte, nota_coach,
//               created_at, updated_at }            giorni: 1 = lunedì … 7 = domenica
//   esercizio { id, nome, gruppo: testo|null, recupero: secondi, nota, serie: [{ reps, kg }] }
//               gruppo uguale su esercizi consecutivi = superserie (solo visiva)
//   sessione  { data: 'YYYY-MM-DD', scheda_id, scheda_nome, inizio, fine, riposo, nota,
//               esercizi: [esercizio con serie { reps, kg, fatto, ts }], updated_at,
//               spostata_a, spostata_da }   (spostamento di un giorno, sql/08: date o null)
// Orari (inizio, fine, ts, created_at, updated_at): stringhe ISO delle colonne timestamptz;
// si accettano anche numeri in ms e Date. I giorni sono 'YYYY-MM-DD' locali e si confrontano
// come stringhe. Tutte le funzioni restituiscono oggetti nuovi e non modificano l'input.
//
// Schede (PLAN_LIMITS, normalizePlan, validatePlan, planForDay, sessionFromPlan…) e le funzioni di base che usano
// vivono in supabase/functions/_shared/schede.js, l'unica copia condivisa con le Edge Function (Coach e Flow):
// si importano da lì e si riesportano qui sotto, quindi chi importa questo modulo non cambia.

import {
  PLAN_LIMITS, isObj, toMs, parseNum, normReps, normKg, normName, cleanLine, cleanText,
  weekdayOf, planForDay, normalizePlan, validatePlan, isDone, lastExercise, sessionFromPlan
} from '../supabase/functions/_shared/schede.js';

// Una sessione senza "Termina" si considera chiusa 2 ore dopo l'ultima serie fatta.
const AUTO_END_MS = 2 * 3600 * 1000;

// Marcatore restituito da effectiveEnd() per una sessione iniziata, con 0 serie fatte e più
// vecchia di AUTO_END_MS: chiusa ma NON fatta. È una stringa (quindi "vera"): per sapere se
// una sessione è fatta usa sessionStatus() === 'finita' o typeof fine === 'number'.
const ABBANDONATA = 'abbandonata';

// ── Valori di base ─────────────────────────────────────────────────────────

const p2 = n => String(n).padStart(2, '0');

const nowMs = now => toMs(now) ?? Date.now();

// Kg con la virgola italiana, al massimo 2 decimali: 62.5 → "62,5", 50 → "50".
function fmtKg(kg) {
  const n = parseNum(kg);
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100).replace('.', ',') : '';
}

// ── Date ───────────────────────────────────────────────────────────────────

// 'YYYY-MM-DD' locale di un istante in ms (default di "oggi" in workoutPctItem).
function localDs(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}

// ── Schede ─────────────────────────────────────────────────────────────────

// Superserie: per ogni esercizio null (da solo) | 'inizio' | 'centro' | 'fine', in base al
// gruppo uguale sugli esercizi vicini. Un gruppo che nessun vicino condivide non è superserie.
function supersetMarks(esercizi) {
  const list = Array.isArray(esercizi) ? esercizi : [];
  const g = list.map(e => cleanLine(isObj(e) ? e.gruppo : null, PLAN_LIMITS.gruppo) || null);
  return g.map((x, i) => {
    if (!x) return null;
    const prev = i > 0 && g[i - 1] === x;
    const next = i < g.length - 1 && g[i + 1] === x;
    return prev && next ? 'centro' : prev ? 'fine' : next ? 'inizio' : null;
  });
}

// ── Sessioni ───────────────────────────────────────────────────────────────

function doneSets(session) {
  const out = [];
  const ex = isObj(session) && Array.isArray(session.esercizi) ? session.esercizi : [];
  for (const e of ex) if (isObj(e) && Array.isArray(e.serie)) for (const s of e.serie) if (isDone(s)) out.push(s);
  return out;
}

// "Ultima volta" per un esercizio: { data, serie: [{ reps, kg }] } con le sole serie fatte, in
// ordine, dalla sessione più recente prima di beforeDs che lo contiene; null se non c'è.
function lastTimeFor(nomeEsercizio, sessions, beforeDs) {
  const last = lastExercise(nomeEsercizio, sessions, beforeDs);
  if (!last) return null;
  return {
    data: last.session.data,
    serie: last.esercizio.serie.filter(isDone).map(s => ({ reps: normReps(s.reps), kg: normKg(s.kg) }))
  };
}

// "50×12 · 55×10 · 60×8" (kg×reps, kg con la virgola: "62,5×8"). Serie a corpo libero (0 kg):
// solo le ripetizioni ("12"). Accetta il risultato di lastTimeFor() o un array di serie; null → ''.
function formatLastTime(x) {
  const serie = Array.isArray(x) ? x : isObj(x) && Array.isArray(x.serie) ? x.serie : [];
  return serie.filter(isObj).map(s => {
    const reps = normReps(s.reps);
    const kg = parseNum(s.kg);
    return Number.isFinite(kg) && kg > 0 ? `${fmtKg(kg)}×${reps}` : `${reps}`;
  }).join(' · ');
}

// Inizio della sessione in ms: inizio, o (dati incompleti) il primo orario di una serie fatta.
function startMs(session) {
  const t = toMs(session.inizio);
  if (t != null) return t;
  let first = null;
  for (const s of doneSets(session)) { const x = toMs(s.ts); if (x != null && (first == null || x < first)) first = x; }
  return first;
}

// Fine effettiva in lettura (nessuna scrittura sul database):
//   - null            → nessuna sessione, riposo, non iniziata (né inizio né serie fatte) o in corso;
//   - numero (ms)     → fine esplicita ("Termina"), oppure ora dell'ultima serie fatta se è passata
//                       da più di AUTO_END_MS (chiusura automatica);
//   - ABBANDONATA     → iniziata, 0 serie fatte e inizio più vecchio di AUTO_END_MS: chiusa ma non fatta.
// Una fine esplicita vale anche con 0 serie fatte ("Termina" è una scelta dell'utente).
// Serie fatte senza orario: l'ultima attività è il più recente tra inizio e updated_at.
function effectiveEnd(session, now) {
  if (!isObj(session) || session.riposo) return null;
  const t = nowMs(now);
  const inizio = toMs(session.inizio);
  const done = doneSets(session);
  if (inizio == null && !done.length) return null;
  const fine = toMs(session.fine);
  if (fine != null) return fine;
  if (!done.length) return inizio + AUTO_END_MS < t ? ABBANDONATA : null;
  let last = null;
  for (const s of done) { const x = toMs(s.ts); if (x != null && (last == null || x > last)) last = x; }
  if (last == null) {
    const u = toMs(session.updated_at);
    last = inizio != null && u != null ? Math.max(inizio, u) : (inizio ?? u);
  }
  if (last == null) return null;
  return last + AUTO_END_MS < t ? last : null;
}

// Stato di una sessione: 'nessuna' (null) | 'riposo' | 'spostata' (giorno di partenza di uno spostamento:
// riga con spostata_a, sql/08) | 'da_iniziare' (riga senza inizio né serie fatte, es. scheda scelta con
// "Cambia scheda" o arrivo di uno spostamento) | 'in_corso' | 'finita' | 'abbandonata'.
function sessionStatus(session, now) {
  if (!isObj(session)) return 'nessuna';
  if (session.riposo) return 'riposo';
  if (isMovedAway(session)) return 'spostata';
  const end = effectiveEnd(session, now);
  if (end === ABBANDONATA) return 'abbandonata';
  if (end != null) return 'finita';
  if (toMs(session.inizio) == null && !doneSets(session).length) return 'da_iniziare';
  return 'in_corso';
}

// true se la sessione è in corso (iniziata e senza fine effettiva): cronometro, apertura automatica.
function isSessionActive(session, now) {
  return sessionStatus(session, now) === 'in_corso';
}

// Voce "allenamento" della percentuale del giorno: { total, done } (0/0 = nessuna voce).
//   riposo, spostata (partenza)    → 0/0  (lo spostamento conta come il riposo: niente colpa)
//   finita                         → 1/1
//   in corso                       → 1/0
//   passato (ds < oggi), altrimenti → 0/0  (abbandonata, non iniziata o senza sessione: il
//                                           passato non si riscrive e non pesa)
//   oggi/futuro, abbandonata       → 1/0  (si può ancora allenarsi: una serie fatta la riapre)
//   oggi/futuro, da iniziare       → 1/0 se la riga ha una scheda o esercizi, se no come senza sessione
//   oggi/futuro, senza sessione    → 1/0 se c'è una scheda attiva per quel giorno, se no 0/0
// todayDs mancante → la data locale di now.
function workoutPctItem(ds, todayDs, session, plans, now) {
  const t = nowMs(now);
  const today = typeof todayDs === 'string' && todayDs ? todayDs : localDs(t);
  const st = sessionStatus(session, t);
  if (st === 'riposo' || st === 'spostata') return { total: 0, done: 0 };
  if (st === 'finita') return { total: 1, done: 1 };
  if (st === 'in_corso') return { total: 1, done: 0 };
  if (typeof ds !== 'string' || ds < today) return { total: 0, done: 0 };
  if (st === 'abbandonata') return { total: 1, done: 0 };
  const chosen = st === 'da_iniziare' &&
    (session.scheda_id != null || (Array.isArray(session.esercizi) && session.esercizi.length > 0));
  return chosen || planForDay(plans, ds) ? { total: 1, done: 0 } : { total: 0, done: 0 };
}

// Riepilogo di una sessione: { serieFatte, serieTotali, durataMs, volumeKg }.
// durataMs = inizio → fine effettiva (null se non c'è: in corso, abbandonata, non iniziata);
// volumeKg = somma di reps × kg delle serie fatte (2 decimali).
function sessionStats(session, now) {
  let serieTotali = 0, serieFatte = 0, volume = 0;
  const ex = isObj(session) && Array.isArray(session.esercizi) ? session.esercizi : [];
  for (const e of ex) {
    if (!isObj(e) || !Array.isArray(e.serie)) continue;
    for (const s of e.serie) {
      serieTotali++;
      if (!isDone(s)) continue;
      serieFatte++;
      const reps = parseNum(s.reps), kg = parseNum(s.kg);
      if (Number.isFinite(reps) && Number.isFinite(kg)) volume += reps * kg;
    }
  }
  const end = isObj(session) ? effectiveEnd(session, now) : null;
  const start = isObj(session) ? startMs(session) : null;
  const durataMs = typeof end === 'number' && start != null ? Math.max(0, end - start) : null;
  return { serieFatte, serieTotali, durataMs, volumeKg: Math.round(volume * 100) / 100 };
}

// ── Spostare un allenamento (sql/08, docs/allenamenti-design.md §4c) ───────
// Partenza: riga { spostata_a: arrivo, esercizi: [], riposo: false, inizio: null } con scheda_id/scheda_nome
// della scheda spostata (per l'etichetta). Arrivo: riga non iniziata con la scheda spostata + spostata_da.
// Una volta sola: la settimana dopo i due giorni tornano alle loro schede. Le stesse regole valgono nel Coach
// (sposta_allenamento in supabase/functions/_shared/agent.ts: tenere allineato).

const MOVE_MAX_DAYS = 7; // l'arrivo è tra partenza + 1 e partenza + 7

const isDs = v => weekdayOf(v) != null;
// 'YYYY-MM-DD' + n giorni (ora locale a mezzogiorno: niente slittamenti da ora legale); data non valida → ''.
function addDays(ds, n) {
  if (!isDs(ds)) return '';
  const [y, m, d] = ds.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n, 12);
  return `${dt.getFullYear()}-${p2(dt.getMonth() + 1)}-${p2(dt.getDate())}`;
}
function isMovedAway(s) { return isObj(s) && isDs(s.spostata_a); }
function isMovedHere(s) { return isObj(s) && isDs(s.spostata_da); }

// Scheda che si sposta dal giorno ds: la riga non iniziata con esercizi (es. "Cambia scheda", o un arrivo), se no la
// scheda attiva di quel giorno della settimana. { kind: 'row', row } | { kind: 'plan', plan } | null.
function moveSource(ds, sessions, plans) {
  const s = isObj(sessions) ? sessions[ds] : null;
  if (isObj(s) && !s.riposo && !isMovedAway(s) && sessionStatus(s) === 'da_iniziare' &&
    Array.isArray(s.esercizi) && s.esercizi.length) return { kind: 'row', row: s };
  if (isObj(s) && (s.riposo || isMovedAway(s))) return null;
  const plan = planForDay(plans, ds);
  return plan ? { kind: 'plan', plan } : null;
}

// Si può spostare l'allenamento da fromDs a toDs? { ok, error } (error in italiano, per l'utente e per il Coach).
// Partenza: niente sessione iniziata (in corso, finita o abbandonata), non già spostata, non riposo, non già
// arrivo di un altro spostamento, con una scheda da spostare. Arrivo: tra partenza + 1 e partenza + 7, non nel
// passato rispetto a oggi, senza sessione iniziata, non già arrivo di un altro spostamento né spostato altrove.
// Un arrivo con riposo o con una scheda scelta e non iniziata viene sostituito (solo per quel giorno).
function moveCheck(fromDs, toDs, todayDs, sessions, plans, now) {
  const no = error => ({ ok: false, error });
  if (!isDs(fromDs) || !isDs(toDs)) return no('Data non valida');
  if (!(toDs > fromDs) || toDs > addDays(fromDs, MOVE_MAX_DAYS)) return no(`Si sposta solo a uno dei ${MOVE_MAX_DAYS} giorni successivi`);
  if (isDs(todayDs) && toDs < todayDs) return no('Il giorno di arrivo è già passato');
  const ss = isObj(sessions) ? sessions : {};
  const from = ss[fromDs], to = ss[toDs];
  const stF = sessionStatus(from, now);
  if (stF === 'spostata') return no('Questo allenamento è già spostato: annulla prima lo spostamento');
  if (stF === 'riposo') return no('Giorno di riposo: non c\'è un allenamento da spostare');
  if (stF === 'in_corso' || stF === 'finita' || stF === 'abbandonata') return no('Allenamento già iniziato: non si può spostare');
  if (isMovedHere(from)) return no('Questo allenamento è già arrivato da un altro giorno: annulla prima quello spostamento');
  if (!moveSource(fromDs, ss, plans)) return no('Nessuna scheda da spostare in questo giorno');
  const stT = sessionStatus(to, now);
  if (stT === 'in_corso' || stT === 'finita' || stT === 'abbandonata') return no('Quel giorno c\'è già un allenamento iniziato');
  if (stT === 'spostata') return no('Anche l\'allenamento di quel giorno è spostato: annulla prima quello spostamento');
  if (isMovedHere(to)) return no('Quel giorno ha già un allenamento spostato da un altro giorno');
  return { ok: true, error: null };
}

// Le due righe dello spostamento { from, to } (da salvare con upsert su (user_id, data)), o null se moveCheck dice no.
// history = sessioni per il "ultima volta" (sessionFromPlan). La riga di arrivo da una riga di partenza ne copia gli
// esercizi (serie non fatte); da una scheda è sessionFromPlan(scheda, arrivo, history).
function buildMove(fromDs, toDs, todayDs, sessions, plans, history, now) {
  if (!moveCheck(fromDs, toDs, todayDs, sessions, plans, now).ok) return null;
  const src = moveSource(fromDs, sessions, plans);
  let to;
  if (src.kind === 'plan') to = sessionFromPlan(src.plan, toDs, history);
  else {
    const r = src.row;
    to = {
      data: toDs, scheda_id: r.scheda_id ?? null, scheda_nome: r.scheda_nome || '',
      inizio: null, fine: null, riposo: false, nota: '',
      esercizi: r.esercizi.filter(isObj).map(e => Object.assign({}, e, {
        serie: (Array.isArray(e.serie) ? e.serie : []).filter(isObj).map(s => ({ reps: normReps(s.reps), kg: normKg(s.kg), fatto: false, ts: null }))
      }))
    };
  }
  to.spostata_a = null; to.spostata_da = fromDs;
  const from = {
    data: fromDs, scheda_id: to.scheda_id, scheda_nome: to.scheda_nome,
    inizio: null, fine: null, riposo: false, nota: '', esercizi: [],
    spostata_a: toDs, spostata_da: null
  };
  return { from, to };
}

// "Annulla spostamento" dalla partenza fromDs: giorni da cancellare { del: [ds…] } (la partenza; l'arrivo solo se
// è ancora l'arrivo di questo spostamento e non è iniziato) o null se fromDs non è spostato. Cancellata la riga,
// i giorni tornano alle schede della settimana.
function undoMove(fromDs, sessions, now) {
  const ss = isObj(sessions) ? sessions : {};
  const from = ss[fromDs];
  if (!isMovedAway(from)) return null;
  const del = [fromDs];
  const to = ss[from.spostata_a];
  if (isObj(to) && to.spostata_da === fromDs && sessionStatus(to, now) === 'da_iniziare') del.push(from.spostata_a);
  return { del, to: from.spostata_a };
}

// Partenza fromDs rimasta "spostata" verso un giorno che non è più il suo arrivo: la riga di arrivo manca (eliminata,
// anche dal Coach o da un altro dispositivo), è a riposo, è spostata altrove o arriva da un altro giorno. false se
// fromDs non è una partenza. Un arrivo già iniziato resta suo (non è orfana).
function isMoveOrphan(fromDs, sessions) {
  const ss = isObj(sessions) ? sessions : {};
  const from = ss[fromDs];
  if (!isMovedAway(from)) return false;
  const to = ss[from.spostata_a];
  return !(isObj(to) && to.spostata_da === fromDs && !to.riposo && !isMovedAway(to));
}

// Partenza dell'arrivo toDs: la data di partenza se la riga di toDs ha spostata_da e quella partenza punta ancora a
// toDs (spostata_a), se no null. Per riposo/eliminazione dell'arrivo: si annulla anche il segno sulla partenza.
function moveOriginOf(toDs, sessions) {
  const ss = isObj(sessions) ? sessions : {};
  const to = ss[toDs];
  if (!isMovedHere(to)) return null;
  const from = ss[to.spostata_da];
  return isMovedAway(from) && from.spostata_a === toDs ? to.spostata_da : null;
}

// ── Cardio ─────────────────────────────────────────────────────────────────
// Riga cardio_logs: { id, data, tipo, min, km, kcal, nota, fonte, stato, created_at }.
// stato 'fatto' (svolto) | 'previsto' (pianificato, sql/07); righe vecchie o di cache senza stato = 'fatto'.

const CARDIO_LIMITS = Object.freeze({ tipo: 40, nota: 300 });

function cardioStato(c) { return isObj(c) && c.stato === 'previsto' ? 'previsto' : 'fatto'; }
const isCardioDone = c => isObj(c) && cardioStato(c) === 'fatto';

// Cardio di un giorno (ds) diviso in { fatti, previsti }, nell'ordine dell'elenco. ds assente = tutti i giorni.
function splitCardio(list, ds) {
  const fatti = [], previsti = [];
  for (const c of Array.isArray(list) ? list : []) {
    if (!isObj(c) || (ds != null && c.data !== ds)) continue;
    (cardioStato(c) === 'previsto' ? previsti : fatti).push(c);
  }
  return { fatti, previsti };
}

// Stato da mostrare: 'fatto' | 'previsto' (oggi o futuro) | 'non_fatto' (previsto di un giorno passato).
function cardioPlanStatus(c, todayDs) {
  if (cardioStato(c) === 'fatto') return 'fatto';
  return typeof c.data === 'string' && typeof todayDs === 'string' && c.data < todayDs ? 'non_fatto' : 'previsto';
}

// Modulo cardio dell'app → campi della riga, o null se vuoto (né tipo, né minuti, né km).
// f = { tipo, min, km, kcal, nota } come testi; min/kcal interi ≥ 0, km ≥ 0 a 2 decimali (anche "5,5"),
// tipo ≤ 40, nota ≤ 300. stato 'previsto' → kcal null (non si prevedono).
function cardioFromForm(f, stato = 'fatto') {
  const src = isObj(f) ? f : {};
  const int = v => { const n = parseNum(v); return Number.isFinite(n) && n >= 0 ? Math.round(n) : null; };
  const kmN = parseNum(src.km);
  const row = {
    tipo: cleanLine(src.tipo, CARDIO_LIMITS.tipo),
    min: int(src.min),
    km: Number.isFinite(kmN) && kmN >= 0 ? Math.round(kmN * 100) / 100 : null,
    kcal: stato === 'previsto' ? null : int(src.kcal),
    nota: cleanText(src.nota, CARDIO_LIMITS.nota),
    stato: stato === 'previsto' ? 'previsto' : 'fatto'
  };
  if (!row.tipo && row.min == null && row.km == null) return null;
  return row;
}

// ── Timer ──────────────────────────────────────────────────────────────────

// Recupero: endsAt = ora di fine (ms o ISO, salvata in localStorage) → { ms, secs, done, overSecs }:
// ms/secs che mancano (secs arrotondati per eccesso, come un countdown), done se è finito,
// overSecs = da quanti secondi è finito ("Recupero finito da 40 s"). endsAt non valido → null.
function restRemaining(endsAt, now) {
  const end = toMs(endsAt);
  if (end == null) return null;
  const diff = end - nowMs(now);
  return {
    ms: Math.max(0, diff),
    secs: Math.max(0, Math.ceil(diff / 1000)),
    done: diff <= 0,
    overSecs: diff < 0 ? Math.floor(-diff / 1000) : 0
  };
}

// Durata da cronometro: "m:ss" sotto l'ora, "h:mm:ss" sopra (secondi per difetto; negativo → 0).
function fmtClock(ms) {
  const tot = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  const h = Math.floor(tot / 3600), m = Math.floor((tot % 3600) / 60), s = tot % 60;
  return h ? `${h}:${p2(m)}:${p2(s)}` : `${m}:${p2(s)}`;
}

export {
  AUTO_END_MS, ABBANDONATA, PLAN_LIMITS,
  toMs, parseNum, normReps, normKg, fmtKg, normName, weekdayOf,
  planForDay, normalizePlan, validatePlan, supersetMarks,
  lastTimeFor, formatLastTime, sessionFromPlan,
  effectiveEnd, sessionStatus, isSessionActive, workoutPctItem, sessionStats,
  MOVE_MAX_DAYS, addDays, isMovedAway, isMovedHere, moveSource, moveCheck, buildMove, undoMove, isMoveOrphan, moveOriginOf,
  CARDIO_LIMITS, cardioStato, isCardioDone, splitCardio, cardioPlanStatus, cardioFromForm,
  restRemaining, fmtClock
};
