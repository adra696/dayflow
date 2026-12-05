# genera scelta-cieca-2.html: le 9 icone rifatte, 2 varianti ciascuna, alla cieca, accanto a icone gia' scelte
import re
src = open('scelta-cieca.html', encoding='utf-8').read()
data = ''.join('<script>\n' + open(f, encoding='utf-8').read() + '\n</script>\n' for f in ['scelto.js', 'r2-1.js', 'r2-2.js', 'r2-3.js'])
head = src.split('<div id="app"></div>')[0]
head = head.replace('</style>', '  .ctx { display:flex; gap:6px; margin-left:auto; opacity:.55; }\n</style>')
body = '''<div id="app"></div>
<script>window.HABIT_ICONS = {};</script>
''' + data + '''<script>
const KEYS = ['viso','palestra','stretching','diario','frutta','pasti','cane','bici','soldi'];
const LABEL = { viso:'Skincare', palestra:'Palestra', stretching:'Stretching', diario:'Diario', frutta:'Frutta e verdura', pasti:'Pasti', cane:'Cane', bici:'Bici', soldi:'Risparmio' };
const H = window.HABIT_ICONS, OK = H.scelto;
const ALL = Object.assign({}, H['r2-1'], H['r2-2'], H['r2-3']);
const CTX = ['acqua','lettura','sonno'].map(k => OK[k]).filter(Boolean);
const svg = (inner, s) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const Q = shuffle(KEYS).map(k => ({ k, cand: shuffle(Object.keys(ALL).filter(v => v.startsWith(k + '_')).map(v => ({ m: v, it: ALL[v] }))) })).filter(q => q.cand.length);
let pos = 0; const pick = {};
const el = document.getElementById('app');
function renderQ() {
  const q = Q[pos];
  el.innerHTML = `<h1>Scelta alla cieca · giro 2</h1><p class="sub">Le 9 da rifare, due idee ciascuna. A destra, sbiadite, tre icone gia' scelte per vedere se sono della stessa famiglia.</p>
  <div class="bar"><i style="width:${pos / Q.length * 100}%"></i></div>
  <div class="q">${pos + 1} di ${Q.length}</div><div class="name">${LABEL[q.k]}</div>
  <div class="opts">${q.cand.map((c, i) => `<button class="opt ${pick[q.k] === c.m ? 'sel' : ''}" data-m="${c.m}"><span class="lt">${'ABC'[i]}</span>
    <div class="ic">${svg(c.it.svg, 30)}</div><div class="ic sm">${svg(c.it.svg, 22)}</div><div class="ic sm on">${svg(c.it.svg, 22)}</div>
    <div class="ctx">${CTX.map(x => `<div class="ic sm">${svg(x.svg, 22)}</div>`).join('')}</div></button>`).join('')}</div>
  <div class="nav"><button data-nav="-1" ${pos === 0 ? 'disabled' : ''}>Indietro</button><button data-nav="skip">Nessuna mi convince</button></div>`;
}
function renderEnd() {
  const rows = Q.map(q => { const c = pick[q.k]; const it = ALL[c];
    return `<tr><td>${LABEL[q.k]}</td><td>${it ? `<div class="ic sm">${svg(it.svg, 22)}</div>` : ''}</td><td>${it ? it.label : 'nessuna'}</td></tr>`; }).join('');
  el.innerHTML = `<h1>Risultato · giro 2</h1>
  <table><tr><th>Icona</th><th></th><th>Scelta</th></tr>${rows}</table>
  <p class="sub" style="margin-top:14px">Copia questo e incollalo in chat (oppure basta uno screenshot):</p>
  <textarea readonly>${JSON.stringify(pick)}</textarea>
  <div class="nav"><button data-nav="again">Ricomincia</button></div>`;
}
function next() { pos++; pos < Q.length ? renderQ() : renderEnd(); }
el.addEventListener('click', e => {
  const o = e.target.closest('.opt'); if (o) { pick[Q[pos].k] = o.dataset.m; o.classList.add('sel'); setTimeout(next, 180); return; }
  const n = e.target.closest('[data-nav]'); if (!n) return;
  const v = n.dataset.nav;
  if (v === '-1' && pos > 0) { pos--; renderQ(); }
  else if (v === 'skip') { pick[Q[pos].k] = 'nessuna'; next(); }
  else if (v === 'again') { pos = 0; for (const k in pick) delete pick[k]; renderQ(); }
});
renderQ();
</script>
</body>
</html>
'''
open('scelta-cieca-2.html', 'w', encoding='utf-8').write(head + body)
print('ok')
