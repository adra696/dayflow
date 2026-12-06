// DayFlow · agente con strumenti, comune al Coach (generate-feed, mode 'coach') e a Flow (funzione flow).
// Ciclo Gemini con function calling (agentChat), strumenti su allenamenti, cardio e note (coachRunTool), letture e
// scritture con un client che usa il JWT dell'utente (RLS attive). Le schede passano da ./schede.js, la stessa copia
// che usa l'app (js/allenamenti-data.js).

import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import {
  ADMIN, API, CORS, MODEL, MODEL_RE, SB_ANON, SB_URL, type Usage, clean, json, romeDay, romeParts, romeToday, sleep, waitUntil,
} from './base.ts';
import { callGemini, thinkingConfig } from './gemini.ts';
import {
  PLAN_LIMITS, PLAN_STATI, clamp, cleanLine, cleanText, isObj, normExercises, normKg, normName, normReps,
  normalizePlan, parseNum, planForDay, sessionFromPlan, validatePlan,
} from './schede.js';

// Coach (Allenamenti)
const MAX_COACH_PER_HOUR = 30;   // messaggi a utente (più il tetto al giorno in base.ts)
const COACH_TEXT_MAX = 2000;     // caratteri del messaggio dell'utente
const COACH_HISTORY = 30;        // battute precedenti mandate a Gemini
const COACH_NOTES_MAX = 50;      // note attive nella systemInstruction
const COACH_NOTE_PROMPT_CHARS = 800; // testo di ogni nota nella systemInstruction (intero con leggi_note)
const COACH_MAX_ROUNDS = 5;      // giri di strumenti per messaggio, poi una risposta senza strumenti
const COACH_MAX_PROPOSALS = 3;   // proposte di scheda per messaggio
const COACH_MAX_WRITES = 10;     // scritture per messaggio (proposte, schede, allenamenti, cardio, note)
const COACH_PAST_DAYS = 365;     // registra_allenamento / registra_cardio: al massimo un anno fa
const COACH_PLAN_DAYS = 120;     // pianifica_cardio: al massimo fra 120 giorni
const COACH_CARDIO_AHEAD = 30;   // lo strumento cardio mostra anche i previsti fino a +30 giorni
const COACH_WORKOUT_HOUR = 18;   // registra_allenamento senza orario: inizio alle 18:00 (Roma)
const COACH_WORKOUT_MIN = 60;    // durata di default in minuti
const COACH_CALL_TIMEOUT = 60_000;
const COACH_DEADLINE_MS = 80_000; // oltre, niente altri strumenti: si chiede subito la risposta
const COACH_TEMPERATURE = 0.6;
const COACH_SESSIONS_MAX = 60;   // sessioni restituite da storico_allenamenti
const COACH_MOVE_DAYS = 7;       // sposta_allenamento: arrivo tra partenza + 1 e partenza + 7 (= MOVE_MAX_DAYS del client)
const COACH_HISTORY_PREFILL = 120; // sposta_allenamento: sessioni lette per precompilare le serie ("ultima volta")
// Istruzioni del Coach (mode 'coach'); data di oggi e note salvate sono aggiunte da coachSystem().
const COACH_PROMPT = `Sei il personal trainer di DayFlow, un'app per abitudini e allenamenti. Parli con una sola persona, l'utente dell'app.

COME LAVORI:
- Prima di proporre una scheda o dei carichi consulta le note salvate e lo storico con gli strumenti (storico_allenamenti, schede, cardio, leggi_note). Non inventare dati: se uno strumento non restituisce nulla, dillo.
- Progressione dei carichi basata su quanto l'utente ha fatto davvero (le ultime serie FATTE nello storico), non sui valori previsti dalla scheda.
- Una scheda NUOVA entra come PROPOSTA (strumento proponi_scheda): l'utente la vede in Allenamenti → Schede e decide se accettarla. Dillo quando ne proponi una. Se uno strumento restituisce errori, correggi e riprova.
- Puoi modificare una scheda esistente (modifica_scheda, scrive subito) e archiviarla (archivia_scheda): "eliminare" una scheda = archiviarla, resta recuperabile in Schede con Riattiva. Prima di archiviare una scheda o di cambiare i giorni di una scheda attiva chiedi conferma, a meno che l'utente non te l'abbia chiesto esplicitamente. Usa gli id restituiti dallo strumento schede.
- Puoi registrare allenamenti già svolti (registra_allenamento: aggiunge esercizi e serie alla sessione del giorno, non cancella nulla), cardio svolto (registra_cardio) e pianificare il cardio di un giorno (pianifica_cardio: oggi o in futuro).
- Puoi spostare l'allenamento di un giorno a un altro, una volta sola (sposta_allenamento): "oggi non posso, spostalo a domani" → sposta_allenamento da oggi a domani. Vale solo per quel giorno: la scheda del giorno di arrivo viene sostituita solo quella volta e la settimana dopo tutto torna normale. Il giorno di partenza diventa "spostato" (non pesa sulla percentuale, come il riposo). Il cardio non si sposta: si registra o si pianifica a parte (registra_cardio, pianifica_cardio). Non si sposta un allenamento già iniziato.
- Puoi eliminare la sessione di un giorno (elimina_allenamento: le serie segnate si perdono, il cardio resta) SOLO se l'utente te l'ha chiesto esplicitamente o l'ha confermato dopo che gliel'hai chiesto. Il cardio non si cancella: se l'utente lo chiede, spiegagli come farlo nell'app.
- Date sempre nel formato YYYY-MM-DD, calcolate a partire da OGGI (sotto). Niente allenamenti o cardio svolti con date future.
- Dopo ogni scrittura riassumi in breve cosa hai fatto (cosa, quale giorno, quale scheda).
- Salva come nota (salva_nota) i fatti stabili utili in futuro: obiettivi, infortuni, preferenze, attrezzatura, disponibilità di tempo e giorni. Se una nota esistente è superata aggiornala (aggiorna_nota) o archiviala (archivia_nota) invece di crearne un doppione. Non salvare chiacchiere o cose che valgono solo oggi.
- Niente consigli medici: per dolori, infortuni o problemi di salute suggerisci di sentire un medico o un fisioterapista.

COME RISPONDI:
- In italiano, in breve, con tono diretto e incoraggiante, senza sensi di colpa.
- Testo semplice: niente markdown pesante (niente titoli, grassetti o tabelle); al massimo elenchi con righe che iniziano con "- ".
- Pesi in kg, ripetizioni come "kg×ripetizioni" (es. 60×8). Giorni della settimana: 1 = lunedì … 7 = domenica.`;

// ── Coach ──────────────────────────────────────────────────────────────────
// body: { mode: 'coach', text (1..2000 caratteri), model? } → 200 { testo, azioni, messaggi, model }
// + header x-dayflow-model. Gemini con function calling, ciclo strumenti lato server (max
// COACH_MAX_ROUNDS giri, poi una risposta senza strumenti). Tabelle coach/workout/cardio lette e
// scritte con un client che usa il JWT dell'utente (RLS attive, niente service role); feed_runs
// resta su admin. I due messaggi vanno in coach_messages solo se Gemini risponde: se fallisce non
// si salva nulla (il client ripropone il testo), ma le scritture degli strumenti già fatte restano.
// Errori: 400 testo mancante/troppo lungo, 503 'dayflow-coach-off' (manca sql/06-coach.sql),
// 500 SUPABASE_ANON_KEY mancante, errori di Gemini con il loro status ({ error: { message } }).

// Scritture (v39, docs/allenamenti-design.md §4b): oltre a proposte e note il Coach modifica/archivia schede,
// registra allenamenti (aggiunge alla sessione del giorno) e cardio svolto, pianifica cardio (stato 'previsto',
// serve sql/07-coach-poteri.sql). Massimo COACH_MAX_WRITES scritture riuscite per messaggio (= azioni).
// v40 (§4c): sposta_allenamento (due righe come il client, serve sql/08-sposta-allenamenti.sql) ed
// elimina_allenamento (delete della riga del giorno, solo su richiesta o conferma esplicita dell'utente).
type CoachNote = { id: string; ambito: string; titolo: string; testo: string };
type CoachAction =
  | { tipo: 'proposta'; id: string; titolo: string }
  | { tipo: 'nota'; id: string; titolo: string; op: 'salvata' | 'aggiornata' | 'archiviata' }
  | { tipo: 'scheda'; id: string; titolo: string; op: 'modificata' | 'archiviata' }
  | { tipo: 'allenamento'; id: string; data: string; titolo: string; op?: 'eliminato' }
  | { tipo: 'spostamento'; id: string; da: string; a: string; titolo: string }
  | { tipo: 'cardio'; id: string; data: string; titolo: string; op: 'registrato' | 'previsto' };
// Contesto di un messaggio. A = azioni in più di chi usa il ciclo (Flow: quelle applicate dal client): gli strumenti
// del Coach ci aggiungono solo CoachAction, quindi vedono `azioni` come una lista in cui si scrive e basta.
type AgentCtx<A = never> = { db: SupabaseClient; userId: string; notes: CoachNote[]; azioni: (CoachAction | A)[]; proposals: number };
type CoachCtx = Omit<AgentCtx, 'azioni'> & { azioni: { push(a: CoachAction): number; readonly length: number } };
const COACH_WRITE_TOOLS = new Set(['proponi_scheda', 'salva_nota', 'aggiorna_nota', 'archivia_nota',
  'modifica_scheda', 'archivia_scheda', 'registra_allenamento', 'registra_cardio', 'pianifica_cardio',
  'sposta_allenamento', 'elimina_allenamento']);
