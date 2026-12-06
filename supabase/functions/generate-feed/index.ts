// DayFlow · Edge Function "generate-feed"
// Genera notizie candidate VERE (Gemini + Google Search) e le scrive in public.feed_items.
//
// Due modi di chiamarla:
//  - cron del mattino: header x-cron-secret = FEED_CRON_SECRET, body { mode: 'morning', force? }.
//    Risponde subito 202 e lavora in background per ogni utente con argomenti salvati.
//    Senza force lavora solo se a Roma sono le 6 (il cron parte alle 4 e alle 5 UTC).
//  - dall'app: Authorization = JWT dell'utente, e nel body:
//    { mode: 'more', topicId? } → genera un gruppo più piccolo e restituisce le righe inserite
//      (limite MAX_MORE_PER_HOUR);
//    { mode: 'proxy', model?, stream?, request } → inoltra a Gemini (approfondimenti, chat), anche in
//      streaming SSE, con la chiave del cloud (limite MAX_PROXY_PER_HOUR);
//    { mode: 'models' } → elenco modelli Gemini disponibili per la chiave del cloud;
//    { mode: 'profile' } → rigenera il profilo dei gusti dagli eventi degli ultimi 30 giorni
//      (limite MAX_MORE_PER_HOUR): 200 { profile, profileAt } oppure
//      422 { error: 'dayflow-few-signals', signals } se ci sono meno di 5 segnali;
//    { mode: 'tts', text, voice? } → Google Cloud Text-to-Speech (voci Chirp 3 HD italiane) per
//      "Ascolta": 200 { audio: base64 MP3, chars, voice } (limite MAX_TTS_PER_HOUR a utente e
//      TTS_MONTH_CAP caratteri al mese per tutto il progetto);
//    { mode: 'tts-voices' } → { voices: [{ name, gender }], monthChars, cap, defaultVoice }.
//    { mode: 'coach', text, model? } → Coach di Allenamenti (Gemini con strumenti, letture e
//      scritture con il JWT dell'utente, quindi con le sue RLS): 200 { testo, azioni, messaggi, model }
//      (limite MAX_COACH_PER_HOUR; 503 'dayflow-coach-off' se manca sql/06-coach.sql).
//    { mode: 'flow', text, model?, lang, oggi, allenamenti, conversazione?, contesto } → Flow (nuova UI): stesso
//      ciclo del Coach, con in più gli strumenti sulle giornate (impegni, compiti, abitudini, proposta della
//      giornata, settimana) che NON scrivono nel database: diventano azioni che applica il client. Righe di
//      coach_messages con la conversazione (SQL 09; senza colonna si va avanti senza). Limite MAX_COACH_PER_HOUR
//      contato su kind 'flow'. Risposta come il Coach.
//
// Al mattino, per ogni utente: profilo dei gusti (se serve), notizie, poi le storie seguite
// (feed_follows): le novità finiscono in feed_items con follow_id valorizzato.
//
// Segreti (Dashboard → Edge Functions → Secrets): GEMINI_API_KEY, FEED_CRON_SECRET,
// opzionali GEMINI_MODEL (default gemini-2.5-flash) e GEMINI_THINKING ('off' default | 'model'),
// GOOGLE_TTS_SA (JSON della chiave di un service account, preferito) o GOOGLE_TTS_KEY (chiave API con Cloud Text-to-Speech; senza, i modi tts rispondono 503
// 'dayflow-tts-off') e TTS_MONTH_CAP (default 900000 caratteri al mese).
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY sono già presenti in ogni Edge Function.
//
// Verify JWT va DISATTIVATO sulla funzione: il gateway rifiuta la chiave anon del cron
// (UNAUTHORIZED_INVALID_JWT_FORMAT). L'autenticazione è fatta qui: x-cron-secret oppure
// auth.getUser(token) per le chiamate dall'app.

import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const GEMINI_KEY = Deno.env.get('GEMINI_API_KEY') ?? '';
const MODEL = Deno.env.get('GEMINI_MODEL') || 'gemini-2.5-flash';
const THINKING = Deno.env.get('GEMINI_THINKING') || 'off';
const CRON_SECRET = Deno.env.get('FEED_CRON_SECRET') ?? '';
const SB_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const SB_ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? ''; // client del Coach con il JWT dell'utente
const API = 'https://generativelanguage.googleapis.com/v1beta/';
const TTS_KEY = Deno.env.get('GOOGLE_TTS_KEY') ?? '';
// Service account (JSON della chiave, preferito): alcuni progetti rifiutano le chiavi API con
// "API keys are not supported by this API. Expected OAuth2 access token".
const TTS_SA = Deno.env.get('GOOGLE_TTS_SA') ?? '';
const TTS_ON = !!(TTS_SA || TTS_KEY);
const TTS_API = 'https://texttospeech.googleapis.com/v1/';
const ADMIN = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });

// ── parametri modificabili ─────────────────────────────────────────────────
const MORNING_TOTAL = 40;      // candidate del mattino, divise tra gli argomenti
const MORE_TOTAL = 12;         // candidate per ogni richiesta "more" dall'app
const MAX_PER_TOPIC_CALL = 12; // oltre, una sola chiamata dà risultati peggiori
const MAX_MORE_PER_HOUR = 6;
const MAX_PROXY_PER_HOUR = 120;  // approfondimenti + chat
const MODEL_RE = /^[a-z0-9][a-z0-9.\-]*$/i;
const SEEN_DAYS = 7;           // titoli degli ultimi N giorni esclusi dalla generazione
const SEEN_MAX_PER_TOPIC = 60;
const KEEP_DAYS = 30;          // notizie più vecchie cancellate (gli eventi restano)
const HARD_MAX_AGE_DAYS = 7;   // notizie più vecchie scartate a prescindere
const TEMPERATURE = 0.7;
// Text-to-Speech (Ascolta): 1 milione di caratteri gratis al mese per progetto, poi 30 $ / milione.
const TTS_DEFAULT_VOICE = 'it-IT-Chirp3-HD-Aoede';
const TTS_VOICE_RE = /^it-IT-[A-Za-z0-9-]+$/;
const TTS_MAX_CHARS = 1500;      // per richiesta (il limite di Google è 5000 byte)
const TTS_MONTH_CAP = Number(Deno.env.get('TTS_MONTH_CAP')) || 900_000; // tutti gli utenti insieme
const MAX_TTS_PER_HOUR = 400;    // pezzi di articolo a utente
const TTS_VOICES_TTL = 24 * 3600_000;
// Coach (Allenamenti)
const MAX_COACH_PER_HOUR = 60;   // messaggi a utente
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
// Flow (mode 'flow', strumenti sulle giornate: azioni applicate dal client)
const FLOW_CONTEXT_CHARS = 16_000; // contesto della giornata mandato dal client, nella systemInstruction
const FLOW_DAYS_AHEAD = 60;      // aggiungi_impegno / aggiungi_compito: da oggi a +60 giorni
const FLOW_HABIT_PAST = 7;       // segna_abitudine: da oggi−7 a oggi
const FLOW_TASKS_MAX = 7;        // compiti per giorno (= MAX_TASKS del client)
const FLOW_ROW_ADD_MAX = 3;      // proponi_giornata: compiti nuovi
const FLOW_ROWS_MAX = 8;         // proponi_giornata: righe
const FLOW_ORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const TYPES = ['notizia', 'analisi', 'curiosita', 'da_tenere_docchio'] as const;
const AREAS: Record<string, string> = {
  misto: 'misto: notizie italiane quando esistono fonti italiane rilevanti, altrimenti internazionali',
  italia: 'Italia (fonti e fatti italiani)',
  europa: 'Europa',
  mondo: 'mondo (fonti internazionali, anche in inglese; scrivi comunque in italiano)',
};
const LEVELS: Record<Level, string> = {
  divulgativo: 'divulgativo: spiega in modo chiaro per un lettore curioso non esperto, niente gergo non spiegato',
  tecnico: 'tecnico: il lettore è esperto, usa i termini del settore e dai dettagli tecnici, numeri e metodi',
};
const FOLLOWS_MAX = 6;          // storie seguite controllate ogni mattina (una chiamata ciascuna)
const FOLLOW_ITEMS_MAX = 2;     // novità al massimo per storia
const PROFILE_MIN_SIGNALS = 5;  // sotto, niente profilo dei gusti
const PROFILE_DAYS = 30;        // eventi considerati per il profilo
const PROFILE_MAX_AGE_DAYS = 7; // al mattino si rigenera se più vecchio (e non modificato a mano)
const POS_EVENTS = ['open', 'chat', 'save', 'share', 'up', 'more'];
const NEG_EVENTS = ['down', 'less'];

// Campi JSON di ogni voce (i nomi sono letti da parseItems e dal client, non cambiarli).
const ITEM_FIELDS = `Ogni voce ha questi campi, in quest'ordine:
- "title": titolo in italiano, massimo 14 parole, niente clickbait. Deve essere una frase vera, con soggetto e verbo, non telegrafica.
  Sbagliato: "Rischio 230 miliardi ricavi bancari da stablecoin". Giusto: "Le stablecoin potrebbero togliere alle banche 230 miliardi di ricavi".
- "subtopic": sotto-argomento breve
- "tags": 2-4 parole chiave minuscole
- "type": uno tra ${TYPES.map(x => `"${x}"`).join(', ')}
- "summary": 2-3 frasi concrete in italiano: cosa è successo, con fatti, numeri e nomi
- "whyItMatters": una frase su perché conta
- "source": nome della testata o del sito da cui viene il fatto (se più testate, la più autorevole)
- "url": link all'articolo originale, solo se lo hai trovato con la ricerca, altrimenti ""
- "publishedAt": data di pubblicazione, formato YYYY-MM-DD (con THH:MM se la conosci)
- "quality": oggetto con "specificity", "novelty", "importance", interi da 1 a 5, dati con SEVERITÀ:
  - specificity: 1 = generica, nessun dato concreto; 3 = qualche fatto o nome ma pochi dettagli; 5 = numeri, nomi e date precisi e verificabili.
  - novelty: 1 = cosa già nota o ripetuta da giorni; 3 = sviluppo nuovo di una storia già nota; 5 = fatto davvero nuovo (primo annuncio, scoperta, svolta).
  - importance: 1 = curiosità di nicchia senza conseguenze; 3 = conta per chi segue l'argomento; 5 = cambia le cose per molte persone, da prima pagina del settore.
  La maggior parte delle voci deve avere 2 o 3. Il 5 è raro: al massimo un solo 5 in tutto il gruppo. Nel dubbio, il voto più basso.`;

const SOURCE_RULES = `FONTI:
- Preferisci testate giornalistiche affermate, agenzie di stampa e fonti primarie (enti, aziende, studi, documenti ufficiali).
- Evita aggregatori, blog SEO, siti che ripubblicano comunicati stampa, contenuti sponsorizzati.
- Stesso fatto riportato da più testate = UNA sola voce, basata su tutte quelle fonti (non una voce per testata).`;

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

// Istruzioni di Flow (mode 'flow'); data, lingua, note e contesto sono aggiunti da flowSystem().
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

