<script>
  // Card del recap della sera in cima a Oggi (lib/sera-data.js cardVisible): tre numeri e "Apri il recap" → #/sera.
  import { t } from '../../i18n/index.js';
  import { href } from '../../lib/router.js';

  let { view } = $props();
</script>

<section class="eve" aria-labelledby="eve-k">
  <p class="k" id="eve-k">{t('sera.cardKicker')}</p>
  <div class="nums">
    <div><b>{view.doneCount}</b><span>{t('sera.nDone', { count: view.doneCount })}</span></div>
    <div><b>{view.habitsDone}/{view.habitsTotal}</b><span>{t('sera.nHabits')}</span></div>
    <div><b>{view.openCount}</b><span>{t('sera.nOpen', { count: view.openCount })}</span></div>
  </div>
  <a class="open" href={href('sera')}>{t('sera.cardOpen')}</a>
</section>

<style>
  .eve { margin: 16px 0 8px; padding: 16px 18px 18px; border-radius: var(--r-md); background: var(--card); border: 1px solid var(--card-edge); color: var(--ink); }
  .k { margin: 0; font: 600 12px var(--sans); letter-spacing: .6px; text-transform: uppercase; color: var(--ink2); }
  .nums { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin: 12px 0 14px; }
  .nums b { display: block; font: 500 32px/1 var(--serif); letter-spacing: -.8px; }
  .nums span { display: block; margin-top: 5px; font: 500 12px var(--sans); color: var(--ink2); }
  .open {
    display: flex; align-items: center; justify-content: center; min-height: 48px; border-radius: var(--r-full);
    background: var(--acc); color: var(--on-acc); font: 600 15px var(--sans); text-decoration: none;
    transition: transform .15s var(--ease-out);
  }
  .open:active { transform: scale(.98); }
</style>
