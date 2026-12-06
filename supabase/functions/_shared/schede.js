// Schede di allenamento: validazione e regole condivise fra l'app e le Edge Function.
// Unica copia di PLAN_LIMITS, normalizePlan, validatePlan, planForDay, lastExercise e sessionFromPlan (e delle
// funzioni di base che usano). La importano:
//   - js/allenamenti-data.js (vecchia app, e la nuova UI con @legacy) che le riesporta;
//   - supabase/functions/_shared/agent.ts (strumenti del Coach e di Flow su Deno).
// Per questo è JavaScript puro (niente DOM, rete, localStorage né import) con i tipi in JSDoc: Deno li legge con
// `deno check`, Node e Vite li ignorano. Forme dei dati: vedi l'intestazione di js/allenamenti-data.js.
//
// I giorni sono 'YYYY-MM-DD' locali e si confrontano come stringhe. Tutte le funzioni restituiscono oggetti nuovi e
// non modificano l'input.

/**
 * @typedef {{ reps: number, kg: number }} SerieScheda
 * @typedef {{ id: string, nome: string, gruppo: string | null, recupero: number, nota: string, serie: SerieScheda[] }} EsercizioScheda
 * @typedef {{ id?: any, user_id?: any, nome: string, giorni: number[], esercizi: EsercizioScheda[], stato: string,
 *   fonte: string, nota_coach: string | null, created_at?: any, updated_at?: any }} Scheda
 * @typedef {{ reps: number, kg: number, fatto: boolean, ts: null }} SerieSessione
 * @typedef {{ id: string, nome: string, gruppo: string | null, recupero: number, nota: string, serie: SerieSessione[] }} EsercizioSessione
 * @typedef {{ data: string, scheda_id: any, scheda_nome: string, inizio: null, fine: null, riposo: boolean,
 *   nota: string | null, esercizi: EsercizioSessione[] }} SessioneNuova
 */

const PLAN_LIMITS = Object.freeze({
  nome: 80,            // caratteri del nome della scheda (e di ogni esercizio)
  esercizi: 20,        // esercizi per scheda
  serie: 10,           // serie per esercizio
  repsMax: 100,        // ripetizioni: interi 0..100
  kgMax: 500,          // kg: 0..500 a passi di 0,25 (62,5 e 62,25 ammessi)
  kgStep: 0.25,
  recuperoMax: 600,    // recupero: interi 0..600 secondi
  recuperoDefault: 90,
  gruppo: 20,          // caratteri dell'etichetta di superserie
  nota: 500,           // caratteri della nota di un esercizio
  notaCoach: 2000      // caratteri della nota del Coach su una proposta
});
const PLAN_STATI = ['attiva', 'proposta', 'archiviata'];
const PLAN_FONTI = ['app', 'coach'];

/** @type {(v: number, a: number, b: number) => number} */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** @type {(v: unknown) => v is Record<string, any>} */
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
/** @type {(n: number, a: number, b: number) => boolean} */
const isIntIn = (n, a, b) => Number.isInteger(n) && n >= a && n <= b;

// Orario → ms (o null): stringa ISO, numero in ms (anche come stringa di cifre) o Date.
/** @param {unknown} v @returns {number | null} */
function toMs(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v instanceof Date) { const t = v.getTime(); return Number.isFinite(t) ? t : null; }
  if (typeof v === 'string') {
    const s = v.trim();
    const t = /^\d+$/.test(s) ? Number(s) : Date.parse(s);
    return Number.isFinite(t) ? t : null;
  }
  return null;
}

// Numero da un campo: accetta numeri e stringhe con la virgola decimale ("62,5"); altrimenti NaN.
/** @param {unknown} v @returns {number} */
function parseNum(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    const s = v.trim().replace(',', '.');
    return s === '' ? NaN : Number(s);
  }
  return NaN;
}

