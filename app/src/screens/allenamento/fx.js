// Effetti del recupero e dell'allenamento in corso (DOM, solo nella nuova app): suono, vibrazione, schermo acceso.
// Stesse scelte della vecchia allenamenti-timer.js: AudioContext sbloccato nel tap (iOS non lo lascia partire da un
// timer), vibrazione solo dopo un gesto dell'utente nella pagina, Wake Lock solo se supportato e voluto.
import { wkPref } from '@legacy/allenamenti-sync.js';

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
  } catch { /* niente audio */ }
}
// Fine recupero: vibrazione (dove c'è) + tre note
function restAlarm() {
  try {
    const ua = navigator.userActivation;
    if (navigator.vibrate && ua && ua.hasBeenActive) navigator.vibrate([120, 80, 120]);
  } catch { /* ignorato */ }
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
  } catch { /* ignorato */ }
}

// Schermo acceso: wakeSync(wanted) a ogni cambio (sessione in corso + vista aperta + app visibile + preferenza)
const WAKE = { sentinel: null, busy: false };
const wakeSupported = () => typeof navigator !== 'undefined' && 'wakeLock' in navigator;
async function wakeSync(wanted) {
  if (!wakeSupported() || WAKE.busy) return;
  const want = !!wanted && wkPref('wake') && document.visibilityState === 'visible';
  if (want && !WAKE.sentinel) {
    WAKE.busy = true;
    try {
      const s = await navigator.wakeLock.request('screen');
      WAKE.sentinel = s;
      s.addEventListener('release', () => { if (WAKE.sentinel === s) WAKE.sentinel = null; });
    } catch { /* rifiutato */ }
    WAKE.busy = false;
  } else if (!want && WAKE.sentinel) wakeRelease();
}
function wakeRelease() { const s = WAKE.sentinel; WAKE.sentinel = null; if (s) s.release().catch(() => { }); }

export { audioUnlock, restAlarm, wakeSupported, wakeSync, wakeRelease };
