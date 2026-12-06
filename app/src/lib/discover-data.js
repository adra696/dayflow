// Strato dati di Discover (screens/Discover.svelte). Riproduce la logica cloud di js/discover-*.js (che toccano il DOM e
// non si possono importare), con le STESSE chiavi localStorage e gli stessi formati della vecchia app, che resta live:
// feed_items 72h + feed_events 30gg, coda eventi dayflow_feed_evq, visti dayflow_feed_viewed, voti dayflow_feed_votes,
// salvati dayflow_feed_saved, ops di feed_settings dayflow_feed_settings, argomenti dayflow_feed_topics, preferenze
// implicite dayflow_feed_prefs, modello dayflow_gemini_model. Pura è solo la parte di @legacy/feedrank.js.
// Solo cloud (utente loggato): niente generazione client con chiave locale, niente cache giornaliera dayflow_feed_<giorno>.
//
// ── API ────────────────────────────────────────────────────────────────────────────────────────────────
// Store:
//   disc     { uid, status: 'idle'|'out'|'loading'|'ready'|'empty'|'error', error: { key, params }|null, topics, topic,
//              cards: { id: card }, items: [{ key, id, copy }], later: [id], saved: [card], votes: { id: 'up'|'down' },
//              follows: [riga feed_follows], moreBusy, moreErr, listening: id|null, loadedAt }
//   article  { id, open, status: 'idle'|'streaming'|'done'|'error', text, error, chat: [{ role, text }], chatBusy }
// viewItems(st) → [{ key, id, copy, card }] da mostrare (filtro argomento; 'saved' = salvati, i più recenti prima).
// discoverShow()            schermata aperta: argomenti (locale + cloud), storie seguite, primo feed
// loadFeed()                (ri)carica il pool e prende le prime FEED_FIRST_N card
// loadMore(topicId?)        altre card in coda (mode 'more' se il pool è quasi finito)
// selectTopic(id)           chip: 'all' | id | 'saved'
// addTopic(label, emoji, extra?), removeTopic(id), topicsOf(), updateTopic(id, fields) → bool, topicFromPhrase(frase) → Promise<{ ok, draft? | error? }>
// voteCard(id, 'up'|'down') → 'up'|'down'|'' (voto attuale)   dismissCard(id) → undo() | null   postponeCard(id) → 'added'|'removed'|'queued'
// toggleSaved(id) → bool    toggleFollow(id) → Promise<'on'|'off'|'err'>   isFollowed(id)
// trackView(id, visible), endAllViews(), initDiscoverEvents() → cleanup   logEvent(card, kind, dwell?)
// openArticle(id), closeArticle(), askArticle(text), toggleListen(id)
// Impostazioni → Discover: feedSettingsView() → { area, profile, profileAt, profileManual, resetAt, prefs }, setArea(area) → bool,
// removePref(list, v), unfollowStory(followId) → Promise<'ok'|'err'>, resetTastes() ("Ricomincia da zero": profilo,
// più/meno, voti e interessi locali; resetAt → loadPool e il cloud ignorano gli eventi precedenti), saveProfile(text),
// regenProfile() / listModels() → Promise<{ ok, error? | models? }>, setModel(id) → bool, poolStats(), clearViewed().
// Il resto sono funzioni pure o interne esportate per i test.
import { writable } from 'svelte/store';
import { sb, SUPA_URL, SUPA_KEY, curUser } from '@legacy/state.js';
import { todayStr, uid as newUid } from '@legacy/utils.js';
import { topicWeights, rankFeedItems, mergeNearDuplicates, feedCardSources } from '@legacy/feedrank.js';
import { session } from './data.js';
import { toast } from './toast.js';
import { t } from '../i18n/index.js';

const FN_PATH = '/functions/v1/generate-feed';
const POOL_HOURS = 72, EV_DAYS = 30;
const FEED_FIRST_N = 12, FEED_CARDS_N = 8, PREFETCH_LEFT = 3, RELOAD_AFTER_MS = 30 * 60000;
const TOPICS_LS = 'dayflow_feed_topics', SAVED_LS = 'dayflow_feed_saved', PREFS_LS = 'dayflow_feed_prefs';
const VIEWED_LS = 'dayflow_feed_viewed', EVQ_LS = 'dayflow_feed_evq', VOTES_LS = 'dayflow_feed_votes', SET_LS = 'dayflow_feed_settings';
const MODEL_LS = 'dayflow_gemini_model', TTS_VOICE_LS = 'dayflow_tts_voice';
const VIEWED_TTL = 7 * 86400000, VOTES_TTL = 30 * 86400000, PREFS_TTL = 14 * 86400000, PREFS_MAX = 30;
const VIEW_MS = 1500, TOPICS_MAX = 10, TTS_RATE = 1.3;
const ITEM_COLS = 'id,created_at,topic_id,subtopic,tags,type,title,summary,why,source,url,sources,published_at,q_specificity,q_novelty,q_importance,article';
const ITEM_COLS_P4 = ITEM_COLS + ',follow_id';
const FOLLOW_COLS = 'id,item_id,topic_id,title,created_at,until,updates,checked_at';
const AREAS = ['misto', 'italia', 'europa', 'mondo'];
const PALETTE = ['#60a5fa', '#34d399', '#fbbf24', '#c084fc', '#f472b6', '#fb923c', '#2dd4bf', '#a3e635'];
const DEFAULT_TOPICS = [
  { id: 'tech', label: 'Tech', emoji: '🔵', color: '#60a5fa' },
  { id: 'sport', label: 'Sport', emoji: '⚽', color: '#34d399' },
  { id: 'crypto', label: 'Crypto', emoji: '📈', color: '#fbbf24' },
  { id: 'scienza', label: 'Scienza', emoji: '🧬', color: '#c084fc' },
];
const GEMINI_DEFAULT_MODEL = 'gemini-2.5-flash';
const GEMINI_MODEL_RE = /^[a-z0-9][a-z0-9.\-]*$/i;

const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* pieno */ } };
const cloudOn = () => !!(sb && curUser);
const safeUrl = u => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');

// ── Argomenti ──
function normalizeTopic(x, i) {
  const label = String(x.label || '').trim().slice(0, 24);
  const txt = v => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  return {
    id: String(x.id || label.toLowerCase().replace(/[^a-z0-9]+/g, '-') || newUid()), label,
    emoji: String(x.emoji || '✦').trim().slice(0, 4) || '✦', color: x.color || PALETTE[(i || 0) % PALETTE.length],
    focus: txt(x.focus), exclude: txt(x.exclude),
    area: AREAS.includes(x.area) ? x.area : null,
    level: x.level === 'tecnico' ? 'tecnico' : 'divulgativo',
  };
}
function readTopics() {
  const l = lsGet(TOPICS_LS, null);
  return (Array.isArray(l) && l.length ? l : DEFAULT_TOPICS).map(normalizeTopic);
}

// ── Card dal cloud ──
function rowToCard(r) {
  const now = Date.now();
  const pub = r.published_at ? Date.parse(r.published_at) : NaN;
  const card = {
    id: r.id, db: true, topicId: r.topic_id, title: r.title, summary: r.summary || '', why: r.why || '',
    source: r.source || 'Fonte', url: safeUrl(r.url), type: r.type || '', subtopic: r.subtopic || '', tags: r.tags || [],
    q: [r.q_specificity, r.q_novelty, r.q_importance], createdAt: Date.parse(r.created_at) || now, pubAt: isNaN(pub) ? null : pub,
    // mezzanotte UTC esatta = Gemini ha dato solo la data
    pubDay: !isNaN(pub) && /T00:00:00(\.0+)?(Z|\+00(:?00)?)$/.test(r.published_at) ? r.published_at.slice(0, 10) : '',
    genAt: now,
    followId: r.follow_id || null,
    sources: Array.isArray(r.sources) ? r.sources.filter(x => x && (x.title || x.url)).map(x => ({ title: String(x.title || ''), url: safeUrl(x.url) })) : [],
  };
  card.ageMinutes = Math.max(1, Math.round((now - (card.pubAt || card.createdAt)) / 60000));
  if (r.article && Array.isArray(r.article.sections)) card.fullArticle = r.article;
  return card;
}
// età della card per la UI: { n, unit } con n negativo (Intl.RelativeTimeFormat: -2 'hour' = "2 ore fa")
function cardAge(c, now = Date.now()) {
  if (c.pubDay) {
    const g = Math.round((Date.parse(todayStr() + 'T12:00:00') - Date.parse(c.pubDay + 'T12:00:00')) / 86400000);
    return { n: -Math.max(0, g), unit: 'day' };
  }
  const mins = Math.max(1, Math.round((now - (c.pubAt || c.createdAt || now)) / 60000));
  if (mins < 60) return { n: -mins, unit: 'minute' };
  const h = Math.round(mins / 60);
  if (h < 24) return { n: -h, unit: 'hour' };
  return { n: -Math.round(h / 24), unit: 'day' };
}

