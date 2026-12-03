<script>
  // Card di un'azione del backend (modello da actionCard() di lib/flow-data.js):
  //   date = data grande + titolo (allenamento, cardio) · move = giorno di partenza → arrivo (spostamento)
  //   plan = nome scheda (proposta, scheda) · note = titolo della nota.
  // href → la card intera porta lì ("Apri ›" nel piede). undoMs + onundo → "Annulla" (per ora solo in #/prova).
  import { t } from '../../i18n/index.js';
  import FlowCard from './FlowCard.svelte';
  import CardFoot from './CardFoot.svelte';
  import FlowIcon from './FlowIcon.svelte';
  import { dayParts } from './day.js';

  let { card, undoMs = 0, onundo = undefined, undone = $bindable(false) } = $props();

  const title = $derived(card.title || t(card.titleKey));
  const d = $derived(dayParts(card.ds));
  const from = $derived(dayParts(card.from));
  const to = $derived(dayParts(card.to));
  const label = $derived(card.href ? [t(card.kicker), title, card.kind === 'move' ? `${from.full} → ${to.full}` : d.full, t('flow.card.open')].filter(Boolean).join(', ') : undefined);
</script>

<FlowCard kicker={t(card.kicker)} href={undone ? null : card.href} off={undone} {label}>
  {#if card.kind === 'date'}
    <div class="c-cal">
      <div class="dt" aria-hidden="true"><small>{d.wd}</small><b>{d.n}</b></div>
      <div><div class="ct">{title}</div><div class="cs">{d.full}</div></div>
    </div>
  {:else if card.kind === 'move'}
    <div class="ct">{title}</div>
    <div class="mv">
      <div class="dp"><small>{from.wd}</small><b>{from.n}</b></div>
      <span class="ar"><FlowIcon name="arrow" size={28} /></span>
      <div class="dp to"><small>{to.wd}</small><b>{to.n}</b></div>
    </div>
    <p class="sr-only">{from.full} → {to.full}</p>
  {:else}
    <div class="ct">{title}</div>
  {/if}
  {#snippet foot()}
    <CardFoot status={t(card.foot)} {undoMs} {onundo} bind:undone open={!!card.href} />
  {/snippet}
</FlowCard>