// Ripetizioni: intero 0..100; valore non numerico → fallback.
/** @param {unknown} v @param {number} [fallback] @returns {number} */
function normReps(v, fallback = 0) {
  const n = parseNum(v);
  return Number.isFinite(n) ? clamp(Math.round(n), 0, PLAN_LIMITS.repsMax) : fallback;
}
// Kg: 0..500 arrotondato a 0,25; valore non numerico → fallback.
/** @param {unknown} v @param {number} [fallback] @returns {number} */
function normKg(v, fallback = 0) {
  const n = parseNum(v);
  if (!Number.isFinite(n)) return fallback;
  return clamp(Math.round(n / PLAN_LIMITS.kgStep) * PLAN_LIMITS.kgStep, 0, PLAN_LIMITS.kgMax);
}
/** @type {(n: number) => boolean} */
const isKg = n => Number.isFinite(n) && n >= 0 && n <= PLAN_LIMITS.kgMax &&
  Math.abs(n / PLAN_LIMITS.kgStep - Math.round(n / PLAN_LIMITS.kgStep)) < 1e-9;
// Recupero in secondi: intero 0..600; mancante o non numerico → 90.
/** @param {unknown} v @returns {number} */
function normRecupero(v) {
  const n = parseNum(v);
  return Number.isFinite(n) ? clamp(Math.round(n), 0, PLAN_LIMITS.recuperoMax) : PLAN_LIMITS.recuperoDefault;
}

// Nome di esercizio per i confronti: minuscole, senza accenti, spazi singoli, senza spazi ai bordi.
// "  Pànca   PIANA " → "panca piana".
/** @param {unknown} nome @returns {string} */
function normName(nome) {
  if (nome == null) return '';
  return String(nome).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

// Testo su una riga (nomi): spazi compressi, tagliato a max caratteri.
/** @type {(v: unknown, max: number) => string} */
const cleanLine = (v, max) => (typeof v === 'string' || typeof v === 'number')
  ? String(v).replace(/\s+/g, ' ').trim().slice(0, max) : '';
// Testo libero (note): solo trim, tagliato a max caratteri.
/** @type {(v: unknown, max: number) => string} */
const cleanText = (v, max) => typeof v === 'string' ? v.trim().slice(0, max) : '';

const DS_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// Giorno della settimana di 'YYYY-MM-DD': 1 = lunedì … 7 = domenica; null se la data non è
// valida. La data è costruita in ora locale a mezzogiorno: niente slittamenti da fuso o ora legale.
/** @param {unknown} ds @returns {number | null} */
function weekdayOf(ds) {
  const m = DS_RE.exec(typeof ds === 'string' ? ds : '');
  if (!m) return null;
  const y = +m[1], mo = +m[2] - 1, d = +m[3];
  const dt = new Date(y, mo, d, 12);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo || dt.getDate() !== d) return null; // 2026-02-30
  return ((dt.getDay() + 6) % 7) + 1;
}


// true se la scheda a è più recente di b: updated_at, poi created_at, poi id (per un esito stabile).
/** @param {Record<string, any>} a @param {Record<string, any>} b @returns {boolean} */
function newerPlan(a, b) {
  const ua = toMs(a.updated_at) ?? toMs(a.created_at) ?? 0;
  const ub = toMs(b.updated_at) ?? toMs(b.created_at) ?? 0;
  if (ua !== ub) return ua > ub;
  const ca = toMs(a.created_at) ?? 0, cb = toMs(b.created_at) ?? 0;
  if (ca !== cb) return ca > cb;
  return String(a.id ?? '') > String(b.id ?? '');
}

