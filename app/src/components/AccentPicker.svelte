<script>
  // Scelta dell'accento (spike/impostazioni.html .sws/.swb): campioni tondi 44px, gruppo radio accessibile, frecce per spostarsi.
  import { t } from '../i18n/index.js';
  import { ACCENTS, accent, setAccent } from '../lib/accent.js';
  import Icon from './Icon.svelte';

  let group = $state();

  function onKey(e) {
    const i = ACCENTS.indexOf($accent);
    let n = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % ACCENTS.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i - 1 + ACCENTS.length) % ACCENTS.length;
    if (n === null) return;
    e.preventDefault();
    setAccent(ACCENTS[n]);
    group.querySelectorAll('button')[n].focus();
  }
</script>

<div class="sws" role="radiogroup" aria-label={t('accent.label')} bind:this={group} onkeydown={onKey} tabindex="-1">
  {#each ACCENTS as a (a)}
    <button class="swb" class:sel={$accent === a} type="button" role="radio" aria-checked={$accent === a}
      tabindex={$accent === a ? 0 : -1} aria-label={t('accent.' + a)} style:--sw={`var(--acc-${a})`} onclick={() => setAccent(a)}>
      <Icon name="check" size={20} stroke={2.2} />
    </button>
  {/each}
</div>
<p class="swn">{t('accent.' + $accent)}</p>

<style>
  .sws { display: flex; gap: 14px; padding: 14px 0; flex-wrap: wrap; }
  .sws:focus { outline: none; }
  .swb { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; background: var(--sw); color: #fff; }
  .swb.sel { box-shadow: 0 0 0 3px var(--paper), 0 0 0 5px var(--sw); }
  .swb :global(svg) { opacity: 0; }
  .swb.sel :global(svg) { opacity: 1; }
  .swn { font: 500 17px var(--serif); border-top: 1px solid var(--line); padding: 12px 0; }
</style>
