<script>
  // Discover (spike/discover-d2e.html): reel a schede piene di testo (scroll-snap verticale), capsula argomenti in alto,
  // colonna azioni dentro ogni scheda. Tocco su titolo/riassunto = articolo (foglio dal basso), doppio tocco = 👍.
  // Dati: lib/discover-data.js (cloud: feed_items, feed_events, Edge Function). Misure e sfumature copiate dallo spike.
  import { onMount, tick } from 'svelte';
  import { t, locale } from '../i18n/index.js';
  import { reducedMotion } from '../lib/focus.js';
  import { href } from '../lib/router.js';
  import { toast } from '../lib/toast.js';
  import {
    disc, viewItems, topicOf, cardAge, discoverShow, loadFeed, loadMore, selectTopic, nearEnd, voteCard, likeByDoubleTap,
    dismissCard, postponeCard, loadFeed as reloadFeed, toggleSaved, trackView, initDiscoverEvents, openArticle, toggleFollow, isFollowed, stopSpeech,
    feedCardSources,
  } from '../lib/discover-data.js';
  import Icon from '../components/Icon.svelte';
  import Article from './discover/Article.svelte';
  import Topics from './discover/Topics.svelte';

  const items = $derived(viewItems($disc));
  const saved = $derived($disc.topic === 'saved');
  const topicLabel = $derived.by(() => {
    if ($disc.topic === 'all') return t('discover.all');
    if ($disc.topic === 'saved') return t('discover.saved');
    const x = topicOf($disc.topic);
    return `${x.emoji} ${x.label}`;
  });
  const showEnd = $derived($disc.status === 'ready' && (!saved || items.length === 0));

  let dropOpen = $state(false);
  let topicsOpen = $state(false);
  let feedEl = $state();
  let undo = $state(null);          // { msg, run } mentre "Annulla" è disponibile (5 s)
  let undoTimer = null;
  let out = $state([]);             // chiavi delle schede che stanno uscendo (animazione)

  onMount(() => {
    discoverShow();
    const stop = initDiscoverEvents();
    return () => { stop(); stopSpeech(); clearTimeout(undoTimer); clearTimeout(readTimer); };
  });

  // ── Età: "2 h fa" con Intl ──
  const rtf = $derived(new Intl.RelativeTimeFormat(locale(), { numeric: 'auto', style: 'short' }));
  const ago = c => { const a = cardAge(c); return rtf.format(a.n, a.unit); };

  // ── Riassunto: occupa lo spazio sotto il titolo, pieno in alto e stretto solo accanto alla colonna azioni; troncato con "…" ──
  function fit(sl, p0) {
    let p = p0;
    const run = () => {
      const wrap = sl.querySelector('.sumwrap'), sum = sl.querySelector('.sum'), sh = sl.querySelector('.shape'), col = sl.querySelector('.col');
      if (!wrap || !sum || !sh || !col) return;
      sum.textContent = p.text;
      const H = wrap.clientHeight;
      if (!H || !p.text) return;
      const top = Math.max(0, Math.min(H, col.getBoundingClientRect().top - wrap.getBoundingClientRect().top - 6));
      sh.style.marginTop = top + 'px'; sh.style.height = (H - top) + 'px';
      const words = p.text.split(' '), fits = c => { sum.textContent = c; return sum.offsetHeight <= H; };
      if (fits(p.text)) return;
      let lo = 1, hi = words.length - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (fits(words.slice(0, m).join(' ') + '…')) lo = m; else hi = m - 1; }
      sum.textContent = words.slice(0, lo).join(' ').replace(/[,;:.\s]+$/, '') + '…';
    };
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(run) : null;
    const wrap = sl.querySelector('.sumwrap');
    if (ro && wrap) ro.observe(wrap);
    run();
    document.fonts?.ready.then(run);
    return { update(n) { p = n; run(); }, destroy() { ro?.disconnect(); } };
  }

  // ── Viste: una scheda è "vista" se resta ≥ 1,5 s con il 60% visibile (eventi in lib) ──
  let io = null;
  function ioFor(root) {
    if (io || !root || typeof IntersectionObserver !== 'function') return io;
    io = new IntersectionObserver(entries => {
      entries.forEach(e => {
        const id = e.target.dataset.id, key = e.target.dataset.key;
        if (!id) return;
        if (!saved) trackView(id, e.isIntersecting);
        if (e.isIntersecting) { const i = items.findIndex(x => x.key === key); if (i >= 0) nearEnd(items.length - 1 - i); }
      });
    }, { root, threshold: 0.6 });
    return io;
  }
  function watch(sl) {
    const o = ioFor(sl.closest('.feed'));
    o?.observe(sl);
    return { destroy() { o?.unobserve(sl); if (sl.dataset.id) trackView(sl.dataset.id, false); } };
  }
  $effect(() => () => { io?.disconnect(); io = null; });

  // ── Pull-to-refresh (D8): tirando giù oltre la prima card (feed in cima, solo touch) compare l'indicatore;
  // rilasciando oltre PTR_PX il pool si ricarica. Blocco direzione a 6px, preventDefault solo dopo il blocco. ──
  const PTR_PX = 70;
  let ptr = $state({ y: 0, on: false, busy: false });
  const ptrS = { y0: null, on: false };
  function ptrStart(e) {
    if (e.touches.length !== 1 || ptr.busy || feedEl.scrollTop > 0 || $disc.status === 'loading') { ptrS.y0 = null; return; }
    ptrS.y0 = e.touches[0].clientY; ptrS.x0 = e.touches[0].clientX; ptrS.on = false;
  }
  function ptrMove(e) {
    if (ptrS.y0 === null) return;
    const d = e.touches[0].clientY - ptrS.y0;
    if (!ptrS.on) {
      if (Math.abs(d) < 6 && Math.abs(e.touches[0].clientX - ptrS.x0) < 6) return;
      if (d > 0 && feedEl.scrollTop <= 0 && d > Math.abs(e.touches[0].clientX - ptrS.x0)) { ptrS.on = true; ptrS.y0 = e.touches[0].clientY - 6; }
      else { ptrS.y0 = null; return; }
    }
    e.preventDefault();
    ptr = { ...ptr, on: true, y: Math.min(110, Math.max(0, (e.touches[0].clientY - ptrS.y0) * 0.55)) };
  }
  async function ptrEnd() {
    const go = ptrS.on && ptr.y >= PTR_PX * 0.55;
    ptrS.y0 = null; ptrS.on = false;
    if (!go) { ptr = { y: 0, on: false, busy: false }; return; }
    ptr = { y: 44, on: false, busy: true };
    try { await reloadFeed(); } finally { ptr = { y: 0, on: false, busy: false }; }
    if (feedEl) feedEl.scrollTop = 0;
  }
  function ptrBind(node) {
    node.addEventListener('touchstart', ptrStart, { passive: true });
    node.addEventListener('touchmove', ptrMove, { passive: false });
    node.addEventListener('touchend', ptrEnd);
    node.addEventListener('touchcancel', ptrEnd);
    return { destroy() {
      node.removeEventListener('touchstart', ptrStart); node.removeEventListener('touchmove', ptrMove);
      node.removeEventListener('touchend', ptrEnd); node.removeEventListener('touchcancel', ptrEnd);
    } };
  }

  // ── Tocchi ──
  let lastTap = 0, lastKey = '', readTimer = 0;
  function onFeedClick(e) {
    const slide = e.target.closest('.slide');
    if (!slide || !slide.dataset.id) return;
    if (e.target.closest('button, a')) return;
    const id = slide.dataset.id, key = slide.dataset.key, now = Date.now(), zone = e.target.closest('.readzone');
    if (now - lastTap < 320 && lastKey === key) {
      lastTap = 0; clearTimeout(readTimer);
      likeByDoubleTap(id); burst(slide, e);
      return;
    }
    lastTap = now; lastKey = key;
    // un tocco su titolo/riassunto apre l'articolo dopo 330 ms: se arriva il secondo tocco è un 👍
    clearTimeout(readTimer);
    if (zone) readTimer = setTimeout(() => openArticle(id), 330);
  }
  // doppio tocco = Piace: il pollice del tasto esce dal punto toccato con un rimbalzo + 10 scintille (spike/like-burst.html, opzione A)
  const THUMB = '<path class="fill" d="M7 11l3.2-6.4a1.8 1.8 0 0 1 3.4 1V9h5a1.8 1.8 0 0 1 1.8 2.1l-1.1 6.4a2.4 2.4 0 0 1-2.4 2H7z"/><path d="M7 11v9H4.5a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1H7zm0 0l3.2-6.4a1.8 1.8 0 0 1 3.4 1V9h5a1.8 1.8 0 0 1 1.8 2.1l-1.1 6.4a2.4 2.4 0 0 1-2.4 2H7"/>';
  function burst(slide, e) {
    const card = slide.querySelector('.card'), btn = slide.querySelector('.col .ac');
    if (!card) return;
    const r = card.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, still = reducedMotion();
    const place = (el, w) => { el.style.left = (x - w / 2) + 'px'; el.style.top = (y - w / 2) + 'px'; card.appendChild(el); return el; };
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'burst'); svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.7');
    svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
    svg.innerHTML = THUMB;
    place(svg, 96).animate(still
      ? [{ opacity: 0 }, { opacity: 1, offset: .3 }, { opacity: 1, offset: .7 }, { opacity: 0 }]
      : [
        { transform: 'scale(.2) rotate(-25deg)', opacity: 0 },
        { transform: 'scale(1.18) rotate(6deg)', opacity: 1, offset: .35 },
        { transform: 'scale(1) rotate(0deg)', opacity: 1, offset: .6 },
        { transform: 'translateY(-14px) scale(.9)', opacity: 0 },
      ], { duration: 720, easing: 'cubic-bezier(.2,.9,.3,1)', fill: 'forwards' });
    setTimeout(() => svg.remove(), 800);
    if (!still) {
      for (let i = 0; i < 10; i++) {
        const d = document.createElement('i'), w = i % 2 ? 5 : 8;
        d.className = 'spark'; d.style.width = d.style.height = w + 'px';
        if (i % 3 === 0) d.style.background = 'color-mix(in srgb, var(--acc) 55%, white)';
        const a = (i / 10) * Math.PI * 2 + (Math.random() - .5) * .4, dist = 62 + Math.random() * 24;
        place(d, w).animate([
          { transform: 'translate(0,0) scale(.4)', opacity: 0 },
          { transform: `translate(${Math.cos(a) * dist * .55}px,${Math.sin(a) * dist * .55}px) scale(1)`, opacity: 1, offset: .3 },
          { transform: `translate(${Math.cos(a) * dist}px,${Math.sin(a) * dist}px) scale(.2)`, opacity: 0 },
        ], { duration: 620, delay: 90, easing: 'cubic-bezier(.15,.7,.3,1)', fill: 'both' });
        setTimeout(() => d.remove(), 800);
      }
      btn?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 320, easing: 'cubic-bezier(.3,1.6,.5,1)' });
    }
  }
  function showUndo(msg, run) {
    clearTimeout(undoTimer);
    undo = { msg, run };
    undoTimer = setTimeout(() => { undo = null; }, 5000);
  }
  function doUndo() { const u = undo; clearTimeout(undoTimer); undo = null; u?.run(); }

  function onUp(it) {
    voteCard(it.id, 'up');
  }
  function onDown(it) {
    const ids = [it.key, it.id, it.id + '~dopo'];
    out = ids;
    setTimeout(() => {
      const run = dismissCard(it.id);
      out = [];
      if (run) showUndo(t('discover.lessToast'), run);
    }, reducedMotion() ? 0 : 300);
  }
  function onSave(it) {
    toggleSaved(it.id);
  }
  async function onFollow(it) {
    const r = await toggleFollow(it.id);
    if (r !== 'on' && r !== 'off') toast(t('discover.followErr'), 2400);
  }
  function onLater(it) {
    if (it.copy) return;
    postponeCard(it.id, it.copy);
  }

  async function pick(id) {
    dropOpen = false;
    selectTopic(id);
    await tick();
    if (feedEl) feedEl.scrollTop = 0;
  }
  async function moreNews() {
    const n = await loadMore();
    if (!n) toast(t('discover.noMore'), 2000);
  }
  function onKey(e) {
    if (e.key === 'Escape' && dropOpen) { dropOpen = false; e.stopPropagation(); }
  }
