<script>
  // Agente Flow (#/flow), spike/agente-a1.html (chat) + card di spike/agente-a2.html. Sostituisce il Coach;
  // per ora parla con il backend del Coach (lib/flow-data.js: generate-feed mode 'coach', coach_messages).
  // Layout: schermo fisso alto quanto il visual viewport (la tastiera iOS accorcia la chat invece di coprire il campo),
  // solo il log scorre; con la tastiera aperta la barra in basso si nasconde (html.flow-kb) e il campo le sta sopra.
  // Invio = invia solo con puntatore fine (Maiusc+Invio = a capo); su touch Invio va a capo.
  import { onMount, onDestroy, tick } from 'svelte';
  import { t } from '../i18n/index.js';
  import { toast } from '../lib/toast.js';
  import { reducedMotion } from '../lib/focus.js';
  import { todayStr } from '../lib/data.js';
  import {
    flow, flowShow, loadHistory, sendFlow, retryText, clearFlowError, clearFlowChat, actionCard, COACH_TEXT_MAX,
  } from '../lib/flow-data.js';
  import { coachTextHTML } from '@legacy/coach-data.js';
  import ConfirmDialog from '../components/ui/ConfirmDialog.svelte';
  import ActionCard from '../components/flow/ActionCard.svelte';
  import FlowIcon from '../components/flow/FlowIcon.svelte';

  const SUGG = ['flow.sugg1', 'flow.sugg2', 'flow.sugg3'];
  const finePointer = !!(globalThis.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches);

  let root = $state();
  let logEl = $state();
  let ta = $state();
  let text = $state('');
  let kb = $state(false);
  let clearOpen = $state(false);
  // stato non reattivo: animazione delle bolle nuove e aggancio al fondo
  const P = { ready: false, near: true, lastSent: '' };

  const today = $derived(todayStr());
  const signedIn = $derived(!!$flow.uid);
  const empty = $derived(!$flow.msgs.length && !$flow.pending);
  const canSend = $derived(signedIn && !$flow.sending && !!text.trim());
  const errText = $derived($flow.error ? ($flow.error.key ? t($flow.error.key, $flow.error.params) : $flow.error.msg) : '');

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
    if (v === text.trim()) text = '';
    P.near = true;
    P.lastSent = v;
    const keepFocus = !document.activeElement || document.activeElement === document.body || root?.contains(document.activeElement);
    const r = await sendFlow(v);
    if (r.reason === 'tooLong') { toast(t('flow.tooLong', { max: COACH_TEXT_MAX }), 3000); if (!text.trim()) text = v; }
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
    const v = retryText(text);
    clearFlowError();
    send(v);
  }

  // ── nuova conversazione (= svuota la chat, conferma prima)
  async function doClear() {
    const r = await clearFlowChat();
    if (r.ok) toast(t('flow.cleared'));
    else if (r.error === 'off') toast(t('flow.clearOff'), 3000);
    else if (r.error === 'err') toast(t('flow.clearErr'), 3000);
    ta?.focus({ preventScroll: true });
  }
</script>

<div class="flow" class:kb bind:this={root}>
  <div class="sky" aria-hidden="true"></div>

  <header class="top">
    <a class="ibtn" href="#/oggi" aria-label={t('flow.back')}><FlowIcon name="back" /></a>
    <div class="who">
      <span class="av" aria-hidden="true"><FlowIcon name="spark" size={19} /></span>
      <div><h1>{t('flow.name')}</h1><small>{t('flow.sub')}</small></div>
    </div>
    <button class="ibtn" type="button" aria-label={t('flow.newChat')} onclick={() => (clearOpen = true)}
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
      {#if m.ruolo === 'utente'}
        <div class="um selectable" use:pop={m.testo === P.lastSent}><span class="sr-only">{t('flow.you')}: </span>{m.testo}</div>
      {:else}
        {@const cards = m.azioni.map(a => actionCard(a, today)).filter(Boolean)}
        <div class="am" use:pop={false}>
          <span class="sr-only">{t('flow.name')}: </span>
          <!-- testo dell'agente: blocchi già escapati da coachTextHTML (mai HTML del modello) -->
          <div class="at selectable">{@html coachTextHTML(m.testo)}</div>
          {#if cards.length}
            <div class="acts">
              {#each cards as c, j (j)}<ActionCard card={c} />{/each}
            </div>
          {/if}
        </div>
      {/if}
    {/each}

    {#if $flow.pending}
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

  <form class="comp" {onsubmit}>
    <div class="field">
      <textarea bind:this={ta} bind:value={text} rows="1" maxlength={COACH_TEXT_MAX + 200}
        placeholder={t('flow.placeholder')} aria-label={t('flow.inputLabel')} disabled={!signedIn}
        enterkeyhint={finePointer ? 'send' : 'enter'} autocomplete="off" onkeydown={onkey}></textarea>
    </div>
    <button class="send" type="submit" aria-label={t('flow.send')} disabled={!canSend}><FlowIcon name="send" size={22} /></button>
  </form>
</div>

<ConfirmDialog bind:open={clearOpen} title={t('flow.clearTitle')} message={t('flow.clearMsg')}
  confirmLabel={t('flow.clearOk')} onconfirm={doClear} />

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
  .who small { display: block; font: 500 12px var(--sans); color: var(--on-sky); margin-top: 1px; }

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
  @media (prefers-reduced-motion: reduce) {
    .dots i { animation: none; opacity: .6; }
    .flow :global(.pop) { animation: none; }
  }

  .err { align-self: stretch; padding: 14px 16px; border-radius: var(--r-md); background: var(--tile); }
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

  /* campo + invio: sopra la barra in basso; con la tastiera aperta la barra sparisce e il campo le sta sopra */
  .comp {
    position: relative; z-index: 6; flex: none; display: flex; gap: 8px; align-items: flex-end;
    padding: 6px max(14px, calc((100% - 728px) / 2)) calc(var(--tabbar-h) + var(--tabbar-gap) + 12px);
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

  :global(html.flow-kb nav.tb) { visibility: hidden; }
</style>
