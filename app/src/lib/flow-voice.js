// Vocale di Flow (spike/vocale-flow, opzione C in home e F nella schermata Flow): registra con MediaRecorder e manda
// l'audio a Flow (lib/flow-data.js sendFlow(…, { audio })), che lo passa a Gemini insieme al resto: una sola
// elaborazione, la trascrizione torna con la risposta (niente riconoscimento vocale sul telefono).
// Formato: il primo che il browser sa registrare fra TYPES (iPhone: audio/mp4, provato in app/public/prova-audio.html).
// Massimo MAX_MS (poi si ferma e chiama onMax); sotto MIN_MS il vocale non parte (tocco o pressione troppo breve).
// Il microfono si spegne a ogni fine registrazione (niente pallino arancione di iOS che resta acceso).
//
// ── API ──
// voice           store { phase: 'idle'|'starting'|'rec', ms, level 0..1, peaks: number[] (ultimi PEAKS valori), locked }
// voiceSupported() → bool
// startVoice({ onMax }) → Promise<'rec'|'cancelled'|'denied'|'unsupported'|'error'>
//                 'cancelled' = annullato (cancelVoice/stopVoice) mentre il microfono si apriva (es. permesso chiesto
//                 durante la pressione: il dito si è già alzato)
// stopVoice()     → Promise<{ mime, data (base64), ms } | { short: true } | null>   null = niente in registrazione
// cancelVoice()   ferma e butta via
// setVoiceLocked(b)
// sendVoice()     stopVoice + sendFlow(…, { audio }) → Promise<{ ok, reason? }> (reason 'short' | 'idle' | quelle di sendFlow)
import { writable, get } from 'svelte/store';
import { sendFlow } from './flow-data.js';

const TYPES = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/aac'];
const MAX_MS = 60000;
const MIN_MS = 700;
const PEAKS = 48;
const PEAK_EVERY = 90;

const IDLE = { phase: 'idle', ms: 0, level: 0, peaks: [], locked: false };
const voice = writable({ ...IDLE });

let R = null;   // { rec, stream, chunks, t0, mime, ctx, raf, tick, cancelled, done (Promise<Blob>), onMax }

function pickMime() {
  const MR = globalThis.MediaRecorder;
  if (!MR || typeof MR.isTypeSupported !== 'function') return '';
  return TYPES.find(t => MR.isTypeSupported(t)) || '';
}
function voiceSupported() {
  return !!(globalThis.MediaRecorder && globalThis.navigator?.mediaDevices?.getUserMedia);
}

function stopTracks(stream) { try { stream?.getTracks().forEach(t => t.stop()); } catch { /* già fermo */ } }
function teardown() {
  if (!R) return;
  cancelAnimationFrame(R.raf);
  clearInterval(R.tick);
  stopTracks(R.stream);
  try { R.ctx?.close(); } catch { /* già chiuso */ }
  R = null;
  voice.set({ ...IDLE });
}

// livello della voce (RMS del segnale) per l'alone e l'onda; senza AudioContext resta 0 e la registrazione va lo stesso
function meter(stream) {
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return null;
  try {
    const ctx = new AC();
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(an);
    return { ctx, an, buf: new Uint8Array(an.fftSize) };
  } catch { return null; }
}

async function startVoice({ onMax } = {}) {
  if (R) return 'error';
  if (!voiceSupported()) return 'unsupported';
  const me = R = { cancelled: false, onMax };
  voice.set({ ...IDLE, phase: 'starting' });
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    if (R === me) { R = null; voice.set({ ...IDLE }); }
    const n = e && e.name;
    return n === 'NotAllowedError' || n === 'SecurityError' ? 'denied' : 'error';
  }
  if (R !== me || me.cancelled) { stopTracks(stream); if (R === me) { R = null; voice.set({ ...IDLE }); } return 'cancelled'; }
  const mime = pickMime();
  let rec;
  try { rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream); }
  catch { stopTracks(stream); R = null; voice.set({ ...IDLE }); return 'error'; }
  Object.assign(me, { rec, stream, chunks: [], mime, t0: Date.now() });
  me.done = new Promise(res => {
    rec.ondataavailable = e => { if (e.data && e.data.size) me.chunks.push(e.data); };
    rec.onstop = () => res(new Blob(me.chunks, { type: rec.mimeType || mime || 'audio/mp4' }));
  });
  const m = meter(stream);
  if (m) me.ctx = m.ctx;
  let lvl = 0, lastPeak = -PEAK_EVERY;
  const peaks = [];
  const frame = () => {
    if (R !== me) return;
    if (m) {
      m.an.getByteTimeDomainData(m.buf);
      let sum = 0;
      for (let i = 0; i < m.buf.length; i++) { const v = (m.buf[i] - 128) / 128; sum += v * v; }
      const rms = Math.min(1, Math.sqrt(sum / m.buf.length) * 3.2);
      lvl = lvl * 0.6 + rms * 0.4;
    }
    const ms = Date.now() - me.t0;
    if (ms - lastPeak >= PEAK_EVERY) { lastPeak = ms; peaks.push(lvl); if (peaks.length > PEAKS) peaks.shift(); }
    voice.update(s => ({ ...s, level: lvl, ms, peaks: peaks.slice() }));
    me.raf = requestAnimationFrame(frame);
  };
  // il timer va anche quando i frame sono fermi (app in secondo piano): al massimo il vocale si ferma
  me.tick = setInterval(() => {
    if (R !== me) return;
    if (Date.now() - me.t0 >= MAX_MS) { const cb = me.onMax; me.onMax = null; cb ? cb() : cancelVoice(); }
  }, 250);
  rec.start();
  voice.set({ ...IDLE, phase: 'rec', locked: get(voice).locked });
  me.raf = requestAnimationFrame(frame);
  return 'rec';
}

function blobToBase64(blob) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).replace(/^data:[^,]*,/, ''));
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(blob);
  });
}

async function stopVoice() {
  const me = R;
  if (!me) return null;
  if (!me.rec) { me.cancelled = true; R = null; voice.set({ ...IDLE }); return null; }
  const ms = Math.min(MAX_MS, Date.now() - me.t0);
  try { if (me.rec.state !== 'inactive') me.rec.stop(); } catch { /* già fermo */ }
  const blob = await me.done;
  if (R === me) teardown();
  if (ms < MIN_MS || !blob.size) return { short: true };
  const data = await blobToBase64(blob);
  return { mime: (blob.type || me.mime || 'audio/mp4').split(';')[0], data, ms };
}

function cancelVoice() {
  const me = R;
  if (!me) return;
  me.cancelled = true;
  if (me.rec) { try { if (me.rec.state !== 'inactive') me.rec.stop(); } catch { /* già fermo */ } }
  teardown();
}

function setVoiceLocked(b) { voice.update(s => ({ ...s, locked: !!b })); }

async function sendVoice() {
  const a = await stopVoice();
  if (!a) return { ok: false, reason: 'idle' };
  if (a.short) return { ok: false, reason: 'short' };
  return sendFlow('', { audio: a });
}

export { voice, voiceSupported, startVoice, stopVoice, cancelVoice, setVoiceLocked, sendVoice, MAX_MS, MIN_MS };
