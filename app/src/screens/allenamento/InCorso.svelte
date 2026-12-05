<script>
  // Allenamento in corso (spike/allenamento-w1b.html, misure e animazioni copiate da lì).
  // Un esercizio alla volta (swipe orizzontale o frecce ‹ › / ← →), serie in colonna: fatte (✓, tocco = riapri), quella di
  // adesso in una card con i numeri grandi (tocco = foglio con ± e campi), le future in grigio. "Fatta ✓" in basso.
  // Recupero a schermo intero con l'anello; uno swipe lo riduce alla capsula in alto (tocco = riapre), il conto continua.
  // Superserie: nessun recupero dentro il gruppo, si passa subito all'esercizio dopo (completeSet).
  // Giorno passato non in corso = correzione: niente cronometro, niente recupero, "Fine" al posto di "Termina".
  // Il recupero è in localStorage 'dayflow_wk_rest' (stessa forma della vecchia app): giusto anche dopo lo sfondo.
  import { onMount, onDestroy, tick } from 'svelte';
  import { t, fmtNumber } from '../../i18n/index.js';
  import { reducedMotion, trapFocus } from '../../lib/focus.js';
  import { toast } from '../../lib/toast.js';
  import { dataVersion, todayStr } from '../../lib/data.js';
  import {
    viewSession, firstTarget, curSetIdx, groupRange, exerciseLast, startMsOf, completeSet, toggleSet, setSetValues,
    finishSession, restGet, restAdd, restClear, restTick, parseNum, normKg, normReps,
  } from '../../lib/allenamento-data.js';
  import { supersetMarks, sessionStatus, sessionStats, isSessionActive, fmtClock } from '@legacy/allenamenti-data.js';
  import { kgText, repsText, setText, fmtDur, fmtVol } from './fmt.js';
  import { audioUnlock, restAlarm, wakeSync, wakeRelease } from './fx.js';
  import BottomSheet from '../../components/ui/BottomSheet.svelte';
  import ConfirmDialog from '../../components/ui/ConfirmDialog.svelte';

  let { ds, onclose } = $props();

  const ARC = 766.5; // 2π·122
  let now = $state(Date.now());
  let summary = $state(null);   // riepilogo dopo "Termina" ({ durataMs, serieFatte, serieTotali, volumeKg, name })
  let askEnd = $state(false);
  const today = todayStr();
  const s = $derived(($dataVersion, viewSession(ds).s));
  const ex = $derived(s && Array.isArray(s.esercizi) ? s.esercizi : []);
  const n = $derived(ex.length);
  const st = $derived(s ? sessionStatus(s, now) : 'nessuna');
  // correzione: giorno passato non in corso (Segna le serie)
  const correct = $derived(ds !== today && !(s && isSessionActive(s, now)));
  const marks = $derived(supersetMarks(ex));
  const totals = $derived.by(() => { const x = s ? sessionStats(s, now) : null; return x || { serieFatte: 0, serieTotali: 0, volumeKg: 0, durataMs: 0 }; });
  const allDone = $derived(totals.serieTotali > 0 && totals.serieFatte === totals.serieTotali);

  // ── esercizio mostrato ──
  function initPage() {
    const r = restGet();
    if (r && r.ds === ds && Number.isInteger(r.target) && r.target >= 0) return r.target;
    return Math.max(0, firstTarget(viewSession(ds).s));
  }
  let page = $state(initPage());
  let dirCls = $state('');
  const pi = $derived(Math.max(0, Math.min(page, n - 1)));
  const e = $derived(ex[pi] || null);
  const ci = $derived(curSetIdx(e));
  const lastTxt = $derived(e ? exerciseLast(ds, e.nome) : '');
  function go(to) {
    if (to < 0 || to >= n || to === pi) return;
    dirCls = reducedMotion() ? '' : (to > pi ? 'from-r' : 'from-l');
    page = to;
  }
  // superserie: l'altro esercizio del gruppo da mostrare (il prossimo con serie da fare, altrimenti il prossimo nel giro)
  const partner = $derived.by(() => {
    if (!e || !marks[pi]) return null;
    const [a, b] = groupRange(ex, pi);
    const order = [];
    for (let k = pi + 1; k <= b; k++) order.push(k);
    for (let k = a; k < pi; k++) order.push(k);
    if (!order.length) return null;
    const k = order.find(j => curSetIdx(ex[j]) !== -1) ?? order[0];
    return { k, after: k > pi, e: ex[k], ci: curSetIdx(ex[k]) };
  });

  // ── tick: cronometro + recupero ──
  let rt = $state({ mode: 'off', secs: 0, frac: 0, overSecs: 0, r: null });
  let restMin = $state(false);     // recupero ridotto alla capsula in alto
  let restLeaving = $state(false); // l'overlay sta uscendo (animazione)
  let leaveTf = $state('');
  let flashN = $state(0);
  let pingN = $state(0);
  let lastTarget = -1;
  function doTick() {
    now = Date.now();
    const prev = rt.mode;
    const x = restTick(now, document.visibilityState === 'visible');
    const mine = !!(x.r && x.r.ds === ds);
    if (!mine) { rt = { mode: 'off', secs: 0, frac: 0, overSecs: 0, r: null }; if (prev !== 'off') restMin = false; return; }
    if (x.r && Number.isInteger(x.r.target)) lastTarget = x.r.target;
    if (x.alarm) {
      restAlarm();
      if (restMin) {
        // ridotto: la capsula pulsa, un avviso e basta (la scheda è già sull'esercizio giusto)
        pingN++; toast(t('allenamento.rest.over'));
        restClear(); restMin = false;
        rt = { mode: 'off', secs: 0, frac: 0, overSecs: 0, r: null };
        return;
      }
      flashN++;
    }
    rt = x;
    if (prev === 'done' && x.mode === 'off') { restMin = false; go(lastTarget); }
    if (x.mode === 'off') restMin = false;
  }
  let timer;
  onMount(() => {
    doTick();
    timer = setInterval(doTick, 200);
    const prevOv = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    tick().then(() => titleEl?.focus({ preventScroll: true }));
    const vis = () => { doTick(); wakeSync(wantWake); };
    document.addEventListener('visibilitychange', vis);
    return () => {
      clearInterval(timer);
      document.documentElement.style.overflow = prevOv;
      document.removeEventListener('visibilitychange', vis);
    };
  });
  onDestroy(() => { wakeRelease(); });

  const restOn = $derived(rt.mode !== 'off' && !restMin);
  const restRun = $derived(rt.mode === 'run');
  const capsRest = $derived(restMin && rt.mode === 'run');
  const startMs = $derived(s ? startMsOf(s) : null);
  const elapsed = $derived(summary ? summary.durataMs : (startMs != null ? Math.max(0, now - startMs) : 0));

  // schermo acceso solo con la sessione in corso
  const wantWake = $derived(st === 'in_corso' && !summary);
  $effect(() => { wakeSync(wantWake); });

  // la sessione non c'è più o è diventata altro (eliminata dal Coach, spostata, chiusa altrove) → si torna alla Giornata
  $effect(() => {
    if (summary) return;
    if (!s || !n || st === 'riposo' || st === 'spostata' || (st === 'finita' && ds === today)) onclose?.();
  });

  // ── azioni ──
  function markDone() {
    audioUnlock();
    if (capsRest) { restClear(); restMin = false; }
    const r = completeSet(ds, pi);
    if (!r) return;
    if (r.kind === 'all') toast(t('allenamento.live.allDone'));
    else if (r.kind === 'partner') { go(r.goto); toast(t('allenamento.live.now', { name: ex[r.goto]?.nome || '' })); }
    else if (r.kind === 'rest') { restMin = false; restLeaving = false; leaveTf = ''; lastTarget = r.target; doTick(); }
    else if (r.kind === 'next' && r.target >= 0) go(r.target);
  }
  function nextEx() {
    // "Avanti ›": il prossimo esercizio con serie da fare
    for (let d = 1; d <= n; d++) { const j = (pi + d) % n; if (curSetIdx(ex[j]) !== -1) { go(j); return; } }
    go(pi + 1);
  }
  function reopenSet(i) {
    if (toggleSet(ds, pi, i) === false) toast(t('allenamento.live.reopened'));
  }
  function skipRest() { const tg = lastTarget; restClear(); restMin = false; doTick(); go(tg); }
  function plus15() { audioUnlock(); restAdd(15); doTick(); }
  function lateOk() { skipRest(); }
  function capsTap() { if (capsRest) { restMin = false; restLeaving = false; leaveTf = ''; } }

  // ── modifica della serie corrente ──
  let editOpen = $state(false);
  let ed = $state({ kg: '', reps: '', minReps: 1 });
  function openEdit() {
    if (!e || ci === -1) return;
    const x = e.serie[ci];
    const r0 = normReps(x.reps);
    ed = { kg: kgText(normKg(x.kg)), reps: String(r0), minReps: r0 === 0 ? 0 : 1 };
    editOpen = true;
  }
  const edKg = () => { const v = parseNum(ed.kg); return Number.isFinite(v) && v >= 0 ? v : 0; };
  const edReps = () => { const v = parseNum(ed.reps); return Number.isFinite(v) && v >= 0 ? Math.round(v) : 0; };
  function kgStep(d) { ed.kg = kgText(Math.max(0, Math.round((edKg() + d) * 10) / 10)); }
  function repStep(d) { ed.reps = String(Math.max(ed.minReps, edReps() + d)); }
  function saveEdit(ev) {
    ev?.preventDefault();
    if (setSetValues(ds, pi, ci, edKg(), edReps())) editOpen = false;
    else toast(t('allenamento.live.badValue'));
  }

  // ── termina ──
  function endTap() {
    if (correct) { onclose?.(); return; }
    if (allDone) finish(); else askEnd = true;
  }
  function finish() {
    restMin = false;
    finishSession(ds);
    const x = viewSession(ds).s;
    summary = x ? sessionStats(x) : { serieFatte: 0, serieTotali: 0, volumeKg: 0, durataMs: 0 };
    summary.name = (x && x.scheda_nome) || '';
  }
  function back() {
    if (st === 'in_corso' && !summary) toast(t('allenamento.live.continues'));
    onclose?.();
  }

  // ── righe: evidenziatore che scorre + righe che si spostano (WAAPI, 250 ms) ──
  let rl = $state();
  let hl = $state();
  let LAST = null;
  $effect(() => {
    $dataVersion; pi; ci; rl;
    if (!rl || !hl) { LAST = null; return; }
    const rows = [...rl.querySelectorAll('.srow')];
    const cur = rows.find(r => r.classList.contains('cur'));
    const tops = rows.map(r => r.offsetTop);
    const at = cur ? { top: cur.offsetTop, height: cur.offsetHeight } : null;
    const anim = LAST && LAST.page === pi && LAST.el === rl && !reducedMotion();
    if (!at) hl.style.display = 'none';
    else {
      hl.style.display = '';
      const from = anim && LAST.hl ? LAST.hl : at;
      hl.style.transition = 'none'; hl.style.top = from.top + 'px'; hl.style.height = from.height + 'px'; void hl.offsetWidth;
      hl.style.transition = ''; hl.style.top = at.top + 'px'; hl.style.height = at.height + 'px';
    }
    if (anim && LAST.tops.length === tops.length) rows.forEach((r, i) => {
      const d = LAST.tops[i] - tops[i];
      if (d && r.animate) r.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 250, easing: 'cubic-bezier(.2,.8,.2,1)' });
    });
    LAST = { page: pi, tops, hl: at, el: rl };
  });

  // ── swipe tra esercizi (palco) ──
  let pageEl = $state();
  let drag = null, moved = false;
  function stDown(ev) {
    if (restOn || ev.target.closest('.main, input, .sheetlike')) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    drag = { x: ev.clientX, y: ev.clientY, dx: 0, lock: false };
  }
  function stMove(ev) {
    if (!drag) return;
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    if (!drag.lock) {
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) drag.lock = true;
      else if (Math.abs(dy) > 12) { drag = null; return; }
      else return;
    }
    drag.dx = dx; moved = true;
    if (pageEl) { pageEl.style.transform = `translateX(${dx * .6}px)`; pageEl.style.opacity = String(1 - Math.min(.5, Math.abs(dx) / 500)); }
  }
  function stUp() {
    if (!drag) return;
    const d = drag; drag = null;
    if (pageEl) pageEl.style.opacity = '';
    const to = d.dx < 0 ? pi + 1 : pi - 1;
    if (d.lock && Math.abs(d.dx) > 60 && to >= 0 && to < n) go(to);
    else if (pageEl) pageEl.style.transform = '';
    setTimeout(() => { moved = false; }, 350);
  }
  function swallow(ev) { if (moved) { ev.stopPropagation(); ev.preventDefault(); moved = false; } }

  // ── recupero: trascinato in qualunque direzione si riduce alla capsula ──
  let restEl = $state();
  let rdrag = null;
  function rDown(ev) {
    if (rt.mode !== 'run' || restMin || ev.target.closest('button')) return;
    rdrag = { x: ev.clientX, y: ev.clientY, dx: 0, dy: 0, lock: null };
  }
  function rMove(ev) {
    if (!rdrag || !restEl) return;
    const dx = ev.clientX - rdrag.x, dy = ev.clientY - rdrag.y;
    if (!rdrag.lock) { if (Math.hypot(dx, dy) < 8) return; rdrag.lock = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'; restEl.classList.add('drag'); }
    rdrag.dx = dx; rdrag.dy = dy;
    const d = rdrag.lock === 'x' ? dx : dy;
    restEl.style.transform = rdrag.lock === 'x' ? `translateX(${dx}px)` : `translateY(${dy}px)`;
    restEl.style.opacity = String(1 - Math.min(.6, Math.abs(d) / 500));
  }
  function rUp() {
    if (!rdrag) return;
    const d = rdrag; rdrag = null;
    if (!d.lock || !restEl) return;
    restEl.classList.remove('drag');
    const v = d.lock === 'x' ? d.dx : d.dy;
    if (Math.abs(v) > 70) minimize(d.lock === 'x' ? d.dx : 0, d.lock === 'y' ? d.dy : 0);
    else {
      restEl.style.transition = reducedMotion() ? 'none' : 'transform .2s, opacity .2s';
      restEl.style.transform = ''; restEl.style.opacity = '';
      setTimeout(() => { if (restEl) restEl.style.transition = ''; }, 220);
    }
  }
  function minimize(dx = 0, dy = 1) {
    if (rt.mode !== 'run') return;
    const horiz = Math.abs(dx) > Math.abs(dy);
    leaveTf = horiz ? `translateX(${dx < 0 ? -100 : 100}%)` : `translateY(${dy < 0 ? -100 : 100}%)`;
    if (restEl) { restEl.style.transform = ''; restEl.style.opacity = ''; }
    restLeaving = !reducedMotion();
    restMin = true;
    go(lastTarget); // la scheda passa subito alla prossima serie
    if (restLeaving) setTimeout(() => { restLeaving = false; leaveTf = ''; }, 300);
    else leaveTf = '';
  }
  function onWinMove(ev) { stMove(ev); rMove(ev); }
  function onWinUp() { stUp(); rUp(); }

  // ── tastiera ──
  let root = $state();
  function onKey(ev) {
    // Esc già usato da un foglio o da una conferma (preventDefault) → non chiude anche la vista
    if (ev.defaultPrevented || editOpen || askEnd) return;
    const tag = ev.target && ev.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (ev.key === 'Escape') { ev.preventDefault(); if (restOn && restRun) minimize(0, 1); else back(); }
    else if (summary || restOn) return;
    else if (ev.key === 'ArrowLeft') { ev.preventDefault(); go(pi - 1); }
    else if (ev.key === 'ArrowRight') { ev.preventDefault(); go(pi + 1); }
  }
  // focus intrappolato nella vista, tranne quando sopra c'è un foglio o una conferma (due trap si contendono il Tab)
  $effect(() => { if (!root || editOpen || askEnd) return; return trapFocus(root); });
  let titleEl = $state();

  const valKg = x => (normKg(x.kg) > 0 ? kgText(normKg(x.kg)) : t('allenamento.body'));
  const restTarget = $derived(Number.isInteger(rt.r?.target) && rt.r.target >= 0 ? ex[rt.r.target] : null);
  const restTargetSet = $derived(restTarget ? curSetIdx(restTarget) : -1);
</script>

<svelte:window onpointermove={onWinMove} onpointerup={onWinUp} onpointercancel={onWinUp} onkeydown={onKey} />

<div class="ic" bind:this={root} role="dialog" aria-modal="true" aria-labelledby="ic-title" tabindex="-1">
  <div class="sky" aria-hidden="true"></div>

  <div class="top">
    <button class="ibtn" type="button" aria-label={t('allenamento.live.back')} onclick={back}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
    </button>
    {#if correct}
      <span class="chrono fix">{t('allenamento.live.correcting')}</span>
    {:else if capsRest}
      {#key pingN}
        <button class="chrono resting" class:ping={pingN > 0} type="button" onclick={capsTap} aria-label={t('allenamento.rest.reopen')}>
          <i aria-hidden="true"></i>{t('allenamento.rest.caps', { time: fmtClock(rt.secs * 1000) })}
        </button>
      {/key}
    {:else}
      {#key pingN}
        <span class="chrono" class:ping={pingN > 0} role="timer" aria-label={t('allenamento.live.elapsed')}><i aria-hidden="true"></i>{fmtClock(elapsed)}</span>
      {/key}
    {/if}
    <button class="endbtn" type="button" onclick={endTap}>{correct ? t('allenamento.live.done') : t('allenamento.live.end')}</button>
  </div>

  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="stage" onpointerdown={stDown} onclickcapture={swallow}>
    {#if e}
      {#key pi}
        <div class="page {dirCls}" bind:this={pageEl}>
          {#if marks[pi]}
            <div class="sslabel">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M9 7H7a5 5 0 000 10h2M15 7h2a5 5 0 010 10h-2M8 12h8" /></svg>
              {t('allenamento.superset')}
            </div>
          {/if}
          <h1 class="exname" id="ic-title" tabindex="-1" bind:this={titleEl}>{e.nome || t('allenamento.exN', { n: pi + 1 })}</h1>
          <div class="navrow">
            <button class="ibtn" type="button" aria-label={t('allenamento.live.prev')} disabled={pi === 0} onclick={() => go(pi - 1)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
            </button>
            <div class="navmid">
              <b>{t('allenamento.live.exOf', { n: pi + 1, total: n })}</b>
              <div class="dots" aria-hidden="true">
                {#each ex as x, i (i)}<i class:cur={i === pi} class:dn={i !== pi && curSetIdx(x) === -1}></i>{/each}
              </div>
            </div>
            <button class="ibtn" type="button" aria-label={t('allenamento.live.next')} disabled={pi === n - 1} onclick={() => go(pi + 1)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
            </button>
          </div>

          <div class="rows">
            <div class="rl" bind:this={rl}>
              <div class="hl" bind:this={hl} aria-hidden="true"></div>
              {#each e.serie as x, i (i)}
                {#if x.fatto}
                  <button class="srow done" type="button" onclick={() => reopenSet(i)} aria-label={t('allenamento.live.doneSetAria', { n: i + 1, set: setText(normKg(x.kg), normReps(x.reps)) })}>
                    <span class="n">{i + 1}</span><span class="v">{setText(normKg(x.kg), normReps(x.reps))}</span>
                    <span class="ck" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7" /></svg></span>
                  </button>
                {:else if i === ci}
                  <div class="srow cur">
                    <div class="lab">{t('allenamento.live.nowSet', { n: i + 1, total: e.serie.length })}</div>
                    <div class="v">
                      <button type="button" onclick={openEdit} aria-label={t('allenamento.live.editKg')}>{valKg(x)}</button>
                      {#if normKg(x.kg) > 0}<small>{t('allenamento.kg')}</small>{/if}
                      <small>×</small>
                      <button type="button" onclick={openEdit} aria-label={t('allenamento.live.editReps')}>{repsText(normReps(x.reps))}</button>
                    </div>
                  </div>
                {:else}
                  <div class="srow fut"><span class="n">{i + 1}</span><span class="v">{setText(normKg(x.kg), normReps(x.reps))}</span></div>
                {/if}
              {/each}
            </div>
            {#if ci === -1 || lastTxt}
              <div class="rowlast">
                {ci === -1 ? t('allenamento.live.exDone') : ''}{ci === -1 && lastTxt ? ' · ' : ''}{lastTxt ? t('allenamento.live.lastTime', { sets: lastTxt }) : ''}
              </div>
            {/if}
          </div>

          {#if partner}
            <button class="partner" type="button" onclick={() => go(partner.k)}>
              <div>
                <div class="pl">{partner.after ? t('allenamento.live.then') : t('allenamento.live.before')}</div>
                <div class="pn">{partner.e.nome || t('allenamento.exN', { n: partner.k + 1 })}</div>
              </div>
              <div class="pv">
                {partner.ci === -1 ? t('allenamento.live.exDoneShort') : setText(normKg(partner.e.serie[partner.ci].kg), normReps(partner.e.serie[partner.ci].reps))}
                <small>{partner.ci === -1 ? t('allenamento.nSets', { count: partner.e.serie.length }) : t('allenamento.live.setOf', { n: partner.ci + 1, total: partner.e.serie.length })}</small>
              </div>
            </button>
          {/if}

          {#if allDone}
            <button class="main" type="button" onclick={endTap}>{correct ? t('allenamento.live.done') : t('allenamento.live.endAll')}</button>
          {:else if ci === -1}
            <button class="main" type="button" onclick={nextEx}>{t('allenamento.live.forward')}</button>
          {:else}
            <button class="main" type="button" onclick={markDone}>{t('allenamento.live.setDone')}</button>
          {/if}
        </div>
      {/key}
    {/if}
  </div>

  <!-- recupero -->
  {#if restOn || restLeaving}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="rest" class:out={restLeaving && restMin} bind:this={restEl} onpointerdown={rDown}
      style:transform={restLeaving && restMin ? leaveTf : undefined} role="region" aria-label={t('allenamento.rest.title')}>
      <div class="rlab">{t('allenamento.rest.title')}</div>
      {#if restRun}<div class="swh">{t('allenamento.rest.swipe')}</div>{/if}
      <div class="ring">
        <svg viewBox="0 0 272 272" aria-hidden="true">
          <circle cx="136" cy="136" r="122" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="16" />
          <circle cx="136" cy="136" r="122" fill="none" stroke="var(--acc)" stroke-width="16" stroke-linecap="round" stroke-dasharray={ARC}
            stroke-dashoffset={restRun ? ARC * (1 - rt.frac) : ARC} />
        </svg>
        {#if restRun}
          <div class="tm" role="timer" aria-live="off">{fmtClock(rt.secs * 1000)}</div>
        {:else if rt.mode === 'late'}
          <div class="tm fin">{t('allenamento.rest.over')}<small>{t('allenamento.rest.overAgo', { time: fmtClock(rt.overSecs * 1000) })}</small></div>
        {:else}
          <div class="tm fin" role="status">{t('allenamento.rest.over')}</div>
        {/if}
      </div>
      <div class="nxt">
        {#if restTarget && restTargetSet !== -1}
          {t('allenamento.rest.next')}<b>{restTarget.nome} · {setText(normKg(restTarget.serie[restTargetSet].kg), normReps(restTarget.serie[restTargetSet].reps))}</b>
        {:else}
          <b>{t('allenamento.rest.allDone')}</b>
        {/if}
      </div>
      {#if restRun}
        <div class="rbtns">
          <button class="rb1" type="button" onclick={plus15}>{t('allenamento.rest.plus')}</button>
          <button class="rb2" type="button" onclick={skipRest}>{t('allenamento.rest.skip')}</button>
        </div>
      {:else if rt.mode === 'late'}
        <div class="rbtns"><button class="rb2" type="button" onclick={lateOk}>{t('common.ok')}</button></div>
      {/if}
      {#key flashN}{#if flashN}<div class="flash go" aria-hidden="true"></div>{/if}{/key}
    </div>
  {/if}

  <!-- riepilogo -->
  {#if summary}
    <div class="sum" role="region" aria-label={t('allenamento.live.sumTitle')}>
      <div class="sk" aria-hidden="true"></div>
      <div class="hd"><small>{summary.name}</small><h2>{t('allenamento.live.sumTitle')}</h2></div>
      <div class="grid">
        <div class="stt w"><b>{fmtDur(summary.durataMs) || fmtClock(summary.durataMs)}</b><span>{t('allenamento.stat.dur')}</span></div>
        <div class="stt"><b>{summary.serieFatte}<small> / {summary.serieTotali}</small></b><span>{t('allenamento.stat.setsDone')}</span></div>
        <div class="stt"><b>{summary.volumeKg > 0 ? fmtNumber(Math.round(summary.volumeKg)) : '—'}{#if summary.volumeKg > 0}<small> {t('allenamento.kg')}</small>{/if}</b><span>{t('allenamento.stat.vol')}</span></div>
      </div>
      <button class="main" type="button" onclick={() => onclose?.()}>{t('allenamento.live.sumOk')}</button>
    </div>
  {/if}
</div>

<BottomSheet bind:open={editOpen} label={e ? e.nome : ''} height="auto">
  <form class="esheet" onsubmit={saveEdit}>
    <h3>{e ? e.nome || t('allenamento.exN', { n: pi + 1 }) : ''}</h3>
    <p class="hs">{t('allenamento.live.editHint', { n: ci + 1, total: e ? e.serie.length : 0 })}</p>
    <div class="strow">
      <label class="lb" for="ic-kg">{t('allenamento.kg')}</label>
      <button type="button" aria-label={t('allenamento.live.kgLess')} onclick={() => kgStep(-2.5)}>−</button>
      <input id="ic-kg" class="vv" inputmode="decimal" autocomplete="off" bind:value={ed.kg} />
      <button type="button" aria-label={t('allenamento.live.kgMore')} onclick={() => kgStep(2.5)}>+</button>
    </div>
    <div class="strow">
      <label class="lb" for="ic-rp">{t('allenamento.live.reps')}</label>
      <button type="button" aria-label={t('allenamento.live.repsLess')} onclick={() => repStep(-1)}>−</button>
      <input id="ic-rp" class="vv" inputmode="numeric" autocomplete="off" bind:value={ed.reps} />
      <button type="button" aria-label={t('allenamento.live.repsMore')} onclick={() => repStep(1)}>+</button>
    </div>
    <button class="main" type="submit">{t('common.ok')}</button>
  </form>
</BottomSheet>

<ConfirmDialog bind:open={askEnd} title={t('allenamento.live.endTitle')}
  message={t('allenamento.live.endMsg', { missing: totals.serieTotali - totals.serieFatte, total: totals.serieTotali })}
  confirmLabel={t('allenamento.live.endAnyway')} cancelLabel={t('allenamento.live.keepGoing')} onconfirm={finish} />

<style>
  /* vista a tutto schermo sopra la barra (z 50: sotto fogli 91, toast 120, conferme 130) */
  .ic {
    position: fixed; inset: 0; z-index: 50; background: var(--paper); color: var(--ink); overflow: hidden;
    user-select: none; -webkit-user-select: none; outline: none;
  }
  .sky { position: absolute; top: 0; left: 0; right: 0; height: calc(max(var(--safe-top), 12px) + 216px); background: var(--sky); }
  .sky::after { content: ''; position: absolute; inset: 0; background: linear-gradient(to bottom, transparent 45%, var(--paper)); }

  /* riga alta (spike: top 58 = barra di stato 54 + 4) */
  .top {
    position: absolute; top: calc(max(var(--safe-top), 12px) + 4px); left: 0; right: 0; height: 44px; z-index: 30;
    display: flex; align-items: center; justify-content: space-between; padding: 0 calc(10px + var(--safe-right)) 0 calc(10px + var(--safe-left));
  }
  .ibtn {
    width: 44px; height: 44px; border-radius: 50%; background: var(--glass); color: var(--on-sky); display: grid; place-items: center;
    -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); flex: none; transition: transform .15s, opacity .2s;
  }
  .ibtn:active:not(:disabled) { transform: scale(.94); }
  .ibtn svg { width: 20px; height: 20px; }
  .chrono {
    height: 36px; padding: 0 16px; border-radius: 999px; background: rgba(255, 255, 255, .5);
    -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px);
    box-shadow: 0 6px 18px rgba(90, 45, 20, .14), inset 0 0 0 1px rgba(255, 255, 255, .7);
    display: flex; align-items: center; gap: 7px; font: 600 15px var(--sans); font-variant-numeric: tabular-nums; color: var(--ink);
    position: relative;
  }
  .chrono i { width: 7px; height: 7px; border-radius: 50%; background: var(--acc); animation: pulse 1.6s infinite; }
  .chrono.fix { font-size: 13px; color: var(--on-sky); }
  button.chrono::after { content: ''; position: absolute; inset: -4px 0; }
  @keyframes pulse { 50% { opacity: .3; } }
  .chrono.resting { background: var(--acc-soft); color: var(--acc); }
  .chrono.resting i { animation: none; }
  .chrono.ping { animation: ping .6s 2; }
  @keyframes ping { 50% { transform: scale(1.08); } }
  :global([data-mode='dark']) .chrono:not(.resting) { background: var(--bar-bg); box-shadow: var(--bar-shadow), inset 0 0 0 1px var(--bar-edge); }
  .endbtn {
    height: 44px; padding: 0 14px; border-radius: 999px; background: var(--glass); color: var(--on-sky); font: 600 13px var(--sans);
    -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); transition: transform .15s;
  }
  .endbtn:active { transform: scale(.96); }

  /* palco (spike top 106 = 58 + 44 + 4) */
  .stage {
    position: absolute; top: calc(max(var(--safe-top), 12px) + 52px); left: 0; right: 0; bottom: 0; z-index: 5;
    touch-action: pan-y; cursor: grab; overflow: hidden;
  }
  .stage:active { cursor: grabbing; }
  .page {
    position: absolute; inset: 0; padding: 4px calc(20px + var(--safe-right)) calc(24px + var(--safe-bottom)) calc(20px + var(--safe-left));
    display: flex; flex-direction: column; will-change: transform; max-width: 640px; margin: 0 auto;
  }
  .page.from-r { animation: fromR .28s cubic-bezier(.2, .8, .2, 1); }
  .page.from-l { animation: fromL .28s cubic-bezier(.2, .8, .2, 1); }
  @keyframes fromR { from { transform: translateX(70px); opacity: 0; } }
  @keyframes fromL { from { transform: translateX(-70px); opacity: 0; } }

  .sslabel {
    align-self: flex-start; display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 11px; border-radius: 999px;
    background: var(--acc); color: var(--on-acc); font: 600 12px var(--sans); margin-bottom: 8px;
  }
  .sslabel svg { width: 13px; height: 13px; }
  .exname { font: 500 36px/1.08 var(--serif); letter-spacing: -.8px; margin-top: 2px; outline: none; overflow-wrap: anywhere; }
  .navrow { display: flex; align-items: center; justify-content: space-between; margin: 8px -8px 0; }
  .navrow .ibtn { background: rgba(255, 255, 255, .45); }
  .navrow .ibtn:disabled { opacity: .35; cursor: default; }
  .navmid { display: flex; flex-direction: column; align-items: center; gap: 7px; }
  .navmid b { font: 500 13px var(--sans); color: var(--on-sky); }
  .dots { display: flex; gap: 6px; flex-wrap: wrap; justify-content: center; max-width: 220px; }
  .dots i { width: 8px; height: 8px; border-radius: 99px; background: rgba(138, 95, 72, .25); transition: all .2s; }
  .dots i.dn { background: var(--acc); opacity: .55; }
  .dots i.cur { width: 24px; background: var(--acc); opacity: 1; }

  .rows { flex: 1; min-height: 0; display: flex; flex-direction: column; margin-top: 16px; overflow-y: auto; overflow-x: hidden; }
  .rl { position: relative; display: flex; flex-direction: column; gap: 8px; }
  .hl {
    position: absolute; left: 0; right: 0; top: 0; height: 0; border-radius: 16px; background: var(--acc-soft);
    transition: top .25s cubic-bezier(.2, .8, .2, 1), height .25s cubic-bezier(.2, .8, .2, 1);
  }
  .srow {
    position: relative; z-index: 1; width: 100%; min-height: 52px; border-radius: 16px; padding: 0 16px;
    display: flex; align-items: center; gap: 12px; text-align: left; color: var(--ink3);
  }
  .srow .n { font: 600 13px var(--sans); width: 18px; flex: none; text-align: center; }
  .srow .v { font: 500 26px var(--serif); letter-spacing: -.4px; flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .srow.done { color: var(--ink2); cursor: pointer; transition: background .15s; }
  .srow.done:active { background: var(--tile); }
  .srow .ck { color: var(--acc); width: 24px; height: 24px; flex: none; }
  .srow .ck svg { width: 24px; height: 24px; }
  .srow.cur { height: 88px; flex-direction: column; align-items: flex-start; justify-content: center; gap: 2px; color: var(--ink); padding: 0 18px; }
  .srow.cur .lab { font: 600 12px var(--sans); color: var(--ink2); }
  .srow.cur .v { flex: none; font-size: 44px; line-height: 1.05; letter-spacing: -1px; display: flex; align-items: baseline; gap: 8px; overflow: visible; }
  .srow.cur .v small { font: 400 22px var(--serif); color: var(--ink2); letter-spacing: 0; }
  .srow.cur .v button {
    font: inherit; letter-spacing: inherit; color: inherit; padding: 0 2px; min-height: 44px; border-bottom: 3px dotted var(--ink3); border-radius: 0;
  }
  .rowlast { margin-top: 12px; font: 400 14px var(--sans); color: var(--ink2); text-align: center; flex: none; }

  .partner {
    width: 100%; border-radius: var(--r-md); background: var(--tile); padding: 12px 16px; display: flex; align-items: center;
    justify-content: space-between; gap: 10px; text-align: left; min-height: 56px; margin-bottom: 14px; color: var(--ink); flex: none;
    transition: transform .15s;
  }
  .partner:active { transform: scale(.985); }
  .partner .pl { font: 600 11px var(--sans); color: var(--acc); text-transform: uppercase; letter-spacing: .6px; }
  .partner .pn { font: 500 17px var(--serif); margin-top: 1px; }
  .partner .pv { font: 500 14px var(--sans); color: var(--ink2); text-align: right; white-space: nowrap; }
  .partner .pv small { display: block; font-size: 12px; color: var(--ink3); }

  .main {
    height: 64px; border-radius: 20px; background: var(--acc); color: var(--on-acc); font: 600 20px var(--sans); width: 100%;
    box-shadow: 0 10px 24px rgba(180, 96, 60, .35); flex: none; transition: transform .15s;
  }
  .main:active { transform: scale(.985); }

  /* recupero */
  .rest {
    position: absolute; inset: 0; z-index: 20; touch-action: none; background: var(--sky); display: flex; flex-direction: column; align-items: center;
    padding: calc(max(var(--safe-top), 12px) + 72px) calc(24px + var(--safe-right)) calc(34px + var(--safe-bottom)) calc(24px + var(--safe-left));
    animation: fade .25s;
  }
  @keyframes fade { from { opacity: 0; } }
  .rest :global(*) { touch-action: none; }
  .rlab { font: 600 12px var(--sans); letter-spacing: 1.4px; text-transform: uppercase; color: var(--on-sky); }
  .ring { position: relative; width: 272px; height: 272px; margin-top: 22px; display: grid; place-items: center; flex: none; }
  .ring svg { position: absolute; inset: 0; width: 272px; height: 272px; transform: rotate(-90deg); }
  .ring circle:last-child { transition: stroke-dashoffset .2s linear; }
  .tm { font: 500 84px/1 var(--serif); letter-spacing: -2px; font-variant-numeric: tabular-nums; text-align: center; }
  .tm.fin { font-size: 34px; letter-spacing: -.5px; color: var(--acc); line-height: 1.15; padding: 0 30px; }
  .tm.fin small { display: block; margin-top: 6px; font: 500 15px var(--sans); color: var(--ink2); letter-spacing: 0; }
  .nxt { margin-top: 26px; font: 500 15px var(--sans); color: var(--ink2); text-align: center; }
  .nxt b { display: block; margin-top: 4px; font: 500 22px var(--serif); color: var(--ink); }
  .rbtns { margin-top: auto; display: flex; gap: 12px; width: 100%; max-width: 560px; }
  .rbtns button { flex: 1; height: 60px; border-radius: 18px; font: 600 17px var(--sans); transition: transform .15s; }
  .rbtns button:active { transform: scale(.97); }
  .rb1 { background: var(--glass); color: var(--ink); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .7); }
  .rb2 { background: var(--ink); color: var(--paper); }
  .rest:global(.drag) { transition: none; }
  .rest.out { transition: transform .28s cubic-bezier(.2, .8, .2, 1), opacity .28s; opacity: 0; pointer-events: none; }
  .swh { position: absolute; top: calc(max(var(--safe-top), 12px) + 42px); left: 0; right: 0; text-align: center; font: 500 12px var(--sans); color: var(--on-sky); opacity: .8; }
  .flash { position: absolute; inset: 0; background: #fff; opacity: 0; pointer-events: none; z-index: 21; }
  .flash.go { animation: flash .7s ease-out; }
  @keyframes flash { 0% { opacity: .85; } 100% { opacity: 0; } }

  /* foglio di modifica (spike .esheet) */
  .esheet { padding: 0 0 4px; }
  .esheet h3 { font: 500 24px var(--serif); text-align: center; }
  .esheet .hs { text-align: center; font: 400 12px var(--sans); color: var(--ink3); margin: 4px 0 6px; }
  .strow { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-top: 14px; }
  .strow .lb { font: 600 14px var(--sans); color: var(--ink2); width: 64px; flex: none; }
  .strow .vv {
    flex: 1; min-width: 0; text-align: center; font: 500 46px/1 var(--serif); font-variant-numeric: tabular-nums;
    background: none; border: 0; color: var(--ink); padding: 4px 0; border-radius: 12px; outline: none;
  }
  .strow .vv:focus-visible { box-shadow: inset 0 0 0 2px var(--acc); }
  .strow button { width: 64px; height: 64px; flex: none; border-radius: 20px; background: var(--tile); color: var(--ink); font: 500 30px var(--sans); transition: transform .15s; }
  .strow button:active { transform: scale(.95); }
  .esheet .main { margin-top: 24px; }

  /* riepilogo (spike .sum) */
  .sum {
    position: absolute; inset: 0; z-index: 45; background: var(--paper); display: flex; flex-direction: column;
    padding: 0 calc(20px + var(--safe-right)) calc(28px + var(--safe-bottom)) calc(20px + var(--safe-left)); animation: fade .3s;
  }
  .sum .sk { position: absolute; top: 0; left: 0; right: 0; height: 300px; background: var(--sky); }
  .sum .sk::after { content: ''; position: absolute; inset: 0; background: linear-gradient(to bottom, transparent 55%, var(--paper)); }
  .sum .hd { position: relative; margin-top: calc(max(var(--safe-top), 12px) + 74px); }
  .sum .hd small { font: 600 12px var(--sans); letter-spacing: 1.4px; text-transform: uppercase; color: var(--on-sky); }
  .sum .hd h2 { font: 400 44px/1.05 var(--serif); letter-spacing: -1px; margin-top: 6px; }
  .sum .grid { position: relative; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 30px; }
  .sum .stt { background: var(--tile); border-radius: var(--r-md); padding: 16px 18px; }
  .sum .stt.w { grid-column: span 2; }
  .sum .stt b { display: block; font: 500 44px/1 var(--serif); letter-spacing: -1px; white-space: nowrap; }
  .sum .stt b small { font: 400 20px var(--serif); color: var(--ink3); letter-spacing: 0; }
  .sum .stt span { display: block; margin-top: 6px; font: 500 13px var(--sans); color: var(--ink2); }
  .sum .main { margin-top: auto; position: relative; }

  @media (prefers-reduced-motion: reduce) {
    .page.from-r, .page.from-l, .rest, .sum, .chrono.ping, .flash.go { animation: none; }
    .hl, .ring circle:last-child { transition: none; }
  }
</style>
