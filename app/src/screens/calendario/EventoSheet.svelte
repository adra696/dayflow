<script>
  // Editor dell'evento (nessuno spike: stesso stile degli altri fogli). Crea o modifica un evento vero del giorno.
  // draft = { id, from, ds, titolo, tipo, tuttoIlGiorno, ora, durata } (bindable, lo prepara Calendario.svelte).
  // Salva con saveEvento(ds, ev, from); Elimina chiede conferma: il foglio si chiude mentre il dialog è aperto
  // (due focus trap insieme si contendono il focus) e si riapre se si annulla.
  import { tick } from 'svelte';
  import { t } from '../../i18n/index.js';
  import { saveEvento, deleteEvento } from '../../lib/data.js';
  import { toast } from '../../lib/toast.js';
  import BottomSheet from '../../components/ui/BottomSheet.svelte';
  import ConfirmDialog from '../../components/ui/ConfirmDialog.svelte';
  import Field from '../../components/ui/Field.svelte';
  import Switch from '../../components/ui/Switch.svelte';
  import Button from '../../components/ui/Button.svelte';

  let { open = $bindable(false), draft = $bindable(), ondone = undefined } = $props();

  const uid = $props.id();
  let errTitle = $state('');
  let errTime = $state('');
  let errDur = $state('');
  let askDelete = $state(false);

  const editing = $derived(!!draft.id);
  const canTime = $derived(!draft.tuttoIlGiorno);

  // ogni apertura riparte senza errori
  $effect(() => { if (open) { errTitle = ''; errTime = ''; errDur = ''; } });

  function save() {
    errTitle = errTime = errDur = '';
    const dur = Math.round(Number(draft.durata));
    if (!draft.titolo.trim()) { errTitle = t('data.errTitle'); return; }
    if (canTime) {
      if (!/^\d{1,2}:\d{2}$/.test(draft.ora || '')) { errTime = t('calendario.errTime'); return; }
      if (!(dur >= 5 && dur <= 1440)) { errDur = t('calendario.errDuration'); return; }
    }
    const ds = /^\d{4}-\d{2}-\d{2}$/.test(draft.data || '') ? draft.data : draft.ds;
    const r = saveEvento(ds, {
      id: draft.id || undefined, titolo: draft.titolo, tipo: draft.tipo, tuttoIlGiorno: draft.tuttoIlGiorno,
      ora: canTime ? draft.ora : '', durata: canTime ? dur : 0, completato: !!draft.completato,
    }, draft.id ? draft.ds : undefined);
    if (!r.ok) { errTitle = t(r.error); return; }
    open = false;
    toast(t('calendario.saved'));
    ondone?.(ds);
  }

  function askRemove() { open = false; askDelete = true; }
  function cancelRemove() { askDelete = false; tick().then(() => { open = true; }); }
  function remove() {
    deleteEvento(draft.ds, draft.id);
    toast(t('calendario.deleted'));
    ondone?.(draft.ds);
  }
</script>

<BottomSheet bind:open label={editing ? t('calendario.editEvent') : t('calendario.newEvent')} height="82%">
  <h2 class="ttl">{editing ? t('calendario.editEvent') : t('calendario.newEvent')}</h2>
  <form class="form" onsubmit={e => { e.preventDefault(); save(); }}>
    <Field label={t('calendario.fieldTitle')} bind:value={draft.titolo} placeholder={t('calendario.fieldTitlePh')} error={errTitle} maxlength="120" autocomplete="off" />

    <div class="grp" role="radiogroup" aria-label={t('calendario.fieldType')}>
      <button class="seg" class:on={draft.tipo === 'impegno'} type="button" role="radio" aria-checked={draft.tipo === 'impegno'} onclick={() => (draft.tipo = 'impegno')}>{t('calendario.typeImpegno')}</button>
      <button class="seg" class:on={draft.tipo === 'scadenza'} type="button" role="radio" aria-checked={draft.tipo === 'scadenza'} onclick={() => (draft.tipo = 'scadenza')}>{t('calendario.typeScadenza')}</button>
    </div>

    <div class="row">
      <span class="rl" id={'ad-' + uid}>{t('calendario.fieldAllDay')}</span>
      <Switch bind:checked={draft.tuttoIlGiorno} labelledby={'ad-' + uid} />
    </div>

    {#if canTime}
      <div class="two">
        <Field label={t('calendario.fieldTime')} type="time" bind:value={draft.ora} error={errTime} />
        <Field label={t('calendario.fieldDuration')} type="number" bind:value={draft.durata} error={errDur} min="5" max="1440" step="5" inputmode="numeric" />
      </div>
    {/if}

    <Field label={t('calendario.fieldDate')} type="date" bind:value={draft.data} />
    <button class="hidden-submit" type="submit" tabindex="-1" aria-hidden="true"></button>
  </form>

  {#snippet footer()}
    <Button block onclick={save}>{t('calendario.save')}</Button>
    {#if editing}<button class="del" type="button" onclick={askRemove}>{t('calendario.delete')}</button>{/if}
  {/snippet}
</BottomSheet>

<ConfirmDialog bind:open={askDelete} title={t('calendario.deleteTitle')} message={t('calendario.deleteMsg', { titolo: draft.titolo })}
  confirmLabel={t('calendario.deleteOk')} onconfirm={remove} oncancel={cancelRemove} />

<style>
  .ttl { font: 500 24px/1.2 var(--serif); margin-bottom: 20px; }
  .form { display: flex; flex-direction: column; gap: 16px; }
  .grp { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 4px; background: var(--tile); border-radius: var(--r-full); }
  .seg { min-height: 44px; border-radius: var(--r-full); font-size: 15px; font-weight: 500; color: var(--ink2); transition: background .2s, color .2s; }
  .seg.on { background: var(--ink); color: var(--paper); }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 48px; padding: 0 4px; }
  .rl { font-size: 15px; font-weight: 500; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .hidden-submit { position: absolute; width: 0; height: 0; opacity: 0; pointer-events: none; }
  .del {
    display: flex; width: 100%; align-items: center; justify-content: center; min-height: 48px; margin-top: 4px;
    border-radius: var(--r-full); font-size: 15px; font-weight: 500; color: var(--alert);
  }
  .del:hover { background: var(--tile); }
</style>
