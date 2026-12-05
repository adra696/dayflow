<script>
  // Articolo (spike/discover-d2e.html): foglio dal basso senza titolo né badge, solo ✕ in testa e testo che sfuma sotto;
  // tirando giù in cima si chiude (BottomSheet). Barra fissa in fondo: campo "Chiedi su questa notizia…" + cuffie (Ascolta)
  // + ⋮ (menu: Segui, Salva, Apri la fonte, Condividi, Riscrivi, Meno su «sottotema», Non mostrarmi <fonte>). Testo in streaming dalla Edge Function (lib/discover-data.js); le risposte della chat
  // compaiono in fondo all'articolo.
  import { tick } from 'svelte';
  import { t, locale } from '../../i18n/index.js';
  import { reducedMotion } from '../../lib/focus.js';
  import { toast } from '../../lib/toast.js';
  import {
    disc, article, cardOf, cardAge, closeArticle, retryArticle, regenArticle, askArticle, toggleListen, toggleFollow, isFollowed, toggleSaved,
    subLabel, isLessSub, toggleLessSub, mainSource, isSourceBlocked, toggleBlockSource,
    parseArticleText, logEvent, feedCardSources,
  } from '../../lib/discover-data.js';
  import BottomSheet from '../../components/ui/BottomSheet.svelte';

  let open = $state(false);
  $effect(() => { open = $article.open; });

  const card = $derived(($disc, $article.id ? cardOf($article.id) : null));
  const view = $derived.by(() => {
    if (!card) return { tldr: [], blocks: [] };
    const a = card.fullArticle;
    if (a) {
      const blocks = [];
      a.sections.forEach(s => {
        if (s.heading) blocks.push({ tag: 'h3', text: s.heading });
        s.paragraphs.forEach(p => blocks.push({ tag: 'p', text: p }));
      });
      return { tldr: (a.tldr || []).slice(0, 3), blocks };
    }
    if ($article.text) { const p = parseArticleText($article.text, $article.status !== 'streaming'); return { tldr: p.tldr.slice(0, 3), blocks: p.blocks }; }
    return { tldr: [], blocks: [] };
  });
  const streaming = $derived($article.status === 'streaming');
  const srcs = $derived(card ? feedCardSources(card) : []);
  const listening = $derived(card ? $disc.listening === card.id : false);
  const rtf = $derived(new Intl.RelativeTimeFormat(locale(), { numeric: 'auto', style: 'short' }));
  const ago = $derived.by(() => { if (!card) return ''; const a = cardAge(card); return rtf.format(a.n, a.unit); });

  let q = $state('');
  async function ask(e) {
    e.preventDefault();
    const text = q.trim();
    if (!text) return;
    q = '';
    await askArticle(text);
  }
  // l'ultima bolla della chat resta in vista
  let lastMsg = $state();
  $effect(() => {
    $article.chat.length; $article.chatBusy;
    tick().then(() => lastMsg?.scrollIntoView({ block: 'end', behavior: reducedMotion() ? 'auto' : 'smooth' }));
  });

  function onListen() {
    if (!card) return;
    const r = toggleListen(card.id);
    if (r === null) toast(t('discover.noSpeech'), 2200);
  }
  // ⋮ = menu "altro" (per ora solo Condividi; altre voci in futuro)
  let menuOpen = $state(false);
  let menuWrap = $state();
  function outside(e) { if (menuOpen && menuWrap && !menuWrap.contains(e.target)) menuOpen = false; }
  function menuKey(e) { if (menuOpen && e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); menuOpen = false; } }
  // le voci a interruttore lasciano il menu aperto: lo stato (✓) si vede subito, senza avvisi
  let ver = $state(0);
  const m = $derived.by(() => {
    ver; $disc;
    if (!card) return null;
    const src = mainSource(card.id), sub = subLabel(card.id);
    return {
      followed: card.db ? isFollowed(card.id) : null, saved: $disc.saved.some(x => x.id === card.id),
      src, sub, less: sub ? isLessSub(card.id) : false, blocked: src ? isSourceBlocked(card.id) : false,
    };
  });
  async function onFollow() {
    if (!card) return;
    const r = await toggleFollow(card.id);
    if (r !== 'on' && r !== 'off') toast(t('discover.followErr'), 2400);
  }
  function onSave() { if (card) { toggleSaved(card.id); ver++; } }
  function onLess() { if (card) { toggleLessSub(card.id); ver++; } }
  function onBlock() { if (card) { toggleBlockSource(card.id); ver++; } }
  function onRegen() { menuOpen = false; regenArticle(); }
  async function onShare() {
    menuOpen = false;
    if (!card) return;
    const url = card.url || '';
    if (navigator.share) {
      try { await navigator.share(url ? { title: card.title, url } : { title: card.title, text: `${card.title}

${card.summary || ''}` }); logEvent(card, 'share'); }
      catch (e) { if (e?.name !== 'AbortError') toast(t('discover.shareErr'), 2400); }
      return;
    }
    try { await navigator.clipboard.writeText(url ? `${card.title}
${url}` : `${card.title}

${card.summary || ''}`); logEvent(card, 'share'); toast(t('discover.copied'), 2000); }
    catch { toast(t('discover.shareErr'), 2400); }
  }
  const srcClick = () => { if (card) logEvent(card, 'open'); };