const DEFAULT_TOPICS: Topic[] = [
  { id: 'tech', label: 'Tech' }, { id: 'sport', label: 'Sport' },
  { id: 'crypto', label: 'Crypto' }, { id: 'scienza', label: 'Scienza' },
];
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Expose-Headers': 'x-dayflow-model',
};

type Level = 'divulgativo' | 'tecnico';
// area: chiave di AREAS, oppure null = usa settings.area
type Topic = { id: string; label: string; focus?: string; exclude?: string; area?: string | null; level?: Level };
// prefs scritte dal client: moreSub/lessSub = "topicId:sotto-argomento"; blockedSources = nome o dominio
type Prefs = { moreSub?: string[]; lessSub?: string[]; blockedSources?: string[] };
type Settings = {
  area?: string; maxAgeDays?: number; profile?: string;
  profileAt?: string; profileManual?: boolean; prefs?: Prefs;
  // "Ricomincia da zero" della nuova UI: il profilo ignora gli eventi precedenti (solo date valide e non future)
  resetAt?: string;
};
// deno-lint-ignore no-explicit-any
type Item = Record<string, any> & { title: string; title_key: string; published_at: string | null };
type Follow = { id: string; topic_id: string; title: string; summary: string; url: string | null; created_at: string; checked_at: string | null; updates: number };
type WebChunk = { uri: string; title: string };
// deno-lint-ignore no-explicit-any
type Body = {
  mode?: string; force?: boolean; topicId?: string; model?: string; stream?: boolean; request?: any; text?: unknown; voice?: unknown;
  // mode 'flow'
  lang?: unknown; oggi?: unknown; allenamenti?: unknown; conversazione?: unknown; contesto?: unknown;
  // mode 'flow', messaggio vocale: { mime, data (base64), ms }
  audio?: unknown;
};
type Usage = { prompt: number; output: number; thinking: number; tool: number; total: number };

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  if (!GEMINI_KEY) return json({ error: 'GEMINI_API_KEY mancante nei segreti' }, 500);
  const admin = ADMIN;
  let body: Body = {};
  try { body = await req.json(); } catch { /* body vuoto */ }

  // ── cron ──
  const cronHdr = req.headers.get('x-cron-secret');
  if (cronHdr !== null) {
    if (!CRON_SECRET || !safeEqual(cronHdr, CRON_SECRET)) return json({ error: 'forbidden' }, 403);
    if (!body.force && romeParts().hour !== 6) return json({ skipped: 'non sono le 6 a Roma' });
    EdgeRuntime.waitUntil(runMorning(admin, !!body.force));
    return json({ started: true }, 202);
  }

  // ── app (utente loggato) ──
  // Errori in forma Gemini ({ error: { message } }): il client li gestisce come quelli di Gemini.
  // 'dayflow-auth' / 'dayflow-rate' sono riconosciuti dal client (feedErrorMessage).
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: userData, error: authErr } = await admin.auth.getUser(token);
  const user = userData?.user;
  if (authErr || !user) return json({ error: { message: 'dayflow-auth' } }, 401);
  const MODES = ['proxy', 'models', 'profile', 'tts', 'tts-voices', 'coach', 'flow'];
  const mode = typeof body.mode === 'string' && MODES.includes(body.mode) ? body.mode : 'more';
  if ((mode === 'tts' || mode === 'tts-voices') && !TTS_ON) return json({ error: { message: 'dayflow-tts-off' } }, 503);
  // tts-voices: niente limite orario (elenco in cache, nessun costo) e nessuna riga in feed_runs
  if (mode !== 'tts-voices') {
    const limit = mode === 'more' || mode === 'profile' ? MAX_MORE_PER_HOUR : mode === 'tts' ? MAX_TTS_PER_HOUR
      : mode === 'coach' || mode === 'flow' ? MAX_COACH_PER_HOUR : MAX_PROXY_PER_HOUR;
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await admin.from('feed_runs').select('id', { count: 'exact', head: true })
      .eq('user_id', user.id).eq('kind', mode).gte('started_at', since);
    if ((count ?? 0) >= limit) return json({ error: { message: 'dayflow-rate' } }, 429);
  }
  try {
    if (mode === 'tts') return await synthTts(admin, user.id, body);
    if (mode === 'tts-voices') return await ttsVoices();
    if (mode === 'coach') return await coachChat(admin, user.id, token, body);
    if (mode === 'flow') return await flowChat(admin, user.id, token, body);
    if (mode === 'proxy') return await proxyGemini(admin, user.id, body);
    if (mode === 'models') return await listModels(admin, user.id);
    if (mode === 'profile') {
      const p = await buildProfile(admin, user.id);
      if (!p.ok) return json({ error: 'dayflow-few-signals', signals: p.signals }, 422);
      return json({ profile: p.profile, profileAt: p.profileAt });
    }
    const res = await generateForUser(admin, user.id, 'more', MORE_TOTAL, body.topicId);
    return json(res, res.ok ? 200 : 502);
  } catch (e) {
    return json({ error: { message: String((e as Error)?.message ?? e) } }, 500);
  }
});

// ── proxy Gemini per approfondimenti e chat (la chiave resta nel cloud) ──────
// body: { mode: 'proxy', model?, stream?, request: { contents, systemInstruction?, generationConfig?, tools? } }
// Risposta: quella di Gemini così com'è (JSON, oppure SSE se stream), con lo stesso status.
async function proxyGemini(admin: SupabaseClient, userId: string, body: Body) {
  const t0 = Date.now();
  const r = body.request ?? {};
  if (!Array.isArray(r.contents) || !r.contents.length) return json({ error: { message: 'contents mancante' } }, 400);
  const tools = (Array.isArray(r.tools) ? r.tools : [])
    // deno-lint-ignore no-explicit-any
    .filter((t: any) => t && typeof t === 'object' && (('google_search' in t) || ('url_context' in t)))
    // deno-lint-ignore no-explicit-any
    .map((t: any) => ('google_search' in t ? { google_search: {} } : { url_context: {} }));
  const requested = typeof body.model === 'string' && MODEL_RE.test(body.model) ? body.model : MODEL;
  // Il thinkingConfig arriva dal client per il modello richiesto: se si passa a un altro modello
  // (ritirato → sostituto) va ricalcolato, e col thinking acceso serve più spazio in uscita.
  const build = (m: string) => {
    const request: Record<string, unknown> = { contents: r.contents };
    if (r.systemInstruction) request.systemInstruction = r.systemInstruction;
    if (tools.length) request.tools = tools;
    const gc = r.generationConfig && typeof r.generationConfig === 'object' ? { ...r.generationConfig } : null;
    if (gc && m !== requested) {
      const tc = thinkingConfig(m, true);
      if (tc) gc.thinkingConfig = tc; else { delete gc.thinkingConfig; if (gc.maxOutputTokens) gc.maxOutputTokens = Math.max(gc.maxOutputTokens, 8192); }
    }
    if (gc) request.generationConfig = gc;
    return request;
  };
  const { res, model } = await callGemini(requested, m => ({
    url: `${API}models/${encodeURIComponent(m)}:${body.stream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`,
    body: JSON.stringify(build(m)),
  }), 140_000);
  const hdr = { ...CORS, 'x-dayflow-model': model };
  const log = (ok: boolean, detail: Record<string, unknown>) =>
    EdgeRuntime.waitUntil(Promise.resolve(admin.from('feed_runs').insert({ user_id: userId, kind: 'proxy', ms: Date.now() - t0, ok, inserted: 0, detail: { model, stream: !!body.stream, tools: tools.length, ...detail } })));
  if (!res.ok) {
    const j = await res.json().catch(() => null);
    log(false, { status: res.status, error: j?.error?.message });
    return new Response(JSON.stringify(j ?? { error: { message: 'HTTP ' + res.status } }), { status: res.status, headers: { ...hdr, 'Content-Type': 'application/json' } });
  }
  log(true, model !== requested ? { requested } : {});
  if (body.stream) return new Response(res.body, { status: 200, headers: { ...hdr, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' } });
  return new Response(await res.text(), { status: 200, headers: { ...hdr, 'Content-Type': 'application/json' } });
}

// ── elenco modelli disponibili per la chiave del cloud ──────────────────────
async function listModels(admin: SupabaseClient, userId: string) {
  const all: unknown[] = [];
  let token = '';
  for (let page = 0; page < 5; page++) {
    const res = await fetch(`${API}models?pageSize=200${token ? '&pageToken=' + encodeURIComponent(token) : ''}`, { headers: { 'x-goog-api-key': GEMINI_KEY } });
    const j = await res.json().catch(() => null);
    if (!res.ok) return json(j ?? { error: { message: 'HTTP ' + res.status } }, res.status);
    all.push(...(j?.models ?? []));
    token = j?.nextPageToken ?? '';
    if (!token) break;
  }
  await admin.from('feed_runs').insert({ user_id: userId, kind: 'models', ms: 0, ok: true, inserted: 0, detail: { n: all.length } });
  return json({ models: all });
}

// ── Text-to-Speech per "Ascolta" (Google Cloud, voci Chirp 3 HD) ─────────────
// body: { mode: 'tts', text, voice? } → 200 { audio: base64 MP3, chars, voice }.
// Errori ({ error: { message } }): 400 testo mancante / 'dayflow-tts-long' (> TTS_MAX_CHARS) /
// voce non valida o rifiutata da Google; 429 'dayflow-tts-quota' (tetto mensile del progetto);
// 503 'dayflow-tts-off' (manca GOOGLE_TTS_KEY) o consumo non verificabile; 502 errore di Google.
// Ogni chiamata va in feed_runs (kind 'tts', inserted = caratteri sintetizzati, 0 se fallita):
// la somma del mese è il consumo di tutto il progetto.
// ── autenticazione Text-to-Speech ───────────────────────────────────────────
// Con GOOGLE_TTS_SA: JWT firmato RS256 con la chiave privata del service account → token OAuth2
// (valido 1h, tenuto in memoria fino a 5 minuti dalla scadenza). Altrimenti chiave API.
const ttsTok = { token: '', exp: 0 };
function b64url(data: Uint8Array | string) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function ttsAccessToken(): Promise<string> {
  if (ttsTok.token && Date.now() < ttsTok.exp - 300_000) return ttsTok.token;
  let sa: { client_email?: string; private_key?: string; token_uri?: string };
  try { sa = JSON.parse(TTS_SA); } catch { throw new Error('GOOGLE_TTS_SA non è un JSON valido'); }
  if (!sa.client_email || !sa.private_key) throw new Error('GOOGLE_TTS_SA senza client_email/private_key');
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64url(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform', aud: tokenUri, iat: now, exp: now + 3600,
  }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned)));
  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + b64url(sig) }),
    signal: AbortSignal.timeout(15_000),
  });
  const j = await res.json().catch(() => null);
  if (!res.ok || typeof j?.access_token !== 'string') throw new Error(`token service account ${res.status}: ${j?.error_description ?? j?.error ?? ''}`);
  ttsTok.token = j.access_token;
  ttsTok.exp = Date.now() + (Number(j.expires_in) || 3600) * 1000;
  return ttsTok.token;
}
async function ttsAuth(): Promise<Record<string, string>> {
  return TTS_SA ? { Authorization: `Bearer ${await ttsAccessToken()}` } : { 'x-goog-api-key': TTS_KEY };
}

