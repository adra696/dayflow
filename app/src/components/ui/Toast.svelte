<script>
  // Avviso breve sopra la barra in basso. Uno solo, in App.svelte; si usa con toast(msg) da lib/toast.js.
  import { toastState } from '../../lib/toast.js';
</script>

<div class="toast" class:on={$toastState.on} role="status" aria-live="polite" aria-atomic="true">{$toastState.msg}</div>

<style>
  .toast {
    position: fixed; left: 50%; z-index: 120;
    bottom: calc(var(--tabbar-gap) + var(--tabbar-h) + 18px);
    transform: translate(-50%, 6px);
    max-width: calc(100vw - 40px);
    background: var(--ink); color: var(--paper);
    padding: 10px 16px; border-radius: var(--r-full); font-size: 13px; font-weight: 500;
    opacity: 0; transition: opacity .2s, transform .2s var(--ease-out); pointer-events: none;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .toast.on { opacity: 1; transform: translate(-50%, 0); }
  .toast:empty { visibility: hidden; }
</style>
