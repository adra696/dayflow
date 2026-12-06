// Test di src/lib/discover-data.js: pool e ordinamento, eventi, voti, salvati, rimandate, articolo in streaming, chat,
// storie seguite, argomenti, preferenze (ops su profiles.feed_settings). In sequenza, con un Supabase finto in memoria
// (le tabelle feed_* e profiles sono finte qui, il resto è quello di setup.js) e un fetch finto per la Edge Function.
import { FAKE } from './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get } from 'svelte/store';
import { bootData, login, logout } from '../src/lib/data.js';
import * as D from '../src/lib/discover-data.js';
import { sb } from '../../js/state.js';

const UID = FAKE.USER.id;
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 1500) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return true; await wait(5); }
  return fn();
}
const hAgo = h => new Date(Date.now() - h * 3600000).toISOString();

// ── Supabase finto: feed_items, feed_events, feed_follows, profiles ──
const DB = { feed_items: [], feed_events: [], feed_follows: [], profiles: [{ id: UID, feed_settings: {}, feed_topics: null }] };
const origFrom = sb.from;
let failTable = null;
let seq = 1;
function query(table) {
  const st = { op: 'select', filters: [], single: false, payload: null, ret: false };
  const q = {
    select() { if (st.op !== 'select') st.ret = true; return q; },
    eq(k, v) { st.filters.push(r => r[k] === v); return q; },
    gte(k, v) { st.filters.push(r => r[k] >= v); return q; },
    lt(k, v) { st.filters.push(r => r[k] < v); return q; },
    order() { return q; }, limit() { return q; },
    insert(p) { st.op = 'insert'; st.payload = p; return q; },
    update(p) { st.op = 'update'; st.payload = p; return q; },
    upsert(p) { st.op = 'upsert'; st.payload = p; return q; },
    maybeSingle() { st.single = true; return run(); },
    single() { st.single = true; return run(); },
    then(res, rej) { return run().then(res, rej); },
  };
  async function run() {
    await wait(1);
    if (failTable === table) return { data: null, error: { message: 'boom ' + table, code: 'X' } };
    const rows = DB[table];
    if (st.op === 'insert') {
      const list = (Array.isArray(st.payload) ? st.payload : [st.payload]).map(r => ({ id: 'n' + seq++, created_at: new Date().toISOString(), active: true, until: new Date(Date.now() + 14 * 86400000).toISOString(), user_id: UID, ...JSON.parse(JSON.stringify(r)) }));
      rows.push(...list);
      return { data: st.single ? list[0] : st.ret ? list : null, error: null };
    }
    if (st.op === 'upsert') {
      const p = JSON.parse(JSON.stringify(st.payload));
      const i = rows.findIndex(r => r.id === p.id);
      if (i >= 0) rows[i] = { ...rows[i], ...p }; else rows.push(p);
      return { data: null, error: null };
    }
    const out = rows.filter(r => st.filters.every(f => f(r)));
    if (st.op === 'update') { out.forEach(r => Object.assign(r, JSON.parse(JSON.stringify(st.payload)))); return { data: null, error: null }; }
    return { data: st.single ? out[0] || null : out, error: null };
  }
  return q;
}
sb.from = table => (table in DB ? query(table) : origFrom.call(sb, table));

