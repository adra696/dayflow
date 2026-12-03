<script>
  // Schermata di accesso (nessuno spike: stile della fascia alba + componenti ui/).
  // Tre modi: accedi · registrati · password dimenticata. Le azioni sono in lib/data.js (login/signup/resetPassword),
  // che restituiscono chiavi i18n per errori e conferme.
  import { tick } from 'svelte';
  import { t } from '../i18n/index.js';
  import { login, signup, resetPassword } from '../lib/data.js';
  import Field from '../components/ui/Field.svelte';
  import Button from '../components/ui/Button.svelte';

  let mode = $state('login'); // 'login' | 'signup' | 'reset'
  let email = $state('');
  let pwd = $state('');
  let busy = $state(false);
  let error = $state('');
  let info = $state('');
  let titleEl = $state();

  async function setMode(m) {
    mode = m; error = ''; info = ''; pwd = '';
    await tick();
    titleEl?.focus();
  }

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    busy = true; error = ''; info = '';
    const r = mode === 'login' ? await login(email, pwd) : mode === 'signup' ? await signup(email, pwd) : await resetPassword(email);
    busy = false;
    if (!r.ok) error = t(r.error, { msg: r.detail || '' });
    else if (r.info) { info = t(r.info); if (mode === 'signup') pwd = ''; }
  }

  const submitLabel = $derived(busy ? t('auth.wait') : t(mode === 'login' ? 'auth.login' : mode === 'signup' ? 'auth.signup' : 'auth.resetSend'));
</script>

<div class="auth">
  <header class="band">
    <p class="kicker">{t('auth.kicker')}</p>
    <h1>{t('app.name')}</h1>
    <p class="tag">{t('auth.tagline')}</p>
  </header>

  <main class="sheet">
    {#if mode !== 'reset'}
      <div class="seg" role="tablist" aria-label={t('auth.modeLabel')}>
        <button type="button" role="tab" aria-selected={mode === 'login'} class:on={mode === 'login'} onclick={() => setMode('login')}>{t('auth.login')}</button>
        <button type="button" role="tab" aria-selected={mode === 'signup'} class:on={mode === 'signup'} onclick={() => setMode('signup')}>{t('auth.signup')}</button>
      </div>
    {/if}

    <h2 tabindex="-1" bind:this={titleEl}>{t(mode === 'login' ? 'auth.loginTitle' : mode === 'signup' ? 'auth.signupTitle' : 'auth.resetTitle')}</h2>
    {#if mode === 'reset'}<p class="hint">{t('auth.resetHint')}</p>{/if}

    <form onsubmit={submit} novalidate>
      <Field label={t('auth.email')} type="email" bind:value={email} autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false" />
      {#if mode !== 'reset'}
        <Field label={t('auth.password')} type="password" bind:value={pwd}
          autocomplete={mode === 'signup' ? 'new-password' : 'current-password'} hint={mode === 'signup' ? t('auth.passwordHint') : ''} />
      {/if}

      {#if error}<p class="msg err" role="alert">{error}</p>{/if}
      {#if info}<p class="msg ok" role="status">{info}</p>{/if}

      <Button type="submit" block disabled={busy}>{submitLabel}</Button>
    </form>

    {#if mode === 'login'}
      <div class="alt"><Button variant="text" onclick={() => setMode('reset')}>{t('auth.forgot')}</Button></div>
    {:else if mode === 'reset'}
      <div class="alt"><Button variant="text" onclick={() => setMode('login')}>{t('auth.backToLogin')}</Button></div>
    {/if}
  </main>
</div>

<style>
  .auth { min-height: 100vh; min-height: 100dvh; background: var(--paper); }
  .band {
    background: var(--sky); color: var(--on-sky);
    padding: calc(var(--safe-top) + 56px) calc(24px + var(--safe-right)) calc(var(--r-lg) + 36px) calc(24px + var(--safe-left));
  }
  .kicker { font: 500 13px var(--sans); }
  h1 { font: 500 44px/1.05 var(--serif); color: var(--ink); margin-top: 6px; letter-spacing: -.01em; }
  .tag { font-size: 15px; margin-top: 8px; }
  .sheet {
    position: relative; background: var(--paper); border-radius: var(--r-lg) var(--r-lg) 0 0; margin-top: calc(-1 * var(--r-lg));
    padding: 24px calc(20px + var(--safe-right)) calc(32px + var(--safe-bottom)) calc(20px + var(--safe-left));
    max-width: 480px; margin-left: auto; margin-right: auto;
  }
  .seg { display: flex; background: var(--tile); border-radius: var(--r-full); padding: 4px; gap: 4px; }
  .seg button { flex: 1; min-height: 44px; border-radius: var(--r-full); font: 500 15px var(--sans); color: var(--ink2); }
  .seg button.on { background: var(--paper); color: var(--ink); box-shadow: 0 1px 4px rgba(60, 30, 10, .1); }
  h2 { font: 500 26px/1.2 var(--serif); margin: 28px 0 12px; outline: none; }
  .hint { font-size: 14px; color: var(--ink2); margin: -4px 0 16px; line-height: 1.45; }
  form { display: flex; flex-direction: column; gap: 16px; }
  .msg { font-size: 14px; line-height: 1.4; padding: 0 4px; }
  .err { color: var(--alert); }
  .ok { color: var(--ink); }
  .alt { display: flex; justify-content: center; margin-top: 12px; }
</style>
