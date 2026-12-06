<script>
  // Pagina di prova (#/prova): tutti i componenti comuni, cambio accento, scroll lungo (fascia → capsula),
  // foglio/conferma/avviso, i18n (plurale, data, ora, numero) e il collegamento ai moduli di ../js/.
  import { t, fmtDate, fmtTime, fmtNumber } from '../i18n/index.js';
  import { toast } from '../lib/toast.js';
  import DawnBand from '../components/shell/DawnBand.svelte';
  import PageSheet from '../components/shell/PageSheet.svelte';
  import AccentPicker from '../components/AccentPicker.svelte';
  import Button from '../components/ui/Button.svelte';
  import Field from '../components/ui/Field.svelte';
  import ListGroup from '../components/ui/ListGroup.svelte';
  import ListRow from '../components/ui/ListRow.svelte';
  import Switch from '../components/ui/Switch.svelte';
  import BottomSheet from '../components/ui/BottomSheet.svelte';
  import ConfirmDialog from '../components/ui/ConfirmDialog.svelte';
  import FlowDemo from '../components/flow/FlowDemo.svelte';
  // moduli puri della vecchia app, importati da ../js/ senza copiarli
  import { fmtKg } from '@legacy/allenamenti-data.js';
  import { feedDomain } from '@legacy/feedrank.js';
  import { actionLabel } from '@legacy/coach-data.js';
  import { offsetDate, todayStr } from '@legacy/utils.js';
  // dati veri (lib/data.js) e interruttori dei moduli (lib/features.js)
  import {
    dataVersion, selectedDate, syncState, dayView, setSelectedDate, goToday, toggleHabit, toggleHabitSkip,
    toggleTask, setTaskText, toggleImpegno, syncNow, APP_VERSION,
  } from '../lib/data.js';
  import { FEATURE_IDS, FEATURES, canOverride, offByBuild, setDevFeaturesOff } from '../lib/features.js';

  let name = $state('');
  let note = $state('');
  let sound = $state(true);
  let focus = $state(false);
  let sheetOpen = $state(false);
  let dialogOpen = $state(false);
  let count = $state(1);
  let ask = $state('');
  let syncing = $state(false);
  const now = new Date();

  const nameError = $derived(name && !/\p{L}/u.test(name) ? t('prova.fieldError') : '');
  const actionDemo = actionLabel({ tipo: 'cardio', op: 'previsto', id: 'x', data: offsetDate(todayStr(), 2), titolo: 'Corsa' }, todayStr());

  // giorno reale: si ricalcola a ogni cambiamento di S (azione locale o caricamento dal cloud)
  const day = $derived(($dataVersion, dayView($selectedDate)));
  const isToday = $derived($selectedDate === todayStr());
  const dayDate = $derived(new Date($selectedDate + 'T12:00:00'));

  async function doSync() {
    if (syncing) return;
    syncing = true;
    const r = await syncNow();
    syncing = false;
    toast(t(r.ok ? (r.had ? 'sync.doneChanges' : 'sync.doneAll') : 'sync.failed'), r.ok ? 1800 : 3500);
  }

  // solo in sviluppo: spegne/accende un modulo per prova (localStorage) e ricarica
  function toggleFeature(id) {
    const off = FEATURE_IDS.filter(f => (f === id ? FEATURES[f] : !FEATURES[f]) && !offByBuild(f));
    if (setDevFeaturesOff(off)) location.reload();
  }
</script>

