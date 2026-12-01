import { todayStr, offsetDate, setSS, withTimeout } from './utils.js';
import {
  S, sb, SK, curUser, curScreen, lastMainScreen, selectedDate, isProgrammaticScroll, SETTINGS, DLG,
  setCurUser, setCurScreen, setLastMainScreen, setSelectedDateOnly, setIsProgrammaticScroll, setStateHooks,
  load, persist, setSelectedDate, toggleFocusMode, toggleSidebar, exportBackup
} from './state.js';
import {
  PENDING_LS, RETRY, dayInflight, eventiColumnOk, bumpSyncEpoch, setHabitsInflight, setSyncHooks,
  adoptRemoteDay, flushAllSync, noteSync, restorePendingQueue, retryPendingSync, loadWindowForDate,
  sbLoadAllDaysInBackground, sbLoadDaysRange, sbLoadFeedTopics, sbLoadHabits
} from './sync.js';
import { setAuthHooks, switchTab, doLogin, doSignup, doLogout, doResetPwd } from './auth.js';
import { renderPlan, openModal, closeModal, overlayClick, openImpegniModal } from './plan.js';
import { renderOggi, renderHOggiList, updateOggiStats } from './oggi.js';
import { CAL, ensureEventi, renderCalendario, renderCalStrip, renderCalDay, calShiftWeek, calGoToday, openEventoModal } from './calendario.js';
import { FEED, FEED_TOPICS_LS, setDiscoverHooks, normalizeTopic } from './discover-state.js';
import { feedSourceClick, voteFeedCard, feedVoteAction, toggleFollowFeedStory, unfollowFeedStory } from './discover-cloud.js';
import { toggleArticleSpeech, stopArticleSpeech } from './discover-tts.js';
import {
  setArticleHooks, articleToolsInner, closeFeedSheet, expandArticle, feedSheetOverlayClick, openFeedChat, openFeedSheet, sendFeedChat, switchFeedSheet
} from './discover-article.js';
import { renderDiscover, generateFeed, loadMoreFeed, regenerateFeed, setFeedTopic, shareFeedCard, toggleFeedSaved } from './discover.js';
import {
  renderFeedTopicsSheet, addFeedTopic, removeFeedTopic, editFeedTopic, cancelFeedTopicEdit, saveFeedTopicEdit, createFeedTopicFromPhrase
} from './discover-topics.js';
import {
  renderFeedSettings, renderTtsSettings, clearFeedCache, clearFeedPrefs, clearFeedSeen, fetchGeminiModels, removeFeedKey, saveFeedKey, toggleFeedKeyVis,
  setFeedModel, setFeedModelFromInput, setFeedArea, saveFeedProfile, regenFeedProfile, removeFeedPref,
  setFeedTtsVoice, testFeedTtsVoice, refreshTtsVoices, setFeedTtsEngine, setFeedTtsCloudVoice, testFeedTtsCloud, refreshTtsCloudVoices
} from './discover-settings.js';
import { applyTheme, setTheme, setAccent } from './theme.js';
import { openSettings, closeSettings, settingsOverlayClick, settingsGo, settingsOpenPage, settingsBack, renderSettingsSync, settingsSyncNow } from './settings.js';
import {
  setLauncherHooks, initLauncher, screenById, isMainScreen, mainScreenIds, renderSecondary, showSecondaryScreen,
  isLauncherOpen, closeLauncher
} from './launcher.js';
import { WK, setWkSyncHooks, wkInitUser, wkLoadAll, wkFlushAll, wkPctFor, wkTodayActive } from './allenamenti-sync.js';
import {
  setAllenamentiHooks, initAllenamenti, renderAllenamenti, wkOnRemote, wkOnStatus, wkScreenChanged, wkOnLogout, wkResetUI,
  wkSetDefaultRest, wkToggleSound, wkToggleWakeDefault, wkSyncNow, wkOpenSegment, wkOpenDate
} from './allenamenti.js';
import { COACH, setCoachHooks, initCoach, coachInitUser, coachOnLogout, renderCoach } from './coach.js';