class CoachOff extends Error {}

const COACH_AMBITI = ['allenamento', 'nutrizione', 'generale'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Strumenti per Gemini (tipi dello schema in maiuscolo). I limiti numerici sono nelle descrizioni:
// i valori sono comunque ripuliti da coachRunTool.
const COACH_SET = {
  type: 'OBJECT',
  properties: {
    reps: { type: 'INTEGER', description: 'Ripetizioni, intero da 0 a 100.' },
    kg: { type: 'NUMBER', description: 'Carico in kg da 0 a 500 a passi di 0,25 (0 = corpo libero).' },
  },
  required: ['reps', 'kg'],
};
const COACH_PLAN_EX = {
  type: 'OBJECT',
  properties: {
    nome: { type: 'STRING', description: 'Nome dell\'esercizio, massimo 80 caratteri.' },
    gruppo: { type: 'STRING', description: 'Etichetta di superserie (massimo 20 caratteri): esercizi CONSECUTIVI con lo stesso gruppo formano una superserie. Ometti se non è una superserie.' },
    recupero: { type: 'INTEGER', description: 'Recupero dopo ogni serie, in secondi, da 0 a 600 (default 90).' },
    nota: { type: 'STRING', description: 'Indicazioni di esecuzione, massimo 500 caratteri.' },
    serie: { type: 'ARRAY', description: 'Da 1 a 10 serie.', items: COACH_SET },
  },
  required: ['nome', 'serie'],
};
const COACH_TOOLS = [{ functionDeclarations: [
  {
    name: 'storico_allenamenti',
    description: 'Sessioni di allenamento registrate negli ultimi N giorni, dalla più vecchia alla più recente: data, scheda, riposo, durata in minuti, nota e per ogni esercizio le serie FATTE davvero ("kg×ripetizioni") e quante erano previste. Usalo prima di proporre carichi o progressioni.',
    parameters: { type: 'OBJECT', properties: {
      giorni: { type: 'INTEGER', description: 'Quanti giorni indietro guardare, da 1 a 120 (default 28).' },
    } },
  },
  {
    name: 'schede',
    description: 'Schede di allenamento dell\'utente con esercizi, gruppo di superserie, recupero in secondi e serie (ripetizioni e kg). Senza stato: quelle attive e le proposte in attesa.',
    parameters: { type: 'OBJECT', properties: {
      stato: { type: 'STRING', enum: ['attiva', 'proposta', 'archiviata'], description: 'Solo le schede in questo stato.' },
    } },
  },
  {
    name: 'cardio',
    description: `Attività cardio degli ultimi N giorni e quelle previste fino a ${COACH_CARDIO_AHEAD} giorni da oggi: id, data, stato ("fatto" = svolta, "previsto" = pianificata; un previsto con data passata non è stato fatto), tipo, minuti, km, kcal, nota.`,
    parameters: { type: 'OBJECT', properties: {
      giorni: { type: 'INTEGER', description: 'Quanti giorni indietro guardare, da 1 a 120 (default 28).' },
    } },
  },
  {
    name: 'proponi_scheda',
    description: 'Crea una PROPOSTA di scheda: l\'utente la vede in Allenamenti → Schede e decide se accettarla (accettandola diventa attiva e sostituisce le schede attive negli stessi giorni). Massimo 3 per messaggio. Se la risposta contiene "errore", correggi e riprova.',
    parameters: {
      type: 'OBJECT',
      properties: {
        nome: { type: 'STRING', description: 'Nome della scheda, massimo 80 caratteri (es. "Gambe B").' },
        giorni: { type: 'ARRAY', items: { type: 'INTEGER' }, description: 'Giorni della settimana: 1 = lunedì … 7 = domenica.' },
        esercizi: { type: 'ARRAY', description: 'Da 1 a 20 esercizi, nell\'ordine di esecuzione.', items: COACH_PLAN_EX },
        nota: { type: 'STRING', description: 'Spiegazione per l\'utente: perché questa scheda e come progredire. Massimo 2000 caratteri.' },
      },
      required: ['nome', 'giorni', 'esercizi', 'nota'],
    },
  },
  {
    name: 'modifica_scheda',
    description: 'Modifica SUBITO una scheda attiva o una proposta (non le archiviate). Passa solo i campi da cambiare; esercizi, se passato, sostituisce l\'elenco intero (ripeti anche quelli che restano). Se una scheda attiva prende un giorno di un\'altra scheda attiva, il giorno viene tolto all\'altra. Se la risposta contiene "errore", correggi e riprova.',
    parameters: {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING', description: 'id della scheda (dallo strumento schede).' },
        nome: { type: 'STRING', description: 'Nuovo nome, massimo 80 caratteri.' },
        giorni: { type: 'ARRAY', items: { type: 'INTEGER' }, description: 'Nuovi giorni della settimana: 1 = lunedì … 7 = domenica.' },
        esercizi: { type: 'ARRAY', description: 'Nuovo elenco completo, da 1 a 20 esercizi, nell\'ordine di esecuzione.', items: COACH_PLAN_EX },
        nota: { type: 'STRING', description: 'Nuova nota del Coach sulla scheda (sostituisce quella di prima), massimo 2000 caratteri.' },
      },
      required: ['id'],
    },
  },
  {
    name: 'archivia_scheda',
    description: 'Archivia una scheda (è il modo di "eliminarla"): sparisce dai giorni della settimana ma resta tra le archiviate, recuperabile in app con Riattiva.',
    parameters: { type: 'OBJECT', properties: { id: { type: 'STRING', description: 'id della scheda.' } }, required: ['id'] },
  },
  {
    name: 'registra_allenamento',
    description: `Registra un allenamento GIÀ SVOLTO in un giorno (oggi o fino a ${COACH_PAST_DAYS} giorni fa, mai nel futuro). Se quel giorno c'è già una sessione AGGIUNGE: serie in coda a un esercizio con lo stesso nome, esercizi nuovi in fondo; ciò che c'era non cambia. Le serie risultano fatte.`,
    parameters: {
      type: 'OBJECT',
      properties: {
        data: { type: 'STRING', description: 'Giorno, formato YYYY-MM-DD.' },
        esercizi: {
          type: 'ARRAY',
          description: 'Da 1 a 20 esercizi svolti.',
          items: {
            type: 'OBJECT',
            properties: {
              nome: { type: 'STRING', description: 'Nome dell\'esercizio, massimo 80 caratteri (usa lo stesso nome della scheda se c\'è).' },
              serie: { type: 'ARRAY', description: 'Da 1 a 10 serie svolte.', items: COACH_SET },
            },
            required: ['nome', 'serie'],
          },
        },
        scheda_nome: { type: 'STRING', description: 'Nome da dare alla sessione se quel giorno non ce n\'è una (default "Registrato dal Coach").' },
        minuti: { type: 'INTEGER', description: `Durata in minuti, da 1 a 600 (default ${COACH_WORKOUT_MIN}).` },
        nota: { type: 'STRING', description: 'Nota sulla sessione, massimo 500 caratteri.' },
      },
      required: ['data', 'esercizi'],
    },
  },
  {
    name: 'sposta_allenamento',
    description: `Sposta l'allenamento (la scheda) di un giorno a un altro, UNA VOLTA SOLA: il giorno "da" diventa "spostato" (non pesa sulla percentuale, come il riposo) e il giorno "a" fa quella scheda al posto della sua, solo quella volta. "da" = oggi o un giorno futuro, senza allenamento già iniziato; "a" = da 1 a ${COACH_MOVE_DAYS} giorni dopo "da", senza allenamento già iniziato e senza un altro spostamento. Il cardio non si sposta.`,
    parameters: {
      type: 'OBJECT',
      properties: {
        da: { type: 'STRING', description: 'Giorno di partenza, formato YYYY-MM-DD (oggi o futuro).' },
        a: { type: 'STRING', description: `Giorno di arrivo, formato YYYY-MM-DD (da 1 a ${COACH_MOVE_DAYS} giorni dopo "da").` },
      },
      required: ['da', 'a'],
    },
  },
  {
    name: 'elimina_allenamento',
    description: 'Elimina la sessione di allenamento di un giorno (serie segnate comprese; il cardio di quel giorno resta). Irreversibile: usalo SOLO se l\'utente l\'ha chiesto esplicitamente o l\'ha confermato. Su un giorno "spostato" annulla lo spostamento dal lato della partenza.',
    parameters: {
      type: 'OBJECT',
      properties: { data: { type: 'STRING', description: 'Giorno, formato YYYY-MM-DD.' } },
      required: ['data'],
    },
  },
  {
    name: 'registra_cardio',
    description: `Registra un'attività cardio GIÀ SVOLTA (oggi o fino a ${COACH_PAST_DAYS} giorni fa, mai nel futuro).`,
    parameters: {
      type: 'OBJECT',
      properties: {
        data: { type: 'STRING', description: 'Giorno, formato YYYY-MM-DD.' },
        tipo: { type: 'STRING', description: 'Tipo, massimo 40 caratteri (es. "Corsa", "Bici", "Camminata").' },
        min: { type: 'INTEGER', description: 'Minuti, da 0 a 1440.' },
        km: { type: 'NUMBER', description: 'Chilometri, da 0 a 1000.' },
        kcal: { type: 'INTEGER', description: 'Kcal, da 0 a 20000.' },
        nota: { type: 'STRING', description: 'Nota, massimo 300 caratteri.' },
      },
      required: ['data', 'tipo'],
    },
  },
  {
    name: 'pianifica_cardio',
    description: `Pianifica un'attività cardio per oggi o un giorno futuro (al massimo fra ${COACH_PLAN_DAYS} giorni): l'utente la vede in Allenamenti → Oggi come "Previsto" e la segna fatta quando la svolge.`,
    parameters: {
      type: 'OBJECT',
      properties: {
        data: { type: 'STRING', description: 'Giorno, formato YYYY-MM-DD.' },
        tipo: { type: 'STRING', description: 'Tipo, massimo 40 caratteri (es. "Corsa").' },
        min: { type: 'INTEGER', description: 'Minuti previsti, da 0 a 1440.' },
        km: { type: 'NUMBER', description: 'Chilometri previsti, da 0 a 1000.' },
        nota: { type: 'STRING', description: 'Indicazioni (ritmo, zona…), massimo 300 caratteri.' },
      },
      required: ['data', 'tipo'],
    },
  },
  {
    name: 'leggi_note',
    description: 'Note salvate su questo utente, testo completo, più recenti prima.',
    parameters: { type: 'OBJECT', properties: {
      ambito: { type: 'STRING', enum: COACH_AMBITI, description: 'Solo le note di questo ambito.' },
      archiviate: { type: 'BOOLEAN', description: 'true per includere anche le note archiviate.' },
    } },
  },
  {
    name: 'salva_nota',
    description: 'Salva una nuova nota stabile sull\'utente (obiettivi, infortuni, preferenze, attrezzatura, disponibilità). Se esiste già una nota sullo stesso tema usa aggiorna_nota.',
    parameters: {
      type: 'OBJECT',
      properties: {
        ambito: { type: 'STRING', enum: COACH_AMBITI, description: 'Default "generale".' },
        titolo: { type: 'STRING', description: 'Titolo breve, massimo 120 caratteri.' },
        testo: { type: 'STRING', description: 'Contenuto, massimo 4000 caratteri.' },
      },
      required: ['ambito', 'titolo', 'testo'],
    },
  },
  {
    name: 'aggiorna_nota',
    description: 'Sostituisce il testo (e se serve il titolo) di una nota esistente.',
    parameters: {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING', description: 'id della nota (quello tra parentesi quadre).' },
        testo: { type: 'STRING', description: 'Nuovo testo completo, massimo 4000 caratteri.' },
        titolo: { type: 'STRING', description: 'Nuovo titolo, massimo 120 caratteri (facoltativo).' },
      },
      required: ['id', 'testo'],
    },
  },
  {
    name: 'archivia_nota',
    description: 'Archivia una nota superata: non sarà più nel contesto (non viene cancellata).',
    parameters: { type: 'OBJECT', properties: { id: { type: 'STRING', description: 'id della nota.' } }, required: ['id'] },
  },
] }];

