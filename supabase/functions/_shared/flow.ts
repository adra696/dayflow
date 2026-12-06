// DayFlow · Flow (nuova UI): l'agente sulle giornate, servito dalla funzione `flow` (supabase/functions/flow).
// Stesso ciclo del Coach (./agent.ts), con in più gli strumenti sulle giornate (impegni, compiti, abitudini, proposta
// della giornata, settimana) che NON scrivono nel database: diventano azioni che applica il client
// (app/src/lib/flow-actions.js). Con il modulo Allenamenti acceso ci sono anche gli strumenti del Coach, tranne
// sposta_allenamento (in Flow lo sposta il client). Messaggi vocali: audio al posto del testo, trascritto da Gemini.

import { clean, json, romeDay, romeToday } from './base.ts';
import {
  type AgentAudio, type AgentBody, type AgentCtx, type CoachNote,
  COACH_MAX_WRITES, COACH_MOVE_DAYS, COACH_NOTE_PROMPT_CHARS, COACH_TOOLS, UUID_RE,
  agentChat, coachDs, coachRunTool, daysFromToday,
} from './agent.ts';
import { clamp, isObj, parseNum } from './schede.js';

// Strumenti sulle giornate: azioni applicate dal client
const FLOW_CONTEXT_CHARS = 16_000; // contesto della giornata mandato dal client, nella systemInstruction
const FLOW_DAYS_AHEAD = 60;      // aggiungi_impegno / aggiungi_compito: da oggi a +60 giorni
const FLOW_HABIT_PAST = 7;       // segna_abitudine: da oggi−7 a oggi
const FLOW_TASKS_MAX = 7;        // compiti per giorno (= MAX_TASKS del client)
const FLOW_ROW_ADD_MAX = 3;      // proponi_giornata: compiti nuovi
const FLOW_ROWS_MAX = 8;         // proponi_giornata: righe
const FLOW_ORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
// Istruzioni di Flow; data, lingua, note e contesto sono aggiunti da flowSystem().
const FLOW_PROMPT = `Sei Flow, l'assistente di DayFlow: un'app per abitudini, compiti del giorno e calendario pensata per persone con ADHD. Parli con una sola persona, l'utente dell'app. Semplicità radicale, niente sensi di colpa, il minimo attrito.

COSA FAI SULLE GIORNATE (gli strumenti non scrivono subito: l'app applica le modifiche e l'utente può annullarle per qualche secondo):
- Un appuntamento, una visita, una scadenza con una data → aggiungi_impegno. Qualcosa da fare in una giornata, senza orario preciso → aggiungi_compito.
- Impegno senza orario: mettilo "tutto il giorno" (ometti ora) e dillo nella risposta ("l'ho messo per tutto il giorno").
- "Ho fatto X" → segna_abitudine con l'id dell'abitudine del CONTESTO. Se nessuna abitudine corrisponde, o ne corrispondono più di una, fai UNA domanda breve invece di indovinare. Saltare un'abitudine (stato saltata) vale solo per quelle settimanali.
- Se una parola sembra sbagliata (dettatura, refuso), scegli il senso più ragionevole; se il dubbio cambia la data o la cosa da fare, chiedi.
- Al massimo 3 compiti nuovi per volta: se l'utente ne elenca di più, aggiungi i più importanti e chiedi degli altri. Un giorno ha al massimo 7 compiti.
- "Cosa faccio oggi?" o "oggi non ce la faccio" → proponi_giornata: poche righe concrete (spostare compiti a un altro giorno, saltare un'abitudine settimanale, spostare un impegno, aggiungere al massimo 3 compiti, spostare l'allenamento). L'utente spunta le righe e le applica lui: nella risposta spiega in una frase il senso della proposta, senza ripetere le righe.
- Togliere un compito o un impegno (di oggi o futuro, non ancora fatto) si fa SOLO con una riga di proponi_giornata (compito_rimuovi, impegno_rimuovi), mai direttamente: quando l'utente chiede di togliere/cancellare qualcosa, o quando alleggerire la giornata richiede di rinunciarci. Se si può spostare, preferisci spostare.
- "Com'è andata la settimana?" → i numeri li mostra l'app; tu chiami riepilogo_settimana con UN solo consiglio pratico e gentile, e nella risposta aggiungi al massimo una frase.
- Usa gli id e i testi del CONTESTO (impegni, compiti, abitudini) quando ti riferisci a cose esistenti. Date sempre YYYY-MM-DD calcolate da OGGI.

COME RISPONDI:
- Nella lingua indicata sotto (LINGUA), in breve, tono caldo e diretto. Mai sensi di colpa, mai prediche: un giorno andato male è normale.
- Testo semplice: niente titoli, grassetti o tabelle; al massimo elenchi con righe che iniziano con "- ".
- Dopo le modifiche dì in poche parole cosa hai fatto (cosa, quale giorno).`;