// Scheda attiva assegnata al giorno ds (per giorno della settimana), o null.
// Se per errore più schede attive condividono il giorno vince la più recente.
/** @param {unknown} plans @param {string} ds @returns {Record<string, any> | null} */
function planForDay(plans, ds) {
  const wd = weekdayOf(ds);
  if (!wd || !Array.isArray(plans)) return null;
  let best = null;
  for (const p of plans) {
    if (!isObj(p) || p.stato !== 'attiva' || !Array.isArray(p.giorni)) continue;
    if (!p.giorni.some(g => parseNum(g) === wd)) continue;
    if (!best || newerPlan(p, best)) best = p;
  }
  return best;
}

// Giorni: interi 1..7, unici, ordinati (i valori non validi sono scartati).
/** @param {unknown} v @returns {number[]} */
function normGiorni(v) {
  if (!Array.isArray(v)) return [];
  const set = new Set(v.map(parseNum).filter(n => isIntIn(n, 1, 7)));
  return [...set].sort((a, b) => a - b);
}

/** @type {(v: unknown) => string} */
const cleanId = v => (typeof v === 'string' || typeof v === 'number') ? String(v).trim().slice(0, 40) : '';

// Esercizi di una scheda: forma e limiti; id unici (gli id validi restano, i mancanti o doppi
// diventano e1, e2… non ancora usati).
/** @param {unknown} list @returns {EsercizioScheda[]} */
function normExercises(list) {
  const raw = Array.isArray(list) ? list.slice(0, PLAN_LIMITS.esercizi) : [];
  const used = new Set();
  const ids = raw.map(e => {
    const id = cleanId(isObj(e) ? e.id : null);
    if (!id || used.has(id)) return '';
    used.add(id);
    return id;
  });
  let k = 1;
  return raw.map((e, i) => {
    const src = isObj(e) ? e : {};
    let id = ids[i];
    if (!id) { while (used.has('e' + k)) k++; id = 'e' + k; used.add(id); }
    const serie = (Array.isArray(src.serie) ? src.serie.slice(0, PLAN_LIMITS.serie) : []).map(s => {
      const r = isObj(s) ? s : {};
      return { reps: normReps(r.reps), kg: normKg(r.kg) };
    });
    return {
      id,
      nome: cleanLine(src.nome, PLAN_LIMITS.nome),
      gruppo: cleanLine(src.gruppo, PLAN_LIMITS.gruppo) || null,
      recupero: normRecupero(src.recupero),
      nota: cleanText(src.nota, PLAN_LIMITS.nota),
      serie
    };
  });
}

// Scheda normalizzata (oggetto nuovo con SOLO le colonne di workout_plans, pronto per l'upsert):
// testi ripuliti e tagliati, giorni 1..7 unici ordinati, al massimo 20 esercizi e 10 serie,
// reps intere 0..100, kg 0..500 arrotondati a 0,25 (anche "62,5"), recupero 0..600 (default 90),
// gruppo testo o null, stato/fonte validi (default 'attiva'/'app'). id, user_id, created_at e
// updated_at passano solo se presenti. Non inventa i dati che mancano: nome vuoto, scheda senza
// esercizi o esercizio senza serie restano tali e validatePlan() li segnala.
/** @param {unknown} p @returns {Scheda} */
function normalizePlan(p) {
  const src = isObj(p) ? p : {};
  const out = {};
  for (const k of ['id', 'user_id']) if (src[k] != null && src[k] !== '') out[k] = src[k];
  out.nome = cleanLine(src.nome, PLAN_LIMITS.nome);
  out.giorni = normGiorni(src.giorni);
  out.esercizi = normExercises(src.esercizi);
  out.stato = PLAN_STATI.includes(src.stato) ? src.stato : 'attiva';
  out.fonte = PLAN_FONTI.includes(src.fonte) ? src.fonte : 'app';
  out.nota_coach = cleanText(src.nota_coach, PLAN_LIMITS.notaCoach) || null;
  for (const k of ['created_at', 'updated_at']) if (src[k] != null && src[k] !== '') out[k] = src[k];
  return out;
}

