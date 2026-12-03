<script>
  // Card "impegno aggiunto al calendario" (spike/agente-a2.html, kind 'cal'): data grande, titolo, orario,
  // piede "In agenda" + "Annulla" per undoMs. Il backend non la produce ancora: usata in #/prova con dati finti.
  import { t } from '../../i18n/index.js';
  import FlowCard from './FlowCard.svelte';
  import CardFoot from './CardFoot.svelte';
  import { dayParts } from './day.js';

  let { ds, title, sub = '', undoMs = 5000, onundo = undefined, undone = $bindable(false) } = $props();
  const d = $derived(dayParts(ds));
</script>

<FlowCard kicker={t('flow.card.kImpegno')} off={undone}>
  <div class="c-cal">
    <div class="dt" aria-hidden="true"><small>{d.wd}</small><b>{d.n}</b></div>
    <div><div class="ct">{title}</div><div class="cs">{sub || d.full}</div></div>
  </div>
  {#snippet foot()}
    <CardFoot status={t('flow.card.fImpegno')} {undoMs} {onundo} bind:undone />
  {/snippet}
</FlowCard>
