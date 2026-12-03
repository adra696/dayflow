<script>
  // Barra in basso "capsula + tondo" (spike/home.html): capsula in vetro con Oggi · Pianifica · Discover · Calendario,
  // tondo a destra che apre un piccolo menu con le schermate secondarie (Allenamento, Flow).
  // Moduli spenti (lib/features.js): le loro voci non ci sono; senza voci secondarie il tondo sparisce.
  import { tick } from 'svelte';
  import { t } from '../../i18n/index.js';
  import { MAIN_ROUTES, MORE_ROUTES, href } from '../../lib/router.js';
  import Icon from '../Icon.svelte';

  let { current = 'oggi' } = $props();

  let menuOpen = $state(false);
  let moreBtn = $state();
  let menuEl = $state();
  const onMore = $derived(MORE_ROUTES.includes(current));

  async function openMenu() {
    menuOpen = true;
    await tick();
    menuEl?.querySelector('a')?.focus();
  }
  function closeMenu(restore = true) {
    if (!menuOpen) return;
    menuOpen = false;
    if (restore) moreBtn?.focus();
  }
  function toggleMenu() { menuOpen ? closeMenu() : openMenu(); }

  function onMenuKey(e) {
    const items = [...menuEl.querySelectorAll('a')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (e.key === 'Tab') closeMenu(false);
  }

  function onDocPointer(e) {
    if (!menuOpen) return;
    if (menuEl?.contains(e.target) || moreBtn?.contains(e.target)) return;
    closeMenu(false);
  }
</script>

<svelte:document onpointerdown={onDocPointer} />

<nav class="tb" aria-label={t('nav.label')}>
  <div class="tb-pill">
    {#each MAIN_ROUTES as id (id)}
      <a class="tb-i" class:cur={current === id} href={href(id)} aria-current={current === id ? 'page' : undefined}>
        <Icon name={id} stroke={current === id ? 2 : 1.7} />
        <span>{t('nav.' + id)}</span>
      </a>
    {/each}
  </div>

  {#if MORE_ROUTES.length}
  <div class="more-wrap">
    {#if menuOpen}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div class="menu" id="tb-menu" role="menu" tabindex="-1" aria-label={t('nav.moreMenu')} bind:this={menuEl} onkeydown={onMenuKey}>
        {#each MORE_ROUTES as id (id)}
          <a class="mi" class:cur={current === id} role="menuitem" href={href(id)}
            aria-current={current === id ? 'page' : undefined} onclick={() => closeMenu(false)}>
            <Icon name={id} size={22} />
            <span>{t('nav.' + id)}</span>
          </a>
        {/each}
      </div>
    {/if}
    <button class="tb-more" class:cur={onMore} type="button" bind:this={moreBtn} onclick={toggleMenu}
      aria-label={t('nav.more')} aria-haspopup="menu" aria-expanded={menuOpen} aria-controls={menuOpen ? 'tb-menu' : undefined}>
      <Icon name="more" />
    </button>
  </div>
  {/if}
</nav>

<style>
  .tb {
    position: fixed; z-index: 40;
    left: calc(14px + var(--safe-left)); right: calc(14px + var(--safe-right)); bottom: var(--tabbar-gap);
    max-width: 480px; margin: 0 auto;
    display: flex; gap: 10px; align-items: center; justify-content: center;
  }
  .tb-pill, .tb-more, .menu {
    background: var(--bar-bg);
    -webkit-backdrop-filter: blur(22px) saturate(1.6); backdrop-filter: blur(22px) saturate(1.6);
    box-shadow: var(--bar-shadow), inset 0 0 0 1px var(--bar-edge);
  }
  .tb-pill { flex: 1; display: flex; justify-content: space-around; align-items: center; height: var(--tabbar-h); border-radius: 32px; padding: 0 5px; min-width: 0; }
  .tb-i {
    color: var(--ink3); font: 500 11px var(--sans);
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
    flex: 1; height: 54px; min-width: 0; border-radius: 27px;
    transition: background .2s, color .2s;
  }
  .tb-i span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tb-i.cur { color: var(--acc); background: var(--acc-soft); }
  .tb-i.cur :global(svg .fill) { opacity: .22; }

  .more-wrap { position: relative; flex: none; }
  .tb-more { width: var(--tabbar-h); height: var(--tabbar-h); border-radius: 50%; color: var(--ink2); display: grid; place-items: center; }
  .tb-more.cur { color: var(--acc); }
  .tb-more[aria-expanded='true'] { color: var(--acc); }

  .menu {
    position: absolute; right: 0; bottom: calc(100% + 10px);
    min-width: 200px; padding: 6px; border-radius: 22px;
    display: flex; flex-direction: column; gap: 2px;
    transform-origin: bottom right; animation: pop .18s var(--ease-out);
  }
  .mi {
    display: flex; align-items: center; gap: 12px; min-height: 48px; padding: 0 14px; border-radius: 16px;
    color: var(--ink); font: 500 15px var(--sans);
  }
  .mi :global(svg) { color: var(--ink2); }
  .mi:hover { background: var(--tile); }
  .mi.cur { background: var(--acc-soft); color: var(--acc); }
  .mi.cur :global(svg) { color: var(--acc); }
  .mi.cur :global(svg .fill) { opacity: .22; }
  @keyframes pop { from { opacity: 0; transform: translateY(6px) scale(.96); } }
</style>
