<script>
  // Check-in della domenica in cima a Oggi (lib/feedback-data.js checkinVisible): chiuso mostra titolo, "Rispondi" e
  // "Salta questa settimana"; aperto le quattro domande (giorni 0–7 a bottoni, le altre a testo libero, tutte facoltative).
  import { t } from '../../i18n/index.js';
  import { CHECKIN_QUESTIONS, sendCheckin, skipCheckin, TEXT_MAX } from '../../lib/feedback-data.js';

  let { today, ondone } = $props();

  let open = $state(false);
  let risposte = $state({});
  let busy = $state(false);
  let msg = $state('');
  let sent = $state(false);
  const any = $derived(Object.values(risposte).some(v => (typeof v === 'number' ? true : String(v || '').trim())));

  async function send() {
    if (busy) return;
    busy = true; msg = '';
    const res = await sendCheckin(today, $state.snapshot(risposte));
    busy = false;
    if (res.ok) { sent = true; setTimeout(() => ondone?.(), 2500); }
    else msg = t(res.error);
  }
  function skip() { skipCheckin(today); ondone?.(); }
</script>

<section class="ck" aria-labelledby="ck-k">
  <p class="k" id="ck-k">{t('feedback.checkin.kicker')}</p>
  {#if sent}
    <p class="t" role="status">{t('feedback.checkin.done')}</p>
  {:else}
    <p class="t">{t('feedback.checkin.title')}</p>
    <p class="s">{t('feedback.checkin.sub')}</p>
    {#if !open}
      <button class="go" type="button" onclick={() => (open = true)}>{t('feedback.checkin.start')}</button>
      <button class="skip" type="button" onclick={skip}>{t('feedback.checkin.skip')}</button>
    {:else}
      {#each CHECKIN_QUESTIONS as q (q.id)}
        {#if q.kind === 'n'}
          <fieldset>
            <legend>{t('feedback.checkin.q.' + q.id)}</legend>
            <div class="nums">
              {#each [0, 1, 2, 3, 4, 5, 6, 7] as n (n)}
                <button type="button" class:on={risposte[q.id] === n} aria-pressed={risposte[q.id] === n}
                  aria-label={t('feedback.checkin.days', { count: n })}
                  onclick={() => (risposte[q.id] = risposte[q.id] === n ? undefined : n)}>{n}</button>
              {/each}
            </div>
          </fieldset>
        {:else}
          <label class="ql" for={'ck-' + q.id}>{t('feedback.checkin.q.' + q.id)}</label>
          <textarea id={'ck-' + q.id} rows="2" maxlength={TEXT_MAX} bind:value={risposte[q.id]}></textarea>
        {/if}
      {/each}
      <button class="go" type="button" disabled={busy || !any} onclick={send}>{busy ? t('feedback.sending') : t('feedback.checkin.send')}</button>
      <button class="skip" type="button" onclick={skip}>{t('feedback.checkin.skip')}</button>
      {#if msg}<p class="err" role="alert">{msg}</p>{/if}
    {/if}
  {/if}
</section>

<style>
  .ck { margin: 16px 0 8px; padding: 16px 18px 12px; border-radius: var(--r-md); background: var(--card); border: 1px solid var(--card-edge); color: var(--ink); }
  .k { margin: 0; font: 600 12px var(--sans); letter-spacing: .6px; text-transform: uppercase; color: var(--ink2); }
  .t { margin: 8px 0 0; font: 500 20px/1.25 var(--serif); }
  .s { margin: 6px 0 14px; font-size: 14px; line-height: 1.4; color: var(--ink2); }
  fieldset { border: 0; padding: 0; margin: 0 0 14px; }
  legend, .ql { display: block; font-size: 14px; font-weight: 600; line-height: 1.35; margin: 0 0 8px; padding: 0; }
  .nums { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 4px; }
  .nums button {
    min-height: 44px; border-radius: var(--r-sm); border: 1px solid var(--line); background: var(--tile); color: var(--ink);
    font: 600 15px var(--sans);
  }
  .nums button.on { background: var(--acc); border-color: var(--acc); color: var(--on-acc); }
  textarea {
    width: 100%; box-sizing: border-box; margin-bottom: 14px; padding: 10px 12px; border-radius: var(--r-sm); border: 1px solid var(--line);
    background: var(--tile); color: var(--ink); font: 400 16px/1.4 var(--sans); resize: vertical;
  }
  .go {
    display: flex; align-items: center; justify-content: center; width: 100%; min-height: 48px; border: 0; border-radius: var(--r-full);
    background: var(--acc); color: var(--on-acc); font: 600 15px var(--sans);
  }
  .go:disabled { opacity: .5; }
  .skip { display: block; width: 100%; min-height: 44px; margin-top: 4px; border: 0; background: none; color: var(--ink2); font: 500 14px var(--sans); }
  .err { margin: 6px 0 0; font-size: 14px; color: var(--alert); }
</style>