// ── HOOK (dipendenze verso l'alto) ─────────────────────────
// state.js, sync.js, auth.js, discover-state.js, discover-article.js e launcher.js chiamano funzioni di moduli che
// non possono importare (ciclo). Le registriamo qui, prima di qualunque bootstrap: i moduli sono già tutti valutati.
setStateHooks({ ensureEventi, loadWindowForDate, renderPlan, renderOggi, renderDiscover, renderHOggiList, workoutPct: wkPctFor });
setSyncHooks({ FEED, FEED_TOPICS_LS, ensureEventi, normalizeTopic, renderCalDay, renderCalStrip, renderCalendario, renderDiscover, renderHOggiList, renderOggi, renderPlan, renderSecondary, renderSettingsSync, updateOggiStats });
// onLogout: moduli con dati propri (Allenamenti: timer, Wake Lock, cache dayflow_wk_*; Coach: chat in memoria + dayflow_coach_msgs)
function onLogout(o) { wkOnLogout(o); coachOnLogout(o); }
setAuthHooks({ initApp, closeAppDialog, onLogout });
setDiscoverHooks({ renderFeedSettings, renderTtsSettings, articleToolsInner });
setArticleHooks({ openSettings, renderFeedTopicsSheet });
// Schermate secondarie: render registrati per id, fn(reason) con reason 'show' | 'remote' (vedi launcher.js).
setLauncherHooks({ goScreen, secondaryRenders: { allenamenti: renderAllenamenti, coach: renderCoach } });
// Coach: conferme, Impostazioni → Allenamenti (note), "📋 Proposta scheda" → Allenamenti sul segmento Schede
setCoachHooks({
  openAppDialog, openSettings,
  openWorkoutSchede: () => { wkOpenSegment('schede'); goScreen('allenamenti'); },
  openWorkoutDate: ds => { wkOpenDate(ds); goScreen('allenamenti'); }
});
// Allenamenti: conferme col dialog dell'app; dopo un caricamento remoto ridisegno non distruttivo + apertura automatica
setAllenamentiHooks({ openAppDialog });
setWkSyncHooks({
  onRemote: kinds => { wkOnRemote(kinds); if (kinds.includes('sessions')) autoOpenWorkout(); },
  onStatus: wkOnStatus,
  onUserReset: wkResetUI // wkInitUser con un altro utente ancora in memoria: schermata, bozze e recupero a zero
});

// Apertura automatica di Allenamenti: all'avvio se la sessione di oggi in cache è in corso; di nuovo quando
// arrivano le sessioni dal cloud, ma solo se l'utente non ha ancora cambiato schermata (entro 20 s dall'avvio).
let autoOpenUntil = 0;
function autoOpenWorkout() {
  if (Date.now() > autoOpenUntil || curScreen !== 'oggi' || SETTINGS.open || DLG.open) return;
  if (wkTodayActive()) goScreen('allenamenti');
}

// Tema: gli attributi su <html> li mette già lo script inline in <head>; qui allinea <meta name="theme-color">
applyTheme();