async function synthTts(admin: SupabaseClient, userId: string, body: Body) {
  const t0 = Date.now();
  const text = typeof body.text === 'string' ? body.text.replace(/\s+/g, ' ').trim() : '';
  if (!text) return json({ error: { message: 'testo mancante' } }, 400);
  if (text.length > TTS_MAX_CHARS) return json({ error: { message: 'dayflow-tts-long' } }, 400);
  if (body.voice != null && body.voice !== '' && !(typeof body.voice === 'string' && TTS_VOICE_RE.test(body.voice)))
    return json({ error: { message: 'voce non valida' } }, 400);
  const voice = typeof body.voice === 'string' && body.voice ? body.voice : TTS_DEFAULT_VOICE;
  let used: number;
  try { used = await ttsMonthChars(); }
  catch (e) {
    console.error('tts quota', e);
    return json({ error: { message: 'quota voce non verificabile' } }, 503); // nel dubbio non si spende
  }
  if (used + text.length > TTS_MONTH_CAP) return json({ error: { message: 'dayflow-tts-quota' } }, 429);
  const log = (ok: boolean, detail: Record<string, unknown>) =>
    EdgeRuntime.waitUntil(Promise.resolve(admin.from('feed_runs').insert({ user_id: userId, kind: 'tts', ms: Date.now() - t0, ok, inserted: ok ? text.length : 0, detail: { voice, chars: text.length, ...detail } })));
  let auth: Record<string, string>;
  try { auth = await ttsAuth(); }
  catch (e) { const m = String((e as Error)?.message ?? e); log(false, { error: m }); return json({ error: { message: `tts auth: ${m}` } }, 502); }
  const res = await fetch(`${TTS_API}text:synthesize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...auth },
    body: JSON.stringify({ input: { text }, voice: { languageCode: 'it-IT', name: voice }, audioConfig: { audioEncoding: 'MP3' } }),
    signal: AbortSignal.timeout(30_000),
  }).catch(e => { console.error('tts fetch', e); return null; });
  if (!res) { log(false, { error: 'rete' }); return json({ error: { message: 'tts: Google non risponde' } }, 502); }
  const j = await res.json().catch(() => null);
  if (!res.ok || typeof j?.audioContent !== 'string') {
    const msg = String(j?.error?.message ?? 'risposta senza audio');
    log(false, { status: res.status, error: msg });
    // 400 = testo o voce rifiutati; il resto (chiave, quota Google, 5xx) è un problema del cloud
    return json({ error: { message: `tts ${res.status}: ${msg}` } }, res.status === 400 ? 400 : 502);
  }
  log(true, {});
  return json({ audio: j.audioContent, chars: text.length, voice });
}

// Caratteri TTS del mese (UTC) di tutti gli utenti. Lettura incrementale per id: a ogni chiamata
// si leggono solo le righe nuove (PostgREST restituisce al più ~1000 righe per richiesta, e se ne
// dà meno il resto arriva alla chiamata dopo). Una riga scritta in ritardo con un id più basso di
// una già letta può sfuggire: per questo il tetto è sotto il milione gratuito.
const ttsMonth = { month: '', sum: 0, lastId: 0 };
async function ttsMonthChars(): Promise<number> {
  const now = new Date();
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  if (ttsMonth.month !== month) { ttsMonth.month = month; ttsMonth.sum = 0; ttsMonth.lastId = 0; }
  for (let page = 0; page < 50; page++) {
    const { data, error } = await ADMIN.from('feed_runs').select('id, inserted')
      .eq('kind', 'tts').gte('started_at', month).gt('id', ttsMonth.lastId)
      .order('id', { ascending: true }).limit(1000);
    if (error) throw new Error('feed_runs: ' + error.message);
    const rows = data ?? [];
    for (const r of rows) {
      ttsMonth.sum += Number(r.inserted) || 0;
      ttsMonth.lastId = Math.max(ttsMonth.lastId, Number(r.id) || 0);
    }
    if (rows.length < 1000) break;
  }
  return ttsMonth.sum;
}

// Voci italiane Chirp 3 HD (in memoria 24 h) + consumo del mese per le impostazioni.
type TtsVoice = { name: string; gender: string };
let ttsVoiceCache: { at: number; voices: TtsVoice[] } | null = null;
async function ttsVoices() {
  if (!ttsVoiceCache || Date.now() - ttsVoiceCache.at > TTS_VOICES_TTL) {
    let auth: Record<string, string>;
    try { auth = await ttsAuth(); }
    catch (e) { return json({ error: { message: `tts auth: ${String((e as Error)?.message ?? e)}` } }, 502); }
    const res = await fetch(`${TTS_API}voices?languageCode=it-IT`, { headers: auth, signal: AbortSignal.timeout(15_000) }).catch(() => null);
    const j = res ? await res.json().catch(() => null) : null;
    if (!res || !res.ok) return json({ error: { message: `tts-voices ${res?.status ?? 'rete'}: ${j?.error?.message ?? ''}` } }, 502);
    const voices: TtsVoice[] = (Array.isArray(j?.voices) ? j.voices : [])
      // deno-lint-ignore no-explicit-any
      .filter((v: any) => typeof v?.name === 'string' && v.name.includes('Chirp3-HD') && TTS_VOICE_RE.test(v.name)
        && (!Array.isArray(v.languageCodes) || v.languageCodes.includes('it-IT')))
      // deno-lint-ignore no-explicit-any
      .map((v: any) => ({ name: String(v.name), gender: String(v.ssmlGender ?? '') }));
    voices.sort((a, b) => a.name.localeCompare(b.name));
    ttsVoiceCache = { at: Date.now(), voices };
  }
  let monthChars: number | null = null;
  try { monthChars = await ttsMonthChars(); } catch (e) { console.error('tts quota', e); }
  return json({ voices: ttsVoiceCache.voices, monthChars, cap: TTS_MONTH_CAP, defaultVoice: TTS_DEFAULT_VOICE });
}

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
  | { tipo: 'cardio'; id: string; data: string; titolo: string; op: 'registrato' | 'previsto' }
  // Flow: azioni applicate dal client (nessuna scrittura qui)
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
type CoachCtx = { db: SupabaseClient; userId: string; notes: CoachNote[]; azioni: CoachAction[]; proposals: number; flow?: FlowCtx };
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

// ── validazione schede: tenere allineato a js/allenamenti-data.js ──
// (PLAN_LIMITS, normalizePlan, validatePlan e le loro funzioni di supporto: la funzione non può
// importare file del repo. Stesso formato di esercizi e stessi id "e1", "e2"… del client.)
const PLAN_LIMITS = Object.freeze({
  nome: 80, esercizi: 20, serie: 10, repsMax: 100, kgMax: 500, kgStep: 0.25,
  recuperoMax: 600, recuperoDefault: 90, gruppo: 20, nota: 500, notaCoach: 2000,
});
const PLAN_STATI = ['attiva', 'proposta', 'archiviata'];
const PLAN_FONTI = ['app', 'coach'];
const wkClamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
// deno-lint-ignore no-explicit-any
const wkIsObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const wkIsIntIn = (n: number, a: number, b: number) => Number.isInteger(n) && n >= a && n <= b;
function wkParseNum(v: unknown): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') { const s = v.trim().replace(',', '.'); return s === '' ? NaN : Number(s); }
  return NaN;
}
function wkNormReps(v: unknown, fallback = 0) {
  const n = wkParseNum(v);
  return Number.isFinite(n) ? wkClamp(Math.round(n), 0, PLAN_LIMITS.repsMax) : fallback;
}
function wkNormKg(v: unknown, fallback = 0) {
  const n = wkParseNum(v);
  if (!Number.isFinite(n)) return fallback;
  return wkClamp(Math.round(n / PLAN_LIMITS.kgStep) * PLAN_LIMITS.kgStep, 0, PLAN_LIMITS.kgMax);
}
const wkIsKg = (n: number) => Number.isFinite(n) && n >= 0 && n <= PLAN_LIMITS.kgMax &&
  Math.abs(n / PLAN_LIMITS.kgStep - Math.round(n / PLAN_LIMITS.kgStep)) < 1e-9;
function wkNormRecupero(v: unknown) {
  const n = wkParseNum(v);
  return Number.isFinite(n) ? wkClamp(Math.round(n), 0, PLAN_LIMITS.recuperoMax) : PLAN_LIMITS.recuperoDefault;
}
const wkCleanLine = (v: unknown, max: number) => (typeof v === 'string' || typeof v === 'number')
  ? String(v).replace(/\s+/g, ' ').trim().slice(0, max) : '';
const wkCleanText = (v: unknown, max: number) => typeof v === 'string' ? v.trim().slice(0, max) : '';
function wkNormGiorni(v: unknown) {
  if (!Array.isArray(v)) return [];
  const set = new Set(v.map(wkParseNum).filter(n => wkIsIntIn(n, 1, 7)));
  return [...set].sort((a, b) => a - b);
}
const wkCleanId = (v: unknown) => (typeof v === 'string' || typeof v === 'number') ? String(v).trim().slice(0, 40) : '';
function wkNormExercises(list: unknown) {
  const raw = Array.isArray(list) ? list.slice(0, PLAN_LIMITS.esercizi) : [];
  const used = new Set<string>();
  const ids = raw.map(e => {
    const id = wkCleanId(wkIsObj(e) ? e.id : null);
    if (!id || used.has(id)) return '';
    used.add(id);
    return id;
  });
  let k = 1;
  return raw.map((e, i) => {
    // deno-lint-ignore no-explicit-any
    const src: Record<string, any> = wkIsObj(e) ? e : {};
    let id = ids[i];
    if (!id) { while (used.has('e' + k)) k++; id = 'e' + k; used.add(id); }
    const serie = (Array.isArray(src.serie) ? src.serie.slice(0, PLAN_LIMITS.serie) : []).map((s: unknown) => {
      // deno-lint-ignore no-explicit-any
      const r: Record<string, any> = wkIsObj(s) ? s : {};
      return { reps: wkNormReps(r.reps), kg: wkNormKg(r.kg) };
    });
    return {
      id,
      nome: wkCleanLine(src.nome, PLAN_LIMITS.nome),
      gruppo: wkCleanLine(src.gruppo, PLAN_LIMITS.gruppo) || null,
      recupero: wkNormRecupero(src.recupero),
      nota: wkCleanText(src.nota, PLAN_LIMITS.nota),
      serie,
    };
  });
}
// Come normalizePlan del client, senza id/user_id/created_at/updated_at (li crea il database).
function wkNormalizePlan(p: unknown) {
  // deno-lint-ignore no-explicit-any
  const src: Record<string, any> = wkIsObj(p) ? p : {};
  return {
    nome: wkCleanLine(src.nome, PLAN_LIMITS.nome),
    giorni: wkNormGiorni(src.giorni),
    esercizi: wkNormExercises(src.esercizi),
    stato: PLAN_STATI.includes(src.stato) ? src.stato as string : 'attiva',
    fonte: PLAN_FONTI.includes(src.fonte) ? src.fonte as string : 'app',
    nota_coach: wkCleanText(src.nota_coach, PLAN_LIMITS.notaCoach) || null,
  };
}
function wkValidatePlan(p: unknown): { ok: boolean; errors: string[] } {
  const L = PLAN_LIMITS;
  if (!wkIsObj(p)) return { ok: false, errors: ['Scheda mancante'] };
  const errors: string[] = [];

  const nome = typeof p.nome === 'string' ? p.nome.trim() : '';
  if (!nome) errors.push('Nome della scheda mancante');
  else if (nome.length > L.nome) errors.push(`Nome della scheda troppo lungo (massimo ${L.nome} caratteri)`);

  if (p.giorni != null) {
    if (!Array.isArray(p.giorni) || p.giorni.some((g: unknown) => !wkIsIntIn(wkParseNum(g), 1, 7))) {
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

  p.esercizi.forEach((e: unknown, i: number) => {
    if (!wkIsObj(e)) { errors.push(`Esercizio ${i + 1}: formato non valido`); return; }
    const en = typeof e.nome === 'string' ? e.nome.trim() : '';
    const tag = `Esercizio ${i + 1}${en ? ` (${en.slice(0, 40)})` : ''}`;
    if (!en) errors.push(`${tag}: nome mancante`);
    else if (en.length > L.nome) errors.push(`${tag}: nome troppo lungo (massimo ${L.nome} caratteri)`);
    if (e.gruppo != null) {
      if (typeof e.gruppo !== 'string') errors.push(`${tag}: il gruppo di superserie deve essere un testo o null`);
      else if (e.gruppo.trim().length > L.gruppo) errors.push(`${tag}: gruppo troppo lungo (massimo ${L.gruppo} caratteri)`);
    }
    if (e.recupero != null && !wkIsIntIn(wkParseNum(e.recupero), 0, L.recuperoMax)) {
      errors.push(`${tag}: recupero in secondi, intero da 0 a ${L.recuperoMax}`);
    }
    if (e.nota != null) {
      if (typeof e.nota !== 'string') errors.push(`${tag}: la nota deve essere un testo`);
      else if (e.nota.trim().length > L.nota) errors.push(`${tag}: nota troppo lunga (massimo ${L.nota} caratteri)`);
    }
    if (!Array.isArray(e.serie) || !e.serie.length) { errors.push(`${tag}: serve almeno una serie`); return; }
    if (e.serie.length > L.serie) errors.push(`${tag}: massimo ${L.serie} serie`);
    e.serie.forEach((s: unknown, j: number) => {
      const st = `${tag}, serie ${j + 1}`;
      if (!wkIsObj(s)) { errors.push(`${st}: formato non valido`); return; }
      if (!wkIsIntIn(wkParseNum(s.reps), 0, L.repsMax)) errors.push(`${st}: ripetizioni intere da 0 a ${L.repsMax}`);
      if (s.kg != null && !wkIsKg(wkParseNum(s.kg))) errors.push(`${st}: kg da 0 a ${L.kgMax}, a passi di 0,25`);
    });
  });

  return { ok: errors.length === 0, errors };
}
// ── fine della parte da tenere allineata ──

// Tabella mancante (sql/05 o sql/06 non eseguito)?
function isMissingTable(err: { code?: string; message?: string } | null | undefined) {
  if (!err) return false;
  return err.code === '42P01' || err.code === 'PGRST205' || /does not exist|could not find the table/i.test(err.message ?? '');
}
// Oggi a Roma: ISO, giorno della settimana (1 = lun … 7 = dom) e una data N giorni prima.
function romeDay() {
  const { y, m, d } = romeParts();
  const base = Date.UTC(y, m - 1, d);
  return {
    iso: new Date(base).toISOString().slice(0, 10),
    weekday: ((new Date(base).getUTCDay() + 6) % 7) + 1,
    minus: (n: number) => new Date(base - n * 86400_000).toISOString().slice(0, 10),
  };
}
const coachDays = (v: unknown) => { const n = Math.round(wkParseNum(v)); return Number.isFinite(n) ? wkClamp(n, 1, 120) : 28; };
const kgTxt = (v: unknown) => String(Math.round(wkNormKg(v) * 100) / 100);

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

function flowSystem(notes: CoachNote[], body: Body, allenamenti: boolean) {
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
  if (!wkIsObj(raw)) return out;
  for (const h of Array.isArray(raw.abitudini) ? raw.abitudini : []) {
    if (wkIsObj(h) && typeof h.id === 'string' && h.id) out.habits.push({ id: h.id, nome: clean(h.nome, 120), freq: String(h.freq ?? '') });
  }
  for (const g of Array.isArray(raw.giorni) ? raw.giorni : []) {
    if (!wkIsObj(g)) continue;
    const ds = coachDs(g.data);
    if (!ds) continue;
    out.tasks.set(ds, Array.isArray(g.compiti) ? g.compiti.length : 0);
    // deno-lint-ignore no-explicit-any
    out.events.set(ds, new Set((Array.isArray(g.impegni) ? g.impegni : []).filter(wkIsObj).map((e: any) => String(e.id ?? ''))));
  }
  return out;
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
// Flow: strumenti sulle giornate (validati sul contesto, nessuna scrittura: un'azione con id per il client) e,
// per tutti gli altri nomi, quelli del Coach.
// deno-lint-ignore no-explicit-any
async function flowRunTool(ctx: CoachCtx, name: string, args: Record<string, any>): Promise<unknown> {
  if (!FLOW_DAY_TOOLS.has(name)) return await coachRunTool(ctx, name, args);
  if (ctx.azioni.length >= COACH_MAX_WRITES) {
    return { errore: `Limite di ${COACH_MAX_WRITES} modifiche per messaggio raggiunto: riassumi quello che hai fatto e chiedi all'utente di continuare in un nuovo messaggio.` };
  }
  const f = ctx.flow ?? flowCtxOf(null);
  const id = crypto.randomUUID();
  const inRange = (ds: string, from: number, to: number) => { const n = daysFromToday(ds); return n >= from && n <= to; };
  switch (name) {
    case 'aggiungi_impegno': {
      const data = coachDs(args.data), titolo = clean(args.titolo, 120);
      if (!data || !inRange(data, 0, FLOW_DAYS_AHEAD)) return { errore: `data non valida: serve un giorno tra oggi e +${FLOW_DAYS_AHEAD} (YYYY-MM-DD)` };
      if (!titolo) return { errore: 'titolo mancante' };
      const o = typeof args.ora === 'string' && FLOW_ORA_RE.test(args.ora.trim()) ? args.ora.trim() : null;
      const d = Math.round(wkParseNum(args.durata));
      const durata = Number.isFinite(d) ? wkClamp(d, 5, 1440) : 60;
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
  if (!wkIsObj(r)) return 'riga non valida';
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
    out.esercizi = (Array.isArray(s.esercizi) ? s.esercizi : []).filter(wkIsObj).map((e: Record<string, unknown>) => {
      const serie = (Array.isArray(e.serie) ? e.serie : []).filter(wkIsObj);
      return {
        nome: wkCleanLine(e.nome, PLAN_LIMITS.nome),
        fatte: serie.filter(x => x.fatto).map(x => `${kgTxt(x.kg)}×${wkNormReps(x.reps)}`).join(', ') || 'nessuna',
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
    esercizi: (Array.isArray(p.esercizi) ? p.esercizi : []).filter(wkIsObj).map((e: Record<string, unknown>) => ({
      nome: e.nome, gruppo: e.gruppo ?? null, recupero: e.recupero,
      ...(typeof e.nota === 'string' && e.nota ? { nota: e.nota } : {}),
      serie: (Array.isArray(e.serie) ? e.serie : []).filter(wkIsObj).map(s => ({ reps: wkNormReps(s.reps), kg: wkNormKg(s.kg) })),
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
  let r = await ctx.db.from('cardio_logs').select('id, data, tipo, min, km, kcal, nota, stato')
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
  const n = wkParseNum(v);
  if (!Number.isFinite(n) || n < 0 || n > max) return undefined;
  return int ? Math.round(n) : Math.round(n * 100) / 100;
}
// Nome di esercizio per i confronti, come normName del client: minuscole, senza accenti, spazi singoli.
const exKey = (v: unknown) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const planId = (v: unknown) => typeof v === 'string' ? v.trim().replace(/^\[|\]$/g, '') : '';

// ── modifica_scheda: unisce i campi passati, stessa validazione di proponi_scheda ──
// Gli esercizi nuovi con lo stesso nome di uno di prima ne riprendono l'id (wkNormExercises tiene gli id validi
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
    const old = esercizi.filter(wkIsObj);
    const used = new Set<string>();
    esercizi = Array.isArray(args.esercizi) ? args.esercizi.map((e: unknown) => {
      if (!wkIsObj(e)) return e;
      const prev = old.find(o => typeof o.id === 'string' && !used.has(o.id) && exKey(o.nome) === exKey(e.nome));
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
  const v = wkValidatePlan(raw);
  if (!v.ok) return { errore: v.errors.slice(0, 20) };
  const p = wkNormalizePlan(raw);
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
  const v = wkValidatePlan({ nome: 'x', esercizi: args.esercizi });
  if (!v.ok) return { errore: v.errors.slice(0, 20) };
  const add = wkNormExercises(args.esercizi);
  const minN = wkParseNum(args.minuti);
  const minuti = Number.isFinite(minN) ? wkClamp(Math.round(minN), 1, 600) : COACH_WORKOUT_MIN;
  const nota = wkCleanText(args.nota, PLAN_LIMITS.nota);
  let ini = romeTimeMs(ds, COACH_WORKOUT_HOUR), fin = ini + minuti * 60_000;
  if (fin > Date.now()) { fin = Date.now(); ini = fin - minuti * 60_000; }

  const { data: cur, error } = await ctx.db.from('workout_sessions').select('id, scheda_nome, inizio, fine, riposo, nota, esercizi').eq('data', ds).maybeSingle();
  if (error) return dbError(error);

  // deno-lint-ignore no-explicit-any
  const list: any[] = cur && Array.isArray(cur.esercizi) ? cur.esercizi.filter(wkIsObj).map((e: any) => ({ ...e, serie: Array.isArray(e.serie) ? [...e.serie] : [] })) : [];
  const used = new Set(list.map(e => String(e.id ?? '')));
  let k = 1, serieAggiunte = 0;
  const avvisi: string[] = [];
  for (const e of add) {
    const sets = e.serie.map(s => ({ reps: s.reps, kg: s.kg, fatto: true, ts: null }));
    const match = list.find(x => exKey(x.nome) === exKey(e.nome));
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
    titolo = wkCleanLine(args.scheda_nome, PLAN_LIMITS.nome) || 'Registrato dal Coach';
    const ins = await ctx.db.from('workout_sessions').insert({
      data: ds, scheda_id: null, scheda_nome: titolo, inizio: new Date(ini).toISOString(), fine: new Date(fin).toISOString(),
      riposo: false, nota: nota || null, esercizi: list,
    }).select('id').single();
    if (ins.error) return dbError(ins.error);
    sid = ins.data.id;
  } else {
    titolo = cur.scheda_nome || wkCleanLine(args.scheda_nome, PLAN_LIMITS.nome) || 'Allenamento';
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
  const tipo = wkCleanLine(args.tipo, 40);
  if (!tipo) return { errore: 'tipo mancante (es. "Corsa")' };
  const min = optNum(args.min, 1440, true), km = optNum(args.km, 1000, false);
  const kcal = stato === 'fatto' ? optNum(args.kcal, 20000, true) : null;
  if (min === undefined) return { errore: 'min: minuti interi da 0 a 1440' };
  if (km === undefined) return { errore: 'km: da 0 a 1000' };
  if (kcal === undefined) return { errore: 'kcal: intere da 0 a 20000' };
  const nota = wkCleanText(args.nota, 300);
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
const dsWeekday = (ds: string) => ((new Date(ds + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;
const dsAdd = (ds: string, n: number) => new Date(Date.parse(ds + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10);
// deno-lint-ignore no-explicit-any
type WkRow = Record<string, any>;
// Sessione iniziata (in corso, finita o abbandonata): inizio o almeno una serie fatta (come sessionStatus del client)
function wkStarted(s: WkRow | null | undefined) {
  if (!s || s.riposo || s.spostata_a) return false;
  if (s.inizio) return true;
  return (Array.isArray(s.esercizi) ? s.esercizi : []).some((e: WkRow) => wkIsObj(e) && Array.isArray(e.serie) && e.serie.some((x: WkRow) => wkIsObj(x) && x.fatto));
}
// ── da tenere allineato a js/allenamenti-data.js (planForDay, lastExercise, sessionFromPlan) ──
const wkMs = (v: unknown) => { const t = typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : 0; };
function wkNewerPlan(a: WkRow, b: WkRow) {
  const ua = wkMs(a.updated_at) || wkMs(a.created_at), ub = wkMs(b.updated_at) || wkMs(b.created_at);
  if (ua !== ub) return ua > ub;
  const ca = wkMs(a.created_at), cb = wkMs(b.created_at);
  if (ca !== cb) return ca > cb;
  return String(a.id ?? '') > String(b.id ?? '');
}
function wkPlanForDay(plans: WkRow[], ds: string) {
  const wd = dsWeekday(ds);
  let best: WkRow | null = null;
  for (const p of plans) {
    if (!wkIsObj(p) || p.stato !== 'attiva' || !Array.isArray(p.giorni)) continue;
    if (!p.giorni.some((g: unknown) => wkParseNum(g) === wd)) continue;
    if (!best || wkNewerPlan(p, best)) best = p;
  }
  return best;
}
// Ultima occorrenza dell'esercizio (stesso nome normalizzato) con almeno una serie fatta, prima di beforeDs
function wkLastExercise(nome: unknown, sessions: WkRow[], beforeDs: string) {
  const key = exKey(nome);
  if (!key) return null;
  let best: { data: string; esercizio: WkRow } | null = null;
  for (const s of sessions) {
    if (!wkIsObj(s) || typeof s.data !== 'string' || !Array.isArray(s.esercizi) || !(s.data < beforeDs)) continue;
    if (best && s.data <= best.data) continue;
    const e = s.esercizi.find((x: WkRow) => wkIsObj(x) && exKey(x.nome) === key && Array.isArray(x.serie) && x.serie.some((y: WkRow) => wkIsObj(y) && y.fatto));
    if (e) best = { data: s.data, esercizio: e };
  }
  return best;
}
// Serie precompilate con reps/kg della serie nella stessa posizione dell'ultima volta (se fatta), se no il target della scheda
function wkSessionFromPlan(plan: WkRow, ds: string, history: WkRow[]) {
  const p = wkNormalizePlan(plan);
  return {
    data: ds, scheda_id: UUID_RE.test(String(plan.id ?? '')) ? plan.id : null, scheda_nome: p.nome,
    inizio: null, fine: null, riposo: false, nota: null,
    esercizi: p.esercizi.map(e => {
      const last = wkLastExercise(e.nome, history, ds);
      const prev: WkRow[] = last ? last.esercizio.serie : [];
      return {
        id: e.id, nome: e.nome, gruppo: e.gruppo, recupero: e.recupero, nota: e.nota,
        serie: e.serie.map((s, i) => {
          const ps = wkIsObj(prev[i]) && prev[i].fatto ? prev[i] : null;
          return { reps: ps ? wkNormReps(ps.reps, s.reps) : s.reps, kg: ps ? wkNormKg(ps.kg, s.kg) : s.kg, fatto: false, ts: null };
        }),
      };
    }),
  };
}
// ── fine della parte da tenere allineata ──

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
      esercizi: from.esercizi.filter(wkIsObj).map((e: WkRow) => ({
        ...e, serie: (Array.isArray(e.serie) ? e.serie : []).filter(wkIsObj).map((x: WkRow) => ({ reps: wkNormReps(x.reps), kg: wkNormKg(x.kg), fatto: false, ts: null })),
      })),
    };
  } else {
    const pl = await ctx.db.from('workout_plans').select('id, nome, giorni, esercizi, stato, created_at, updated_at').eq('stato', 'attiva');
    if (pl.error) return dbError(pl.error);
    const plan = wkPlanForDay((pl.data ?? []) as WkRow[], da);
    if (!plan) return { errore: `nessuna scheda attiva per ${da}: niente da spostare` };
    const hist = await ctx.db.from('workout_sessions').select('data, esercizi').lt('data', a).order('data', { ascending: false }).limit(COACH_HISTORY_PREFILL);
    if (hist.error) return dbError(hist.error);
    arrivo = wkSessionFromPlan(plan, a, (hist.data ?? []) as WkRow[]);
  }
  let sostituisce: string | null = null;
  if (to && Array.isArray(to.esercizi) && to.esercizi.length) sostituisce = to.scheda_nome || 'scheda scelta';
  else if (to?.riposo) sostituisce = 'giorno di riposo';
  else {
    const pl = await ctx.db.from('workout_plans').select('id, nome, giorni, stato, created_at, updated_at').eq('stato', 'attiva');
    const p2 = pl.error ? null : wkPlanForDay((pl.data ?? []) as WkRow[], a);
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
  const v = wkValidatePlan(raw);
  if (!v.ok) return { errore: v.errors.slice(0, 20) };
  const p = wkNormalizePlan(raw);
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

// Testo di ripiego quando Gemini non scrive nulla.
function coachFallbackText(azioni: CoachAction[]) {
  if (!azioni.length) return 'Non sono riuscito a rispondere, riprova.';
  return 'Fatto:\n' + azioni.map(a => {
    switch (a.tipo) {
      case 'proposta': return `- proposta la scheda «${a.titolo}» (la trovi in Allenamenti → Schede)`;
      case 'nota': return `- nota «${a.titolo}» ${a.op}`;
      case 'scheda': return `- scheda «${a.titolo}» ${a.op}`;
      case 'allenamento': return `- allenamento ${a.op === 'eliminato' ? 'eliminato' : 'registrato'} il ${a.data}`;
      case 'spostamento': return `- allenamento «${a.titolo}» spostato dal ${a.da} al ${a.a}`;
      case 'cardio': return `- cardio «${a.titolo}» ${a.op === 'previsto' ? 'pianificato' : 'registrato'} il ${a.data}`;
      case 'impegno': return `- «${a.titolo}» in calendario il ${a.data}${a.ora ? ' alle ' + a.ora : ' (tutto il giorno)'}`;
      case 'compito': return `- compito «${a.testo}» il ${a.data}`;
      case 'abitudine': return `- «${a.nome}» ${a.stato} il ${a.data}`;
      case 'allenamento_sposta': return `- allenamento${a.titolo ? ' «' + a.titolo + '»' : ''} dal ${a.da} al ${a.a}`;
      case 'proposta_giornata': return `- proposta «${a.titolo}»: scegli le righe da applicare`;
      case 'settimana': return `- ${a.consiglio}`;
    }
  }).join('\n');
}

function coachChat(admin: SupabaseClient, userId: string, token: string, body: Body) {
  return agentChat(admin, userId, token, body, {
    kind: 'coach', conv: undefined, tools: COACH_TOOLS, system: notes => coachSystem(notes), runTool: coachRunTool,
  });
}
// ── vocale di Flow ──
// Il client manda l'audio registrato (MediaRecorder: audio/mp4 su iPhone, webm/ogg altrove) al posto del testo; va a
// Gemini come inlineData nella stessa richiesta del ciclo strumenti (una sola elaborazione, niente trascrizione a parte).
// Gemini restituisce quello che ha capito con lo strumento `trascrizione`, che diventa il testo salvato del messaggio
// utente; l'audio non si salva. Massimo ~60 s (FLOW_AUDIO_MAX_B64 ≈ 2,6 MB di base64, 60 s di mp4 su iPhone ≈ 1,5 MB).
const FLOW_AUDIO_MIMES = ['audio/mp4', 'audio/aac', 'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/wav', 'audio/x-m4a'];
const FLOW_AUDIO_MAX_B64 = 3_500_000;
const FLOW_AUDIO_MAX_MS = 75_000;
type FlowAudio = { mime: string; data: string; ms: number };
function flowAudioOf(raw: unknown): FlowAudio | null | 'bad' {
  if (raw == null) return null;
  if (!wkIsObj(raw)) return 'bad';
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

// Flow: conversazione = uuid valido, altrimenti null (= le righe di prima); allenamenti solo se il client li ha accesi.
function flowChat(admin: SupabaseClient, userId: string, token: string, body: Body) {
  const conv = typeof body.conversazione === 'string' && UUID_RE.test(body.conversazione) ? body.conversazione : null;
  const allenamenti = body.allenamenti !== false;
  const audio = flowAudioOf(body.audio);
  if (audio === 'bad') return Promise.resolve(json({ error: { message: 'audio non valido (formato o durata)' } }, 400));
  const tools = flowTools(allenamenti);
  // deno-lint-ignore no-explicit-any
  if (audio) (tools[0].functionDeclarations as any[]).push(FLOW_TRANSCRIPT_DECL);
  return agentChat(admin, userId, token, body, {
    kind: 'flow', conv, tools, flow: flowCtxOf(body.contesto), audio,
    system: notes => flowSystem(notes, body, allenamenti) + (audio ? '\n\n' + FLOW_AUDIO_PROMPT : ''), runTool: flowRunTool,
  });
}

type AgentOpts = {
  kind: 'coach' | 'flow';
  conv: string | null | undefined; // undefined = niente colonna conversazione (Coach)
  tools: unknown;
  flow?: FlowCtx;
  audio?: FlowAudio | null;   // Flow, messaggio vocale (al posto del testo)
  system: (notes: CoachNote[]) => string;
  // deno-lint-ignore no-explicit-any
  runTool: (ctx: CoachCtx, name: string, args: Record<string, any>) => Promise<unknown>;
};
// Ciclo comune di Coach e Flow: cronologia + note, giri di strumenti, salvataggio dei due messaggi, risposta.
async function agentChat(admin: SupabaseClient, userId: string, token: string, body: Body, opts: AgentOpts) {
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
  const ctx: CoachCtx = { db, userId, notes: ctxData.notes, azioni: [], proposals: 0, ...(opts.flow ? { flow: opts.flow } : {}) };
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
    EdgeRuntime.waitUntil(Promise.resolve(admin.from('feed_runs').insert({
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
      const args = wkIsObj(fc.args) ? fc.args : {};
      let result: unknown;
      if (audio && fc.name === 'trascrizione') {
        heard = clean(args.testo, COACH_TEXT_MAX);
        result = { ok: true };
      } else result = await opts.runTool(ctx, String(fc.name), args);
      responses.push({ functionResponse: { name: fc.name, response: { result }, ...(fc.id ? { id: fc.id } : {}) } });
    }
    contents.push({ role: 'user', parts: responses });
  }

  const testo = (reply || coachFallbackText(ctx.azioni)).slice(0, 8000);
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

// ── mattino: tutti gli utenti con argomenti salvati ────────────────────────
async function runMorning(admin: SupabaseClient, force: boolean) {
  const { data: profiles, error } = await admin.from('profiles').select('id').not('feed_topics', 'is', null);
  if (error) { console.error('profiles', error.message); return; }
  const todayStart = romeMidnightUtc();
  for (const p of profiles ?? []) {
    if (!force) {
      const { count } = await admin.from('feed_runs').select('id', { count: 'exact', head: true })
        .eq('user_id', p.id).eq('kind', 'morning').eq('ok', true).gte('started_at', todayStart);
      if ((count ?? 0) > 0) continue; // già fatto oggi
    }
    // 1. profilo dei gusti: settimanale, solo se non modificato a mano; gli errori non fermano il resto
    try {
      const { data: prof } = await admin.from('profiles').select('feed_settings').eq('id', p.id).maybeSingle();
      const s = readSettings(prof?.feed_settings);
      const at = s.profileAt ? Date.parse(s.profileAt) : NaN;
      if (!s.profileManual && (isNaN(at) || Date.now() - at > PROFILE_MAX_AGE_DAYS * 86400_000)) await buildProfile(admin, p.id);
    } catch (e) { console.error('profile', p.id, e); }
    // 2. notizie
    try { await generateForUser(admin, p.id, 'morning', MORNING_TOTAL); }
    catch (e) { console.error('morning', p.id, e); }
    // 3. storie seguite
    try { await checkFollows(admin, p.id); }
    catch (e) { console.error('follows', p.id, e); }
  }
  const old = new Date(Date.now() - KEEP_DAYS * 86400_000).toISOString();
  await admin.from('feed_items').delete().lt('created_at', old);
  await admin.from('feed_runs').delete().lt('started_at', new Date(Date.now() - 60 * 86400_000).toISOString());
}

// ── generazione per un utente ──────────────────────────────────────────────
async function generateForUser(admin: SupabaseClient, userId: string, kind: 'morning' | 'more', total: number, topicId?: string) {
  const t0 = Date.now();
  const { data: prof } = await admin.from('profiles').select('feed_topics, feed_settings').eq('id', userId).maybeSingle();
  const settings = readSettings(prof?.feed_settings);
  let topics = normalizeTopics(prof?.feed_topics);
  if (topicId) topics = topics.filter(t => t.id === topicId);
  if (!topics.length) topics = topicId ? [] : DEFAULT_TOPICS;
  if (!topics.length) return logRun(admin, userId, kind, t0, false, 0, { error: 'argomento sconosciuto', topicId });

  const sinceSeen = new Date(Date.now() - SEEN_DAYS * 86400_000).toISOString();
  const { data: seenRows } = await admin.from('feed_items').select('topic_id, title, title_key')
    .eq('user_id', userId).gte('created_at', sinceSeen).order('created_at', { ascending: false }).limit(1000);
  const seenKeys = new Set((seenRows ?? []).map(r => r.title_key as string));

  const per = Math.min(MAX_PER_TOPIC_CALL, Math.max(3, Math.ceil(total / topics.length)));
  const maxAge = Math.min(HARD_MAX_AGE_DAYS, Math.max(1, Number(settings.maxAgeDays) || 3));
  const results = await Promise.allSettled(topics.map(t => {
    const seen = (seenRows ?? []).filter(r => r.topic_id === t.id).slice(0, SEEN_MAX_PER_TOPIC).map(r => r.title as string);
    return generateTopic(t, per, maxAge, seen, settings);
  }));

  const batchId = crypto.randomUUID();
  const rows: Record<string, unknown>[] = [];
  const errors: string[] = [];
  const usage: Usage = { prompt: 0, output: 0, thinking: 0, tool: 0, total: 0 };
  let queries = 0;
  results.forEach((r, i) => {
    if (r.status === 'rejected') { errors.push(`${topics[i].id}: ${String(r.reason?.message ?? r.reason)}`); return; }
    queries += r.value.queries;
    for (const k of Object.keys(usage) as (keyof Usage)[]) usage[k] += r.value.usage[k];
    for (const it of r.value.items) {
      if (seenKeys.has(it.title_key)) continue;
      seenKeys.add(it.title_key);
      rows.push({ ...it, user_id: userId, batch_id: batchId, kind, origin: 'search', model: r.value.model });
    }
  });

  let inserted: Record<string, unknown>[] = [];
  if (rows.length) {
    const { data, error } = await admin.from('feed_items')
      .upsert(rows, { onConflict: 'user_id,title_key', ignoreDuplicates: true }).select('*');
    if (error) errors.push('insert: ' + error.message);
    inserted = data ?? [];
  }
  const ok = inserted.length > 0;
  await logRun(admin, userId, kind, t0, ok, inserted.length, {
    model: effectiveModel(MODEL), topics: topics.map(t => t.id), perTopic: per, candidates: rows.length, queries, usage,
    errors: errors.length ? errors : undefined,
  });
  return { ok, inserted: inserted.length, items: inserted, errors };
}

async function logRun(admin: SupabaseClient, userId: string, kind: string, t0: number, ok: boolean, inserted: number, detail: Record<string, unknown>) {
  await admin.from('feed_runs').insert({ user_id: userId, kind, ms: Date.now() - t0, ok, inserted, detail });
  return { ok, inserted, items: [] as unknown[], errors: detail.error ? [String(detail.error)] : [] };
}

// ── un argomento = una chiamata Gemini con Google Search ───────────────────
async function generateTopic(topic: Topic, n: number, maxAgeDays: number, seen: string[], settings: Settings) {
  const prompt = buildPrompt(topic, n, maxAgeDays, areaText(topic, settings), seen, settings);
  const { text, gm, usage, model } = await gemini(prompt);
  const items = await parseItems(text, gm, topic.id, settings);
  return { items, usage, model, queries: (gm?.webSearchQueries ?? []).length };
}

// Testo di Gemini (array JSON) + groundingMetadata → righe per feed_items (senza user_id/batch/kind).
// Scarta: voci senza titolo, troppo vecchie, e le fonti bloccate dall'utente (settings.prefs.blockedSources);
// una voce che aveva fonti e le perde tutte per il blocco viene scartata.
// deno-lint-ignore no-explicit-any
async function parseItems(text: string, gm: any, topicId: string, settings: Settings): Promise<Item[]> {
  const raw = extractJSON(text);
  if (!Array.isArray(raw)) throw new Error('risposta non è un array');
  const chunks: WebChunk[] = (gm?.groundingChunks ?? []).map((c: { web?: WebChunk }) => c.web).filter(Boolean);
  const perItem = mapSources(raw, text, gm);
  const resolved = await resolveAll(chunks.map(c => c.uri));
  const blocked = blockedSourceMatcher(settings);
  const now = Date.now();
  const items: Item[] = [];
  for (let i = 0; i < raw.length; i++) {
    const it = raw[i] ?? {};
    const title = clean(it.title, 200);
    if (!title) continue;
    const pub = parseDate(it.publishedAt);
    if (pub && (now - pub.getTime() > HARD_MAX_AGE_DAYS * 86400_000)) continue;
    const all = perItem[i].map(j => ({ title: chunks[j]?.title ?? '', uri: chunks[j]?.uri ?? '', url: resolved.get(chunks[j]?.uri ?? '') ?? null }))
      .filter(s => s.uri);
    const srcs = all.filter(s => !blocked(s.title, s.url));
    if (all.length && !srcs.length) continue;
    const declared = clean(it.source, 80);
    if (!all.length && (blocked(declared, null) || blocked('', clean(it.url, 500) || null))) continue;
    const modelHost = host(it.url);
    // Link: la fonte Google dello stesso sito del link dichiarato, altrimenti la prima fonte Google.
    // Un link che non corrisponde a nessuna fonte trovata non si usa (potrebbe essere inventato).
    const match = srcs.find(s => s.url && modelHost && host(s.url) === modelHost);
    const url = match?.url ?? srcs.find(s => s.url)?.url ?? null;
    const q = it.quality ?? {};
    items.push({
      topic_id: topicId,
      subtopic: clean(it.subtopic, 60),
      tags: Array.isArray(it.tags) ? it.tags.map((t: unknown) => clean(t, 30).toLowerCase()).filter(Boolean).slice(0, 6) : [],
      type: (TYPES as readonly string[]).includes(it.type) ? it.type : 'notizia',
      title,
      title_key: titleKey(title),
      summary: clean(it.summary, 1200),
      why: clean(it.whyItMatters, 400),
      source: (declared && !blocked(declared, null) ? declared : '') || srcs[0]?.title || '',
      url,
      sources: srcs,
      published_at: pub && pub.getTime() <= now + 86400_000 ? pub.toISOString() : null,
      q_specificity: score(q.specificity), q_novelty: score(q.novelty), q_importance: score(q.importance),
    });
  }
  return items;
}

function areaText(t: { area?: string | null }, settings: Settings) {
  return AREAS[t.area || settings.area || 'misto'] ?? AREAS.misto;
}
// Sotto-argomenti "di più"/"di meno" dell'argomento (le voci sono "topicId:sotto-argomento").
function subsFor(list: string[] | undefined, topicId: string) {
  const p = topicId + ':';
  return (list ?? []).filter(s => s.startsWith(p)).map(s => s.slice(p.length).trim()).filter(Boolean);
}

function buildPrompt(t: Topic, n: number, days: number, area: string, seen: string[], settings: Settings) {
  const today = romeToday();
  const more = subsFor(settings.prefs?.moreSub, t.id);
  const less = subsFor(settings.prefs?.lessSub, t.id);
  const blocked = settings.prefs?.blockedSources ?? [];
  return `Oggi è ${today}. Usa Google Search per trovare notizie VERE pubblicate negli ultimi ${days} giorni sull'argomento "${t.label}", poi scegli le ${n} più interessanti per un lettore curioso e già informato.
${t.focus ? `Focus: ${t.focus}.\n` : ''}${t.exclude ? `Escludi: ${t.exclude}.\n` : ''}Area geografica preferita: ${area}.
${t.level ? `Livello: ${LEVELS[t.level]}.\n` : ''}${more.length ? `Sotto-argomenti da privilegiare: ${more.join(', ')}.\n` : ''}${less.length ? `Sotto-argomenti da ridurre molto (solo se davvero importanti): ${less.join(', ')}.\n` : ''}${settings.profile ? `\nPROFILO DEI GUSTI DELL'UTENTE:\n${settings.profile}\n` : ''}
CRITERI:
- Specifiche: fatti, numeri, nomi concreti. Niente notizie generiche, gossip, comunicati promozionali, liste di consigli.
- Nuove e rilevanti: preferisci ciò che cambia qualcosa o che un appassionato vorrebbe sapere.
- Mescola i tipi: notizie, analisi, curiosità, cose "da tenere d'occhio".
- Varia i sotto-argomenti.
- Ogni voce deve basarsi su una fonte trovata con la ricerca. Non inventare fatti, fonti, link o dichiarazioni.

${SOURCE_RULES}
${blocked.length ? `- Non usare MAI queste fonti (l'utente le ha bloccate): ${blocked.join(', ')}.\n` : ''}${seen.length ? `\nGIÀ MOSTRATE ALL'UTENTE (non riproporle, nemmeno riformulate o con un altro angolo sullo stesso fatto):\n${seen.map(s => '- ' + s).join('\n')}\n` : ''}
Rispondi SOLO con un array JSON dentro un blocco \`\`\`json, senza altro testo. ${ITEM_FIELDS}`;
}

function buildFollowPrompt(f: Follow, since: string, area: string, settings: Settings, level?: Level) {
  const sinceTxt = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(since));
  const blocked = settings.prefs?.blockedSources ?? [];
  return `Oggi è ${romeToday()}. L'utente segue questa storia:
"${f.title}" — ${f.summary}${f.url ? ` (${f.url})` : ''}

Usa Google Search per trovare novità VERE su questa storia pubblicate dopo il ${sinceTxt}: sviluppi, conseguenze, reazioni, nuovi dati. Non riproporre il fatto iniziale né cose già note prima di quella data.
Se non c'è niente di nuovo, rispondi con un array vuoto [].
Al massimo ${FOLLOW_ITEMS_MAX} voci. Area geografica preferita: ${area}.
${level ? `Livello: ${LEVELS[level]}.
` : ''}
${SOURCE_RULES}
${blocked.length ? `- Non usare MAI queste fonti (l'utente le ha bloccate): ${blocked.join(', ')}.\n` : ''}
Rispondi SOLO con un array JSON dentro un blocco \`\`\`json, senza altro testo. ${ITEM_FIELDS}`;
}

// ── storie seguite: novità dal controllo precedente ─────────────────────────
// Le novità vanno in feed_items con follow_id = id della storia (kind 'morning': il check della
// tabella ammette solo 'morning'/'more'). Un errore su una storia non ferma le altre; checked_at
// si aggiorna solo se la storia è stata controllata davvero (così un errore si ritenta domani).
async function checkFollows(admin: SupabaseClient, userId: string) {
  const t0 = Date.now();
  const nowIso = new Date().toISOString();
  await admin.from('feed_follows').update({ active: false }).eq('user_id', userId).eq('active', true).lt('until', nowIso);
  const { data, error } = await admin.from('feed_follows')
    .select('id, topic_id, title, summary, url, created_at, checked_at, updates')
    .eq('user_id', userId).eq('active', true)
    .order('checked_at', { ascending: true, nullsFirst: true }).limit(FOLLOWS_MAX);
  if (error) return logRun(admin, userId, 'follows', t0, false, 0, { error: error.message });
  const follows = (data ?? []) as Follow[];
  if (!follows.length) return { ok: true, inserted: 0, items: [] as unknown[], errors: [] as string[] };

  const { data: prof } = await admin.from('profiles').select('feed_topics, feed_settings').eq('id', userId).maybeSingle();
  const settings = readSettings(prof?.feed_settings);
  const topics = normalizeTopics(prof?.feed_topics);
  const batchId = crypto.randomUUID();
  const usage: Usage = { prompt: 0, output: 0, thinking: 0, tool: 0, total: 0 };
  const perFollow: Record<string, unknown>[] = [];

  const results = await Promise.allSettled(follows.map(async f => {
    const since = f.checked_at ?? f.created_at;
    const topic: Partial<Topic> = topics.find(t => t.id === f.topic_id) ?? { area: null };
    const { text, gm, usage: u, model } = await gemini(buildFollowPrompt(f, since, areaText(topic, settings), settings, topic.level));
    for (const k of Object.keys(usage) as (keyof Usage)[]) usage[k] += u[k];
    const sinceMs = Date.parse(since) - 86400_000; // un giorno di tolleranza sulle date date da Gemini
    const items = (await parseItems(text, gm, f.topic_id, settings))
      .filter(it => !it.published_at || Date.parse(it.published_at) >= sinceMs)
      .slice(0, FOLLOW_ITEMS_MAX);
    let inserted = 0;
    if (items.length) {
      const rows = items.map(it => ({ ...it, user_id: userId, batch_id: batchId, kind: 'morning', origin: 'search', model, follow_id: f.id }));
      const { data: ins, error: e } = await admin.from('feed_items')
        .upsert(rows, { onConflict: 'user_id,title_key', ignoreDuplicates: true }).select('id');
      if (e) throw new Error('insert: ' + e.message);
      inserted = ins?.length ?? 0;
    }
    const { error: ue } = await admin.from('feed_follows')
      .update({ checked_at: new Date().toISOString(), updates: (f.updates ?? 0) + inserted }).eq('id', f.id);
    if (ue) throw new Error('update: ' + ue.message);
    return { id: f.id, candidates: items.length, inserted };
  }));

  let inserted = 0;
  const errors: string[] = [];
  results.forEach((r, i) => {
    if (r.status === 'rejected') { errors.push(`${follows[i].id}: ${String(r.reason?.message ?? r.reason)}`); return; }
    inserted += r.value.inserted;
    perFollow.push(r.value);
  });
  return logRun(admin, userId, 'follows', t0, errors.length < follows.length, inserted, {
    model: effectiveModel(MODEL), follows: perFollow, usage, errors: errors.length ? errors : undefined,
  });
}

// ── profilo dei gusti dagli eventi degli ultimi 30 giorni ───────────────────
// feed_events.item_id → feed_items.id (può essere null: le notizie oltre KEEP_DAYS sono cancellate,
// allora restano argomento/sotto-argomento/tag copiati nell'evento). Gemini SENZA ricerca.
// Salva profile/profileAt/profileManual:false in profiles.feed_settings senza toccare le altre chiavi.
async function buildProfile(admin: SupabaseClient, userId: string):
  Promise<{ ok: true; profile: string; profileAt: string } | { ok: false; signals: number }> {
  const t0 = Date.now();
  // dal più recente fra 30 giorni fa e il "Ricomincia da zero" (feed_settings.resetAt)
  const { data: setRow } = await admin.from('profiles').select('feed_settings').eq('id', userId).maybeSingle();
  const resetAt = readSettings(setRow?.feed_settings).resetAt;
  const since = new Date(Math.max(Date.now() - PROFILE_DAYS * 86400_000, resetAt ? Date.parse(resetAt) : 0)).toISOString();
  const { data: evRows, error } = await admin.from('feed_events')
    .select('kind, item_id, topic_id, subtopic, tags, created_at')
    .eq('user_id', userId).in('kind', [...POS_EVENTS, ...NEG_EVENTS]).gte('created_at', since)
    .order('created_at', { ascending: false }).limit(300);
  if (error) throw new Error('feed_events: ' + error.message);
  const evs = evRows ?? [];
  if (evs.length < PROFILE_MIN_SIGNALS) {
    await logRun(admin, userId, 'profile', t0, false, 0, { error: 'dayflow-few-signals', signals: evs.length });
    return { ok: false, signals: evs.length };
  }
  try {
    const ids = [...new Set(evs.map(e => e.item_id as string | null).filter((x): x is string => !!x))].slice(0, 150);
    const titles = new Map<string, string>();
    if (ids.length) {
      const { data: its } = await admin.from('feed_items').select('id, title').in('id', ids);
      for (const it of its ?? []) titles.set(it.id as string, it.title as string);
    }
    const { data: prof } = await admin.from('profiles').select('feed_topics').eq('id', userId).maybeSingle();
    const labels = new Map(normalizeTopics(prof?.feed_topics).map(t => [t.id, t.label]));
    const line = (e: Record<string, unknown>) => {
      const parts = [labels.get(String(e.topic_id)) ?? e.topic_id, e.subtopic].filter(Boolean).join(' / ');
      const title = e.item_id ? titles.get(String(e.item_id)) : '';
      const tags = Array.isArray(e.tags) && e.tags.length ? ` [${e.tags.join(', ')}]` : '';
      return `- (${e.kind}) ${parts}${title ? ': ' + title : ''}${tags}`;
    };
    const pos = evs.filter(e => POS_EVENTS.includes(e.kind as string)).slice(0, 120).map(line);
    const neg = evs.filter(e => NEG_EVENTS.includes(e.kind as string)).slice(0, 60).map(line);
    const prompt = `Sei l'assistente di un feed di notizie personale. Dai segnali qui sotto (ultimi ${PROFILE_DAYS} giorni) scrivi il PROFILO DEI GUSTI del lettore: 3-5 frasi in italiano, in terza persona ("Il lettore..."). Descrivi cosa lo interessa davvero (argomenti, sotto-argomenti, taglio: fatti, analisi, tecnica, curiosità), cosa non gli interessa, e che tipo di notizie apprezza. Sii concreto, niente frasi generiche. Solo testo semplice: niente elenchi, niente markdown, niente titolo.
Legenda: open = ha aperto l'approfondimento, chat = ne ha chiesto di più, save = salvata, share = condivisa, up = pollice su, more = "di più su questo", down = pollice giù, less = "meno così".

SEGNALI POSITIVI:
${pos.length ? pos.join('\n') : '- nessuno'}

SEGNALI NEGATIVI:
${neg.length ? neg.join('\n') : '- nessuno'}`;
    const { text, model } = await gemini(prompt, false);
    const profile = clean(text.replace(/[*#_`]+/g, ''), 1200);
    if (!profile) throw new Error('profilo vuoto');
    const profileAt = new Date().toISOString();
    // Rilettura subito prima della scrittura: il client scrive prefs/area in feed_settings.
    const { data: cur, error: re } = await admin.from('profiles').select('feed_settings').eq('id', userId).maybeSingle();
    if (re) throw new Error('profiles: ' + re.message);
    const base = cur?.feed_settings && typeof cur.feed_settings === 'object' ? cur.feed_settings : {};
    const { error: we } = await admin.from('profiles')
      .update({ feed_settings: { ...base, profile, profileAt, profileManual: false } }).eq('id', userId);
    if (we) throw new Error('profiles: ' + we.message);
    await logRun(admin, userId, 'profile', t0, true, 0, { model, signals: evs.length, pos: pos.length, neg: neg.length });
    return { ok: true, profile, profileAt };
  } catch (e) {
    await logRun(admin, userId, 'profile', t0, false, 0, { error: String((e as Error)?.message ?? e), signals: evs.length });
    throw e;
  }
}

// ── Gemini ─────────────────────────────────────────────────────────────────
function thinkingConfig(model: string, ignoreEnv = false) {
  if (THINKING === 'model' && !ignoreEnv) return undefined;
  const m = model.toLowerCase();
  if (/^gemini-2\.5-flash(-lite)?(-|$)/.test(m)) return { thinkingBudget: 0 };
  if (m.startsWith('gemini-3')) return { thinkingLevel: 'low' };
  return undefined;
}
// deno-lint-ignore no-explicit-any
// search = false → nessuno strumento (es. profilo dei gusti). Passa sempre da callGemini (modello ritirato).
async function gemini(prompt: string, search = true): Promise<{ text: string; gm: any; usage: Usage; model: string }> {
  const build = (m: string) => {
    const generationConfig: Record<string, unknown> = { temperature: TEMPERATURE };
    const tc = thinkingConfig(m); if (tc) generationConfig.thinkingConfig = tc;
    const req: Record<string, unknown> = { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig };
    if (search) req.tools = [{ google_search: {} }];
    return { url: `${API}models/${encodeURIComponent(m)}:generateContent`, body: JSON.stringify(req) };
  };
  for (let attempt = 0; ; attempt++) {
    const { res, model } = await callGemini(MODEL, build, 100_000);
    const j = await res.json().catch(() => null);
    if (res.ok) {
      const cand = j?.candidates?.[0] ?? {};
      // deno-lint-ignore no-explicit-any
      const text = (cand.content?.parts ?? []).filter((p: any) => !p.thought).map((p: any) => p.text ?? '').join('');
      if (!text.trim()) throw new Error('risposta vuota (' + (cand.finishReason ?? j?.promptFeedback?.blockReason ?? '?') + ')');
      const u = j?.usageMetadata ?? {};
      return {
        text, gm: cand.groundingMetadata ?? null, model,
        usage: { prompt: u.promptTokenCount ?? 0, output: u.candidatesTokenCount ?? 0, thinking: u.thoughtsTokenCount ?? 0, tool: u.toolUsePromptTokenCount ?? 0, total: u.totalTokenCount ?? 0 },
      };
    }
    const msg = `Gemini ${res.status}: ${j?.error?.message ?? ''}`;
    if (attempt === 0 && (res.status === 429 || res.status >= 500)) { await sleep(4000); continue; }
    throw new Error(msg);
  }
}

// ── Modello ritirato → sostituto automatico ────────────────────────────────
// Se Google toglie il modello (404, o 400 "not found / not supported"), si sceglie il migliore
// tra quelli disponibili per la chiave: stabile > preview, stessa famiglia (flash → flash),
// poi versione più alta. La scelta resta in memoria per REPLACE_TTL (a ogni avvio a freddo
// si rifà: costa una chiamata all'elenco modelli) e viene registrata in feed_runs
// (kind 'model-fallback'). Per renderla definitiva: segreto GEMINI_MODEL nella dashboard.
const replaced = new Map<string, { to: string; at: number }>();
const REPLACE_TTL = 6 * 3600_000;
const MODEL_EXCLUDE = /embed|tts|image|imagen|live|audio|veo|aqa|native|robotics|computer-use|learnlm|gemma/i;
function effectiveModel(m: string) {
  const r = replaced.get(m);
  return r && Date.now() - r.at < REPLACE_TTL ? r.to : m;
}
function modelGone(status: number, msg: string) {
  return status === 404 || (status === 400 && /not found|not supported|no longer|deprecated|unsupported model|is not available/i.test(msg));
}
function modelFamily(id: string) { return /flash-lite/.test(id) ? 'flash-lite' : /flash/.test(id) ? 'flash' : /pro/.test(id) ? 'pro' : 'other'; }
function modelScore(id: string, fam: string) {
  const v = parseFloat((id.match(/^gemini-(\d+(?:\.\d+)?)/) ?? [])[1] ?? '0');
  const f = modelFamily(id);
  return (/preview|exp/i.test(id) ? 0 : 1e6) + (f === fam ? 1e5 : 0)
    + ({ flash: 3e4, pro: 2e4, 'flash-lite': 1e4, other: 0 } as Record<string, number>)[f] + v * 100;
}
async function pickReplacement(gone: string): Promise<string | null> {
  const res = await fetch(`${API}models?pageSize=200`, { headers: { 'x-goog-api-key': GEMINI_KEY }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!res || !res.ok) return null;
  const j = await res.json().catch(() => null);
  const fam = modelFamily(gone);
  const ids: string[] = (j?.models ?? [])
    // deno-lint-ignore no-explicit-any
    .filter((m: any) => /^models\/gemini/.test(m?.name ?? '') && (m.supportedGenerationMethods ?? []).includes('generateContent'))
    // deno-lint-ignore no-explicit-any
    .map((m: any) => String(m.name).slice(7))
    .filter((id: string) => id !== gone && MODEL_RE.test(id) && !MODEL_EXCLUDE.test(id));
  ids.sort((a, b) => modelScore(b, fam) - modelScore(a, fam));
  return ids[0] ?? null;
}
// Chiama Gemini con il modello richiesto (o il suo sostituto già noto); se risulta ritirato,
// sceglie un sostituto e riprova una volta. build(m) prepara URL e body per il modello m.
async function callGemini(requested: string, build: (m: string) => { url: string; body: string }, timeoutMs: number) {
  const send = (m: string) => {
    const { url, body } = build(m);
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_KEY }, body, signal: AbortSignal.timeout(timeoutMs) });
  };
  const model = effectiveModel(requested);
  const res = await send(model);
  if (res.ok) return { res, model };
  const msg = await res.clone().json().then(j => String(j?.error?.message ?? ''), () => '');
  if (!modelGone(res.status, msg)) return { res, model };
  const to = await pickReplacement(model);
  if (!to) return { res, model };
  const at = Date.now();
  replaced.set(requested, { to, at }); replaced.set(model, { to, at });
  console.warn(`modello ${model} non disponibile (${res.status}: ${msg}) → ${to}`);
  EdgeRuntime.waitUntil(Promise.resolve(ADMIN.from('feed_runs').insert({ user_id: null, kind: 'model-fallback', ms: 0, ok: true, inserted: 0, detail: { from: model, to, status: res.status, error: msg } })));
  return { res: await send(to), model: to };
}

function extractJSON(text: string) {
  let t = text;
  const m = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (m) t = m[1];
  else { const a = t.indexOf('['), b = t.lastIndexOf(']'); if (a >= 0 && b > a) t = t.slice(a, b + 1); }
  return JSON.parse(t.trim());
}
// Collega ogni voce alle fonti Google: le groundingSupports dicono quali pezzi del testo
// si basano su quali chunk; una voce va dal suo titolo al titolo della voce successiva.
// deno-lint-ignore no-explicit-any
function mapSources(items: any[], text: string, gm: any): number[][] {
  const sups = gm?.groundingSupports ?? [];
  const pos = items.map(it => {
    const t = String(it?.title ?? '');
    if (!t) return -1;
    const p = text.indexOf(JSON.stringify(t).slice(1, -1));
    return p >= 0 ? p : text.indexOf(t);
  });
  const order = pos.map((p, i) => ({ p, i })).filter(x => x.p >= 0).sort((a, b) => a.p - b.p);
  const span: Record<number, [number, number]> = {};
  order.forEach((x, k) => { span[x.i] = [x.p, k + 1 < order.length ? order[k + 1].p : text.length]; });
  return items.map((_, i) => {
    const s = span[i], idx = new Set<number>();
    if (s) for (const sp of sups) {
      const st = sp.segment?.text ? text.indexOf(sp.segment.text) : -1;
      if (st >= s[0] && st < s[1]) (sp.groundingChunkIndices ?? []).forEach((j: number) => idx.add(j));
    }
    return [...idx];
  });
}
// I link delle fonti Google sono redirect (vertexaisearch.cloud.google.com/grounding-api-redirect/…):
// si legge l'header Location per avere il link diretto alla testata.
async function resolveAll(uris: string[]) {
  const out = new Map<string, string | null>();
  const todo = [...new Set(uris)];
  const worker = async () => {
    for (let u = todo.shift(); u !== undefined; u = todo.shift()) out.set(u, await resolveUrl(u));
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return out;
}
async function resolveUrl(uri: string): Promise<string | null> {
  if (!/grounding-api-redirect/.test(uri)) return uri;
  try {
    const r = await fetch(uri, { redirect: 'manual', signal: AbortSignal.timeout(6000) });
    await r.body?.cancel();
    const loc = r.headers.get('location');
    return loc && /^https?:\/\//.test(loc) ? loc : null;
  } catch { return null; }
}

// ── utilità ────────────────────────────────────────────────────────────────
function normalizeTopics(raw: unknown): Topic[] {
  if (!Array.isArray(raw)) return [];
  // deno-lint-ignore no-explicit-any
  return raw.filter((t: any) => t && t.id && t.label).map((t: any) => ({
    id: String(t.id), label: clean(t.label, 40), focus: clean(t.focus, 300) || undefined,
    exclude: clean(t.exclude, 300) || undefined, area: t.area && AREAS[t.area] ? t.area : null,
    level: t.level && t.level in LEVELS ? t.level as Level : undefined,
  }));
}
// feed_settings scritto dal client: si tiene solo ciò che ha la forma attesa.
function readSettings(raw: unknown): Settings {
  // deno-lint-ignore no-explicit-any
  const s: any = raw && typeof raw === 'object' ? raw : {};
  const list = (v: unknown, lower = false) => (Array.isArray(v) ? v : [])
    .filter((x): x is string => typeof x === 'string')
    .map(x => { const c = clean(x, 120); return lower ? c.toLowerCase() : c; })
    .filter(Boolean).slice(0, 100);
  const p = s.prefs && typeof s.prefs === 'object' ? s.prefs : {};
  return {
    area: typeof s.area === 'string' && AREAS[s.area] ? s.area : undefined,
    maxAgeDays: Number(s.maxAgeDays) || undefined,
    profile: typeof s.profile === 'string' ? clean(s.profile, 1500) || undefined : undefined,
    profileAt: typeof s.profileAt === 'string' ? s.profileAt : undefined,
    profileManual: s.profileManual === true,
    resetAt: typeof s.resetAt === 'string' && !isNaN(Date.parse(s.resetAt)) && Date.parse(s.resetAt) <= Date.now() ? s.resetAt : undefined,
    prefs: {
      moreSub: list(p.moreSub), lessSub: list(p.lessSub),
      blockedSources: list(p.blockedSources, true).map(b => /^\S+\.\S+$/.test(b) ? b.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/?#].*$/, '') : b),
    },
  };
}
// Fonte bloccata se il nome (titolo della fonte Google o testata dichiarata) o l'host del link
// coincidono con una voce di blockedSources (minuscole); l'host vale anche per i sottodomini.
function blockedSourceMatcher(settings: Settings) {
  const list = settings.prefs?.blockedSources ?? [];
  return (name: string, url: string | null) => {
    if (!list.length) return false;
    const n = name.toLowerCase().trim().replace(/^www\./, '');
    const h = url ? host(url).toLowerCase() : '';
    return list.some(b => (n && (n === b || n.endsWith('.' + b))) || (h && (h === b || h.endsWith('.' + b))));
  };
}
function romeToday() {
  return new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
}
function clean(v: unknown, max: number) { return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max); }
function titleKey(t: string) { return t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
function score(v: unknown) { const n = Math.round(Number(v)); return n >= 1 && n <= 5 ? n : null; }
function host(u: unknown) { try { return new URL(String(u)).hostname.replace(/^www\./, ''); } catch { return ''; } }
function parseDate(v: unknown) { const t = Date.parse(String(v ?? '')); return isNaN(t) ? null : new Date(t); }
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
function romeParts(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, hour: +p.hour };
}
// Mezzanotte di oggi a Roma, in UTC ISO (per "già generato oggi").
function romeMidnightUtc() {
  const { y, m, d, hour } = romeParts();
  const nowUtcH = new Date().getUTCHours();
  const offset = ((hour - nowUtcH) + 24) % 24; // 1 o 2 ore
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - offset * 3600_000).toISOString();
}
