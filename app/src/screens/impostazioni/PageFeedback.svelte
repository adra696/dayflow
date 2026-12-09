<script>
  // Feedback: testo libero con invito esplicito alla critica, interruttore "anonimo" (niente account né schermata).
  // Invio con lib/feedback-data.js sendFeedback; la schermata allegata è l'ultima visitata prima delle Impostazioni.
  import { t } from '../../i18n/index.js';
  import { sendFeedback, lastScreenSeen, TEXT_MAX } from '../../lib/feedback-data.js';
  import ListGroup from '../../components/ui/ListGroup.svelte';
  import ListRow from '../../components/ui/ListRow.svelte';
  import Switch from '../../components/ui/Switch.svelte';

  let testo = $state('');
  let anonimo = $state(false);
  let busy = $state(false);
  let msg = $state('');
  let ok = $state(false);

  async function send() {
    if (busy) return;
    busy = true; msg = '';
    const res = await sendFeedback({ testo, anonimo, schermata: lastScreenSeen() });
    busy = false;
    ok = res.ok;
    msg = t(res.ok ? 'feedback.sent' : res.error);
    if (res.ok) testo = '';
  }
</script>

<p class="lead">{t('feedback.intro')}</p>

<label class="lbl" for="fb-text">{t('feedback.label')}</label>
<textarea id="fb-text" rows="6" maxlength={TEXT_MAX} placeholder={t('feedback.placeholder')} bind:value={testo} oninput={() => (msg = '')}></textarea>

<ListGroup foot={t('feedback.anonFoot')}>
  <ListRow title={t('feedback.anon')}>
    {#snippet trailing()}<Switch bind:checked={anonimo} label={t('feedback.anon')} />{/snippet}
  </ListRow>
</ListGroup>

<button class="send" type="button" disabled={busy || !testo.trim()} onclick={send}>{busy ? t('feedback.sending') : t('feedback.send')}</button>
<p class="msg" class:ok role="status">{msg}</p>

<style>
  .lead { font-size: 14px; line-height: 1.45; color: var(--ink2); margin: 16px 4px 0; }
  .lbl { display: block; font-size: 12px; font-weight: 600; color: var(--ink3); margin: 20px 4px 6px; }
  textarea {
    width: 100%; box-sizing: border-box; padding: 12px 14px; border-radius: var(--r-sm); border: 1px solid var(--line);
    background: var(--card); color: var(--ink); font: 400 16px/1.4 var(--sans); resize: vertical;
  }
  .send {
    display: flex; align-items: center; justify-content: center; width: 100%; min-height: 48px; margin-top: 20px;
    border: 0; border-radius: var(--r-full); background: var(--acc); color: var(--on-acc); font: 600 15px var(--sans);
  }
  .send:disabled { opacity: .5; }
  .msg { min-height: 20px; margin: 10px 4px 0; font-size: 14px; color: var(--alert); }
  .msg.ok { color: var(--ink2); }
</style>