// ── Stato ──
const blank = (uid = null) => ({
  uid, status: uid ? 'idle' : 'out', error: null, topics: readTopics(), topic: 'all', cards: {}, items: [], later: [],
  saved: [], votes: {}, follows: [], moreBusy: false, moreErr: null, listening: null, loadedAt: 0,
});
let st = blank();
const disc = writable(st);
function patch(p) { st = { ...st, ...p }; disc.set(st); }
const artBlank = () => ({ id: null, open: false, status: 'idle', text: '', error: null, chat: [], chatBusy: false });
let art = artBlank();
const article = writable(art);
function patchArt(p) { art = { ...art, ...p }; article.set(art); }

// interno (non visibile alla UI)
const D = {
  gen: 0, pool: null, poolLoading: null, weights: {}, viewedIds: null, negIds: null, oldPool: null, cloudMore: null, noFollowCol: false,
  evQ: null, evFlushing: false, evTimer: null, setStore: null, setFlush: null, setFlushAgain: false,
  viewing: new Map(), ctrl: null, followsLoading: null, followsDone: false, loading: null, moreRun: null, topicsCloud: false,
};
const sameUser = id => curUser && curUser.id === id;

function resetUser(uid) {
  D.gen++;
  if (D.ctrl) { try { D.ctrl.abort(); } catch { /* già chiuso */ } }
  stopSpeech();
  Object.assign(D, { pool: null, poolLoading: null, weights: {}, viewedIds: null, negIds: null, oldPool: null, cloudMore: null, evQ: null, evFlushing: false, setStore: null,
    setFlush: null, ctrl: null, followsLoading: null, followsDone: false, loading: null, moreRun: null, topicsCloud: false, noFollowCol: false });
  clearTimeout(D.evTimer); D.evTimer = null; D.viewing.clear();
  st = blank(uid); disc.set(st);
  art = artBlank(); article.set(art);
}
function userChanged(uid) { uid = uid || null; if (st.uid !== uid) resetUser(uid); }
// segue da solo l'accesso/uscita di data.js
session.subscribe(s => userChanged(s && s.status === 'in' && s.user ? s.user.id : null));

// ── Visualizzazione ──
function viewItems(s = st) {
  if (s.topic === 'saved') return s.saved.slice().reverse().map(c => ({ key: c.id, id: c.id, copy: false, card: c }));
  return s.items.map(i => ({ ...i, card: s.cards[i.id] })).filter(i => i.card && (s.topic === 'all' || i.card.topicId === s.topic));
}
const cardOf = id => st.cards[id] || st.saved.find(c => c.id === id) || null;

// ── Errori → chiavi i18n ──
function discError(e) {
  if (!e) return { key: 'discover.err.generic', params: {} };
  if (e.code === 'network') return { key: globalThis.navigator && navigator.onLine === false ? 'discover.err.offline' : 'discover.err.network', params: {} };
  if (e.code === 'truncated') return { key: 'discover.err.truncated', params: {} };
  if (e.code === 'parse' || e.code === 'empty') return { key: 'discover.err.invalid', params: {} };
  if (e.code === 'pool') return { key: 'discover.err.pool', params: {} };
  if (e.detail === 'dayflow-auth') return { key: 'discover.err.auth', params: {} };
  if (e.detail === 'dayflow-rate') return { key: 'discover.err.rate', params: {} };
  if (e.detail === 'dayflow-cap') return { key: 'discover.err.cap', params: {} };
  if (e.code === 'http') {
    if (e.status === 401 || e.status === 403) return { key: 'discover.err.auth', params: {} };
    if (e.status === 429) return { key: 'discover.err.quota', params: {} };
    if (e.status >= 500) return { key: 'discover.err.server', params: {} };
    if (e.status === 404) return { key: 'discover.err.model', params: {} };
    return { key: 'discover.err.http', params: { status: e.status || '' } };
  }
  return { key: 'discover.err.generic', params: {} };
}

// ── Edge Function ──
const abortErr = () => Object.assign(new Error('abort'), { code: 'abort' });
async function fnFetch(payload, signal) {
  let token = '';
  try { const { data } = await sb.auth.getSession(); token = data?.session?.access_token || ''; } catch { /* nessuna sessione */ }
  if (!token) throw Object.assign(new Error('auth'), { code: 'http', status: 401, detail: 'dayflow-auth' });
  try {
    return await fetch(SUPA_URL + FN_PATH, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, apikey: SUPA_KEY },
      body: JSON.stringify(payload), signal,
    });
  } catch { throw signal && signal.aborted ? abortErr() : Object.assign(new Error('network'), { code: 'network' }); }
}
async function httpError(res) {
  const err = Object.assign(new Error('http ' + res.status), { code: 'http', status: res.status });
  try { const j = await res.json(); err.detail = j?.error?.message || (Array.isArray(j?.errors) ? j.errors.join('; ') : '') || (typeof j?.error === 'string' ? j.error : ''); } catch { /* corpo non JSON */ }
  return err;
}

