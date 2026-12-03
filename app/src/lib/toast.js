// Avvisi brevi. toast(msg) mostra un messaggio (già tradotto) per ms millisecondi; <Toast /> sta una volta sola in App.svelte.
import { writable } from 'svelte/store';

const toastState = writable({ msg: '', on: false, id: 0 });
let timer = null, seq = 0;

function toast(msg, ms = 1800) {
  clearTimeout(timer);
  toastState.set({ msg, on: true, id: ++seq });
  timer = setTimeout(() => toastState.update(s => ({ ...s, on: false })), ms);
}

export { toast, toastState };
