// Vista di Pianifica: 'rito' (i 3 passi) o 'cal' (il Calendario, riusato così com'è).
// All'apertura: #/calendario → Calendario; se no Calendario quando il rito di oggi è già fatto ("Pronto"), Rito altrimenti.
// Lo switch "Rito · Calendario" nella fascia e il secondo tocco su Pianifica nella barra la cambiano (toggleVista).
import { writable } from 'svelte/store';

const vista = writable('rito');

function vistaIniziale(hash, plannedToday) {
  if (/^#\/?calendario(?:[/?]|$)/.test(String(hash || ''))) return 'cal';
  return plannedToday ? 'cal' : 'rito';
}
function setVista(v) { vista.set(v === 'cal' ? 'cal' : 'rito'); }
function toggleVista() { vista.update(v => (v === 'cal' ? 'rito' : 'cal')); }

export { vista, vistaIniziale, setVista, toggleVista };