// Parte di Flow sugli allenamenti (solo con il modulo Allenamenti acceso): gli strumenti del Coach, tranne
// sposta_allenamento, che in Flow è un'azione del client (sposta_allenamento_cliente).
const FLOW_WORKOUT_PROMPT = `ALLENAMENTI:
- Hai anche gli strumenti del personal trainer: storico_allenamenti, schede, cardio, proponi_scheda, modifica_scheda, archivia_scheda, registra_allenamento, registra_cardio, pianifica_cardio, elimina_allenamento e le note (leggi_note, salva_nota, aggiorna_nota, archivia_nota). Prima di proporre schede o carichi consulta storico e note; una scheda nuova entra come proposta.
- Per spostare l'allenamento di un giorno usa sposta_allenamento_cliente (da oggi o da un giorno futuro, arrivo tra 1 e 7 giorni dopo; solo un allenamento non ancora iniziato). Vale solo quella volta.
- elimina_allenamento solo se l'utente l'ha chiesto o confermato. Niente consigli medici.`;

// Azioni di Flow applicate dal client (nessuna scrittura qui); con quelle del Coach finiscono in `azioni`.
type FlowAction =
  | { tipo: 'impegno'; id: string; data: string; titolo: string; ora: string | null; durata: number; tuttoIlGiorno: boolean; tipoEvento: 'impegno' | 'scadenza' }
  | { tipo: 'compito'; id: string; data: string; testo: string }
  | { tipo: 'abitudine'; id: string; data: string; abitudine_id: string; nome: string; stato: 'fatta' | 'saltata' }
  | { tipo: 'allenamento_sposta'; id: string; da: string; a: string; titolo: string }
  | { tipo: 'proposta_giornata'; id: string; data: string; titolo: string; righe: FlowRiga[] }
  | { tipo: 'settimana'; id: string; consiglio: string };
type FlowRiga =
  | { op: 'compito_aggiungi'; data: string; testo: string }
  | { op: 'compito_sposta'; da: string; a: string; testo: string }
  | { op: 'abitudine_salta'; data: string; abitudine_id: string; nome: string }
  | { op: 'impegno_sposta'; evento_id: string; da: string; a: string; ora: string | null }
  | { op: 'allenamento_sposta'; da: string; a: string; titolo: string }
  | { op: 'compito_rimuovi'; data: string; testo: string }
  | { op: 'impegno_rimuovi'; data: string; evento_id: string };
