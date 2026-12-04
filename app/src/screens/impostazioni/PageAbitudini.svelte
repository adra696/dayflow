<script>
  // Abitudini e impegni: conteggi + scelta dell'icona di ogni abitudine (la gestione vera sta in Pianifica).
  import { t } from '../../i18n/index.js';
  import { dataVersion, activeHabits, setHabitEmoji } from '../../lib/data.js';
  import { habitCounts } from '../../lib/impostazioni-data.js';
  import { habitGlyph } from '../../lib/oggi-data.js';
  import ListGroup from '../../components/ui/ListGroup.svelte';
  import ListRow from '../../components/ui/ListRow.svelte';
  import BottomSheet from '../../components/ui/BottomSheet.svelte';

  const EMOJI = [
    '💧', '🏃', '🏋️', '💊', '🧴', '🚿', '📓', '📖', '🧘', '😴', '🚶', '🤸',
    '🥗', '📚', '🗣️', '📵', '🐕', '🧹', '🛒', '🪥', '☕', '🚫', '☀️', '🍎',
    '🥤', '🍽️', '🚴', '🏊', '⚽', '🎵', '🎨', '✍️', '💻', '📧', '📞', '💰',
    '🪴', '🌙', '❤️', '⭐', '🔥', '✅', '🧠', '🙏', '🦷', '🧼', '🛏️', '🎯',
  ];

  const n = $derived(($dataVersion, habitCounts()));
  const habits = $derived(($dataVersion, activeHabits().map(h => ({ id: h.id, nome: h.nome, glyph: habitGlyph(h), custom: !!h.emoji }))));

  let open = $state(false);
  let current = $state(null);

  function pick(h) { current = h; open = true; }
  function choose(e) {
    if (current) setHabitEmoji(current.id, e);
    open = false;
  }
</script>

<ListGroup title={t('impostazioni.abitudini.group')} foot={t('impostazioni.abitudini.note')}>
  <ListRow title={t('impostazioni.abitudini.habits')} value={String(n.habits)} />
  <ListRow title={t('impostazioni.abitudini.impegni')} value={String(n.impegni)} />
</ListGroup>

{#if habits.length}
  <ListGroup title={t('impostazioni.abitudini.icons')} foot={t('impostazioni.abitudini.iconsFoot')}>
    {#each habits as h (h.id)}
      <ListRow title={h.nome} icon={h.glyph} chevron onclick={() => pick(h)}
        value={h.custom ? '' : t('impostazioni.abitudini.auto')} aria-label={t('impostazioni.abitudini.pickFor', { nome: h.nome })} />
    {/each}
  </ListGroup>
{/if}

<BottomSheet bind:open label={t('impostazioni.abitudini.pickTitle')} height="auto">
  <h2 class="ttl">{current ? current.nome : ''}</h2>
  <div class="grid">
    {#each EMOJI as e (e)}
      <button type="button" class="cell" class:sel={current && current.glyph === e && current.custom} onclick={() => choose(e)}>{e}</button>
    {/each}
  </div>
  <button type="button" class="auto" onclick={() => choose(null)}>{t('impostazioni.abitudini.autoBtn')}</button>
</BottomSheet>

<style>
  .ttl { font: 600 17px var(--sans); color: var(--ink); margin: 0 0 14px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(48px, 1fr)); gap: 6px; }
  .cell {
    min-width: 44px; min-height: 44px; font-size: 24px; line-height: 1; border-radius: 12px;
    background: var(--tile); border: 1px solid transparent; display: grid; place-items: center;
  }
  .cell.sel { border-color: var(--acc); }
  .auto {
    margin-top: 16px; width: 100%; min-height: 48px; border-radius: 12px; border: 1px solid var(--line);
    color: var(--acc); font: 600 15px var(--sans); background: none;
  }
</style>
