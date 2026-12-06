<script>
  // Recap della sera (#/sera), aperto dalla card in Oggi (screens/oggi/EveningCard.svelte). Sempre sul giorno di oggi.
  // Consapevolezza senza giudizio: percentuale e cosa è stato fatto, le cose aperte si mandano a domani con un tocco
  // (lib/sera-data.js sendToTomorrow = carryIn di Pianifica), una riga di nota in day.note, poi "Prepara domani" → Pianifica
  // (che la sera apre già su domani).
  import { onDestroy } from 'svelte';
  import { t, fmtDate } from '../i18n/index.js';
  import { dataVersion, todayStr } from '../lib/data.js';
  import { href } from '../lib/router.js';
  import { toast } from '../lib/toast.js';
  import { seraView, toneKey, sendToTomorrow, setDayNote, NOTE_MAX } from '../lib/sera-data.js';
  import DawnBand from '../components/shell/DawnBand.svelte';
  import PageSheet from '../components/shell/PageSheet.svelte';
  import Icon from '../components/Icon.svelte';

  const DONE_SHOWN = 4;
  const ds = todayStr();
  const view = $derived(($dataVersion, seraView(ds, ds)));
  const pct = $derived(view.pct || 0);
  let allDone = $state(false);
  const doneList = $derived(allDone ? view.done : view.done.slice(0, DONE_SHOWN));
  const hidden = $derived(view.done.length - DONE_SHOWN);

  function toTomorrow(x) {
    if (!sendToTomorrow(ds, x.testo)) toast(t('sera.full'));
  }

  // nota: salvata mentre si scrive (dopo una pausa) e all'uscita dal campo
  let note = $state(seraView(ds, ds).note);
  let timer = null;
  function saveNote() { clearTimeout(timer); timer = null; setDayNote(ds, note); }
  function onNote() { clearTimeout(timer); timer = setTimeout(saveNote, 800); }
  onDestroy(() => { if (timer) saveNote(); });
</script>

<a class="close" href={href('oggi')} aria-label={t('sera.back')}><Icon name="close" size={22} /></a>
<DawnBand kicker={fmtDate(ds, 'long')} title={t('sera.title')} gear={false} />
<PageSheet>
  {#if !view.any}
    <p class="tone solo">{t('sera.empty')}</p>
  {:else}
    <div class="sum">
      <div class="ring" style:--p="{Math.max(0, Math.min(100, pct))}%" aria-hidden="true"><span>{t('sera.pct', { pct })}</span></div>
      <p class="tone">{t(toneKey(view), { count: view.doneCount })}</p>
    </div>

    {#if view.done.length}
      <h3>{t('sera.doneTitle')}</h3>
      <ul class="list">
        {#each doneList as x (x.key)}
          <li class="row"><span class="ck" aria-hidden="true"><Icon name="check" size={14} /></span><span class="tx">{x.label}</span></li>
        {/each}
      </ul>
      {#if hidden > 0}
        <button type="button" class="more" onclick={() => { allDone = !allDone; }}>
          {allDone ? t('sera.doneLess') : t('sera.doneMore', { count: hidden })}
        </button>
      {/if}
    {/if}

    {#if view.open.length || view.habitsOpen.length}
      <h3>{t('sera.openTitle')}</h3>
      {#if view.open.length}
        <p class="hint">{t('sera.openHint')}</p>
        <ul class="list">
          {#each view.open as x (x.i)}
            <li class="row">
              <span class="op" aria-hidden="true"></span><span class="tx">{x.testo}</span>
              {#if x.moved}
                <span class="moved">{t('sera.inTomorrow')}</span>
              {:else}
                <button type="button" class="pill" aria-label={t('sera.toTomorrowA11y', { t: x.testo })} onclick={() => toTomorrow(x)}>{t('sera.toTomorrow')}</button>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
      {#if view.habitsOpen.length}<p class="hint">{t('sera.habitsOpen')}</p>{/if}
    {/if}
  {/if}

  <label class="nl" for="sera-note">{t('sera.noteLabel')}</label>
  <textarea id="sera-note" rows="2" maxlength={NOTE_MAX} placeholder={t('sera.notePh')} bind:value={note} oninput={onNote} onblur={saveNote}></textarea>

  <a class="cta" href={href('pianifica')}>{t('sera.tomorrow')}</a>
</PageSheet>

<style>
  .close {
    position: absolute; z-index: 3; top: calc(max(var(--safe-top), 12px) + 2px); right: calc(12px + var(--safe-right));
    width: 44px; height: 44px; display: grid; place-items: center; border-radius: 50%; color: var(--on-sky);
  }
  .sum { display: flex; align-items: center; gap: 16px; margin: 16px 0 4px; padding: 14px 16px; border-radius: var(--r-md); background: var(--card); border: 1px solid var(--card-edge); }
  .ring {
    flex: none; width: 72px; height: 72px; border-radius: 50%; display: grid; place-items: center;
    background: conic-gradient(var(--acc) 0 var(--p), var(--acc-soft) var(--p) 100%);
  }
  .ring span { width: 56px; height: 56px; border-radius: 50%; background: var(--tile); display: grid; place-items: center; font: 500 20px var(--serif); }
  .tone { margin: 0; font: 500 15px/1.4 var(--sans); color: var(--ink); }
  .tone.solo { margin: 24px 0 8px; font: 400 19px/1.4 var(--serif); color: var(--ink2); text-align: center; }
  h3 { font: 500 22px var(--serif); margin: 24px 0 8px; }
  .hint { margin: 0 0 6px; font: 400 14px/1.4 var(--sans); color: var(--ink2); }
  .list { list-style: none; margin: 0; padding: 0; }
  .row { display: flex; align-items: center; gap: 12px; min-height: 48px; border-bottom: 1px solid var(--line); font: 400 16px var(--sans); }
  .row:last-child { border-bottom: 0; }
  .tx { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .ck { flex: none; width: 22px; height: 22px; border-radius: 50%; background: var(--ok); color: var(--on-acc); display: grid; place-items: center; }
  .op { flex: none; width: 22px; height: 22px; border-radius: 50%; border: 1.5px solid var(--ink3); box-sizing: border-box; }
  .pill {
    flex: none; min-height: 44px; padding: 0 16px; border-radius: var(--r-full); border: 1.5px solid var(--acc);
    background: transparent; color: var(--acc); font: 600 14px var(--sans);
  }
  .pill:active { background: var(--acc-soft); }
  .moved { flex: none; font: 600 13px var(--sans); color: var(--ink2); }
  .more { min-height: 44px; padding: 0; border: 0; background: none; color: var(--acc); font: 600 14px var(--sans); }
  .nl { display: block; margin: 24px 0 8px; font: 500 22px var(--serif); }
  textarea {
    width: 100%; box-sizing: border-box; padding: 12px 14px; border-radius: var(--r-sm); border: 1px solid var(--line);
    background: var(--tile); color: var(--ink); font: 400 16px/1.4 var(--sans); resize: vertical;
  }
  .cta {
    display: flex; align-items: center; justify-content: center; min-height: 50px; margin-top: 24px; border-radius: var(--r-full);
    background: var(--acc); color: var(--on-acc); font: 600 15px var(--sans); text-decoration: none;
  }
</style>