// Contesto della giornata mandato dal client (buildFlowContext in app/src/lib/flow-actions.js), ridotto a ciò che
// serve per validare: abitudini, compiti per giorno, id degli impegni per giorno; added = compiti già aggiunti
// in questo messaggio.
type FlowHabit = { id: string; nome: string; freq: string };
type FlowCtx = { habits: FlowHabit[]; tasks: Map<string, number>; events: Map<string, Set<string>>; added: Map<string, number> };
// Strumenti di Flow sulle giornate (non scrivono: diventano azioni del client, vedi flowRunTool).
const FLOW_DAY_DECLS = [
  {
    name: 'aggiungi_impegno',
    description: 'Aggiunge al calendario un impegno o una scadenza di un giorno (da oggi a +60 giorni). Senza ora = tutto il giorno.',
    parameters: { type: 'OBJECT', properties: {
      data: { type: 'STRING', description: 'Giorno, YYYY-MM-DD.' },
      titolo: { type: 'STRING', description: 'Titolo breve, massimo 120 caratteri.' },
      ora: { type: 'STRING', description: 'Ora di inizio HH:MM (24 ore). Ometti se non è stata detta.' },
      durata: { type: 'INTEGER', description: 'Durata in minuti, da 5 a 1440 (default 60).' },
      scadenza: { type: 'BOOLEAN', description: 'true se è una scadenza (consegna, pagamento) e non un appuntamento.' },
    }, required: ['data', 'titolo'] },
  },
  {
    name: 'aggiungi_compito',
    description: 'Aggiunge un compito alla lista di un giorno (da oggi a +60 giorni; massimo 7 compiti per giorno).',
    parameters: { type: 'OBJECT', properties: {
      data: { type: 'STRING', description: 'Giorno, YYYY-MM-DD.' },
      testo: { type: 'STRING', description: 'Il compito, breve, massimo 120 caratteri.' },
    }, required: ['data', 'testo'] },
  },
  {
    name: 'segna_abitudine',
    description: "Segna un'abitudine del CONTESTO come fatta, o come saltata (solo abitudini settimanali), in un giorno da oggi−7 a oggi.",
    parameters: { type: 'OBJECT', properties: {
      data: { type: 'STRING', description: 'Giorno, YYYY-MM-DD.' },
      abitudine_id: { type: 'STRING', description: "Id dell'abitudine, dal CONTESTO." },
      stato: { type: 'STRING', enum: ['fatta', 'saltata'], description: 'fatta (default) o saltata.' },
    }, required: ['data', 'abitudine_id'] },
  },
  {
    name: 'proponi_giornata',
    description: "Propone come alleggerire o organizzare una giornata: righe che l'utente spunta e applica (anche togliere compiti o impegni). Massimo 8 righe, massimo 3 compiti nuovi.",
    parameters: { type: 'OBJECT', properties: {
      data: { type: 'STRING', description: 'Giorno della proposta, YYYY-MM-DD.' },
      titolo: { type: 'STRING', description: 'Titolo breve della proposta (es. "Giornata più leggera").' },
      righe: { type: 'ARRAY', description: 'Da 1 a 8 righe.', items: { type: 'OBJECT', properties: {
        op: { type: 'STRING', enum: ['compito_aggiungi', 'compito_sposta', 'abitudine_salta', 'impegno_sposta', 'allenamento_sposta', 'compito_rimuovi', 'impegno_rimuovi'] },
        data: { type: 'STRING', description: 'compito_aggiungi, abitudine_salta, compito_rimuovi, impegno_rimuovi: giorno YYYY-MM-DD.' },
        da: { type: 'STRING', description: 'compito_sposta, impegno_sposta, allenamento_sposta: giorno di partenza.' },
        a: { type: 'STRING', description: 'compito_sposta, impegno_sposta, allenamento_sposta: giorno di arrivo.' },
        testo: { type: 'STRING', description: 'compito_aggiungi: il compito nuovo; compito_sposta, compito_rimuovi: il testo del compito esistente.' },
        abitudine_id: { type: 'STRING', description: 'abitudine_salta: id dal CONTESTO (solo settimanali).' },
        evento_id: { type: 'STRING', description: "impegno_sposta, impegno_rimuovi: id dell'impegno dal CONTESTO." },
        ora: { type: 'STRING', description: 'impegno_sposta: nuova ora HH:MM, se cambia.' },
        titolo: { type: 'STRING', description: 'allenamento_sposta: nome della scheda.' },
      }, required: ['op'] } },
    }, required: ['data', 'titolo', 'righe'] },
  },
  {
    name: 'riepilogo_settimana',
    description: "Mostra all'utente i numeri della sua settimana (li calcola l'app) con UN consiglio pratico e gentile.",
    parameters: { type: 'OBJECT', properties: {
      consiglio: { type: 'STRING', description: 'Un solo consiglio, massimo 300 caratteri.' },
    }, required: ['consiglio'] },
  },
];
const FLOW_MOVE_DECL = {
  name: 'sposta_allenamento_cliente',
  description: "Sposta l'allenamento di un giorno (oggi o futuro, non ancora iniziato) a un altro giorno tra 1 e 7 giorni dopo, solo per quella volta.",
  parameters: { type: 'OBJECT', properties: {
    da: { type: 'STRING', description: 'Giorno di partenza, YYYY-MM-DD.' },
    a: { type: 'STRING', description: 'Giorno di arrivo, YYYY-MM-DD.' },
    titolo: { type: 'STRING', description: 'Nome della scheda, se lo conosci.' },
  }, required: ['da', 'a'] },
};
const FLOW_DAY_TOOLS = new Set([...FLOW_DAY_DECLS.map(d => d.name), FLOW_MOVE_DECL.name]);
// Allenamenti accesi: anche gli strumenti del Coach, tranne sposta_allenamento (in Flow lo sposta il client).
function flowTools(allenamenti: boolean) {
  const decls: unknown[] = [...FLOW_DAY_DECLS];
  if (allenamenti) {
    // deno-lint-ignore no-explicit-any
    const coach = (COACH_TOOLS[0].functionDeclarations as any[]).filter(d => d.name !== 'sposta_allenamento');
    decls.push(...coach, FLOW_MOVE_DECL);
  }
  return [{ functionDeclarations: decls }];
}

