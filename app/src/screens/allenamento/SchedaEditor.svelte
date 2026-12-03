<script>
  // Editor di una scheda a tutto schermo: nome, giorni (avviso se un giorno è di un'altra scheda attiva: salvando passa a
  // questa), esercizi (nome, recupero, nota, su/giù/elimina, unisci al precedente = superserie), serie kg × ripetizioni
  // (aggiungi, duplica l'ultima, elimina). Salva → validatePlan (errori elencati, testi della vecchia app in italiano).
  // id null = nuova scheda. Annulla con modifiche → conferma. Esc = Annulla. Focus intrappolato (tranne con una conferma sopra).
  import { onMount, tick, untrack } from 'svelte';
  import { t } from '../../i18n/index.js';
  import { toast } from '../../lib/toast.js';
  import { trapFocus } from '../../lib/focus.js';
  import {
    findPlan, newDraft, draftFromPlan, toggleDay, dayConflicts, toggleJoin, joinedToPrev, addExercise, moveExercise,
    removeExercise, addSet, delSet, saveDraft, archivePlan, restorePlan, deletePlan, PLAN_LIMITS,
  } from '../../lib/allenamento-data.js';
  import { dayName } from './fmt.js';
  import ConfirmDialog from '../../components/ui/ConfirmDialog.svelte';

  let { id = null, onclose } = $props();

  // l'editor si apre per una scheda e resta su quella (Schede lo ricrea per un altro id)
  const plan0 = untrack(() => (id ? findPlan(id) : null));
  let d = $state(plan0 ? draftFromPlan(plan0) : newDraft());
  const snap = JSON.stringify(d);
  const dirty = $derived(JSON.stringify(d) !== snap);
  let errors = $state([]);
  const conflicts = $derived(dayConflicts(d));
  const isNew = !plan0;

  let dlg = $state({ open: false, title: '', message: '', warn: '', confirmLabel: '', danger: true, run: null });
  const ask = o => { dlg = { open: true, warn: '', danger: true, message: '', ...o }; };

  function cancel() {
    if (!dirty) { onclose?.(); return; }
    ask({ title: t('allenamento.ed.discardTitle'), message: t('allenamento.ed.discardMsg'), confirmLabel: t('allenamento.ed.discardOk'), run: () => onclose?.() });
  }
  async function save() {
    const r = saveDraft($state.snapshot(d));
    if (!r.ok) {
      errors = r.errors;
      await tick();
      root?.querySelector('.errs')?.focus();
      return;
    }
    errors = [];
    toast(r.moved ? t('allenamento.ed.savedMoved', { count: r.moved }) : t('allenamento.ed.saved'));
    onclose?.();
  }
  function archive() {
    archivePlan(d.id);
    toast(d.stato === 'proposta' ? t('allenamento.schede.discarded') : t('allenamento.ed.archived'));
    onclose?.();
  }
  function restore() {
    const n = restorePlan(d.id);
    toast(n > 0 ? t('allenamento.ed.restoredMoved', { count: n }) : t('allenamento.ed.restored'));
    onclose?.();
  }
  function askDelete() {
    ask({
      title: t('allenamento.ed.delTitle'), message: t('allenamento.ed.delMsg', { name: d.nome }), warn: t('allenamento.del.warn'),
      confirmLabel: t('allenamento.ed.delOk'), run: () => { deletePlan(d.id); toast(t('allenamento.ed.deleted')); onclose?.(); },
    });
  }
  function askRemoveEx(i) {
    const e = d.esercizi[i];
    if (!e.nome.trim() && e.serie.every(s => !String(s.reps).trim() && !String(s.kg).trim())) { removeExercise(d, i); return; }
    ask({ title: t('allenamento.ed.exDelTitle'), message: e.nome || t('allenamento.exN', { n: i + 1 }), confirmLabel: t('allenamento.ed.exDelOk'), run: () => removeExercise(d, i) });
  }
  async function addEx() {
    if (!addExercise(d)) { toast(t('allenamento.ed.maxEx', { n: PLAN_LIMITS.esercizi })); return; }
    await tick();
    const ins = root?.querySelectorAll('.exn');
    ins?.[ins.length - 1]?.focus();
  }
  function addS(i, dup) { if (!addSet(d, i, dup)) toast(t('allenamento.ed.maxSets', { n: PLAN_LIMITS.serie })); }

  let root = $state();
  onMount(() => {
    const prevOv = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    const opener = document.activeElement;
    tick().then(() => root?.querySelector(isNew ? '#ed-name' : '.ehead h2')?.focus());
    return () => {
      document.documentElement.style.overflow = prevOv;
      if (opener && opener.focus && document.contains(opener)) opener.focus();
    };
  });
  $effect(() => { if (!root || dlg.open) return; return trapFocus(root); });
  function onKey(e) { if (e.key === 'Escape' && !e.defaultPrevented && !dlg.open) { e.preventDefault(); cancel(); } }

  const title = $derived(isNew ? t('allenamento.ed.newTitle') : d.stato === 'proposta' ? t('allenamento.ed.propTitle') : t('allenamento.ed.editTitle'));
