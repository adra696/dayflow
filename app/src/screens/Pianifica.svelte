<script>
  // Pianifica (spike/pianifica.html, P2 "rituale a passi"): fascia alba con la settimana a chip (swipe = settimana,
  // trascina giù = mese, come il Calendario), poi il rituale in 3 passi (le tre cose → abitudini da saltare → impegni)
  // con Avanti/Indietro fissi sopra la barra, e il riepilogo "Giornata pronta" (il pallino vola sul giorno).
  // Giorno = $selectedDate (condiviso con Oggi e Calendario). Dopo le 18, aprendo su oggi propone domani ("Prepara
  // domani"); se l'utente non sceglie un altro giorno, uscendo il giorno torna a oggi. Giorni passati: solo riepilogo.
  // Dati e azioni: lib/pianifica-data.js (compiti fino a 7, "pianificato") + lib/data.js (abitudini saltate).
  import HabitGlyph from '../components/HabitGlyph.svelte';
  import { onMount, onDestroy, tick, untrack } from 'svelte';
  import { get } from 'svelte/store';
  import { cubicOut } from 'svelte/easing';
  import { t, fmtDate } from '../i18n/index.js';
  import { reducedMotion } from '../lib/focus.js';
  import { href, go } from '../lib/router.js';
  import { toast } from '../lib/toast.js';
  import { dataVersion, selectedDate, session, setSelectedDate, offsetDate, todayStr, toggleHabitSkip } from '../lib/data.js';
  import { weekOf, monthGrid, firstOfMonth, addMonths, hhmm } from '../lib/calendario-data.js';
  import { timeLabel } from '../lib/oggi-data.js';
  import {
    MAX_TASKS, BASE_TASKS, isEvening, focusDay, dotKind, isPlanned, planView, summaryOf,
    setTask, addTask, removeTask, carryIn, markPlanned, moveWorkout, undoMoveWorkout,
  } from '../lib/pianifica-data.js';
  import Icon from '../components/Icon.svelte';
  import VistaSwitch from '../components/shell/VistaSwitch.svelte';

  // switcher = dentro Pianifica (PianificaHome): switch "Rito · Calendario" sotto il titolo
  let { switcher = false } = $props();
  import EventoSheet from './calendario/EventoSheet.svelte';
  import { fromEdge } from '../lib/screen-swipe.js';

  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const EASE = 'cubic-bezier(.2,.8,.2,1)';
  const STEP_KEYS = ['tasks', 'habits', 'agenda'];

  // ── giorno iniziale: dopo le 18 "Prepara domani" ──
  let now = $state(new Date());
  const t0 = todayStr();
  let autoDs = null;   // domani scelto in automatico: uscendo senza aver cambiato giorno si torna a oggi
  if (get(selectedDate) === t0 && isEvening(new Date().getHours())) { autoDs = focusDay(t0, new Date().getHours()); setSelectedDate(autoDs); }

  const today = $derived((now, todayStr()));
  const evening = $derived(isEvening(now.getHours()));
  const tomorrow = $derived(offsetDate(today, 1));
  const sel = $derived($selectedDate);
  const view = $derived(($dataVersion, planView(sel, today, now)));
  const sum = $derived(summaryOf(view));

  // ── stato ──
  const decide = ds => (isPlanned(ds) || ds < todayStr() ? 'sum' : 'rit');
  let mode = $state(decide(get(selectedDate)));   // 'rit' = rituale, 'sum' = riepilogo
  let step = $state(0);
  let still = $state(false);                      // cambio di passo senza animazione
  let token = 0, busy = false, touched = false;
  let mvOpen = $state(false);
  let flying = $state(null);                      // giorno il cui pallino sta volando (resta ad anello fino all'arrivo)
  let flyOn = $state(false);
  let freshIdx = $state(-1);                      // riga appena aggiunta (animazione d'entrata)
  let removing = $state(false);
  let editorOpen = $state(false);
  let draft = $state(blankDraft(t0));
  let sbarP = $state(0);

  // banner: prog 0 = settimana, 1 = mese
  let viewM = $state(firstOfMonth(get(selectedDate)));
  let prog = $state(0), drag = $state(false), expanded = $state(false);
  let Hc = $state(66), Hm = $state(286);
  let weekEl, mview, mgridEl, ritEl, sumEl, addxEl;
  let nextBtn = $state(), flyEl = $state();   // dentro blocchi {#if}
  let wkBusy = false, mBusy = false, swUntil = 0;

  // ── derivati della fascia ──
  const week = $derived(weekOf(sel));
  const grid = $derived(monthGrid(viewM));
  const dots = $derived(($dataVersion, new Map([...week, ...grid].map(ds => [ds, ds === flying ? 'ring' : dotKind(ds, today, isPlanned(ds))]))));
  const dayNames = $derived(week.map(ds => fmtDate(ds, { weekday: 'narrow' })));
  const isTmw = ds => evening && ds === tomorrow;
  const relKey = ds => (ds === today ? 'today' : ds === tomorrow ? 'tomorrow' : ds === offsetDate(today, -1) ? 'yesterday' : '');
  // oggi / domani / nome del giorno, per le frasi dei passi
  const which = $derived(sel === today ? 'today' : sel === tomorrow ? 'tomorrow' : 'day');
  const dayWord = $derived(fmtDate(sel, { weekday: 'long' }));

  const titleText = $derived(expanded ? cap(fmtDate(viewM, { month: 'long', year: 'numeric' })) : isTmw(sel) ? t('pianifica.titleTomorrow') : t('pianifica.title'));
  const labelText = $derived.by(() => {
    if (expanded) return t('pianifica.pickDay');
    const opts = { weekday: 'long', day: 'numeric', month: 'long' };
    if (sel.slice(0, 4) !== today.slice(0, 4)) opts.year = 'numeric';
    const date = fmtDate(sel, opts), rk = relKey(sel);
    return rk ? t('pianifica.labelRel', { date, rel: t('pianifica.rel.' + rk) }) : date;
  });
  const dayClass = ds => ({ past: ds < today, today: ds === today, tmw: isTmw(ds), sel: ds === sel });
  const dayLabel = (ds, withMonth) => fmtDate(ds, withMonth ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'long', day: 'numeric' })
    + (isTmw(ds) ? ', ' + t('pianifica.ariaTomorrow') : '') + (dots.get(ds) === 'on' ? ', ' + t('pianifica.ariaPlanned') : '');

  // ── passi ──
  let ph = $state([0, 0, 0]);
  const vpH = $derived(Math.max(300, ph[step] || 0));
  const main = $derived(view.tasks.slice(0, BASE_TASKS));
  const extras = $derived(view.tasks.slice(BASE_TASKS));
  const addVisible = $derived(view.tasks.length > BASE_TASKS || main.every(x => x.testo.trim()));
  const weeklyAny = $derived(view.habits.some(h => h.settimanale));
  const w = $derived(view.workout);
  const short = ds => fmtDate(ds, { weekday: 'short', day: 'numeric' });

  function setStep(n, anim = true) {
    still = !anim;
    step = n;
    tdx = null;
    if (!anim) requestAnimationFrame(() => requestAnimationFrame(() => { still = false; }));
  }

  // ── cambio giorno ──
  function selectDay(ds) {
    token++; busy = false; touched = true; autoDs = null; mvOpen = false; flying = null; flyOn = false;
    viewM = firstOfMonth(ds);
    setSelectedDate(ds);
    mode = decide(ds);
    setStep(0, false);
    window.scrollTo(0, 0);
    tick().then(() => {
      const el = mode === 'sum' ? sumEl : ritEl;
      if (el && !reducedMotion()) el.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 250, easing: 'ease-out' });
    });
  }
  // dati arrivati dal cloud dopo l'apertura: se l'utente non ha ancora toccato nulla, riepilogo o rituale si ridecidono
  $effect(() => {
    if ($session.loaded) untrack(() => { if (!touched) mode = decide(sel); });
  });

  // rituale <-> riepilogo
  async function swap(toSum) {
    const my = ++token, from = toSum ? ritEl : sumEl;
    let out = null;
    if (from && !reducedMotion()) {
      out = from.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(8px)' }], { duration: 160, easing: 'ease-out', fill: 'forwards' });
      try { await out.finished; } catch { /* annullata */ }
    }
    if (my !== token) { out?.cancel(); return; }
    mode = toSum ? 'sum' : 'rit';
    await tick();
    out?.cancel();
    const to = toSum ? sumEl : ritEl;
    if (to && !reducedMotion()) to.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
  }
  function editStep(n) { touched = true; mvOpen = false; setStep(n, false); swap(false); }

  // ── Pronto: il pallino vola sul giorno ──
  async function pronto() {
    if (busy) return;
    busy = true; touched = true;
    const my = token, ds = sel;
    flying = ds;
    markPlanned(ds); // numerazione continua: i buchi si chiudono, le righe vuote in più spariscono
    if (expanded) {  // il punto vola sulla settimana: prima si richiude il mese
      setExpanded(false);
      if (!reducedMotion()) await wait(300);
      if (my !== token) return;
    }
    const target = weekEl && weekEl.querySelector(`.wd[data-ds="${ds}"] .dot`);
    if (!reducedMotion() && target && nextBtn) {
      flyOn = true;
      await tick();
      const a = nextBtn.getBoundingClientRect(), b = target.getBoundingClientRect();
      const x0 = a.left + a.width / 2, y0 = a.top + a.height / 2, x1 = b.left + b.width / 2, y1 = b.top + b.height / 2;
      const cx = x0 + (x1 - x0) * .2 - 60, cy = y1 + (y0 - y1) * .15;  // controllo della curva: arco verso sinistra
      const fr = Array.from({ length: 13 }, (_, n) => {
        const k = n / 12, u = 1 - k, x = u * u * x0 + 2 * u * k * cx + k * k * x1, y = u * u * y0 + 2 * u * k * cy + k * k * y1;
        return { transform: `translate(${x}px, ${y}px) scale(${1.3 - .5 * k})` };
      });
      try { if (flyEl) await flyEl.animate(fr, { duration: 500, easing: 'cubic-bezier(.5,0,.25,1)', fill: 'forwards' }).finished; } catch { /* annullata */ }
      flyOn = false;
      if (my !== token) return;
    }
    flying = null;
    await tick();
    const d = weekEl && weekEl.querySelector(`.wd[data-ds="${ds}"] .dot`);
    if (d && !reducedMotion()) d.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.4)', offset: .45 }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' });
    await swap(true);
    busy = false;
  }
  function onNext() { if (step < 2) setStep(step + 1); else pronto(); }
  function onBack() { if (step > 0) setStep(step - 1); }
  function goDay() {
    if (sel === today) { autoDs = null; go('oggi'); }
    else selectDay(today);
  }

  // ── compiti ──
  // porta el sopra il piè (Avanti/Pronto + barra in basso coprono ~180px del fondo)
  function reveal(el) {
    if (!el) return;
    const bottom = el.getBoundingClientRect().bottom, limit = window.innerHeight - 180;
    if (bottom > limit) window.scrollBy({ top: bottom - limit, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }
  // il bottone "Aggiungi" compare solo con le tre cose compilate: appena compare si porta in vista
  let wasAdd = untrack(() => addVisible);
  $effect(() => {
    const v = addVisible;
    if (v && !wasAdd && mode === 'rit' && step === 0) setTimeout(() => reveal(addxEl), 230);
    wasAdd = v;
  });
  const rowOf = i => ritEl && ritEl.querySelector(`.tin[data-ti="${i}"]`)?.closest('.task');
  function flash(i) {
    const row = rowOf(i);
    if (!row || reducedMotion()) return;
    const soft = getComputedStyle(row).getPropertyValue('--acc-soft').trim() || 'transparent';
    row.animate([{ backgroundColor: soft }, { backgroundColor: 'transparent' }], { duration: 700, easing: 'ease-out' });
  }
  async function addRow() {
    touched = true;
    const i = addTask(sel);
    if (i < 0) { toast(t('pianifica.tasks.full', { count: MAX_TASKS })); return; }
    freshIdx = i;
    await tick();
    ritEl?.querySelector(`.tin[data-ti="${i}"]`)?.focus({ preventScroll: true });
    setTimeout(() => { reveal(addxEl); if (freshIdx === i) freshIdx = -1; }, 290); // dopo che il riquadro del passo è cresciuto
  }
  async function removeRow(i) {
    if (removing) return;
    removing = true; touched = true;
    const row = rowOf(i);
    const label = view.tasks.length === BASE_TASKS + 1 ? ritEl?.querySelector('.extras .xlabel') : null; // l'ultima in più si porta via l'etichetta
    const els = [label, row].filter(Boolean);
    let anims = [];
    if (!reducedMotion() && els.length) {
      anims = els.map(el => {
        el.style.overflow = 'hidden';
        return el.animate([{ height: el.offsetHeight + 'px', marginTop: getComputedStyle(el).marginTop, opacity: 1 },
          { height: '0px', marginTop: '0px', opacity: 0 }], { duration: 240, easing: 'ease-out', fill: 'forwards' });
      });
      await Promise.all(anims.map(a => a.finished.catch(() => {})));
    }
    removeTask(sel, i);
    await tick();
    anims.forEach(a => a.cancel());
    els.forEach(el => { el.style.overflow = ''; });
    removing = false;
    addxEl?.querySelector('.addbtn')?.focus({ preventScroll: true });
  }
  async function carry(text) {
    if (view.tasks.some(x => x.testo.trim().toLowerCase() === text.toLowerCase())) return; // chip che sta sparendo
    touched = true;
    const i = carryIn(sel, text);
    if (i < 0) { toast(t('pianifica.tasks.full', { count: MAX_TASKS })); return; }
    await tick();
    flash(i);
  }
  // transizioni (Svelte): riga nuova che scende, chip che si riduce
  function rowIn(node, { on = true } = {}) {
    if (!on || reducedMotion()) return { duration: 0 };
    return { duration: 240, easing: cubicOut, css: (k, u) => `opacity:${k}; transform: translateY(${-6 * u}px)` };
  }
  function chipOut() {
    if (reducedMotion()) return { duration: 0 };
    return { duration: 180, easing: cubicOut, css: (k, u) => `opacity:${k}; transform: scale(${1 - .08 * u})` };
  }

  // ── abitudini ──
  function onHabit(h) {
    touched = true;
    if (!h.settimanale) { toast(t('pianifica.habits.dailyNoSkip')); return; }
    toggleHabitSkip(sel, h.id);
  }

  // ── impegni e allenamento ──
  function blankDraft(ds) {
    return { id: '', ds, data: ds, titolo: '', tipo: 'impegno', tuttoIlGiorno: false, ora: hhmm(9 * 60), durata: 60, completato: false };
  }
  function addEvento() { draft = blankDraft(sel); editorOpen = true; }
  function doMove(to) {
    mvOpen = false; touched = true;
    if (moveWorkout(sel, to)) toast(t('pianifica.wk.moved', { day: fmtDate(to, { weekday: 'long' }) }));
    else toast(t('pianifica.wk.moveFail'));
  }
  function doUnmove() {
    touched = true;
    if (undoMoveWorkout(sel)) toast(t('pianifica.wk.undone'));
  }
  const noteOf = n => (!n ? '' : n.kind === 'replace' ? t('pianifica.wk.instead', { name: n.name }) : n.kind === 'rest' ? t('pianifica.wk.wasRest') : t('pianifica.wk.free'));
  const wkLine = $derived.by(() => {
    if (!w) return '';
    if (w.state === 'none' || w.state === 'rest') return t('pianifica.wk.lineRest');
    if (w.state === 'moved') return t('pianifica.wk.lineMoved', { day: short(w.movedTo) });
    const line = t('pianifica.wk.line', { name: w.name, ex: t('pianifica.wk.exercises', { count: w.n }) });
    return w.movedFrom ? line + ' ' + t('pianifica.wk.lineFrom', { day: short(w.movedFrom) }) : line;
  });

  // ── fascia: settimana <-> mese (come il Calendario) ──
  function setProg(p, dragging) {
    prog = p; drag = !!dragging;
    const ex = p > .5;
    if (ex !== expanded) { expanded = ex; if (ex) viewM = firstOfMonth(sel); }
  }
  const setExpanded = ex => { if (ex && !expanded) viewM = firstOfMonth(sel); setProg(ex ? 1 : 0, false); };
  function measure() {
    if (weekEl) Hc = weekEl.offsetHeight || 66;
    if (mview) Hm = mview.offsetHeight || 286;
  }
  async function slide(el, dir, from, apply) {
    const wd = el.parentElement.offsetWidth || el.offsetWidth, rm = reducedMotion();
    try {
      if (!rm) await el.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${-dir * wd}px)` }], { duration: 160, easing: 'ease-in' }).finished;
      apply(); el.style.transform = '';
      await tick();
      if (!rm) await el.animate([{ transform: `translateX(${dir * wd}px)` }, { transform: 'none' }], { duration: 260, easing: EASE }).finished;
    } finally { el.style.transform = ''; }
  }
  async function changeWeek(dir, from = 0) { wkBusy = true; try { await slide(weekEl, dir, from, () => selectDay(offsetDate(sel, 7 * dir))); } finally { wkBusy = false; } }
  async function changeMonth(dir, from = 0) {
    mBusy = true;
    try { await slide(mgridEl, dir, from, () => { viewM = addMonths(viewM, dir); }); } finally { mBusy = false; }
  }
  function snapBack(el, dx) {
    if (!reducedMotion()) el.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
    el.style.transform = '';
  }

  // gesto sulla fascia: verticale = apre/chiude il mese (il dito lo segue), orizzontale = settimana o mese
  let g = null;
  function skyDown(e) {
    if (wkBusy || mBusy || e.button > 0 || fromEdge(e)) return;
    g = { x: e.clientX, y: e.clientY, lock: null, dx: 0, p0: prog, s: [[performance.now(), e.clientY]],
      tgt: e.target.closest('.wkvp') ? 'w' : e.target.closest('.mg') ? 'm' : null };
  }
  // swipe orizzontale tra i passi
  let sw = null, tdx = $state(null), swallow = false;
  function vpDown(e) { if (e.button <= 0 && !removing && !fromEdge(e)) sw = { x: e.clientX, y: e.clientY, dx: 0, lock: null }; }
  function winMove(e) {
    if (g) {
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.lock && Math.hypot(dx, dy) > 6) { g.lock = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'; if (g.lock === 'x' && !g.tgt) g.lock = 'n'; }
      if (g.lock === 'x') { g.dx = dx; (g.tgt === 'w' ? weekEl : mgridEl).style.transform = `translateX(${dx}px)`; }
      else if (g.lock === 'y') { g.s.push([performance.now(), e.clientY]); if (g.s.length > 6) g.s.shift(); setProg(clamp(g.p0 + dy / (Hm - Hc)), true); }
    }
    if (sw) {
      const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
      if (!sw.lock && Math.hypot(dx, dy) > 8) sw.lock = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (sw.lock !== 'x') return;
      sw.dx = dx;
      let off = dx; if ((step === 0 && off > 0) || (step === 2 && off < 0)) off *= .3;
      tdx = off;
    }
  }
  function endG() {
    if (!g) return;
    const s = g; g = null;
    if (s.lock === 'x') {
      swUntil = performance.now() + 300;
      if (Math.abs(s.dx) > 50) { s.tgt === 'w' ? changeWeek(s.dx < 0 ? 1 : -1, s.dx) : changeMonth(s.dx < 0 ? 1 : -1, s.dx); return; }
      snapBack(s.tgt === 'w' ? weekEl : mgridEl, s.dx);
    } else if (s.lock === 'y') {
      swUntil = performance.now() + 300;
      const a = s.s[0], b = s.s[s.s.length - 1], v = (b[1] - a[1]) / Math.max(1, b[0] - a[0]);
      let ex = prog > .5; if (Math.abs(v) > .4) ex = v > 0;
      setExpanded(ex);
    }
  }
  function endSw() {
    if (!sw) return;
    const s = sw; sw = null;
    if (s.lock !== 'x') return;
    swallow = true; setTimeout(() => { swallow = false; }, 60);
    if (s.dx < -50 && step < 2) setStep(step + 1);
    else if (s.dx > 50 && step > 0) setStep(step - 1);
    else setStep(step);
  }
  function winUp() { endG(); endSw(); }
  // un tocco subito dopo uno swipe, o durante un'animazione della fascia, non vale
  function guardSky(e) {
    if (performance.now() < swUntil || wkBusy || mBusy) { e.preventDefault(); e.stopPropagation(); }
  }
  function guardVp(e) {
    if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); }
  }

  // come DawnBand: la striscia sotto la barra di stato entra piano tra 40 e 140px, in cima è spenta
  function onScroll() { const y = window.scrollY || 0; sbarP = Math.min(1, Math.max(0, (y - 40) / 100)); }

  onMount(() => {
    measure();
    onScroll();
    const tick60 = setInterval(() => { now = new Date(); }, 60000);
    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, { passive: true });
    document.fonts && document.fonts.ready.then(measure);
    return () => { clearInterval(tick60); window.removeEventListener('resize', onResize); window.removeEventListener('scroll', onScroll); };
  });
  // "Prepara domani" scelto in automatico (l'utente non ha scelto un giorno): uscendo il giorno condiviso torna a oggi
  onDestroy(() => { if (autoDs && get(selectedDate) === autoDs) setSelectedDate(todayStr()); });
</script>

<svelte:window onpointermove={winMove} onpointerup={winUp} onpointercancel={winUp} />

<div class="pf">
  <div class="sbar" style:opacity={sbarP} aria-hidden="true"></div>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <header class="sky" data-hswipe onpointerdown={skyDown} onclickcapture={guardSky}>
    <a class="gear" href={href('impostazioni')} aria-label={t('nav.settings')}><Icon name="gear" size={22} /></a>
    <button class="mlabel" type="button" aria-expanded={expanded} onclick={() => setExpanded(!expanded)}>
      <span>{labelText}</span><svg class="chev" style:transform={`rotate(${prog * 180}deg)`} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
    </button>
    {#key titleText}<h1 class="hello">{titleText}</h1>{/key}
    {#if switcher}<VistaSwitch />{/if}

    <div class="bb" class:drag style:height={(Hc + (Hm - Hc) * prog) + 'px'}>
      <div class="wkvp" inert={expanded} style:opacity={clamp(1 - prog * 1.8)} style:pointer-events={expanded ? 'none' : ''}>
        <div class="week" bind:this={weekEl} role="group" aria-label={t('pianifica.week')}>
          {#each week as ds, k (ds)}
            <button class="wd" class:past={dayClass(ds).past} class:today={ds === today} class:tmw={isTmw(ds)} class:sel={ds === sel} type="button" data-ds={ds}
              aria-pressed={ds === sel} aria-label={dayLabel(ds)} onclick={() => selectDay(ds)}>
              <span class="pl"><span class="l">{dayNames[k]}</span><span class="n">{Number(ds.slice(8))}</span></span>
              <span class={'dot ' + (dots.get(ds) || '')}></span>
            </button>
          {/each}
        </div>
      </div>
      <div class="mview" bind:this={mview} inert={!expanded} style:opacity={clamp((prog - .25) / .75)} style:pointer-events={expanded ? '' : 'none'}>
        <div class="mh" aria-hidden="true">{#each dayNames as n}<span>{n}</span>{/each}</div>
        <div class="mg" bind:this={mgridEl} role="group" aria-label={t('pianifica.month')}>
          {#each grid as ds (ds)}
            <button class="md" class:oth={ds.slice(0, 7) !== viewM.slice(0, 7)} class:past={ds < today} class:today={ds === today} class:tmw={isTmw(ds)} class:sel={ds === sel}
              type="button" aria-pressed={ds === sel} aria-label={dayLabel(ds, true)} onclick={() => { selectDay(ds); setExpanded(false); }}>
              <span class="c">{Number(ds.slice(8))}</span><span class={'dot ' + (dots.get(ds) || '')}></span>
            </button>
          {/each}
        </div>
      </div>
    </div>
    <button class="grab" type="button" aria-label={t('pianifica.toggleMonth')} onclick={() => setExpanded(!expanded)}><i></i></button>
  </header>

  <main class="sheet" class:nofoot={mode !== 'rit'}>
    <div class="rit" bind:this={ritEl} hidden={mode !== 'rit'}>
      <div class="prog">
        <div class="dots" aria-hidden="true">{#each STEP_KEYS as _, k}<i class:on={k === step} class:past={k < step}></i>{/each}</div>
        <div class="plabel" aria-live="polite">{t('pianifica.stepOf', { n: step + 1, total: 3, name: t('pianifica.steps.' + STEP_KEYS[step]) })}</div>
      </div>
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="vp" data-hswipe class:still class:removing style:height={vpH + 'px'} onpointerdown={vpDown} onclickcapture={guardVp}>
        <div class="track" class:drag={tdx !== null} class:still style:transform={tdx !== null ? `translateX(calc(${-step * 100}% + ${tdx}px))` : `translateX(${-step * 100}%)`}>
          <!-- passo 1: le tre cose -->
          <section class="panel" inert={step !== 0} aria-hidden={step !== 0} bind:clientHeight={ph[0]}>
            <h3>{t('pianifica.steps.tasks')}</h3>
            <p class="hint">{t('pianifica.tasks.q.' + which, { day: dayWord })}</p>
            {#if view.carry.length}
              <div class="carry" out:chipOut>
                <div class="carry-h">{t('pianifica.tasks.carry.' + view.carryFrom.key, { day: fmtDate(view.carryFrom.ds, { weekday: 'long' }) })}</div>
                <div class="chips">
                  {#each view.carry as c (c)}
                    <button class="cchip" type="button" out:chipOut aria-label={t('pianifica.tasks.carryAria', { text: c })} onclick={() => carry(c)}><b aria-hidden="true">↩</b>{c}</button>
                  {/each}
                </div>
              </div>
            {/if}
            {#each main as x (x.i)}
              <div class="task">
                <div class="num">{x.i + 1}</div>
                <input class="tin" data-ti={x.i} type="text" placeholder={t('pianifica.tasks.ph')} value={x.testo} aria-label={t('pianifica.tasks.aria', { n: x.i + 1 })}
                  oninput={e => { touched = true; setTask(sel, x.i, e.currentTarget.value); }} />
              </div>
            {/each}
            <div class="extras">
              {#if extras.length}<p class="xlabel" in:rowIn>{t('pianifica.tasks.more')}</p>{/if}
              {#each extras as x (x.i)}
                <div class="task extra" in:rowIn={{ on: x.i === freshIdx }}>
                  <div class="num sm">{x.i + 1}</div>
                  <input class="tin" data-ti={x.i} type="text" placeholder={t('pianifica.tasks.phMore')} value={x.testo} aria-label={t('pianifica.tasks.aria', { n: x.i + 1 })}
                    oninput={e => { touched = true; setTask(sel, x.i, e.currentTarget.value); }} />
                  <button class="xdel" type="button" aria-label={t('pianifica.tasks.del', { n: x.i + 1 })} onclick={() => removeRow(x.i)}>✕</button>
                </div>
              {/each}
            </div>
            <div class="addx" class:off={!addVisible} bind:this={addxEl}>
              {#if view.tasks.length < MAX_TASKS}
                <button class="addbtn" type="button" onclick={addRow}>{t('pianifica.tasks.add')}</button>
              {:else}
                <p class="enough">{t('pianifica.tasks.enough')}</p>
              {/if}
            </div>
          </section>

          <!-- passo 2: abitudini da saltare -->
          <section class="panel" inert={step !== 1} aria-hidden={step !== 1} bind:clientHeight={ph[1]}>
            <h3>{t('pianifica.habits.title.' + which, { day: dayWord })}<button class="lnk" type="button" onclick={() => toast(t('pianifica.manageSoon'))}>{t('pianifica.edit')}</button></h3>
            <p class="hint">{weeklyAny ? t('pianifica.habits.hint.' + which, { day: dayWord }) : t('pianifica.habits.hintNoWeekly')}</p>
            {#if view.habits.length}
              <div class="habs">
                {#each view.habits as h (h.id)}
                  <button class="hab" class:skip={h.saltato} class:daily={!h.settimanale} type="button" aria-pressed={h.settimanale ? h.saltato : undefined} onclick={() => onHabit(h)}>
                    <span class="c" aria-hidden="true"><HabitGlyph icon={h.icon} glyph={h.glyph} size={26} /></span>{h.nome}
                    {#if h.settimanale}<small>{t('pianifica.habits.week', { done: h.week, total: h.target })}</small>{/if}
                    <small class="sk">{t('pianifica.habits.skipped')}</small>
                  </button>
                {/each}
              </div>
            {:else}
              <p class="mute">{t('pianifica.habits.none')}</p>
            {/if}
          </section>

          <!-- passo 3: impegni (ricorrenti + calendario) e allenamento -->
          <section class="panel" inert={step !== 2} aria-hidden={step !== 2} bind:clientHeight={ph[2]}>
            <h3>{t('pianifica.steps.agenda')}<button class="lnk" type="button" onclick={() => toast(t('pianifica.manageSoon'))}>{t('pianifica.edit')}</button></h3>
            <p class="hint">{t('pianifica.agenda.hint.' + which, { day: dayWord })}</p>
            <div class="agenda">
              {#each view.agenda as r (r.key)}
                <div class="ag" class:cal={r.kind === 'ev'}>
                  <span class="h">{#if r.allDay || !r.ora}<span aria-label={t('pianifica.agenda.allDay')}>—</span>{:else}{timeLabel(r.ora)}{/if}</span>
                  <span class="t">{r.titolo}</span>
                  {#if r.kind === 'ev'}
                    <span class="tag"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>{t('pianifica.agenda.tagCal')}</span>
                  {/if}
                </div>
              {:else}
                <div class="ag none">{t('pianifica.agenda.none')}</div>
              {/each}
              <button class="ag add" type="button" onclick={addEvento}>{t('pianifica.agenda.add')}</button>
            </div>
            {#if w}
              <div class="wkc">
                {#if w.state === 'none' || w.state === 'rest'}
                  <div class="wkr"><span class="em" aria-hidden="true">🌙</span><span class="tx">{t('pianifica.wk.rest')}<small>{t('pianifica.wk.restSub')}</small></span></div>
                {:else if w.state === 'moved'}
                  <div class="wkr moved"><span class="em" aria-hidden="true">↪</span><span class="tx">{t('pianifica.wk.movedTo', { day: short(w.movedTo) })}</span>
                    {#if w.canUndo}<button class="lnk" type="button" onclick={doUnmove}>{t('pianifica.wk.undo')}</button>{/if}</div>
                {:else}
                  <div class="wkr">
                    <span class="em" aria-hidden="true">🏋️</span>
                    <a class="tx" href={'#/allenamento?d=' + sel} aria-label={t('pianifica.wk.open', { day: dayWord }) + ': ' + w.name}>
                      {w.name}<span class="sub"> · {t('pianifica.wk.exercises', { count: w.n })}{#if w.state === 'live'} · {t('pianifica.wk.live')}{:else if w.state === 'done'} · {t('pianifica.wk.done')}{/if}</span>
                      {#if w.movedFrom}<small>{t('pianifica.wk.movedFrom', { day: short(w.movedFrom) })}</small>{/if}
                    </a>
                    {#if w.targets.length}
                      <button class="lnk" type="button" aria-expanded={mvOpen} onclick={() => { mvOpen = !mvOpen; }}>{mvOpen ? t('pianifica.wk.moveClose') : t('pianifica.wk.moveOpen')}</button>
                    {/if}
                  </div>
                  {#if mvOpen && w.targets.length}
                    <div class="mvp">
                      <p class="hint">{t('pianifica.wk.moveHint')}</p>
                      <div class="mvchips">
                        {#each w.targets as o (o.ds)}
                          <button class="mvc" type="button" aria-label={t('pianifica.wk.moveAria', { day: fmtDate(o.ds, { weekday: 'long', day: 'numeric' }) }) + ', ' + noteOf(o.note)} onclick={() => doMove(o.ds)}>
                            {short(o.ds)}<small>{noteOf(o.note)}</small>
                          </button>
                        {/each}
                      </div>
                    </div>
                  {/if}
                {/if}
              </div>
            {/if}
          </section>
        </div>
      </div>
    </div>

    <div class="sum" bind:this={sumEl} hidden={mode !== 'sum'}>
      <div class="sum-h"><div class="ok" aria-hidden="true">✓</div><h3>{view.readOnly ? t('pianifica.sum.past') : t('pianifica.sum.ready')}</h3></div>
      <div class="card">
        <div class="card-h"><b>{t('pianifica.sum.tasks')}</b>{#if !view.readOnly}<button class="lnk" type="button" onclick={() => editStep(0)}>{t('pianifica.edit')}</button>{/if}</div>
        {#if sum.any}
          {#each sum.tasks as x (x.i)}
            <div class="srow"><div class="num" class:dn={view.readOnly && x.fatto}>{view.readOnly && x.fatto ? '✓' : x.n}</div><span>{x.testo}</span></div>
          {/each}
          {#if sum.extras.length}
            <p class="xlabel">{t('pianifica.tasks.more')}</p>
            {#each sum.extras as x (x.i)}
              <div class="srow extra"><div class="num" class:dn={view.readOnly && x.fatto}>{view.readOnly && x.fatto ? '✓' : x.n}</div><span>{x.testo}</span></div>
            {/each}
          {/if}
        {:else}
          <div class="mute">{t('pianifica.sum.none')}</div>
        {/if}
      </div>
      <div class="card">
        <div class="card-h"><b>{t('pianifica.sum.habits')}</b>{#if !view.readOnly}<button class="lnk" type="button" onclick={() => editStep(1)}>{t('pianifica.edit')}</button>{/if}</div>
        <div class="line">{t('pianifica.sum.habitsN', { count: sum.habitsActive })}{#if sum.skipped.length} · {t('pianifica.sum.skipped', { count: sum.skipped.length, names: sum.skipped.join(', ') })}{/if}</div>
      </div>
      <div class="card">
        <div class="card-h"><b>{t('pianifica.sum.agenda')}</b>{#if !view.readOnly}<button class="lnk" type="button" onclick={() => editStep(2)}>{t('pianifica.edit')}</button>{/if}</div>
        <div class="line">
          {#each view.agenda as r, k (r.key)}{#if k}<span class="sep" aria-hidden="true">·</span>{/if}<span class:cl={r.kind === 'ev'}>{#if r.ora && !r.allDay}<span class="h">{timeLabel(r.ora)}</span>{/if}{r.titolo}</span>{:else}<span class="mute">{t('pianifica.agenda.none')}</span>{/each}
        </div>
        {#if wkLine}<div class="line wkl">{wkLine}</div>{/if}
      </div>
      <button class="go" type="button" onclick={goDay}>{sel === today ? t('pianifica.sum.go') : t('pianifica.sum.backToday')}</button>
    </div>
  </main>

  {#if mode === 'rit'}
    <div class="foot">
      <button class="ghost" class:hid={step === 0} type="button" tabindex={step === 0 ? -1 : 0} aria-hidden={step === 0} onclick={onBack}>{t('pianifica.back')}</button>
      <button class="next" type="button" bind:this={nextBtn} onclick={onNext}>{step === 2 ? t('pianifica.ready') : t('pianifica.next')}</button>
    </div>
  {/if}
  {#if flyOn}<i class="fly" bind:this={flyEl} aria-hidden="true"></i>{/if}
</div>

<EventoSheet bind:open={editorOpen} bind:draft />

<style>
  /* pagina che scorre sul documento: fascia alba in cima, foglio chiaro sotto (spike/pianifica.html) */
  .pf { min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column; background: var(--sky); color: var(--ink); line-height: normal; }
  /* sotto la barra di stato, scorrendo, resta il colore dell'alba */
  .sbar { position: fixed; top: 0; left: 0; right: 0; height: var(--safe-top); z-index: 30; background: rgb(var(--sky-band-rgb)); opacity: 0; pointer-events: none; }

  /* testata (stessa del Calendario): trascina giù il banner per aprire il mese */
  .sky { flex: none; position: relative; touch-action: none; padding: calc(max(var(--safe-top), 12px) + 4px) calc(20px + var(--safe-right)) 0 calc(20px + var(--safe-left)); }
  .gear {
    position: absolute; top: calc(max(var(--safe-top), 12px) + 2px); right: calc(12px + var(--safe-right));
    width: 44px; height: 44px; display: grid; place-items: center; color: var(--on-sky); opacity: .8; z-index: 2;
  }
  .mlabel { color: var(--on-sky); font: 500 14px var(--sans); min-height: 44px; padding: 0 6px 0 0; margin: -12px 0 -14px; display: inline-flex; align-items: center; gap: 6px; }
  .chev { width: 14px; height: 14px; transition: transform .3s var(--ease-out); }
  .hello { font: 400 32px/1.1 var(--serif); letter-spacing: -.8px; margin-top: 2px; animation: ttl .22s ease-out; overflow-wrap: anywhere; }
  @keyframes ttl { from { opacity: .2; transform: translateY(3px); } }

  /* corpo del banner: settimana <-> mese */
  .bb { position: relative; margin: 12px -6px 0; overflow: hidden; transition: height .3s var(--ease-out); }
  .bb.drag, .bb.drag > * { transition: none !important; }
  .wkvp, .mview { position: absolute; left: 0; right: 0; top: 0; transition: opacity .25s; }
  .wkvp { overflow: hidden; }

  .mview { padding: 0 6px; }
  .mh { display: grid; grid-template-columns: repeat(7, 1fr); height: 22px; align-items: center; text-align: center; font-size: 12px; font-weight: 600; color: var(--on-sky); }
  .mg { display: grid; grid-template-columns: repeat(7, 1fr); grid-auto-rows: 44px; }
  .md { color: var(--ink); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; padding: 0; }
  .md .c { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; font: 500 18px var(--serif); transition: background .25s, color .25s; }
  .md.past { opacity: .55; }
  .md.oth { opacity: .4; }
  .md.sel { opacity: 1; }
  .md.today .c { color: var(--acc); }
  .md.sel .c { background: var(--ink); color: var(--paper); }
  .md.tmw:not(.sel) .c { box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--acc) 45%, transparent); }
  .md.tmw.sel .c { background: var(--acc); }
  .md .dot { width: 6px; height: 6px; border-radius: 50%; margin-top: -5px; }
  .md.sel .dot { visibility: hidden; }

  .grab { display: block; width: 100%; height: 30px; position: relative; }
  .grab::before { content: ''; position: absolute; left: 0; right: 0; top: -8px; bottom: -8px; }
  .grab i { position: absolute; left: 50%; top: 14px; width: 36px; height: 4px; margin-left: -18px; border-radius: 2px; background: var(--on-sky); opacity: .5; }

  /* menu settimana */
  .week { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; }
  .wd { color: var(--ink); display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 0; opacity: 1; transition: opacity .25s; min-height: 44px; }
  .wd.past { opacity: .55; }
  .wd .pl { width: 100%; max-width: 44px; padding: 7px 0 6px; border-radius: 999px; display: flex; flex-direction: column; align-items: center; gap: 1px; transition: background .25s, color .25s; }
  .wd .l { font-size: 12px; font-weight: 600; color: var(--on-sky); transition: color .25s; }
  .wd .n { font: 500 18px/1.2 var(--serif); }
  .wd.today .n { color: var(--acc); }
  .wd.sel { opacity: 1; }
  .wd.sel .pl { background: var(--ink); color: var(--paper); }
  .wd.sel .l, .wd.sel .n { color: var(--paper); }
  .wd .dot { width: 7px; height: 7px; border-radius: 50%; margin-top: 3px; transition: background .25s, border-color .25s; }
  .wd.tmw:not(.sel) .pl { box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--acc) 45%, transparent); }
  .wd.tmw.sel .pl { background: var(--acc); }
  .dot.on { background: var(--acc); }
  .dot.ring { border: 1.5px solid var(--on-sky); }
  .fly {
    position: fixed; left: 0; top: 0; width: 10px; height: 10px; margin: -5px 0 0 -5px; border-radius: 50%; background: var(--acc);
    z-index: 60; pointer-events: none; box-shadow: 0 0 0 3px color-mix(in srgb, var(--acc) 18%, transparent);
  }

  /* foglio */
  .sheet {
    flex: 1 0 auto; background: var(--paper); border-radius: var(--r-lg) var(--r-lg) 0 0;
    padding: 4px calc(20px + var(--safe-right)) calc(var(--tabbar-gap) + var(--tabbar-h) + 104px) calc(20px + var(--safe-left));
  }
  /* riepilogo: niente Indietro/Avanti fissi, quindi niente spazio per loro (la pagina non scorre a vuoto) */
  .sheet.nofoot { padding-bottom: calc(var(--tabbar-gap) + var(--tabbar-h) + 24px); }
  h3 { font: 500 22px var(--serif); margin: 0; display: flex; align-items: center; gap: 10px; }
  .hint { font-size: 14px; color: var(--ink2); margin: 2px 0 10px; }
  .lnk { margin-left: auto; color: var(--acc); font: 500 14px var(--sans); min-height: 44px; padding: 0 4px 0 12px; flex: none; }

  .prog { display: flex; align-items: center; gap: 12px; margin: 20px 0 18px; }
  .dots { display: flex; gap: 6px; }
  .dots i { height: 8px; width: 8px; border-radius: 4px; background: var(--line); transition: width .28s ease-out, background .28s; }
  .dots i.on { width: 24px; background: var(--acc); }
  .dots i.past { background: var(--acc-soft); }
  .plabel { font-size: 13px; color: var(--ink2); font-weight: 500; }

  /* clip, non hidden: con hidden il focus di un campo fa scorrere il contenitore di lato (scrollLeft) */
  .vp { overflow: hidden; overflow: clip; touch-action: pan-y; transition: height .28s ease-out; }
  .vp.still, .vp.removing { transition: none; }
  .track { display: flex; align-items: flex-start; transition: transform .3s var(--ease-out); will-change: transform; }
  .track.drag, .track.still { transition: none; }
  .panel { flex: 0 0 100%; min-width: 0; }

  /* passo 1 */
  .task { display: flex; align-items: center; gap: 14px; min-height: 56px; margin: 0 -8px; padding: 0 8px; border-radius: 14px; }
  .carry { margin: 0 0 8px; }
  .carry-h { font-size: 13px; color: var(--ink2); font-weight: 500; margin-bottom: 4px; }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; }
  .cchip { background: var(--tile); color: var(--ink); font: 500 14px var(--sans); min-height: 44px; padding: 0 14px; border-radius: 999px; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: background .2s; }
  .cchip:active { background: var(--acc-soft); }
  .cchip b { color: var(--acc); font-weight: 600; margin-right: 4px; }
  .num { width: 34px; height: 34px; border-radius: 50%; background: var(--tile); color: var(--acc); display: grid; place-items: center; font: 500 17px var(--serif); flex: none; }
  .tin { flex: 1; min-width: 0; height: 44px; border: 0; border-bottom: 1px solid var(--line); background: transparent; outline: none; font: 400 16px var(--sans); color: var(--ink); border-radius: 0; transition: border-color .2s; }
  .tin::placeholder { color: var(--ink3); }
  .tin:focus { border-bottom-color: var(--acc); }
  .tin:focus-visible { outline: none; }
  /* cose in più: secondarie, numero piccolo e chiaro */
  .xlabel { font-size: 12px; font-weight: 500; color: var(--ink3); margin: 12px 0 0; }
  .num.sm { width: 28px; height: 28px; margin: 0 3px; font-size: 14px; color: var(--ink3); }
  .xdel { flex: none; width: 44px; height: 44px; margin-right: -8px; color: var(--ink3); font-size: 14px; border-radius: 50%; transition: background .2s; }
  .xdel:active { background: var(--tile); }
  .addx { min-height: 44px; display: flex; align-items: center; padding-left: 48px; margin-top: 4px; transition: opacity .2s ease-out, transform .2s ease-out, visibility 0s; }
  .addx.off { min-height: 0; height: 0; margin-top: 0; overflow: hidden; opacity: 0; transform: translateY(-6px); visibility: hidden; pointer-events: none; transition: opacity .2s ease-out, transform .2s ease-out, visibility 0s .2s; }
  .addbtn { color: var(--acc); font: 500 15px var(--sans); height: 44px; padding: 0; }
  .enough { font-size: 14px; color: var(--ink3); }

  /* passo 2 */
  .habs { display: grid; grid-template-columns: repeat(4, 1fr); row-gap: 16px; padding: 6px 0 4px; }
  .hab { display: flex; flex-direction: column; align-items: center; gap: 8px; font-size: 12px; color: var(--ink); text-align: center; min-height: 44px; min-width: 0; overflow-wrap: anywhere; }
  .hab small { font-size: 11px; color: var(--ink3); margin-top: -5px; font-weight: 400; }
  .hab .c { width: 58px; height: 58px; border-radius: 50%; background: var(--tile); display: grid; place-items: center; font-size: 24px; border: 2px solid transparent; transition: opacity .25s, border-color .25s; }
  .hab .sk { display: none; color: var(--acc); font-weight: 600; }
  .hab.skip .c { opacity: .4; border: 2px dashed var(--ink3); }
  .hab.skip { color: var(--ink2); }
  .hab.skip .sk { display: block; }

  /* passo 3 */
  .agenda { background: var(--card); border: 1px solid var(--card-edge); border-radius: var(--r-md); padding: 2px 16px; }
  .ag { display: flex; align-items: center; gap: 14px; padding: 13px 0; font-size: 15px; min-height: 48px; }
  .ag + .ag { border-top: 1px solid var(--line); }
  .ag .h { width: 44px; flex: none; font: 500 16px var(--serif); color: var(--acc); }
  .ag .t { min-width: 0; overflow-wrap: anywhere; }
  .ag.none { color: var(--ink3); }
  .ag.add { width: 100%; border-top: 1px solid var(--line); color: var(--acc); font: 500 15px var(--sans); text-align: left; }
  .ag.cal { color: var(--ink2); }
  .ag.cal .h { color: var(--ink3); }
  .tag { margin-left: auto; display: inline-flex; align-items: center; gap: 4px; font-size: 11px; color: var(--ink3); flex: none; }
  .tag svg { width: 12px; height: 12px; }
  .wkc { background: var(--card); border: 1px solid var(--card-edge); border-radius: var(--r-md); padding: 2px 16px; margin-top: 12px; }
  .wkr { display: flex; align-items: center; gap: 12px; min-height: 56px; font-size: 15px; }
  .wkr .em { font-size: 20px; width: 28px; text-align: center; flex: none; }
  .wkr .tx { min-width: 0; }
  a.tx { min-height: 44px; display: flex; flex-direction: column; justify-content: center; }
  a.tx .sub { display: inline; }
  .wkr .tx small { display: block; font-size: 12px; color: var(--ink3); margin-top: 1px; }
  .wkr .sub { color: var(--ink2); }
  .wkr.moved { color: var(--ink2); }
  .mvp { padding: 2px 0 14px; }
  .mvp .hint { margin: 0 0 8px; font-size: 13px; }
  .mvchips { display: flex; flex-wrap: wrap; gap: 8px; }
  .mvc { background: var(--paper); color: var(--ink); min-height: 48px; min-width: 64px; padding: 6px 12px; border-radius: 14px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; font: 500 14px var(--sans); transition: background .2s; }
  .mvc small { font-size: 11px; color: var(--ink3); font-weight: 400; }
  .mvc:active { background: var(--acc-soft); }

  /* piè: Indietro / Avanti fissi sopra la barra in basso */
  .foot {
    position: fixed; left: 0; right: 0; bottom: calc(var(--tabbar-gap) + var(--tabbar-h)); z-index: 35;
    display: flex; justify-content: space-between; align-items: center;
    padding: 22px calc(20px + var(--safe-right)) 14px calc(20px + var(--safe-left));
    background: linear-gradient(to bottom, transparent, var(--paper) 55%); pointer-events: none;
  }
  .foot button { pointer-events: auto; }
  .ghost { color: var(--ink2); font: 500 15px var(--sans); height: 48px; padding: 0 14px; border-radius: 999px; }
  .ghost.hid { visibility: hidden; }
  .next { background: var(--ink); color: var(--paper); font: 600 15px var(--sans); height: 48px; padding: 0 26px; border-radius: 999px; margin-left: auto; transition: transform .15s; }
  .next:active { transform: scale(.97); }

  /* riepilogo */
  .sum-h { display: flex; align-items: center; gap: 12px; margin: 22px 0 14px; }
  .sum-h .ok { width: 34px; height: 34px; border-radius: 50%; background: var(--acc); color: var(--paper); display: grid; place-items: center; font-size: 17px; flex: none; }
  .sum-h h3 { font-size: 26px; }
  .card { background: var(--card); border: 1px solid var(--card-edge); border-radius: var(--r-md); padding: 4px 16px 14px; margin-bottom: 12px; }
  .card-h { display: flex; align-items: center; min-height: 44px; }
  .card-h b { font: 500 17px var(--serif); }
  .card-h .lnk { margin-right: -4px; }
  .srow { display: flex; align-items: center; gap: 12px; padding: 5px 0; font-size: 15px; }
  .srow span { min-width: 0; overflow-wrap: anywhere; }
  .srow .num { width: 26px; height: 26px; font-size: 14px; background: var(--paper); }
  .srow .num.dn { background: var(--acc-soft); color: var(--acc); }
  .mute { color: var(--ink3); font-size: 15px; }
  .line { font-size: 15px; line-height: 1.5; overflow-wrap: anywhere; }
  .line .h { font: 500 15px var(--serif); color: var(--acc); margin-right: 4px; }
  .line .sep { color: var(--ink3); margin: 0 6px; }
  .line .cl { color: var(--ink2); }
  .line .cl .h { color: var(--ink3); }
  .line.wkl { margin-top: 6px; color: var(--ink2); }
  .card .xlabel { margin: 8px 0 2px; }
  .srow.extra { color: var(--ink2); }
  .srow.extra .num { width: 22px; height: 22px; margin: 0 2px; font-size: 12px; color: var(--ink3); }
  .go { display: block; width: 100%; background: var(--ink); color: var(--paper); font: 600 16px var(--sans); height: 52px; border-radius: 999px; margin-top: 20px; transition: transform .15s; }
  .go:active { transform: scale(.98); }
</style>