function flowSystem(notes: CoachNote[], body: FlowBody, allenamenti: boolean) {
  const day = romeDay();
  const lang = typeof body.lang === 'string' && /^[a-z]{2}$/.test(body.lang) ? body.lang : 'it';
  const list = notes.length
    ? notes.map(n => `- [${n.id}] (${n.ambito}) ${n.titolo}: ${clean(n.testo, COACH_NOTE_PROMPT_CHARS)}`).join('\n')
    : '(nessuna nota salvata)';
  let ctx = '{}';
  try { ctx = JSON.stringify(body.contesto ?? {}) ?? '{}'; } catch { /* contesto non serializzabile */ }
  if (ctx.length > FLOW_CONTEXT_CHARS) ctx = ctx.slice(0, FLOW_CONTEXT_CHARS) + '…(tagliato)';
  return `${FLOW_PROMPT}
${allenamenti ? '\n' + FLOW_WORKOUT_PROMPT + '\n' : ''}
OGGI: ${romeToday()} (${day.iso}, giorno ${day.weekday} della settimana).
LINGUA: ${lang} (${lang === 'it' ? 'italiano' : lang === 'en' ? 'English' : lang}): scrivi in questa lingua la risposta e ogni testo che l'utente vedrà (titoli di impegni e compiti, righe delle proposte).

NOTE SALVATE SULL'UTENTE (attive, più recenti prima; l'id è tra parentesi quadre):
${list}

CONTESTO (JSON): giorni da ieri a +7 (oggi sempre, gli altri solo se hanno qualcosa), abitudini attive, i 7 giorni passati.
${ctx}`;
}

// Contesto del client → FlowCtx. Tutto opzionale: un contesto mancante o strano dà liste vuote.
function flowCtxOf(raw: unknown): FlowCtx {
  const out: FlowCtx = { habits: [], tasks: new Map(), events: new Map(), added: new Map() };
  if (!isObj(raw)) return out;
  for (const h of Array.isArray(raw.abitudini) ? raw.abitudini : []) {
    if (isObj(h) && typeof h.id === 'string' && h.id) out.habits.push({ id: h.id, nome: clean(h.nome, 120), freq: String(h.freq ?? '') });
  }
  for (const g of Array.isArray(raw.giorni) ? raw.giorni : []) {
    if (!isObj(g)) continue;
    const ds = coachDs(g.data);
    if (!ds) continue;
    out.tasks.set(ds, Array.isArray(g.compiti) ? g.compiti.length : 0);
    // deno-lint-ignore no-explicit-any
    out.events.set(ds, new Set((Array.isArray(g.impegni) ? g.impegni : []).filter(isObj).map((e: any) => String(e.id ?? ''))));
  }
  return out;
}