<DawnBand kicker={t('prova.kicker')} title={t('screens.prova')} capsule={t('screens.prova')} />
<PageSheet>
  <h2>{t('prova.accentTitle')}</h2>
  <AccentPicker />
  <p class="hint">{t('prova.accentFoot')}</p>

  <h2>{t('prova.buttonsTitle')}</h2>
  <div class="btns">
    <Button onclick={() => toast(t('prova.toastMsg'))}>{t('prova.primary')}</Button>
    <Button variant="secondary">{t('prova.secondary')}</Button>
    <Button variant="text">{t('prova.text')}</Button>
    <Button variant="danger" onclick={() => (dialogOpen = true)}>{t('prova.danger')}</Button>
    <Button disabled>{t('prova.disabled')}</Button>
  </div>
  <div class="mt"><Button block onclick={() => (sheetOpen = true)}>{t('prova.openSheet')}</Button></div>

  <h2>{t('prova.fieldsTitle')}</h2>
  <div class="fields">
    <Field label={t('prova.fieldName')} placeholder={t('prova.fieldNamePh')} hint={t('prova.fieldNameHint')} error={nameError} bind:value={name} autocomplete="off" />
    <Field label={t('prova.fieldNote')} placeholder={t('prova.fieldNotePh')} multiline bind:value={note} />
  </div>

  <h2>{t('prova.rowsTitle')}</h2>
  <ListGroup>
    <ListRow icon="✅" title={t('prova.rowHabits')} sub={t('prova.rowHabitsSub')} value={t('prova.rowHabitsVal')} chevron onclick={() => toast(t('prova.rowHabits'))} />
    <ListRow icon="🔄" title={t('prova.rowSync')} tone="acc" onclick={() => toast(t('prova.toastMsg'))} />
  </ListGroup>
  <ListGroup>
    <ListRow title={t('prova.rowLogout')} tone="danger" onclick={() => (dialogOpen = true)} />
  </ListGroup>

  <h2>{t('prova.switchTitle')}</h2>
  <ListGroup>
    <ListRow icon="🔔" title={t('prova.switchSound')}>
      {#snippet trailing()}<Switch bind:checked={sound} label={t('prova.switchSound')} />{/snippet}
    </ListRow>
    <ListRow icon="🎯" title={t('prova.switchFocus')}>
      {#snippet trailing()}<Switch bind:checked={focus} label={t('prova.switchFocus')} />{/snippet}
    </ListRow>
  </ListGroup>

  <h2>{t('prova.overlaysTitle')}</h2>
  <div class="btns">
    <Button variant="secondary" onclick={() => (sheetOpen = true)}>{t('prova.openSheet')}</Button>
    <Button variant="secondary" onclick={() => (dialogOpen = true)}>{t('prova.openDialog')}</Button>
    <Button variant="secondary" onclick={() => toast(t('prova.toastMsg'))}>{t('prova.showToast')}</Button>
  </div>

  <h2>{t('prova.i18nTitle')}</h2>
  <div class="step">
    <button type="button" onclick={() => (count = Math.max(0, count - 1))} aria-label={t('prova.fewer')}>−</button>
    <span aria-live="polite">{t('prova.habits', { count })}</span>
    <button type="button" onclick={() => (count += 1)} aria-label={t('prova.more')}>+</button>
  </div>
  <ul class="facts">
    <li>{t('prova.today', { data: fmtDate(now, 'full') })}</li>
    <li>{t('prova.now', { ora: fmtTime(now) })}</li>
    <li>{t('prova.number', { n: fmtNumber(1234.5) })}</li>
  </ul>

  <h2>{t('prova.dataTitle')}</h2>
  <div class="daynav">
    <button type="button" onclick={() => setSelectedDate(offsetDate($selectedDate, -1))} aria-label={t('prova.dayPrev')}>‹</button>
    <span class="dn-date">{fmtDate(dayDate, 'long')}</span>
    <button type="button" onclick={() => setSelectedDate(offsetDate($selectedDate, 1))} aria-label={t('prova.dayNext')}>›</button>
  </div>
  {#if !isToday}<div class="mt"><Button variant="text" onclick={goToday}>{t('prova.dayToday')}</Button></div>{/if}
  <p class="pct" aria-live="polite">{day.pct === null ? t('prova.dayNever') : t('prova.dayPct', { pct: day.pct })}</p>

  <h3>{t('prova.dataHabits')}</h3>
  {#if day.habits.length}
    <ul class="dlist">
      {#each day.habits as h (h.id)}
        <li>
          <button type="button" class="chk" class:on={h.fatto} disabled={h.saltato} aria-pressed={h.fatto}
            onclick={() => toggleHabit($selectedDate, h.id)}>
            <span class="dot" aria-hidden="true">{h.fatto ? '✓' : ''}</span>
            <span class="nm" class:off={h.saltato}>{h.nome}</span>
          </button>
          {#if h.settimanale}
            <Button variant="text" onclick={() => toggleHabitSkip($selectedDate, h.id)}>{h.saltato ? t('prova.dataRestore') : t('prova.dataSkip')}</Button>
          {/if}
        </li>
      {/each}
    </ul>
  {:else}<p class="hint">{t('prova.dataNoHabits')}</p>{/if}

  {#if day.impegni.length}
    <h3>{t('prova.dataImpegni')}</h3>
    <ul class="dlist">
      {#each day.impegni as r (r.id)}
        <li>
          <button type="button" class="chk" class:on={r.fatto} aria-pressed={r.fatto} onclick={() => toggleImpegno($selectedDate, r.id)}>
            <span class="dot" aria-hidden="true">{r.fatto ? '✓' : ''}</span><span class="nm">{r.titolo}{r.ora ? " · " + r.ora : ""}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  <h3>{t('prova.dataTasks')}</h3>
  <ul class="dlist">
    {#each day.tasks.length ? day.tasks : [0, 1, 2].map(i => ({ i, testo: '', fatto: false })) as task (task.i)}
      <li>
        <button type="button" class="chk solo" class:on={task.fatto} disabled={!task.testo.trim()} aria-pressed={task.fatto}
          aria-label={t('prova.dataTaskDone', { n: task.i + 1 })} onclick={() => toggleTask($selectedDate, task.i)}>
          <span class="dot" aria-hidden="true">{task.fatto ? '✓' : ''}</span>
        </button>
        <input class="tin" value={task.testo} placeholder={t('prova.dataTaskPh', { n: task.i + 1 })} aria-label={t('prova.dataTaskPh', { n: task.i + 1 })}
          oninput={e => setTaskText($selectedDate, task.i, e.currentTarget.value)} />
      </li>
    {/each}
  </ul>

  <h3>{t('prova.dataSync')}</h3>
  <ListGroup>
    <ListRow icon="🔄" title={t('sync.' + $syncState.status)} sub={$syncState.online ? '' : t('sync.offlineNow')}
      value={$syncState.queued ? t('sync.queued', { count: $syncState.queued }) : ''} />
    {#if $syncState.wk}
      <ListRow icon="🏋️" title={t('prova.dataWk')} value={$syncState.wk.pending ? t('sync.queued', { count: $syncState.wk.pending }) : t('sync.ok')} />
    {/if}
  </ListGroup>
  <div class="mt"><Button variant="secondary" disabled={syncing} onclick={doSync}>{syncing ? t('sync.syncing') : t('sync.now')}</Button></div>

  <h3>{t('prova.featuresTitle')}</h3>
  <ListGroup>
    {#each FEATURE_IDS as id (id)}
      <ListRow title={t('features.' + id)} sub={offByBuild(id) ? t('prova.featureBuild') : ''}>
        {#snippet trailing()}
          {#if canOverride && !offByBuild(id)}
            <Switch checked={FEATURES[id]} label={t('features.' + id)} onchange={() => toggleFeature(id)} />
          {:else}
            <span class="fv">{FEATURES[id] ? t('prova.featureOn') : t('prova.featureOff')}</span>
          {/if}
        {/snippet}
      </ListRow>
    {/each}
  </ListGroup>
  <p class="hint">{canOverride ? t('prova.featuresDevHint') : t('prova.featuresHint')} · {APP_VERSION}</p>

  <h2>{t('prova.legacyTitle')}</h2>
  <ul class="facts mono">
    <li>{t('prova.legacyKg', { v: fmtKg(52.5) })}</li>
    <li>{t('prova.legacyDomain', { v: feedDomain('https://www.ilpost.it/2026/12/03/notizia/') })}</li>
    <li>{t('prova.legacyAction', { v: actionDemo })}</li>
    <li>{t('prova.legacyDate', { v: offsetDate(todayStr(), 1) })}</li>
  </ul>

  <h2>{t('provaFlow.title')}</h2>
  <FlowDemo />

  <h2>{t('prova.scrollTitle')}</h2>
  <p class="hint">{t('prova.scrollHint')}</p>
  <ListGroup>
    {#each Array.from({ length: 24 }, (_, i) => i + 1) as n (n)}
      <ListRow title={t('prova.row', { n })} />
    {/each}
  </ListGroup>
</PageSheet>

<BottomSheet bind:open={sheetOpen} label={t('prova.sheetTitle')}>
  <h2 class="st">{t('prova.sheetTitle')}</h2>
  <p class="sp">{t('prova.sheetBody')}</p>
  {#each Array.from({ length: 8 }, (_, i) => i) as i (i)}<p class="sp">{t('prova.sheetMore')}</p>{/each}
  {#snippet footer()}
    <Field label={t('prova.sheetAsk')} placeholder={t('prova.sheetAsk')} bind:value={ask} />
  {/snippet}
</BottomSheet>

<ConfirmDialog bind:open={dialogOpen} title={t('prova.dialogTitle')} message={t('prova.dialogMsg')} confirmLabel={t('prova.dialogOk')}
  onconfirm={() => toast(t('prova.toastConfirmed'))} oncancel={() => toast(t('prova.toastCancelled'))} />

<style>
  h2 { font: 500 22px var(--serif); margin: 32px 0 12px; }
  h2:first-child { margin-top: 24px; }
  .hint { font-size: 13px; color: var(--ink2); margin-top: 8px; }
  .btns { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .mt { margin-top: 12px; }
  .fields { display: flex; flex-direction: column; gap: 16px; }
  .step { display: flex; align-items: center; gap: 4px; }
  .step button { width: 44px; height: 44px; border-radius: 50%; background: var(--tile); color: var(--acc); font-size: 20px; }
  .step span { font: 500 17px var(--serif); min-width: 140px; text-align: center; }
  .facts { list-style: none; margin-top: 12px; background: var(--card); border: 1px solid var(--card-edge); border-radius: var(--r-md); padding: 4px 16px; }
  .facts li { padding: 12px 0; font-size: 14px; color: var(--ink2); }
  .facts li + li { border-top: 1px solid var(--line); }
  .facts.mono li { font-variant-numeric: tabular-nums; }
  .st { font: 500 26px/1.2 var(--serif); }
  h3 { font: 600 13px var(--sans); color: var(--ink3); margin: 20px 4px 8px; }
  .daynav { display: flex; align-items: center; gap: 4px; }
  .daynav button { width: 44px; height: 44px; border-radius: 50%; background: var(--tile); color: var(--acc); font-size: 22px; }
  .dn-date { flex: 1; text-align: center; font: 500 17px var(--serif); }
  .pct { font: 500 28px var(--serif); margin-top: 12px; }
  .dlist { list-style: none; background: var(--card); border: 1px solid var(--card-edge); border-radius: var(--r-md); padding: 4px 8px; }
  .dlist li { display: flex; align-items: center; gap: 8px; min-height: 52px; }
  .dlist li + li { border-top: 1px solid var(--line); }
  .chk { flex: 1; display: flex; align-items: center; gap: 12px; min-height: 48px; text-align: left; color: var(--ink); font-size: 15px; }
  .chk.solo { flex: none; width: 44px; justify-content: center; }
  .chk:disabled { cursor: default; }
  .dot { width: 26px; height: 26px; border-radius: 50%; border: 2px solid var(--ink3); display: grid; place-items: center; font-size: 14px; flex: none; color: var(--on-acc); }
  .chk.on .dot { background: var(--acc); border-color: var(--acc); }
  .chk:disabled .dot { opacity: .4; }
  .nm.off { color: var(--ink3); text-decoration: line-through; }
  .tin { flex: 1; min-width: 0; min-height: 44px; border: 0; background: transparent; font: 400 15px var(--sans); color: var(--ink); outline: none; }
  .tin:focus { box-shadow: inset 0 -2px 0 var(--acc); }
  .fv { font-size: 14px; color: var(--ink2); }
  .sp { font-size: 16px; line-height: 1.65; margin-top: 10px; }
</style>
