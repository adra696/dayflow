<script>
  // Interruttore iOS (spike/impostazioni.html .swt). checked è bindable; label = nome accessibile
  // (oppure labelledby = id di un testo visibile già presente).
  let { checked = $bindable(false), label = '', labelledby = undefined, disabled = false, onchange = undefined } = $props();

  function toggle() {
    if (disabled) return;
    checked = !checked;
    onchange?.(checked);
  }
</script>

<button class="swt" class:on={checked} type="button" role="switch" aria-checked={checked}
  aria-label={labelledby ? undefined : label} aria-labelledby={labelledby} {disabled} onclick={toggle}></button>

<style>
  .swt { width: 51px; height: 31px; border-radius: 16px; background: var(--switch-off); position: relative; flex: none; border: 0; transition: background .2s; }
  .swt::before {
    content: ''; position: absolute; left: 2px; top: 2px; width: 27px; height: 27px; border-radius: 50%;
    background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, .25); transition: transform .2s var(--ease-out);
  }
  .swt.on { background: var(--acc); }
  .swt.on::before { transform: translateX(20px); }
  /* area di tocco ≥44px */
  .swt::after { content: ''; position: absolute; inset: -7px -4px; }
  .swt:disabled { opacity: .45; cursor: default; }
</style>