// Controllo di una scheda così com'è (editor dell'app, proposte del Coach): { ok, errors[] }
// con messaggi in italiano. Sono errori: nome vuoto o > 80, giorni fuori 1..7 o non interi,
// nessun esercizio o più di 20, esercizio senza nome, senza serie o con più di 10 serie,
// reps non intere o fuori 0..100, kg fuori 0..500 o non a passi di 0,25, recupero non intero o
// fuori 0..600, gruppo non testo, stato/fonte sconosciuti, testi oltre i limiti.
// NON sono errori (li sistema normalizePlan): giorni doppi o in disordine, recupero mancante
// (→ 90), kg mancante (→ 0, corpo libero), gruppo '' (→ null), numeri scritti come testo ("62,5").
/** @param {unknown} p @returns {{ ok: boolean, errors: string[] }} */
function validatePlan(p) {
  const L = PLAN_LIMITS;
  if (!isObj(p)) return { ok: false, errors: ['Scheda mancante'] };
  const errors = [];

  const nome = typeof p.nome === 'string' ? p.nome.trim() : '';
  if (!nome) errors.push('Nome della scheda mancante');
  else if (nome.length > L.nome) errors.push(`Nome della scheda troppo lungo (massimo ${L.nome} caratteri)`);

  if (p.giorni != null) {
    if (!Array.isArray(p.giorni) || p.giorni.some(g => !isIntIn(parseNum(g), 1, 7))) {
      errors.push('Giorni: solo numeri interi da 1 (lunedì) a 7 (domenica)');
    }
  }
  if (p.stato != null && !PLAN_STATI.includes(p.stato)) errors.push(`Stato non valido: ammessi ${PLAN_STATI.join(', ')}`);
  if (p.fonte != null && !PLAN_FONTI.includes(p.fonte)) errors.push(`Fonte non valida: ammesse ${PLAN_FONTI.join(', ')}`);
  if (p.nota_coach != null) {
    if (typeof p.nota_coach !== 'string') errors.push('Nota del coach: deve essere un testo');
    else if (p.nota_coach.trim().length > L.notaCoach) errors.push(`Nota del coach troppo lunga (massimo ${L.notaCoach} caratteri)`);
  }

  if (!Array.isArray(p.esercizi) || !p.esercizi.length) {
    errors.push('Serve almeno un esercizio');
    return { ok: false, errors };
  }
  if (p.esercizi.length > L.esercizi) errors.push(`Troppi esercizi: massimo ${L.esercizi}`);

  p.esercizi.forEach((e, i) => {
    if (!isObj(e)) { errors.push(`Esercizio ${i + 1}: formato non valido`); return; }
    const en = typeof e.nome === 'string' ? e.nome.trim() : '';
    const tag = `Esercizio ${i + 1}${en ? ` (${en.slice(0, 40)})` : ''}`;
    if (!en) errors.push(`${tag}: nome mancante`);
    else if (en.length > L.nome) errors.push(`${tag}: nome troppo lungo (massimo ${L.nome} caratteri)`);
    if (e.gruppo != null) {
      if (typeof e.gruppo !== 'string') errors.push(`${tag}: il gruppo di superserie deve essere un testo o null`);
      else if (e.gruppo.trim().length > L.gruppo) errors.push(`${tag}: gruppo troppo lungo (massimo ${L.gruppo} caratteri)`);
    }
    if (e.recupero != null && !isIntIn(parseNum(e.recupero), 0, L.recuperoMax)) {
      errors.push(`${tag}: recupero in secondi, intero da 0 a ${L.recuperoMax}`);
    }
    if (e.nota != null) {
      if (typeof e.nota !== 'string') errors.push(`${tag}: la nota deve essere un testo`);
      else if (e.nota.trim().length > L.nota) errors.push(`${tag}: nota troppo lunga (massimo ${L.nota} caratteri)`);
    }
    if (!Array.isArray(e.serie) || !e.serie.length) { errors.push(`${tag}: serve almeno una serie`); return; }
    if (e.serie.length > L.serie) errors.push(`${tag}: massimo ${L.serie} serie`);
    e.serie.forEach((s, j) => {
      const st = `${tag}, serie ${j + 1}`;
      if (!isObj(s)) { errors.push(`${st}: formato non valido`); return; }
      if (!isIntIn(parseNum(s.reps), 0, L.repsMax)) errors.push(`${st}: ripetizioni intere da 0 a ${L.repsMax}`);
      if (s.kg != null && !isKg(parseNum(s.kg))) errors.push(`${st}: kg da 0 a ${L.kgMax}, a passi di 0,25`);
    });
  });

  return { ok: errors.length === 0, errors };
}