</script>

<svelte:window onpointerdown={outside} onkeydowncapture={menuKey} />

<BottomSheet bind:open label={t('discover.articleLabel')} onclose={closeArticle}>
  {#if card}
    <!-- titolo della notizia al posto del box "In 30 secondi" (ripeteva quasi sempre l'anteprima della scheda) -->
    <h2 class="atitle">{card.title}</h2>
    <div class="ameta">{card.source}{#if srcs.length >= 2} · {t('discover.sources', { count: srcs.length })}{/if} · {ago}</div>
    {#each view.blocks as b, i}
      {#if b.tag === 'h3'}<h3>{b.text}</h3>{:else}<p class="t" class:tail={streaming && i === view.blocks.length - 1}>{b.text}</p>{/if}
    {/each}
    {#if streaming && !view.blocks.length}
      <div class="sk" aria-hidden="true"><i style="width:90%"></i><i style="width:90%"></i><i style="width:70%"></i><i style="width:40%;margin-top:10px"></i><i style="width:90%"></i></div>
    {/if}
    {#if streaming}<p class="status" role="status">{t('discover.writing')}</p>{/if}
    {#if $article.status === 'error'}
      <p class="err" role="alert">{$article.error ? t($article.error.key, $article.error.params) : t('discover.err.generic')}</p>
      <button class="retry" type="button" onclick={retryArticle}>{t('discover.retry')}</button>
    {/if}
    {#if $article.status === 'idle' && !view.blocks.length}
      <button class="retry" type="button" onclick={retryArticle}>{t('discover.generate')}</button>
    {/if}

    {#if $article.chat.length || $article.chatBusy}
      <div class="chat" aria-live="polite">
        {#each $article.chat as m}
          {#if m.role === 'user'}<p class="you">{m.text}</p>
          {:else if m.error}<p class="bot err">{t(m.error.key, m.error.params)}</p>
          {:else}<p class="bot">{m.text}</p>{/if}
        {/each}
        {#if $article.chatBusy}<p class="bot dots" role="status" aria-label={t('discover.thinking')}><i></i><i></i><i></i></p>{/if}
        <span bind:this={lastMsg}></span>
      </div>
    {/if}

    {#if srcs.length}
      <div class="srcs"><h4>{t('discover.sourcesTitle')}</h4>
        {#each srcs as s}
          {#if s.url}<a href={s.url} target="_blank" rel="noopener noreferrer" onclick={srcClick}><span>{s.name || s.domain}</span><small>{s.domain} ↗</small></a>
          {:else}<span class="nolink"><span>{s.name || s.domain}</span></span>{/if}
        {/each}
      </div>
    {/if}
    {#if view.blocks.length && !streaming}
      <p class="disc">{card.url ? t('discover.disclaimerSrc', { source: card.source }) : t('discover.disclaimer')}</p>
    {/if}
  {/if}

  {#snippet footer()}
    <form class="abar" autocomplete="off" onsubmit={ask}>
      <input class="aask" type="text" bind:value={q} maxlength="600" placeholder={t('discover.ask')} aria-label={t('discover.askLabel')} enterkeyhint="send" />
      <button type="button" class="aic" class:on={listening} aria-pressed={listening} aria-label={listening ? t('discover.listenStop') : t('discover.listen')} onclick={onListen}>
        {#if listening}
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2" /></svg>
        {:else}
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14v-2a8 8 0 0 1 16 0v2" /><rect x="3" y="14" width="4.5" height="6" rx="1.6" /><rect x="16.5" y="14" width="4.5" height="6" rx="1.6" /></svg>
        {/if}
      </button>
      <div class="mwrap" bind:this={menuWrap}>
        <button type="button" class="aic" class:on={menuOpen} aria-haspopup="menu" aria-expanded={menuOpen} aria-label={t('discover.more')} onclick={() => (menuOpen = !menuOpen)}>
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5.5" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="12" cy="18.5" r="1.7" /></svg>
        </button>
        {#if menuOpen && m}
          <div class="amenu" role="menu">
            {#if m.followed !== null}
              <button type="button" role="menuitemcheckbox" aria-checked={m.followed} onclick={onFollow}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9zM10.2 20a2 2 0 0 0 3.6 0" /></svg><span>{t(m.followed ? 'discover.followed' : 'discover.follow')}</span>{#if m.followed}<svg class="chk" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>{/if}</button>
            {/if}
            <button type="button" role="menuitemcheckbox" aria-checked={m.saved} onclick={onSave}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3.5h11a1 1 0 0 1 1 1V21l-6.5-4.5L5.5 21V4.5a1 1 0 0 1 1-1z" /></svg><span>{t(m.saved ? 'discover.savedOn' : 'discover.save')}</span>{#if m.saved}<svg class="chk" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>{/if}</button>
            {#if m.src && m.src.url}
              <a role="menuitem" href={m.src.url} target="_blank" rel="noopener noreferrer" onclick={() => { srcClick(); menuOpen = false; }}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 4.5h6v6M19.5 4.5L11 13M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" /></svg><span>{t('discover.openSource', { source: m.src.label })}</span></a>
            {/if}
            <button type="button" role="menuitem" onclick={onShare}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3.5M8 7.5l4-4 4 4M8.5 10.5H6.5a1.5 1.5 0 0 0-1.5 1.5v7a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5h-2" /></svg><span>{t('discover.share')}</span></button>
            <button type="button" role="menuitem" disabled={streaming} onclick={onRegen}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4" /></svg><span>{t('discover.regen')}</span></button>
            {#if m.sub || m.src}<hr />{/if}
            {#if m.sub}
              <button type="button" role="menuitemcheckbox" aria-checked={m.less} onclick={onLess}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 0 0 0-17zM8 12h8" /></svg><span>{t('discover.lessSub', { sub: m.sub })}</span>{#if m.less}<svg class="chk" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>{/if}</button>
            {/if}
            {#if m.src}
              <button type="button" role="menuitemcheckbox" aria-checked={m.blocked} onclick={onBlock}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 0 0 0-17zM6 6l12 12" /></svg><span>{t('discover.blockSrc', { source: m.src.label })}</span>{#if m.blocked}<svg class="chk" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>{/if}</button>
            {/if}
          </div>
        {/if}
      </div>
    </form>
  {/snippet}
</BottomSheet>

<style>
  .atitle { font: 600 26px/1.2 var(--serif); letter-spacing: -.01em; color: var(--ink); margin: 0 0 10px; -webkit-user-select: text; user-select: text; }
  .ameta { font-size: 13px; color: var(--ink3); margin-bottom: 6px; }
  h3 { font: 500 21px/1.25 var(--serif); margin: 24px 0 8px; }
  p.t { font-size: 16px; line-height: 1.65; color: var(--ink); margin: 10px 0 0; }
  p.tail::after { content: ''; display: inline-block; width: 7px; height: 1em; margin-left: 3px; vertical-align: -2px; background: var(--acc); border-radius: 2px; animation: blink 1s steps(2) infinite; }
  @keyframes blink { 50% { opacity: 0; } }
  .sk { margin-top: 18px; display: flex; flex-direction: column; gap: 10px; }
  .sk i { display: block; height: 12px; border-radius: 6px; background: var(--tile); }
  .status { font-size: 13px; color: var(--ink3); margin: 14px 0 0; }
  .err { font-size: 14px; color: var(--alert); margin: 14px 0 0; }
  .retry { height: 44px; padding: 0 18px; margin-top: 8px; border-radius: 999px; background: var(--tile); color: var(--ink); font: 600 14px var(--sans); }

  .chat { margin-top: 22px; display: flex; flex-direction: column; gap: 10px; }
  .chat p { margin: 0; font-size: 15px; line-height: 1.55; white-space: pre-wrap; }
  .you { align-self: flex-end; max-width: 85%; background: var(--tile); border-radius: 18px 18px 6px 18px; padding: 9px 14px; }
  .bot { align-self: flex-start; max-width: 92%; color: var(--ink); }
  .bot.err { color: var(--alert); }
  .dots { display: flex; gap: 5px; padding: 8px 0; }
  .dots i { width: 7px; height: 7px; border-radius: 50%; background: var(--ink3); animation: dot 1s ease-in-out infinite; }
  .dots i:nth-child(2) { animation-delay: .15s; } .dots i:nth-child(3) { animation-delay: .3s; }
  @keyframes dot { 0%, 100% { opacity: .3; transform: translateY(0); } 50% { opacity: 1; transform: translateY(-3px); } }

  .srcs { margin-top: 26px; border-top: 1px solid var(--line); padding-top: 6px; }
  .srcs h4 { font: 500 12px var(--sans); color: var(--ink3); margin: 10px 0 2px; }
  .srcs a, .nolink { display: flex; align-items: center; min-height: 44px; font-size: 14px; color: var(--acc); border-bottom: 1px solid var(--line); gap: 6px; }
  .nolink { color: var(--ink2); }
  .srcs small { color: var(--ink3); font-size: 12px; margin-left: auto; }
  .disc { font-size: 12px; color: var(--ink3); margin: 16px 0 0; }

  /* barra fissa in fondo */
  .abar { display: flex; align-items: center; gap: 8px; }
  .aask { flex: 1; min-width: 0; height: 46px; border: 0; border-radius: 999px; background: var(--tile); color: var(--ink); font: 400 15px var(--sans); padding: 0 18px; outline: none; }
  .aask::placeholder { color: var(--ink3); }
  .aask:focus { box-shadow: 0 0 0 2px var(--acc-soft); }
  .aic { flex: none; width: 46px; height: 46px; border-radius: 50%; background: var(--tile); color: var(--ink2); display: grid; place-items: center; transition: background .15s, color .15s; }
  .aic svg { width: 21px; height: 21px; }
  .aic.on { background: var(--acc-soft); color: var(--acc); }
  .mwrap { position: relative; flex: none; }
  .amenu { position: absolute; right: 0; bottom: calc(100% + 8px); min-width: 220px; max-width: min(300px, calc(100vw - 32px)); background: var(--paper); border-radius: 16px; padding: 6px; box-shadow: 0 12px 32px rgba(90, 45, 20, .2), 0 0 0 1px rgba(90, 45, 20, .06); z-index: 5; animation: amenu .16s var(--ease-out); transform-origin: bottom right; }
  .amenu button, .amenu a { width: 100%; min-height: 44px; display: flex; align-items: center; gap: 12px; padding: 0 12px; border-radius: 10px; font: 500 15px var(--sans); color: var(--ink); text-align: left; text-decoration: none; }
  .amenu button:active, .amenu a:active { background: var(--tile); }
  .amenu button:disabled { opacity: .4; }
  .amenu span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .amenu .chk { width: 18px; height: 18px; color: var(--acc); }
  .amenu hr { border: 0; height: 1px; background: rgba(90, 45, 20, .1); margin: 4px 8px; }
  .amenu svg { flex: none; width: 20px; height: 20px; color: var(--ink2); }
  @keyframes amenu { from { opacity: 0; transform: scale(.92); } }
  @media (prefers-reduced-motion: reduce) { .amenu { animation: none; } }

</style>
