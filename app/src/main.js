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
import { initLang } from './i18n/index.js';
import { bootData } from './lib/data.js';
import App from './App.svelte';

initLang();     // lingua (dayflow_lang / browser / it) + attributo lang su <html>
initAccent();   // data-accent su <html> prima del primo render

const app = mount(App, { target: document.getElementById('app') });
bootData(); // dati locali + sessione Supabase (lib/data.js): la schermata segue lo store session

export default app;