/** @type {(s: unknown) => boolean} */
const isDone = s => isObj(s) && !!s.fatto;

// Ultima occorrenza dell'esercizio (stesso normName) con almeno una serie fatta, nella sessione
// più recente con data < beforeDs (beforeDs assente = tutte): { session, esercizio } o null.
// Se nella stessa sessione l'esercizio compare più volte vale il primo con serie fatte.
/** @param {unknown} nome @param {unknown} sessions @param {string} [beforeDs]
 *  @returns {{ session: Record<string, any>, esercizio: Record<string, any> } | null} */
function lastExercise(nome, sessions, beforeDs) {
  const key = normName(nome);
  if (!key || !Array.isArray(sessions)) return null;
  let best = null;
  for (const s of sessions) {
    if (!isObj(s) || typeof s.data !== 'string' || !Array.isArray(s.esercizi)) continue;
    if (beforeDs && !(s.data < beforeDs)) continue;
    if (best && s.data <= best.session.data) continue;
    const e = s.esercizi.find(x => isObj(x) && normName(x.nome) === key && Array.isArray(x.serie) && x.serie.some(isDone));
    if (e) best = { session: s, esercizio: e };
  }
  return best;
}

// Nuova sessione del giorno ds copiata dalla scheda (la scheda passa da normalizePlan, quindi
// recupero di default, gruppo e limiti valgono anche qui). Ogni serie è precompilata con reps e kg
// della serie nella STESSA POSIZIONE dello stesso esercizio (normName) nell'ultima sessione prima
// di ds in cui era stato fatto, se quella serie era fatta; altrimenti con il target della scheda.
// Tutte le serie partono con fatto: false, ts: null. Senza id: lo crea il database (l'upsert va
// su (user_id, data)). plan null → sessione libera senza esercizi.
/** @param {unknown} plan @param {string} ds @param {unknown} history @returns {SessioneNuova} */
function sessionFromPlan(plan, ds, history) {
  const p = normalizePlan(plan);
  return {
    data: ds,
    scheda_id: p.id ?? null,
    scheda_nome: p.nome,
    inizio: null,
    fine: null,
    riposo: false,
    nota: '',
    esercizi: p.esercizi.map(e => {
      const last = lastExercise(e.nome, history, ds);
      const prev = last ? last.esercizio.serie : [];
      return {
        id: e.id, nome: e.nome, gruppo: e.gruppo, recupero: e.recupero, nota: e.nota,
        serie: e.serie.map((s, i) => {
          const ps = isDone(prev[i]) ? prev[i] : null;
          return {
            reps: ps ? normReps(ps.reps, s.reps) : s.reps,
            kg: ps ? normKg(ps.kg, s.kg) : s.kg,
            fatto: false,
            ts: null
          };
        })
      };
    })
  };
}
export {
  PLAN_LIMITS, PLAN_STATI, PLAN_FONTI,
  clamp, isObj, isIntIn, toMs, parseNum, normReps, normKg, isKg, normRecupero, normName, cleanLine, cleanText,
  weekdayOf, newerPlan, planForDay, normGiorni, normExercises, normalizePlan, validatePlan,
  isDone, lastExercise, sessionFromPlan
};
