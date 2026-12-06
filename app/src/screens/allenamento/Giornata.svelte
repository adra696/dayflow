<script>
  // Giornata: un giorno di allenamento. Ripensata rispetto a spike/giornata-g1.html con molto meno testo:
  // copertina = nome della scheda grande + una capsula di stato + una riga (esercizi · serie); sotto l'elenco compatto
  // (nome + serie×reps, "ultima volta" solo se diversa da quello scritto), poi il cardio; un solo pulsante fisso in basso.
  // Le azioni secondarie (Sposta a…, Cambia scheda, Giorno di recupero, Elimina) stanno nel menu ⋯ (foglio dal basso).
  // Swipe orizzontale sulla copertina = giorno prima/dopo (come la fascia di Oggi).
  import { onDestroy, tick } from 'svelte';
  import { t, has, fmtDate } from '../../i18n/index.js';
  import { reducedMotion } from '../../lib/focus.js';
  import { toast } from '../../lib/toast.js';
  import { dataVersion, todayStr, offsetDate } from '../../lib/data.js';
  import {
    dayInfo, moveTargets, startSession, reopenSession, setRestDay, pickPlan, moveTo, undoMoveDay, deleteDay, planLists,
    delCardio, cardioPlanStatus,
  } from '../../lib/allenamento-data.js';
  import { fmtClock } from '@legacy/allenamenti-data.js';
  import { fmtDur, fmtVol, setsText, dayRel, dayShort, cap } from './fmt.js';
  import { audioUnlock } from './fx.js';
  import Cover from './Cover.svelte';
  import CardioSheet from './CardioSheet.svelte';
  import BottomSheet from '../../components/ui/BottomSheet.svelte';
  import ConfirmDialog from '../../components/ui/ConfirmDialog.svelte';

  let { date = $bindable(), menuOpen = $bindable(false), onlive, onvista } = $props();

  let now = $state(Date.now());
  const today = $derived((now, todayStr()));
  const g = $derived(($dataVersion, dayInfo(date, today, now)));
  const isLive = $derived(g.state === 'live');

  // orologio: ogni secondo col cronometro in copertina, altrimenti ogni 30 s (cambio di giorno, chiusura automatica)
  $effect(() => {
    const id = setInterval(() => { now = Date.now(); }, isLive ? 1000 : 30000);
    return () => clearInterval(id);
  });

  // ── testi della copertina ──
  // "Oggi · 3 dicembre"; lontano da oggi dayRel dà già la data intera ("venerdì 11 dicembre")
  const near = $derived(Math.abs(Date.parse(date) - Date.parse(today)) <= 864e5);
  const kicker = $derived(cap(dayRel(date, today)) + (near ? ' · ' + fmtDate(date, 'dayMonth') : ''));
  const title = $derived.by(() => {
    if (g.state === 'rest') return t('allenamento.g.restTitle');
    if (g.state === 'moved') return t('allenamento.g.movedTitle', { day: dayShort(g.movedTo, today) });
    if (g.state === 'none') return t('allenamento.g.noneTitle');
    return g.name || t('allenamento.untitled');
  });
  const size = $derived(['rest', 'moved', 'none'].includes(g.state) || title.length > 14 ? 'lg' : 'xl');
  const chip = $derived.by(() => {
    switch (g.state) {
      case 'todo': return t('allenamento.st.todo');
      case 'planned': return t('allenamento.st.planned');
      case 'missed': return t('allenamento.st.missed');
      case 'abandoned': return t('allenamento.st.abandoned');
      default: return '';
    }
  });
  const meta = $derived(g.exercises.length
    ? [t('allenamento.nEx', { count: g.exercises.length }), t('allenamento.nSets', { count: g.nSets })].join(' · ')
    : '');

  // esercizi a blocchi: le superserie insieme (bordo accento a sinistra)
  const blocks = $derived.by(() => {
    const out = [];
    for (const e of g.exercises) {
      if (e.mark && e.mark !== 'inizio' && out.length && out[out.length - 1].ss) out[out.length - 1].items.push(e);
      else out.push({ ss: e.mark === 'inizio', items: [e] });
    }
    return out;
  });
  const showProgress = $derived(['live', 'done', 'abandoned'].includes(g.state));

  // ── azioni ──
  function start() {
    audioUnlock();
    if (startSession(date)) onlive?.(date);
  }
  function openLive() { audioUnlock(); onlive?.(date); }
  function reopen() { reopenSession(date); onlive?.(date); }
  function restOff() { setRestDay(date, false); }

  // ── conferme (una alla volta; il foglio del menu si chiude prima: due focus trap si contendono il focus) ──
  let dlg = $state({ open: false, title: '', message: '', warn: '', confirmLabel: '', danger: true, run: null });
  async function ask(o) {
    menuOpen = false;
    await tick();
    dlg = { open: true, title: o.title, message: o.message || '', warn: o.warn || '', confirmLabel: o.confirmLabel, danger: o.danger !== false, run: o.run };
  }

  // ── menu ⋯ ──
  let menuMode = $state('menu'); // 'menu' | 'move' | 'pick'
  $effect(() => { if (!menuOpen) menuMode = 'menu'; });
  const plans = $derived(($dataVersion, planLists().active));
  const moves = $derived(menuMode === 'move' ? ($dataVersion, moveTargets(date, today)) : []);

  function doMove(x) {
    if (!x.ok) return;
    const name = g.name || t('allenamento.untitled');
    ask({
      title: t('allenamento.move.confirmTitle', { day: dayShort(x.ds, today) }),
      message: t('allenamento.move.confirmMsg', { name, date: fmtDate(x.ds, 'long') }),
      confirmLabel: t('allenamento.move.ok'), danger: false,
      run: () => {
        if (moveTo(date, x.ds)) toast(t('allenamento.move.done', { day: dayShort(x.ds, today) }));
        else toast(t('allenamento.move.changed'));
      },
    });
  }
  // errori di moveCheck (testo italiano della vecchia app) → chiave i18n; uno non previsto resta com'è
  const MOVE_ERR = {
    "Quel giorno c'è già un allenamento iniziato": 'started',
    "Anche l'allenamento di quel giorno è spostato: annulla prima quello spostamento": 'movedAway',
    'Quel giorno ha già un allenamento spostato da un altro giorno': 'movedHere',
    'Il giorno di arrivo è già passato': 'past',
  };
  function moveNote(x) {
    if (!x.ok) return MOVE_ERR[x.error] ? t('allenamento.move.err.' + MOVE_ERR[x.error]) : x.error;
    if (x.note.kind === 'rest') return t('allenamento.move.noteRest');
    if (x.note.kind === 'replace') return t('allenamento.move.noteReplace', { name: x.note.name || t('allenamento.untitled') });
    return t('allenamento.move.noteFree');
  }
  function doPick(id) {
    menuOpen = false;
    if (pickPlan(date, id)) toast(t('allenamento.pick.done'));
  }
  function askRest() {
    if (g.moveOrigin) {
      ask({
        title: t('allenamento.rest.fromMoveTitle'),
        message: t('allenamento.rest.fromMoveMsg', { day: dayShort(g.moveOrigin, today) }),
        confirmLabel: t('allenamento.rest.ok'), danger: false,
        run: () => setRestDay(date, true),
      });
    } else { menuOpen = false; setRestDay(date, true); }
  }
  function askDelete() {
    ask({
      title: t('allenamento.del.title'),
      message: t('allenamento.del.msg') + (g.moveOrigin ? ' ' + t('allenamento.del.msgMove', { day: dayShort(g.moveOrigin, today) }) : ''),
      warn: t('allenamento.del.warn'), confirmLabel: t('allenamento.del.ok'),
      run: () => { if (deleteDay(date)) toast(t('allenamento.del.done')); },
    });
  }
  function undoMv() {
    menuOpen = false;
    const r = undoMoveDay(date);
    if (r.ok) toast(r.both ? t('allenamento.move.undone') : t('allenamento.move.undoneKept', { day: dayShort(r.to, today) }));
  }

  // ── cardio ──
  let cardio = $state({ open: false, kind: 'add', item: null });
  function openCardio(kind, item = null) { cardio = { open: true, kind, item }; }
  function askDelCardio(c) {
    ask({
      title: t('allenamento.cardio.delTitle'), message: c.tipo ? cardioName(c) : '', confirmLabel: t('allenamento.cardio.delOk'),
      run: () => delCardio(c.id),
    });
  }
  // tipo salvato in italiano dalla vecchia app ("Corsa") → nome nella lingua dell'app; un tipo scritto a mano resta com'è
  const cardioName = c => (c.tipo ? (has('allenamento.cardio.tipi.' + c.tipo) ? t('allenamento.cardio.tipi.' + c.tipo) : c.tipo) : t('allenamento.cardio.generic'));
  const cardioMeta = c => [c.km != null && c.km !== '' ? t('allenamento.cardio.km', { km: c.km }) : '', c.min != null ? t('allenamento.durMin', { min: c.min }) : '', c.kcal != null ? t('allenamento.cardio.kcal', { kcal: c.kcal }) : ''].filter(Boolean).join(' · ');

  // ── swipe orizzontale sulla copertina = giorno prima/dopo (stessi valori della fascia di Oggi) ──
  let cov = $state();
  let sw = null;
  function swDown(e) {
    if (sw || (e.pointerType === 'mouse' && e.button !== 0) || e.target.closest('a, button')) return;
    const inner = cov && cov.querySelector('.cin');
    if (!inner) return;
    sw = { x: e.clientX, y: e.clientY, dx: 0, lock: null, inner };
    inner.style.transition = 'none';
    window.addEventListener('pointermove', swMove);
    window.addEventListener('pointerup', swUp);
    window.addEventListener('pointercancel', swUp);
  }
  function swMove(e) {
    if (!sw) return;
    sw.dx = e.clientX - sw.x;
    const dy = e.clientY - sw.y;
    if (!sw.lock && Math.hypot(sw.dx, dy) > 6) sw.lock = Math.abs(sw.dx) > Math.abs(dy) ? 'x' : 'y';
    if (sw.lock === 'x') {
      sw.inner.style.transform = `translateX(${sw.dx}px)`;
      sw.inner.style.opacity = String(1 - Math.min(Math.abs(sw.dx) / 260, .6));
    }
  }
  function swUp(e) {
    if (!sw) return;
    const { dx, lock, inner } = sw;
    sw = null;
    window.removeEventListener('pointermove', swMove);
    window.removeEventListener('pointerup', swUp);
    window.removeEventListener('pointercancel', swUp);
    const reduce = reducedMotion();
    if (e.type !== 'pointercancel' && lock === 'x' && Math.abs(dx) > 60) {
      const dir = dx < 0 ? 1 : -1;
      const out = dx < 0 ? -140 : 140;
      if (reduce) {
        date = offsetDate(date, dir);
        inner.style.transition = 'none'; inner.style.transform = ''; inner.style.opacity = '1';
        return;
      }
      inner.style.transition = 'transform .16s ease-in, opacity .16s';
      inner.style.transform = `translateX(${out}px)`; inner.style.opacity = '0';
      setTimeout(() => {
        date = offsetDate(date, dir);
        inner.style.transition = 'none'; inner.style.transform = `translateX(${-out}px)`;
        requestAnimationFrame(() => {
          inner.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1), opacity .22s';
          inner.style.transform = ''; inner.style.opacity = '1';
        });
      }, 160);
    } else {
      inner.style.transition = reduce ? 'none' : 'transform .2s, opacity .2s';
      inner.style.transform = ''; inner.style.opacity = '1';
    }
  }
  onDestroy(() => {
    window.removeEventListener('pointermove', swMove);
    window.removeEventListener('pointerup', swUp);
    window.removeEventListener('pointercancel', swUp);
  });
  function dayKey(e) {
    if (e.key === 'ArrowLeft') { e.preventDefault(); date = offsetDate(date, -1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); date = offsetDate(date, 1); }
  }
