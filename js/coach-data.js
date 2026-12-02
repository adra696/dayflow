// ── COACH · funzioni pure (nessun import) ─────────────────
// Righe di coach_messages / coach_notes (supabase/sql/06-coach.sql), testo del Coach → blocchi HTML sicuri,
// etichette e destinazioni delle azioni, messaggi d'errore in italiano, merge della cronologia cache + remoto.
// Usate da js/coach.js e da test/coach.test.js.

const COACH_TEXT_MAX = 2000;      // = COACH_TEXT_MAX della Edge Function (mode 'coach')
const COACH_MSGS_MAX = 50;        // righe di cronologia tenute in memoria / cache / lette dal cloud
const COACH_NOTE_TITLE_MAX = 120; // check di coach_notes
const COACH_NOTE_TEXT_MAX = 4000;
const COACH_MODEL_RE = /^[a-z0-9][a-z0-9.\-]*$/i; // stessa regex del server e di GEMINI_MODEL_RE
const COACH_AMBITI = [
  { id: 'allenamento', label: 'Allenamento' },
  { id: 'nutrizione', label: 'Nutrizione' },
  { id: 'generale', label: 'Generale' }
];
const COACH_NOTE_OPS = ['salvata', 'aggiornata', 'archiviata'];
const COACH_SUGGESTIONS = [
  'Fammi una scheda per 3 giorni a settimana',
  "Com'è andata l'ultima settimana?",
  'Ricorda che ho male alla spalla destra'
];

const escCoach = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const str = v => (typeof v === 'string' ? v : v == null ? '' : String(v));

