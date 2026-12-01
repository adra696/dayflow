import { showToast, plural } from './utils.js';
import { WK, esc, wkUuid, wkPref, wkPutPlan, wkDeletePlan, wkAcceptProposal, wkProposals, wkActivePlans } from './allenamenti-sync.js';
import { PLAN_LIMITS, normalizePlan, validatePlan, supersetMarks, formatLastTime, fmtKg } from './allenamenti-data.js';

// ── ALLENAMENTI · segmento "Schede" ───────────────────────
// Elenco (proposte del Coach, attive, archiviate comprimibili) ed editor inline (stessa schermata, niente
// modale: la bozza resta in memoria anche uscendo dalla schermata). Non importa allenamenti.js: il
// ridisegno e la conferma arrivano come parametri (ctx = { render, confirm }) da chi gestisce i click.
// Ogni testo che viene dal database (soprattutto le proposte del Coach) passa da esc().
const DAY_SHORT = ['L', 'M', 'M', 'G', 'V', 'S', 'D'];
const DAY_LONG = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];
const ED = { draft: null, errors: [], archOpen: false };

function isEditing() { return !!ED.draft; }
const byCreated = (a, b) => String(a.created_at || '').localeCompare(String(b.created_at || ''));
const nSerie = p => p.esercizi.reduce((n, e) => n + (Array.isArray(e.serie) ? e.serie.length : 0), 0);

function daysHTML(giorni) {
  const set = new Set(giorni || []);
  return `<span class="wk-days-mini" aria-label="${esc(giorniLabel(giorni))}">${DAY_SHORT.map((d, i) =>
    `<span class="day-mini${set.has(i + 1) ? ' on' : ''}" aria-hidden="true">${d}</span>`).join('')}</span>`;
}
function giorniLabel(giorni) {
  const g = (giorni || []).filter(x => x >= 1 && x <= 7);
  return g.length ? 'Giorni: ' + g.map(x => DAY_LONG[x - 1]).join(', ') : 'Nessun giorno';
}

// ── Elenco ──
function schedeHTML() {
  if (ED.draft) return editorHTML();
  const props = wkProposals().sort(byCreated);
  const active = wkActivePlans().sort(byCreated);
  const arch = WK.plans.filter(p => p.stato === 'archiviata').sort(byCreated).reverse();
  let h = `<div class="wk-pad"><button class="btn-sec wk-wide" type="button" data-wk="pl-new">+ Nuova scheda</button></div>`;
  if (props.length) {
    h += `<div class="section-head"><span class="section-label">Proposte del Coach · ${props.length}</span></div>`;
    h += props.map(p => `
      <div class="wk-card wk-plan prop">
        <div class="wk-plan-top"><span class="wk-plan-name">${esc(p.nome)}</span>${daysHTML(p.giorni)}</div>
        <div class="wk-plan-meta">${p.fonte === 'coach' ? 'Dal Coach · ' : ''}${plural(p.esercizi.length, 'esercizio', 'esercizi')} · ${plural(nSerie(p), 'serie', 'serie')}</div>
        ${p.nota_coach ? `<div class="wk-coach-note">${esc(p.nota_coach)}</div>` : ''}
        <ul class="wk-plan-ex">${p.esercizi.map(e => `<li><span class="wk-plan-exn">${esc(e.nome)}</span><span class="wk-plan-exs">${esc(formatLastTime(e.serie))}</span></li>`).join('')}</ul>
        <div class="form-btns"><button class="btn-sec" type="button" data-wk="pl-discard" data-id="${esc(p.id)}">Scarta</button><button class="btn-pri" type="button" data-wk="pl-accept" data-id="${esc(p.id)}">Accetta</button></div>
      </div>`).join('');
  }
  h += `<div class="section-head"><span class="section-label">Attive</span></div>`;
  h += active.length ? active.map(p => planCardHTML(p, 'attiva')).join('')
    : `<p class="wk-empty">Nessuna scheda attiva. Creane una con «Nuova scheda»: scegli i giorni e la ritrovi ogni settimana in Oggi.</p>`;
  if (arch.length) {
    h += `<button class="wk-collapse" type="button" data-wk="pl-arch" aria-expanded="${ED.archOpen}"><span class="section-label">Archiviate · ${arch.length}</span><span class="wk-chev" aria-hidden="true">${ED.archOpen ? '▾' : '▸'}</span></button>`;
    if (ED.archOpen) h += arch.map(p => planCardHTML(p, 'archiviata')).join('');
  }
  return h;
}
function planCardHTML(p, kind) {
  const btns = kind === 'attiva'
    ? `<button class="btn-sec" type="button" data-wk="pl-archive" data-id="${esc(p.id)}">Archivia</button><button class="btn-sec" type="button" data-wk="pl-edit" data-id="${esc(p.id)}">Modifica</button>`
    : `<button class="btn-del" type="button" data-wk="pl-delete" data-id="${esc(p.id)}">Elimina</button><button class="btn-sec" type="button" data-wk="pl-edit" data-id="${esc(p.id)}">Modifica</button><button class="btn-sec" type="button" data-wk="pl-restore" data-id="${esc(p.id)}">Riattiva</button>`;
  return `<div class="wk-card wk-plan${kind === 'archiviata' ? ' arch' : ''}">
      <div class="wk-plan-top"><span class="wk-plan-name">${esc(p.nome)}</span>${daysHTML(p.giorni)}</div>
      <div class="wk-plan-meta">${plural(p.esercizi.length, 'esercizio', 'esercizi')} · ${plural(nSerie(p), 'serie', 'serie')}${p.fonte === 'coach' ? ' · dal Coach' : ''}</div>
      <div class="form-btns">${btns}</div>
    </div>`;
}