// ── Pool ──
function loadViewedLS() {
  const o = lsGet(VIEWED_LS, {}) || {};
  const cut = Date.now() - VIEWED_TTL;
  Object.keys(o).forEach(k => { if (!(o[k] > cut)) delete o[k]; });
  return o;
}
function markViewed(id) {
  if (!D.viewedIds) D.viewedIds = new Set(Object.keys(loadViewedLS()));
  D.viewedIds.add(id);
  const o = loadViewedLS(); o[id] = Date.now(); lsSet(VIEWED_LS, o);
}
async function loadPool() {
  if (D.poolLoading) return D.poolLoading;
  const gen = D.gen;
  const run = (async () => {
    const uid = curUser.id, now = Date.now();
    const items = cols => sb.from('feed_items').select(cols).eq('user_id', uid).gte('created_at', new Date(now - POOL_HOURS * 3600000).toISOString()).order('created_at', { ascending: false }).limit(400);
    let [it, ev] = await Promise.all([
      items(D.noFollowCol ? ITEM_COLS : ITEM_COLS_P4),
      sb.from('feed_events').select('item_id,topic_id,kind,created_at').eq('user_id', uid).gte('created_at', new Date(now - EV_DAYS * 86400000).toISOString()).order('created_at', { ascending: false }).limit(5000),
      syncSettings().catch(() => false), // preferenze aggiornate prima di ordinare (se il cloud non risponde: copia locale)
    ]);
    // SQL 04 non ancora eseguito: niente colonna follow_id
    if (it.error && !D.noFollowCol && /follow_id/.test(it.error.message || '')) { D.noFollowCol = true; it = await items(ITEM_COLS); }
    if (gen !== D.gen) throw abortErr();
    if (it.error) throw Object.assign(new Error('pool'), { code: 'pool', detail: it.error.message });
    const viewed = new Set(Object.keys(loadViewedLS()));
    const events = ev.error ? [] : (ev.data || []);
    events.forEach(e => { if (e.item_id && ['view', 'skip', 'down', 'less'].includes(e.kind)) viewed.add(e.item_id); });
    D.viewedIds = viewed;
    // notizie scartate (👎 / "Meno"): non tornano mai, nemmeno tra le "vecchie"
    const neg = new Set();
    events.forEach(e => { if (e.item_id && (e.kind === 'down' || e.kind === 'less')) neg.add(e.item_id); });
    Object.entries(readVotes()).forEach(([id, v]) => { if (v === 'down') neg.add(id); });
    D.negIds = neg;
    D.oldPool = null;
    D.pool = (it.data || []).map(rowToCard);
    // dopo "Ricomincia da zero" (feed_settings.resetAt) i pesi degli argomenti ripartono: contano solo gli eventi nuovi
    const resetAt = (setStore().s || {}).resetAt;
    D.weights = topicWeights(eventsSince(evQ().slice().reverse().concat(events), resetAt), st.topics.map(x => x.id));
  })();
  D.poolLoading = run;
  try { await run; } finally { if (D.poolLoading === run) D.poolLoading = null; }
}
function poolLeft(topicId) {
  const active = new Set(st.topics.map(x => x.id));
  const inFeed = new Set();
  Object.values(st.cards).forEach(c => { inFeed.add(c.id); (c.mergedIds || []).forEach(x => inFeed.add(x)); });
  const titles = new Set(Object.values(st.cards).map(c => c.title.toLowerCase()));
  const viewed = D.viewedIds || new Set();
  return (D.pool || []).filter(c => active.has(c.topicId) && (!topicId || c.topicId === topicId)
    && !viewed.has(c.id) && !inFeed.has(c.id) && !titles.has(c.title.toLowerCase()));
}
function pickFromPool(topicId, n) {
  const shown = st.items.filter(i => !i.copy).map(i => st.cards[i.id]).filter(c => c && (!topicId || c.topicId === topicId));
  const pr = feedPrefs();
  return rankFeedItems(mergeNearDuplicates(poolLeft(topicId)), D.weights, {
    offset: shown.length, prevTypes: shown.slice(-2).map(c => c.type || ''),
    moreSub: pr.moreSub, lessSub: pr.lessSub, blockedSources: pr.blockedSources,
  }).slice(0, n);
}
// Chiede alla funzione un nuovo gruppo di notizie (mode 'more'); una richiesta alla volta.
async function requestCloudMore(topicId) {
  if (D.cloudMore) return D.cloudMore;
  const run = (async () => {
    const res = await fnFetch({ mode: 'more', topicId: topicId || undefined });
    if (!res.ok) throw await httpError(res);
    let j = null; try { j = await res.json(); } catch { /* vuoto */ }
    const cards = (j && Array.isArray(j.items) ? j.items : []).map(rowToCard);
    if (!D.pool) D.pool = [];
    const known = new Set(D.pool.map(c => c.id));
    cards.forEach(c => { if (!known.has(c.id)) D.pool.push(c); });
    return cards.length;
  })();
  D.cloudMore = run;
  try { return await run; } finally { if (D.cloudMore === run) D.cloudMore = null; }
}
// ── Notizie "vecchie": quando non c'è niente di nuovo o la generazione fallisce (quota, rete, server) ──
// = notizie del pool già viste + notizie degli ultimi OLD_DAYS giorni oltre le 72h; mai quelle scartate (👎 / "Meno").
const OLD_DAYS = 14;
async function loadOldPool() {
  if (D.oldPool) return;
  const gen = D.gen, uid = curUser.id, now = Date.now();
  const r = await sb.from('feed_items').select(D.noFollowCol ? ITEM_COLS : ITEM_COLS_P4).eq('user_id', uid)
    .gte('created_at', new Date(now - OLD_DAYS * 86400000).toISOString()).lt('created_at', new Date(now - POOL_HOURS * 3600000).toISOString())
    .order('created_at', { ascending: false }).limit(300);
  if (gen !== D.gen) throw abortErr();
  D.oldPool = r.error ? [] : (r.data || []).map(rowToCard);
}
function pickOld(topicId, n, already) {
  if (n <= 0) return [];
  const active = new Set(st.topics.map(x => x.id));
  const skip = new Set(already.map(c => c.id));
  Object.values(st.cards).forEach(c => { skip.add(c.id); (c.mergedIds || []).forEach(x => skip.add(x)); });
  const titles = new Set(Object.values(st.cards).concat(already).map(c => c.title.toLowerCase()));
  const neg = D.negIds || new Set();
  const viewed = D.viewedIds || new Set();
  const list = (D.pool || []).filter(c => viewed.has(c.id)).concat(D.oldPool || [])
    .filter(c => active.has(c.topicId) && (!topicId || c.topicId === topicId) && !skip.has(c.id) && !neg.has(c.id)
      && st.votes[c.id] !== 'down' && !titles.has(c.title.toLowerCase()));
  const pr = feedPrefs();
  return rankFeedItems(mergeNearDuplicates(list), D.weights, { offset: 0, prevTypes: [], moreSub: pr.moreSub, lessSub: pr.lessSub, blockedSources: pr.blockedSources })
    .slice(0, n).map(c => ({ ...c, old: viewed.has(c.id) ? 'seen' : 'older' }));
}
async function cloudCards(topicId, n, reload) {
  if (reload || !D.pool) await loadPool();
  let picked = pickFromPool(topicId, n), moreErr = null;
  if (picked.length < Math.min(n, 4)) {
    try { await requestCloudMore(topicId); } catch (e) { if (e.code === 'abort') throw e; moreErr = e; }
    picked = pickFromPool(topicId, n);
  }
  if (picked.length < Math.min(n, 4)) {
    try { await loadOldPool(); } catch (e) { if (e.code === 'abort') throw e; }
    picked = picked.concat(pickOld(topicId, n - picked.length, picked));
  }
  if (!picked.length) throw moreErr || Object.assign(new Error('empty'), { code: 'empty' });
  // prefetch: se nel pool restano poche notizie, il prossimo gruppo si prepara in background (non se la generazione è appena fallita)
  if (!moreErr && poolLeft(topicId).length - picked.length < FEED_CARDS_N) requestCloudMore(topicId).catch(() => { });
  return picked;
}
function addCards(cards) {
  const have = new Set(Object.keys(st.cards));
  const fresh = cards.filter(c => !have.has(c.id));
  if (!fresh.length) return 0;
  const map = { ...st.cards };
  fresh.forEach(c => { map[c.id] = c; });
  patch({ cards: map, items: st.items.concat(fresh.map(c => ({ key: c.id, id: c.id, copy: false }))) });
  return fresh.length;
}

// ── Caricamenti ──
async function loadFeed() {
  if (!cloudOn()) { patch({ status: 'out' }); return; }
  if (D.loading) return D.loading;
  const gen = D.gen;
  const run = (async () => {
    patch({ status: st.items.length ? 'ready' : 'loading', error: null });
    try {
      const picked = await cloudCards(null, FEED_FIRST_N, true);
      if (gen !== D.gen) return;
      // ricaricare = lista nuova (le "Rimandata" e le card già in lista si perdono; le viste non tornano)
      const map = {};
      picked.forEach(c => { map[c.id] = c; });
      patch({ cards: map, items: picked.map(c => ({ key: c.id, id: c.id, copy: false })), later: [], status: 'ready', error: null, loadedAt: Date.now() });
    } catch (e) {
      if (gen !== D.gen || e.code === 'abort') return;
      if (e.code === 'empty') patch({ status: st.items.length ? 'ready' : 'empty', error: null, loadedAt: Date.now() });
      else patch({ status: st.items.length ? 'ready' : 'error', error: discError(e) });
    }
  })();
  D.loading = run;
  try { await run; } finally { if (D.loading === run) D.loading = null; }
}
// altre card in coda; ritorna quante ne ha aggiunte (0 = per ora non ce ne sono)
async function loadMore(topicId) {
  if (!cloudOn() || D.moreRun) return 0;
  const gen = D.gen;
  const topic = topicId === undefined ? (st.topic === 'all' || st.topic === 'saved' ? null : st.topic) : topicId;
  patch({ moreBusy: true, moreErr: null });
  const run = (async () => {
    try {
      const picked = await cloudCards(topic, FEED_CARDS_N, false);
      if (gen !== D.gen) return 0;
      const n = addCards(picked);
      patch({ moreBusy: false });
      return n;
    } catch (e) {
      if (gen !== D.gen || e.code === 'abort') return 0;
      patch({ moreBusy: false, moreErr: e.code === 'empty' ? null : discError(e) });
      return 0;
    }
  })();
  D.moreRun = run;
  try { return await run; } finally { if (D.moreRun === run) D.moreRun = null; }
}
function selectTopic(id) {
  stopSpeech();
  patch({ topic: id });
  if (id !== 'saved' && id !== 'all' && viewItems().length <= PREFETCH_LEFT) loadMore(id);
}
// a pochi passi dalla fine della lista: parte il prossimo gruppo
function nearEnd(remaining) {
  if (remaining <= PREFETCH_LEFT && st.status === 'ready' && st.topic !== 'saved' && !st.moreBusy && !st.moreErr) loadMore();
}
async function discoverShow() {
  if (!st.uid) return;
  patch({ saved: readSaved(), votes: readVotes(), topics: readTopics() });
  const gen = D.gen;
  loadTopicsCloud().catch(() => { });
  loadFollows().catch(() => { });
  if (evQ().length) flushEvents();
  if (st.status === 'idle' || st.status === 'error' || st.status === 'empty' || (st.status === 'ready' && Date.now() - st.loadedAt > RELOAD_AFTER_MS)) await loadFeed();
  else if (gen === D.gen && st.status === 'ready') syncSettings().catch(() => { });
}