// Tabella mancante (sql/05 o sql/06 non eseguito)?
function isMissingTable(err: { code?: string; message?: string } | null | undefined) {
  if (!err) return false;
  return err.code === '42P01' || err.code === 'PGRST205' || /does not exist|could not find the table/i.test(err.message ?? '');
}
const coachDays = (v: unknown) => { const n = Math.round(parseNum(v)); return Number.isFinite(n) ? clamp(n, 1, 120) : 28; };
const kgTxt = (v: unknown) => String(Math.round(normKg(v) * 100) / 100);

function coachClient(token: string) {
  return createClient(SB_URL, SB_ANON, {
    global: { headers: { Authorization: 'Bearer ' + token } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// Cronologia (ultime COACH_HISTORY battute, in ordine) e note attive. CoachOff se manca lo SQL 06.
// conv (solo Flow): undefined = tutte le righe (Coach); uuid = quella conversazione; null = righe senza
// conversazione. Senza la colonna (SQL 09, 42703) si rilegge senza filtro e convOk = false. Va controllato prima
// di isMissingTable, che per "column … does not exist" direbbe tabella mancante.
async function coachLoadContext(db: SupabaseClient, conv?: string | null) {
  const readMsgs = (filtered: boolean) => {
    let q = db.from('coach_messages').select('ruolo, testo, created_at');
    if (filtered) q = conv ? q.eq('conversazione', conv) : q.is('conversazione', null);
    return q.order('created_at', { ascending: false }).limit(COACH_HISTORY);
  };
  let convOk = conv !== undefined;
  let [msgs, notes] = await Promise.all([
    readMsgs(convOk),
    db.from('coach_notes').select('id, ambito, titolo, testo').eq('archiviata', false).order('updated_at', { ascending: false }).limit(COACH_NOTES_MAX),
  ]);
  if (convOk && isMissingColumn(msgs.error, 'conversazione')) { convOk = false; msgs = await readMsgs(false); }
  for (const r of [msgs, notes]) {
    if (isMissingTable(r.error)) throw new CoachOff('dayflow-coach-off');
    if (r.error) throw new Error('coach: ' + r.error.message);
  }
  // deno-lint-ignore no-explicit-any
  const history = (msgs.data ?? []).slice().reverse().filter((r: any) => typeof r.testo === 'string' && r.testo.trim())
    // deno-lint-ignore no-explicit-any
    .map((r: any) => ({ role: r.ruolo === 'coach' ? 'model' : 'user', parts: [{ text: r.testo as string }] }));
  while (history.length && history[0].role === 'model') history.shift(); // la conversazione parte dall'utente
  return { history, notes: (notes.data ?? []) as CoachNote[], convOk };
}

function coachSystem(notes: CoachNote[]) {
  const day = romeDay();
  const list = notes.length
    ? notes.map(n => {
      const t = n.testo.length > COACH_NOTE_PROMPT_CHARS ? n.testo.slice(0, COACH_NOTE_PROMPT_CHARS) + '… (testo completo con leggi_note)' : n.testo;
      return `- [${n.id}] (${n.ambito}) ${n.titolo}: ${t.replace(/\s+/g, ' ').trim()}`;
    }).join('\n')
    : '(nessuna nota salvata)';
  return `${COACH_PROMPT}

OGGI: ${romeToday()} (${day.iso}, giorno ${day.weekday} della settimana).

NOTE SALVATE SULL'UTENTE (attive, più recenti prima; l'id è tra parentesi quadre):
${list}`;
}

// ── strumenti ──
// Ogni strumento restituisce un oggetto per Gemini; gli errori sono { errore } e non fermano la richiesta.
// deno-lint-ignore no-explicit-any
async function coachRunTool(ctx: CoachCtx, name: string, args: Record<string, any>): Promise<unknown> {
  if (COACH_WRITE_TOOLS.has(name) && ctx.azioni.length >= COACH_MAX_WRITES) {
    return { errore: `Limite di ${COACH_MAX_WRITES} scritture per messaggio raggiunto: riassumi quello che hai fatto e chiedi all'utente di continuare in un nuovo messaggio.` };
  }
  try {
    switch (name) {
      case 'storico_allenamenti': return await toolStorico(ctx, args);
      case 'schede': return await toolSchede(ctx, args);
      case 'cardio': return await toolCardio(ctx, args);
      case 'proponi_scheda': return await toolProponi(ctx, args);
      case 'modifica_scheda': return await toolModificaScheda(ctx, args);
      case 'archivia_scheda': return await toolArchiviaScheda(ctx, args);
      case 'registra_allenamento': return await toolRegistraAllenamento(ctx, args);
      case 'registra_cardio': return await toolCardioScrivi(ctx, args, 'fatto');
      case 'pianifica_cardio': return await toolCardioScrivi(ctx, args, 'previsto');
      case 'sposta_allenamento': return await toolSpostaAllenamento(ctx, args);
      case 'elimina_allenamento': return await toolEliminaAllenamento(ctx, args);
      case 'leggi_note': return await toolLeggiNote(ctx, args);
      case 'salva_nota': return await toolSalvaNota(ctx, args);
      case 'aggiorna_nota': return await toolAggiornaNota(ctx, args);
      case 'archivia_nota': return await toolArchiviaNota(ctx, args);
      default: return { errore: `Strumento sconosciuto: ${name}` };
    }
  } catch (e) {
    return { errore: String((e as Error)?.message ?? e).slice(0, 300) };
  }
}
function dbError(err: { code?: string; message?: string }) {
  return { errore: isMissingTable(err) ? 'Tabella non disponibile: la funzione non è ancora configurata nel database' : 'Errore del database: ' + clean(err.message, 200) };
}

// deno-lint-ignore no-explicit-any
async function toolStorico(ctx: CoachCtx, args: Record<string, any>) {
  const giorni = coachDays(args.giorni);
  const dal = romeDay().minus(giorni);
  // select('*'): funziona con e senza sql/08 (spostata_a / spostata_da)
  const { data, error } = await ctx.db.from('workout_sessions').select('*')
    .gte('data', dal).order('data', { ascending: false }).limit(COACH_SESSIONS_MAX);
  if (error) return dbError(error);
  // deno-lint-ignore no-explicit-any
  const sessioni = (data ?? []).slice().reverse().map((s: any) => {
    const out: Record<string, unknown> = { data: s.data, scheda: s.scheda_nome || null };
    if (s.riposo) { out.riposo = true; return out; }
    if (s.spostata_a) { out.spostata_a = s.spostata_a; return out; }
    if (s.spostata_da) out.spostata_da = s.spostata_da;
    const ini = Date.parse(s.inizio ?? ''), fin = Date.parse(s.fine ?? '');
    if (Number.isFinite(ini) && Number.isFinite(fin) && fin >= ini) out.minuti = Math.round((fin - ini) / 60_000);
    if (typeof s.nota === 'string' && s.nota.trim()) out.nota = clean(s.nota, 300);
    out.esercizi = (Array.isArray(s.esercizi) ? s.esercizi : []).filter(isObj).map((e: Record<string, unknown>) => {
      const serie = (Array.isArray(e.serie) ? e.serie : []).filter(isObj);
      return {
        nome: cleanLine(e.nome, PLAN_LIMITS.nome),
        fatte: serie.filter(x => x.fatto).map(x => `${kgTxt(x.kg)}×${normReps(x.reps)}`).join(', ') || 'nessuna',
        previste: serie.length,
      };
    });
    return out;
  });
  return { dal, sessioni, ...(sessioni.length >= COACH_SESSIONS_MAX ? { nota: `solo le ultime ${COACH_SESSIONS_MAX} sessioni` } : {}) };
}

// deno-lint-ignore no-explicit-any
async function toolSchede(ctx: CoachCtx, args: Record<string, any>) {
  let q = ctx.db.from('workout_plans').select('id, nome, giorni, stato, fonte, nota_coach, esercizi');
  q = PLAN_STATI.includes(args.stato) ? q.eq('stato', args.stato) : q.in('stato', ['attiva', 'proposta']);
  const { data, error } = await q.order('updated_at', { ascending: false }).limit(30);
  if (error) return dbError(error);
  // deno-lint-ignore no-explicit-any
  const schede = (data ?? []).map((p: any) => ({
    id: p.id, nome: p.nome, giorni: p.giorni ?? [], stato: p.stato, fonte: p.fonte,
    ...(p.nota_coach ? { nota_coach: clean(p.nota_coach, 500) } : {}),
    esercizi: (Array.isArray(p.esercizi) ? p.esercizi : []).filter(isObj).map((e: Record<string, unknown>) => ({
      nome: e.nome, gruppo: e.gruppo ?? null, recupero: e.recupero,
      ...(typeof e.nota === 'string' && e.nota ? { nota: e.nota } : {}),
      serie: (Array.isArray(e.serie) ? e.serie : []).filter(isObj).map(s => ({ reps: normReps(s.reps), kg: normKg(s.kg) })),
    })),
  }));
  return { schede };
}

// Colonna mancante (cardio_logs.stato senza sql/07): 42703 da Postgres, PGRST204 da PostgREST (insert/update).
function isMissingColumn(err: { code?: string; message?: string } | null | undefined, col: string) {
  if (!err) return false;
  const msg = err.message ?? '';
  return (err.code === '42703' || err.code === 'PGRST204' || /column .* does not exist|could not find the '.*' column/i.test(msg))
    && msg.includes(col);
}
const SQL07 = { errore: 'serve lo SQL 07: chiedi all\'utente di eseguire supabase/sql/07-coach-poteri.sql su Supabase' };

// Previsti futuri inclusi (fino a +COACH_CARDIO_AHEAD giorni). Senza sql/07 (niente colonna stato): solo il
// passato, tutto "fatto".
// deno-lint-ignore no-explicit-any
async function toolCardio(ctx: CoachCtx, args: Record<string, any>) {
  const day = romeDay();
  const dal = day.minus(coachDays(args.giorni));
  const fino = day.minus(-COACH_CARDIO_AHEAD);
  let noStato = false;
  // tipo esplicito: la seconda lettura (senza stato) ha colonne diverse
  // deno-lint-ignore no-explicit-any
  let r: { data: any[] | null; error: { code?: string; message?: string } | null } = await ctx.db.from('cardio_logs').select('id, data, tipo, min, km, kcal, nota, stato')
    .gte('data', dal).lte('data', fino).order('data', { ascending: true }).limit(200);
  if (r.error && isMissingColumn(r.error, 'stato')) {
    noStato = true;
    r = await ctx.db.from('cardio_logs').select('id, data, tipo, min, km, kcal, nota')
      .gte('data', dal).lte('data', day.iso).order('data', { ascending: true }).limit(200);
  }
  if (r.error) return dbError(r.error);
  // deno-lint-ignore no-explicit-any
  const attivita = (r.data ?? []).map((c: any) => {
    const o: Record<string, unknown> = { id: c.id, data: c.data, stato: c.stato === 'previsto' ? 'previsto' : 'fatto', tipo: c.tipo || null };
    for (const k of ['min', 'km', 'kcal']) if (c[k] != null) o[k] = Number(c[k]);
    if (typeof c.nota === 'string' && c.nota.trim()) o.nota = clean(c.nota, 200);
    return o;
  });
  return { dal, fino: noStato ? day.iso : fino, attivita, ...(noStato ? { nota: 'cardio previsto non disponibile (manca lo SQL 07)' } : {}) };
}

// ── date e numeri per le scritture ──
// 'YYYY-MM-DD' valido (2026-02-30 no) → stesso testo, altrimenti ''.
function coachDs(v: unknown) {
  const s = typeof v === 'string' ? v.trim() : '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return '';
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return new Date(t).toISOString().slice(0, 10) === s ? s : '';
}
// Giorni da oggi (Roma) a ds: 0 = oggi, < 0 passato.
function daysFromToday(ds: string) {
  return Math.round((Date.parse(ds + 'T00:00:00Z') - Date.parse(romeDay().iso + 'T00:00:00Z')) / 86400_000);
}
// Ora locale di Roma (hh:mm del giorno ds) → istante UTC (ms). L'offset (1 o 2 ore) si ricava da romeParts.
function romeTimeMs(ds: string, hh: number, mm = 0) {
  const [y, m, d] = ds.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const off = ((romeParts(new Date(guess)).hour - hh) + 24) % 24;
  return guess - off * 3600_000;
}
// Numero facoltativo ≥ 0 e ≤ max (null se assente); intero se int. undefined = valore non valido.
function optNum(v: unknown, max: number, int: boolean): number | null | undefined {
  if (v == null || v === '') return null;
  const n = parseNum(v);
  if (!Number.isFinite(n) || n < 0 || n > max) return undefined;
  return int ? Math.round(n) : Math.round(n * 100) / 100;
}
const planId = (v: unknown) => typeof v === 'string' ? v.trim().replace(/^\[|\]$/g, '') : '';

// ── modifica_scheda: unisce i campi passati, stessa validazione di proponi_scheda ──
// Gli esercizi nuovi con lo stesso nome di uno di prima ne riprendono l'id (normExercises tiene gli id validi
// e unici), così "Ultima volta" e le sessioni restano collegate. Scheda attiva → i suoi giorni vengono tolti
// alle altre attive (come l'editor dell'app), che restano attive anche senza giorni.
// deno-lint-ignore no-explicit-any
async function toolModificaScheda(ctx: CoachCtx, args: Record<string, any>) {
  const id = planId(args.id);
  if (!UUID_RE.test(id)) return { errore: 'id della scheda non valido (usa quello dello strumento schede)' };
  const { data: cur, error } = await ctx.db.from('workout_plans').select('id, nome, giorni, esercizi, stato, fonte, nota_coach').eq('id', id).maybeSingle();
  if (error) return dbError(error);
  if (!cur) return { errore: `Scheda ${id} non trovata` };
  if (cur.stato === 'archiviata') return { errore: 'La scheda è archiviata e non si può modificare: l\'utente può riattivarla in Allenamenti → Schede (Riattiva), oppure proponine una nuova con proponi_scheda.' };
  let esercizi = Array.isArray(cur.esercizi) ? cur.esercizi : [];
  if (args.esercizi !== undefined) {
    const old = esercizi.filter(isObj);
    const used = new Set<string>();
    esercizi = Array.isArray(args.esercizi) ? args.esercizi.map((e: unknown) => {
      if (!isObj(e)) return e;
      const prev = old.find(o => typeof o.id === 'string' && !used.has(o.id) && normName(o.nome) === normName(e.nome));
      const { id: _drop, ...rest } = e; // id inventati dal modello: no
      if (prev) { used.add(prev.id); return { ...rest, id: prev.id }; }
      return rest;
    }) : args.esercizi;
  }
  const raw = {
    nome: args.nome !== undefined ? args.nome : cur.nome,
    giorni: args.giorni !== undefined ? args.giorni : (cur.giorni ?? []),
    esercizi,
    stato: cur.stato, fonte: cur.fonte,
    nota_coach: args.nota !== undefined ? args.nota : cur.nota_coach,
  };
  const v = validatePlan(raw);
  if (!v.ok) return { errore: v.errors.slice(0, 20) };
  const p = planRow(raw);
  const up = await ctx.db.from('workout_plans').update({ nome: p.nome, giorni: p.giorni, esercizi: p.esercizi, nota_coach: p.nota_coach })
    .eq('id', id).select('id');
  if (up.error) return dbError(up.error);
  if (!up.data?.length) return { errore: `Scheda ${id} non trovata` };
  const spostati: { scheda: string; giorni_tolti: number[] }[] = [];
  if (cur.stato === 'attiva' && p.giorni.length) {
    const { data: others, error: oErr } = await ctx.db.from('workout_plans').select('id, nome, giorni').eq('stato', 'attiva').neq('id', id);
    if (oErr) return { ok: true, id, avviso: 'Scheda salvata, ma non ho potuto controllare le altre schede attive: ' + dbError(oErr).errore };
    for (const o of others ?? []) {
      const g: number[] = Array.isArray(o.giorni) ? o.giorni : [];
      const tolti = g.filter(x => p.giorni.includes(x));
      if (!tolti.length) continue;
      const r2 = await ctx.db.from('workout_plans').update({ giorni: g.filter(x => !p.giorni.includes(x)) }).eq('id', o.id);
      if (!r2.error) spostati.push({ scheda: o.nome, giorni_tolti: tolti });
    }
  }
  ctx.azioni.push({ tipo: 'scheda', op: 'modificata', id, titolo: p.nome });
  return { ok: true, id, stato: cur.stato, giorni: p.giorni, ...(spostati.length ? { giorni_tolti_ad_altre_schede: spostati } : {}) };
}

// deno-lint-ignore no-explicit-any
async function toolArchiviaScheda(ctx: CoachCtx, args: Record<string, any>) {
  const id = planId(args.id);
  if (!UUID_RE.test(id)) return { errore: 'id della scheda non valido (usa quello dello strumento schede)' };
  const { data: cur, error } = await ctx.db.from('workout_plans').select('id, nome, stato').eq('id', id).maybeSingle();
  if (error) return dbError(error);
  if (!cur) return { errore: `Scheda ${id} non trovata` };
  if (cur.stato === 'archiviata') return { ok: true, id, messaggio: 'Era già archiviata.' };
  const up = await ctx.db.from('workout_plans').update({ stato: 'archiviata' }).eq('id', id).select('id');
  if (up.error) return dbError(up.error);
  if (!up.data?.length) return { errore: `Scheda ${id} non trovata` };
  ctx.azioni.push({ tipo: 'scheda', op: 'archiviata', id, titolo: cur.nome });
  return { ok: true, id, messaggio: 'Archiviata: l\'utente la ritrova tra le archiviate in Allenamenti → Schede e può riattivarla.' };
}

// ── registra_allenamento ──
// Nuova sessione: esercizi nel formato del client ({ id 'eN', nome, gruppo null, recupero 90, nota '',
// serie [{ reps, kg, fatto: true, ts: null }] }), scheda_id null, inizio alle COACH_WORKOUT_HOUR di Roma di quel
// giorno e fine = inizio + minuti (oggi, se quella fine è ancora futura: fine = adesso, inizio = adesso − minuti).
// Sessione esistente: solo aggiunte (serie in coda all'esercizio con lo stesso nome, esercizi nuovi in fondo) entro
// PLAN_LIMITS; riposo → false; inizio mancante → impostato; fine mancante su un giorno passato → impostata
// (oggi una sessione aperta resta aperta: l'utente potrebbe allenarsi in questo momento).
// deno-lint-ignore no-explicit-any
async function toolRegistraAllenamento(ctx: CoachCtx, args: Record<string, any>) {
  const ds = coachDs(args.data);
  if (!ds) return { errore: 'data non valida: usa il formato YYYY-MM-DD' };
  const diff = daysFromToday(ds);
  if (diff > 0) return { errore: 'data futura: si registrano solo allenamenti già svolti (oggi o prima)' };
  if (diff < -COACH_PAST_DAYS) return { errore: `data troppo vecchia: al massimo ${COACH_PAST_DAYS} giorni fa` };
  const v = validatePlan({ nome: 'x', esercizi: args.esercizi });
  if (!v.ok) return { errore: v.errors.slice(0, 20) };
  const add = normExercises(args.esercizi);
  const minN = parseNum(args.minuti);
  const minuti = Number.isFinite(minN) ? clamp(Math.round(minN), 1, 600) : COACH_WORKOUT_MIN;
  const nota = cleanText(args.nota, PLAN_LIMITS.nota);
  let ini = romeTimeMs(ds, COACH_WORKOUT_HOUR), fin = ini + minuti * 60_000;
  if (fin > Date.now()) { fin = Date.now(); ini = fin - minuti * 60_000; }

  const { data: cur, error } = await ctx.db.from('workout_sessions').select('id, scheda_nome, inizio, fine, riposo, nota, esercizi').eq('data', ds).maybeSingle();
  if (error) return dbError(error);

  // deno-lint-ignore no-explicit-any
  const list: any[] = cur && Array.isArray(cur.esercizi) ? cur.esercizi.filter(isObj).map((e: any) => ({ ...e, serie: Array.isArray(e.serie) ? [...e.serie] : [] })) : [];
  const used = new Set(list.map(e => String(e.id ?? '')));
  let k = 1, serieAggiunte = 0;
  const avvisi: string[] = [];
  for (const e of add) {
    const sets = e.serie.map(s => ({ reps: s.reps, kg: s.kg, fatto: true, ts: null }));
    const match = list.find(x => normName(x.nome) === normName(e.nome));
    if (match) {
      const room = PLAN_LIMITS.serie - match.serie.length;
      if (room < sets.length) avvisi.push(`${e.nome}: massimo ${PLAN_LIMITS.serie} serie, ${sets.length - Math.max(0, room)} non aggiunte`);
      const ok = sets.slice(0, Math.max(0, room));
      match.serie.push(...ok); serieAggiunte += ok.length;
      continue;
    }
    if (list.length >= PLAN_LIMITS.esercizi) { avvisi.push(`${e.nome}: massimo ${PLAN_LIMITS.esercizi} esercizi, non aggiunto`); continue; }
    while (used.has('e' + k)) k++;
    const id = 'e' + k; used.add(id);
    list.push({ id, nome: e.nome, gruppo: null, recupero: e.recupero, nota: '', serie: sets });
    serieAggiunte += sets.length;
  }
  if (!serieAggiunte) return { errore: 'Nessuna serie aggiunta', avvisi };

  let sid = '', titolo = '';
  if (!cur) {
    titolo = cleanLine(args.scheda_nome, PLAN_LIMITS.nome) || 'Registrato dal Coach';
    const ins = await ctx.db.from('workout_sessions').insert({
      data: ds, scheda_id: null, scheda_nome: titolo, inizio: new Date(ini).toISOString(), fine: new Date(fin).toISOString(),
      riposo: false, nota: nota || null, esercizi: list,
    }).select('id').single();
    if (ins.error) return dbError(ins.error);
    sid = ins.data.id;
  } else {
    titolo = cur.scheda_nome || cleanLine(args.scheda_nome, PLAN_LIMITS.nome) || 'Allenamento';
    const patch: Record<string, unknown> = { esercizi: list, riposo: false };
    if (!cur.scheda_nome) patch.scheda_nome = titolo;
    const curIni = Date.parse(cur.inizio ?? '');
    if (!Number.isFinite(curIni)) patch.inizio = new Date(ini).toISOString();
    if (!cur.fine && diff < 0) {
      const start = Number.isFinite(curIni) ? curIni : ini;
      patch.fine = new Date(Math.max(start, Number.isFinite(curIni) ? start + minuti * 60_000 : fin)).toISOString();
    }
    if (nota) patch.nota = cur.nota ? clean(cur.nota + '\n' + nota, 1000) : nota;
    const up = await ctx.db.from('workout_sessions').update(patch).eq('id', cur.id).select('id');
    if (up.error) return dbError(up.error);
    if (!up.data?.length) return { errore: 'Sessione non trovata' };
    sid = cur.id;
  }
  ctx.azioni.push({ tipo: 'allenamento', id: sid, data: ds, titolo });
  return { ok: true, data: ds, sessione: cur ? 'esistente, aggiornata' : 'nuova', serie_aggiunte: serieAggiunte, ...(avvisi.length ? { avvisi } : {}) };
}

// ── registra_cardio (stato 'fatto') / pianifica_cardio (stato 'previsto') ──
// Limiti come il modulo dell'app (tipo ≤ 40, nota ≤ 300, numeri ≥ 0) con tetti ragionevoli. Senza sql/07 l'insert
// fallisce su stato (o sul check di fonte 'coach'): { errore: 'serve lo SQL 07' }.
// deno-lint-ignore no-explicit-any
async function toolCardioScrivi(ctx: CoachCtx, args: Record<string, any>, stato: 'fatto' | 'previsto') {
  const ds = coachDs(args.data);
  if (!ds) return { errore: 'data non valida: usa il formato YYYY-MM-DD' };
  const diff = daysFromToday(ds);
  if (stato === 'fatto' && diff > 0) return { errore: 'data futura: per un cardio da fare usa pianifica_cardio' };
  if (stato === 'fatto' && diff < -COACH_PAST_DAYS) return { errore: `data troppo vecchia: al massimo ${COACH_PAST_DAYS} giorni fa` };
  if (stato === 'previsto' && diff < 0) return { errore: 'data passata: si pianifica solo per oggi o per un giorno futuro (per un cardio già svolto usa registra_cardio)' };
  if (stato === 'previsto' && diff > COACH_PLAN_DAYS) return { errore: `data troppo lontana: al massimo fra ${COACH_PLAN_DAYS} giorni` };
  const tipo = cleanLine(args.tipo, 40);
  if (!tipo) return { errore: 'tipo mancante (es. "Corsa")' };
  const min = optNum(args.min, 1440, true), km = optNum(args.km, 1000, false);
  const kcal = stato === 'fatto' ? optNum(args.kcal, 20000, true) : null;
  if (min === undefined) return { errore: 'min: minuti interi da 0 a 1440' };
  if (km === undefined) return { errore: 'km: da 0 a 1000' };
  if (kcal === undefined) return { errore: 'kcal: intere da 0 a 20000' };
  const nota = cleanText(args.nota, 300);
  const { data, error } = await ctx.db.from('cardio_logs')
    .insert({ data: ds, tipo, min, km, kcal, nota: nota || null, fonte: 'coach', stato }).select('id').single();
  if (error) {
    if (isMissingColumn(error, 'stato') || (error.code === '23514' && /fonte/.test(error.message ?? ''))) return SQL07;
    return dbError(error);
  }
  ctx.azioni.push({ tipo: 'cardio', op: stato === 'fatto' ? 'registrato' : 'previsto', id: data.id, data: ds, titolo: tipo });
  return { ok: true, id: data.id, data: ds, stato };
}

// ── sposta_allenamento / elimina_allenamento (v40, docs/allenamenti-design.md §4c, sql/08) ──
// Stesse regole e stesse righe del client (js/allenamenti-data.js: moveCheck, moveSource, buildMove; tenere allineato).
// Partenza = oggi o futuro (il client permette anche una partenza passata con arrivo da oggi in poi).
const SQL08 = { errore: 'serve lo SQL 08: chiedi all\'utente di eseguire supabase/sql/08-sposta-allenamenti.sql su Supabase' };
const dsAdd = (ds: string, n: number) => new Date(Date.parse(ds + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10);
// deno-lint-ignore no-explicit-any
type WkRow = Record<string, any>;
// Sessione iniziata (in corso, finita o abbandonata): inizio o almeno una serie fatta (come sessionStatus del client)
function wkStarted(s: WkRow | null | undefined) {
  if (!s || s.riposo || s.spostata_a) return false;
  if (s.inizio) return true;
  return (Array.isArray(s.esercizi) ? s.esercizi : []).some((e: WkRow) => isObj(e) && Array.isArray(e.serie) && e.serie.some((x: WkRow) => isObj(x) && x.fatto));
}

// Scheda pronta per workout_plans: normalizePlan senza id/user_id/created_at/updated_at (li crea il database).
function planRow(p: unknown) {
  const { id: _id, user_id: _u, created_at: _c, updated_at: _up, ...row } = normalizePlan(p);
  return row;
}
// Sessione di arrivo di uno spostamento: sessionFromPlan del client, con scheda_id solo se è un uuid e nota null.
function sessionRowFromPlan(plan: WkRow, ds: string, history: WkRow[]): WkRow {
  return { ...sessionFromPlan(plan, ds, history), scheda_id: UUID_RE.test(String(plan.id ?? '')) ? plan.id : null, nota: null };
}

// deno-lint-ignore no-explicit-any
async function toolSpostaAllenamento(ctx: CoachCtx, args: Record<string, any>) {
  const da = coachDs(args.da), a = coachDs(args.a);
  if (!da || !a) return { errore: 'date non valide: usa il formato YYYY-MM-DD' };
  if (daysFromToday(da) < 0) return { errore: 'si sposta solo l\'allenamento di oggi o di un giorno futuro' };
  if (!(a > da) || a > dsAdd(da, COACH_MOVE_DAYS)) return { errore: `si sposta solo a uno dei ${COACH_MOVE_DAYS} giorni dopo "da"` };
  const cur = await ctx.db.from('workout_sessions').select('data, scheda_id, scheda_nome, inizio, fine, riposo, esercizi, spostata_a, spostata_da').in('data', [da, a]);
  if (cur.error) return isMissingColumn(cur.error, 'spostata') ? SQL08 : dbError(cur.error);
  const rows = (cur.data ?? []) as WkRow[];
  const from = rows.find(r => r.data === da) ?? null, to = rows.find(r => r.data === a) ?? null;
  if (from?.spostata_a) return { errore: `l'allenamento di ${da} è già spostato a ${from.spostata_a}: annulla prima quello spostamento (elimina_allenamento su ${da} e, se non è iniziato, su ${from.spostata_a})` };
  if (from?.riposo) return { errore: `${da} è segnato come giorno di riposo: non c'è un allenamento da spostare` };
  if (wkStarted(from)) return { errore: `l'allenamento di ${da} è già iniziato: non si può spostare` };
  if (from?.spostata_da) return { errore: `l'allenamento di ${da} è già arrivato da ${from.spostata_da}: annulla prima quello spostamento` };
  if (wkStarted(to)) return { errore: `${a} ha già un allenamento iniziato` };
  if (to?.spostata_a) return { errore: `anche l'allenamento di ${a} è spostato (a ${to.spostata_a}): annulla prima quello spostamento` };
  if (to?.spostata_da) return { errore: `${a} ha già un allenamento spostato da ${to.spostata_da}` };

  // scheda che si sposta: la riga non iniziata con esercizi (scelta in app), se no la scheda attiva di quel giorno della settimana
  let arrivo: WkRow;
  if (from && Array.isArray(from.esercizi) && from.esercizi.length) {
    arrivo = {
      data: a, scheda_id: from.scheda_id ?? null, scheda_nome: from.scheda_nome || '', inizio: null, fine: null, riposo: false, nota: null,
      esercizi: from.esercizi.filter(isObj).map((e: WkRow) => ({
        ...e, serie: (Array.isArray(e.serie) ? e.serie : []).filter(isObj).map((x: WkRow) => ({ reps: normReps(x.reps), kg: normKg(x.kg), fatto: false, ts: null })),
      })),
    };
  } else {
    const pl = await ctx.db.from('workout_plans').select('id, nome, giorni, esercizi, stato, created_at, updated_at').eq('stato', 'attiva');
    if (pl.error) return dbError(pl.error);
    const plan = planForDay((pl.data ?? []) as WkRow[], da);
    if (!plan) return { errore: `nessuna scheda attiva per ${da}: niente da spostare` };
    const hist = await ctx.db.from('workout_sessions').select('data, esercizi').lt('data', a).order('data', { ascending: false }).limit(COACH_HISTORY_PREFILL);
    if (hist.error) return dbError(hist.error);
    arrivo = sessionRowFromPlan(plan, a, (hist.data ?? []) as WkRow[]);
  }
  let sostituisce: string | null = null;
  if (to && Array.isArray(to.esercizi) && to.esercizi.length) sostituisce = to.scheda_nome || 'scheda scelta';
  else if (to?.riposo) sostituisce = 'giorno di riposo';
  else {
    const pl = await ctx.db.from('workout_plans').select('id, nome, giorni, stato, created_at, updated_at').eq('stato', 'attiva');
    const p2 = pl.error ? null : planForDay((pl.data ?? []) as WkRow[], a);
    if (p2) sostituisce = p2.nome;
  }
  const partenza = {
    user_id: ctx.userId, data: da, scheda_id: arrivo.scheda_id, scheda_nome: arrivo.scheda_nome || null,
    inizio: null, fine: null, riposo: false, nota: null, esercizi: [], spostata_a: a, spostata_da: null,
  };
  const up = await ctx.db.from('workout_sessions')
    .upsert([partenza, { ...arrivo, user_id: ctx.userId, scheda_nome: arrivo.scheda_nome || null, spostata_a: null, spostata_da: da }], { onConflict: 'user_id,data' })
    .select('data');
  if (up.error) return isMissingColumn(up.error, 'spostata') ? SQL08 : dbError(up.error);
  const titolo = String(arrivo.scheda_nome || 'Allenamento');
  ctx.azioni.push({ tipo: 'spostamento', id: '', da, a, titolo });
  return {
    ok: true, da, a, scheda: titolo, ...(sostituisce ? { sostituisce_solo_quel_giorno: sostituisce } : {}),
    messaggio: `Spostato: ${da} risulta "spostato" (non pesa sulla percentuale), ${a} fa «${titolo}» solo quella volta. L'utente può annullare in Allenamenti → Oggi su ${da}.`,
  };
}

// deno-lint-ignore no-explicit-any
async function toolEliminaAllenamento(ctx: CoachCtx, args: Record<string, any>) {
  const ds = coachDs(args.data);
  if (!ds) return { errore: 'data non valida: usa il formato YYYY-MM-DD' };
  const { data, error } = await ctx.db.from('workout_sessions').delete().eq('data', ds).select('data, scheda_nome');
  if (error) return dbError(error);
  if (!data?.length) return { errore: `nessuna sessione registrata il ${ds}` };
  ctx.azioni.push({ tipo: 'allenamento', op: 'eliminato', id: '', data: ds, titolo: String(data[0].scheda_nome || '') });
  return { ok: true, data: ds, messaggio: 'Sessione eliminata (il cardio di quel giorno resta).' };
}

// deno-lint-ignore no-explicit-any
async function toolProponi(ctx: CoachCtx, args: Record<string, any>) {
  if (ctx.proposals >= COACH_MAX_PROPOSALS) return { errore: `Massimo ${COACH_MAX_PROPOSALS} proposte per messaggio` };
  const raw = {
    nome: args.nome, giorni: args.giorni ?? [], esercizi: args.esercizi,
    stato: 'proposta', fonte: 'coach', nota_coach: args.nota ?? null,
  };
  const v = validatePlan(raw);
  if (!v.ok) return { errore: v.errors.slice(0, 20) };
  const p = planRow(raw);
  const { data, error } = await ctx.db.from('workout_plans')
    .insert({ nome: p.nome, giorni: p.giorni, esercizi: p.esercizi, stato: 'proposta', fonte: 'coach', nota_coach: p.nota_coach })
    .select('id').single();
  if (error) return dbError(error);
  ctx.proposals++;
  ctx.azioni.push({ tipo: 'proposta', id: data.id, titolo: p.nome });
  return { ok: true, id: data.id, messaggio: 'Proposta salvata: l\'utente la trova in Allenamenti → Schede e può accettarla o scartarla.' };
}

// deno-lint-ignore no-explicit-any
async function toolLeggiNote(ctx: CoachCtx, args: Record<string, any>) {
  let q = ctx.db.from('coach_notes').select('id, ambito, titolo, testo, archiviata, updated_at');
  if (COACH_AMBITI.includes(args.ambito)) q = q.eq('ambito', args.ambito);
  if (args.archiviate !== true) q = q.eq('archiviata', false);
  const { data, error } = await q.order('updated_at', { ascending: false }).limit(100);
  if (error) return dbError(error);
  return { note: data ?? [] };
}

// Titolo e testo di una nota: null + errore se non vanno bene (limiti dello SQL 06).
function noteFields(titolo: unknown, testo: unknown, titoloRequired: boolean): { titolo?: string; testo: string } | { errore: string } {
  const t = typeof titolo === 'string' ? titolo.replace(/\s+/g, ' ').trim() : '';
  if (!t && titoloRequired) return { errore: 'Titolo mancante' };
  if (t.length > 120) return { errore: 'Titolo troppo lungo (massimo 120 caratteri)' };
  if (testo != null && typeof testo !== 'string') return { errore: 'Il testo deve essere una stringa' };
  const x = typeof testo === 'string' ? testo.trim() : '';
  if (x.length > 4000) return { errore: 'Testo troppo lungo (massimo 4000 caratteri)' };
  return t ? { titolo: t, testo: x } : { testo: x };
}

// deno-lint-ignore no-explicit-any
async function toolSalvaNota(ctx: CoachCtx, args: Record<string, any>) {
  const f = noteFields(args.titolo, args.testo, true);
  if ('errore' in f) return f;
  const ambito = COACH_AMBITI.includes(args.ambito) ? args.ambito as string : 'generale';
  const dup = ctx.notes.find(n => n.titolo.trim().toLowerCase() === f.titolo!.toLowerCase());
  if (dup) return { errore: `Esiste già la nota [${dup.id}] con questo titolo: usa aggiorna_nota` };
  const { data, error } = await ctx.db.from('coach_notes').insert({ ambito, titolo: f.titolo, testo: f.testo }).select('id, ambito, titolo, testo').single();
  if (error) return dbError(error);
  ctx.notes.push(data as CoachNote);
  ctx.azioni.push({ tipo: 'nota', id: data.id, titolo: data.titolo, op: 'salvata' });
  return { ok: true, id: data.id };
}

// deno-lint-ignore no-explicit-any
async function toolAggiornaNota(ctx: CoachCtx, args: Record<string, any>) {
  const id = typeof args.id === 'string' ? args.id.trim().replace(/^\[|\]$/g, '') : '';
  if (!UUID_RE.test(id)) return { errore: 'id della nota non valido' };
  const f = noteFields(args.titolo, args.testo, false);
  if ('errore' in f) return f;
  if (!f.testo) return { errore: 'Testo mancante: per togliere una nota usa archivia_nota' };
  const { data, error } = await ctx.db.from('coach_notes').update(f).eq('id', id).select('id, titolo');
  if (error) return dbError(error);
  if (!data?.length) return { errore: `Nota ${id} non trovata` };
  ctx.azioni.push({ tipo: 'nota', id, titolo: data[0].titolo, op: 'aggiornata' });
  return { ok: true, id };
}

// deno-lint-ignore no-explicit-any
async function toolArchiviaNota(ctx: CoachCtx, args: Record<string, any>) {
  const id = typeof args.id === 'string' ? args.id.trim().replace(/^\[|\]$/g, '') : '';
  if (!UUID_RE.test(id)) return { errore: 'id della nota non valido' };
  const { data, error } = await ctx.db.from('coach_notes').update({ archiviata: true }).eq('id', id).select('id, titolo');
  if (error) return dbError(error);
  if (!data?.length) return { errore: `Nota ${id} non trovata` };
  ctx.notes = ctx.notes.filter(n => n.id !== id);
  ctx.azioni.push({ tipo: 'nota', id, titolo: data[0].titolo, op: 'archiviata' });
  return { ok: true, id };
}

// ── chiamata a Gemini e ciclo strumenti ──
// Thinking spento (thinkingBudget 0) → 2048 token in uscita; acceso (Gemini 3 'low', Pro,
// GEMINI_THINKING=model) → 8192, perché i token di ragionamento contano nel limite.
// Gemini 3 usa la temperatura di default (1.0): Google sconsiglia di abbassarla.
// final = true → toolConfig NONE: solo testo.
function coachRequest(m: string, system: string, contents: unknown[], final: boolean, tools: unknown = COACH_TOOLS) {
  const tc = thinkingConfig(m);
  const thinkingOff = !!tc && 'thinkingBudget' in tc && tc.thinkingBudget === 0;
  const gc: Record<string, unknown> = { maxOutputTokens: thinkingOff ? 2048 : 8192 };
  if (!m.toLowerCase().startsWith('gemini-3')) gc.temperature = COACH_TEMPERATURE;
  if (tc) gc.thinkingConfig = tc;
  const req: Record<string, unknown> = { systemInstruction: { parts: [{ text: system }] }, contents, tools, generationConfig: gc };
  if (final) req.toolConfig = { functionCallingConfig: { mode: 'NONE' } };
  return { url: `${API}models/${encodeURIComponent(m)}:generateContent`, body: JSON.stringify(req) };
}

// deno-lint-ignore no-explicit-any
type CoachTurn = { ok: true; model: string; content: any; finish: string } | { ok: false; model: string; status: number; message: string };
// Una chiamata (un nuovo tentativo dopo 2 s su 429/5xx/rete, se c'è tempo). Il contenuto del modello
// è restituito così com'è: va rimandato invariato nel giro dopo (thoughtSignature di Gemini 3).
async function coachCall(requested: string, system: string, contents: unknown[], final: boolean, usage: Usage, deadline: number, tools: unknown = COACH_TOOLS): Promise<CoachTurn> {
  for (let attempt = 0; ; attempt++) {
    let res: Response, model = requested;
    try {
      ({ res, model } = await callGemini(requested, m => coachRequest(m, system, contents, final, tools), COACH_CALL_TIMEOUT));
    } catch (e) {
      const timeout = (e as Error)?.name === 'TimeoutError';
      if (attempt === 0 && !timeout && Date.now() < deadline) { await sleep(2000); continue; }
      return { ok: false, model, status: timeout ? 504 : 502, message: timeout ? 'Gemini non ha risposto in tempo' : 'Gemini non raggiungibile' };
    }
    const j = await res.json().catch(() => null);
    if (!res.ok) {
      if (attempt === 0 && (res.status === 429 || res.status >= 500) && Date.now() < deadline) { await sleep(2000); continue; }
      // 401/403 di Gemini = chiave del server, non la sessione dell'utente: 502 (il client leggerebbe 401 come "sessione scaduta").
      const status = res.status === 401 || res.status === 403 ? 502 : res.status;
      return { ok: false, model, status, message: String(j?.error?.message ?? 'HTTP ' + res.status) };
    }
    const u = j?.usageMetadata ?? {};
    usage.prompt += u.promptTokenCount ?? 0; usage.output += u.candidatesTokenCount ?? 0;
    usage.thinking += u.thoughtsTokenCount ?? 0; usage.tool += u.toolUsePromptTokenCount ?? 0; usage.total += u.totalTokenCount ?? 0;
    const cand = j?.candidates?.[0] ?? {};
    return { ok: true, model, content: cand.content ?? null, finish: String(cand.finishReason ?? j?.promptFeedback?.blockReason ?? '') };
  }
}

// Testo di ripiego quando Gemini non scrive nulla: "Fatto:" e una riga per azione (line = righe delle azioni non del Coach).
function coachFallbackText<A extends { tipo: string }>(azioni: (CoachAction | A)[], line?: (a: A) => string) {
  if (!azioni.length) return 'Non sono riuscito a rispondere, riprova.';
  return 'Fatto:\n' + azioni.map(x => {
    const a = x as CoachAction;
    switch (a.tipo) {
      case 'proposta': return `- proposta la scheda «${a.titolo}» (la trovi in Allenamenti → Schede)`;
      case 'nota': return `- nota «${a.titolo}» ${a.op}`;
      case 'scheda': return `- scheda «${a.titolo}» ${a.op}`;
      case 'allenamento': return `- allenamento ${a.op === 'eliminato' ? 'eliminato' : 'registrato'} il ${a.data}`;
      case 'spostamento': return `- allenamento «${a.titolo}» spostato dal ${a.da} al ${a.a}`;
      case 'cardio': return `- cardio «${a.titolo}» ${a.op === 'previsto' ? 'pianificato' : 'registrato'} il ${a.data}`;
    }
    return line ? line(x as A) : '';
  }).filter(Boolean).join('\n');
}

// body: { mode: 'coach', text, model? } (generate-feed).
function coachChat(userId: string, token: string, body: AgentBody) {
  return agentChat(userId, token, body, {
    kind: 'coach', conv: undefined, tools: COACH_TOOLS, system: notes => coachSystem(notes), runTool: coachRunTool,
  });
}

// Corpo della richiesta letto dal ciclo: testo (o audio, vedi AgentAudio) e modello facoltativo.
type AgentBody = { text?: unknown; model?: unknown };
// Messaggio vocale: va a Gemini come inlineData al posto del testo (Flow); Gemini lo trascrive con lo strumento
// `trascrizione`, che il ciclo intercetta: la trascrizione diventa il testo salvato del messaggio utente.
type AgentAudio = { mime: string; data: string; ms: number };
type AgentOpts<A> = {
  kind: string;                    // feed_runs.kind (limite orario e log): 'coach' | 'flow'
  conv: string | null | undefined; // undefined = niente colonna conversazione (Coach)
  tools: unknown;
  audio?: AgentAudio | null;
  system: (notes: CoachNote[]) => string;
  // deno-lint-ignore no-explicit-any
  runTool: (ctx: AgentCtx<A>, name: string, args: Record<string, any>) => Promise<unknown>;
  fallbackLine?: (a: A) => string; // riga di "Fatto:" per le azioni che non sono del Coach
};
// Ciclo comune di Coach e Flow: cronologia + note, giri di strumenti, salvataggio dei due messaggi, risposta.
async function agentChat<A extends { tipo: string } = never>(userId: string, token: string, body: AgentBody, opts: AgentOpts<A>) {
  const admin = ADMIN;
  const t0 = Date.now();
  const arrivedAt = new Date(t0).toISOString();
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  const audio = opts.audio ?? null;
  if (!text && !audio) return json({ error: { message: 'testo mancante' } }, 400);
  if (text.length > COACH_TEXT_MAX) return json({ error: { message: `testo troppo lungo (massimo ${COACH_TEXT_MAX} caratteri)` } }, 400);
  if (!SB_ANON) return json({ error: { message: 'SUPABASE_ANON_KEY mancante nei segreti della funzione' } }, 500);
  const requested = typeof body.model === 'string' && MODEL_RE.test(body.model) ? body.model : MODEL;
  const db = coachClient(token);

  let ctxData: Awaited<ReturnType<typeof coachLoadContext>>;
  try { ctxData = await coachLoadContext(db, opts.conv); }
  catch (e) {
    if (e instanceof CoachOff) return json({ error: { message: 'dayflow-coach-off' } }, 503);
    throw e;
  }
  const ctx: AgentCtx<A> = { db, userId, notes: ctxData.notes, azioni: [], proposals: 0 };
  const system = opts.system(ctx.notes);
  const userParts = audio
    ? [{ inlineData: { mimeType: audio.mime, data: audio.data } }, ...(text ? [{ text }] : [])]
    : [{ text }];
  const contents: unknown[] = [...ctxData.history, { role: 'user', parts: userParts }];
  let heard: string | null = null;   // trascrizione del vocale (strumento `trascrizione`)
  const usage: Usage = { prompt: 0, output: 0, thinking: 0, tool: 0, total: 0 };
  const toolsUsed: string[] = [];
  const deadline = t0 + COACH_DEADLINE_MS;
  let model = requested, rounds = 0, reply = '';

  const log = (ok: boolean, extra: Record<string, unknown>) =>
    waitUntil(Promise.resolve(admin.from('feed_runs').insert({
      user_id: userId, kind: opts.kind, ms: Date.now() - t0, ok, inserted: 0,
      detail: { model, ...(model !== requested ? { requested } : {}), rounds, tools: toolsUsed, usage, ...(audio ? { audio: audio.ms } : {}), ...extra },
    })));

  for (;;) {
    const final = rounds >= COACH_MAX_ROUNDS || Date.now() > deadline;
    const turn = await coachCall(model, system, contents, final, usage, deadline, opts.tools);
    rounds++;
    model = turn.model;
    if (!turn.ok) {
      log(false, { error: turn.message, status: turn.status });
      return new Response(JSON.stringify({ error: { message: turn.message } }), { status: turn.status, headers: { ...CORS, 'x-dayflow-model': model, 'Content-Type': 'application/json' } });
    }
    // deno-lint-ignore no-explicit-any
    const parts: any[] = Array.isArray(turn.content?.parts) ? turn.content.parts : [];
    const calls = parts.filter(p => p?.functionCall?.name);
    if (!calls.length || final) {
      reply = parts.filter(p => !p?.thought && typeof p?.text === 'string').map(p => p.text).join('').trim();
      if (!reply && turn.finish) console.warn('coach: risposta vuota', turn.finish);
      break;
    }
    contents.push(turn.content); // invariato: comprese le thoughtSignature delle parti functionCall
    const responses: unknown[] = [];
    for (const p of calls) {
      const fc = p.functionCall;
      toolsUsed.push(String(fc.name));
      const args = isObj(fc.args) ? fc.args : {};
      let result: unknown;
      if (audio && fc.name === 'trascrizione') {
        heard = clean(args.testo, COACH_TEXT_MAX);
        result = { ok: true };
      } else result = await opts.runTool(ctx, String(fc.name), args);
      responses.push({ functionResponse: { name: fc.name, response: { result }, ...(fc.id ? { id: fc.id } : {}) } });
    }
    contents.push({ role: 'user', parts: responses });
  }

  const testo = (reply || coachFallbackText(ctx.azioni, opts.fallbackLine)).slice(0, 8000);
  // Due istanti distinti: con il default now() (ora della transazione) sarebbero uguali.
  const coachAt = new Date(Math.max(Date.now(), t0 + 1)).toISOString();
  const rows: Record<string, unknown>[] = [
    // vocale: il testo è la trascrizione (🎤 se Gemini non l'ha data); azioni [{ tipo: 'vocale', ms }] segna la bolla
    // (la vecchia app scarta le azioni sconosciute dei messaggi utente)
    audio
      ? { ruolo: 'utente', testo: heard || text || '🎤', azioni: [{ tipo: 'vocale', ms: audio.ms }], created_at: arrivedAt }
      : { ruolo: 'utente', testo: text, azioni: [], created_at: arrivedAt },
    { ruolo: 'coach', testo, azioni: ctx.azioni, created_at: coachAt },
  ];
  // Flow con la colonna (SQL 09) e una conversazione: le due righe la portano; senza colonna si salva senza.
  const withConv = ctxData.convOk && !!opts.conv;
  const insert = (rs: Record<string, unknown>[]) => db.from('coach_messages').insert(rs).select('id, ruolo, testo, azioni, created_at');
  let { data: saved, error: saveErr } = await insert(withConv ? rows.map(r => ({ ...r, conversazione: opts.conv })) : rows);
  if (withConv && isMissingColumn(saveErr, 'conversazione')) ({ data: saved, error: saveErr } = await insert(rows));
  if (saveErr) console.error('coach_messages', saveErr.message);
  // Se il salvataggio fallisce la risposta arriva comunque (gli strumenti hanno già scritto): righe senza id.
  // deno-lint-ignore no-explicit-any
  const messaggi = saved?.length === 2 ? [...saved].sort((a: any, b: any) => (a.ruolo === 'utente' ? -1 : 1) - (b.ruolo === 'utente' ? -1 : 1))
    : rows.map(r => ({ id: null, ...r }));
  log(true, saveErr ? { saveError: saveErr.message } : {});
  return new Response(JSON.stringify({ testo, azioni: ctx.azioni, messaggi, model, ...(audio ? { trascrizione: heard ?? '' } : {}) }), {
    status: 200, headers: { ...CORS, 'x-dayflow-model': model, 'Content-Type': 'application/json' },
  });
}

export {
  MAX_COACH_PER_HOUR, COACH_MAX_WRITES, COACH_MOVE_DAYS, COACH_NOTE_PROMPT_CHARS, COACH_TOOLS, UUID_RE,
  agentChat, coachChat, coachRunTool, coachDs, daysFromToday,
};
export type { AgentAudio, AgentBody, AgentCtx, CoachNote };