async function initApp(user) {
  if (curUser && curUser.id === user.id) return;
  setCurUser(user);
  load();
  // Coda di sync della sessione precedente: ripristinata PRIMA di qualunque load remoto
  // (renderOggi/sbLoadHabits/finestra iniziale), così adoptRemoteDay e sbLoadHabits la rispettano.
  restorePendingQueue();
  wkInitUser(user.id); // cache allenamenti dell'utente: subito disponibili per apertura automatica e %
  coachInitUser(user.id); // cronologia del Coach dalla cache dell'utente
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('shell').style.display = 'flex';
  if (window.innerWidth >= 768) {
    const saved = localStorage.getItem('sidebarExpanded');
    if (saved === 'true') document.getElementById('nav').classList.add('expanded');
  }
  const autoWk = wkTodayActive();
  if (autoWk) {
    // Allenamenti si apre sopra il carosello, che deve stare su Oggi (lastMainScreen) e non sulla pagina 0
    // (Pianifica): scroll istantaneo senza render, Oggi si disegna quando ci si torna.
    setLastMainScreen('oggi');
    scrollCarousel('oggi', 'instant');
  }
  goScreen(autoWk ? 'allenamenti' : 'oggi', true, false);
  autoOpenUntil = autoWk ? 0 : Date.now() + 20000;
  setSS('sd-oggi', 'st-oggi-sync', 'syncing', 'sincronizzazione...');
  await withTimeout(sbLoadHabits(), 8000);
  
  // Carica solo la finestra temporale iniziale di 9 giorni [selectedDate-4, selectedDate+4]
  const startD = offsetDate(selectedDate, -4);
  const endD = offsetDate(selectedDate, 4);
  const windowDays = await withTimeout(sbLoadDaysRange(startD, endD), 8000);
  if (windowDays) {
    for (const [ds, remote] of Object.entries(windowDays)) adoptRemoteDay(ds, remote);
    persist();
  }
  if (isMainScreen(curScreen)) renderMainScreen(curScreen);
  else renderSecondary(curScreen, 'remote'); // secondaria aperta nel frattempo: render non distruttivo

  setSS('sd-oggi', 'st-oggi-sync', windowDays ? 'ok' : 'err', windowDays ? 'sincronizzato' : 'locale — nessuna rete');
  noteSync(windowDays ? 'ok' : 'err', windowDays ? undefined : 'dati locali — nessuna rete');

  // Upload della coda ripristinata (non bloccante; i giorni ripristinati vengono prima riconciliati col remoto)
  retryPendingSync(true);
  // Carica il resto dei dati storici in background per Streak e Calendario
  sbLoadAllDaysInBackground();
  // Argomenti Discover dal profilo (non bloccante, fallback localStorage)
  sbLoadFeedTopics();
  // Allenamenti (non bloccante: l'apertura usa già la cache di wkInitUser): prima l'upload di quello che era
  // in sospeso, poi schede/sessioni/cardio dal cloud, così la SELECT non parte prima dell'upload
  wkFlushAll(15000).then(() => wkLoadAll(true));
}

// ── AUTH LISTENER ─────────────────────────────────────────
sb.auth.onAuthStateChange(async (event, session) => {
  if (session && session.user) {
    if (!curUser || curUser.id !== session.user.id) {
      await initApp(session.user);
    }
  } else if (event === 'SIGNED_OUT') {
    setCurUser(null);
    // Uscita non passata da doLogout (sessione scaduta/revocata, altra scheda): via schermata, bozze, recupero e
    // dati allenamenti dalla memoria; le cache dayflow_wk_* restano (legate all'uid, come i giorni in dayflow_v3).
    // Dopo doLogout WK.uid è già null: niente da fare.
    if (WK.uid !== null) wkOnLogout({ keepCache: true });
    if (COACH.uid !== null) coachOnLogout({ keepCache: true });
    closeLauncher(false, true);
    document.getElementById('shell').style.display = 'none';
    document.getElementById('auth-screen').classList.remove('hidden');
  }
});

// Controlla sessione esistente al caricamento (evita login ogni volta)
(async () => {
  load();
  try {
    const { data: { session }, error } = await sb.auth.getSession();
    if (error) {
      // Sessione corrotta: pulisci e mostra login
      bumpSyncEpoch(); dayInflight.clear(); setHabitsInflight(null); RETRY.running = false;
      onLogout();
      await sb.auth.signOut();
      localStorage.removeItem(SK);
      localStorage.removeItem(PENDING_LS);
      return;
    }
    if (session && session.user) {
      await initApp(session.user);
    }
  } catch (e) {
    console.error('getSession error', e);
  } finally {
    // Sessione controllata: initApp ha già nascosto il login, altrimenti il modulo torna visibile
    document.documentElement.classList.remove('has-session');
  }
})();