// ── Argomenti ──
async function saveTopics(list) {
  lsSet(TOPICS_LS, list);
  patch({ topics: list });
  if (!cloudOn()) return false;
  try {
    // update, non upsert: così non si riscrivono le abitudini del profilo (la vecchia app fa upsert con habits)
    const { error } = await sb.from('profiles').update({ feed_topics: list, updated_at: new Date().toISOString() }).eq('id', curUser.id);
    if (error) { console.info('feed_topics non salvati su Supabase (colonna assente?)'); return false; }
    return true;
  } catch { return false; }
}
async function loadTopicsCloud() {
  if (!cloudOn() || D.topicsCloud) return;
  const uid = curUser.id;
  const res = await sb.from('profiles').select('feed_topics').eq('id', uid).maybeSingle();
  if (!sameUser(uid) || res.error) return;
  D.topicsCloud = true;
  const remote = res.data && res.data.feed_topics;
  if (Array.isArray(remote) && remote.length) {
    const list = remote.filter(x => x && x.id && x.label).map(normalizeTopic);
    if (list.length) { lsSet(TOPICS_LS, list); patch({ topics: list, topic: list.some(x => x.id === st.topic) || st.topic === 'all' || st.topic === 'saved' ? st.topic : 'all' }); }
  } else if (Array.isArray(lsGet(TOPICS_LS, null))) saveTopics(st.topics); // il profilo non li ha: la funzione deve conoscerli
}
// extra: campi avanzati facoltativi { focus, exclude, area, level } (es. bozza di topicFromPhrase), salvati insieme
function addTopic(label, emoji, extra = {}) {
  const lbl = String(label || '').trim().slice(0, 24);
  if (!lbl) return { ok: false, error: 'empty' };
  if (st.topics.length >= TOPICS_MAX) return { ok: false, error: 'max' };
  let id = lbl.toLowerCase().replace(/[^a-z0-9àèéìòù]+/g, '-').replace(/^-|-$/g, '') || newUid();
  if (st.topics.some(x => x.id === id)) id += '-' + Math.random().toString(36).slice(2, 5);
  const used = new Set(st.topics.map(x => x.color));
  const color = PALETTE.find(c => !used.has(c)) || PALETTE[st.topics.length % PALETTE.length];
  const list = st.topics.concat(normalizeTopic({ ...extra, id, label: lbl, emoji: emoji || '✦', color }));
  const saved = saveTopics(list);
  // nuovo argomento: la funzione prepara subito qualche notizia (dopo che il profilo è salvato, perché legge feed_topics)
  if (cloudOn()) Promise.resolve(saved).then(() => requestCloudMore(id)).catch(() => { });
  return { ok: true, id };
}
function removeTopic(id) {
  if (st.topics.length <= 1) return false;
  const list = st.topics.filter(x => x.id !== id);
  const keep = st.topic === id ? 'all' : st.topic;
  saveTopics(list);
  patch({ topic: keep });
  return true;
}
const topicOf = id => st.topics.find(x => x.id === id) || { id, label: id, emoji: '✦', level: 'divulgativo' };
// argomenti avanzati (solo modalità sviluppatore): nome, emoji, focus, esclusioni, zona propria (null = quella generale), livello
function updateTopic(id, fields) {
  const i = st.topics.findIndex(x => x.id === id);
  if (i < 0) return false;
  const f = fields || {};
  const cur = st.topics[i];
  const next = normalizeTopic({ ...cur, ...f, id: cur.id, color: cur.color, label: String(f.label ?? cur.label).trim() || cur.label }, i);
  saveTopics(st.topics.map((x, k) => (k === i ? next : x)));
  return true;
}
// "Crea da una frase" (come createFeedTopicFromPhrase della vecchia app): Gemini trasforma la frase in una bozza di argomento
async function topicFromPhrase(phrase) {
  const p = String(phrase || '').trim().slice(0, 300);
  if (!p) return { ok: false, error: { key: 'discover.set.phraseEmpty', params: {} } };
  if (st.topics.length >= TOPICS_MAX) return { ok: false, error: { key: 'discover.topicsMax', params: {} } };
  const schema = {
    type: 'OBJECT',
    properties: { label: { type: 'STRING' }, emoji: { type: 'STRING' }, focus: { type: 'STRING' }, exclude: { type: 'STRING' }, level: { type: 'STRING', enum: ['divulgativo', 'tecnico'] } },
    required: ['label', 'emoji', 'focus', 'exclude', 'level'],
  };
  const prompt = `Un utente di un'app di notizie descrive con una frase un argomento da seguire:\n"${p}"\n\nTrasformala in un argomento del feed:\n- "label": nome breve in italiano, 1-3 parole, massimo 24 caratteri.\n- "emoji": una sola emoji adatta.\n- "focus": cosa privilegiare, in una frase in italiano (massimo 250 caratteri).\n- "exclude": cosa escludere se l'utente lo dice, altrimenti "".\n- "level": "tecnico" se chiede dettagli per addetti ai lavori, altrimenti "divulgativo".`;
  try {
    const gc = { temperature: 0.3, responseMimeType: 'application/json', responseSchema: schema };
    const tc = thinkingConfig(); if (tc) gc.thinkingConfig = tc;
    const text = await geminiRequest({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: gc });
    let out = null; try { out = JSON.parse(text); } catch { /* sotto */ }
    if (!out || !String(out.label || '').trim()) throw Object.assign(new Error('parse'), { code: 'parse' });
    return { ok: true, draft: normalizeTopic({ id: '__draft', label: out.label, emoji: out.emoji, focus: out.focus, exclude: out.exclude, level: out.level, area: null }, st.topics.length) };
  } catch (e) {
    return { ok: false, error: discError(e) };
  }
}

// ── Interessi impliciti (dayflow_feed_prefs) ──
function recordPref(card, kind) {
  if (!card) return;
  const cut = Date.now() - PREFS_TTL;
  const list = (lsGet(PREFS_LS, []) || []).filter(x => x && x.t && x.ts > cut && x.t !== card.title);
  list.push({ t: card.title, topicId: card.topicId, kind, ts: Date.now() });
  lsSet(PREFS_LS, list.slice(-PREFS_MAX));
}