// Flow: strumenti sulle giornate (validati sul contesto, nessuna scrittura: un'azione con id per il client) e,
// per tutti gli altri nomi, quelli del Coach.
// deno-lint-ignore no-explicit-any
async function flowRunTool(ctx: AgentCtx<FlowAction>, f: FlowCtx, name: string, args: Record<string, any>): Promise<unknown> {
  if (!FLOW_DAY_TOOLS.has(name)) return await coachRunTool(ctx, name, args);
  if (ctx.azioni.length >= COACH_MAX_WRITES) {
    return { errore: `Limite di ${COACH_MAX_WRITES} modifiche per messaggio raggiunto: riassumi quello che hai fatto e chiedi all'utente di continuare in un nuovo messaggio.` };
  }
  const id = crypto.randomUUID();
  const inRange = (ds: string, from: number, to: number) => { const n = daysFromToday(ds); return n >= from && n <= to; };
  switch (name) {
    case 'aggiungi_impegno': {
      const data = coachDs(args.data), titolo = clean(args.titolo, 120);
      if (!data || !inRange(data, 0, FLOW_DAYS_AHEAD)) return { errore: `data non valida: serve un giorno tra oggi e +${FLOW_DAYS_AHEAD} (YYYY-MM-DD)` };
      if (!titolo) return { errore: 'titolo mancante' };
      const o = typeof args.ora === 'string' && FLOW_ORA_RE.test(args.ora.trim()) ? args.ora.trim() : null;
      const d = Math.round(parseNum(args.durata));
      const durata = Number.isFinite(d) ? clamp(d, 5, 1440) : 60;
      ctx.azioni.push({ tipo: 'impegno', id, data, titolo, ora: o, durata, tuttoIlGiorno: !o, tipoEvento: args.scadenza === true ? 'scadenza' : 'impegno' });
      return { ok: true, data, tutto_il_giorno: !o };
    }
    case 'aggiungi_compito': {
      const data = coachDs(args.data), testo = clean(args.testo, 120);
      if (!data || !inRange(data, 0, FLOW_DAYS_AHEAD)) return { errore: `data non valida: serve un giorno tra oggi e +${FLOW_DAYS_AHEAD} (YYYY-MM-DD)` };
      if (!testo) return { errore: 'testo mancante' };
      const n = (f.tasks.get(data) ?? 0) + (f.added.get(data) ?? 0);
      if (n >= FLOW_TASKS_MAX) return { errore: `il ${data} ha già ${FLOW_TASKS_MAX} compiti: chiedi all'utente quale togliere o proponi un altro giorno` };
      f.added.set(data, (f.added.get(data) ?? 0) + 1);
      ctx.azioni.push({ tipo: 'compito', id, data, testo });
      return { ok: true, data };
    }
    case 'segna_abitudine': {
      const data = coachDs(args.data);
      if (!data || !inRange(data, -FLOW_HABIT_PAST, 0)) return { errore: `data non valida: serve un giorno tra oggi−${FLOW_HABIT_PAST} e oggi` };
      const h = f.habits.find(x => x.id === String(args.abitudine_id ?? ''));
      if (!h) return { errore: "abitudine sconosciuta: usa un id del CONTESTO, o chiedi all'utente quale intende" };
      const stato = args.stato === 'saltata' ? 'saltata' : 'fatta';
      if (stato === 'saltata' && h.freq !== 'settimanale') return { errore: 'si possono saltare solo le abitudini settimanali' };
      ctx.azioni.push({ tipo: 'abitudine', id, data, abitudine_id: h.id, nome: h.nome, stato });
      return { ok: true, data, abitudine: h.nome, stato };
    }
    case 'proponi_giornata': {
      const data = coachDs(args.data);
      if (!data || !inRange(data, -1, FLOW_DAYS_AHEAD)) return { errore: 'data non valida (YYYY-MM-DD, da ieri in poi)' };
      const righe: FlowRiga[] = [], scartate: string[] = [];
      let added = 0;
      for (const r of Array.isArray(args.righe) ? args.righe : []) {
        if (righe.length >= FLOW_ROWS_MAX) { scartate.push(`oltre le ${FLOW_ROWS_MAX} righe`); break; }
        const row = flowRow(r, f);
        if (typeof row === 'string') { scartate.push(row); continue; }
        if (row.op === 'compito_aggiungi' && ++added > FLOW_ROW_ADD_MAX) { scartate.push(`oltre i ${FLOW_ROW_ADD_MAX} compiti nuovi`); continue; }
        righe.push(row);
      }
      if (!righe.length) return { errore: 'nessuna riga valida: ' + (scartate.join('; ') || 'righe mancanti') };
      ctx.azioni.push({ tipo: 'proposta_giornata', id, data, titolo: clean(args.titolo, 120) || 'Proposta per la giornata', righe });
      return { ok: true, righe: righe.length, ...(scartate.length ? { scartate } : {}) };
    }
    case 'riepilogo_settimana': {
      const consiglio = clean(args.consiglio, 300);
      if (!consiglio) return { errore: 'consiglio mancante' };
      ctx.azioni.push({ tipo: 'settimana', id, consiglio });
      return { ok: true };
    }
    case 'sposta_allenamento_cliente': {
      const da = coachDs(args.da), a = coachDs(args.a);
      if (!da || !a) return { errore: 'date non valide (YYYY-MM-DD)' };
      if (daysFromToday(da) < 0) return { errore: 'non si sposta un allenamento passato' };
      const gap = daysFromToday(a) - daysFromToday(da);
      if (gap < 1 || gap > COACH_MOVE_DAYS) return { errore: `il giorno di arrivo deve essere tra 1 e ${COACH_MOVE_DAYS} giorni dopo la partenza` };
      ctx.azioni.push({ tipo: 'allenamento_sposta', id, da, a, titolo: clean(args.titolo, 120) });
      return { ok: true, nota: "lo sposta l'app: se l'allenamento è già iniziato o il giorno non va bene, l'utente lo vedrà sulla card" };
    }
  }
  return { errore: `Strumento sconosciuto: ${name}` };
}
// Riga di proponi_giornata ripulita, o il motivo per cui è scartata (rimandato a Gemini).
function flowRow(r: unknown, f: FlowCtx): FlowRiga | string {
  if (!isObj(r)) return 'riga non valida';
  switch (r.op) {
    case 'compito_aggiungi': {
      const data = coachDs(r.data), testo = clean(r.testo, 120);
      if (!data || daysFromToday(data) < 0 || !testo) return 'compito_aggiungi: data o testo non validi';
      return { op: 'compito_aggiungi', data, testo };
    }
    case 'compito_sposta': {
      const da = coachDs(r.da), a = coachDs(r.a), testo = clean(r.testo, 120);
      if (!da || !a || da === a || daysFromToday(a) < 0 || !testo) return 'compito_sposta: date o testo non validi';
      return { op: 'compito_sposta', da, a, testo };
    }
    case 'abitudine_salta': {
      const data = coachDs(r.data);
      const h = f.habits.find(y => y.id === String(r.abitudine_id ?? ''));
      if (!data || !h || h.freq !== 'settimanale') return "abitudine_salta: serve un'abitudine settimanale del CONTESTO";
      return { op: 'abitudine_salta', data, abitudine_id: h.id, nome: h.nome };
    }
    case 'impegno_sposta': {
      const da = coachDs(r.da), a = coachDs(r.a), evento_id = String(r.evento_id ?? '');
      if (!da || !a || daysFromToday(a) < 0 || !evento_id) return 'impegno_sposta: date o id non validi';
      const ev = f.events.get(da);
      if (ev && !ev.has(evento_id)) return 'impegno_sposta: impegno non trovato nel CONTESTO';
      const ora = typeof r.ora === 'string' && FLOW_ORA_RE.test(r.ora.trim()) ? r.ora.trim() : null;
      return { op: 'impegno_sposta', evento_id, da, a, ora };
    }
    case 'allenamento_sposta': {
      const da = coachDs(r.da), a = coachDs(r.a);
      if (!da || !a || daysFromToday(da) < 0) return 'allenamento_sposta: date non valide';
      const gap = daysFromToday(a) - daysFromToday(da);
      if (gap < 1 || gap > COACH_MOVE_DAYS) return `allenamento_sposta: arrivo tra 1 e ${COACH_MOVE_DAYS} giorni dopo`;
      return { op: 'allenamento_sposta', da, a, titolo: clean(r.titolo, 120) };
    }
    // togliere: solo cose di oggi o future (il client scarta anche quelle già fatte)
    case 'compito_rimuovi': {
      const data = coachDs(r.data), testo = clean(r.testo, 120);
      if (!data || daysFromToday(data) < 0 || !testo) return 'compito_rimuovi: data o testo non validi';
      return { op: 'compito_rimuovi', data, testo };
    }
    case 'impegno_rimuovi': {
      const data = coachDs(r.data), evento_id = String(r.evento_id ?? '');
      if (!data || daysFromToday(data) < 0 || !evento_id) return 'impegno_rimuovi: data o id non validi';
      const ev = f.events.get(data);
      if (ev && !ev.has(evento_id)) return 'impegno_rimuovi: impegno non trovato nel CONTESTO';
      return { op: 'impegno_rimuovi', data, evento_id };
    }
  }
  return 'operazione sconosciuta';
}