// ── Editor ──
// Bozza: i numeri restano testo finché non si salva ("62,5", campi vuoti), validatePlan li controlla.
function draftFromPlan(p) {
  return {
    id: p.id, isNew: false, nome: p.nome, giorni: [...p.giorni], stato: p.stato, fonte: p.fonte, nota_coach: p.nota_coach, created_at: p.created_at,
    esercizi: p.esercizi.map(e => ({
      id: e.id, nome: e.nome, gruppo: e.gruppo, recupero: String(e.recupero ?? ''), nota: e.nota || '',
      serie: e.serie.map(s => ({ reps: String(s.reps ?? ''), kg: s.kg ? fmtKg(s.kg) : '' }))
    }))
  };
}
function newExercise(d) {
  const used = new Set(d.esercizi.map(e => e.id));
  let k = 1; while (used.has('e' + k)) k++;
  return { id: 'e' + k, nome: '', gruppo: null, recupero: String(wkPref('restDefault')), nota: '', serie: [{ reps: '', kg: '' }] };
}
function openEditor(id) {
  const p = id ? WK.plans.find(x => x.id === id) : null;
  if (p) ED.draft = draftFromPlan(p);
  else {
    ED.draft = { id: wkUuid(), isNew: true, nome: '', giorni: [], stato: 'attiva', fonte: 'app', nota_coach: null, created_at: null, esercizi: [] };
    ED.draft.esercizi.push(newExercise(ED.draft));
  }
  ED.errors = [];
}
// Giorni scelti già usati da un'altra scheda attiva: [{ g, plan }]
function dayConflicts(d) {
  if (d.stato !== 'attiva') return [];
  const out = [];
  for (const g of d.giorni) {
    const other = wkActivePlans().find(p => p.id !== d.id && p.giorni.includes(g));
    if (other) out.push({ g, plan: other });
  }
  return out;
}
function editorHTML() {
  const d = ED.draft;
  const marks = supersetMarks(d.esercizi);
  const conf = dayConflicts(d);
  const L = PLAN_LIMITS;
  let h = `<div class="wk-ed">
    <div class="wk-ed-head"><button class="wk-back" type="button" data-wk="pl-cancel">‹ Schede</button><span class="wk-ed-title">${d.isNew ? 'Nuova scheda' : 'Modifica scheda'}</span></div>
    <label class="form-label" for="wk-ed-nome">Nome</label>
    <input class="form-input" id="wk-ed-nome" type="text" maxlength="${L.nome}" data-ed="nome" value="${esc(d.nome)}" placeholder="Es. Petto e tricipiti" autocomplete="off">
    <div class="form-label wk-ed-lbl" id="wk-ed-days-lbl">Giorni</div>
    <div class="wk-days" role="group" aria-labelledby="wk-ed-days-lbl">${DAY_SHORT.map((x, i) =>
      `<button type="button" class="wk-day${d.giorni.includes(i + 1) ? ' on' : ''}" data-wk="pl-day" data-g="${i + 1}" aria-pressed="${d.giorni.includes(i + 1)}" aria-label="${DAY_LONG[i]}">${x}</button>`).join('')}</div>
    ${conf.length ? `<div class="wk-warn">${conf.map(c => `${esc(DAY_LONG[c.g - 1][0].toUpperCase() + DAY_LONG[c.g - 1].slice(1))} è già nella scheda «${esc(c.plan.nome)}»`).join('<br>')}.<br>Salvando, ${conf.length > 1 ? 'questi giorni passano' : 'il giorno passa'} a questa scheda.</div>` : ''}
    <div class="form-label wk-ed-lbl">Esercizi</div>`;
  h += d.esercizi.map((e, i) => {
    const m = marks[i];
    const joined = m === 'centro' || m === 'fine';
    return `<div class="wk-ed-ex${m ? ' ss ss-' + m : ''}">
      ${m === 'inizio' ? '<div class="wk-ss-tag">Superserie</div>' : ''}
      <div class="wk-ed-ex-top">
        <span class="wk-ed-n">${i + 1}</span>
        <input class="form-input" type="text" maxlength="${L.nome}" data-ed="ex-nome" data-e="${i}" value="${esc(e.nome)}" placeholder="Nome esercizio" aria-label="Nome esercizio ${i + 1}" autocomplete="off">
      </div>
      <div class="wk-ed-tools">
        <button class="wk-tool" type="button" data-wk="pl-up" data-e="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Sposta su">↑</button>
        <button class="wk-tool" type="button" data-wk="pl-down" data-e="${i}" ${i === d.esercizi.length - 1 ? 'disabled' : ''} aria-label="Sposta giù">↓</button>
        ${i > 0 ? `<button class="wk-tool wide${joined ? ' on' : ''}" type="button" data-wk="pl-join" data-e="${i}" aria-pressed="${joined}">${joined ? 'Separa dal precedente' : 'Unisci al precedente'}</button>` : '<span class="wk-tool-sp"></span>'}
        <button class="wk-tool del" type="button" data-wk="pl-exdel" data-e="${i}" aria-label="Elimina esercizio ${i + 1}">✕</button>
      </div>
      <div class="wk-ed-row">
        <label class="wk-ed-rec">Recupero <input class="form-input wk-ed-num" type="text" inputmode="numeric" data-ed="ex-rec" data-e="${i}" value="${esc(e.recupero)}" aria-label="Recupero in secondi"> s</label>
      </div>
      <input class="form-input wk-ed-note" type="text" maxlength="${L.nota}" data-ed="ex-nota" data-e="${i}" value="${esc(e.nota)}" placeholder="Nota (facoltativa)" aria-label="Nota esercizio ${i + 1}" autocomplete="off">
      <div class="wk-ed-sets">
        ${e.serie.map((s, j) => `<div class="wk-ed-set">
          <span class="wk-set-n">${j + 1}</span>
          <input class="form-input wk-ed-num" type="text" inputmode="decimal" data-ed="set-kg" data-e="${i}" data-s="${j}" value="${esc(s.kg)}" placeholder="kg" aria-label="Kg serie ${j + 1}">
          <span class="wk-x" aria-hidden="true">kg ×</span>
          <input class="form-input wk-ed-num" type="text" inputmode="numeric" data-ed="set-reps" data-e="${i}" data-s="${j}" value="${esc(s.reps)}" placeholder="reps" aria-label="Ripetizioni serie ${j + 1}">
          <button class="wk-tool del" type="button" data-wk="pl-setdel" data-e="${i}" data-s="${j}" ${e.serie.length <= 1 ? 'disabled' : ''} aria-label="Elimina serie ${j + 1}">✕</button>
        </div>`).join('')}
      </div>
      <div class="wk-ed-setbtns">
        <button class="wk-tool wide" type="button" data-wk="pl-setadd" data-e="${i}" ${e.serie.length >= L.serie ? 'disabled' : ''}>+ Serie</button>
        <button class="wk-tool wide" type="button" data-wk="pl-setdup" data-e="${i}" ${e.serie.length >= L.serie ? 'disabled' : ''}>Duplica ultima</button>
      </div>
    </div>`;
  }).join('');
  h += `<button class="btn-sec wk-wide" type="button" data-wk="pl-exadd" ${d.esercizi.length >= L.esercizi ? 'disabled' : ''}>+ Aggiungi esercizio</button>
    ${ED.errors.length ? `<div class="wk-errors" role="alert"><b>Da sistemare:</b><ul>${ED.errors.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    <div class="form-btns"><button class="btn-sec" type="button" data-wk="pl-cancel">Annulla</button><button class="btn-pri" type="button" data-wk="pl-save">Salva</button></div>
  </div>`;
  return h;
}

// Superserie: "Unisci al precedente" mette l'esercizio nel gruppo del precedente (gruppo nuovo se non
// ne ha); "Separa" lo stacca dal precedente e gli dà un gruppo nuovo insieme a chi lo seguiva nello stesso
// gruppo (la catena si spezza in due, non si perde il legame con il successivo).
function nextGroup(d) {
  const used = new Set(d.esercizi.map(e => e.gruppo).filter(Boolean));
  for (let i = 0; i < 26; i++) { const g = String.fromCharCode(65 + i); if (!used.has(g)) return g; }
  return 'S' + Date.now().toString(36).slice(-4);
}
function toggleJoin(d, i) {
  const e = d.esercizi[i], prev = d.esercizi[i - 1];
  if (!e || !prev) return;
  if (e.gruppo && e.gruppo === prev.gruppo) {
    const old = e.gruppo;
    const next = d.esercizi[i + 1] && d.esercizi[i + 1].gruppo === old ? nextGroup(d) : null;
    for (let k = i; k < d.esercizi.length && d.esercizi[k].gruppo === old; k++) d.esercizi[k].gruppo = next;
    if (!next) e.gruppo = null;
  } else {
    if (!prev.gruppo) prev.gruppo = nextGroup(d);
    e.gruppo = prev.gruppo;
  }
  // un gruppo rimasto con un solo esercizio non serve più
  const count = {};
  d.esercizi.forEach(x => { if (x.gruppo) count[x.gruppo] = (count[x.gruppo] || 0) + 1; });
  d.esercizi.forEach(x => { if (x.gruppo && count[x.gruppo] < 2) x.gruppo = null; });
}

function draftToPlan(d) {
  return {
    id: d.id, nome: d.nome, giorni: d.giorni, stato: d.stato, fonte: d.fonte, nota_coach: d.nota_coach, created_at: d.created_at || undefined,
    esercizi: d.esercizi.map(e => ({
      id: e.id, nome: e.nome, gruppo: e.gruppo || null, recupero: String(e.recupero).trim() === '' ? null : String(e.recupero).trim(), nota: e.nota,
      serie: e.serie.map(s => ({ reps: String(s.reps).trim(), kg: String(s.kg).trim() === '' ? null : String(s.kg).trim() }))
    }))
  };
}
// Toglie i giorni di plan dalle altre schede attive ("una sola scheda per giorno")
function moveDaysFrom(plan) {
  if (plan.stato !== 'attiva' || !plan.giorni.length) return 0;
  let n = 0;
  wkActivePlans().forEach(o => {
    if (o.id === plan.id || !o.giorni.some(g => plan.giorni.includes(g))) return;
    wkPutPlan(Object.assign({}, o, { giorni: o.giorni.filter(g => !plan.giorni.includes(g)) }));
    n++;
  });
  return n;
}
function saveEditor() {
  const d = ED.draft; if (!d) return false;
  const raw = draftToPlan(d);
  const v = validatePlan(raw);
  if (!v.ok) { ED.errors = v.errors; return false; }
  const plan = normalizePlan(raw);
  const moved = moveDaysFrom(plan);
  wkPutPlan(plan);
  ED.draft = null; ED.errors = [];
  showToast(moved ? 'Scheda salvata · giorni spostati' : 'Scheda salvata', 'info', 2200);
  return true;
}

// Input dell'editor (nessun ridisegno: il campo resta com'è)
function schedeInput(t) {
  const d = ED.draft; if (!d || !t.dataset.ed) return false;
  const f = t.dataset.ed, e = d.esercizi[+t.dataset.e], v = t.value;
  if (f === 'nome') d.nome = v;
  else if (!e) return false;
  else if (f === 'ex-nome') e.nome = v;
  else if (f === 'ex-rec') e.recupero = v;
  else if (f === 'ex-nota') e.nota = v;
  else if (f === 'set-kg' || f === 'set-reps') { const s = e.serie[+t.dataset.s]; if (s) s[f === 'set-kg' ? 'kg' : 'reps'] = v; }
  return true;
}

// Click del segmento Schede (act = data-wk che inizia con "pl-"). ctx = { render, confirm }
async function schedeAction(act, b, ctx) {
  const d = ED.draft, id = b.dataset.id, i = +b.dataset.e, j = +b.dataset.s;
  const plan = id ? WK.plans.find(p => p.id === id) : null;
  switch (act) {
    case 'pl-new': openEditor(null); break;
    case 'pl-edit': if (!plan) return; openEditor(id); break;
    case 'pl-cancel': ED.draft = null; ED.errors = []; break;
    case 'pl-save': saveEditor(); break;
    case 'pl-arch': ED.archOpen = !ED.archOpen; break;
    case 'pl-day': {
      if (!d) return;
      const g = +b.dataset.g;
      d.giorni = d.giorni.includes(g) ? d.giorni.filter(x => x !== g) : [...d.giorni, g].sort((a, c) => a - c);
      break;
    }
    case 'pl-exadd': if (d && d.esercizi.length < PLAN_LIMITS.esercizi) d.esercizi.push(newExercise(d)); break;
    case 'pl-exdel': {
      if (!d || !d.esercizi[i]) return;
      const e = d.esercizi[i];
      if ((e.nome.trim() || e.serie.some(s => String(s.reps).trim())) &&
        !(await ctx.confirm({ title: 'Eliminare l\'esercizio?', msg: e.nome.trim() ? `«${e.nome.trim()}» e le sue serie verranno tolti dalla scheda.` : 'L\'esercizio e le sue serie verranno tolti dalla scheda.', okLabel: 'Elimina' }))) return;
      if (ED.draft !== d) return;
      d.esercizi.splice(i, 1);
      toggleJoinCleanup(d);
      break;
    }
    case 'pl-up': case 'pl-down': {
      if (!d) return;
      const k = act === 'pl-up' ? i - 1 : i + 1;
      if (k < 0 || k >= d.esercizi.length) return;
      [d.esercizi[i], d.esercizi[k]] = [d.esercizi[k], d.esercizi[i]];
      toggleJoinCleanup(d);
      break;
    }
    case 'pl-join': if (d) toggleJoin(d, i); break;
    case 'pl-setadd': case 'pl-setdup': {
      const e = d && d.esercizi[i]; if (!e || e.serie.length >= PLAN_LIMITS.serie) return;
      const last = e.serie[e.serie.length - 1];
      e.serie.push(act === 'pl-setdup' && last ? { reps: last.reps, kg: last.kg } : { reps: '', kg: last ? last.kg : '' });
      break;
    }
    case 'pl-setdel': { const e = d && d.esercizi[i]; if (!e || e.serie.length <= 1) return; e.serie.splice(j, 1); break; }
    case 'pl-archive':
      if (!plan) return;
      wkPutPlan(Object.assign({}, plan, { stato: 'archiviata' }));
      showToast('Scheda archiviata', 'info', 2000);
      break;
    case 'pl-restore': {
      if (!plan) return;
      const p = Object.assign({}, plan, { stato: 'attiva' });
      const moved = moveDaysFrom(p);
      wkPutPlan(p);
      showToast(moved ? 'Scheda riattivata · giorni spostati' : 'Scheda riattivata', 'info', 2200);
      break;
    }
    case 'pl-delete':
      if (!plan) return;
      if (!(await ctx.confirm({ title: 'Eliminare la scheda?', msg: `«${plan.nome}» verrà cancellata. Le sessioni già fatte restano nello storico.`, okLabel: 'Elimina' }))) return;
      wkDeletePlan(plan.id);
      break;
    case 'pl-discard':
      if (!plan) return;
      if (!(await ctx.confirm({ title: 'Scartare la proposta?', msg: `«${plan.nome}» finisce tra le archiviate.`, okLabel: 'Scarta' }))) return;
      wkPutPlan(Object.assign({}, plan, { stato: 'archiviata' }));
      break;
    case 'pl-accept': {
      if (!plan) return;
      b.disabled = true;
      const r = await wkAcceptProposal(plan.id);
      if (r.ok) showToast('Scheda attivata', 'info', 2200);
      else showToast(r.error === 'pending' ? 'Ci sono schede non ancora salvate: riprova tra poco' : r.error === 'offline' ? 'Serve la connessione per accettare la proposta' : 'Proposta non accettata: riprova', 'error');
      break;
    }
    default: return;
  }
  ctx.render();
}
// Dopo eliminazioni/spostamenti: un esercizio rimasto senza vicini del suo gruppo esce dalla superserie
function toggleJoinCleanup(d) {
  const marks = supersetMarks(d.esercizi);
  d.esercizi.forEach((x, k) => { if (x.gruppo && !marks[k]) x.gruppo = null; });
}
function resetSchede() { ED.draft = null; ED.errors = []; ED.archOpen = false; }

export { schedeHTML, schedeAction, schedeInput, isEditing, resetSchede, daysHTML };