// ── Eventi (feed_events) ──
function evQ() {
  if (!D.evQ) { const q = lsGet(EVQ_LS, []); D.evQ = Array.isArray(q) ? q : []; }
  return D.evQ;
}
const saveEvQ = () => lsSet(EVQ_LS, evQ().slice(-500));
function logEvent(card, kind, dwell) {
  if (!card || !curUser) return;
  evQ().push({
    uid: curUser.id, item_id: card.db ? card.id : null, kind, topic_id: card.topicId || null, subtopic: card.subtopic || null,
    type: card.type || null, tags: card.tags && card.tags.length ? card.tags : null,
    dwell_ms: dwell == null ? null : Math.round(Math.min(dwell, 600000)), created_at: new Date().toISOString(),
  });
  if (card.db && (kind === 'view' || kind === 'skip')) { markViewed(card.id); (card.mergedIds || []).forEach(markViewed); }
  saveEvQ();
  clearTimeout(D.evTimer); D.evTimer = setTimeout(flushEvents, 4000);
}
async function flushEvents() {
  clearTimeout(D.evTimer); D.evTimer = null;
  if (!cloudOn() || D.evFlushing) return;
  const uid = curUser.id;
  D.evQ = evQ().filter(e => e.uid === uid); // eventi di un altro account: scartati
  const batch = D.evQ.slice(0, 200);
  if (!batch.length) { saveEvQ(); return; }
  D.evFlushing = true;
  let ok = false;
  try {
    const rows = batch.map(({ uid: u, ...e }) => ({ ...e, user_id: u }));
    let { error } = await sb.from('feed_events').insert(rows);
    // notizia cancellata nel frattempo (FK): l'evento resta, senza item_id
    if (error && error.code === '23503') ({ error } = await sb.from('feed_events').insert(rows.map(r => ({ ...r, item_id: null }))));
    if (error) console.warn('feed_events', error.message); else ok = true;
  } catch { /* rete: resta in coda */ }
  D.evFlushing = false;
  if (ok && curUser && curUser.id === uid) {
    D.evQ = evQ().filter(e => !batch.includes(e));
    saveEvQ();
    if (D.evQ.length) D.evTimer = setTimeout(flushEvents, 1000);
  }
}
// una card è "vista" se resta ≥ 1,5 s nel feed (60% visibile), altrimenti "skip"
function trackView(id, visible) {
  const now = performance.now();
  if (visible && (typeof document === 'undefined' || document.visibilityState === 'visible')) { if (!D.viewing.has(id)) D.viewing.set(id, now); }
  else endView(id, now);
}
function endView(id, now = performance.now()) {
  const t0 = D.viewing.get(id); if (t0 == null) return;
  D.viewing.delete(id);
  const card = cardOf(id); if (!card) return;
  const dwell = now - t0;
  logEvent(card, dwell >= VIEW_MS ? 'view' : 'skip', dwell);
}
function endAllViews() { [...D.viewing.keys()].forEach(id => endView(id)); }
function initEvents() {
  const onHide = () => { if (document.visibilityState === 'hidden') { endAllViews(); flushEvents(); } };
  const onPageHide = () => { endAllViews(); saveEvQ(); };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', onPageHide);
  if (evQ().length) flushEvents();
  return () => { endAllViews(); document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', onPageHide); };
}

// ── feed_settings (profiles.feed_settings): mai sovrascritto intero, solo ops ──
function setStore() {
  const u = curUser ? curUser.id : null;
  if (!D.setStore || D.setStore.uid !== u) {
    const o = lsGet(SET_LS, null);
    D.setStore = o && o.uid === u && o.s && typeof o.s === 'object' ? { uid: u, s: o.s, ops: Array.isArray(o.ops) ? o.ops : [] } : { uid: u, s: {}, ops: [] };
  }
  return D.setStore;
}
const saveSetStore = () => lsSet(SET_LS, setStore());
function applyFeedSettingsOps(s, ops) {
  const out = Object.assign({}, s && typeof s === 'object' && !Array.isArray(s) ? s : {});
  out.prefs = Object.assign({}, out.prefs && typeof out.prefs === 'object' && !Array.isArray(out.prefs) ? out.prefs : {});
  (ops || []).forEach(op => {
    if (!op) return;
    if (op.k) { out[op.k] = op.v; return; }
    if (!op.list) return;
    const v = String(op.add ?? op.del ?? '').trim(); if (!v) return;
    const l = (Array.isArray(out.prefs[op.list]) ? out.prefs[op.list] : []).filter(x => typeof x === 'string' && x.toLowerCase() !== v.toLowerCase());
    out.prefs[op.list] = op.add != null ? [...l, v].slice(-100) : l;
  });
  return out;
}
function feedPrefs() {
  const p = (setStore().s || {}).prefs || {};
  const arr = l => (Array.isArray(l) ? l : []).filter(x => typeof x === 'string' && x.trim());
  return { moreSub: arr(p.moreSub), lessSub: arr(p.lessSub), blockedSources: arr(p.blockedSources) };
}
function changeSettings(ops) {
  const s = setStore();
  s.s = applyFeedSettingsOps(s.s, ops);
  if (s.uid) s.ops.push(...ops);
  saveSetStore();
  if (cloudOn()) syncSettings().catch(() => { });
}
async function syncSettings() {
  if (!cloudOn()) return false;
  if (D.setFlush) { D.setFlushAgain = true; return D.setFlush; }
  const run = (async () => {
    let ok;
    do { D.setFlushAgain = false; ok = await syncSettingsOnce(); } while (ok && D.setFlushAgain);
    return ok;
  })();
  D.setFlush = run;
  try { return await run; } finally { if (D.setFlush === run) D.setFlush = null; }
}
async function syncSettingsOnce() {
  const uid = curUser.id;
  const res = await sb.from('profiles').select('feed_settings').eq('id', uid).maybeSingle();
  if (!sameUser(uid) || res.error) return false;
  const fs = res.data && res.data.feed_settings;
  const remote = fs && typeof fs === 'object' && !Array.isArray(fs) ? fs : {};
  const s = setStore();
  const ops = s.ops.slice();
  if (ops.length) {
    const merged = applyFeedSettingsOps(remote, ops);
    const up = await sb.from('profiles').update({ feed_settings: merged }).eq('id', uid);
    if (!sameUser(uid) || up.error) { if (up && up.error) console.warn('feed_settings', up.error.message); return false; }
    s.ops = s.ops.slice(ops.length); // quelle aggiunte durante l'update restano in coda
    s.s = applyFeedSettingsOps(merged, s.ops);
  } else s.s = applyFeedSettingsOps(remote, []);
  saveSetStore();
  return true;
}

// ── Voti, salvati, rimandate ──
function readVotes() {
  const o = lsGet(VOTES_LS, {}) || {};
  const cut = Date.now() - VOTES_TTL;
  const out = {};
  Object.keys(o).forEach(k => { if (o[k] && o[k].ts > cut) out[k] = o[k].v; });
  return out;
}
function writeVote(id, v) {
  const o = lsGet(VOTES_LS, {}) || {};
  if (v) o[id] = { v, ts: Date.now() }; else delete o[id];
  lsSet(VOTES_LS, o);
  const votes = { ...st.votes }; if (v) votes[id] = v; else delete votes[id];
  patch({ votes });
}
const subVal = c => `${c.topicId}:${c.subtopic.trim()}`;
// 👍: il voto alza il peso dell'argomento; con un sottotema lo si aggiunge anche a moreSub. Ritorna il voto attuale.
function voteCard(id, v) {
  const c = cardOf(id); if (!c || !c.db) return st.votes[id] || '';
  const cur = st.votes[id] || '';
  if (cur === v) {
    writeVote(id, ''); logEvent(c, 'unvote');
    if (v === 'up' && c.subtopic) changeSettings([{ list: 'moreSub', del: subVal(c) }]);
    return '';
  }
  writeVote(id, v);
  logEvent(c, v);
  if (v === 'up' && c.subtopic) { changeSettings([{ list: 'moreSub', add: subVal(c) }, { list: 'lessSub', del: subVal(c) }]); logEvent(c, 'more'); }
  return v;
}
// Doppio tocco = 👍, mai toglie un voto già messo
function likeByDoubleTap(id) { if ((st.votes[id] || '') !== 'up') voteCard(id, 'up'); }
// "Meno": 👎 (+ "meno su «sottoargomento»") e la card esce dal feed con le sue copie "Rimandata". Ritorna undo().
function dismissCard(id) {
  const c = cardOf(id); if (!c || !c.db) return null;
  const prev = st.items.slice(), prevLater = st.later.slice(), prevVote = st.votes[id] || '';
  if (prevVote !== 'down') { writeVote(id, 'down'); logEvent(c, 'down'); }
  const lessOp = c.subtopic ? [{ list: 'lessSub', add: subVal(c) }, { list: 'moreSub', del: subVal(c) }] : null;
  if (lessOp) changeSettings(lessOp);
  patch({ items: st.items.filter(i => i.id !== id), later: st.later.filter(x => x !== id) });
  return () => {
    writeVote(id, prevVote); if (prevVote !== 'down') logEvent(c, 'unvote');
    if (lessOp) changeSettings([{ list: 'lessSub', del: subVal(c) }]);
    // rimette le righe tolte dov'erano, senza perdere quelle arrivate nel frattempo
    const removed = prev.map((it, i) => ({ it, i })).filter(x => x.it.id === id);
    const items = st.items.slice();
    removed.forEach(({ it, i }) => items.splice(Math.min(i, items.length), 0, it));
    patch({ items, later: prevLater });
  };
}
// "Dopo": la notizia resta e ne compare una copia "Rimandata" 3 schede più avanti; di nuovo = la copia sparisce
function postponeCard(id, fromCopy) {
  if (fromCopy) return 'queued';
  if (st.later.includes(id)) {
    patch({ later: st.later.filter(x => x !== id), items: st.items.filter(i => !(i.copy && i.id === id)) });
    return 'removed';
  }
  // 3 schede avanti nella lista che si vede (filtro argomento compreso), o in fondo
  const view = viewItems();
  const at = view.findIndex(i => i.id === id && !i.copy);
  if (at < 0) return 'queued';
  const items = st.items.slice();
  const ref = view[at + 3];
  const pos = ref ? items.findIndex(i => i.key === ref.key) : items.length;
  items.splice(pos < 0 ? items.length : pos, 0, { key: id + '~dopo', id, copy: true });
  patch({ items, later: st.later.concat(id) });
  return 'added';
}
function readSaved() {
  const l = lsGet(SAVED_LS, []);
  return (Array.isArray(l) ? l : []).filter(c => c && c.id && c.title);
}
function toggleSaved(id) {
  const list = readSaved();
  const idx = list.findIndex(c => c.id === id);
  let on;
  if (idx >= 0) { logEvent(list[idx], 'unsave'); list.splice(idx, 1); on = false; }
  else {
    const card = cardOf(id); if (!card) return false;
    list.push(Object.assign({}, card, { savedAt: Date.now() }));
    logEvent(card, 'save'); on = true;
  }
  lsSet(SAVED_LS, list.slice(-100));
  patch({ saved: list.slice(-100) });
  return on;
}
// l'articolo completato si copia anche nei salvati (come syncFeedSaved)
function syncSaved(card) {
  const list = readSaved();
  const i = list.findIndex(c => c.id === card.id);
  if (i < 0) return;
  list[i] = Object.assign({}, list[i], card);
  lsSet(SAVED_LS, list.slice(-100));
  patch({ saved: list.slice(-100) });
}

// ── Storie seguite (feed_follows) ──
async function loadFollows(force) {
  if (!cloudOn()) return [];
  if (D.followsLoading) return D.followsLoading;
  if (st.follows.length && !force && D.followsDone) return st.follows;
  const uid = curUser.id;
  const run = (async () => {
    const { data, error } = await sb.from('feed_follows').select(FOLLOW_COLS).eq('user_id', uid).eq('active', true)
      .gte('until', new Date().toISOString()).order('created_at', { ascending: false }).limit(50);
    if (!sameUser(uid)) return [];
    if (!error) { D.followsDone = true; patch({ follows: data || [] }); }
    return st.follows;
  })();
  D.followsLoading = run;
  try { return await run; } finally { if (D.followsLoading === run) D.followsLoading = null; }
}
const followOf = id => st.follows.find(f => f.item_id === id) || null;
const isFollowed = id => !!followOf(id);
async function toggleFollow(id) {
  const c = cardOf(id);
  if (!c || !c.db || !cloudOn()) return 'err';
  await loadFollows();
  const f = followOf(id);
  if (f) {
    const { error } = await sb.from('feed_follows').update({ active: false }).eq('id', f.id);
    if (error) return 'err';
    patch({ follows: st.follows.filter(x => x.id !== f.id) });
    return 'off';
  }
  const { data, error } = await sb.from('feed_follows')
    .insert({ item_id: c.id, topic_id: c.topicId, title: String(c.title).slice(0, 300), summary: String(c.summary || '').slice(0, 1200), url: safeUrl(c.url) || null })
    .select(FOLLOW_COLS).single();
  if (error || !data) return 'err';
  patch({ follows: [data, ...st.follows] });
  return 'on';
}

// ── Impostazioni → Discover (screens/impostazioni/PageDiscover.svelte) ──
const PROFILE_MAX = 1500;
// chiamate delle impostazioni: se il cloud non risponde finiscono con un errore di rete (niente pulsante "in corso" per sempre)
const SET_TIMEOUT_MS = 30000;
function withTimeout(p, ms = SET_TIMEOUT_MS) {
  let tm;
  const late = new Promise((_, rej) => { tm = setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'network' })), ms); });
  return Promise.race([p, late]).finally(() => clearTimeout(tm));
}
const isPastIso = v => { const t = Date.parse(v); return !isNaN(t) && t <= Date.now(); };
// eventi (con created_at) dopo resetAt; resetAt assente, non valido o nel futuro → tutti
function eventsSince(events, resetAt) {
  if (!resetAt || !isPastIso(resetAt)) return events;
  const t = Date.parse(resetAt);
  return events.filter(e => { const c = Date.parse(e && e.created_at); return isNaN(c) || c >= t; });
}
function feedSettingsView() {
  const s = setStore().s || {};
  return {
    area: AREAS.includes(s.area) ? s.area : 'misto',
    profile: typeof s.profile === 'string' ? s.profile : '',
    profileAt: typeof s.profileAt === 'string' ? s.profileAt : '',
    profileManual: s.profileManual === true,
    resetAt: typeof s.resetAt === 'string' ? s.resetAt : '',
    prefs: feedPrefs(),
  };
}
function setArea(area) {
  if (!AREAS.includes(area)) return false;
  changeSettings([{ k: 'area', v: area }]);
  return true;
}
function removePref(list, v) {
  if (!['moreSub', 'lessSub', 'blockedSources'].includes(list) || !String(v || '').trim()) return;
  changeSettings([{ list, del: v }]);
}
async function unfollowStory(followId, { timeoutMs } = {}) {
  if (!cloudOn()) return 'err';
  const uid = curUser.id;
  let error;
  try { ({ error } = await withTimeout(Promise.resolve(sb.from('feed_follows').update({ active: false }).eq('id', followId)), timeoutMs)); } catch (e) { error = e; }
  if (!sameUser(uid) || error) return 'err';
  patch({ follows: st.follows.filter(x => x.id !== followId) });
  return 'ok';
}
// "Ricomincia da zero": profilo e più/meno svuotati, voti e interessi locali tolti, eventi vecchi ignorati (resetAt).
// Restano le fonti bloccate e le storie seguite.
function resetTastes() {
  const p = feedPrefs();
  changeSettings([
    { k: 'profile', v: '' }, { k: 'profileManual', v: false }, { k: 'profileAt', v: '' },
    { k: 'resetAt', v: new Date().toISOString() },
    ...p.moreSub.map(v => ({ list: 'moreSub', del: v })), ...p.lessSub.map(v => ({ list: 'lessSub', del: v })),
  ]);
  try { localStorage.removeItem(PREFS_LS); localStorage.removeItem(VOTES_LS); } catch { /* ignorato */ }
  patch({ votes: {} });
}
function saveProfile(text) {
  const v = String(text || '').trim().slice(0, PROFILE_MAX);
  changeSettings([{ k: 'profile', v }, { k: 'profileManual', v: !!v }, { k: 'profileAt', v: new Date().toISOString() }]);
}
async function regenProfile({ timeoutMs } = {}) {
  if (!cloudOn()) return { ok: false, error: { key: 'discover.err.auth', params: {} } };
  const uid = curUser.id;
  try {
    const res = await withTimeout(fnFetch({ mode: 'profile' }), timeoutMs);
    if (res.status === 422) {
      let j = null; try { j = await res.json(); } catch { /* corpo non JSON */ }
      return { ok: false, error: { key: 'discover.set.fewSignals', params: { signals: Number(j?.signals) || 0 } } };
    }
    if (!res.ok) throw await httpError(res);
    let j = null; try { j = await res.json(); } catch { /* corpo non JSON */ }
    if (!j || typeof j.profile !== 'string') throw Object.assign(new Error('parse'), { code: 'parse' });
    if (!sameUser(uid)) return { ok: false, error: discError(null) };
    // la funzione ha già scritto feed_settings: aggiorno solo la copia locale e tolgo le ops in coda sul profilo
    const s = setStore();
    s.s = { ...s.s, profile: j.profile, profileAt: j.profileAt || new Date().toISOString(), profileManual: false };
    s.ops = s.ops.filter(op => !(op && ['profile', 'profileAt', 'profileManual'].includes(op.k)));
    saveSetStore();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: discError(e) };
  }
}
async function listModels({ timeoutMs } = {}) {
  try {
    const res = await withTimeout(fnFetch({ mode: 'models' }), timeoutMs);
    if (!res.ok) throw await httpError(res);
    const j = await res.json().catch(() => null);
    const models = (Array.isArray(j?.models) ? j.models : [])
      .filter(m => m && typeof m.name === 'string' && (!Array.isArray(m.supportedGenerationMethods) || m.supportedGenerationMethods.includes('generateContent')))
      .map(m => ({ id: m.name.replace(/^models\//, ''), label: String(m.displayName || '') }))
      .filter(m => m.id.startsWith('gemini') && GEMINI_MODEL_RE.test(m.id));
    return { ok: true, models };
  } catch (e) {
    return { ok: false, error: discError(e) };
  }
}
function setModel(id) {
  const v = String(id || '').trim();
  if (!GEMINI_MODEL_RE.test(v)) return false;
  try { localStorage.setItem(MODEL_LS, v); } catch { return false; }
  return true;
}
function poolStats() {
  return { pool: (D.pool || []).length, left: D.pool ? poolLeft(null).length : 0, queued: evQ().length };
}
function clearViewed() {
  try { localStorage.removeItem(VIEWED_LS); } catch { /* ignorato */ }
  D.viewedIds = null;
}

// ── Gemini (solo proxy della Edge Function) ──
function feedModel() {
  let m = '';
  try { m = (localStorage.getItem(MODEL_LS) || '').trim(); } catch { /* ignorato */ }
  return GEMINI_MODEL_RE.test(m) ? m : GEMINI_DEFAULT_MODEL;
}
// thinkingConfig compatibile col modello: 2.5 flash/flash-lite → spento; gemini-3* → low; pro e altri → omesso
function thinkingConfig(model = feedModel()) {
  const m = String(model).toLowerCase();
  if (/^gemini-2\.5-flash(-lite)?(-|$)/.test(m)) return { thinkingBudget: 0 };
  if (m.startsWith('gemini-3')) return { thinkingLevel: 'low' };
  return undefined;
}
// il modello scelto non esiste più: la funzione ne ha usato un altro (header x-dayflow-model) → lo adotto
function adoptCloudModel(res) {
  const used = (res.headers && res.headers.get && res.headers.get('x-dayflow-model')) || '';
  const cur = feedModel();
  if (!used || used === cur || !GEMINI_MODEL_RE.test(used)) return;
  try { localStorage.setItem(MODEL_LS, used); } catch { return; }
  toast(t('discover.modelChanged', { from: cur, to: used }), 4000);
}
async function geminiFetch(body, stream, signal) {
  const res = await fnFetch({ mode: 'proxy', model: feedModel(), stream: !!stream, request: body }, signal);
  adoptCloudModel(res);
  return res;
}
async function geminiRequest(body) {
  const res = await geminiFetch(body, false);
  if (!res.ok) throw await httpError(res);
  const json = await res.json();
  const parts = json?.candidates?.[0]?.content?.parts || [];
  const text = parts.filter(p => !p.thought).map(p => p.text || '').join('').trim();
  if (!text) throw Object.assign(new Error('empty'), { code: 'empty', reason: json?.candidates?.[0]?.finishReason || json?.promptFeedback?.blockReason || '' });
  return text;
}
// Parser SSE incrementale: chunk arbitrari, onData(payload) per ogni evento completo con righe "data:".
function createSSEParser(onData) {
  let buf = '', data = [];
  const dispatch = () => { if (data.length) { const d = data.join('\n'); data = []; onData(d); } };
  const line = l => {
    if (l.endsWith('\r')) l = l.slice(0, -1);
    if (l === '') { dispatch(); return; }
    if (l.startsWith(':')) return;
    if (l.startsWith('data:')) data.push(l.slice(5).replace(/^ /, ''));
  };
  return {
    push(chunk) { buf += chunk; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); line(l); } },
    end() { if (buf) { line(buf); buf = ''; } dispatch(); },
  };
}
async function geminiStream(body, onChunk, { signal } = {}) {
  let res;
  try { res = await geminiFetch(body, true, signal); } catch (e) { throw signal && signal.aborted ? abortErr() : e; }
  if (!res.ok) throw await httpError(res);
  if (!res.body || !res.body.getReader) throw Object.assign(new Error('network'), { code: 'network' });
  let full = '', finish = '', block = '', streamErr = null;
  const parser = createSSEParser(payload => {
    if (streamErr) return;
    let j; try { j = JSON.parse(payload); } catch { return; }
    if (j.error) { streamErr = Object.assign(new Error('http ' + (j.error.code || '')), { code: 'http', status: j.error.code || 500, detail: j.error.message || '' }); return; }
    const cand = j.candidates && j.candidates[0];
    if (j.promptFeedback && j.promptFeedback.blockReason) block = j.promptFeedback.blockReason;
    if (cand && cand.finishReason) finish = cand.finishReason;
    const delta = ((cand && cand.content && cand.content.parts) || []).filter(p => !p.thought).map(p => p.text || '').join('');
    if (delta) { full += delta; onChunk(delta, full); }
  });
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  try {
    for (; ;) {
      const { done, value } = await reader.read();
      if (done) break;
      parser.push(dec.decode(value, { stream: true }));
      if (streamErr) { try { reader.cancel(); } catch { /* chiuso */ } throw streamErr; }
    }
    parser.push(dec.decode());
    parser.end();
  } catch (e) {
    if (signal && signal.aborted) throw abortErr();
    if (e && e.code) throw e;
    throw Object.assign(new Error('network'), { code: 'network' });
  }
  if (streamErr) throw streamErr;
  if (signal && signal.aborted) throw abortErr();
  if (full.trim() && !block && finish === 'MAX_TOKENS') throw Object.assign(new Error('truncated'), { code: 'truncated', partial: full });
  if (!full.trim() || block || (finish && finish !== 'STOP')) throw Object.assign(new Error('empty'), { code: 'empty', reason: block || finish, partial: full });
  if (!finish) throw Object.assign(new Error('network'), { code: 'network', partial: full }); // stream chiuso senza fine
  return full;
}

// ── Articolo ──
// Formato testo: riga 1 titolo · riga vuota · 3 righe "- punto" · riga vuota · "## Sottotitolo" · paragrafi separati da riga vuota.
// parseArticleText(text, final) → { title, tldr: [string], blocks: [{ tag: 'h3'|'p', text }] } (ricopiata da discover-article.js)
function parseArticleText(text, final) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const complete = final ? lines.length : lines.length - 1;
  const clean = s => s.replace(/\*\*|__/g, '').trim();
  let title = '', titleDone = false, para = null;
  const blocks = [], tldr = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!titleDone) {
      if (!line) continue;
      if (i >= complete) break;
      title = clean(line.replace(/^#+\s*/, '').replace(/^titolo\s*:\s*/i, ''));
      titleDone = true; continue;
    }
    if (!line) { para = null; continue; }
    if (!blocks.length) {
      if (/^(#+\s*)?(\*\*|__)?\s*in (breve|30 secondi)\s*:?\s*(\*\*|__)?\s*:?$/i.test(line)) { para = null; continue; }
      if (/^[-•*]\s+/.test(line)) { para = null; const x = clean(line.replace(/^[-•*]\s+/, '')); if (x) tldr.push(x); continue; }
    }
    if (/^#{1,6}(\s|$)/.test(line)) { para = null; blocks.push({ tag: 'h3', text: clean(line.replace(/^#+\s*/, '')) }); continue; }
    const x = clean(line);
    if (para) para.text += ' ' + x;
    else { para = { tag: 'p', text: x }; blocks.push(para); }
  }
  return { title, tldr, blocks };
}
function articleFromBlocks(title, blocks, tldr) {
  const sections = [];
  let cur = null;
  blocks.forEach(b => {
    if (b.tag === 'h3') { if (b.text) { cur = { heading: b.text, paragraphs: [] }; sections.push(cur); } }
    else if (b.text) { if (!cur) { cur = { heading: '', paragraphs: [] }; sections.push(cur); } cur.paragraphs.push(b.text); }
  });
  const a = { title, sections: sections.filter(s => s.paragraphs.length || s.heading) };
  const pts = (tldr || []).filter(Boolean).slice(0, 3);
  if (pts.length) a.tldr = pts;
  return a;
}
function openArticle(id) {
  const card = cardOf(id); if (!card) return;
  const same = art.id === id;
  if (!same) { abortStream(); stopSpeech(); }
  recordPref(card, 'article');
  logEvent(card, 'open');
  patchArt({ id, open: true, ...(same ? {} : { text: '', error: null, chat: [], chatBusy: false, status: card.fullArticle ? 'done' : 'idle' }) });
  loadFollows().catch(() => { });
  if (!card.fullArticle && !(art.status === 'streaming')) streamArticle(card);
}
function closeArticle() {
  patchArt({ open: false });
  abortStream();
  if (st.listening && st.listening === art.id) stopSpeech();
}
function abortStream() {
  if (D.ctrl) { try { D.ctrl.abort(); } catch { /* già chiuso */ } D.ctrl = null; }
  if (art.status === 'streaming') patchArt({ status: art.text.trim() ? 'error' : 'idle', error: null });
}
function retryArticle() { const c = cardOf(art.id); if (c && !c.fullArticle && art.status !== 'streaming') streamArticle(c); }
// Menu ⋮ dell'articolo: riscrive l'articolo da capo (il nuovo sostituisce quello in cache quando finisce)
function regenArticle() {
  const c = cardOf(art.id); if (!c || art.status === 'streaming') return;
  if (st.listening === c.id) stopSpeech();
  delete c.fullArticle;
  streamArticle(c);
}
// "Meno su «sottotema»" e "Non mostrarmi <fonte>" (stesse liste prefs del 👎 della vecchia app), a interruttore
const subLabel = id => { const c = cardOf(id); return c && c.subtopic ? String(c.subtopic).trim() : ''; };
function isLessSub(id) {
  const c = cardOf(id); if (!c || !c.subtopic) return false;
  const v = subVal(c).toLowerCase();
  return feedPrefs().lessSub.some(x => x.toLowerCase() === v);
}
function toggleLessSub(id) {
  const c = cardOf(id); if (!c || !c.subtopic) return null;
  const on = !isLessSub(id);
  changeSettings(on ? [{ list: 'lessSub', add: subVal(c) }, { list: 'moreSub', del: subVal(c) }] : [{ list: 'lessSub', del: subVal(c) }]);
  if (on) logEvent(c, 'less');
  return on;
}
function mainSource(id) {
  const c = cardOf(id); const s = c ? feedCardSources(c)[0] : null;
  if (!s) return null;
  const key = s.domain || String(s.name || '').trim().toLowerCase();
  return key ? { key, label: s.name || s.domain, url: s.url || safeUrl(c.url) } : null;
}
function isSourceBlocked(id) {
  const s = mainSource(id);
  return !!s && feedPrefs().blockedSources.some(x => x.toLowerCase() === s.key);
}
function toggleBlockSource(id) {
  const s = mainSource(id); if (!s) return null;
  const on = !isSourceBlocked(id);
  changeSettings([on ? { list: 'blockedSources', add: s.key } : { list: 'blockedSources', del: s.key }]);
  return on;
}
function articlePrompt(card) {
  const url = safeUrl(card.url);
  // notizie del cloud: l'articolo si basa sulla pagina vera (url_context), con la ricerca come riserva
  const srcBlock = url ? `\nArticolo originale: ${url}\n\nLeggi l'articolo originale a quell'indirizzo e basati soprattutto su quello; se non riesci ad aprirlo, cerca la notizia con Google Search. Non inventare fatti, numeri o citazioni.` : '';
  const level = topicOf(card.topicId).level === 'tecnico'
    ? 'Il lettore conosce la materia: usa i termini tecnici corretti e vai nel dettaglio.'
    : 'Il lettore è curioso ma non esperto: spiega in parole semplici i termini tecnici.';
  return `Scrivi in italiano un articolo di approfondimento (400-600 parole) a partire da questa notizia.\nTitolo: ${card.title}\nRiassunto: ${card.summary}\nFonte: ${card.source}\nArgomento: ${topicOf(card.topicId).label}${srcBlock}\n\nTono giornalistico, chiaro, senza retorica. ${level} Contestualizza, spiega le implicazioni e chiudi con cosa aspettarsi. Non inventare citazioni virgolettate attribuite a persone reali.\n\nFORMATO DI OUTPUT (testo semplice, niente JSON, niente grassetti):\n- Prima riga: solo il titolo dell'articolo.\n- Poi una riga vuota.\n- "In breve": esattamente 3 righe che iniziano con "- ", ognuna un punto essenziale in una frase (massimo 20 parole). Non scrivere l'etichetta "In breve".\n- Poi una riga vuota.\n- 3-4 sezioni: ogni sezione inizia con una riga "## Sottotitolo breve", seguita da 1-3 paragrafi (niente elenchi puntati nelle sezioni).\n- Separa ogni paragrafo e ogni sottotitolo con una riga vuota.`;
}
async function streamArticle(card) {
  const ctrl = new AbortController();
  D.ctrl = ctrl;
  patchArt({ status: 'streaming', text: '', error: null });
  const url = safeUrl(card.url);
  const thinking = thinkingConfig();
  // 400-600 parole ≈ 800-1100 token; con thinking attivo i token di ragionamento contano in maxOutputTokens
  const generationConfig = { temperature: 0.7, maxOutputTokens: thinking && thinking.thinkingBudget === 0 ? 3072 : 8192 };
  if (thinking) generationConfig.thinkingConfig = thinking;
  const body = { contents: [{ role: 'user', parts: [{ text: articlePrompt(card) }] }], generationConfig };
  if (url) body.tools = [{ url_context: {} }, { google_search: {} }];
  const mine = () => D.ctrl === ctrl && art.id === card.id;
  let seen = '';
  const onChunk = (d, all) => { seen = all; if (mine()) patchArt({ text: all }); };
  try {
    let full;
    try { full = await geminiStream(body, onChunk, { signal: ctrl.signal }); }
    catch (e) {
      // strumenti rifiutati dal modello (400 prima di qualsiasi testo): riprovo senza
      if (!(body.tools && e.code === 'http' && e.status === 400 && !seen) || !mine()) throw e;
      delete body.tools;
      full = await geminiStream(body, onChunk, { signal: ctrl.signal });
    }
    if (!mine()) return;
    const parsed = parseArticleText(full, true);
    const a = articleFromBlocks(parsed.title || card.title, parsed.blocks, parsed.tldr);
    if (!a.sections.some(s => s.paragraphs.length)) throw Object.assign(new Error('empty'), { code: 'empty' });
    D.ctrl = null;
    const done = { ...card, fullArticle: a };
    if (st.cards[card.id]) patch({ cards: { ...st.cards, [card.id]: done } });
    syncSaved(done);
    patchArt({ status: 'done', text: full });
    // cache nel cloud: la stessa notizia si riapre già scritta anche da un altro dispositivo
    if (card.db && cloudOn()) Promise.resolve(sb.from('feed_items').update({ article: a }).eq('id', card.id)).then(r => { if (r && r.error) console.warn('article cache', r.error.message); }, () => { });
  } catch (e) {
    if (e.code === 'abort' || !mine()) return;
    D.ctrl = null;
    patchArt({ status: 'error', error: discError(e) });
  }
}
// Chat sulla notizia (non in streaming): stesso proxy, url_context se la notizia ha un link
async function askArticle(text) {
  const card = cardOf(art.id);
  text = String(text || '').trim().slice(0, 600);
  if (!card || !text || art.chatBusy) return false;
  const id = card.id;
  recordPref(card, 'chat');
  logEvent(card, 'chat');
  const chat = art.chat.concat({ role: 'user', text });
  patchArt({ chat, chatBusy: true });
  const still = () => art.id === id;
  try {
    const a = card.fullArticle;
    const extra = a ? '\n\nArticolo esteso:\n' + (a.tldr ? a.tldr.map(x => '- ' + x).join('\n') + '\n\n' : '') + a.sections.map(s => s.heading + '\n' + s.paragraphs.join('\n')).join('\n\n') : '';
    const url = safeUrl(card.url);
    const system = `Sei l'assistente di DayFlow. Rispondi in italiano, in modo chiaro e conciso (massimo 120 parole), restando ancorato alla notizia seguente. Se non sai qualcosa, dillo. Non inventare citazioni di persone reali.\n\nNotizia: ${card.title}\nRiassunto: ${card.summary}\nFonte: ${card.source}${url ? `\nArticolo originale: ${url} (puoi leggerlo)` : ''}\nArgomento: ${topicOf(card.topicId).label}${extra}`;
    const body = { systemInstruction: { parts: [{ text: system }] }, contents: chat.map(m => ({ role: m.role, parts: [{ text: m.text }] })), generationConfig: { temperature: 0.7 } };
    let reply;
    if (url) {
      try { reply = await geminiRequest({ ...body, tools: [{ url_context: {} }] }); }
      catch (e) { if (!(e.code === 'http' && e.status === 400)) throw e; }
    }
    if (reply === undefined) reply = await geminiRequest(body);
    if (still()) patchArt({ chat: art.chat.concat({ role: 'model', text: reply }), chatBusy: false });
  } catch (e) {
    if (still()) patchArt({ chat: art.chat.concat({ role: 'model', text: '', error: discError(e) }), chatBusy: false });
  }
  return true;
}

// ── Ascolta: voce del dispositivo ──
const TTS_BAD = /(eddy|flo|grandma|grandpa|nonna|nonno|reed|rocko|sandy|shelley|albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox)/i;
const ttsSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';
function voiceScore(v) {
  let sc = 0;
  if (/^it[-_]it$/i.test(v.lang)) sc += 2;
  if (/premium/i.test(v.name) || /premium/i.test(v.voiceURI || '')) sc += 30;
  if (/enhanced|migliorat|siri|neural|natural|online/i.test(v.name) || /enhanced|siri/i.test(v.voiceURI || '')) sc += 20;
  if (/alice|federica|luca|emma|paola|elsa|diego|isabella|giorgio|cosimo/i.test(v.name)) sc += 5;
  if (TTS_BAD.test(v.name)) sc -= 50;
  return sc;
}
function bestVoice(all) {
  const list = (all || []).filter(v => /^it([-_]|$)/i.test(v.lang)).sort((a, b) => voiceScore(b) - voiceScore(a) || a.name.localeCompare(b.name));
  let pick = '';
  try { pick = localStorage.getItem(TTS_VOICE_LS) || ''; } catch { /* ignorato */ }
  return (pick && list.find(v => v.voiceURI === pick)) || list[0] || null;
}
// Parti da leggere di un articolo: sottotitoli e paragrafi, senza titolo né "In breve" (ricopiata da discover-tts.js)
const TTS_SUMMARY_HEAD = /^(in breve|in 30 secondi|in sintesi|riassunto|sommario|punti chiave|tl;?dr)\b/i;
function ttsArticleParts(a, card) {
  const norm = x => String(x || '').replace(/\s+/g, ' ').trim();
  const key = x => norm(x).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const skip = new Set([key(a.title), key(card && card.title), key(card && card.summary)].filter(Boolean));
  const body = [];
  (a.sections || []).forEach(s => {
    const head = norm(s.heading);
    const paras = (s.paragraphs || []).map(norm).filter(Boolean);
    if (!body.length && head && TTS_SUMMARY_HEAD.test(head)) return;
    if (head && !(body.length === 0 && skip.has(key(head)))) body.push(head);
    paras.forEach(p => { if (!body.length && (/^(\d+[.)]|[-•*])\s/.test(p) || skip.has(key(p)))) return; body.push(p); });
  });
  return body.length ? body : (a.tldr || []).map(norm).filter(Boolean);
}
function stopSpeech() {
  if (ttsSupported()) { try { speechSynthesis.cancel(); } catch { /* ignorato */ } }
  if (st.listening) patch({ listening: null });
}
// Dalla colonna azioni: titolo + riassunto; dall'articolo completo: l'articolo. Ritorna true se parte, false se si ferma.
function toggleListen(id) {
  if (st.listening === id) { stopSpeech(); return false; }
  if (!ttsSupported()) return null;
  const card = cardOf(id); if (!card) return null;
  stopSpeech();
  const parts = card.fullArticle && art.open && art.id === id ? ttsArticleParts(card.fullArticle, card) : [card.title, card.summary].filter(Boolean);
  if (!parts.length) return null;
  const voice = bestVoice(speechSynthesis.getVoices());
  const mark = {};
  patch({ listening: id });
  parts.forEach((txt, i) => {
    const u = new SpeechSynthesisUtterance(txt);
    u.lang = 'it-IT'; u.rate = TTS_RATE;
    if (voice) u.voice = voice;
    const end = () => { if (st.listening === id && !mark.done) { mark.done = true; patch({ listening: null }); } };
    if (i === parts.length - 1) u.onend = end;
    u.onerror = e => { if (e && (e.error === 'interrupted' || e.error === 'canceled')) return; end(); };
    speechSynthesis.speak(u);
  });
  return true;
}

export {
  disc, article, viewItems, cardOf, topicOf, cardAge, discoverShow, loadFeed, loadMore, selectTopic, nearEnd,
  addTopic, removeTopic, voteCard, likeByDoubleTap, dismissCard, postponeCard, toggleSaved, toggleFollow, isFollowed,
  trackView, endAllViews, flushEvents, stopSpeech, initEvents as initDiscoverEvents, logEvent,
  openArticle, closeArticle, retryArticle, regenArticle, subLabel, isLessSub, toggleLessSub, mainSource, isSourceBlocked, toggleBlockSource, askArticle, toggleListen, ttsSupported, feedCardSources,
  // interni esportati per i test
  rowToCard, normalizeTopic, parseArticleText, articleFromBlocks, applyFeedSettingsOps, createSSEParser, ttsArticleParts, bestVoice,
  discError, feedModel, thinkingConfig, userChanged, syncSettings, requestCloudMore, loadPool, eventsSince,
  // Impostazioni → Discover
  feedSettingsView, setArea, removePref, unfollowStory, resetTastes, saveProfile, regenProfile, listModels, setModel,
  poolStats, clearViewed, loadFollows, GEMINI_DEFAULT_MODEL, updateTopic, topicFromPhrase, AREAS,
  FEED_FIRST_N, EVQ_LS, VOTES_LS, SAVED_LS, TOPICS_LS, SET_LS, VIEWED_LS, PREFS_LS, MODEL_LS,
};
