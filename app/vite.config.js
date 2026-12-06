// Vite per la nuova UI di DayFlow (Svelte 5, JavaScript, niente TypeScript).
// - base: '/' in sviluppo, '/dayflow/' nel deploy (variabile DAYFLOW_BASE, vedi .github/workflows/pages-beta.yml).
// - '@legacy' = la cartella js/ della vecchia app: i moduli si importano da lì, senza copiarli.
// - Le icone della PWA si riusano da icons/ di root (plugin rootIcons qui sotto).
// - `--mode mock` (npm run dev:mock, solo dev server): '@supabase/supabase-js' diventa il mock di root
//   (_mock-supabase.js, non in git), così l'app gira senza login né rete verso Supabase. Mai nel build.
// - `--mode planner` (npm run build:planner): VITE_FEATURES_OFF=allenamenti,discover,flow (vedi src/lib/features.js).
// - `--mode tester` (npm run build:tester): VITE_DEV_TOOLS=0, versione da distribuire senza opzioni da sviluppatore.
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath } from 'node:url';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { execSync } from 'node:child_process';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '..');

let base = process.env.DAYFLOW_BASE || '/';
if (!base.startsWith('/')) base = '/' + base;
if (!base.endsWith('/')) base += '/';

// Icone di root servite/copiate come <base>icons/<nome>: in sviluppo da un middleware, nel build come asset emessi
// (così finiscono anche nel precache del service worker e l'app resta installabile offline).
// numero di build mostrato in Impostazioni → Info (per capire quale versione sta girando nella PWA)
function buildId() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try { return execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim(); } catch { return 'dev'; }
}

const ICONS = ['icon-180.png', 'icon-192.png', 'icon-512.png'].filter(f => existsSync(resolve(root, 'icons', f)));
function rootIcons() {
  return {
    name: 'dayflow-root-icons',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = req.url && req.url.split('?')[0].match(/\/icons\/([\w.-]+\.png)$/);
        if (!m || !ICONS.includes(m[1])) return next();
        res.setHeader('Content-Type', 'image/png');
        res.end(readFileSync(resolve(root, 'icons', m[1])));
      });
    },
    generateBundle() {
      for (const f of ICONS) this.emitFile({ type: 'asset', fileName: 'icons/' + f, source: readFileSync(resolve(root, 'icons', f)) });
    },
  };
}

// Mock Supabase per `vite --mode mock`: modulo virtuale = sorgente di _mock-supabase.js (IIFE che imposta window.supabase
// e intercetta fetch per la Edge Function: lo stesso file di _mock.html, non modificato) + un createClient che lo usa.
// supabase-global.js trova globalThis.supabase già impostato e non lo sostituisce. apply: 'serve' = mai nel build.
const MOCK_ID = '\0dayflow-mock-supabase';
function mockSupabase() {
  const file = resolve(root, '_mock-supabase.js');
  return {
    name: 'dayflow-mock-supabase',
    enforce: 'pre',
    apply: 'serve',
    resolveId(id) { return id === '@supabase/supabase-js' ? MOCK_ID : null; },
    load(id) {
      if (id !== MOCK_ID) return null;
      if (!existsSync(file)) this.error('_mock-supabase.js non trovato nella cartella di DayFlow: serve per npm run dev:mock');
      this.addWatchFile(file);
      return readFileSync(file, 'utf8') + '\nexport function createClient(...a) { return globalThis.supabase.createClient(...a); }\n';
    },
  };
}

export default defineConfig(({ mode }) => {
  if (mode === 'planner' && !process.env.VITE_FEATURES_OFF) process.env.VITE_FEATURES_OFF = 'allenamenti,discover,flow';
  if (mode === 'tester' && !process.env.VITE_DEV_TOOLS) process.env.VITE_DEV_TOOLS = '0';
  // costante letterale nel bundle: con false Rollup toglie del tutto i blocchi {#if DEV_TOOLS} (vedi src/lib/features.js)
  const devTools = !['0', 'false', 'off'].includes(String(process.env.VITE_DEV_TOOLS ?? '').trim().toLowerCase());
  const mock = mode === 'mock';
  return {
    base,
    define: { __BUILD__: JSON.stringify(buildId()), __DEV_TOOLS__: JSON.stringify(devTools) },
    resolve: {
      alias: { '@legacy': resolve(root, 'js') },
    },
    server: {
      port: 5173,
      // IPv4 esplicito: con il default Vite su Windows ascolta solo ::1 e http://127.0.0.1 non risponde
      host: '127.0.0.1',
      // la cartella padre serve per importare ../js/*.js
      fs: { allow: [root] },
    },
    // con il mock il pacchetto vero non va pre-impacchettato (lo sostituisce il plugin)
    optimizeDeps: mock ? { exclude: ['@supabase/supabase-js'] } : {},
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      target: 'es2022',
    },
    plugins: [
      mock && mockSupabase(),
      svelte(),
      rootIcons(),
      VitePWA({
        // nessun prompt: il nuovo service worker resta in attesa e prende il controllo al prossimo avvio dell'app
        registerType: 'prompt',
        injectRegister: 'script',
        // scope = base ('/dayflow/nuova/'): più specifico di quello del vecchio /dayflow/sw.js, che quindi non controlla queste pagine
        scope: base,
        manifest: {
          name: 'DayFlow',
          short_name: 'DayFlow',
          description: 'Abitudini e giornata, senza sensi di colpa',
          lang: 'it',
          start_url: './',
          scope: './',
          display: 'standalone',
          orientation: 'portrait',
          background_color: '#f8dfbf',
          theme_color: '#f3c7a6',
          icons: ICONS.map(f => ({ src: 'icons/' + f, sizes: f.match(/(\d+)/)[1] + 'x' + f.match(/(\d+)/)[1], type: 'image/png', purpose: 'any' })),
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'],
          navigateFallback: 'index.html',
          // il sito di presentazione (/sito/) e la versione tester (/tester/, build a parte con il suo service worker)
          // non sono questa app: il service worker non li sostituisce con index.html
          navigateFallbackDenylist: [/\/sito(\/|$)/, /\/tester(\/|$)/],
          cleanupOutdatedCaches: true,
          // prende il controllo subito: sulla PWA iOS l'app non si chiude quasi mai del tutto, quindi un SW "in attesa"
          // non partiva mai (il vecchio sw.js della v40 restava a servire la vecchia app dalla cache)
          skipWaiting: true,
          clientsClaim: true,
          // Supabase e Gemini restano sempre in rete (niente runtimeCaching su quei domini)
        },
        devOptions: { enabled: false },
      }),
    ],
  };
});