// ── Azioni (pulsanti sotto la risposta) ──
// { tipo: 'proposta', id, titolo } | { tipo: 'nota', id, titolo, op } | { tipo: 'scheda', id, titolo, op }
// | { tipo: 'allenamento', id, data, titolo, op } | { tipo: 'cardio', id, data, titolo, op }
// | { tipo: 'spostamento', id: '', da, a, data (= a), titolo }; tipi sconosciuti → null.
// data = 'YYYY-MM-DD' valida o '' (il pulsante porta allora ad Allenamenti → Oggi di oggi).
const COACH_SCHEDA_OPS = ['modificata', 'archiviata'];
const COACH_ALLENAMENTO_OPS = ['registrato', 'eliminato'];
const COACH_CARDIO_OPS = ['registrato', 'previsto'];
const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
function actionDs(v) {
  const s = str(v).trim(), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.toISOString().slice(0, 10) === s ? s : '';
}
// '2026-12-03' → '3 dic' ('3 dic 2025' se l'anno è diverso da quello di todayDs; senza todayDs l'anno corrente)
function shortDs(ds, todayDs) {
  const s = actionDs(ds);
  if (!s) return '';
  const y = +s.slice(0, 4), cur = actionDs(todayDs) ? +todayDs.slice(0, 4) : new Date().getFullYear();
  return `${+s.slice(8, 10)} ${MESI[+s.slice(5, 7) - 1]}${y !== cur ? ' ' + y : ''}`;
}
function normalizeAction(a) {
  if (!a || typeof a !== 'object') return null;
  const id = str(a.id).trim(), titolo = str(a.titolo).trim().slice(0, 200);
  if (a.tipo === 'proposta') return { tipo: 'proposta', id, titolo };
  if (a.tipo === 'nota') return { tipo: 'nota', id, titolo, op: COACH_NOTE_OPS.includes(a.op) ? a.op : 'salvata' };
  if (a.tipo === 'scheda') return { tipo: 'scheda', id, titolo, op: COACH_SCHEDA_OPS.includes(a.op) ? a.op : 'modificata' };
  if (a.tipo === 'allenamento') return { tipo: 'allenamento', id, data: actionDs(a.data), titolo, op: COACH_ALLENAMENTO_OPS.includes(a.op) ? a.op : 'registrato' };
  if (a.tipo === 'spostamento') { const da = actionDs(a.da), to = actionDs(a.a); return { tipo: 'spostamento', id, da, a: to, data: to, titolo }; }
  if (a.tipo === 'cardio') return { tipo: 'cardio', id, data: actionDs(a.data), titolo, op: COACH_CARDIO_OPS.includes(a.op) ? a.op : 'registrato' };
  return null;
}
function normalizeActions(list) { return Array.isArray(list) ? list.map(normalizeAction).filter(Boolean) : []; }
// Testo del pulsante (non escapato: chi lo mette in HTML usa escCoach). todayDs: solo per l'anno della data breve.
function actionLabel(a, todayDs) {
  const t = a && a.titolo ? ` «${a.titolo}»` : '';
  if (!a) return '';
  const d = a.data ? shortDs(a.data, todayDs) : '';
  if (a.tipo === 'proposta') return `📋 Proposta scheda${t}`;
  if (a.tipo === 'nota') return `📝 Nota ${COACH_NOTE_OPS.includes(a.op) ? a.op : 'salvata'}${t}`;
  if (a.tipo === 'scheda') return a.op === 'archiviata' ? `🗄️ Scheda archiviata${t}` : `✏️ Scheda modificata${t}`;
  if (a.tipo === 'allenamento') return a.op === 'eliminato' ? `🗑️ Allenamento eliminato${d ? ' · ' + d : ''}` : `🏋️ Allenamento registrato${d ? ' · ' + d : ''}`;
  if (a.tipo === 'spostamento') {
    const da = a.da ? shortDs(a.da, todayDs) : '';
    return `↪️ Allenamento spostato${da && d ? ` · ${da} → ${d}` : d ? ' · ' + d : ''}${t}`;
  }
  if (a.tipo === 'cardio') return `🏃 Cardio ${a.op === 'previsto' ? 'previsto' : 'registrato'}${d ? ' · ' + d : ''}${t}`;
  return '';
}
// Dove porta il pulsante: 'schede' (Allenamenti → Schede) | 'note' (Impostazioni → Allenamenti → Note del Coach)
// | 'giorno' (Allenamenti → Oggi sulla data dell'azione)
function actionTarget(a) {
  if (!a) return null;
  if (a.tipo === 'proposta' || a.tipo === 'scheda') return 'schede';
  if (a.tipo === 'nota') return 'note';
  if (a.tipo === 'allenamento' || a.tipo === 'cardio' || a.tipo === 'spostamento') return 'giorno';
  return null;
}
// Azioni che cambiano i dati di Allenamenti (dopo la risposta il client ricarica le tabelle)
function isWorkoutAction(a) { return !!a && ['proposta', 'scheda', 'allenamento', 'cardio', 'spostamento'].includes(a.tipo); }