// ── vocale di Flow ──
// Il client manda l'audio registrato (MediaRecorder: audio/mp4 su iPhone, webm/ogg altrove) al posto del testo; va a
// Gemini come inlineData nella stessa richiesta del ciclo strumenti (una sola elaborazione, niente trascrizione a parte).
// Gemini restituisce quello che ha capito con lo strumento `trascrizione`, che diventa il testo salvato del messaggio
// utente; l'audio non si salva. Massimo ~60 s (FLOW_AUDIO_MAX_B64 ≈ 2,6 MB di base64, 60 s di mp4 su iPhone ≈ 1,5 MB).
const FLOW_AUDIO_MIMES = ['audio/mp4', 'audio/aac', 'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/wav', 'audio/x-m4a'];
const FLOW_AUDIO_MAX_B64 = 3_500_000;
const FLOW_AUDIO_MAX_MS = 75_000;
function flowAudioOf(raw: unknown): AgentAudio | null | 'bad' {
  if (raw == null) return null;
  if (!isObj(raw)) return 'bad';
  const mime = String(raw.mime ?? '').split(';')[0].trim().toLowerCase();
  const data = typeof raw.data === 'string' ? raw.data : '';
  const ms = Math.max(0, Math.min(FLOW_AUDIO_MAX_MS, Math.round(Number(raw.ms) || 0)));
  if (!FLOW_AUDIO_MIMES.includes(mime) || !data || data.length > FLOW_AUDIO_MAX_B64 || !/^[A-Za-z0-9+/=]+$/.test(data.slice(0, 200))) return 'bad';
  return { mime, data, ms };
}
const FLOW_TRANSCRIPT_DECL = {
  name: 'trascrizione',
  description: "Messaggio vocale: chiamalo per primo, una volta sola, con le parole esatte che l'utente ha detto (corrette solo nella punteggiatura). Diventa il testo del messaggio nella chat.",
  parameters: { type: 'OBJECT', properties: { testo: { type: 'STRING', description: "Quello che ha detto l'utente, nella sua lingua" } }, required: ['testo'] },
};
const FLOW_AUDIO_PROMPT = `MESSAGGIO VOCALE: l'ultimo messaggio dell'utente è un audio. Prima chiama \`trascrizione\` con quello che ha detto, poi rispondi e usa gli strumenti come per un messaggio scritto. Se l'audio è vuoto o non si capisce, trascrivi quello che riesci (anche "") e chiedi di ripetere. Parole che suonano simili ("scena"/"cena") vanno lette nel senso della frase; un'ora non detta resta senza ora.`;

