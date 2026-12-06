// Punto di ingresso della nuova UI.
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource-variable/fraunces/opsz.css';
import './styles/tokens.css';
import './styles/base.css';
import { mount } from 'svelte';
import { initAccent } from './lib/accent.js';
import { initTheme } from './lib/theme.js';
import { initLang } from './i18n/index.js';
import { bootData } from './lib/data.js';
import App from './App.svelte';
import NuovaPassword from './components/NuovaPassword.svelte';

initLang();     // lingua (dayflow_lang / browser / it) + attributo lang su <html>
initAccent();   // data-accent su <html> prima del primo render
initTheme();    // data-mode=dark su <html> se il tema (o il sistema, in Automatico) è scuro

const app = mount(App, { target: document.getElementById('app') });
// foglio "Nuova password" (link dell'email di reset): fuori da App.svelte, si accende con lo store recovery
mount(NuovaPassword, { target: document.body });
bootData(); // dati locali + sessione Supabase (lib/data.js): la schermata segue lo store session

// splash di avvio: resta almeno 900ms dall'inizio della navigazione, poi dissolve e si rimuove
const splash = document.getElementById('splash');
if (splash) {
  const rimuovi = () => splash.remove();
  setTimeout(() => {
    splash.addEventListener('transitionend', rimuovi, { once: true });
    setTimeout(rimuovi, 400);
    splash.classList.add('out');
  }, Math.max(0, 900 - performance.now()));
}

export default app;