// ── Messaggi ──
// Riga di coach_messages (o di messaggi del server, o della cache) → { id|null, ruolo, testo, azioni, created_at|null }
function normalizeMessage(r) {
  if (!r || typeof r !== 'object') return null;
  const ruolo = r.ruolo === 'coach' ? 'coach' : r.ruolo === 'utente' ? 'utente' : null;
  if (!ruolo || typeof r.testo !== 'string') return null;
  const id = typeof r.id === 'string' && r.id ? r.id : null;
  const t = Date.parse(r.created_at);
  return {
    id, ruolo, testo: r.testo.slice(0, 8000),
    azioni: ruolo === 'coach' ? normalizeActions(r.azioni) : [],
    created_at: Number.isFinite(t) ? new Date(t).toISOString() : null
  };
}
function msgTime(m) { const t = Date.parse(m && m.created_at); return Number.isFinite(t) ? t : 0; }
// Ordine cronologico; a parità di istante l'utente prima del coach (righe salvate nella stessa transazione)
function sortMessages(list) {
  return list.map((m, i) => ({ m, i })).sort((a, b) => (msgTime(a.m) - msgTime(b.m))
    || ((a.m.ruolo === 'utente' ? 0 : 1) - (b.m.ruolo === 'utente' ? 0 : 1)) || (a.i - b.i)).map(x => x.m);
}
// Cronologia da mostrare = righe remote (le ultime N, autorevoli) + righe della cache che il remoto non può avere:
// senza id (il server non è riuscito a salvarle) o con id in keepIds (arrivate da un invio mentre la SELECT era in
// volo). Le altre righe della cache con id assenti dal remoto sono state cancellate ("Svuota chat" da un altro
// dispositivo) o sono uscite dalla finestra: via. Dedupe per id, ordine cronologico, ultime max.
function mergeHistory(cache, remote, { keepIds = null, max = COACH_MSGS_MAX } = {}) {
  const keep = keepIds instanceof Set ? keepIds : new Set(keepIds || []);
  const out = [], seen = new Set();
  for (const r of Array.isArray(remote) ? remote : []) {
    const m = normalizeMessage(r);
    if (!m || (m.id && seen.has(m.id))) continue;
    if (m.id) seen.add(m.id);
    out.push(m);
  }
  for (const r of Array.isArray(cache) ? cache : []) {
    const m = normalizeMessage(r);
    if (!m) continue;
    if (m.id ? (seen.has(m.id) || !keep.has(m.id)) : false) continue;
    if (m.id) seen.add(m.id);
    out.push(m);
  }
  return sortMessages(out).slice(-max);
}
// Messaggi di una risposta del server aggiunti alla cronologia (dedupe per id), ultime max
function appendMessages(list, add, max = COACH_MSGS_MAX) {
  const out = (Array.isArray(list) ? list : []).map(normalizeMessage).filter(Boolean);
  const ids = new Set(out.filter(m => m.id).map(m => m.id));
  for (const r of Array.isArray(add) ? add : []) {
    const m = normalizeMessage(r);
    if (!m || (m.id && ids.has(m.id))) continue;
    if (m.id) ids.add(m.id);
    out.push(m);
  }
  return out.slice(-max);
}

// ── Testo → blocchi sicuri ──
// Paragrafi (righe vuote), elenchi puntati ("- ", "* ", "• "), elenchi numerati ("1. " / "1) "), titoletti
// ("## …" → grassetto). In linea solo **grassetto**. Tutto passa da escCoach: nessun HTML del modello arriva al DOM.
const RE_BULLET = /^\s*[-*•]\s+(.*)$/;
const RE_NUM = /^\s*\d{1,3}[.)]\s+(.*)$/;
const RE_HEAD = /^\s*#{1,6}\s+(.*)$/;
function coachTextBlocks(text) {
  const lines = str(text).replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let para = null, list = null;
  const endPara = () => { if (para) { blocks.push({ type: 'p', text: para.join('\n') }); para = null; } };
  const endList = () => { if (list) { blocks.push(list); list = null; } };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) { endPara(); endList(); continue; }
    let m;
    if ((m = RE_BULLET.exec(line)) || (m = RE_NUM.exec(line))) {
      const type = RE_BULLET.test(line) ? 'ul' : 'ol';
      endPara();
      if (list && list.type !== type) endList();
      if (!list) list = { type, items: [] };
      list.items.push(m[1].trim());
      continue;
    }
    if ((m = RE_HEAD.exec(line))) { endPara(); endList(); blocks.push({ type: 'h', text: m[1].trim() }); continue; }
    // riga rientrata subito dopo una voce d'elenco = continuazione della voce
    if (list && /^\s{2,}\S/.test(raw)) { list.items[list.items.length - 1] += ' ' + line.trim(); continue; }
    endList();
    if (!para) para = [];
    para.push(line.trim());
  }
  endPara(); endList();
  return blocks;
}
function coachInlineHTML(s) {
  return escCoach(s).replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
}
function coachBlocksHTML(blocks) {
  return (blocks || []).map(b => {
    if (b.type === 'ul' || b.type === 'ol') return `<${b.type}>${b.items.map(i => `<li>${coachInlineHTML(i)}</li>`).join('')}</${b.type}>`;
    if (b.type === 'h') return `<p class="coach-h">${coachInlineHTML(b.text)}</p>`;
    return `<p>${coachInlineHTML(b.text).replace(/\n/g, '<br>')}</p>`;
  }).join('');
}
function coachTextHTML(text) { return coachBlocksHTML(coachTextBlocks(text)); }

