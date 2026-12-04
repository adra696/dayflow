<script>
  // Articolo (spike/discover-d2e.html): foglio dal basso senza titolo né badge, solo ✕ in testa e testo che sfuma sotto;
  // tirando giù in cima si chiude (BottomSheet). Barra fissa in fondo: campo "Chiedi su questa notizia…" + cuffie (Ascolta)
  // + campanella (Segui la storia). Testo in streaming dalla Edge Function (lib/discover-data.js); le risposte della chat
  // compaiono in fondo all'articolo.
  import { tick } from 'svelte';
  import { t, locale } from '../../i18n/index.js';
  import { reducedMotion } from '../../lib/focus.js';
  import { toast } from '../../lib/toast.js';
  import {
    disc, article, cardOf, cardAge, closeArticle, retryArticle, askArticle, toggleListen, toggleFollow, isFollowed,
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
  const followed = $derived(($disc, card ? isFollowed(card.id) : false));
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
    else toast(r ? t('discover.listenOn') : t('discover.listenOff'), 1500);
  }
  async function onFollow() {
    if (!card) return;
    const r = await toggleFollow(card.id);
    toast(r === 'on' ? t('discover.followOn') : r === 'off' ? t('discover.followOff') : t('discover.followErr'), 2400);
  }
  const srcClick = () => { if (card) logEvent(card, 'open'); };
</script>

<BottomSheet bind:open label={t('discover.articleLabel')} onclose={closeArticle}>
  {#if card}
    <div class="ameta">{card.source}{#if srcs.length >= 2} · {t('discover.sources', { count: srcs.length })}{/if} · {ago}</div>
    {#if view.tldr.length}
      <div class="tldr"><b>{t('discover.tldr')}</b>
        <ul>{#each view.tldr as pt}<li>{pt}</li>{/each}</ul>
      </div>
    {/if}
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
      <button type="button" class="aic" class:on={followed} aria-pressed={followed} aria-label={followed ? t('discover.followed') : t('discover.follow')} onclick={onFollow}>
        <svg viewBox="0 0 24 24" fill={followed ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z" /><path d="M10.2 20a2 2 0 0 0 3.6 0" fill="none" /></svg>
      </button>
    </form>
  {/snippet}
</BottomSheet>

<style>
  .ameta { font-size: 13px; color: var(--ink3); }
  .tldr { background: var(--tile); border-radius: var(--r-md); padding: 14px 16px; margin: 14px 0 6px; }
  .tldr b { font: 500 17px var(--serif); display: block; margin-bottom: 6px; }
  .tldr ul { list-style: none; margin: 0; padding: 0; }
  .tldr li { font-size: 15px; line-height: 1.5; padding-left: 18px; position: relative; margin-top: 6px; }
  .tldr li::before { content: ''; position: absolute; left: 2px; top: 9px; width: 7px; height: 7px; border-radius: 50%; background: var(--acc); }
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

  @media (prefers-reduced-motion: reduce) { p.tail::after, .dots i { animation: none; } }
</style>
