<script>
  // Agente Flow (#/flow), spike/agente-a1.html (chat) + card di spike/agente-a2.html. Sostituisce il Coach
  // (lib/flow-data.js: generate-feed mode 'flow', coach_messages con la conversazione).
  // Layout: a tutto schermo, senza barra in basso (App.svelte); fisso alto quanto il visual viewport (la tastiera iOS
  // accorcia la chat invece di coprire il campo), solo il log scorre. Indietro: freccia o swipe dal bordo sinistro
  // (lib/screen-swipe.js). Niente toast: avvisi in una riga sopra il campo.
  // Card: impegno → EventCard, compito/abitudine/allenamento → ActionCard, proposta della giornata → ProposalCard
  // (spuntabile solo se è l'ultima risposta di oggi), settimana → WeekCard. "Annulla" per 5 s dalla comparsa, solo per
  // le azioni applicate dal vivo su questo dispositivo (store live); dalla cronologia niente Annulla.
  // Invio = invia solo con puntatore fine (Maiusc+Invio = a capo); su touch Invio va a capo.
  // Vocale (spike/vocale-flow, opzione F): a campo vuoto il tasto accanto è il microfono. Tenendolo premuto il campo
  // diventa la riga di registrazione (pallino, tempo, onda, "scorri per annullare") e sopra il tasto compare il
  // lucchetto: rilascio = invia, a sinistra = annulla, in su = mani libere (poi il tasto è "invia" e la ✕ annulla).
  // In chat il vocale è una bolla con onda e durata, sotto la trascrizione arrivata con la risposta.
  import { onMount, onDestroy, tick } from 'svelte';
  import { t } from '../i18n/index.js';
  import { reducedMotion } from '../lib/focus.js';
  import { todayStr } from '../lib/data.js';
  import {
    flow, flowShow, loadHistory, sendFlow, retryText, clearFlowError, actionCard, COACH_TEXT_MAX,
    newConversation, undoLive, applyProposal, undoProposal, wasApplied, clearInline,
  } from '../lib/flow-data.js';
  import { rowLabel, isProposalLive, weekStats } from '../lib/flow-actions.js';
  import { isOn } from '../lib/features.js';
  import { coachTextHTML } from '@legacy/coach-data.js';
  import ActionCard from '../components/flow/ActionCard.svelte';
  import EventCard from '../components/flow/EventCard.svelte';
  import ProposalCard from '../components/flow/ProposalCard.svelte';
  import WeekCard from '../components/flow/WeekCard.svelte';
  import { dayParts } from '../components/flow/day.js';
  import FlowIcon from '../components/flow/FlowIcon.svelte';
  import { voice, voiceSupported, startVoice, cancelVoice, stopVoice, setVoiceLocked } from '../lib/flow-voice.js';

  const SUGG = ['flow.sugg1', 'flow.sugg2', 'flow.sugg3'];
  const UNDO_MS = 5000;
  const finePointer = !!(globalThis.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches);

  let root = $state();
  let logEl = $state();
  let ta = $state();
  let text = $state('');
  let kb = $state(false);
  // avviso sopra il campo (messaggio troppo lungo, "+" non riuscito); quello dello store ($flow.inline) va sotto
  let note = $state('');
  // proposte applicate in questa sessione: testi delle righe scelte (results di applyProposal è allineato a questi)
  let picked = $state({});
  // stato non reattivo: animazione delle bolle nuove e aggancio al fondo
  const P = { ready: false, near: true, lastSent: '' };

  const today = $derived(todayStr());
  const signedIn = $derived(!!$flow.uid);
  const empty = $derived(!$flow.msgs.length && !$flow.pending);
  const canSend = $derived(signedIn && !$flow.sending && !!text.trim());
  const inlineText = $derived(note || ($flow.inline ? t($flow.inline.key, $flow.inline.params) : ''));
  const errText = $derived($flow.error ? ($flow.error.key ? t($flow.error.key, $flow.error.params) : $flow.error.msg) : '');

  // ── card delle azioni
  const p2 = n => String(n).padStart(2, '0');
  function evSub(a) {
    if (a.tuttoIlGiorno || !a.ora) return t('flow.card.allDay');
    const [h, mi] = a.ora.split(':').map(Number);
    const end = h * 60 + mi + (Number(a.durata) || 60);
    return `${a.ora} – ${p2(Math.floor(end / 60) % 24)}:${p2(end % 60)}`;
  }
  // date della riga già formattate ("mercoledì 2 dicembre")
  function rowText(r) {
    const { key, params } = rowLabel(r);
    if (!key) return '';
    const f = { ...params };
    for (const k of ['da', 'a', 'data']) if (f[k]) f[k] = dayParts(f[k]).full || f[k];
    return t(key, f);
  }
  const reasonText = r => t('flow.reason.' + (r || 'bad'));
  // record dal vivo dell'azione (store live): Annulla solo per il tempo che resta dei 5 s dalla comparsa
  function undoMsOf(rec) {
    const u = rec && rec.undo;
    if (!u || rec.undone || (Array.isArray(u) && !u.length)) return 0;
    return Math.max(0, UNDO_MS - (Date.now() - (rec.at || 0)));
  }
  function noteOf(rec) {
    if (!rec) return '';
    if (rec.undone === 'changed') return t('flow.card.alreadyChanged');
    if (!rec.results && rec.result && rec.result.ok === false) return t('flow.card.notDone', { reason: reasonText(rec.result.reason) });
    return '';
  }
  const failed = rec => !!(rec && !rec.results && rec.result && rec.result.ok === false);
  function skippedOf(rec, id) {
    if (!rec || !rec.results) return [];
    const texts = picked[id] || [];
    return rec.results.map((x, i) => (x.ok ? null : t('flow.card.skipped', { row: texts[i] || '', reason: reasonText(x.reason) }))).filter(Boolean);
  }
  function applyRowsOf(a, texts, idx) {
    picked = { ...picked, [a.id]: texts };
    applyProposal(a.id, idx.map(i => a.righe[i]));
  }
  function undoRowsOf(id) { return undoProposal(id).ok ? 'done' : 'changed'; }
  const week = () => weekStats(today, { allenamenti: isOn('allenamenti') }).map(s => ({ n: s.n, l: t(s.l) }));

  // ── bolle nuove: piccola comparsa (spike .pop), mai al primo disegno né per la bolla che sostituisce quella in attesa
  function pop(node, skip) {
    if (!P.ready || skip || reducedMotion()) return;
    node.classList.add('pop');
    node.addEventListener('animationend', () => node.classList.remove('pop'), { once: true });
  }

  // ── scroll: resta in fondo se ci si era (o dopo un invio), altrimenti non si muove
  function onLogScroll() {
    if (!logEl) return;
    P.near = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 60;
  }
  function toBottom() {
    if (!logEl) return;
    logEl.scrollTop = logEl.scrollHeight;
    requestAnimationFrame(() => { if (logEl) logEl.scrollTop = logEl.scrollHeight; });
  }
  $effect(() => {
    $flow.msgs; $flow.pending; $flow.error; $flow.off;
    if (P.near) toBottom();
  });

  // ── campo: cresce fino a 140px
  $effect(() => {
    text;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 140) + 'px';
  });

  // ── tastiera iOS: altezza e posizione dal visual viewport
  function vvUpdate() {
    const vv = window.visualViewport;
    if (!vv || !root) return;
    const open = window.innerHeight - vv.height > 120;
    kb = open;
    root.style.setProperty('--vvh', vv.height + 'px');
    root.style.setProperty('--vvtop', vv.offsetTop + 'px');
    document.documentElement.classList.toggle('flow-kb', open);
    if (P.near) toBottom();
  }
  function onVisible() { if (document.visibilityState === 'visible') loadHistory(false); }

  onMount(() => {
    const vv = window.visualViewport;
    vvUpdate();
    vv?.addEventListener('resize', vvUpdate);
    vv?.addEventListener('scroll', vvUpdate);
    document.addEventListener('visibilitychange', onVisible);
    toBottom();
    requestAnimationFrame(() => { P.ready = true; });
    flowShow();
    // pressione lunga sul cerchio della barra: #/flow?scrivi=1 → campo a fuoco (su iOS la tastiera può non aprirsi
    // fuori dal gesto: accettato). Il parametro si toglie, così indietro/ricarica non rimettono il fuoco.
    if (/[?&]scrivi=1/.test(location.hash)) {
      history.replaceState(history.state, '', '#/flow');
      tick().then(() => ta?.focus({ preventScroll: true }));
    }
    return () => {
      vv?.removeEventListener('resize', vvUpdate);
      vv?.removeEventListener('scroll', vvUpdate);
      document.removeEventListener('visibilitychange', onVisible);
    };
  });
  onDestroy(() => document.documentElement.classList.remove('flow-kb'));

  // ── invio
  async function send(raw) {
    const v = String(raw ?? text).trim();
    if (!v || !signedIn || $flow.sending) return;
    note = '';
    if (v === text.trim()) text = '';
    P.near = true;
    P.lastSent = v;
    const keepFocus = !document.activeElement || document.activeElement === document.body || root?.contains(document.activeElement);
    const r = await sendFlow(v);
    if (r.reason === 'tooLong') { note = t('flow.tooLong', { max: COACH_TEXT_MAX }); if (!text.trim()) text = v; }
    else if (r.reason === 'error' && !text.trim()) text = v;
    await tick();
    if (keepFocus && ta && !ta.disabled && (!document.activeElement || document.activeElement === document.body || root?.contains(document.activeElement))) {
      ta.focus({ preventScroll: true });
    }
  }
  function onsubmit(e) { e.preventDefault(); send(); }
  function onkey(e) {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229 || !finePointer) return;
    e.preventDefault();
    send();
  }
  function retry() {
    const a = $flow.error && $flow.error.audio;
    if (a && !text.trim()) { clearFlowError(); P.near = true; sendFlow('', { audio: a }); return; }
    const v = retryText(text);
    clearFlowError();
    send(v);
  }

  // ── vocale (microfono nel campo)
  const canVoice = voiceSupported();
  const VZ = 70;                      // px: a sinistra = annulla, in su = lucchetto
  let vp = null;                      // { id, x, y }
  let vzone = $state(null);           // 'cancel' | 'lock' | null
  let vlocked = $state(false);
  const vrec = $derived($voice.phase !== 'idle');
  const showMic = $derived(canVoice && !text.trim());
  const p2v = n => String(n).padStart(2, '0');
  const vtime = ms => `${Math.floor(ms / 60000)}:${p2v(Math.floor(ms / 1000) % 60)}`;
  function vEnd() { vp = null; vzone = null; vlocked = false; setVoiceLocked(false); }
  async function vSend() {
    vEnd();
    const a = await stopVoice();
    if (!a) return;
    if (a.short) { note = t('flow.voice.short'); return; }
    P.near = true;
    await sendFlow('', { audio: a });
  }
  function vDiscard() { cancelVoice(); vEnd(); }
  async function micDown(e) {
    if (e.button > 0 || !e.isPrimary || !signedIn || $flow.sending) return;
    if (vlocked) return;                // a mani libere il tasto è "invia": basta il click
    e.preventDefault();
    note = '';
    vp = { id: e.pointerId, x: e.clientX, y: e.clientY };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    const t0 = Date.now();
    const r = await startVoice({ onMax: () => { note = t('flow.voice.max'); vSend(); } });
    if (r === 'rec') return;
    vEnd();
    if (r === 'cancelled') note = t(Date.now() - t0 > 600 ? 'flow.voice.ready' : 'flow.voice.short');
    else note = t('flow.voice.' + (r === 'denied' ? 'denied' : r === 'unsupported' ? 'unsupported' : 'error'));
  }
  function micMove(e) {
    if (!vp || e.pointerId !== vp.id) return;
    const dx = e.clientX - vp.x, dy = e.clientY - vp.y;
    vzone = dx < -VZ ? 'cancel' : dy < -VZ ? 'lock' : null;
  }
  function micUp(e) {
    if (!vp || e.pointerId !== vp.id) return;
    const z = vzone;
    vp = null; vzone = null;
    if (z === 'cancel') vDiscard();
    else if (z === 'lock' && $voice.phase === 'rec') { vlocked = true; setVoiceLocked(true); }
    else if ($voice.phase === 'rec') vSend();
    else vDiscard();
  }
  function micCancel() { if (vp) { vp = null; if (!vlocked) vDiscard(); } }
  function micClick(e) { e.preventDefault(); if (vlocked) vSend(); }
  onDestroy(() => { if ($voice.phase !== 'idle') cancelVoice(); });
  // onda finta ma stabile per le bolle vocali della cronologia (l'audio non si salva)
  function bars(seed, n = 26) {
    let h = 0;
    for (const c of String(seed)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return Array.from({ length: n }, (_, i) => { h = (h * 1103515245 + 12345) >>> 0; return 0.25 + ((h >>> 16) % 100) / 133 * (0.6 + 0.4 * Math.sin(i / 3)); });
  }

  // ── nuova conversazione: nessuna conferma, la vecchia resta salvata (senza SQL 09 l'avviso arriva da $flow.inline)
  async function newConv() {
    note = '';
    const r = await newConversation();
    if (r.ok) { picked = {}; P.near = true; }
    else if (r.error === 'busy') note = t('flow.newBusy');
    else if (r.error === 'out') note = t('flow.newOut');
    ta?.focus({ preventScroll: true });
  }
  function oninput() { if (note) note = ''; clearInline(); }
</script>

<div class="flow" class:kb bind:this={root}>
  <div class="sky" aria-hidden="true"></div>

  <header class="top">
    <a class="ibtn" href="#/oggi" aria-label={t('flow.back')}><FlowIcon name="back" /></a>
    <div class="who">
      <span class="av" aria-hidden="true"><FlowIcon name="spark" size={19} /></span>
      <h1>{t('flow.name')}</h1>
    </div>
    <button class="ibtn" type="button" aria-label={t('flow.newChat')} onclick={newConv}
      disabled={!signedIn || $flow.sending || !$flow.msgs.length}><FlowIcon name="plus" /></button>
  </header>

  {#if $flow.off}
    <p class="notice" role="note">{t('flow.off')}</p>
  {:else if $flow.loadErr}
    <p class="notice soft" role="note">{t('flow.loadErr')}</p>
  {/if}

  <div class="log" role="log" aria-live="polite" aria-label={t('flow.log')} bind:this={logEl} onscroll={onLogScroll}>
    {#if !signedIn}
      <div class="empty">
        <h2>{t('flow.outTitle')}</h2>
        <p>{t('flow.outText')}</p>
      </div>
    {:else if empty}
      <div class="empty">
        <h2>{t('flow.emptyTitle')}</h2>
        <p>{t('flow.emptyText')}</p>
        <div class="eb">
          {#each SUGG as k (k)}
            <button class="sg" type="button" onclick={() => send(t(k))}>{t(k)}</button>
          {/each}
        </div>
      </div>
    {/if}

    {#each $flow.msgs as m, i (m.id ?? 'n' + i)}
      {#if m.ruolo === 'utente' && m.vocale != null}
        <div class="um vm selectable" use:pop={false}>
          <span class="sr-only">{t('flow.you')} · {t('flow.voice.sent')}: </span>
          <span class="vw" aria-hidden="true"><span class="vmic"><FlowIcon name="mic" size={15} /></span>{#each bars(m.id ?? m.created_at) as b, k (k)}<i style:height="{Math.round(b * 100)}%"></i>{/each}<em>{vtime(m.vocale)}</em></span>
          {#if m.testo && m.testo !== '🎤'}<span class="vt">{m.testo}</span>{/if}
        </div>
      {:else if m.ruolo === 'utente'}
        <div class="um selectable" use:pop={m.testo === P.lastSent}><span class="sr-only">{t('flow.you')}: </span>{m.testo}</div>
      {:else}
        <div class="am" use:pop={false}>
          <span class="sr-only">{t('flow.name')}: </span>
          <!-- testo dell'agente: blocchi già escapati da coachTextHTML (mai HTML del modello) -->
          <div class="at selectable">{@html coachTextHTML(m.testo)}</div>
          {#if m.azioni.length}
            <div class="acts">
              {#each m.azioni as a, j (a.id || 'a' + j)}
                {@const rec = a.id ? $flow.live[a.id] : null}
                {#if a.tipo === 'impegno'}
                  <EventCard ds={a.data} title={a.titolo} sub={evSub(a)} undoMs={undoMsOf(rec)} onundo={() => undoLive(a.id)}
                    undone={rec?.undone === 'done'} note={noteOf(rec)} off={failed(rec)} />
                {:else if a.tipo === 'proposta_giornata'}
                  {@const applied = !!rec || wasApplied(a.id)}
                  <ProposalCard title={a.titolo} items={a.righe.map(rowText)} readonly={!applied && !isProposalLive(m, $flow.msgs, today)}
                    {applied} count={rec?.results ? rec.results.filter(x => x.ok).length : null} skipped={skippedOf(rec, a.id)}
                    undoMs={undoMsOf(rec)} onapply={(texts, idx) => applyRowsOf(a, texts, idx)} onundo={() => undoRowsOf(a.id)}
                    undone={rec?.undone === 'done'} note={noteOf(rec)} />
                {:else if a.tipo === 'settimana'}
                  <WeekCard stats={week()} tip={a.consiglio ? { before: a.consiglio } : null} />
                {:else}
                  {@const c = actionCard(a, today)}
                  {#if c}
                    <ActionCard card={c} undoMs={undoMsOf(rec)} onundo={() => undoLive(a.id)}
                      undone={rec?.undone === 'done'} note={noteOf(rec)} off={failed(rec)} />
                  {/if}
                {/if}
              {/each}
            </div>
          {/if}
        </div>
      {/if}
    {/each}

    {#if $flow.pending && $flow.pending.vocale != null}
      <div class="um vm" use:pop={false}>
        <span class="sr-only">{t('flow.you')} · {t('flow.voice.sent')}</span>
        <span class="vw" aria-hidden="true"><span class="vmic"><FlowIcon name="mic" size={15} /></span>{#each bars('pending' + $flow.pending.vocale) as b, k (k)}<i style:height="{Math.round(b * 100)}%"></i>{/each}<em>{vtime($flow.pending.vocale)}</em></span>
      </div>
      <div class="thk" role="status" use:pop={false}><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>{t('flow.thinking')}</div>
    {:else if $flow.pending}
      <div class="um selectable" use:pop={false}><span class="sr-only">{t('flow.you')}: </span>{$flow.pending.testo}</div>
      <div class="thk" role="status" use:pop={false}><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>{t('flow.thinking')}</div>
    {/if}

    {#if $flow.error}
      <div class="err" role="alert" use:pop={false}>
        <p>{errText}</p>
        {#if $flow.error.tech}<small>{$flow.error.tech}</small>{/if}
        {#if $flow.error.retry}<button class="cbtn2" type="button" onclick={retry} disabled={$flow.sending}>{t('flow.retry')}</button>{/if}
      </div>
    {/if}
  </div>

  {#if signedIn && !empty}
    <div class="sugg" role="group" aria-label={t('flow.suggLabel')}>
      {#each SUGG as k (k)}
        <button class="sg" type="button" onclick={() => send(t(k))} disabled={$flow.sending}>{t(k)}</button>
      {/each}
    </div>
  {/if}

  {#if inlineText}
    <p class="inline" role="status">{inlineText}</p>
  {/if}

  <form class="comp" class:vrec {onsubmit}>
    {#if vrec}
      <div class="field vrow" class:cancel={vzone === 'cancel'} role="status" aria-live="polite">
        {#if vlocked}
          <button class="vx" type="button" aria-label={t('flow.voice.cancel')} onclick={vDiscard}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        {/if}
        <span class="vdot" aria-hidden="true"></span>
        <span class="vtm">{vtime($voice.ms)}</span>
        <span class="sr-only">{t('flow.voice.rec')}</span>
        <span class="vlive" aria-hidden="true">{#each $voice.peaks as b, k (k)}<i style:height="{Math.round(12 + Math.min(1, b) * 88)}%"></i>{/each}</span>
        {#if !vlocked}<span class="vsl" aria-hidden="true">‹ {t('flow.voice.slide')}</span>{/if}
      </div>
    {/if}
    <div class="field" hidden={vrec}>
      <textarea bind:this={ta} bind:value={text} rows="1" maxlength={COACH_TEXT_MAX + 200}
        placeholder={t('flow.placeholder')} aria-label={t('flow.inputLabel')} disabled={!signedIn}
        enterkeyhint={finePointer ? 'send' : 'enter'} autocomplete="off" onkeydown={onkey} {oninput}></textarea>
    </div>
    {#if showMic || vrec}
      <span class="micw">
        {#if vrec && !vlocked}
          <span class="lockt" class:hot={vzone === 'lock'} aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2.5" /><path d="M8 11V8a4 4 0 0 1 7.6-1.7" /></svg>
            <svg class="up" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 14l6-6 6 6" /></svg>
          </span>
        {/if}
        <button class="send mic" class:on={vrec && !vlocked} type="button" disabled={!signedIn || $flow.sending}
          aria-label={vlocked ? t('flow.voice.sendNow') : t('flow.voice.mic')}
          style:--lv={vrec ? Math.min(1, $voice.level) : 0}
          onpointerdown={micDown} onpointermove={micMove} onpointerup={micUp} onpointercancel={micCancel} onclick={micClick}
          oncontextmenu={e => e.preventDefault()}>
          <FlowIcon name={vlocked ? 'send' : 'mic'} size={22} />
        </button>
      </span>
    {:else}
      <button class="send" type="submit" aria-label={t('flow.send')} disabled={!canSend}><FlowIcon name="send" size={22} /></button>
    {/if}
  </form>
</div>

<style>
  /* misure, colori e tempi da spike/agente-a1.html e agente-a2.html (#W …) */
  .flow {
    --col: max(20px, calc((100% - 720px) / 2));
    position: fixed; left: 0; right: 0; top: var(--vvtop, 0px); height: var(--vvh, 100dvh); z-index: 5;
    display: flex; flex-direction: column; background: var(--paper); color: var(--ink);
    padding-top: var(--safe-top); overflow: hidden;
  }
  .sky {
    position: absolute; left: 0; right: 0; top: 0; height: calc(200px + var(--safe-top)); z-index: 0; pointer-events: none;
    background: var(--sky);
    -webkit-mask-image: linear-gradient(180deg, #000 0%, #000 38%, transparent 100%);
    mask-image: linear-gradient(180deg, #000 0%, #000 38%, transparent 100%);
  }

  /* barra in alto: indietro · avatar + nome · nuova conversazione */
  .top {
    position: relative; z-index: 6; flex: none; height: 58px;
    display: flex; align-items: center; justify-content: space-between;
    padding: 0 max(10px, calc((100% - 740px) / 2));
  }
  .ibtn {
    width: 44px; height: 44px; border: 0; border-radius: 50%; flex: none;
    background: var(--glass); color: var(--on-sky); display: grid; place-items: center;
    -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px);
    transition: transform .15s var(--ease-out), opacity .2s;
  }
  .ibtn:active:not(:disabled) { transform: scale(.92); }
  .ibtn:disabled { opacity: .45; cursor: default; }
  .who { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .av { width: 36px; height: 36px; border-radius: 50%; background: var(--acc); color: var(--on-acc); display: grid; place-items: center; flex: none; }
  .who h1 { display: block; font: 500 22px/1.05 var(--serif); letter-spacing: -.3px; }

  .notice {
    position: relative; z-index: 6; flex: none; margin: 4px var(--col) 0; padding: 10px 14px; border-radius: var(--r-md);
    background: var(--acc-soft); color: var(--ink); font: 500 13px/1.4 var(--sans);
  }
  .notice.soft { background: var(--tile); color: var(--ink2); }

  /* log: l'unica parte che scorre; i messaggi sfumano sotto la barra in alto e sopra i suggerimenti */
  .log {
    position: relative; z-index: 5; flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden;
    overscroll-behavior: contain; scrollbar-width: none;
    padding: 14px var(--col) 10px; display: flex; flex-direction: column; gap: 16px;
    -webkit-mask-image: linear-gradient(180deg, transparent 0, #000 18px, #000 calc(100% - 14px), transparent 100%);
    mask-image: linear-gradient(180deg, transparent 0, #000 18px, #000 calc(100% - 14px), transparent 100%);
  }
  .log::-webkit-scrollbar { display: none; }
  .log > :first-child { margin-top: auto; }

  .um {
    align-self: flex-end; max-width: 82%; background: var(--acc-soft); padding: 11px 15px;
    border-radius: 20px 20px 6px 20px; font: 400 16px/1.4 var(--sans); white-space: pre-wrap; overflow-wrap: anywhere;
  }
  .am { align-self: stretch; display: flex; flex-direction: column; gap: 10px; }
  .at { font: 400 16px/1.5 var(--sans); color: var(--ink); overflow-wrap: anywhere; }
  .at :global(p + p), .at :global(p + ul), .at :global(p + ol), .at :global(ul + p), .at :global(ol + p) { margin-top: 10px; }
  .at :global(ul), .at :global(ol) { padding-left: 22px; }
  .at :global(li + li) { margin-top: 4px; }
  .at :global(strong), .at :global(.coach-h) { font-weight: 600; }
  .acts { display: flex; flex-direction: column; gap: 10px; }

  .flow :global(.pop) { animation: pop .28s ease-out; }
  @keyframes pop { from { opacity: 0; transform: translateY(8px); } }

  /* sta pensando: tre puntini che saltano */
  .thk { display: flex; align-items: center; gap: 10px; font: 500 13px var(--sans); color: var(--ink3); }
  .dots { display: inline-flex; gap: 5px; align-items: center; height: 24px; }
  .dots i { width: 8px; height: 8px; border-radius: 50%; background: var(--ink3); animation: dot 1.1s infinite; }
  .dots i:nth-child(2) { animation-delay: .18s; }
  .dots i:nth-child(3) { animation-delay: .36s; }
  @keyframes dot { 0%, 70%, 100% { opacity: .25; transform: translateY(0); } 35% { opacity: 1; transform: translateY(-4px); } }

  .err { align-self: stretch; padding: 14px 16px; border-radius: var(--r-md); background: var(--card); border: 1px solid var(--card-edge); }
  .err p { font: 500 15px/1.45 var(--sans); color: var(--alert); }
  .err small { display: block; margin-top: 4px; font: 400 12px/1.4 var(--sans); color: var(--ink3); overflow-wrap: anywhere; }
  .cbtn2 {
    margin-top: 10px; min-height: 44px; padding: 0 18px; border-radius: var(--r-full);
    border: 1.5px solid var(--acc); color: var(--acc); background: transparent; font: 600 14px var(--sans);
    transition: background .15s, transform .15s var(--ease-out);
  }
  .cbtn2:active:not(:disabled) { background: var(--acc-soft); transform: scale(.97); }
  .cbtn2:disabled { opacity: .45; }

  /* stato vuoto */
  .empty h2 { font: 500 34px/1.05 var(--serif); letter-spacing: -1px; }
  .empty p { margin-top: 8px; font: 400 16px/1.45 var(--sans); color: var(--ink2); }
  .eb { display: flex; flex-direction: column; gap: 8px; margin-top: 20px; align-items: flex-start; }

  /* suggerimenti sopra il campo */
  .sugg {
    position: relative; z-index: 6; flex: none; display: flex; gap: 8px; overflow-x: auto;
    padding: 6px var(--col) 8px; scrollbar-width: none;
  }
  .sugg::-webkit-scrollbar { display: none; }
  .sg {
    flex: none; height: 44px; padding: 0 16px; border-radius: var(--r-full); border: 1px solid var(--line);
    background: var(--paper); font: 500 14px var(--sans); color: var(--ink2); white-space: nowrap;
    transition: background .15s, transform .15s var(--ease-out);
  }
  .sg:active:not(:disabled) { background: var(--tile); transform: scale(.97); }
  .sg:disabled { opacity: .5; cursor: default; }

  /* avviso sopra il campo (niente toast) */
  .inline {
    position: relative; z-index: 6; flex: none; margin: 0 var(--col) 6px; padding: 9px 14px; border-radius: var(--r-md);
    background: var(--tile); font: 500 13px/1.4 var(--sans); color: var(--ink2);
  }

  /* campo + invio in fondo (a tutto schermo: niente barra in basso); con la tastiera aperta resta sopra di lei */
  .comp {
    position: relative; z-index: 6; flex: none; display: flex; gap: 8px; align-items: flex-end;
    padding: 6px max(14px, calc((100% - 728px) / 2)) calc(var(--safe-bottom) + 12px);
    background: var(--paper);
  }
  .kb .comp { padding-bottom: 10px; }
  .field {
    flex: 1; min-width: 0; min-height: 48px; border-radius: 24px; background: var(--tile);
    display: flex; align-items: center; padding: 0 14px 0 16px;
  }
  .field textarea {
    flex: 1; min-width: 0; display: block; border: 0; background: transparent; outline: 0; resize: none;
    padding: 13px 0; font: 400 16px/22px var(--sans); color: var(--ink); max-height: 140px; overflow-y: auto;
  }
  .field textarea::placeholder { color: var(--ink3); }
  .field textarea:disabled { opacity: .6; }
  .field:focus-within { box-shadow: inset 0 0 0 1.5px var(--acc-soft); }
  .send {
    width: 48px; height: 48px; border: 0; border-radius: 50%; flex: none;
    background: var(--acc); color: var(--on-acc); display: grid; place-items: center;
    box-shadow: 0 6px 16px color-mix(in srgb, var(--acc) 30%, transparent);
    transition: transform .15s var(--ease-out), opacity .2s, box-shadow .2s;
  }
  .send:active:not(:disabled) { transform: scale(.92); }
  .send:disabled { opacity: .4; box-shadow: none; cursor: default; }

  /* vocale: microfono (tieni premuto), riga di registrazione al posto del campo, lucchetto sopra il tasto */
  .micw { position: relative; flex: none; }
  .mic { touch-action: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; position: relative; z-index: 2; }
  .mic.on { transform: scale(1.5); box-shadow: 0 0 0 calc(6px + var(--lv) * 18px) color-mix(in srgb, var(--acc) 22%, transparent), 0 10px 24px color-mix(in srgb, var(--acc) 40%, transparent); transition: transform .25s cubic-bezier(.34, 1.45, .5, 1), box-shadow .1s linear; }
  .lockt {
    position: absolute; left: 50%; bottom: 74px; width: 40px; margin-left: -20px; padding: 10px 0 8px; border-radius: 20px;
    display: flex; flex-direction: column; align-items: center; gap: 4px; color: var(--ink2);
    background: var(--paper); box-shadow: 0 6px 18px rgba(90, 45, 20, .14), inset 0 0 0 1px var(--line);
    animation: lk-in .3s cubic-bezier(.34, 1.45, .5, 1) both; transition: transform .2s, background .2s, color .2s;
  }
  .lockt .up { animation: lk-up 1.2s ease-in-out infinite; }
  .lockt.hot { transform: translateY(-10px) scale(1.12); background: var(--acc); color: var(--on-acc); }
  @keyframes lk-in { from { opacity: 0; transform: translateY(16px); } }
  @keyframes lk-up { 50% { transform: translateY(-3px); opacity: .5; } }
  .vrow { gap: 10px; padding: 0 16px; overflow: hidden; }
  .vrow.cancel { box-shadow: inset 0 0 0 1.5px rgba(229, 72, 77, .5); }
  .vdot { width: 9px; height: 9px; border-radius: 50%; background: #e5484d; flex: none; animation: vblink 1.1s ease-in-out infinite; }
  @keyframes vblink { 50% { opacity: .25; } }
  .vtm { font: 500 15px var(--mono); color: var(--ink); flex: none; min-width: 38px; }
  .vlive { flex: 1; min-width: 0; height: 26px; display: flex; align-items: center; justify-content: flex-end; gap: 2px; overflow: hidden; }
  .vlive i { width: 3px; flex: none; border-radius: 2px; background: var(--acc); opacity: .75; }
  .vsl { flex: none; font: 500 13px var(--sans); color: var(--ink3); white-space: nowrap; }
  .vrow.cancel .vsl { color: #e5484d; }
  .vx { width: 36px; height: 36px; margin-left: -8px; border: 0; border-radius: 50%; background: none; color: var(--ink2); display: grid; place-items: center; flex: none; }

  /* bolla del vocale: onda + durata, sotto la trascrizione */
  .vm { display: flex; flex-direction: column; gap: 6px; min-width: 210px; }
  .vw { display: flex; align-items: center; gap: 2px; height: 26px; }
  .vw i { width: 3px; border-radius: 2px; background: var(--acc); opacity: .8; flex: none; }
  .vw em { margin-left: 8px; font: 500 13px var(--mono); font-style: normal; color: var(--ink2); }
  .vmic { width: 26px; height: 26px; border-radius: 50%; background: var(--acc); color: var(--on-acc); display: grid; place-items: center; margin-right: 6px; flex: none; }
  .vt { font: 400 15px/1.4 var(--sans); color: var(--ink2); }
  @media (prefers-reduced-motion: reduce) {
    .vdot, .lockt, .lockt .up { animation: none; }
  }

</style>
