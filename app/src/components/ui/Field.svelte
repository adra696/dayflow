<script>
  // Campo con etichetta: input (default) o textarea (multiline). value è bindable.
  // hint = nota sotto; error = messaggio d'errore (sostituisce l'hint, aria-invalid).
  let { label, value = $bindable(''), multiline = false, type = 'text', placeholder = '', hint = '', error = '', rows = 3, id = undefined, ...rest } = $props();

  const uid = $props.id();
  const fid = $derived(id || 'f-' + uid);
  const note = $derived(error || hint);
</script>

<div class="field" class:invalid={!!error}>
  <label class="lb" for={fid}>{label}</label>
  {#if multiline}
    <textarea id={fid} bind:value {placeholder} {rows} aria-invalid={error ? 'true' : undefined}
      aria-describedby={note ? fid + '-n' : undefined} {...rest}></textarea>
  {:else}
    <input id={fid} {type} bind:value {placeholder} aria-invalid={error ? 'true' : undefined}
      aria-describedby={note ? fid + '-n' : undefined} {...rest} />
  {/if}
  {#if note}<p class="note" id={fid + '-n'} role={error ? 'alert' : undefined}>{note}</p>{/if}
</div>

<style>
  .field { display: flex; flex-direction: column; gap: 6px; }
  .lb { font-size: 12px; font-weight: 600; color: var(--ink3); padding: 0 4px; }
  input, textarea {
    width: 100%; border: 0; border-radius: var(--r-sm); background: var(--tile); color: var(--ink);
    font: 400 15px/1.45 var(--sans); padding: 12px 16px; outline: none;
    transition: box-shadow .15s;
  }
  input { min-height: 48px; }
  textarea { resize: vertical; min-height: 96px; }
  input::placeholder, textarea::placeholder { color: var(--ink3); }
  input:focus, textarea:focus { box-shadow: 0 0 0 2px var(--acc); }
  .note { font-size: 12px; color: var(--ink3); padding: 0 4px; line-height: 1.4; }
  .invalid input, .invalid textarea { box-shadow: 0 0 0 2px var(--alert); }
  .invalid .note { color: var(--alert); }
</style>
