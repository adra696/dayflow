<script>
  // Abitudini e impegni: conteggi + scelta dell'icona di ogni abitudine (la gestione vera sta in Pianifica).
  // Icona = un disegno di lib/habit-icons.js (habit.icona) oppure un'emoji (habit.emoji); "Automatica" toglie entrambi.
  import { t } from '../../i18n/index.js';
  import { dataVersion, activeHabits, setHabitEmoji, setHabitIcon } from '../../lib/data.js';
  import { habitCounts } from '../../lib/impostazioni-data.js';
  import { habitGlyph, habitIcon } from '../../lib/oggi-data.js';
  import { HABIT_ICONS } from '../../lib/habit-icons.js';
  import HabitGlyph from '../../components/HabitGlyph.svelte';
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
  const habits = $derived(($dataVersion, activeHabits().map(h => ({ id: h.id, nome: h.nome, glyph: habitGlyph(h), icon: habitIcon(h), custom: !!h.emoji || !!h.icona, icona: h.icona || null }))));

  let open = $state(false);
  let current = $state(null);

  function pick(h) { current = h; open = true; }
  const DRAWN = Object.keys(HABIT_ICONS);
  function choose(e) {
    if (current) setHabitEmoji(current.id, e);
    open = false;
  }
  function chooseIcon(k) {
    if (current) setHabitIcon(current.id, k);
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
      <ListRow title={h.nome} chevron onclick={() => pick(h)}
        value={h.custom ? '' : t('impostazioni.abitudini.auto')} aria-label={t('impostazioni.abitudini.pickFor', { nome: h.nome })}>
        {#snippet leading()}<span class="lead" aria-hidden="true"><HabitGlyph icon={h.icon} glyph={h.glyph} size={22} /></span>{/snippet}
      </ListRow>
    {/each}
  </ListGroup>
{/if}

<BottomSheet bind:open label={t('impostazioni.abitudini.pickTitle')} height="auto">
  <h2 class="ttl">{current ? current.nome : ''}</h2>
  <h3 class="sub">{t('impostazioni.abitudini.drawn')}</h3>
  <div class="grid">
    {#each DRAWN as k (k)}
      <button type="button" class="cell draw" class:sel={current && current.icona === k}
        aria-label={t('impostazioni.abitudini.iconNames.' + k)} onclick={() => chooseIcon(k)}><HabitGlyph icon={k} size={24} /></button>
    {/each}
  </div>
  <h3 class="sub">{t('impostazioni.abitudini.emojiGroup')}</h3>
  <div class="grid">
    {#each EMOJI as e (e)}
      <button type="button" class="cell" class:sel={current && !current.icona && current.glyph === e && current.custom} onclick={() => choose(e)}>{e}</button>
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
  .cell.draw { color: var(--ink2); }
  .cell.draw.sel { color: var(--acc); }
  .cell.draw.sel :global(svg .fill) { opacity: .22; }
  .sub { font: 600 13px var(--sans); color: var(--ink3); margin: 14px 0 8px; }
  .sub:first-of-type { margin-top: 0; }
  .lead { width: 28px; flex: none; display: grid; place-items: center; font-size: 20px; color: var(--ink2); }
  .auto {
    margin-top: 16px; width: 100%; min-height: 48px; border-radius: 12px; border: 1px solid var(--line);
    color: var(--acc); font: 600 15px var(--sans); background: none;
  }
</style>
