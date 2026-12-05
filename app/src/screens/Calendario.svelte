<script>
  // Calendario (spike/calendario.html, variante C3): fascia alba con la settimana a chip, trascinandola giù si apre il mese;
  // sotto, la timeline del giorno. Il giorno è $selectedDate (condiviso con Oggi). Gesti: verticale sulla fascia = mese,
  // orizzontale = settimana/mese; orizzontale sulla timeline = giorno prima/dopo. Ricorrenti e allenamento attenuati.
  import { onMount, tick, untrack } from 'svelte';
  import { t, fmtDate } from '../i18n/index.js';
  import { reducedMotion } from '../lib/focus.js';
  import { href } from '../lib/router.js';
  import { toast } from '../lib/toast.js';
  import { dataVersion, selectedDate, setSelectedDate, offsetDate, todayStr } from '../lib/data.js';
  import { weekOf, monthGrid, firstOfMonth, addMonths, hasEvents, dayItems, layoutItems, hhmm } from '../lib/calendario-data.js';
  import Icon from '../components/Icon.svelte';
  import VistaSwitch from '../components/shell/VistaSwitch.svelte';

  // switcher = dentro Pianifica (PianificaHome): switch "Rito · Calendario" sotto il titolo
  let { switcher = false } = $props();
  import EventoSheet from './calendario/EventoSheet.svelte';
  import { fromEdge } from '../lib/screen-swipe.js';

  const HH = 56, PAD = 12;          // px per ora, margine in alto della griglia
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

  // ── stato ──
  let today = $state(todayStr());
  let nowMin = $state(minutesNow());
  let viewM = $state(firstOfMonth($selectedDate)); // primo giorno del mese mostrato nella griglia
  let prog = $state(0);        // 0 = settimana, 1 = mese
  let drag = $state(false);
  let expanded = $state(false);
  let Hc = $state(66), Hm = $state(286);
  let editorOpen = $state(false);
  let draft = $state(blankDraft(todayStr(), 9 * 60));

  let weekEl, mview, mgridEl, tl, cv;
  let wkBusy = false, mBusy = false, dBusy = false, swUntil = 0;

  function minutesNow() { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); }

  // ── dati del giorno ──
  const sel = $derived($selectedDate);
  const week = $derived(weekOf(sel));
  const grid = $derived(monthGrid(viewM));
  const dots = $derived(($dataVersion, new Set([...week, ...grid].filter(hasEvents))));
  const items = $derived(($dataVersion, dayItems(sel)));
  const startHour = $derived(Math.min(7, items.timed.length ? Math.floor(Math.min(...items.timed.map(i => i.s)) / 60) : 7));
  const H0 = $derived(startHour * 60);
  const laid = $derived(layoutItems(items.timed.map(i => ({ ...i }))));
  const hours = $derived(Array.from({ length: 24 - startHour }, (_, i) => startHour + i));
  const canvasH = $derived(PAD + (24 - startHour) * HH + 12);
  const isToday = $derived(sel === today);
  // tendina (spike/barra-flow/tendina.html): tirando giù la fascia le ore svaniscono e gli impegni si compattano in
  // una lista in cima alla parte visibile della timeline (0 = agenda, 1 = lista), tutto legato al dito
  let tlScroll = $state(0);
  const lerp = (a, b, p) => a + (b - a) * p;
  const order = $derived(new Map([...laid].sort((a, b) => a.s - b.s || a.e - b.e).map((it, k) => [it.id, k])));
  const fadeHours = $derived(1 - Math.min(1, prog * 1.6));
  const listHead = $derived(t('calendario.listHead', { day: cap(fmtDate(sel, { weekday: 'long', day: 'numeric' })), count: laid.length }));
  const dayNames = $derived(week.map(ds => fmtDate(ds, { weekday: 'narrow' })));

  const titleText = $derived(expanded ? cap(fmtDate(viewM, { month: 'long', year: 'numeric' })) : cap(fmtDate(sel, { weekday: 'long', day: 'numeric' })));
  const labelText = $derived(expanded ? t('calendario.pickDay') : fmtDate(sel, { month: 'long', year: 'numeric' }));

  const dayLabel = (ds, withMonth) => fmtDate(ds, withMonth ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'long', day: 'numeric' })
    + (dots.has(ds) ? ', ' + t('calendario.withEvents') : '');
  const timeLabel = it => `${hhmm(it.s)}–${hhmm(it.e)}`;
  const tagOf = it => (it.k === 'rec' ? t('calendario.tagRecurring') : it.k === 'wk' ? t('calendario.tagWorkout') : it.tipo === 'scadenza' ? t('calendario.tagDeadline') : '');

  // ── selezione ──
  function select(ds) {
    viewM = firstOfMonth(ds);
    setSelectedDate(ds);
  }

  // ── fascia: settimana <-> mese ──
  function setProg(p, dragging) {
    prog = p; drag = !!dragging;
    const ex = p > .5;
    if (ex !== expanded) {
      expanded = ex;
      if (ex) viewM = firstOfMonth(sel);
    }
  }
  const setExpanded = ex => { if (ex && !expanded) viewM = firstOfMonth(sel); setProg(ex ? 1 : 0, false); };

  function measure() {
    if (weekEl) Hc = weekEl.offsetHeight || 66;
    if (mview) Hm = mview.offsetHeight || 286;
  }

  // ── scorrimenti animati (come lo spike: esce, cambia, rientra) ──
  async function slide(el, dir, from, apply) {
    const w = el.parentElement.offsetWidth || el.offsetWidth, still = reducedMotion();
    try {
      if (!still) await el.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${-dir * w}px)` }], { duration: 160, easing: 'ease-in' }).finished;
      apply(); el.style.transform = '';
      await tick();
      if (!still) await el.animate([{ transform: `translateX(${dir * w}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' }).finished;
    } finally { el.style.transform = ''; }
  }
  async function changeWeek(dir, from = 0) { wkBusy = true; try { await slide(weekEl, dir, from, () => select(offsetDate(sel, 7 * dir))); } finally { wkBusy = false; } }
  async function changeMonth(dir, from = 0) {
    mBusy = true;
    try { await slide(mgridEl, dir, from, () => { viewM = addMonths(viewM, dir); }); } finally { mBusy = false; }
  }
  async function changeDay(dir, from = 0) { dBusy = true; try { await slide(cv, dir, from, () => select(offsetDate(sel, dir))); } finally { dBusy = false; } }
  function snapBack(el, dx) {
    if (!reducedMotion()) el.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
    el.style.transform = '';
  }

  // ── gesto sulla fascia: verticale = mese, orizzontale = settimana o mese ──
  let g = null;
  function skyDown(e) {
    if (wkBusy || mBusy || e.button > 0 || fromEdge(e)) return;
    g = { x: e.clientX, y: e.clientY, lock: null, dx: 0, p0: prog, s: [[performance.now(), e.clientY]],
      tgt: e.target.closest('.wkvp') ? 'w' : e.target.closest('.mg') ? 'm' : null };
  }
  function winMove(e) {
    if (g) {
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.lock && Math.hypot(dx, dy) > 6) { g.lock = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'; if (g.lock === 'x' && !g.tgt) g.lock = 'n'; }
      if (g.lock === 'x') { g.dx = dx; (g.tgt === 'w' ? weekEl : mgridEl).style.transform = `translateX(${dx}px)`; }
      else if (g.lock === 'y') { g.s.push([performance.now(), e.clientY]); if (g.s.length > 6) g.s.shift(); setProg(clamp(g.p0 + dy / (Hm - Hc)), true); }
    }
    if (t2) {
      const dx = e.clientX - t2.x, dy = e.clientY - t2.y;
      if (!t2.lock && Math.hypot(dx, dy) > 8) t2.lock = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (t2.lock === 'x') { t2.dx = dx; cv.style.transform = `translateX(${dx}px)`; }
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

  // ── swipe orizzontale sulla timeline = giorno prima/dopo ──
  let t2 = null;
  function tlDown(e) { if (!dBusy && e.button <= 0 && !fromEdge(e)) t2 = { x: e.clientX, y: e.clientY, lock: null, dx: 0 }; }
  function endT() {
    if (!t2) return;
    const s = t2; t2 = null;
    if (s.lock !== 'x') return;
    swUntil = performance.now() + 300;
    if (Math.abs(s.dx) > 60) { changeDay(s.dx < 0 ? 1 : -1, s.dx); return; }
    snapBack(cv, s.dx);
  }
  function winUp() { endG(); endT(); }

  // un tocco subito dopo uno swipe, o durante un'animazione, non vale
  function guard(e) {
    if (performance.now() < swUntil || wkBusy || mBusy || dBusy) { e.preventDefault(); e.stopPropagation(); }
  }

  // ── editor ──
  function blankDraft(ds, min) {
    return { id: '', ds, data: ds, titolo: '', tipo: 'impegno', tuttoIlGiorno: false, ora: hhmm(min), durata: 60, completato: false };
  }
  function openNew(min) {
    draft = blankDraft(sel, min);
    editorOpen = true;
  }
  function openEdit(it) {
    const e = it.ev;
    draft = { id: e.id, ds: sel, data: sel, titolo: e.titolo, tipo: e.tipo, tuttoIlGiorno: !!e.tuttoIlGiorno || !e.ora, ora: e.ora || '09:00', durata: e.durata || 60, completato: !!e.completato };
    editorOpen = true;
  }
  function fabMin() {
    if (isToday) return clamp(Math.ceil(nowMin / 30) * 30, 0, 23 * 60 + 30);
    return 9 * 60;
  }
  function slotClick(e) {
    if (e.target.closest('.ev') || prog > 0) return;
    const r = cv.getBoundingClientRect();
    const m = clamp(Math.round((H0 + (e.clientY - r.top - PAD) / HH * 60) / 30) * 30, H0, 23 * 60 + 30);
    openNew(m);
  }
  function muted(it) { toast(t(it.k === 'wk' ? 'calendario.editInAllenamenti' : 'calendario.editInPianifica')); }
  function onSaved(ds) { if (ds !== sel) select(ds); }

  // ── scroll iniziale della timeline: ora corrente se oggi, altrimenti il primo evento ──
  function scrollRelevant() {
    if (!tl) return;
    const timed = items.timed;
    const ref = isToday ? nowMin : timed.length ? Math.min(...timed.map(i => i.s)) : 9 * 60;
    tl.scrollTop = Math.max(0, PAD + (ref - H0) / 60 * HH - 90);
  }
  $effect(() => {
    sel;
    untrack(() => tick().then(scrollRelevant));
  });

  onMount(() => {
    measure();
    const tick30 = setInterval(() => { today = todayStr(); nowMin = minutesNow(); }, 30000);
    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    document.fonts && document.fonts.ready.then(measure);
    return () => { clearInterval(tick30); window.removeEventListener('resize', onResize); };
  });
</script>

<svelte:window onpointermove={winMove} onpointerup={winUp} onpointercancel={winUp} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="cal" onclickcapture={guard}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <header class="sky" data-hswipe onpointerdown={skyDown}>
    <a class="gear" href={href('impostazioni')} aria-label={t('nav.settings')}><Icon name="gear" size={22} /></a>
    <button class="mlabel" type="button" aria-expanded={expanded} onclick={() => setExpanded(!expanded)}>
      <span>{labelText}</span><svg class="chev" style:transform={`rotate(${prog * 180}deg)`} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
    </button>
    {#key titleText}<h1 class="hello">{titleText}</h1>{/key}
    {#if switcher}<VistaSwitch />{/if}

    <div class="bb" class:drag style:height={(Hc + (Hm - Hc) * prog) + 'px'}>
      <div class="wkvp" inert={expanded} style:opacity={clamp(1 - prog * 1.8)} style:pointer-events={expanded ? 'none' : ''}>
        <div class="week" bind:this={weekEl} role="group" aria-label={t('calendario.week')}>
          {#each week as ds, k (ds)}
            <button class="wd" class:today={ds === today} class:sel={ds === sel} type="button" aria-pressed={ds === sel} aria-label={dayLabel(ds)} onclick={() => select(ds)}>
              <span class="pl"><span class="l">{dayNames[k]}</span><span class="n">{Number(ds.slice(8))}</span></span>
              <span class="dot" class:on={dots.has(ds)}></span>
            </button>
          {/each}
        </div>
      </div>
      <div class="mview" bind:this={mview} inert={!expanded} style:opacity={clamp((prog - .25) / .75)} style:pointer-events={expanded ? '' : 'none'}>
        <div class="mh" aria-hidden="true">{#each dayNames as n}<span>{n}</span>{/each}</div>
        <div class="mg" bind:this={mgridEl}>
          {#each grid as ds (ds)}
            <button class="md" class:oth={ds.slice(0, 7) !== viewM.slice(0, 7)} class:today={ds === today} class:sel={ds === sel} type="button" aria-pressed={ds === sel}
              aria-label={dayLabel(ds, true)} onclick={() => { select(ds); setExpanded(false); }}>
              <span class="c">{Number(ds.slice(8))}</span><span class="dot" class:on={dots.has(ds)}></span>
            </button>
          {/each}
        </div>
      </div>
    </div>
    <button class="grab" type="button" aria-label={t('calendario.toggleMonth')} onclick={() => setExpanded(!expanded)}><i></i></button>
  </header>

  <div class="sheet">
    {#if items.allDay.length}
      <div class="ad">
        {#each items.allDay as it (it.id)}
          {#if it.k === 'ev'}
            <button class="adc" type="button" onclick={() => openEdit(it)}><b>{t('calendario.allDay')}</b>{it.titolo}</button>
          {:else}
            <button class="adc mu" type="button" onclick={() => muted(it)}>{it.titolo}<span class="tg">{tagOf(it)}</span></button>
          {/if}
        {/each}
      </div>
    {/if}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="tl" data-hswipe bind:this={tl} onpointerdown={tlDown} onscroll={() => { tlScroll = tl.scrollTop; }} role="region" aria-label={t('calendario.timeline')}>
      <!-- toccare uno spazio vuoto crea un evento: da tastiera c'è il pulsante + -->
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="cv" class:drag bind:this={cv} style:height={canvasH + 'px'} onclick={slotClick}>
        {#each hours as hr (hr)}
          <div class="hr" style:top={(PAD + (hr - startHour) * HH) + 'px'} style:opacity={fadeHours}><span>{hhmm(hr * 60)}</span></div>
        {/each}
        {#if prog > 0}<div class="lhead" style:top={(tlScroll + 12) + 'px'} style:opacity={Math.max(0, prog * 2 - 1)} aria-hidden="true">{listHead}</div>{/if}
        <div class="evs">
          {#each laid as it (it.id)}
            {@const top0 = PAD + (it.s - H0) / 60 * HH + 1}
            {@const hgt0 = Math.max(26, (it.e - it.s) / 60 * HH - 2)}
            {@const top = lerp(top0, tlScroll + 40 + (order.get(it.id) ?? 0) * 46, prog)}
            {@const hgt = lerp(hgt0, 40, prog)}
            {@const tag = tagOf(it)}
            <button class="ev" class:mu={it.k !== 'ev'} class:sh={hgt < 52} class:done={it.completato} type="button"
              style:top={top + 'px'} style:height={hgt + 'px'}
              style:left={`calc(${lerp(it.col / it.n * 100, 0, prog)}% + ${lerp(1, -54, prog)}px)`}
              style:width={`calc(${lerp(100 / it.n, 100, prog)}% + ${lerp(-3, 54, prog)}px)`}
              aria-label={`${it.titolo}, ${timeLabel(it)}${tag ? ', ' + tag : ''}`}
              onclick={() => (it.k === 'ev' ? openEdit(it) : muted(it))}>
              <span class="et">{it.titolo}</span><span class="etm">{timeLabel(it)}{#if tag}<span class="tg">{tag}</span>{/if}</span>
            </button>
          {/each}
        </div>
        {#if isToday && nowMin >= H0}
          <div class="now" style:opacity={fadeHours} style:top={(PAD + (nowMin - H0) / 60 * HH) + 'px'} aria-hidden="true"><i></i></div>
        {/if}
      </div>
    </div>
  </div>

  <button class="fab" type="button" aria-label={t('calendario.newEvent')} onclick={() => openNew(fabMin())}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
  </button>
</div>

<EventoSheet bind:open={editorOpen} bind:draft ondone={onSaved} />

<style>
  /* schermata a altezza fissa: fascia in alto, foglio con la timeline che scorre da sola (come lo spike) */
  .cal { height: 100vh; height: 100dvh; display: flex; flex-direction: column; background: var(--sky); color: var(--ink); overflow: hidden; line-height: normal; }

  .sky { flex: none; position: relative; touch-action: none; padding: calc(max(var(--safe-top), 12px) + 4px) calc(20px + var(--safe-right)) 0 calc(20px + var(--safe-left)); }
  .gear {
    position: absolute; top: calc(max(var(--safe-top), 12px) + 2px); right: calc(12px + var(--safe-right));
    width: 44px; height: 44px; display: grid; place-items: center; color: var(--on-sky); opacity: .8; z-index: 2;
  }
  .mlabel { color: var(--on-sky); font: 500 14px var(--sans); min-height: 44px; padding: 0 6px 0 0; margin: -12px 0 -14px; display: inline-flex; align-items: center; gap: 6px; }
  .chev { width: 14px; height: 14px; transition: transform .3s var(--ease-out); }
  .hello { font: 400 32px/1.1 var(--serif); letter-spacing: -.8px; margin-top: 2px; animation: ttl .22s ease-out; overflow-wrap: anywhere; }
  @keyframes ttl { from { opacity: .2; transform: translateY(3px); } }

  .bb { position: relative; margin: 12px -6px 0; overflow: hidden; transition: height .3s var(--ease-out); }
  .bb.drag, .bb.drag > * { transition: none !important; }
  .wkvp, .mview { position: absolute; left: 0; right: 0; top: 0; transition: opacity .25s; }
  .wkvp { overflow: hidden; }
  .week { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; }
  .wd { color: var(--ink); display: flex; flex-direction: column; align-items: center; gap: 2px; min-height: 44px; }
  .wd .pl { width: 100%; max-width: 44px; padding: 7px 0 6px; border-radius: 999px; display: flex; flex-direction: column; align-items: center; gap: 1px; transition: background .25s, color .25s; }
  .wd .l { font-size: 12px; font-weight: 600; color: var(--on-sky); transition: color .25s; }
  .wd .n { font: 500 18px/1.2 var(--serif); }
  .wd.today .n { color: var(--acc); }
  .wd.sel .pl { background: var(--ink); color: var(--paper); }
  .wd.sel .l, .wd.sel .n { color: var(--paper); }
  .dot { width: 6px; height: 6px; border-radius: 50%; margin-top: 2px; background: transparent; }
  .dot.on { background: var(--acc); }

  .mview { padding: 0 6px; }
  .mh { display: grid; grid-template-columns: repeat(7, 1fr); height: 22px; align-items: center; text-align: center; font-size: 12px; font-weight: 600; color: var(--on-sky); }
  .mg { display: grid; grid-template-columns: repeat(7, 1fr); grid-auto-rows: 44px; }
  .md { color: var(--ink); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; }
  .md .c { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; font: 500 18px var(--serif); transition: background .25s, color .25s; }
  .md.oth { opacity: .4; }
  .md.today .c { color: var(--acc); }
  .md.sel .c { background: var(--ink); color: var(--paper); }
  .md .dot { margin-top: -5px; }
  .md.sel .dot { background: transparent; }

  .grab { display: block; width: 100%; height: 30px; position: relative; }
  .grab::before { content: ''; position: absolute; left: 0; right: 0; top: -8px; bottom: -8px; }
  .grab i { position: absolute; left: 50%; top: 14px; width: 36px; height: 4px; margin-left: -18px; border-radius: 2px; background: var(--on-sky); opacity: .5; }

  .sheet { flex: 1; min-height: 0; background: var(--paper); border-radius: var(--r-lg) var(--r-lg) 0 0; display: flex; flex-direction: column; }
  .ad { flex: none; display: flex; flex-wrap: wrap; gap: 4px 8px; padding: 10px calc(20px + var(--safe-right)) 0 calc(20px + var(--safe-left)); }
  .adc {
    position: relative; background: var(--acc-soft); color: var(--ink); font: 500 14px var(--sans); height: 36px; padding: 0 14px;
    border-radius: 999px; display: inline-flex; align-items: center; gap: 6px; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .adc::after { content: ''; position: absolute; left: 0; right: 0; top: -4px; bottom: -4px; }
  .adc b { color: var(--acc); font-weight: 600; font-size: 12px; }
  .adc.mu { background: var(--tile); border: 1.5px dashed var(--ink3); color: var(--ink2); font-weight: 500; }

  .tl { flex: 1; min-height: 0; overflow-y: auto; touch-action: pan-y; scrollbar-width: none; overscroll-behavior: contain; }
  .tl::-webkit-scrollbar { display: none; }
  .cv { position: relative; margin: 0 calc(20px + var(--safe-right)) calc(var(--tabbar-gap) + var(--tabbar-h) + 100px) calc(20px + var(--safe-left)); }
  .hr { position: absolute; left: 0; right: 0; height: 0; pointer-events: none; transition: opacity .3s var(--ease-out); }
  .lhead { position: absolute; left: 0; right: 0; font: 500 12px var(--sans); color: var(--ink3); pointer-events: none; transition: opacity .3s var(--ease-out); }
  .ev { transition: top .3s var(--ease-out), height .3s var(--ease-out), left .3s var(--ease-out), width .3s var(--ease-out); }
  .cv.drag .ev, .cv.drag .hr, .cv.drag .lhead, .cv.drag .now { transition: none; }
  .hr span { position: absolute; left: 0; top: -9px; width: 44px; font: 400 12px/18px var(--serif); color: var(--ink3); font-variant-numeric: tabular-nums; }
  .hr::after { content: ''; position: absolute; left: 50px; right: 0; top: 0; border-top: 1px solid var(--line); }
  .evs { position: absolute; left: 54px; right: 0; top: 0; bottom: 0; pointer-events: none; }
  .ev {
    position: absolute; pointer-events: auto; text-align: left; background: var(--acc-soft); color: var(--ink); border-left: 3px solid var(--acc);
    border-radius: 12px; padding: 6px 8px 6px 9px; overflow: hidden; display: flex; flex-direction: column; gap: 1px; min-width: 0;
  }
  .ev .et { font-size: 14px; font-weight: 600; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ev .etm { font-size: 12px; color: var(--ink2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ev.sh { flex-direction: row; align-items: center; gap: 8px; padding-top: 0; padding-bottom: 0; }
  .ev.sh .et { flex: 0 1 auto; }
  .ev.done .et { text-decoration: line-through; opacity: .7; }
  .ev.mu { background: var(--tile); border: 1.5px dashed var(--ink3); color: var(--ink2); }
  .ev.mu .et { font-weight: 500; }
  .tg { font-size: 11px; color: var(--ink3); font-weight: 500; margin-left: 4px; }
  .now { position: absolute; left: 44px; right: 0; height: 0; border-top: 2px solid var(--acc); z-index: 2; pointer-events: none; }
  .now i { position: absolute; left: -4px; top: -6px; width: 10px; height: 10px; border-radius: 50%; background: var(--acc); }

  .fab {
    position: fixed; right: calc(20px + var(--safe-right)); bottom: calc(var(--tabbar-gap) + var(--tabbar-h) + 16px); width: 56px; height: 56px; border-radius: 50%;
    color: var(--acc); display: grid; place-items: center; z-index: 35;
    background: var(--bar-bg); -webkit-backdrop-filter: blur(22px) saturate(1.6); backdrop-filter: blur(22px) saturate(1.6);
    box-shadow: var(--bar-shadow), inset 0 0 0 1px var(--bar-edge); transition: transform .15s;
  }
  .fab:active { transform: scale(.94); }
  .fab svg { width: 26px; height: 26px; }
</style>
