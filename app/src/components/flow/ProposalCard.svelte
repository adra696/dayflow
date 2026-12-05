<script>
  // Proposta con righe spuntabili (spike/agente-a2.html, cardProp): "Proposta · non ancora applicata", titolo,
  // righe con cerchio di spunta (tutte accese all'inizio), "Applica (n)" (disattivato a zero) e "No".
  // Applica → onapply(testi scelti, indici scelti) e la card diventa "✅ Fatto · n modifiche applicate" con "Annulla"
  // per undoMs; No → card spenta "Non applicata".
  // Da Flow: readonly = proposta vecchia (non più applicabile: righe senza spunte, niente pulsanti);
  // applied = già applicata (anche prima di un ricaricamento); count = modifiche riuscite (se no: righe scelte);
  // skipped = righe non applicate, già tradotte ("Sposta … — giornata piena"); note = esito di Annulla.
  import { untrack } from 'svelte';
  import { t } from '../../i18n/index.js';
  import FlowCard from './FlowCard.svelte';
  import CardFoot from './CardFoot.svelte';
  import FlowIcon from './FlowIcon.svelte';

  let {
    title, items = [], doneTitle = '', undoMs = 5000,
    onapply = undefined, onno = undefined, onundo = undefined,
    readonly = false, applied = false, count = null, skipped = [], note = '', undone = $bindable(false),
  } = $props();

  // le righe partono dalle props e poi vivono qui (spunte dell'utente)
  let rows = $state(untrack(() => items.map(x => ({ t: x.t ?? x, on: x.on !== false }))));
  let phase = $state(untrack(() => (applied ? 'applied' : 'pending'))); // 'pending' | 'applied' | 'no'
  let chosen = $state(0);
  const n = $derived(rows.filter(r => r.on).length);
  // modifiche riuscite: da Flow (count), se no le righe scelte qui; null = non note (applicata prima di un ricaricamento)
  const done = $derived(count ?? (chosen || null));

  function apply() {
    if (!n || readonly) return;
    chosen = n;
    const idx = rows.map((r, i) => (r.on ? i : -1)).filter(i => i >= 0);
    phase = 'applied';
    onapply?.(idx.map(i => rows[i].t), idx);
  }
  function no() { phase = 'no'; onno?.(); }
</script>

{#if phase === 'applied' || applied}
  <FlowCard kicker={t('flow.card.kDone')} off={undone || done === 0}>
    <div class="ct">{doneTitle || title}</div>
    {#if done != null}<div class="cs">{t('flow.card.applied', { count: done })}</div>{/if}
    {#if skipped.length}
      <ul class="sk">
        {#each skipped as s, i (i)}<li>{s}</li>{/each}
      </ul>
    {/if}
    {#snippet foot()}
      <CardFoot status={t('flow.card.fApplied')} undoMs={done ? undoMs : 0} {onundo} bind:undone {note} />
    {/snippet}
  </FlowCard>
{:else if phase === 'no'}
  <FlowCard kicker={t('flow.card.kPropShort')} off>
    <div class="ct">{title}</div>
    {#snippet foot()}
      <div class="cf"><span class="fs">{t('flow.card.fNotApplied')}</span></div>
    {/snippet}
  </FlowCard>
{:else if readonly}
  <FlowCard kicker={t('flow.card.kPropShort')} off>
    <div class="ct head">{title}</div>
    <ul class="ro">
      {#each rows as r, i (i)}<li>{r.t}</li>{/each}
    </ul>
    {#snippet foot()}
      <div class="cf"><span class="fs">{t('flow.card.fNotApplied')}</span></div>
    {/snippet}
  </FlowCard>
{:else}
  <FlowCard kicker={t('flow.card.kProp')}>
    <div class="ct head">{title}</div>
    {#each rows as r, i (i)}
      <button class="tr" class:on={r.on} type="button" role="checkbox" aria-checked={r.on} onclick={() => (r.on = !r.on)}>
        <span class="cb"><FlowIcon name="check" size={14} /></span><span class="tx">{r.t}</span>
      </button>
    {/each}
    {#snippet foot()}
      <div class="pb">
        <button class="ap" type="button" onclick={apply} disabled={!n}>{n ? t('flow.card.applyN', { count: n }) : t('flow.card.apply')}</button>
        <button class="no" type="button" onclick={no}>{t('flow.card.no')}</button>
      </div>
    {/snippet}
  </FlowCard>
{/if}

<style>
  .head { margin-bottom: 6px; }
  .tr {
    display: flex; align-items: center; gap: 12px; width: 100%; min-height: 52px;
    border: 0; border-bottom: 1px solid var(--line); background: none; text-align: left;
    font: 500 15px/1.3 var(--sans); color: var(--ink);
  }
  .cb {
    width: 26px; height: 26px; border-radius: 50%; border: 2px solid var(--ink3); flex: none;
    display: grid; place-items: center; color: var(--on-acc);
    transition: background .15s, border-color .15s, transform .15s var(--ease-out);
  }
  .cb :global(svg) { opacity: 0; transition: opacity .15s; }
  .tr.on .cb { background: var(--acc); border-color: var(--acc); }
  .tr.on .cb :global(svg) { opacity: 1; }
  .tr:active .cb { transform: scale(.9); }
  .tx { transition: color .15s; }
  .tr:not(.on) .tx { color: var(--ink3); text-decoration: line-through; }

  .ro, .sk { margin: 4px 0 0; padding-left: 20px; font: 500 14px/1.4 var(--sans); color: var(--ink2); }
  .ro li + li, .sk li + li { margin-top: 4px; }
  .sk { margin-top: 8px; color: var(--ink3); font-size: 13px; }

  .pb { display: flex; gap: 8px; margin: 12px 0; }
  .pb button { flex: 1; height: 48px; border-radius: 14px; border: 0; font: 600 15px var(--sans); transition: transform .15s var(--ease-out), opacity .2s; }
  .pb button:active:not(:disabled) { transform: scale(.97); }
  .ap { background: var(--acc); color: var(--on-acc); }
  .ap:disabled { opacity: .4; cursor: default; }
  .no { background: var(--paper); color: var(--ink2); box-shadow: inset 0 0 0 1px var(--line); flex: .6 !important; }

  .cf { display: flex; align-items: center; min-height: 48px; margin-top: 8px; }
  .fs { font: 600 13px var(--sans); color: var(--ink2); }
</style>