// ── fetch finto per la Edge Function ──
let calls = [];
let reply = null;
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  calls.push({ url, body, headers: init.headers });
  return reply(body);
};
const json = (status, b) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
const sse = (parts, finish = 'STOP', headers = {}) => {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(c) {
      parts.forEach((p, i) => c.enqueue(enc.encode('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: p }] }, ...(i === parts.length - 1 && finish ? { finishReason: finish } : {}) }] }) + '\r\n\r\n')));
      c.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream', ...headers } });
};
const defaultReply = body => {
  if (body.mode === 'more') return json(200, { ok: true, items: [] });
  return json(200, { candidates: [{ content: { parts: [{ text: 'Risposta di prova.' }] }, finishReason: 'STOP' }] });
};

const row = (id, topic, title, h, extra = {}) => ({
  id, user_id: UID, created_at: hAgo(h), topic_id: topic, subtopic: 'Sotto ' + id, tags: [], type: 'notizia', title, summary: 'Riassunto di ' + title,
  why: '', source: 'Fonte ' + id, url: 'https://www.example.com/' + id, sources: [], published_at: hAgo(h + 1), q_specificity: 4, q_novelty: 4, q_importance: 4, article: null, follow_id: null, ...extra,
});
const ARTICLE = 'Titolo dell\'articolo\n\n- Punto uno.\n- Punto due.\n- Punto tre.\n\n## Prima sezione\n\nPrimo paragrafo con dati.\n\nSecondo paragrafo.\n\n## Seconda\n\nUltimo paragrafo.';

// ───────────────────────── funzioni pure ─────────────────────────
test('rowToCard: campi, fonti sicure, data senza ora, articolo in cache', () => {
  const c = D.rowToCard({ ...row('a', 'tech', 'Titolo', 2, { url: 'javascript:x', sources: [{ title: 'x.it', url: 'https://x.it/a' }, { title: 'y.it', url: 'ftp://y' }, null], published_at: '2026-12-01T00:00:00Z', article: { title: 'T', sections: [] }, follow_id: 'f1' }) });
  assert.equal(c.url, '');
  assert.deepEqual(c.sources, [{ title: 'x.it', url: 'https://x.it/a' }, { title: 'y.it', url: '' }]);
  assert.equal(c.pubDay, '2026-12-01');
  assert.equal(c.followId, 'f1');
  assert.ok(c.fullArticle);
  assert.deepEqual(c.q, [4, 4, 4]);
});

test('cardAge: minuti, ore, giorni; data senza ora in giorni', () => {
  const now = Date.now();
  assert.deepEqual(D.cardAge({ createdAt: now - 5 * 60000 }, now), { n: -5, unit: 'minute' });
  assert.deepEqual(D.cardAge({ createdAt: now - 3 * 3600000 }, now), { n: -3, unit: 'hour' });
  assert.deepEqual(D.cardAge({ createdAt: now - 50 * 3600000 }, now), { n: -2, unit: 'day' });
});

test('parseArticleText / articleFromBlocks: titolo, "in breve", sezioni, riga incompleta in streaming', () => {
  const p = D.parseArticleText(ARTICLE, true);
  assert.equal(p.title, 'Titolo dell\'articolo');
  assert.equal(p.tldr.length, 3);
  assert.deepEqual(p.blocks.map(b => b.tag), ['h3', 'p', 'p', 'h3', 'p']);
  const a = D.articleFromBlocks(p.title, p.blocks, p.tldr);
  assert.equal(a.sections.length, 2);
  assert.deepEqual(a.sections[0].paragraphs, ['Primo paragrafo con dati.', 'Secondo paragrafo.']);
  assert.equal(a.tldr.length, 3);
  assert.equal(D.parseArticleText('Titolo senza fine', false).title, '');
});

test('applyFeedSettingsOps: add/del senza maiuscole, chiavi, lista a 100', () => {
  let s = D.applyFeedSettingsOps({ area: 'italia' }, [{ list: 'moreSub', add: 'tech:AI' }, { list: 'moreSub', add: 'TECH:ai' }, { k: 'profile', v: 'x' }]);
  assert.deepEqual(s.prefs.moreSub, ['TECH:ai']);
  assert.equal(s.area, 'italia'); assert.equal(s.profile, 'x');
  s = D.applyFeedSettingsOps(s, [{ list: 'moreSub', del: 'tech:ai' }]);
  assert.deepEqual(s.prefs.moreSub, []);
});

test('createSSEParser: chunk spezzati a metà riga; thinkingConfig; ttsArticleParts', () => {
  const got = [];
  const p = D.createSSEParser(d => got.push(d));
  p.push('data: {"a"'); p.push(':1}\r\n\r\ndata: x\n'); p.push('data: y\n\n'); p.end();
  assert.deepEqual(got, ['{"a":1}', 'x\ny']);
  assert.deepEqual(D.thinkingConfig('gemini-2.5-flash'), { thinkingBudget: 0 });
  assert.deepEqual(D.thinkingConfig('gemini-3-pro'), { thinkingLevel: 'low' });
  assert.equal(D.thinkingConfig('gemini-2.5-pro'), undefined);
  const parts = D.ttsArticleParts({ title: 'T', tldr: ['a'], sections: [{ heading: 'In breve', paragraphs: ['x'] }, { heading: 'Corpo', paragraphs: ['Uno.', 'Due.'] }] }, { title: 'C', summary: 'S' });
  assert.deepEqual(parts, ['Corpo', 'Uno.', 'Due.']);
  assert.equal(D.bestVoice([{ name: 'Eddy', lang: 'it-IT', voiceURI: 'e' }, { name: 'Alice', lang: 'it-IT', voiceURI: 'a' }, { name: 'Zed', lang: 'en-US', voiceURI: 'z' }]).name, 'Alice');
});

test('eventsSince: resetAt vuoto, non valido o futuro → tutti; valido → solo i successivi', () => {
  const ev = [{ id: 1, created_at: hAgo(48) }, { id: 2, created_at: hAgo(2) }];
  assert.equal(D.eventsSince(ev, '').length, 2);
  assert.equal(D.eventsSince(ev, 'boh').length, 2);
  assert.equal(D.eventsSince(ev, new Date(Date.now() + 86400000).toISOString()).length, 2);
  assert.deepEqual(D.eventsSince(ev, hAgo(24)).map(e => e.id), [2]);
});

// ───────────────────────── con l'utente loggato ─────────────────────────
test('prima dell\'accesso lo stato è "out" e niente parte', async () => {
  await bootData();
  assert.equal(get(D.disc).status, 'out');
  await D.loadFeed();
  assert.equal(get(D.disc).status, 'out');
  assert.equal(calls.length, 0);
});

test('feed: pool 72h, quasi-doppioni uniti in una card, "more" in background, salvati/voti locali letti', async () => {
  DB.feed_items = [
    row('a', 'tech', 'OpenAI presenta nuovo modello ragionamento aziende', 2, { sources: [{ title: 'ilsole24ore.com', url: 'https://www.ilsole24ore.com/a' }] }),
    row('b', 'tech', 'OpenAI presenta un nuovo modello di ragionamento per aziende', 3, { q_importance: 2, sources: [{ title: 'wired.it', url: 'https://www.wired.it/b' }] }),
    row('c', 'sport', 'Derby di Milano, vince l\'Inter in rimonta', 4),
    row('d', 'scienza', 'Hera II, confermata la data di lancio', 5),
    row('e', 'crypto', 'Le banche europee e le stablecoin', 6, { follow_id: 'f9' }),
    row('old', 'tech', 'Vecchia di quattro giorni', 96),
    row('altro', 'tech', 'Di un altro utente', 1, { user_id: 'altro' }),
  ];
  calls = []; reply = defaultReply;
  await login(FAKE.USER.email, FAKE.password);
  await D.loadFeed();
  const s = get(D.disc);
  assert.equal(s.status, 'ready');
  const ids = s.items.map(i => i.id);
  assert.ok(!ids.includes('old') && !ids.includes('altro'));
  assert.equal(ids.filter(i => i === 'a' || i === 'b').length, 1, 'uniti');
  assert.equal(ids.length, 4);
  const merged = s.cards[ids.find(i => i === 'a' || i === 'b')];
  assert.ok(feedSources(merged) >= 2);
  assert.equal(s.cards.e.followId, 'f9');
  assert.deepEqual(D.viewItems(s).map(i => i.id), ids);
  await until(() => calls.some(c => c.body.mode === 'more')); // prefetch: restano poche notizie nel pool
  assert.ok(calls.some(c => c.body.mode === 'more'));
  assert.equal(calls[0].headers.Authorization, 'Bearer fake');
});

function feedSources(c) { return D.feedCardSources(c).length; }

test('eventi: skip/view in coda dayflow_feed_evq, visti, invio a lotti con user_id', async () => {
  const id = get(D.disc).items[0].id;
  D.trackView(id, true); D.trackView(id, false); // subito = skip
  const q = JSON.parse(localStorage.getItem(D.EVQ_LS));
  assert.equal(q.length, 1);
  assert.equal(q[0].kind, 'skip'); assert.equal(q[0].item_id, id); assert.equal(q[0].uid, UID);
  assert.ok(JSON.parse(localStorage.getItem(D.VIEWED_LS))[id]);
  await D.flushEvents();
  assert.equal(DB.feed_events.length, 1);
  assert.equal(DB.feed_events[0].user_id, UID); assert.equal(DB.feed_events[0].uid, undefined);
  assert.equal(JSON.parse(localStorage.getItem(D.EVQ_LS)).length, 0);
});

test('voto 👍: evento up + more, voto in localStorage, moreSub sul profilo; stesso voto = unvote', async () => {
  const id = get(D.disc).items[1].id;
  const c = get(D.disc).cards[id];
  assert.equal(D.voteCard(id, 'up'), 'up');
  assert.equal(get(D.disc).votes[id], 'up');
  assert.equal(JSON.parse(localStorage.getItem(D.VOTES_LS))[id].v, 'up');
  const kinds = JSON.parse(localStorage.getItem(D.EVQ_LS)).map(e => e.kind);
  assert.deepEqual(kinds, ['up', 'more']);
  await until(() => (DB.profiles[0].feed_settings.prefs?.moreSub || []).length);
  assert.deepEqual(DB.profiles[0].feed_settings.prefs.moreSub, [`${c.topicId}:${c.subtopic}`]);
  // doppio tocco: mai toglie il voto
  D.likeByDoubleTap(id);
  assert.equal(get(D.disc).votes[id], 'up');
  assert.equal(D.voteCard(id, 'up'), '');
  assert.equal(get(D.disc).votes[id], undefined);
  assert.equal(JSON.parse(localStorage.getItem(D.EVQ_LS)).pop().kind, 'unvote');
  await until(() => !(DB.profiles[0].feed_settings.prefs?.moreSub || []).length);
  assert.deepEqual(DB.profiles[0].feed_settings.prefs.moreSub, []);
});

test('"Meno": la card esce con le sue copie, down + lessSub, Annulla la rimette', async () => {
  const items0 = get(D.disc).items.map(i => i.key);
  const id = items0[0];
  const c = get(D.disc).cards[id];
  const undo = D.dismissCard(id);
  assert.equal(typeof undo, 'function');
  assert.ok(!get(D.disc).items.some(i => i.id === id));
  assert.equal(get(D.disc).votes[id], 'down');
  assert.ok(JSON.parse(localStorage.getItem(D.EVQ_LS)).some(e => e.kind === 'down' && e.item_id === id));
  await until(() => (DB.profiles[0].feed_settings.prefs?.lessSub || []).includes(`${c.topicId}:${c.subtopic}`));
  assert.ok(DB.profiles[0].feed_settings.prefs.lessSub.includes(`${c.topicId}:${c.subtopic}`));
  undo();
  assert.deepEqual(get(D.disc).items.map(i => i.key), items0);
  assert.equal(get(D.disc).votes[id], undefined);
  await until(() => !(DB.profiles[0].feed_settings.prefs?.lessSub || []).length);
  assert.deepEqual(DB.profiles[0].feed_settings.prefs.lessSub, []);
});

test('"Dopo": copia "Rimandata" 3 schede avanti, di nuovo = sparisce; una copia non si rimanda', () => {
  const ids = get(D.disc).items.map(i => i.id);
  assert.equal(D.postponeCard(ids[0]), 'added');
  let items = get(D.disc).items;
  assert.equal(items.length, ids.length + 1);
  assert.deepEqual(items.map(i => i.id), [ids[0], ids[1], ids[2], ids[0], ids[3]].slice(0, items.length));
  assert.equal(items[3].copy, true);
  assert.equal(items[3].key, ids[0] + '~dopo');
  assert.deepEqual(get(D.disc).later, [ids[0]]);
  assert.equal(D.postponeCard(ids[0], true), 'queued');
  assert.equal(D.postponeCard(ids[0]), 'removed');
  items = get(D.disc).items;
  assert.equal(items.length, ids.length);
  assert.deepEqual(get(D.disc).later, []);
});

test('salvati: dayflow_feed_saved (card intere), eventi save/unsave, chip "saved" dal più recente', () => {
  const [a, b] = get(D.disc).items.map(i => i.id);
  assert.equal(D.toggleSaved(a), true);
  assert.equal(D.toggleSaved(b), true);
  const list = JSON.parse(localStorage.getItem(D.SAVED_LS));
  assert.deepEqual(list.map(c => c.id), [a, b]);
  assert.ok(list[0].title && list[0].db);
  D.selectTopic('saved');
  assert.deepEqual(D.viewItems().map(i => i.id), [b, a]);
  assert.equal(D.toggleSaved(a), false);
  assert.deepEqual(D.viewItems().map(i => i.id), [b]);
  D.selectTopic('all');
  assert.deepEqual(JSON.parse(localStorage.getItem(D.EVQ_LS)).slice(-3).map(e => e.kind), ['save', 'save', 'unsave']);
});

test('articolo: streaming dal proxy, salvato in feed_items.article e riaperto dalla cache senza rete', async () => {
  const id = get(D.disc).items.find(i => get(D.disc).cards[i.id].topicId === 'sport').id;
  calls = [];
  reply = body => (body.stream
    ? sse(ARTICLE.match(/[\s\S]{1,25}/g), 'STOP', { 'x-dayflow-model': 'gemini-2.5-flash' })
    : defaultReply(body));
  D.openArticle(id);
  assert.equal(get(D.article).open, true);
  assert.equal(get(D.article).status, 'streaming');
  await until(() => get(D.article).status === 'done');
  assert.equal(get(D.article).status, 'done');
  const call = calls.find(c => c.body.mode === 'proxy');
  assert.equal(call.body.stream, true);
  assert.equal(call.body.model, 'gemini-2.5-flash');
  assert.match(call.body.request.contents[0].parts[0].text, /Leggi l'articolo originale a quell'indirizzo/);
  assert.deepEqual(call.body.request.tools, [{ url_context: {} }, { google_search: {} }]);
  assert.equal(call.body.request.generationConfig.thinkingConfig.thinkingBudget, 0);
  const card = get(D.disc).cards[id];
  assert.equal(card.fullArticle.sections.length, 2);
  assert.equal(card.fullArticle.tldr.length, 3);
  await until(() => DB.feed_items.find(r => r.id === id).article);
  assert.equal(DB.feed_items.find(r => r.id === id).article.sections.length, 2);
  assert.ok(JSON.parse(localStorage.getItem(D.PREFS_LS)).some(p => p.t === card.title && p.kind === 'article'));
  assert.ok(JSON.parse(localStorage.getItem(D.EVQ_LS)).some(e => e.kind === 'open' && e.item_id === id));
  D.closeArticle();
  assert.equal(get(D.article).open, false);
  calls = [];
  D.openArticle(id);
  assert.equal(get(D.article).status, 'done');
  assert.equal(calls.length, 0);
  D.closeArticle();
});

test('articolo: errore a metà → status error con il testo parziale; riprova; modello sostituito adottato', async () => {
  const id = get(D.disc).items.find(i => get(D.disc).cards[i.id].topicId === 'scienza').id;
  reply = body => (body.stream ? sse(['Titolo\n\n- uno\n- due\n- tre\n\n## Sezione\n\nTesto tagliato'], 'MAX_TOKENS') : defaultReply(body));
  D.openArticle(id);
  await until(() => get(D.article).status === 'error');
  assert.equal(get(D.article).status, 'error');
  assert.equal(get(D.article).error.key, 'discover.err.truncated');
  assert.match(get(D.article).text, /Testo tagliato/);
  assert.ok(!get(D.disc).cards[id].fullArticle);
  reply = body => (body.stream ? sse(ARTICLE.match(/[\s\S]{1,40}/g), 'STOP', { 'x-dayflow-model': 'gemini-3-flash' }) : defaultReply(body));
  D.retryArticle();
  await until(() => get(D.article).status === 'done');
  assert.equal(get(D.article).status, 'done');
  assert.equal(localStorage.getItem(D.MODEL_LS), 'gemini-3-flash');
  D.closeArticle();
});

test('articolo: errore HTTP 429 e rete assente → chiavi d\'errore', async () => {
  const id = get(D.disc).items.find(i => !get(D.disc).cards[i.id].fullArticle).id;
  reply = () => json(429, { error: { message: 'quota' } });
  D.openArticle(id);
  await until(() => get(D.article).status === 'error');
  assert.equal(get(D.article).error.key, 'discover.err.quota');
  D.closeArticle();
  assert.equal(D.discError({ code: 'http', status: 400, detail: 'dayflow-rate' }).key, 'discover.err.rate');
  assert.equal(D.discError({ code: 'http', status: 429, detail: 'dayflow-cap' }).key, 'discover.err.cap');
  assert.equal(D.discError({ code: 'network' }).key, 'discover.err.network');
});

test('chat sulla notizia: proxy non in streaming con url_context, risposta in coda; errore resta nella chat', async () => {
  const id = get(D.disc).items.find(i => get(D.disc).cards[i.id].fullArticle).id;
  D.openArticle(id);
  calls = []; reply = defaultReply;
  assert.equal(await D.askArticle('Perché è importante?'), true);
  const call = calls.find(c => c.body.mode === 'proxy');
  assert.equal(call.body.stream, false);
  assert.deepEqual(call.body.request.tools, [{ url_context: {} }]);
  assert.equal(call.body.request.contents.at(-1).role, 'user');
  assert.match(call.body.request.systemInstruction.parts[0].text, /Articolo esteso/);
  assert.deepEqual(get(D.article).chat.map(m => [m.role, m.text]), [['user', 'Perché è importante?'], ['model', 'Risposta di prova.']]);
  reply = () => json(500, { error: 'x' });
  await D.askArticle('E poi?');
  const last = get(D.article).chat.at(-1);
  assert.equal(last.role, 'model'); assert.equal(last.error.key, 'discover.err.server');
  assert.equal(get(D.article).chatBusy, false);
  D.closeArticle();
});

test('segui la storia: insert in feed_follows, di nuovo = active false', async () => {
  const id = get(D.disc).items[0].id;
  assert.equal(await D.toggleFollow(id), 'on');
  assert.equal(DB.feed_follows.length, 1);
  assert.equal(DB.feed_follows[0].item_id, id);
  assert.equal(D.isFollowed(id), true);
  assert.equal(await D.toggleFollow(id), 'off');
  assert.equal(DB.feed_follows[0].active, false);
  assert.equal(D.isFollowed(id), false);
});

test('argomenti: aggiungi/togli → dayflow_feed_topics + profiles.feed_topics, "more" per il nuovo, almeno uno resta', async () => {
  calls = []; reply = defaultReply;
  const r = D.addTopic('Auto elettriche', '🚗');
  assert.equal(r.ok, true);
  assert.equal(get(D.disc).topics.at(-1).label, 'Auto elettriche');
  assert.ok(JSON.parse(localStorage.getItem(D.TOPICS_LS)).some(x => x.id === r.id));
  await until(() => DB.profiles[0].feed_topics);
  assert.ok(DB.profiles[0].feed_topics.some(x => x.id === r.id));
  assert.equal(DB.profiles[0].id, UID);
  await until(() => calls.some(c => c.body.mode === 'more' && c.body.topicId === r.id));
  assert.ok(calls.some(c => c.body.mode === 'more' && c.body.topicId === r.id));
  assert.deepEqual(D.addTopic('  ', ''), { ok: false, error: 'empty' });
  D.selectTopic(r.id);
  assert.equal(get(D.disc).topic, r.id);
  assert.equal(D.removeTopic(r.id), true);
  assert.equal(get(D.disc).topic, 'all');
  for (const tp of get(D.disc).topics.slice(1)) D.removeTopic(tp.id);
  assert.equal(get(D.disc).topics.length, 1);
  assert.equal(D.removeTopic(get(D.disc).topics[0].id), false);
  for (let i = 0; i < 12; i++) D.addTopic('T' + i, '');
  assert.equal(get(D.disc).topics.length, 10);
  assert.equal(D.addTopic('Ancora', '').error, 'max');
});

test('pool quasi vuoto: chiede "more" prima di scegliere; vuoto → stato empty; errore del pool → error con Riprova', async () => {
  localStorage.removeItem(D.VIEWED_LS); localStorage.removeItem(D.TOPICS_LS);
  D.userChanged(null); D.userChanged(UID); // stato nuovo, pool nuovo, argomenti di default
  DB.feed_items = [row('solo', 'tech', 'Una sola notizia', 2)];
  calls = [];
  reply = body => (body.mode === 'more'
    ? json(200, { ok: true, items: [row('nuova1', 'tech', 'Prima notizia dal server', 1), row('nuova2', 'sport', 'Seconda dal server', 1)] })
    : defaultReply(body));
  await D.loadFeed();
  assert.ok(calls.some(c => c.body.mode === 'more'));
  assert.deepEqual(get(D.disc).items.map(i => i.id).sort(), ['nuova1', 'nuova2', 'solo']);
  // niente di nuovo
  D.userChanged(null); D.userChanged(UID);
  DB.feed_items = []; reply = defaultReply;
  await D.loadFeed();
  assert.equal(get(D.disc).status, 'empty');
  // cloud giù
  D.userChanged(null); D.userChanged(UID);
  failTable = 'feed_items';
  await D.loadFeed();
  assert.equal(get(D.disc).status, 'error');
  assert.equal(get(D.disc).error.key, 'discover.err.pool');
  failTable = null;
  DB.feed_items = [row('x1', 'tech', 'Torna il cloud', 1), row('x2', 'sport', 'Altra del cloud', 1), row('x3', 'scienza', 'Terza del cloud', 1), row('x4', 'crypto', 'Quarta del cloud', 1)];
  await D.loadFeed();
  assert.equal(get(D.disc).status, 'ready');
});

test('niente di nuovo o generazione fallita: ripropone notizie già viste e dei giorni scorsi, mai quelle scartate', async () => {
  localStorage.removeItem(D.VIEWED_LS); localStorage.removeItem(D.TOPICS_LS); localStorage.removeItem(D.VOTES_LS);
  D.userChanged(null); D.userChanged(UID);
  DB.feed_events = [{ id: 'e1', user_id: UID, created_at: hAgo(5), item_id: 'scartata', topic_id: 'tech', kind: 'down' }];
  DB.feed_items = [row('vista', 'tech', 'Già letta ieri', 20), row('scartata', 'tech', 'Non mi interessa', 20), row('vecchia', 'sport', 'Di cinque giorni fa', 120), row('troppo', 'sport', 'Di un mese fa', 24 * 30)];
  localStorage.setItem(D.VIEWED_LS, JSON.stringify({ vista: Date.now() }));
  calls = [];
  reply = body => (body.mode === 'more' ? json(429, { error: 'dayflow-rate' }) : defaultReply(body));
  await D.loadFeed();
  const s = get(D.disc);
  assert.equal(s.status, 'ready');
  assert.ok(calls.some(c => c.body.mode === 'more'));
  assert.deepEqual(s.items.map(i => i.id).sort(), ['vecchia', 'vista']);
  assert.equal(s.cards.vista.old, 'seen');
  assert.equal(s.cards.vecchia.old, 'older');
  // esaurite anche le vecchie: nessuna card in più, nessun errore
  assert.equal(await D.loadMore(), 0);
  // senza nulla da riproporre l'errore della generazione resta visibile
  D.userChanged(null); D.userChanged(UID);
  DB.feed_items = []; DB.feed_events = [];
  await D.loadFeed();
  assert.equal(get(D.disc).status, 'error');
  reply = defaultReply;
  DB.feed_items = [row('y1', 'tech', 'Di nuovo nuove', 1), row('y2', 'sport', 'Ancora nuove', 1), row('y3', 'scienza', 'Terza nuova', 1), row('y4', 'crypto', 'Quarta nuova', 1)];
  await D.loadFeed();
  assert.equal(get(D.disc).status, 'ready');
});

test('impostazioni: zona valida salvata, sconosciuta rifiutata; vista con default misto', async () => {
  DB.profiles[0].feed_settings = {};
  await D.syncSettings();
  assert.equal(D.feedSettingsView().area, 'misto');
  assert.equal(D.setArea('europa'), true);
  assert.equal(D.feedSettingsView().area, 'europa');
  assert.equal(D.setArea('marte'), false);
  await until(() => DB.profiles[0].feed_settings.area === 'europa');
  assert.equal(DB.profiles[0].feed_settings.area, 'europa');
});

test('impostazioni: profilo scritto a mano, vuoto torna automatico, lungo tagliato a 1500', async () => {
  D.saveProfile('  Mi piace lo spazio  ');
  let v = D.feedSettingsView();
  assert.equal(v.profile, 'Mi piace lo spazio'); assert.equal(v.profileManual, true);
  D.saveProfile('x'.repeat(2000));
  assert.equal(D.feedSettingsView().profile.length, 1500);
  D.saveProfile('');
  v = D.feedSettingsView();
  assert.equal(v.profile, ''); assert.equal(v.profileManual, false);
  await D.syncSettings();
});

test('impostazioni: Rigenera → profilo locale aggiornato; 422 → pochi segnali con il numero', async () => {
  reply = body => body.mode === 'profile' ? json(200, { profile: 'Spazio e IA.', profileAt: '2026-12-06T10:00:00.000Z' }) : defaultReply(body);
  let r = await D.regenProfile();
  assert.equal(r.ok, true);
  assert.equal(D.feedSettingsView().profile, 'Spazio e IA.');
  assert.equal(D.feedSettingsView().profileManual, false);
  reply = body => body.mode === 'profile' ? json(422, { error: 'dayflow-few-signals', signals: 2 }) : defaultReply(body);
  r = await D.regenProfile();
  assert.equal(r.ok, false);
  assert.equal(r.error.key, 'discover.set.fewSignals');
  assert.equal(r.error.params.signals, 2);
  reply = defaultReply;
});

test('impostazioni: cloud che non risponde → Rigenera ed elenco modelli finiscono con un errore (niente attesa infinita)', async () => {
  reply = body => (body.mode === 'profile' || body.mode === 'models' ? new Promise(() => { }) : defaultReply(body));
  const r = await D.regenProfile({ timeoutMs: 30 });
  assert.equal(r.ok, false);
  assert.equal(r.error.key, 'discover.err.network');
  const m = await D.listModels({ timeoutMs: 30 });
  assert.equal(m.ok, false);
  assert.equal(m.error.key, 'discover.err.network');
  reply = defaultReply;
});

test('impostazioni: Ricomincia da zero svuota profilo, più/meno, voti e interessi; restano fonti bloccate', async () => {
  D.saveProfile('vecchio profilo');
  await D.syncSettings();
  DB.profiles[0].feed_settings = { ...DB.profiles[0].feed_settings, prefs: { moreSub: ['tech:ia'], lessSub: ['sport:calcio'], blockedSources: ['ilgiornale.it'] } };
  await D.syncSettings();
  localStorage.setItem(D.VOTES_LS, JSON.stringify({ x: { v: 'up', at: Date.now() } }));
  localStorage.setItem(D.PREFS_LS, JSON.stringify([{ id: 'x' }]));
  D.resetTastes();
  const v = D.feedSettingsView();
  assert.equal(v.profile, ''); assert.equal(v.profileManual, false);
  assert.deepEqual(v.prefs.moreSub, []); assert.deepEqual(v.prefs.lessSub, []);
  assert.deepEqual(v.prefs.blockedSources, ['ilgiornale.it']);
  assert.ok(!isNaN(Date.parse(v.resetAt)));
  assert.equal(localStorage.getItem(D.VOTES_LS), null);
  assert.equal(localStorage.getItem(D.PREFS_LS), null);
  assert.deepEqual(get(D.disc).votes, {});
  await until(() => DB.profiles[0].feed_settings.resetAt);
  assert.deepEqual(DB.profiles[0].feed_settings.prefs.moreSub, []);
  D.removePref('blockedSources', 'ilgiornale.it');
  assert.deepEqual(D.feedSettingsView().prefs.blockedSources, []);
  await D.syncSettings();
});

test('impostazioni: smetti di seguire per id; errore → err e la storia resta', async () => {
  DB.feed_follows = [{ id: 'fA', user_id: UID, item_id: 'zz', topic_id: 'tech', title: 'Storia A', created_at: hAgo(1), until: new Date(Date.now() + 86400000).toISOString(), updates: 0, active: true, checked_at: null }];
  await D.loadFollows(true);
  assert.equal(get(D.disc).follows.length, 1);
  failTable = 'feed_follows';
  assert.equal(await D.unfollowStory('fA'), 'err');
  failTable = null;
  assert.equal(get(D.disc).follows.length, 1);
  assert.equal(await D.unfollowStory('fA'), 'ok');
  assert.equal(get(D.disc).follows.length, 0);
  assert.equal(DB.feed_follows[0].active, false);
});

test('impostazioni: modelli dal cloud (solo gemini che generano), modello valido salvato', async () => {
  reply = body => body.mode === 'models' ? json(200, { models: [
    { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/text-embedding-004', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/gemini-3-pro', displayName: 'Gemini 3 Pro', supportedGenerationMethods: ['generateContent'] },
  ] }) : defaultReply(body);
  const r = await D.listModels();
  assert.equal(r.ok, true);
  assert.deepEqual(r.models.map(m => m.id), ['gemini-2.5-flash', 'gemini-3-pro']);
  assert.equal(D.setModel('gemini-3-pro'), true);
  assert.equal(localStorage.getItem(D.MODEL_LS), 'gemini-3-pro');
  assert.equal(D.setModel('nome strano!'), false);
  localStorage.removeItem(D.MODEL_LS);
  reply = defaultReply;
  const st = D.poolStats();
  assert.equal(typeof st.pool, 'number'); assert.equal(typeof st.left, 'number'); assert.equal(typeof st.queued, 'number');
  D.clearViewed();
  assert.equal(localStorage.getItem(D.VIEWED_LS), null);
});

test('argomenti avanzati: updateTopic normalizza e salva; id sconosciuto → false', async () => {
  const id = get(D.disc).topics[0].id;
  assert.equal(D.updateTopic(id, { focus: '  chip   e IA ', area: 'europa', level: 'tecnico', exclude: 'gossip' }), true);
  const tp = get(D.disc).topics.find(x => x.id === id);
  assert.equal(tp.focus, 'chip e IA'); assert.equal(tp.area, 'europa'); assert.equal(tp.level, 'tecnico'); assert.equal(tp.exclude, 'gossip');
  assert.equal(JSON.parse(localStorage.getItem(D.TOPICS_LS)).find(x => x.id === id).focus, 'chip e IA');
  assert.equal(D.updateTopic(id, { area: 'marte' }), true);
  assert.equal(get(D.disc).topics.find(x => x.id === id).area, null);
  assert.equal(D.updateTopic('nessuno', { focus: 'x' }), false);
});

test('argomenti avanzati: crea da una frase → bozza dal JSON di Gemini; frase vuota rifiutata', async () => {
  assert.equal((await D.topicFromPhrase('  ')).error.key, 'discover.set.phraseEmpty');
  reply = body => body.mode === 'proxy'
    ? json(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ label: 'Auto elettriche', emoji: '🔋', focus: 'Mercato europeo', exclude: 'gossip', level: 'tecnico' }) }] }, finishReason: 'STOP' }] })
    : defaultReply(body);
  const r = await D.topicFromPhrase('novità sulle auto elettriche in Europa, niente gossip');
  assert.equal(r.ok, true);
  assert.equal(r.draft.label, 'Auto elettriche'); assert.equal(r.draft.level, 'tecnico'); assert.equal(r.draft.focus, 'Mercato europeo');
  const last = calls[calls.length - 1].body.request;
  assert.equal(last.generationConfig.responseMimeType, 'application/json');
  const n = get(D.disc).topics.length;
  const add = D.addTopic(r.draft.label, r.draft.emoji, { focus: r.draft.focus, exclude: r.draft.exclude, level: r.draft.level });
  assert.equal(add.ok, true);
  assert.equal(get(D.disc).topics.length, n + 1);
  assert.equal(get(D.disc).topics.find(x => x.id === add.id).focus, 'Mercato europeo');
  D.removeTopic(add.id);
  reply = defaultReply;
});

test('uscita: stato azzerato (out), articolo chiuso', async () => {
  D.openArticle(get(D.disc).items[0].id);
  await logout();
  assert.equal(get(D.disc).status, 'out');
  assert.equal(get(D.disc).items.length, 0);
  assert.equal(get(D.article).open, false);
});
