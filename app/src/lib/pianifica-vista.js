// Vista di Pianifica: 'rito' (i 3 passi) o 'cal' (il Calendario, riusato così com'è).
// All'apertura: #/calendario → Calendario, altrimenti sempre Rito (scelta dell'utente, 5 dic 2026).
// Lo switch "Rito · Calendario" nella fascia e il secondo tocco su Pianifica nella barra la cambiano (toggleVista).
import { writable } from 'svelte/store';

const vista = writable('rito');

function vistaIniziale(hash) {
  return /^#\/?calendario(?:[/?]|$)/.test(String(hash || '')) ? 'cal' : 'rito';
}
function setVista(v) { vista.set(v === 'cal' ? 'cal' : 'rito'); }
function toggleVista() { vista.update(v => (v === 'cal' ? 'rito' : 'cal')); }

export { vista, vistaIniziale, setVista, toggleVista };
