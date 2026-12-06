const { chromium } = require('playwright');
(async () => {
  const [,, state, hash, out, wait] = process.argv;
  const b = await chromium.launch();
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'it-IT', timezoneId: 'Europe/Rome' });
  const p = await c.newPage();
  const hm = state === 'sera' ? '21:10' : state === 'giorno' ? '15:20' : '08:15';
  await p.clock.install({ time: new Date(`2026-12-08T${hm}:00+01:00`) });
  await p.addInitScript(s => { window.__demoState = s; localStorage.setItem('dayflow_lang', 'it'); }, state);
  p.on('console', m => { if (m.type() === 'error') console.log('ERR', m.text()); });
  await p.goto('http://127.0.0.1:5174/' + hash);
  await p.waitForTimeout(+(wait || 2500));
  await p.screenshot({ path: out });
  await b.close();
})();
