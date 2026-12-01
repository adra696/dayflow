import { todayStr, offsetDate } from './utils.js';
import { curScreen } from './state.js';
import { WK, WK_REST_LS, esc, wkPref } from './allenamenti-sync.js';
import { isSessionActive, restRemaining, fmtClock } from './allenamenti-data.js';

// ── ALLENAMENTI · recupero, suono, schermo acceso ─────────
// Usato da allenamenti.js (schermata). Il recupero vive in #wk-rest (index.html), fuori dal contenuto che si
// ridisegna: un render della schermata non lo tocca mai. Stato in localStorage dayflow_wk_rest =
// { endsAt (ms), dur (s), label, ds, e, s, notified: null | 'live' | 'late', doneAt }, quindi giusto anche dopo
// il background. Fine vista con l'app aperta (≤2 s di ritardo) → 'live': suono + flash, "Recupero finito" per 4 s.
// Fine scoperta al rientro → 'late': "Recupero finito da N s" finché non si tocca OK (max 10 min).
const $ = id => document.getElementById(id);
const fmtSecs = n => (n < 60 ? `${n} s` : fmtClock(n * 1000));

// ── Recupero ──
let REST; // undefined = non ancora letto da localStorage; null = nessun recupero
function restGet() {
  if (REST === undefined) {
    try { const r = JSON.parse(localStorage.getItem(WK_REST_LS) || 'null'); REST = r && typeof r.endsAt === 'number' ? r : null; } catch (e) { REST = null; }
  }
  return REST;
}
function restSave() { try { if (REST) localStorage.setItem(WK_REST_LS, JSON.stringify(REST)); else localStorage.removeItem(WK_REST_LS); } catch (e) { } }
function restStart(sec, label, ds, ei, si) {
  REST = { endsAt: Date.now() + sec * 1000, dur: sec, label, ds, e: ei, s: si, notified: null, doneAt: 0 };
  restSave(); restPaint(true);
}
function restAdd(sec) {
  const r = restGet(); if (!r) return;
  const now = Date.now();
  if (r.endsAt <= now) { r.endsAt = now + sec * 1000; r.dur = sec; r.notified = null; }
  else { r.endsAt += sec * 1000; r.dur += sec; }
  restSave(); restPaint(true);
}
function restClear() { REST = null; restSave(); restPaint(true); }
// Barra in basso: struttura ricostruita solo al cambio di modo (run | done | late | off), testo a ogni tick
function restPaint(force) {
  const bar = $('wk-rest'); if (!bar) return;
  const r = restGet();
  let mode = 'off', rem = null;
  if (r) {
    rem = restRemaining(r.endsAt);
    if (!rem.done) mode = 'run';
    else {
      if (!r.notified) {
        r.notified = document.visibilityState === 'visible' && rem.overSecs <= 2 ? 'live' : 'late';
        r.doneAt = Date.now();
        restSave();
        if (r.notified === 'live') restAlarm();
      }
      if (r.notified === 'live') mode = Date.now() - r.doneAt > 4000 ? 'off' : 'done';
      else mode = rem.overSecs > 600 ? 'off' : 'late';
      if (mode === 'off') { REST = null; restSave(); }
    }
  }
  if (force || bar.dataset.mode !== mode) {
    bar.dataset.mode = mode;
    bar.hidden = mode === 'off';
    bar.className = 'wk-rest' + (mode === 'done' ? ' done' : mode === 'late' ? ' late' : '');
    const sc = $('screen-allenamenti'); if (sc) sc.classList.toggle('wk-resting', mode !== 'off');
    const lbl = r && r.label ? ` · ${esc(r.label)}` : '';
    bar.innerHTML = mode === 'run'
      ? `<div class="wk-rest-track"><div class="wk-rest-fill" id="wk-rest-fill"></div></div>
         <div class="wk-rest-main"><span class="wk-rest-lbl">Recupero${lbl}</span><span class="wk-rest-time" id="wk-rest-time" role="timer"></span></div>
         <button class="wk-rest-btn" type="button" data-wk="rest-add">+15 s</button><button class="wk-rest-btn" type="button" data-wk="rest-skip">Salta</button>`
      : mode === 'done'
        ? `<div class="wk-rest-main"><span class="wk-rest-lbl">Recupero${lbl}</span><span class="wk-rest-end" role="status">Recupero finito</span></div>
           <button class="wk-rest-btn" type="button" data-wk="rest-ok">OK</button>`
        : mode === 'late'
          ? `<div class="wk-rest-main"><span class="wk-rest-lbl">Recupero${lbl}</span><span class="wk-rest-end" id="wk-rest-late" role="status"></span></div>
             <button class="wk-rest-btn" type="button" data-wk="rest-add">+15 s</button><button class="wk-rest-btn" type="button" data-wk="rest-ok">OK</button>`
          : '';
  }
  if (mode === 'run') {
    const t = $('wk-rest-time'), f = $('wk-rest-fill');
    if (t) t.textContent = fmtClock(rem.secs * 1000);
    if (f) f.style.transform = `scaleX(${Math.max(0, Math.min(1, rem.ms / ((r.dur || 1) * 1000)))})`;
  } else if (mode === 'late') {
    const t = $('wk-rest-late'); if (t) t.textContent = `Recupero finito da ${fmtSecs(rem.overSecs)}`;
  }
}
// Suono: AudioContext creato/sbloccato nel tap (iOS non lo lascia partire da un timer altrimenti)
let ACTX = null;
function audioUnlock() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!ACTX) ACTX = new AC();
    if (ACTX.state === 'suspended') ACTX.resume().catch(() => { });
    const src = ACTX.createBufferSource();
    src.buffer = ACTX.createBuffer(1, 1, 22050);
    src.connect(ACTX.destination); src.start(0);
  } catch (e) { }
}
function restAlarm() {
  const sc = $('screen-allenamenti');
  if (sc) { sc.classList.remove('wk-flash'); void sc.offsetWidth; sc.classList.add('wk-flash'); setTimeout(() => sc.classList.remove('wk-flash'), 1300); }
  // vibrazione solo dopo un gesto dell'utente nella pagina (altrimenti Chrome la blocca con un errore in
  // console, es. recupero finito dopo un ricaricamento); iOS non la supporta comunque
  try {
    const ua = navigator.userActivation;
    if (navigator.vibrate && ua && ua.hasBeenActive) navigator.vibrate([120, 80, 120]);
  } catch (e) { }
  if (!wkPref('sound') || !ACTX) return;
  try {
    if (ACTX.state === 'suspended') ACTX.resume().catch(() => { });
    const t0 = ACTX.currentTime + 0.02;
    [[880, 0], [880, 0.22], [1320, 0.44]].forEach(([f, dt]) => {
      const o = ACTX.createOscillator(), g = ACTX.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + dt);
      g.gain.exponentialRampToValueAtTime(0.35, t0 + dt + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.18);
      o.connect(g); g.connect(ACTX.destination);
      o.start(t0 + dt); o.stop(t0 + dt + 0.2);
    });
  } catch (e) { }
}

