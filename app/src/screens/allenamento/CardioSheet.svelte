<script>
  // Cardio in un foglio dal basso. kind: 'add' (fatto, oggi o passato) · 'plan' (previsto, oggi o futuro, senza kcal)
  // · 'done' (un previsto diventa fatto: stessa riga, modulo precompilato). Tipo con suggerimenti a capsule.
  import { t, fmtDate } from '../../i18n/index.js';
  import { toast } from '../../lib/toast.js';
  import { CARDIO_TIPI, cardioForm, addCardio, cardioDone } from '../../lib/allenamento-data.js';
  import BottomSheet from '../../components/ui/BottomSheet.svelte';
  import Field from '../../components/ui/Field.svelte';
  import Button from '../../components/ui/Button.svelte';

  let { open = $bindable(false), ds, kind = 'add', item = null } = $props();

  let f = $state(cardioForm(null));
  let err = $state('');
  // a ogni apertura il modulo riparte (precompilato per 'done')
  $effect(() => { if (open) { f = cardioForm(kind === 'done' ? item : null); err = ''; } });

  const title = $derived(kind === 'plan' ? t('allenamento.cardio.planTitle') : kind === 'done' ? t('allenamento.cardio.doneTitle') : t('allenamento.cardio.addTitle'));

  function save(e) {
    e?.preventDefault();
    const r = kind === 'done' ? cardioDone(item && item.id, f) : addCardio(ds, f, kind === 'plan' ? 'previsto' : 'fatto');
    if (r === 'empty') { err = t('allenamento.cardio.empty'); return; }
    if (r !== 'ok') { toast(t('allenamento.cardio.cant')); open = false; return; }
    open = false;
    toast(kind === 'plan' ? t('allenamento.cardio.plannedToast', { date: fmtDate(ds, 'long') }) : t('allenamento.cardio.savedToast'));
  }
</script>

<BottomSheet bind:open label={title} height="auto">
  <h2 class="ttl">{title}</h2>
  <form class="form" onsubmit={save}>
    <Field label={t('allenamento.cardio.tipo')} bind:value={f.tipo} maxlength="60" autocomplete="off" error={err} />
    <div class="tipi" role="group" aria-label={t('allenamento.cardio.tipoHint')}>
      {#each CARDIO_TIPI as tp (tp)}
        <button class="tp" class:on={f.tipo === tp} type="button" aria-pressed={f.tipo === tp} onclick={() => { f.tipo = tp; err = ''; }}>{t('allenamento.cardio.tipi.' + tp)}</button>
      {/each}
    </div>
    <div class="two">
      <Field label={t('allenamento.cardio.min')} bind:value={f.min} inputmode="numeric" />
      <Field label={t('allenamento.cardio.kmL')} bind:value={f.km} inputmode="decimal" />
    </div>
    {#if kind !== 'plan'}
      <Field label={t('allenamento.cardio.kcalL')} bind:value={f.kcal} inputmode="numeric" />
    {/if}
    <Field label={t('allenamento.cardio.nota')} bind:value={f.nota} multiline rows={2} maxlength="500" />
    <button class="hidden-submit" type="submit" tabindex="-1" aria-hidden="true"></button>
  </form>
  {#snippet footer()}
    <Button block onclick={save}>{kind === 'plan' ? t('allenamento.cardio.planOk') : t('allenamento.cardio.saveOk')}</Button>
  {/snippet}
</BottomSheet>

<style>
  .ttl { font: 500 24px/1.2 var(--serif); margin-bottom: 20px; }
  .form { display: flex; flex-direction: column; gap: 16px; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .tipi { display: flex; flex-wrap: wrap; gap: 6px; margin-top: -6px; }
  .tp {
    min-height: 36px; padding: 0 14px; border-radius: var(--r-full); background: var(--tile); color: var(--ink2);
    font: 500 14px var(--sans); position: relative; transition: background .2s, color .2s, transform .15s;
  }
  .tp::after { content: ''; position: absolute; inset: -4px 0; }
  .tp:active { transform: scale(.97); }
  .tp.on { background: var(--ink); color: var(--paper); }
  .hidden-submit { position: absolute; width: 0; height: 0; opacity: 0; pointer-events: none; }
</style>