// ── Errori dell'invio → { msg, retry } ──
// err = errore di feedFnFetch / feedHttpError ({ code: 'http'|'network'|'abort'|'timeout', status, detail }).
// online = navigator.onLine al momento dell'errore (false → "Sei offline").
// Ogni risultato ha anche tech = riga tecnica ("HTTP 502 · dettaglio") mostrata sotto il messaggio,
// così da iPhone si capisce cosa è successo senza aprire i log di Supabase.
function coachErrorMessage(err, { online = true } = {}) {
  const e = err || {};
  const detail = str(e.detail);
  const status = Number(e.status) || 0;
  const tech = [status ? 'HTTP ' + status : (e.code || ''), detail.slice(0, 200)].filter(Boolean).join(' · ');
  const out = (msg, retry) => ({ msg, retry, tech });
  const has = re => re.test(detail);
  if (detail === 'dayflow-coach-off') return out('Il Coach non è ancora attivo: esegui supabase/sql/06-coach.sql su Supabase.', true);
  if (detail === 'dayflow-fn-old') return out('La funzione su Supabase non è aggiornata: incolla il nuovo index.ts in Edge Functions → generate-feed → Code e premi Deploy.', false);
  if (detail === 'dayflow-rate') return out('Troppi messaggi in un\'ora (limite del server): riprova più tardi. Se succede già ai primi messaggi, la funzione su Supabase potrebbe non essere aggiornata.', true);
  if (detail === 'dayflow-auth') return out('Sessione scaduta: esci e accedi di nuovo.', false);
  if (online === false) return out('Sei offline: il messaggio non è partito.', true);
  if (e.code === 'timeout') return out('Il Coach non ha risposto entro 2 minuti e mezzo: riprova.', true);
  if (e.code === 'network') return out('Server Supabase irraggiungibile: controlla la connessione e riprova.', true);
  // Problemi della chiave Gemini del server (segreti della funzione)
  if (has(/GEMINI_API_KEY mancante/i)) return out('Manca la chiave Gemini sul server: aggiungi il segreto GEMINI_API_KEY in Supabase → Edge Functions → Secrets.', false);
  if (has(/SUPABASE_ANON_KEY mancante/i)) return out('Manca SUPABASE_ANON_KEY nei segreti della funzione su Supabase.', false);
  if (has(/quota|RESOURCE_EXHAUSTED|exceeded your current|billing|prepa(y|id)|credit|insufficient/i))
    return out('Crediti o quota dell\'API Gemini esauriti: controlla piano e fatturazione della chiave del server su Google AI Studio.', true);
  if (has(/api[ _-]?key|API_KEY_INVALID|PERMISSION_DENIED|unauthori[sz]ed|forbidden/i))
    return out('La chiave Gemini del server non è valida o non ha i permessi: controlla il segreto GEMINI_API_KEY su Supabase.', false);
  if (status === 401) return out('Sessione scaduta: esci e accedi di nuovo.', false);
  if (status === 404 && has(/model|not found|not supported/i)) return out('Il modello scelto non è disponibile: cambialo in Impostazioni → Allenamenti → Modello Coach.', false);
  if (status === 404) return out('Funzione generate-feed non trovata su Supabase: è stata pubblicata?', false);
  if (status === 504 || has(/non ha risposto in tempo/i)) return out('Gemini non ha risposto in tempo: riprova.', true);
  if (has(/Gemini non raggiungibile/i)) return out('Il server Supabase non riesce a raggiungere Gemini: riprova tra poco.', true);
  if (status === 429) return out('Gemini ha troppe richieste in questo momento: riprova tra poco.', true);
  if (status === 546 || has(/WORKER_LIMIT|resource limit/i)) return out('La funzione ha superato i limiti di Supabase (tempo o memoria): riprova con una richiesta più semplice.', true);
  if (status === 400) return out('Gemini ha rifiutato la richiesta' + (detail ? ': ' + detail.slice(0, 160) : '.'), false);
  if (status >= 500) return out(`Errore del server (${status})${detail ? ': ' + detail.slice(0, 160) : ''}. Riprova.`, true);
  if (status) return out(`Errore ${status}${detail ? ': ' + detail.slice(0, 160) : ''}.`, true);
  return out('Qualcosa è andato storto: riprova.', true);
}

