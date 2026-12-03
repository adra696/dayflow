<script>
  // Conferma (nessuno spike: stesso stile del dialog di spike/impostazioni.html).
  // Card centrata, titolo Fraunces, messaggio, pulsanti in colonna: conferma (rosso se danger) e Annulla.
  // role="alertdialog"; focus iniziale su Annulla (scelta sicura), Esc = annulla, tocco sul velo = annulla, Tab intrappolato.
  // autoClose=false: la conferma chiama onconfirm senza chiudere (chi apre gestisce open, es. logout con flush);
  // busy = testo del pulsante di conferma mentre si lavora: pulsanti disabilitati, Esc e velo ignorati.
  // warn = seconda riga in rosso sotto il messaggio.
  import { tick } from 'svelte';
  import { t } from '../../i18n/index.js';
  import { trapFocus } from '../../lib/focus.js';

  let {
    open = $bindable(false), title, message = '', confirmLabel = '', cancelLabel = '', danger = true,
    onconfirm = undefined, oncancel = undefined, autoClose = true, busy = '', warn = '',
  } = $props();

  const uid = $props.id();
  let card = $state();
  let cancelBtn = $state();
  let opener = null;

  $effect(() => {
    if (!open) return;
    opener = document.activeElement;
    const untrap = trapFocus(card);
    tick().then(() => cancelBtn?.focus());
    return () => {
      untrap();
      if (opener && opener.focus && document.contains(opener)) opener.focus();
      opener = null;
    };
  });

  function cancel() { if (!open || busy) return; open = false; oncancel?.(); }
  function confirm() { if (!open || busy) return; if (autoClose) open = false; onconfirm?.(); }
  function onKey(e) { if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); } }
</script>

<svelte:window onkeydown={onKey} />

{#if open}
  <!-- tocco sul velo = Annulla (da tastiera c'è Esc) -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="dlg" onclick={e => { if (e.target === e.currentTarget) cancel(); }}>
    <div class="dcard" role="alertdialog" aria-modal="true" aria-labelledby={'d-' + uid} aria-describedby={message ? 'dm-' + uid : undefined}
      bind:this={card}>
      <h2 id={'d-' + uid}>{title}</h2>
      {#if message}<p id={'dm-' + uid}>{message}</p>{/if}
      {#if warn}<p class="warn" role="note">{warn}</p>{/if}
      <button class="go" class:danger type="button" onclick={confirm} disabled={!!busy} aria-busy={busy ? 'true' : undefined}>{busy || confirmLabel || t('common.confirm')}</button>
      <button class="no" type="button" bind:this={cancelBtn} onclick={cancel} disabled={!!busy}>{cancelLabel || t('common.cancel')}</button>
    </div>
  </div>
{/if}

<style>
  .dlg {
    position: fixed; inset: 0; z-index: 130; background: var(--scrim);
    display: grid; place-items: center; padding: 28px;
    animation: fade .2s ease-out;
  }
  .dcard {
    background: var(--paper); color: var(--ink); border-radius: 22px; padding: 24px 20px 14px;
    width: 100%; max-width: 360px; text-align: center; box-shadow: var(--dlg-shadow);
    animation: rise .24s var(--ease-out);
  }
  h2 { font: 500 24px/1.2 var(--serif); }
  p { font-size: 14px; color: var(--ink2); margin: 8px 0 16px; line-height: 1.4; }
  h2 + .go { margin-top: 16px; }
  button { display: block; width: 100%; min-height: 48px; border-radius: var(--r-sm); font-size: 16px; font-weight: 600; margin-top: 8px; }
  .go { background: var(--ink); color: var(--paper); }
  .go.danger { background: var(--alert); color: var(--on-alert); }
  .no { background: transparent; color: var(--ink2); font-weight: 500; }
  .no:hover { background: var(--tile); }
  .warn { color: var(--alert); margin-top: -8px; }
  button:disabled { opacity: .6; cursor: default; }
  @keyframes fade { from { opacity: 0; } }
  @keyframes rise { from { opacity: 0; transform: translateY(8px) scale(.97); } }
</style>