</script>

<!-- la copertina si trascina in orizzontale (giorno prima/dopo); frecce ← → da tastiera quando ha il focus -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="band" bind:this={cov} onpointerdown={swDown} onkeydown={dayKey} tabindex="0" role="group"
  aria-roledescription={t('allenamento.g.dayNav')} aria-label={kicker} aria-describedby="wk-swipe-hint">
  <Cover {kicker} {title} {size}>
    {#if g.state === 'done'}
      <div class="okmark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7" /></svg></div>
      <div class="big3">
        <div><b>{fmtDur(g.stats.durataMs) || '—'}</b><span>{t('allenamento.stat.dur')}</span></div>
        <div><b>{g.stats.serieFatte}<small>/{g.stats.serieTotali}</small></b><span>{t('allenamento.stat.sets')}</span></div>
        <div><b>{fmtVol(g.stats.volumeKg) || '—'}</b><span>{t('allenamento.stat.vol')}</span></div>
      </div>
    {:else if g.state === 'live'}
      <div class="live">
        <span class="chrono" role="timer"><i aria-hidden="true"></i>{fmtClock(now - (g.start ?? now))}</span>
        <span class="bar" aria-hidden="true"><i style:width={(g.stats.serieTotali ? g.stats.serieFatte / g.stats.serieTotali * 100 : 0) + '%'}></i></span>
        <span class="livetxt">{t('allenamento.setsOf', { done: g.stats.serieFatte, total: g.stats.serieTotali })}</span>
      </div>
    {:else if g.state === 'moved'}
      <p class="meta">{g.orphan ? t('allenamento.g.orphan', { day: dayShort(g.movedTo, today) }) : g.name}</p>
    {:else if g.state !== 'rest' && g.state !== 'none'}
      {#if chip || g.movedFrom}
        <div class="chips">
          {#if chip}<span class="chip">{chip}</span>{/if}
          {#if g.movedFrom}<span class="chip">{t('allenamento.g.movedFrom', { day: dayShort(g.movedFrom, today) })}</span>{/if}
        </div>
      {/if}
      {#if meta}<p class="meta">{meta}</p>{/if}
    {/if}
  </Cover>
</div>
<p id="wk-swipe-hint" class="sr-only">{t('allenamento.g.swipeHint')}</p>

<main class="sheet">
  {#if g.exercises.length}
    <section aria-label={t('allenamento.g.exercises')}>
      {#each blocks as b, bi (bi)}
        {#if b.ss}
          <div class="ss">
            <div class="sl">{t('allenamento.superset')}</div>
            {#each b.items as e (e.i)}{@render exRow(e)}{/each}
          </div>
        {:else}
          {@render exRow(b.items[0])}
        {/if}
      {/each}
    </section>
  {:else if g.state === 'none'}
    <p class="empty">{t('allenamento.g.noneHint')}</p>
  {/if}

  {#if g.last && g.state !== 'done'}
    <p class="lastline">{t('allenamento.g.lastTime', { date: fmtDate(g.last.ds, 'short'), sets: t('allenamento.setsOf', { done: g.last.stats.serieFatte, total: g.last.stats.serieTotali }) })}</p>
  {/if}

  {#if g.cardio.fatti.length || g.cardio.previsti.length || g.canCardioDone || g.canCardioPlan}
    <h3>{t('allenamento.cardio.title')}</h3>
    {#each g.cardio.previsti as c (c.id)}
      {@const st = cardioPlanStatus(c, today)}
      <div class="cardio plan">
        <div class="cd"><b>{cardioName(c)}</b><span class:late={st === 'non_fatto'}>{cardioMeta(c) || ''}{cardioMeta(c) ? ' · ' : ''}{st === 'non_fatto' ? t('allenamento.cardio.notDone') : t('allenamento.cardio.planned')}</span></div>
        {#if g.canCardioDone}<button class="cbtn" type="button" onclick={() => openCardio('done', c)}>{t('allenamento.cardio.doneBtn')}</button>{/if}
        <button class="cx" type="button" aria-label={t('allenamento.cardio.delAria', { tipo: c.tipo || t('allenamento.cardio.generic') })} onclick={() => askDelCardio(c)}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
    {/each}
    {#each g.cardio.fatti as c (c.id)}
      <div class="cardio ok">
        <div class="cd"><b>{cardioName(c)}</b><span>{cardioMeta(c) || t('allenamento.cardio.done')}</span></div>
        <span class="cdone" aria-label={t('allenamento.cardio.done')}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg></span>
        <button class="cx" type="button" aria-label={t('allenamento.cardio.delAria', { tipo: c.tipo || t('allenamento.cardio.generic') })} onclick={() => askDelCardio(c)}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
    {/each}
    <div class="cadd">
      {#if g.canCardioDone}<button class="link" type="button" onclick={() => openCardio('add')}>{t('allenamento.cardio.add')}</button>{/if}
      {#if g.canCardioPlan}<button class="link" type="button" onclick={() => openCardio('plan')}>{t('allenamento.cardio.plan')}</button>{/if}
    </div>
  {/if}
</main>

{#snippet exRow(e)}
  <div class="ex">
    <div class="nmw">
      <div class="nm">{e.nome || t('allenamento.exN', { n: e.i + 1 })}</div>
      {#if e.last}<div class="lt">{t('allenamento.g.lastShort', { sets: e.last })}</div>{/if}
    </div>
    {#if showProgress}
      <div class="sp">{t('allenamento.setsOf', { done: e.done, total: e.total })}</div>
      <span class="ck" class:off={e.done < e.total} aria-hidden="true">
        {#if e.done === e.total && e.total}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7" /></svg>{/if}
      </span>
    {:else}
      <div class="sp">{setsText(e.sets)}</div>
    {/if}
  </div>
{/snippet}

<!-- un solo pulsante fisso in basso, sopra la barra -->
<div class="dock">
  {#if g.state === 'todo' && g.canStart}
    <button class="main" type="button" onclick={start}>{t('allenamento.g.start')}</button>
  {:else if g.state === 'live' || (g.state === 'abandoned' && g.mode === 'today')}
    <button class="main" type="button" onclick={openLive}>{t('allenamento.g.resume')}</button>
  {:else if g.state === 'missed' || (g.state === 'abandoned' && g.mode === 'past')}
    <button class="main soft" type="button" onclick={openLive}>{t('allenamento.g.logSets')}</button>
  {:else if g.state === 'done' && g.mode === 'today'}
    <button class="main soft" type="button" onclick={reopen}>{t('allenamento.g.reopen')}</button>
  {:else if g.state === 'rest' && g.mode !== 'past'}
    <button class="main soft" type="button" onclick={restOff}>{t('allenamento.g.trainAnyway')}</button>
  {:else if g.state === 'moved'}
    {#if g.orphan}
      <button class="main soft" type="button" onclick={undoMv}>{t('allenamento.move.undo')}</button>
    {:else}
      <button class="main soft" type="button" onclick={() => (date = g.movedTo)}>{t('allenamento.g.goTo', { day: dayShort(g.movedTo, today) })}</button>
    {/if}
  {:else if g.state === 'none'}
    <button class="main soft" type="button" onclick={() => onvista?.('schede')}>{t('allenamento.g.toPlans')}</button>
  {/if}
</div>

<BottomSheet bind:open={menuOpen} label={t('allenamento.menu')} height="auto">
  {#if menuMode === 'menu'}
    <h2 class="mt">{kicker}</h2>
    <div class="mlist">
      {#if g.canMove}
        <button class="mi" type="button" onclick={() => (menuMode = 'move')}><span class="mic" aria-hidden="true">↪</span><span class="ml">{t('allenamento.menuMove')}</span><span class="chev" aria-hidden="true">›</span></button>
      {/if}
      {#if g.state === 'moved'}
        <button class="mi" type="button" onclick={undoMv}><span class="mic" aria-hidden="true">↩</span><span class="ml">{t('allenamento.move.undo')}</span></button>
      {/if}
      {#if g.canPick}
        <button class="mi" type="button" onclick={() => (menuMode = 'pick')}><span class="mic" aria-hidden="true">⇄</span><span class="ml">{g.state === 'none' || g.state === 'rest' ? t('allenamento.menuChoose') : t('allenamento.menuPick')}</span><span class="chev" aria-hidden="true">›</span></button>
      {/if}
      {#if g.canRest}
        <button class="mi" type="button" onclick={askRest}><span class="mic" aria-hidden="true">☾</span><span class="ml">{t('allenamento.menuRest')}</span></button>
      {/if}
      {#if g.state === 'rest'}
        <button class="mi" type="button" onclick={() => { menuOpen = false; restOff(); }}><span class="mic" aria-hidden="true">↺</span><span class="ml">{t('allenamento.g.trainAnyway')}</span></button>
      {/if}
      <button class="mi" type="button" onclick={() => { menuOpen = false; onvista?.('schede'); }}><span class="mic" aria-hidden="true">▤</span><span class="ml">{t('allenamento.menuPlans')}</span><span class="chev" aria-hidden="true">›</span></button>
      {#if g.canDelete}
        <button class="mi danger" type="button" onclick={askDelete}><span class="mic" aria-hidden="true">✕</span><span class="ml">{t('allenamento.menuDelete')}</span></button>
      {/if}
    </div>
  {:else if menuMode === 'move'}
    <h2 class="mt">{t('allenamento.move.title')}</h2>
    <p class="mh">{t('allenamento.move.hint')}</p>
    <div class="mlist">
      {#each moves as x (x.ds)}
        <button class="mi two" type="button" disabled={!x.ok} onclick={() => doMove(x)}>
          <span class="ml">{cap(dayShort(x.ds, today))} <small>{fmtDate(x.ds, 'dayMonth')}</small><em>{moveNote(x)}</em></span>
        </button>
      {/each}
    </div>
    <button class="back" type="button" onclick={() => (menuMode = 'menu')}>‹ {t('allenamento.back')}</button>
  {:else}
    <h2 class="mt">{t('allenamento.pick.title')}</h2>
    <div class="mlist">
      {#each plans as p (p.id)}
        <button class="mi two" type="button" onclick={() => doPick(p.id)}>
          <span class="ml">{p.nome}<em>{t('allenamento.nEx', { count: p.esercizi.length })}</em></span>
        </button>
      {/each}
    </div>
    <button class="back" type="button" onclick={() => (menuMode = 'menu')}>‹ {t('allenamento.back')}</button>
  {/if}
</BottomSheet>

<CardioSheet bind:open={cardio.open} ds={date} kind={cardio.kind} item={cardio.item} />

<ConfirmDialog bind:open={dlg.open} title={dlg.title} message={dlg.message} warn={dlg.warn} confirmLabel={dlg.confirmLabel}
  danger={dlg.danger} onconfirm={() => dlg.run?.()} />

<style>
  .band { touch-action: pan-y; cursor: grab; outline-offset: -4px; }
  .band :global(.cover) { user-select: none; -webkit-user-select: none; }
  .band :global(.cin) { will-change: transform; }

  .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
  .chip {
    display: inline-flex; align-items: center; height: 28px; padding: 0 12px; border-radius: var(--r-full);
    background: var(--glass); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .7); font: 600 12px var(--sans); color: var(--on-sky);
  }
  .meta { margin-top: 8px; font: 500 15px var(--sans); color: var(--ink); }
  .chips + .meta { margin-top: 10px; }

  /* fatto: spunta + tre numeri grandi (spike .okmark, .big3) */
  .okmark { position: absolute; top: calc(max(var(--safe-top), 12px) + 60px); right: calc(24px + var(--safe-right)); width: 44px; height: 44px; border-radius: 50%; background: var(--acc); color: var(--on-acc); display: grid; place-items: center; }
  .okmark svg { width: 24px; height: 24px; }
  .big3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 22px; }
  .big3 b { display: block; font: 500 30px/1 var(--serif); letter-spacing: -.8px; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .big3 b small { font: 400 17px var(--serif); color: var(--on-sky); letter-spacing: 0; }
  .big3 span { display: block; margin-top: 5px; font: 500 12px var(--sans); color: var(--on-sky); }

  /* in corso: cronometro + barra (spike .live) */
  .live { margin-top: 18px; display: flex; align-items: center; gap: 12px; }
  .chrono {
    height: 36px; padding: 0 16px; border-radius: var(--r-full); background: rgba(255, 255, 255, .5);
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .7); display: inline-flex; align-items: center; gap: 7px;
    font: 600 15px var(--sans); font-variant-numeric: tabular-nums; color: var(--ink);
  }
  .chrono i { width: 7px; height: 7px; border-radius: 50%; background: var(--acc); animation: pulse 1.6s infinite; }
  @keyframes pulse { 50% { opacity: .3; } }
  .bar { flex: 1; height: 8px; border-radius: 99px; background: rgba(255, 255, 255, .55); overflow: hidden; }
  .bar i { display: block; height: 100%; background: var(--acc); border-radius: 99px; transition: width .3s var(--ease-out); }
  .livetxt { font: 600 13px var(--sans); color: var(--ink); white-space: nowrap; }

  /* foglio (spike .sheet): sale di 28px sulla copertina; in basso spazio per il pulsante fisso + la barra */
  .sheet {
    position: relative; margin-top: calc(-1 * var(--r-lg)); background: var(--paper); border-radius: var(--r-lg) var(--r-lg) 0 0;
    padding: 16px calc(20px + var(--safe-right)) calc(var(--tabbar-gap) + var(--tabbar-h) + 150px) calc(20px + var(--safe-left));
    min-height: 60vh;
  }
  h3 { font: 500 22px var(--serif); margin: 32px 0 12px; }

  .ex { display: flex; align-items: center; gap: 12px; min-height: 56px; padding: 6px 2px; border-bottom: 1px solid var(--line); }
  .ex:last-child { border-bottom: 0; }
  .nmw { flex: 1; min-width: 0; }
  .nm { font: 500 18px var(--serif); letter-spacing: -.2px; overflow-wrap: anywhere; }
  .lt { margin-top: 1px; font: 400 12px var(--sans); color: var(--ink3); font-variant-numeric: tabular-nums; }
  .sp { font: 500 14px var(--sans); color: var(--ink2); white-space: nowrap; font-variant-numeric: tabular-nums; text-align: right; }
  .ck { width: 22px; height: 22px; border-radius: 50%; background: var(--acc); color: var(--on-acc); display: grid; place-items: center; flex: none; }
  .ck svg { width: 13px; height: 13px; }
  .ck.off { background: var(--tile); }
  .ss { padding: 0 0 0 14px; border-bottom: 1px solid var(--line); border-left: 3px solid var(--acc); border-radius: 2px; }
  .ss .sl { font: 600 11px var(--sans); color: var(--acc); margin-top: 6px; }
  .ss .ex:last-child { border-bottom: 0; }
  section > .ex:last-child, section > .ss:last-child { border-bottom: 0; }

  .empty { margin-top: 12px; font: 400 19px var(--serif); color: var(--ink2); }
  .lastline { margin-top: 14px; font: 400 13px var(--sans); color: var(--ink3); }

  /* cardio (spike .cardio) */
  .cardio { display: flex; align-items: center; gap: 8px; background: var(--card); border: 1px solid var(--card-edge); border-radius: var(--r-md); padding: 12px 4px 12px 16px; min-height: 68px; }
  .cardio + .cardio { margin-top: 8px; }
  .cardio.plan { background: transparent; box-shadow: inset 0 0 0 1.5px var(--line); }
  .cd { flex: 1; min-width: 0; }
  .cd b { display: block; font: 500 18px var(--serif); }
  .cd span { display: block; margin-top: 2px; font: 500 12px var(--sans); color: var(--ink2); }
  .cd span.late { color: var(--alert); }
  .cardio.ok b { color: var(--ink2); }
  .cbtn { height: 44px; min-width: 76px; padding: 0 18px; border-radius: 14px; background: var(--acc); color: var(--on-acc); font: 600 15px var(--sans); transition: transform .15s; }
  .cbtn:active { transform: scale(.97); }
  .cdone { width: 22px; height: 22px; color: var(--acc); flex: none; }
  .cdone svg { width: 22px; height: 22px; }
  .cx { width: 44px; height: 44px; border-radius: 50%; color: var(--ink3); display: grid; place-items: center; flex: none; }
  .cx:active { background: var(--line); }
  .cadd { display: flex; gap: 4px; margin-top: 8px; flex-wrap: wrap; }
  .link {
    min-height: 44px; padding: 0 12px; border-radius: var(--r-full); color: var(--acc); font: 500 14px var(--sans);
  }
  .link:active { background: var(--tile); }

  /* pulsante fisso (spike .dock + .main), sopra la barra in basso */
  .dock {
    position: fixed; left: 0; right: 0; bottom: 0; z-index: 20; pointer-events: none;
    padding: 44px calc(20px + var(--safe-right)) calc(var(--tabbar-gap) + var(--tabbar-h) + 12px) calc(20px + var(--safe-left));
    background: linear-gradient(to bottom, rgba(253, 250, 246, 0), var(--paper) 52%);
  }
  :global([data-mode='dark']) .dock { background: linear-gradient(to bottom, rgba(var(--sky-band-rgb), 0), var(--paper) 52%); }
  .dock:empty { display: none; }
  .dock > * { pointer-events: auto; }
  .main {
    display: block; width: 100%; max-width: 560px; margin: 0 auto; height: 64px; border-radius: 20px;
    background: var(--acc); color: var(--on-acc); font: 600 20px var(--sans);
    box-shadow: 0 10px 24px rgba(180, 96, 60, .35); transition: transform .15s;
  }
  .main:active { transform: scale(.985); }
  .main.soft { background: var(--tile); color: var(--ink); box-shadow: none; font-size: 18px; }

  /* menu ⋯ */
  .mt { font: 500 24px/1.2 var(--serif); margin-bottom: 12px; }
  .mh { font-size: 13px; color: var(--ink3); margin: -6px 0 10px; }
  .mlist { display: flex; flex-direction: column; background: var(--card); border: 1px solid var(--card-edge); border-radius: var(--r-md); overflow: hidden; }
  .mi {
    display: flex; align-items: center; gap: 12px; min-height: 56px; padding: 8px 16px; text-align: left; width: 100%;
    font: 500 16px var(--sans); color: var(--ink); transition: background .15s;
  }
  .mi + .mi { border-top: 1px solid var(--line); }
  .mi:active:not(:disabled) { background: var(--line); }
  .mi:disabled { color: var(--ink3); cursor: default; }
  .mic { width: 24px; text-align: center; color: var(--acc); font-size: 18px; flex: none; }
  .ml { flex: 1; min-width: 0; }
  .ml small { font: 400 13px var(--sans); color: var(--ink3); margin-left: 4px; }
  .ml em { display: block; font: 400 13px/1.35 var(--sans); font-style: normal; color: var(--ink2); margin-top: 2px; }
  .mi:disabled em { color: var(--ink3); }
  .chev { color: var(--ink3); font-size: 20px; }
  .mi.danger, .mi.danger .mic { color: var(--alert); }
  .back { min-height: 44px; margin-top: 10px; padding: 0 8px; color: var(--ink2); font: 500 15px var(--sans); border-radius: var(--r-full); }
</style>
