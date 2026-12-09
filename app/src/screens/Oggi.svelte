<script>
  // Oggi (home), spike/home.html variante A4: fascia alba con data + saluto e le etichette, poi le tre cose,
  // le abitudini e l'agenda degli impegni. Dati veri del giorno selezionato (lib/data.js + lib/oggi-data.js);
  // si ridisegna da sola quando cambia dataVersion (azioni locali e sync remoto).
  // Focus: tocco su "% fatto" (se la modalità è disponibile, Impostazioni → Oggi) → lib/theme.js setFocus: palette scura,
  // cornice d'accento e data piena in tutta l'app finché non lo spegni; qui in più tendina dall'alto e voci fatte nascoste.
  import { onDestroy, flushSync } from 'svelte';
  import { t, fmtDate } from '../i18n/index.js';
  import { reducedMotion } from '../lib/focus.js';
  import { focus as focusStore, focusAvailable, setFocus } from '../lib/theme.js';
  import {
    dataVersion, selectedDate, todayStr, offsetDate, setSelectedDate,
    toggleHabit, toggleHabitSkip, toggleTask, toggleImpegno,
  } from '../lib/data.js';
  import { oggiView, relDay } from '../lib/oggi-data.js';
  import { seraView, cardVisible } from '../lib/sera-data.js';
  import EveningCard from './oggi/EveningCard.svelte';
  import CheckinCard from './oggi/CheckinCard.svelte';
  import { checkinVisible } from '../lib/feedback-data.js';
  import DawnBand from '../components/shell/DawnBand.svelte';
  import PageSheet from '../components/shell/PageSheet.svelte';
  import Pills from './oggi/Pills.svelte';
  import Tasks from './oggi/Tasks.svelte';
  import Habits from './oggi/Habits.svelte';
  import Agenda from './oggi/Agenda.svelte';
  import { exitAway } from './oggi/hold.js';
  import { fromEdge } from '../lib/screen-swipe.js';

  let now = $state(new Date());
  let liveNow = $state(Date.now());
  const focus = $derived($focusStore);
  const root = document.documentElement;

  const today = $derived((now, todayStr()));
  const view = $derived(($dataVersion, oggiView($selectedDate, today, now)));
  const isLive = $derived(view.workout?.st === 'live');
  // recap della sera: card in cima dall'ora "sera" (come Pianifica), solo su oggi e fuori dal Focus
  const sera = $derived(($dataVersion, $selectedDate === today ? seraView(today, today, now) : null));
  const showSera = $derived(cardVisible(sera, { today, hour: now.getHours(), focus }));
  // check-in della settimana (feedback dei tester): la domenica, su oggi, finché non è inviato o saltato
  let checkinTick = $state(0);
  const showCheckin = $derived((checkinTick, $selectedDate === today && checkinVisible({ today, focus })));

  // orologio: ogni secondo con l'allenamento in corso (cronometro), altrimenti ogni 30 s (saluto, "tra N min", impegni passati)
  $effect(() => {
    liveNow = Date.now();
    const id = setInterval(() => { now = new Date(); liveNow = now.getTime(); }, isLive ? 1000 : 30000);
    return () => clearInterval(id);
  });

  const dateLabel = $derived(fmtDate($selectedDate, 'long'));
  const rel = $derived(relDay($selectedDate, today, now.getHours() * 60 + now.getMinutes()));
  const title = $derived(focus ? t('oggi.focusTitle') : t(rel.key, { count: rel.count }));
  // icona disegnata dopo il saluto (solo sul giorno di oggi, non in Focus)
  const titleIcon = $derived(focus ? '' : rel.icon || '');
  const capsule = $derived(focus ? t('oggi.focusCapsule', { date: dateLabel }) : dateLabel);

  // niente da fare in Focus: un messaggio calmo al posto delle sezioni vuote
  const allDone = $derived(focus && view.tasks.length > 0
    && !view.tasks.some(x => !x.fatto)
    && !view.habits.some(h => !h.fatto && !h.saltato)
    && !view.agenda.some(r => !(r.kind === 'ric' && r.fatto)));

  // ── Focus ──
  function toggleFocus() {
    if (!$focusAvailable) return;
    const next = !focus;
    const flip = () => { setFocus(next); flushSync(); };
    if (document.startViewTransition && !reducedMotion()) {
      root.classList.add('oggi-vt');
      const vt = document.startViewTransition(flip);
      vt.finished.finally(() => root.classList.remove('oggi-vt'));
    } else flip();
  }

  // ── Spunte (tenendo premuto) ──
  async function onmark(node, kind, item) {
    const ds = $selectedDate;
    if (kind === 'habit' && item.saltato) return;
    const willDone = !item.fatto;
    // in Focus una voce appena fatta esce di lato prima di sparire
    if (focus && willDone) await exitAway(kind === 'habit' ? node.closest('.hab') || node : node, kind !== 'habit');
    if (kind === 'task') toggleTask(ds, item.i, willDone);
    else if (kind === 'habit') toggleHabit(ds, item.id, willDone);
    else toggleImpegno(ds, item.id, willDone);
  }
  const onskip = h => toggleHabitSkip($selectedDate, h.id);

  // ── Swipe orizzontale sulla fascia = giorno prima/dopo ──
  let band = $state();
  let sw = null;
  function swDown(e) {
    if (sw || (e.pointerType === 'mouse' && e.button !== 0) || e.target.closest('a, button') || fromEdge(e)) return;
    const inner = band.querySelector('.skyin');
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
        setSelectedDate(offsetDate($selectedDate, dir));
        inner.style.transition = 'none'; inner.style.transform = ''; inner.style.opacity = '1';
        return;
      }
      inner.style.transition = 'transform .16s ease-in, opacity .16s';
      inner.style.transform = `translateX(${out}px)`; inner.style.opacity = '0';
      setTimeout(() => {
        setSelectedDate(offsetDate($selectedDate, dir));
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
</script>

<!-- la fascia si trascina in orizzontale: il resto della pagina continua a scorrere in verticale -->
<div class="band" data-hswipe bind:this={band} onpointerdown={swDown} role="presentation">
  <DawnBand kicker={dateLabel} {title} {titleIcon} {capsule}>
    <Pills {view} {focus} {liveNow} onfocus={$focusAvailable ? toggleFocus : null} />
  </DawnBand>
</div>
<PageSheet>
  <p id="oggi-hold-hint" class="sr-only">{t('oggi.holdHint')}. {t('oggi.swipeHint')}</p>
  {#if showCheckin}<CheckinCard {today} ondone={() => checkinTick++} />{/if}
  {#if showSera}<EveningCard view={sera} />{/if}
  <Tasks {view} {focus} {onmark} />
  <Habits {view} {focus} {onmark} {onskip} />
  <Agenda {view} {focus} {onmark} />
  {#if allDone}
    <p class="alldone">{t('oggi.focusAllDone')}</p>
  {/if}
</PageSheet>

<style>
  .band { touch-action: pan-y; cursor: grab; }
  .band :global(.sky) { touch-action: pan-y; user-select: none; -webkit-user-select: none; }
  .band :global(.skyin) { will-change: transform; }
  /* fascia di Oggi più bassa sotto le pillole (il default di DawnBand è 36px + raggio) */
  .band :global(.sky.sky) { padding-bottom: calc(16px + var(--r-lg)); }
  .alldone { margin-top: 48px; text-align: center; font: 400 19px var(--serif); color: var(--ink2); }

  /* tendina del Focus: lo schermo nuovo si scopre dall'alto in 0,4 s */
  :global(html.oggi-vt::view-transition-old(root)) { animation: none; mix-blend-mode: normal; }
  :global(html.oggi-vt::view-transition-new(root)) {
    mix-blend-mode: normal;
    animation: oggi-wipe .4s cubic-bezier(.45, .05, .25, 1) both;
    -webkit-mask-image: linear-gradient(#000 0 40%, transparent 60% 100%); mask-image: linear-gradient(#000 0 40%, transparent 60% 100%);
    -webkit-mask-size: 100% 250%; mask-size: 100% 250%; -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat;
  }
  @keyframes -global-oggi-wipe {
    from { -webkit-mask-position: 0 100%; mask-position: 0 100%; }
    to { -webkit-mask-position: 0 0; mask-position: 0 0; }
  }
</style>