// ── NAVIGATION ────────────────────────────────────────────
// Tab principali (registro in launcher.js, main: true) = pagine del carosello #screen-area.
// Schermate secondarie (main: false) = sopra il carosello, che resta fermo su lastMainScreen; nessuna tab
// della bottom nav evidenziata (su desktop sì la voce della sidebar), puntino sulla maniglia.
function renderMainScreen(name) {
  if (name === 'plan') renderPlan();
  else if (name === 'oggi') renderOggi();
  else if (name === 'recap') renderDiscover();
  else if (name === 'calendario') renderCalendario();
}
function markActiveScreen(name) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === 'screen-' + name));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.id === 'nav-' + name));
}
// Porta il carosello #screen-area sulla tab name, senza render. behavior: 'smooth' | 'instant'
function scrollCarousel(name, behavior) {
  const screenArea = document.getElementById('screen-area');
  const index = mainScreenIds().indexOf(name);
  if (!screenArea || index === -1) return;
  const doScroll = () => {
    const width = screenArea.clientWidth;
    if (width > 0) {
      const targetLeft = index * width;
      if (Math.abs(screenArea.scrollLeft - targetLeft) > 5) {
        setIsProgrammaticScroll(true);
        screenArea.scrollTo({
          left: targetLeft,
          behavior
        });
        setTimeout(() => { setIsProgrammaticScroll(false); }, behavior === 'smooth' ? 350 : 50);
      }
    } else {
      requestAnimationFrame(doScroll);
    }
  };
  doScroll();
}
function goScreen(name, keepDate = true, smooth = true) {
  if (!screenById(name)) return;
  const fromSecondary = !isMainScreen(curScreen);
  autoOpenUntil = 0; // l'utente (o l'avvio) ha scelto una schermata: niente più apertura automatica

  setCurScreen(name);
  if (!keepDate) setSelectedDateOnly(todayStr());

  if (!isMainScreen(name)) {
    showSecondaryScreen(name);
    markActiveScreen(name);
    renderSecondary(name, 'show');
    wkScreenChanged();
    return;
  }

  setLastMainScreen(name);
  showSecondaryScreen(null);
  wkScreenChanged(); // Allenamenti lasciata: Wake Lock rilasciato, ticker solo se serve
  // da una secondaria il carosello era coperto: niente scorrimento animato sotto
  scrollCarousel(name, smooth && !fromSecondary ? 'smooth' : 'instant');
  markActiveScreen(name);
  renderMainScreen(name);
}

// ── DIALOG DI CONFERMA ────────────────────────────────────
// openAppDialog() → Promise<boolean>. Con keepOpen il dialog resta aperto dopo "OK"
// (il chiamante mostra lo stato busy e poi chiama closeAppDialog()).
function openAppDialog({ title, msg, warn = '', okLabel = 'OK', cancelLabel = 'Annulla', keepOpen = false }) {
  if (DLG.open) closeAppDialog(false);
  document.getElementById('app-dlg-title').textContent = title || '';
  document.getElementById('app-dlg-msg').textContent = msg || '';
  const w = document.getElementById('app-dlg-warn'); w.textContent = warn; w.hidden = !warn;
  const ok = document.getElementById('app-dlg-ok'), cancel = document.getElementById('app-dlg-cancel');
  ok.textContent = okLabel; cancel.textContent = cancelLabel;
  ok.disabled = false; cancel.disabled = false;
  DLG.trigger = document.activeElement; DLG.open = true; DLG.busy = false; DLG.keepOpen = keepOpen;
  document.getElementById('app-dlg').classList.add('open');
  cancel.focus({ preventScroll: true }); // azione sicura come default
  return new Promise(res => { DLG.resolve = res; });
}
function confirmAppDialog() {
  if (!DLG.open || DLG.busy) return;
  const res = DLG.resolve; DLG.resolve = null;
  if (!DLG.keepOpen) closeAppDialog();
  if (res) res(true);
}
function closeAppDialog(result = false) {
  if (!DLG.open) return;
  DLG.open = false; DLG.busy = false;
  document.getElementById('app-dlg').classList.remove('open');
  const res = DLG.resolve; DLG.resolve = null;
  if (res) res(result);
  const t = DLG.trigger; DLG.trigger = null;
  if (t && typeof t.focus === 'function' && document.contains(t)) t.focus({ preventScroll: true });
}
function setAppDialogBusy(label) {
  DLG.busy = true;
  const ok = document.getElementById('app-dlg-ok'), cancel = document.getElementById('app-dlg-cancel');
  ok.textContent = label; ok.disabled = true; cancel.disabled = true;
}
function appDialogOverlayClick(e) { if (e.target === document.getElementById('app-dlg') && !DLG.busy) closeAppDialog(false); }

