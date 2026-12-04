<script>
  // "Nuova password": a tutto schermo sopra l'app, compare quando Supabase segnala PASSWORD_RECOVERY (link dell'email di
  // reset; lib/data.js → store recovery). Due campi + setNewPassword(); a esito positivo toast e chiusura (si resta
  // dentro: la sessione di recupero è già una sessione valida). "Non ora" chiude senza cambiare nulla.
  // Montata da main.js, fuori da App.svelte. Stesso stile della schermata di accesso.
  import { tick } from 'svelte';
  import { t, lang } from '../i18n/index.js';
  import { recovery, setNewPassword, endRecovery } from '../lib/data.js';
  import { trapFocus } from '../lib/focus.js';
  import { toast } from '../lib/toast.js';
  import Field from './ui/Field.svelte';
  import Button from './ui/Button.svelte';

  let pwd = $state('');
  let pwd2 = $state('');
  let busy = $state(false);
  let error = $state('');
  let titleEl = $state();
  let box = $state();

  // all'apertura: focus sul titolo, Tab intrappolato, sfondo dell'app inerte
  $effect(() => {
    if (!$recovery || !box) return;
    pwd = ''; pwd2 = ''; error = ''; busy = false;
    const app = document.getElementById('app');
    app?.setAttribute('inert', '');
    tick().then(() => titleEl?.focus());
    const off = trapFocus(box);
    return () => { app?.removeAttribute('inert'); off(); };
  });

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    busy = true; error = '';
    const r = await setNewPassword(pwd, pwd2);
    busy = false;
    if (!r.ok) { error = t(r.error, { msg: r.detail || '' }); return; }
    toast(t('impostazioni.newpwd.done'), 3000);
    endRecovery();
  }
  function onKey(e) { if (e.key === 'Escape' && !busy) { e.preventDefault(); endRecovery(); } }
</script>

{#key $lang}
  {#if $recovery}
    <div class="ov" role="dialog" aria-modal="true" aria-labelledby="np-title" tabindex="-1" bind:this={box} onkeydown={onKey}>
      <header class="band">
        <p class="kicker">{t('impostazioni.newpwd.kicker')}</p>
        <h1>{t('app.name')}</h1>
      </header>
      <main class="sheet">
        <h2 id="np-title" tabindex="-1" bind:this={titleEl}>{t('impostazioni.newpwd.title')}</h2>
        <p class="hint">{t('impostazioni.newpwd.hint')}</p>
        <form onsubmit={submit} novalidate>
          <Field label={t('impostazioni.newpwd.new')} type="password" bind:value={pwd} autocomplete="new-password" hint={t('auth.passwordHint')} />
          <Field label={t('impostazioni.newpwd.again')} type="password" bind:value={pwd2} autocomplete="new-password" />
          {#if error}<p class="msg" role="alert">{error}</p>{/if}
          <Button type="submit" block disabled={busy}>{busy ? t('auth.wait') : t('impostazioni.newpwd.save')}</Button>
        </form>
        <div class="alt"><Button variant="text" onclick={endRecovery} disabled={busy}>{t('impostazioni.newpwd.later')}</Button></div>
      </main>
    </div>
  {/if}
{/key}

<style>
  .ov { position: fixed; inset: 0; z-index: 110; overflow-y: auto; background: var(--paper); }
  .band {
    background: var(--sky); color: var(--on-sky);
    padding: calc(var(--safe-top) + 56px) calc(24px + var(--safe-right)) calc(var(--r-lg) + 36px) calc(24px + var(--safe-left));
  }
  .kicker { font: 500 13px var(--sans); }
  h1 { font: 500 44px/1.05 var(--serif); color: var(--ink); margin-top: 6px; letter-spacing: -.01em; }
  .sheet {
    position: relative; background: var(--paper); border-radius: var(--r-lg) var(--r-lg) 0 0; margin-top: calc(-1 * var(--r-lg));
    padding: 24px calc(20px + var(--safe-right)) calc(32px + var(--safe-bottom)) calc(20px + var(--safe-left));
    max-width: 480px; margin-left: auto; margin-right: auto;
  }
  h2 { font: 500 26px/1.2 var(--serif); margin: 4px 0 12px; outline: none; }
  .hint { font-size: 14px; color: var(--ink2); margin: 0 0 16px; line-height: 1.45; }
  form { display: flex; flex-direction: column; gap: 16px; }
  .msg { font-size: 14px; line-height: 1.4; padding: 0 4px; color: var(--alert); }
  .alt { display: flex; justify-content: center; margin-top: 12px; }
</style>
