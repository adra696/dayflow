<script>
  // Storico: giorni con una sessione iniziata o cardio fatto, più recenti in alto, raggruppati per mese.
  // Riga compatta: giorno (numero grande + giorno della settimana) · scheda o cardio · serie e durata a destra.
  // Tocco = foglio di dettaglio (serie, carichi, cardio) con "Apri il giorno" ed "Elimina allenamento".
  import { tick } from 'svelte';
  import { t, has, fmtDate } from '../../i18n/index.js';
  import { toast } from '../../lib/toast.js';
  import { dataVersion, todayStr } from '../../lib/data.js';
  import { historyList, historyDetail, deleteDay } from '../../lib/allenamento-data.js';
  import { fmtDur, fmtVol, setText, cap } from './fmt.js';
  import Cover from './Cover.svelte';
  import BottomSheet from '../../components/ui/BottomSheet.svelte';
  import ConfirmDialog from '../../components/ui/ConfirmDialog.svelte';

  let { onopenday } = $props();

  const list = $derived(($dataVersion, historyList(todayStr())));
  const months = $derived.by(() => {
    const out = [];
    for (const it of list) {
      const m = it.ds.slice(0, 7);
      if (!out.length || out[out.length - 1].m !== m) out.push({ m, items: [] });
      out[out.length - 1].items.push(it);
    }
    return out;
  });
  const monthLabel = m => cap(fmtDate(m + '-01', { month: 'long', year: 'numeric' }));

  let openDs = $state(null);
  let sheetOpen = $state(false);
  const det = $derived(openDs ? ($dataVersion, historyDetail(openDs)) : null);
  function open(ds) { openDs = ds; sheetOpen = true; }
  // il giorno è sparito (eliminato altrove) → foglio chiuso
  $effect(() => { if (sheetOpen && det && !det.session && !det.cardio.length) sheetOpen = false; });

  let askDel = $state(false);
  async function del() {
    sheetOpen = false; // prima il foglio si chiude (due focus trap si contendono il Tab)
    await tick();
    askDel = true;
  }
  function doDel() { if (deleteDay(openDs)) toast(t('allenamento.del.done')); }
  function goDay() { const ds = openDs; sheetOpen = false; onopenday?.(ds); }

  const rowMeta = it => it.session
    ? [t('allenamento.setsOf', { done: it.stats.serieFatte, total: it.stats.serieTotali }), fmtDur(it.stats.durataMs)].filter(Boolean).join(' · ')
    : '';
  // tipo salvato in italiano dalla vecchia app ("Corsa") → nome nella lingua dell'app; un tipo scritto a mano resta com'è
  const cardioName = c => (c.tipo ? (has('allenamento.cardio.tipi.' + c.tipo) ? t('allenamento.cardio.tipi.' + c.tipo) : c.tipo) : t('allenamento.cardio.generic'));
  const cardioMeta = c => [c.km != null && c.km !== '' ? t('allenamento.cardio.km', { km: c.km }) : '', c.min != null ? t('allenamento.durMin', { min: c.min }) : '', c.kcal != null ? t('allenamento.cardio.kcal', { kcal: c.kcal }) : ''].filter(Boolean).join(' · ');
</script>

<Cover kicker={t('allenamento.storico.kicker')} title={t('allenamento.storico.title')} size="md" />

