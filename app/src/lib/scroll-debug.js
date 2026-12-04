// Diagnostica dello scorrimento (Impostazioni → Info): un riquadro fisso con i valori reali di scroll e viewport,
// per capire sull'iPhone in modalità PWA perché la sfumatura in cima si accende. Solo su questo dispositivo.
import { writable } from 'svelte/store';

const KEY = 'dayflow_dbg_scroll';
let on0 = false;
try { on0 = localStorage.getItem(KEY) === '1'; } catch {}
const scrollDebug = writable(on0);
scrollDebug.subscribe(v => { try { v ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY); } catch {} });

export { scrollDebug };