// ── Note ──
function ambitoLabel(id) { const a = COACH_AMBITI.find(x => x.id === id); return a ? a.label : 'Generale'; }
function normalizeNote(r) {
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id) return null;
  return {
    id: r.id,
    ambito: COACH_AMBITI.some(a => a.id === r.ambito) ? r.ambito : 'generale',
    titolo: str(r.titolo).trim().slice(0, COACH_NOTE_TITLE_MAX),
    testo: str(r.testo).slice(0, COACH_NOTE_TEXT_MAX),
    archiviata: !!r.archiviata,
    created_at: r.created_at || null,
    updated_at: r.updated_at || r.created_at || null
  };
}
// Più recenti prima (updated_at)
function sortNotes(list) {
  const t = n => { const v = Date.parse(n.updated_at); return Number.isFinite(v) ? v : 0; };
  return [...list].sort((a, b) => t(b) - t(a));
}
function normalizeNotes(rows) { return sortNotes((Array.isArray(rows) ? rows : []).map(normalizeNote).filter(Boolean)); }
// Bozza dell'editor → { ok, errors, value: { titolo, testo, ambito } } (limiti = check della tabella)
function validateNoteDraft(d) {
  const titolo = str(d && d.titolo).trim(), testo = str(d && d.testo).trim();
  const ambito = COACH_AMBITI.some(a => a.id === (d && d.ambito)) ? d.ambito : 'generale';
  const errors = [];
  if (!titolo) errors.push('Scrivi un titolo');
  else if (titolo.length > COACH_NOTE_TITLE_MAX) errors.push(`Titolo troppo lungo (massimo ${COACH_NOTE_TITLE_MAX} caratteri)`);
  if (testo.length > COACH_NOTE_TEXT_MAX) errors.push(`Testo troppo lungo (massimo ${COACH_NOTE_TEXT_MAX} caratteri)`);
  return { ok: !errors.length, errors, value: { titolo, testo, ambito } };
}

// ── Modello ──
// Valore salvato in dayflow_coach_model: '' = come Discover; un nome non valido vale ''.
function coachModelValue(v) { const s = str(v).trim(); return COACH_MODEL_RE.test(s) ? s : ''; }

export {
  COACH_TEXT_MAX, COACH_MSGS_MAX, COACH_NOTE_TITLE_MAX, COACH_NOTE_TEXT_MAX, COACH_MODEL_RE, COACH_AMBITI, COACH_NOTE_OPS,
  COACH_SUGGESTIONS, COACH_SCHEDA_OPS, COACH_CARDIO_OPS, COACH_ALLENAMENTO_OPS,
  escCoach, normalizeAction, normalizeActions, actionLabel, actionTarget, isWorkoutAction, shortDs,
  normalizeMessage, sortMessages, mergeHistory, appendMessages,
  coachTextBlocks, coachInlineHTML, coachBlocksHTML, coachTextHTML,
  coachErrorMessage,
  ambitoLabel, normalizeNote, normalizeNotes, sortNotes, validateNoteDraft,
  coachModelValue
};