// Sessione in corso di oggi (o di ieri, se è iniziata prima di mezzanotte) o null
function liveSession() {
  const t = todayStr();
  for (const ds of [t, offsetDate(t, -1)]) { const s = WK.sessions[ds]; if (s && isSessionActive(s)) return s; }
  return null;
}
// ── Schermo acceso (Wake Lock) ──
// Solo con una sessione in corso, schermata Allenamenti visibile e preferenza accesa (dayflow_wk_wakelock).
// Il browser lo rilascia da solo quando l'app va in background: wakeSync() lo riprende al ritorno.
const WAKE = { sentinel: null, busy: false };
function wakeSupported() { return typeof navigator !== 'undefined' && 'wakeLock' in navigator; }
function wakeWanted() { return wakeSupported() && wkPref('wake') && curScreen === 'allenamenti' && document.visibilityState === 'visible' && !!liveSession(); }
async function wakeSync() {
  if (!wakeSupported() || WAKE.busy) return;
  if (wakeWanted() && !WAKE.sentinel) {
    WAKE.busy = true;
    try {
      const s = await navigator.wakeLock.request('screen');
      WAKE.sentinel = s;
      s.addEventListener('release', () => { if (WAKE.sentinel === s) WAKE.sentinel = null; });
    } catch (e) { }
    WAKE.busy = false;
    if (WAKE.sentinel && !wakeWanted()) wakeRelease(); // condizioni cambiate durante la richiesta
  } else if (!wakeWanted() && WAKE.sentinel) wakeRelease();
}
function wakeRelease() { const s = WAKE.sentinel; WAKE.sentinel = null; if (s) s.release().catch(() => { }); }
// Logout / cambio utente: dimentica il recupero (anche la chiave in localStorage) e rilascia lo schermo
function timerReset() { REST = null; restSave(); wakeRelease(); }

export { restGet, restStart, restAdd, restClear, restPaint, audioUnlock, liveSession, wakeSupported, wakeSync, timerReset };