<main class="sheet">
  {#if !list.length}
    <p class="empty">{t('allenamento.storico.empty')}</p>
  {:else}
    {#each months as mo (mo.m)}
      <h3>{monthLabel(mo.m)}</h3>
      <div class="list">
        {#each mo.items as it (it.ds)}
          <button class="row" type="button" onclick={() => open(it.ds)}>
            <span class="dd" aria-hidden="true"><b>{fmtDate(it.ds, { day: 'numeric' })}</b><small>{fmtDate(it.ds, { weekday: 'short' })}</small></span>
            <span class="sr-only">{fmtDate(it.ds, 'long')}</span>
            <span class="mid">
              <b>{it.session ? it.name || t('allenamento.untitled') : it.cardio.filter(Boolean).join(', ') || t('allenamento.cardio.generic')}</b>
              {#if it.session && it.cardio.length}<span>{t('allenamento.storico.plusCardio', { tipi: it.cardio.filter(Boolean).join(', ') || t('allenamento.cardio.generic') })}</span>
              {:else if !it.session}<span>{t('allenamento.cardio.title')}</span>{/if}
            </span>
            {#if it.session}
              <span class="rt">
                {rowMeta(it)}
                {#if it.status === 'abbandonata'}<small>{t('allenamento.st.abandoned')}</small>{:else if it.status === 'in_corso'}<small class="on">{t('allenamento.st.live')}</small>{/if}
              </span>
            {/if}
          </button>
        {/each}
      </div>
    {/each}
  {/if}
</main>

<BottomSheet bind:open={sheetOpen} label={openDs ? fmtDate(openDs, 'long') : ''} height="auto">
  {#if det}
    <p class="dk">{cap(fmtDate(det.ds, 'full'))}</p>
    <h2 class="dt">{det.session ? det.name || t('allenamento.untitled') : t('allenamento.cardio.title')}</h2>
    {#if det.session}
      <div class="big3">
        <div><b>{fmtDur(det.stats.durataMs) || '—'}</b><span>{t('allenamento.stat.dur')}</span></div>
        <div><b>{det.stats.serieFatte}<small>/{det.stats.serieTotali}</small></b><span>{t('allenamento.stat.sets')}</span></div>
        <div><b>{fmtVol(det.stats.volumeKg) || '—'}</b><span>{t('allenamento.stat.vol')}</span></div>
      </div>
      <div class="exs">
        {#each det.exercises as e (e.i)}
          <div class="ex" class:ss={!!e.mark}>
            <div class="en">{e.nome || t('allenamento.exN', { n: e.i + 1 })}</div>
            <div class="sl">
              {#each e.serie as x, j (j)}
                <span class:no={!x.fatto}>{setText(x.kg, x.reps)}</span>
              {/each}
            </div>
          </div>
        {/each}
      </div>
    {/if}
    {#if det.cardio.length}
      <h3 class="ch">{t('allenamento.cardio.title')}</h3>
      {#each det.cardio as c (c.id)}
        <div class="cardio"><b>{cardioName(c)}</b><span>{cardioMeta(c)}</span></div>
      {/each}
    {/if}
  {/if}
  {#snippet footer()}
    <button class="go" type="button" onclick={goDay}>{t('allenamento.storico.openDay')}</button>
    {#if det && det.session}<button class="red" type="button" onclick={del}>{t('allenamento.menuDelete')}</button>{/if}
  {/snippet}
</BottomSheet>

<ConfirmDialog bind:open={askDel} title={t('allenamento.del.title')} message={t('allenamento.del.msg')} warn={t('allenamento.del.warn')}
  confirmLabel={t('allenamento.del.ok')} onconfirm={doDel} />

<style>
  .sheet {
    position: relative; margin-top: calc(-1 * var(--r-lg)); background: var(--paper); border-radius: var(--r-lg) var(--r-lg) 0 0;
    padding: 16px calc(20px + var(--safe-right)) calc(var(--tabbar-gap) + var(--tabbar-h) + 40px) calc(20px + var(--safe-left));
    min-height: 60vh;
  }
  h3 { font: 500 22px var(--serif); margin: 32px 0 12px; }
  h3:first-child { margin-top: 12px; }
  .empty { margin-top: 12px; font: 400 19px/1.35 var(--serif); color: var(--ink2); }

  .list { display: flex; flex-direction: column; }
  .row {
    display: flex; align-items: center; gap: 14px; width: 100%; min-height: 64px; padding: 8px 2px; text-align: left; color: var(--ink);
    border-bottom: 1px solid var(--line); transition: background .15s;
  }
  .row:last-child { border-bottom: 0; }
  .row:active { background: var(--tile); }
  .dd { width: 40px; flex: none; text-align: center; }
  .dd b { display: block; font: 500 24px/1 var(--serif); letter-spacing: -.4px; font-variant-numeric: tabular-nums; }
  .dd small { display: block; margin-top: 3px; font: 600 11px var(--sans); color: var(--ink3); text-transform: uppercase; letter-spacing: .6px; }
  .mid { flex: 1; min-width: 0; }
  .mid b { display: block; font: 500 18px var(--serif); letter-spacing: -.2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mid span { display: block; margin-top: 1px; font: 400 12px var(--sans); color: var(--ink3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rt { font: 500 14px var(--sans); color: var(--ink2); text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .rt small { display: block; font: 400 12px var(--sans); color: var(--ink3); }
  .rt small.on { color: var(--acc); font-weight: 600; }

  /* dettaglio */
  .dk { font: 600 13px var(--sans); color: var(--ink3); }
  .dt { font: 500 28px/1.1 var(--serif); letter-spacing: -.6px; margin-top: 4px; overflow-wrap: anywhere; }
  .big3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 16px; }
  .big3 > div { background: var(--card); border: 1px solid var(--card-edge); border-radius: var(--r-md); padding: 12px 14px; }
  .big3 b { display: block; font: 500 22px/1.1 var(--serif); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .big3 b small { font: 400 15px var(--serif); color: var(--ink3); }
  .big3 span { display: block; margin-top: 4px; font: 500 12px var(--sans); color: var(--ink2); }
  .exs { margin-top: 12px; }
  .ex { padding: 10px 0; border-bottom: 1px solid var(--line); }
  .ex:last-child { border-bottom: 0; }
  .ex.ss { padding-left: 12px; border-left: 3px solid var(--acc); border-radius: 2px; }
  .en { font: 500 17px var(--serif); }
  .sl { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-top: 4px; font: 500 14px var(--sans); color: var(--ink2); font-variant-numeric: tabular-nums; }
  .sl .no { color: var(--ink3); text-decoration: line-through; }
  .ch { margin: 20px 0 8px; font-size: 19px; }
  .cardio { background: var(--card); border: 1px solid var(--card-edge); border-radius: var(--r-md); padding: 12px 16px; }
  .cardio + .cardio { margin-top: 8px; }
  .cardio b { display: block; font: 500 17px var(--serif); }
  .cardio span { display: block; margin-top: 2px; font: 500 12px var(--sans); color: var(--ink2); }
  .go {
    display: block; width: 100%; height: 56px; border-radius: 18px; background: var(--acc); color: var(--on-acc); font: 600 17px var(--sans);
    box-shadow: 0 10px 24px rgba(180, 96, 60, .35); transition: transform .15s;
  }
  .go:active { transform: scale(.985); }
  .red { display: block; width: 100%; min-height: 48px; margin-top: 4px; border-radius: var(--r-full); color: var(--alert); font: 500 15px var(--sans); }
  .red:active { background: var(--tile); }
</style>