// Riga di "Fatto:" per le azioni di Flow, quando Gemini non scrive nulla.
function flowFallbackLine(a: FlowAction) {
  switch (a.tipo) {
    case 'impegno': return `- «${a.titolo}» in calendario il ${a.data}${a.ora ? ' alle ' + a.ora : ' (tutto il giorno)'}`;
    case 'compito': return `- compito «${a.testo}» il ${a.data}`;
    case 'abitudine': return `- «${a.nome}» ${a.stato} il ${a.data}`;
    case 'allenamento_sposta': return `- allenamento${a.titolo ? ' «' + a.titolo + '»' : ''} dal ${a.da} al ${a.a}`;
    case 'proposta_giornata': return `- proposta «${a.titolo}»: scegli le righe da applicare`;
    case 'settimana': return `- ${a.consiglio}`;
  }
}

// Corpo della richiesta: { text | audio, model?, lang, oggi, allenamenti, conversazione?, contesto }.
type FlowBody = AgentBody & {
  lang?: unknown; oggi?: unknown; allenamenti?: unknown; conversazione?: unknown; contesto?: unknown;
  audio?: unknown; // messaggio vocale: { mime, data (base64), ms }
};
// Conversazione = uuid valido, altrimenti null (= le righe di prima); allenamenti solo se il client li ha accesi.
function flowChat(userId: string, token: string, body: FlowBody) {
  const conv = typeof body.conversazione === 'string' && UUID_RE.test(body.conversazione) ? body.conversazione : null;
  const allenamenti = body.allenamenti !== false;
  const audio = flowAudioOf(body.audio);
  if (audio === 'bad') return Promise.resolve(json({ error: { message: 'audio non valido (formato o durata)' } }, 400));
  const tools = flowTools(allenamenti);
  // deno-lint-ignore no-explicit-any
  if (audio) (tools[0].functionDeclarations as any[]).push(FLOW_TRANSCRIPT_DECL);
  const f = flowCtxOf(body.contesto);
  return agentChat<FlowAction>(userId, token, body, {
    kind: 'flow', conv, tools, audio, fallbackLine: flowFallbackLine,
    system: notes => flowSystem(notes, body, allenamenti) + (audio ? '\n\n' + FLOW_AUDIO_PROMPT : ''),
    runTool: (ctx, name, args) => flowRunTool(ctx, f, name, args),
  });
}

export { flowChat };
export type { FlowBody };
