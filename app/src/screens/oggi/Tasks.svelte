<script>
  // "Le tre cose": compiti non vuoti del giorno; quelli dal quarto in poi sotto "In più". Nessun compito = "Niente per oggi" + Scrivi.
  // Si spunta tenendo premuto. In Focus le voci fatte spariscono.
  import { t } from '../../i18n/index.js';
  import { href } from '../../lib/router.js';
  import { hold } from './hold.js';

  let { view, focus = false, onmark } = $props();

  const shown = $derived(focus ? view.tasks.filter(x => !x.fatto) : view.tasks);
  const main = $derived(shown.filter(x => !x.extra));
  const extra = $derived(shown.filter(x => x.extra));
  const none = $derived(view.tasks.length === 0);
</script>

{#if none}
  <h3>{t('oggi.tasks')}</h3>
  <div class="empty">
    <p>{t('oggi.emptyTitle')}</p>
    <a class="write" href={href('pianifica')}><span aria-hidden="true">✎</span> {t('oggi.write')}</a>
  </div>
{:else if shown.length}
  <h3>{t('oggi.tasks')}</h3>
  <div class="tasks">
    {#each main as x (x.i)}
      <button type="button" class="task" class:done={x.fatto} aria-pressed={x.fatto} aria-describedby="oggi-hold-hint"
        use:hold={node => onmark(node, 'task', x)}>
        <span class="num">{x.i + 1}</span><span class="t">{x.testo}</span>
      </button>
    {/each}
    {#if extra.length}
      <p class="xlabel">{t('oggi.tasksMore')}</p>
      {#each extra as x (x.i)}
        <button type="button" class="task extra" class:done={x.fatto} aria-pressed={x.fatto} aria-describedby="oggi-hold-hint"
          use:hold={node => onmark(node, 'task', x)}>
          <span class="num sm">{x.i + 1}</span><span class="t">{x.testo}</span>
        </button>
      {/each}
    {/if}
  </div>
{/if}

<style>
  h3 { font: 500 22px var(--serif); margin: 12px 0 12px; display: flex; align-items: baseline; gap: 10px; }

  .tasks { background: var(--card); border: 1px solid var(--card-edge); border-radius: var(--r-md); padding: 0 16px; }
  .task + .task, .xlabel + .task { border-top: 1px solid var(--line); }
  .task {
    display: flex; align-items: center; gap: 14px; width: 100%; padding: 10px 0; font-size: 16px; min-height: 52px;
    text-align: left; transition: transform .12s;
  }
  .task:global(.pressing) { transform: scale(.96); transition: transform .28s ease-out; }
  .num {
    position: relative; overflow: hidden; width: 34px; height: 34px; border-radius: 50%; background: var(--tile); color: var(--acc);
    display: grid; place-items: center; font: 500 17px var(--serif); flex: none;
  }
  /* riempimento durante la pressione */
  .num::after { content: ''; position: absolute; inset: 0; background: var(--acc); opacity: .35; transform: scaleY(0); transform-origin: bottom; }
  :global(.pressing) .num::after { transform: scaleY(1); transition: transform .28s linear; }
  .done .num, :global(.exiting) .num { background: var(--acc); color: var(--on-acc); }
  .done .t, :global(.exiting) .t { color: var(--ink3); text-decoration: line-through; text-decoration-color: var(--acc); }
  .t { overflow-wrap: anywhere; }

  /* cose in più: secondarie, numero piccolo e chiaro (centrato nello spazio del numero grande) */
  .xlabel { font-size: 12px; font-weight: 500; color: var(--ink3); padding-top: 12px; border-top: 1px solid var(--line); }
  .num.sm { width: 28px; height: 28px; margin: 0 3px; font-size: 14px; color: var(--ink3); }
  .extra .t { color: var(--ink2); }

  .empty { background: var(--card); border: 1px solid var(--card-edge); border-radius: var(--r-md); padding: 22px 16px; text-align: center; }
  .empty p { font: 400 19px var(--serif); color: var(--ink2); }
  .write {
    margin-top: 12px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 44px;
    background: var(--ink); color: var(--paper); border-radius: var(--r-full); padding: 0 20px; font-weight: 600; font-size: 15px;
  }
</style>