// ── LOGOUT SICURO ─────────────────────────────────────────
// Conferma → flush di tutte le sync in coda → signOut. Se il flush fallisce non si esce in silenzio.
async function requestLogout() {
  if (DLG.open) return;
  const localEv = eventiColumnOk === false && Object.values(S.days).some(d => d && Array.isArray(d.eventi) && d.eventi.length);
  const evWarn = localEv ? 'Gli eventi del calendario sono salvati solo su questo dispositivo e verranno cancellati uscendo.' : '';
  const go = await openAppDialog({
    title: 'Uscire da DayFlow?',
    msg: 'Le modifiche in sospeso vengono sincronizzate, poi i dati di questo dispositivo vengono rimossi. Potrai ritrovarli accedendo di nuovo.',
    warn: evWarn, okLabel: 'Esci', keepOpen: true
  });
  if (!go) return;
  setAppDialogBusy('Sincronizzazione…');
  // giorni/profilo + allenamenti (tabelle proprie): entrambi devono essere a posto
  const [flushedDays, flushedWk] = await Promise.all([flushAllSync(), wkFlushAll(10000)]);
  const flushed = flushedDays && flushedWk;
  if (!DLG.open) return; // chiuso nel frattempo (logout da altra via)
  if (!flushed) {
    noteSync('err');
    closeAppDialog(false);
    const force = await openAppDialog({
      title: 'Modifiche non sincronizzate',
      msg: 'Alcune modifiche non sono ancora sincronizzate. Uscendo le perderai.',
      warn: evWarn, okLabel: 'Esci comunque'
    });
    if (!force) return;
  }
  await doLogout();
}