</script>

<svelte:window onkeydown={onKey} />

<div class="ed" bind:this={root} role="dialog" aria-modal="true" aria-labelledby="ed-title" tabindex="-1">
  <header class="ehead">
    <button class="tb" type="button" onclick={cancel}>{t('common.cancel')}</button>
    <h2 id="ed-title" tabindex="-1">{title}</h2>
    <button class="tb save" type="button" onclick={save}>{t('allenamento.ed.save')}</button>
  </header>

  <div class="ebody">
    {#if errors.length}
      <div class="errs" role="alert" tabindex="-1">
        <b>{t('allenamento.ed.errTitle')}</b>
        <ul>{#each errors as er, i (i)}<li>{er}</li>{/each}</ul>
      </div>
    {/if}

    <label class="lb" for="ed-name">{t('allenamento.ed.name')}</label>
    <input id="ed-name" class="nm" bind:value={d.nome} maxlength={PLAN_LIMITS.nome} placeholder={t('allenamento.ed.namePh')} autocomplete="off" />

    <div class="lb" id="ed-days">{t('allenamento.ed.days')}</div>
    <div class="days" role="group" aria-labelledby="ed-days">
      {#each [1, 2, 3, 4, 5, 6, 7] as g (g)}
        <button class="day" class:on={d.giorni.includes(g)} type="button" aria-pressed={d.giorni.includes(g)}
          aria-label={dayName(g, 'long')} onclick={() => toggleDay(d, g)}>{dayName(g, 'narrow')}</button>
      {/each}
    </div>
    {#if conflicts.length}
      <p class="warn">{#each conflicts as c, i (c.g)}{i ? ' ' : ''}{t('allenamento.ed.conflict', { day: dayName(c.g, 'long'), name: c.plan.nome })}{/each}</p>
    {:else if !d.giorni.length}
      <p class="hint">{t('allenamento.ed.noDays')}</p>
    {/if}

    <h3>{t('allenamento.ed.exercises')}</h3>
    {#each d.esercizi as e, i (e.id)}
      {@const joined = joinedToPrev(d, i)}
      {#if i > 0}
        <button class="join" class:on={joined} type="button" aria-pressed={joined} onclick={() => toggleJoin(d, i)}>
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M9 7H7a5 5 0 000 10h2M15 7h2a5 5 0 010 10h-2M8 12h8" /></svg>
          {joined ? t('allenamento.ed.split') : t('allenamento.ed.join')}
        </button>
      {/if}
      <section class="exc" class:ss={!!e.gruppo} aria-label={e.nome || t('allenamento.exN', { n: i + 1 })}>
        <div class="exh">
          <span class="num">{i + 1}</span>
          <input class="exn" bind:value={e.nome} maxlength={PLAN_LIMITS.nome} placeholder={t('allenamento.ed.exPh')} aria-label={t('allenamento.ed.exName', { n: i + 1 })} autocomplete="off" />
          <button class="ib" type="button" disabled={i === 0} aria-label={t('allenamento.ed.up')} onclick={() => moveExercise(d, i, -1)}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg>
          </button>
          <button class="ib" type="button" disabled={i === d.esercizi.length - 1} aria-label={t('allenamento.ed.down')} onclick={() => moveExercise(d, i, 1)}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
          </button>
          <button class="ib del" type="button" aria-label={t('allenamento.ed.exDel')} onclick={() => askRemoveEx(i)}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>

        <div class="sets">
          <div class="sh" aria-hidden="true"><span></span><span>{t('allenamento.kg')}</span><span></span><span>{t('allenamento.ed.reps')}</span><span></span></div>
          {#each e.serie as x, j (j)}
            <div class="set">
              <span class="sn">{j + 1}</span>
              <input class="sv" bind:value={x.kg} inputmode="decimal" placeholder="0" aria-label={t('allenamento.ed.setKg', { n: j + 1 })} autocomplete="off" />
              <span class="sx" aria-hidden="true">×</span>
              <input class="sv" bind:value={x.reps} inputmode="numeric" placeholder={t('allenamento.max')} aria-label={t('allenamento.ed.setReps', { n: j + 1 })} autocomplete="off" />
              <button class="ib del" type="button" disabled={e.serie.length <= 1} aria-label={t('allenamento.ed.setDel', { n: j + 1 })} onclick={() => delSet(d, i, j)}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
          {/each}
          <div class="sadd">
            <button class="pill" type="button" onclick={() => addS(i, false)}>{t('allenamento.ed.addSet')}</button>
            <button class="pill" type="button" onclick={() => addS(i, true)}>{t('allenamento.ed.dupSet')}</button>
          </div>
        </div>

        <div class="extra">
          <label class="mini">
            <span>{t('allenamento.ed.rest')}</span>
            <input class="sv rs" bind:value={e.recupero} inputmode="numeric" autocomplete="off" />
            <span class="u">{t('allenamento.ed.sec')}</span>
          </label>
          <input class="nt" bind:value={e.nota} maxlength="300" placeholder={t('allenamento.ed.notePh')} aria-label={t('allenamento.ed.note')} autocomplete="off" />
        </div>
      </section>
    {/each}
    <button class="addex" type="button" onclick={addEx}>{t('allenamento.ed.addEx')}</button>

    {#if !isNew}
      <div class="foot">
        {#if d.stato === 'archiviata'}
          <button class="fb" type="button" onclick={restore}>{t('allenamento.ed.restore')}</button>
          <button class="fb red" type="button" onclick={askDelete}>{t('allenamento.ed.delete')}</button>
        {:else}
          <button class="fb" type="button" onclick={archive}>{d.stato === 'proposta' ? t('allenamento.schede.discard') : t('allenamento.ed.archive')}</button>
        {/if}
      </div>
    {/if}
  </div>
</div>

<ConfirmDialog bind:open={dlg.open} title={dlg.title} message={dlg.message} warn={dlg.warn} confirmLabel={dlg.confirmLabel}
  danger={dlg.danger} onconfirm={() => dlg.run?.()} />

<style>
  .ed {
    position: fixed; inset: 0; z-index: 60; background: var(--paper); color: var(--ink); display: flex; flex-direction: column;
    outline: none; animation: up .3s cubic-bezier(.2, .8, .2, 1);
  }
  @keyframes up { from { transform: translateY(24px); opacity: 0; } }
  .ehead {
    flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: calc(max(var(--safe-top), 12px) + 4px) calc(10px + var(--safe-right)) 8px calc(10px + var(--safe-left));
    background: var(--sky); box-shadow: 0 1px 0 var(--line);
  }
  .ehead h2 { font: 500 19px var(--serif); text-align: center; flex: 1; min-width: 0; outline: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tb {
    min-height: 44px; padding: 0 14px; border-radius: var(--r-full); background: var(--glass); color: var(--on-sky); font: 600 15px var(--sans);
    -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); transition: transform .15s;
  }
  .tb.save { background: var(--acc); color: var(--on-acc); }
  .tb:active { transform: scale(.96); }

  .ebody {
    flex: 1; overflow-y: auto; -webkit-overflow-scrolling: touch;
    padding: 16px calc(20px + var(--safe-right)) calc(40px + var(--safe-bottom)) calc(20px + var(--safe-left));
    max-width: 640px; width: 100%; margin: 0 auto;
  }
  .errs { padding: 12px 16px; border-radius: var(--r-md); background: var(--acc-soft); margin-bottom: 16px; outline: none; }
  .errs b { font: 600 14px var(--sans); color: var(--alert); }
  .errs ul { margin: 6px 0 0 18px; font: 400 14px/1.45 var(--sans); }
  .lb { display: block; font: 600 12px var(--sans); color: var(--ink3); padding: 0 4px; margin: 16px 0 6px; }
  .lb:first-child { margin-top: 0; }
  input {
    width: 100%; border: 0; border-radius: var(--r-sm); background: var(--tile); color: var(--ink); outline: none;
    font: 400 16px/1.3 var(--sans); padding: 12px 14px; transition: box-shadow .15s;
  }
  input:focus-visible { box-shadow: inset 0 0 0 2px var(--acc); }
  input::placeholder { color: var(--ink3); }
  .nm { font: 500 22px var(--serif); padding: 12px 16px; }

  .days { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; }
  .day {
    height: 44px; border-radius: 50%; max-width: 48px; width: 100%; justify-self: center; background: var(--tile); color: var(--ink2);
    font: 600 14px var(--sans); transition: background .2s, color .2s, transform .15s;
  }
  .day:active { transform: scale(.94); }
  .day.on { background: var(--acc); color: var(--on-acc); }
  .warn { margin-top: 10px; font: 400 13px/1.45 var(--sans); color: var(--alert); }
  .hint { margin-top: 10px; font: 400 13px/1.45 var(--sans); color: var(--ink3); }

  h3 { font: 500 22px var(--serif); margin: 32px 0 12px; }
  .exc { background: var(--tile); border-radius: var(--r-md); padding: 10px 8px 12px 12px; }
  .exc.ss { box-shadow: inset 3px 0 0 var(--acc); }
  .exc + .exc { margin-top: 10px; }
  .exc input { background: var(--paper); }
  .exh { display: flex; align-items: center; gap: 2px; }
  .num { font: 600 13px var(--sans); color: var(--ink3); width: 20px; flex: none; text-align: center; }
  .exn { flex: 1; min-width: 0; font: 500 17px var(--serif); margin: 0 4px; }
  .ib { width: 40px; height: 44px; flex: none; display: grid; place-items: center; border-radius: 12px; color: var(--ink2); transition: background .15s; }
  .ib:active:not(:disabled) { background: var(--line); }
  .ib:disabled { opacity: .3; }
  .ib.del { color: var(--ink3); }

  .sets { margin-top: 8px; }
  .sh, .set { display: grid; grid-template-columns: 20px 1fr 16px 1fr 40px; align-items: center; gap: 6px; }
  .sh { font: 600 11px var(--sans); color: var(--ink3); text-align: center; padding-bottom: 2px; }
  .set + .set { margin-top: 6px; }
  .sn { font: 600 13px var(--sans); color: var(--ink3); text-align: center; }
  .sx { text-align: center; color: var(--ink3); font: 400 16px var(--serif); }
  .sv { text-align: center; font: 500 18px var(--serif); font-variant-numeric: tabular-nums; padding: 10px 6px; }
  .sadd { display: flex; gap: 6px; margin-top: 8px; padding-left: 26px; flex-wrap: wrap; }
  .pill {
    min-height: 36px; padding: 0 14px; border-radius: var(--r-full); background: var(--paper); color: var(--acc); font: 600 13px var(--sans);
    position: relative; transition: transform .15s;
  }
  .pill::after { content: ''; position: absolute; inset: -4px 0; }
  .pill:active { transform: scale(.97); }
  .extra { display: flex; gap: 8px; margin-top: 10px; padding-left: 26px; align-items: center; flex-wrap: wrap; }
  .mini { display: flex; align-items: center; gap: 6px; font: 500 13px var(--sans); color: var(--ink2); }
  .mini .rs { width: 64px; padding: 8px 4px; font-size: 16px; }
  .mini .u { color: var(--ink3); }
  .nt { flex: 1; min-width: 140px; padding: 10px 12px; font-size: 16px; }

  .join {
    display: flex; align-items: center; justify-content: center; gap: 6px; margin: 4px auto; min-height: 36px; padding: 0 14px;
    border-radius: var(--r-full); color: var(--ink3); font: 500 12px var(--sans); position: relative;
  }
  .join::after { content: ''; position: absolute; inset: -4px 0; }
  .join.on { color: var(--acc); background: var(--acc-soft); }
  .addex {
    display: block; width: 100%; min-height: 56px; margin-top: 12px; border-radius: var(--r-md); color: var(--acc); font: 600 15px var(--sans);
    box-shadow: inset 0 0 0 1.5px var(--line); transition: background .15s;
  }
  .addex:active { background: var(--tile); }
  .foot { display: flex; flex-direction: column; gap: 4px; margin-top: 32px; }
  .fb { min-height: 48px; border-radius: var(--r-full); font: 500 15px var(--sans); color: var(--ink2); }
  .fb:active { background: var(--tile); }
  .fb.red { color: var(--alert); }
  @media (prefers-reduced-motion: reduce) { .ed { animation: none; } }
</style>