</script>

<svelte:window onkeydown={onKey} />

<!-- titolo grande a sinistra (stile iOS) = argomento attuale; toccandolo si apre la lista degli argomenti -->
<button class="topcap" type="button" aria-expanded={dropOpen} aria-haspopup="true" aria-controls="disc-drop" onclick={() => (dropOpen = !dropOpen)}>
  <span>{topicLabel}</span><span class="car" aria-hidden="true">▾</span>
</button>
<a class="gear" href={href('impostazioni')} aria-label={t('nav.settings')}><Icon name="gear" size={22} /></a>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="tscrim" class:open={dropOpen} onclick={() => (dropOpen = false)} aria-hidden="true"></div>
<div class="tdrop" class:open={dropOpen} id="disc-drop" role="dialog" aria-label={t('discover.topics')} inert={!dropOpen}>
  <div class="chips">
    <button class="chip" class:on={$disc.topic === 'all'} type="button" onclick={() => pick('all')}><span>{t('discover.all')}</span></button>
    {#each $disc.topics as tp (tp.id)}
      <button class="chip" class:on={$disc.topic === tp.id} type="button" onclick={() => pick(tp.id)}><span>{tp.emoji} {tp.label}</span></button>
    {/each}
    <button class="chip" class:on={saved} type="button" onclick={() => pick('saved')}><span>{t('discover.saved')}</span></button>
    <button class="chip" type="button" onclick={() => { dropOpen = false; topicsOpen = true; }}><span>{t('discover.edit')}</span></button>
  </div>
</div>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions, a11y_no_noninteractive_element_interactions -->
<div class="ptr" class:drag={ptr.on} style:transform={`translate(-50%, ${ptr.y}px)`} style:opacity={Math.min(1, ptr.y / 30)} role="status" aria-live="polite">
  {#if ptr.busy || ptr.on}
    <!-- frecce a cerchio: girano col dito mentre tiri, poi continuano a girare finché carica -->
    <svg class="ptr-ic" class:spin={ptr.busy} class:ready={!ptr.busy && ptr.y >= PTR_PX * 0.55} style:transform={ptr.busy ? null : `rotate(${ptr.y * 4}deg)`}
      viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M20 12a8 8 0 0 1-13.7 5.6" /><path d="M4 12a8 8 0 0 1 13.7-5.6" /><path d="M17.7 2.5v4h-4" /><path d="M6.3 21.5v-4h4" />
    </svg>
    <span class="sr-only">{ptr.busy ? t('discover.ptrBusy') : ptr.y >= PTR_PX * 0.55 ? t('discover.ptrRelease') : t('discover.ptrPull')}</span>
  {/if}
</div>

<div class="feed" bind:this={feedEl} use:ptrBind onclick={onFeedClick} role="feed" aria-label={t('discover.feedLabel')} aria-busy={$disc.status === 'loading'}>
  <div class="feedpad"></div>
  {#if $disc.status === 'loading' || $disc.status === 'idle'}
    <div class="slide"><div class="card endcard">
      <div class="big" aria-hidden="true">📰</div>
      <p role="status">{t('discover.loading')}</p>
    </div></div>
  {:else if $disc.status === 'error' || $disc.status === 'out' || $disc.status === 'empty'}
    <div class="slide"><div class="card endcard">
      <div class="big" aria-hidden="true">{$disc.status === 'empty' ? '☕' : '☁️'}</div>
      <h2>{$disc.status === 'empty' ? t('discover.emptyTitle') : $disc.status === 'out' ? t('discover.outTitle') : t('discover.errTitle')}</h2>
      <p>{$disc.status === 'empty' ? t('discover.emptyText') : $disc.status === 'out' ? t('discover.outText') : t($disc.error ? $disc.error.key : 'discover.err.generic', $disc.error ? $disc.error.params : {})}</p>
      {#if $disc.status !== 'out'}<button class="more" type="button" onclick={loadFeed}>{t('discover.retry')}</button>{/if}
    </div></div>
  {:else}
    {#each items as it (it.key)}
      {@const c = it.card}
      {@const nsrc = feedCardSources(c).length}
      {@const v = $disc.votes[it.id]}
      {@const isSaved = $disc.saved.some(x => x.id === it.id)}
      {@const lat = it.copy || $disc.later.includes(it.id)}
      {@const fol = ($disc, isFollowed(it.id))}
      <div class="slide" class:out={out.includes(it.key)} data-id={it.id} data-key={it.key} use:watch use:fit={{ text: c.summary }}>
        <article class="card">
          <div class="toprow">
            <span class="badge">{topicOf(c.topicId).emoji} {topicOf(c.topicId).label}</span>
            {#if c.followId}<span class="upd">{t('discover.update')}</span>{/if}
            {#if it.copy}<span class="upd">{t('discover.postponed')}</span>
            {:else if c.old}<span class="upd">{t(c.old === 'seen' ? 'discover.oldSeen' : 'discover.oldOlder')}</span>{/if}
          </div>
          <h2 class="readzone">{c.title}</h2>
          <div class="sumwrap"><i class="shape"></i><p class="sum readzone"></p></div>
          <button class="more-read" type="button" onclick={() => openArticle(it.id)}>{t('discover.read')}</button>
          <div class="meta"><span>{c.source}</span>{#if nsrc >= 2}<span>·</span><span class="nsrc">{t('discover.sources', { count: nsrc })}</span>{/if}<span>·</span><span>{ago(c)}</span></div>
        </article>
        <div class="col">
          <button class="ac" class:on={v === 'up'} type="button" aria-pressed={v === 'up'} aria-label={t('discover.like')} onclick={() => onUp(it)}>
            <span class="g"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="fill" d="M7 11l3.2-6.4a1.8 1.8 0 0 1 3.4 1V9h5a1.8 1.8 0 0 1 1.8 2.1l-1.1 6.4a2.4 2.4 0 0 1-2.4 2H7z" /><path d="M7 11v9H4.5a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1H7zm0 0l3.2-6.4a1.8 1.8 0 0 1 3.4 1V9h5a1.8 1.8 0 0 1 1.8 2.1l-1.1 6.4a2.4 2.4 0 0 1-2.4 2H7" /></svg></span>
          </button>
          <button class="ac" type="button" aria-label={t('discover.less')} onclick={() => onDown(it)}>
            <span class="g"><svg viewBox="0 0 24 24" style="transform: scaleY(-1)" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="fill" d="M7 11l3.2-6.4a1.8 1.8 0 0 1 3.4 1V9h5a1.8 1.8 0 0 1 1.8 2.1l-1.1 6.4a2.4 2.4 0 0 1-2.4 2H7z" /><path d="M7 11v9H4.5a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1H7zm0 0l3.2-6.4a1.8 1.8 0 0 1 3.4 1V9h5a1.8 1.8 0 0 1 1.8 2.1l-1.1 6.4a2.4 2.4 0 0 1-2.4 2H7" /></svg></span>
          </button>
          <button class="ac" class:on={isSaved} type="button" aria-pressed={isSaved} aria-label={t('discover.save')} onclick={() => onSave(it)}>
            <span class="g"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="fill" d="M6.5 3.5h11a1 1 0 0 1 1 1V21l-6.5-4.5L5.5 21V4.5a1 1 0 0 1 1-1z" /><path d="M6.5 3.5h11a1 1 0 0 1 1 1V21l-6.5-4.5L5.5 21V4.5a1 1 0 0 1 1-1z" /></svg></span>
          </button>
          <button class="ac" class:on={fol} type="button" aria-pressed={fol} aria-label={fol ? t('discover.followed') : t('discover.follow')} onclick={() => onFollow(it)}>
            <span class="g"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="fill" d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z" /><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9zM10.2 20a2 2 0 0 0 3.6 0" /></svg></span>
          </button>
          <button class="ac" class:on={lat} type="button" aria-pressed={lat} aria-label={t('discover.later')} onclick={() => onLater(it)}>
            <span class="g"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="fill" d="M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 0 0 0-17z" /><path d="M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 0 0 0-17zM12 7.8V12l3 1.8" /></svg></span>
          </button>
        </div>
      </div>
    {/each}
    {#if showEnd}
      <div class="slide"><div class="card endcard">
        <div class="big" aria-hidden="true">{saved ? '📌' : '☕'}</div>
        <h2>{saved ? t('discover.noSavedTitle') : t('discover.endTitle')}</h2>
        <p>{saved ? t('discover.noSavedText') : t('discover.endText')}</p>
        {#if !saved}
          <button class="more" type="button" disabled={$disc.moreBusy} onclick={moreNews}>{$disc.moreBusy ? t('discover.searching') : t('discover.moreNews')}</button>
          {#if $disc.moreErr}<p class="empty" role="alert">{t($disc.moreErr.key, $disc.moreErr.params)}</p>{/if}
        {/if}
      </div></div>
    {/if}
  {/if}
</div>

{#if undo}
  <div class="utoast" role="status">
    <span>{undo.msg}</span>
    <button type="button" onclick={doUndo}>{t('common.cancel')}</button>
  </div>
{/if}

<Article />
<Topics bind:open={topicsOpen} />

<style>
  /* misure dallo spike: la barra di stato (54px) è la zona sicura, la capsula sta sotto, i primi ~66px dissolvono il testo che sale */
  .topcap, .gear, .feed, .tscrim, .tdrop, .utoast { --sb: max(var(--safe-top), 24px); --pad: calc(var(--sb) + 48px); --bt: calc(var(--tabbar-gap) + var(--tabbar-h)); }

  .topcap { position: fixed; top: var(--sb); left: calc(14px + var(--safe-left)); z-index: 43; height: 44px; max-width: calc(100% - 80px); padding: 0 8px; font: 600 26px/1 var(--serif); letter-spacing: -.01em; color: var(--ink); display: flex; align-items: center; gap: 8px; white-space: nowrap; }
  .topcap span:first-child { overflow: hidden; text-overflow: ellipsis; }
  .topcap .car { font: 500 15px var(--sans); color: var(--acc); transition: transform .2s; }
  .topcap[aria-expanded=true] .car { transform: rotate(180deg); }
  .gear { position: fixed; top: var(--sb); right: 10px; z-index: 43; width: 44px; height: 44px; display: grid; place-items: center; color: var(--ink2); }
  .tscrim { position: fixed; inset: 0; z-index: 41; background: rgba(43, 33, 28, .28); opacity: 0; pointer-events: none; transition: opacity .25s; }
  .tscrim.open { opacity: 1; pointer-events: auto; }
  .tdrop { position: fixed; top: 0; left: 0; right: 0; z-index: 42; max-width: 640px; margin: 0 auto; background: var(--paper); border-radius: 0 0 var(--r-lg) var(--r-lg); padding: calc(var(--sb) + 50px) 16px 18px; box-shadow: 0 16px 40px rgba(90, 45, 20, .22);
    transform: translateY(-104%); transition: transform .3s var(--ease-out), visibility 0s .3s; visibility: hidden; }
  .tdrop.open { transform: none; visibility: visible; transition: transform .3s var(--ease-out), visibility 0s; }
  .chips { display: flex; flex-wrap: wrap; gap: 0 6px; }
  .chip { position: relative; flex: none; height: 44px; padding: 0 14px; font: 500 13px var(--sans); color: var(--ink); white-space: nowrap; }
  .chip::before { content: ''; position: absolute; inset: 5px 0; border-radius: 999px; background: var(--tile); z-index: 0; transition: background .2s; }
  .chip span { position: relative; z-index: 1; }
  .chip.on::before { background: var(--ink); }
  .chip.on { color: var(--paper); }

  /* feed a schede a tutto schermo; sfumature in alto (sotto la capsula) e in basso (sopra la barra) */
  .feed { position: fixed; inset: 0; z-index: 1; max-width: 640px; margin: 0 auto; background: var(--paper); overflow-y: auto; scroll-snap-type: y mandatory; overscroll-behavior: contain; overflow-anchor: none; scrollbar-width: none; scroll-padding-top: var(--pad);
    --fade: linear-gradient(to bottom, transparent var(--sb), rgba(0, 0, 0, .1) calc(var(--sb) + 12px), rgba(0, 0, 0, .35) calc(var(--sb) + 24px), rgba(0, 0, 0, .7) calc(var(--sb) + 36px), #000 calc(var(--sb) + 50px),
      #000 calc(100% - var(--bt) - 14px), rgba(0, 0, 0, .7) calc(100% - var(--bt) - 6px), rgba(0, 0, 0, .35) calc(100% - var(--bt) + 4px), rgba(0, 0, 0, .1) calc(100% - var(--bt) + 16px), transparent calc(100% - var(--bt) + 28px));
    -webkit-mask-image: var(--fade); mask-image: var(--fade); }
  .ptr { position: fixed; top: calc(var(--sb) + 48px + 40px); left: 50%; z-index: 40; margin-top: -40px; width: 38px; height: 38px; border-radius: 50%; background: var(--tile); color: var(--ink2); display: grid; place-items: center; box-shadow: 0 2px 10px rgba(0,0,0,.08); pointer-events: none; opacity: 0; transition: transform .3s var(--ease-out), opacity .3s; --sb: max(var(--safe-top), 24px); }
  .ptr-ic { transition: color .15s; }
  .ptr-ic.ready { color: var(--acc); }
  .ptr-ic.spin { color: var(--acc); animation: ptr-spin .8s linear infinite; }
  @keyframes ptr-spin { to { transform: rotate(360deg); } }
  .ptr.drag { transition: none; }
  .ptr:empty { visibility: hidden; }
  .feed::-webkit-scrollbar { display: none; }
  .feedpad { height: var(--pad); }
  .slide { height: calc(100% - var(--pad) - var(--bt) + 6px); scroll-snap-align: start; scroll-snap-stop: always; padding: 4px 0 48px; position: relative; }
  .slide:last-child { height: calc(100% - var(--pad)); }
  .card { position: relative; height: 100%; background: var(--paper); padding: 0 22px 6px 22px; display: flex; flex-direction: column; justify-content: flex-start; overflow: hidden; user-select: none; }
  .toprow { display: flex; align-items: center; gap: 8px; min-height: 32px; }
  .badge { font: 500 12px var(--sans); background: var(--acc-soft); color: var(--acc); border-radius: 999px; padding: 6px 11px; white-space: nowrap; }
  .upd { font: 500 12px var(--sans); color: var(--ink2); background: var(--tile); border-radius: 999px; padding: 6px 10px; white-space: nowrap; }
  .readzone { cursor: pointer; }
  .card h2 { font: 400 26px/1.15 var(--serif); letter-spacing: -.5px; margin-top: 10px; flex: none; }
  .sumwrap { flex: 1 1 0; min-height: 0; margin-top: 12px; overflow: hidden; }
  .shape { float: right; width: 50px; height: 0; }
  .sum { font-size: 16px; line-height: 1.65; color: var(--ink2); margin: 0; }
  .more-read { align-self: flex-start; flex: none; height: 44px; padding: 0; font: 500 14px var(--sans); color: var(--acc); }
  .meta { flex: none; margin-top: 0; padding-right: 62px; font-size: 13px; color: var(--ink3); display: flex; gap: 6px; flex-wrap: wrap; }
  .nsrc { color: var(--ink2); font-weight: 500; }

  /* colonna azioni (reel): dentro ogni scheda, scorre con la notizia */
  .col { position: absolute; right: 10px; bottom: 18px; z-index: 3; display: flex; flex-direction: column; align-items: center; gap: 12px; }
  .ac { display: flex; flex-direction: column; align-items: center; width: 52px; color: var(--ink2); padding: 0; }
  .ac .g { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; background: color-mix(in srgb, var(--tile) 78%, transparent); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px); box-shadow: 0 4px 14px rgba(90, 45, 20, .12), inset 0 0 0 1px var(--bar-edge); transition: background .2s, color .2s, transform .15s; }
  .ac svg { width: 24px; height: 24px; }
  .ac.on { color: var(--acc); }
  .ac.on .g { background: var(--acc-soft); transform: scale(1.06); }
  .ac.on :global(svg .fill) { opacity: .55; }
  .ac :global(svg .fill) { opacity: .2; fill: currentColor; stroke: none; transition: opacity .2s; }

  /* doppio tocco: pollice + scintille creati da burst() (fuori dal markup → :global) */
  .card :global(.burst) { position: absolute; width: 96px; height: 96px; color: var(--acc); pointer-events: none; z-index: 2; filter: drop-shadow(0 6px 14px rgba(180, 96, 60, .35)); }
  .card :global(.burst .fill) { fill: currentColor; stroke: none; opacity: .85; }
  .card :global(.spark) { position: absolute; border-radius: 50%; background: var(--acc); pointer-events: none; z-index: 2; }

  /* ultima slide / stati */
  .endcard { padding-bottom: 98px; align-items: center; justify-content: center; text-align: center; gap: 6px; }
  .endcard .big { font-size: 52px; }
  .endcard h2 { font-size: 30px; margin: 6px 0 0; display: block; }
  .endcard p { color: var(--ink2); font-size: 15px; line-height: 1.5; max-width: 280px; }
  .endcard .more { margin-top: 16px; height: 48px; padding: 0 24px; border-radius: 999px; background: var(--ink); color: var(--paper); font: 600 15px var(--sans); }
  .endcard .more:disabled { opacity: .5; }
  .endcard .empty { font-size: 14px; }

  .slide.out { transition: opacity .3s, transform .3s; opacity: 0; transform: scale(.9); pointer-events: none; }

  /* "Annulla" per 5 secondi */
  .utoast { position: fixed; left: 50%; z-index: 121; bottom: calc(var(--bt) + 18px); transform: translateX(-50%); background: var(--ink); color: var(--paper); padding: 10px 6px 10px 16px; border-radius: 999px; font-size: 13px; display: flex; align-items: center; white-space: nowrap; max-width: calc(100vw - 24px); }
  .utoast button { height: 44px; margin: -10px 0 -10px 4px; padding: 0 12px; color: var(--acc-soft); font: 600 13px var(--sans); }

</style>