// Tastiera: Esc chiude dialog / impostazioni; Tab resta dentro il pannello modale aperto
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (DLG.open) { if (!DLG.busy) { e.preventDefault(); closeAppDialog(false); } return; }
    // Impostazioni: da una sotto-pagina Esc torna al menu, dal menu chiude
    if (SETTINGS.open) { e.preventDefault(); if (SETTINGS.page) settingsBack(); else closeSettings(); }
    else if (isLauncherOpen()) { e.preventDefault(); closeLauncher(); } // menu schermate (mobile)
    return;
  }
  if (e.key !== 'Tab') return;
  const root = DLG.open ? document.querySelector('#app-dlg .app-dlg') : SETTINGS.open ? document.querySelector('#settings-panel .settings-sheet')
    : isLauncherOpen() ? document.getElementById('launch-sheet') : null;
  if (!root) return;
  const f = [...root.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(el => el.offsetParent !== null && !el.closest('[inert]'));
  if (!f.length) { e.preventDefault(); return; }
  const first = f[0], last = f[f.length - 1];
  if (!root.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

// ── SWIPE & CAROUSEL NAVIGATION ────────────────────────────
(function initSwipeNavigation() {
  const screenArea = document.getElementById('screen-area');
  if (!screenArea) return;

  const screens = mainScreenIds();
  let isScrollingTimer = null;
  // tab su cui deve stare il carosello: quella attiva, o l'ultima se è aperta una secondaria
  const carouselScreen = () => (isMainScreen(curScreen) ? curScreen : lastMainScreen);

  screenArea.addEventListener('scroll', () => {
    if (isProgrammaticScroll) return;
    const width = screenArea.clientWidth;
    if (!width) return;

    const index = Math.round(screenArea.scrollLeft / width);
    const activeName = screens[index];

    // Con una secondaria aperta conta solo un cambio di tab vero (non il ri-aggancio dello snap dopo un
    // resize): in quel caso la secondaria si chiude.
    if (activeName && activeName !== carouselScreen()) {
      setCurScreen(activeName);
      setLastMainScreen(activeName);
      showSecondaryScreen(null);
      markActiveScreen(activeName);
      autoOpenUntil = 0;
      wkScreenChanged();

      clearTimeout(isScrollingTimer);
      isScrollingTimer = setTimeout(() => { renderMainScreen(activeName); }, 60);
    }
  }, { passive: true });

  // Riallinea il carosello alla sua tab (mai alla secondaria, che non sta nel carosello)
  window.addEventListener('resize', () => {
    const index = screens.indexOf(carouselScreen());
    const width = screenArea.clientWidth;
    if (index !== -1 && width) screenArea.scrollTo({ left: index * width, behavior: 'instant' });
  });
})();

// Menu schermate: maniglia + pannello (mobile), listener registrati una volta
initLauncher();
// Allenamenti: delega dei click/input sulla schermata, ticker/Wake Lock su visibilitychange, retry della sync
initAllenamenti();
// Coach: delega dei click/tasti sulla schermata e sulla sezione delle impostazioni
initCoach();

// ── SERVICE WORKER (solo HTTPS) ────────────────────────────
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

// Ponte per gli handler inline (onclick="..." in index.html e nei template HTML dei moduli): resta finché esistono
Object.assign(window, {
  addFeedTopic,           // discover-topics.js
  appDialogOverlayClick,  // app.js
  CAL,                    // calendario.js (FAB: openEventoModal(CAL.date))
  calGoToday,             // calendario.js
  calShiftWeek,           // calendario.js
  cancelFeedTopicEdit,    // discover-topics.js
  clearFeedCache,         // discover-settings.js
  clearFeedPrefs,         // discover-settings.js
  clearFeedSeen,          // discover-settings.js
  closeAppDialog,         // app.js
  closeFeedSheet,         // discover-article.js
  closeModal,             // plan.js
  closeSettings,          // settings.js
  confirmAppDialog,       // app.js
  createFeedTopicFromPhrase, // discover-topics.js
  doLogin,                // auth.js
  doResetPwd,             // auth.js
  doSignup,               // auth.js
  editFeedTopic,          // discover-topics.js
  expandArticle,          // discover-article.js
  exportBackup,           // state.js
  feedSheetOverlayClick,  // discover-article.js
  feedSourceClick,        // discover-cloud.js
  feedVoteAction,         // discover-cloud.js
  fetchGeminiModels,      // discover-settings.js
  generateFeed,           // discover.js
  goScreen,               // app.js
  loadMoreFeed,           // discover.js
  offsetDate,             // utils.js (frecce data: setSelectedDate(offsetDate(...)))
  openEventoModal,        // calendario.js
  openFeedChat,           // discover-article.js
  openFeedSheet,          // discover-article.js
  openImpegniModal,       // plan.js
  openModal,              // plan.js
  openSettings,           // settings.js
  overlayClick,           // plan.js
  regenerateFeed,         // discover.js
  regenFeedProfile,       // discover-settings.js
  refreshTtsVoices,       // discover-settings.js
  refreshTtsCloudVoices,  // discover-settings.js
  removeFeedKey,          // discover-settings.js
  removeFeedPref,         // discover-settings.js
  removeFeedTopic,        // discover-topics.js
  requestLogout,          // app.js
  saveFeedKey,            // discover-settings.js
  saveFeedProfile,        // discover-settings.js
  saveFeedTopicEdit,      // discover-topics.js
  sendFeedChat,           // discover-article.js
  setFeedArea,            // discover-settings.js
  setFeedModel,           // discover-settings.js
  setFeedModelFromInput,  // discover-settings.js
  setFeedTopic,           // discover.js
  setFeedTtsVoice,        // discover-settings.js
  setFeedTtsCloudVoice,   // discover-settings.js
  setFeedTtsEngine,       // discover-settings.js
  setAccent,              // theme.js
  setSelectedDate,        // state.js
  setTheme,               // theme.js
  settingsBack,           // settings.js
  settingsGo,             // settings.js
  settingsOpenPage,       // settings.js
  settingsOverlayClick,   // settings.js
  settingsSyncNow,        // settings.js
  testFeedTtsVoice,       // discover-settings.js
  stopArticleSpeech,      // discover-tts.js
  testFeedTtsCloud,       // discover-settings.js
  shareFeedCard,          // discover.js
  switchFeedSheet,        // discover-article.js
  switchTab,              // auth.js
  toggleArticleSpeech,    // discover-tts.js
  toggleFeedKeyVis,       // discover-settings.js
  toggleFeedSaved,        // discover.js
  toggleFollowFeedStory,  // discover-cloud.js
  toggleFocusMode,        // state.js
  toggleSidebar,          // state.js
  unfollowFeedStory,      // discover-cloud.js
  voteFeedCard,           // discover-cloud.js
  wkSetDefaultRest,       // allenamenti.js (Impostazioni → Allenamenti)
  wkSyncNow,              // allenamenti.js
  wkToggleSound,          // allenamenti.js
  wkToggleWakeDefault,    // allenamenti.js
});
