# Costruisce scelta-cieca.html (file unico, script inline) da a.js, b.js, c.js
import pathlib, sys
src = sys.argv[1] if len(sys.argv) > 1 else 'a,b,c'
out = sys.argv[2] if len(sys.argv) > 2 else 'scelta-cieca.html'

here = pathlib.Path(__file__).parent
js = '\n'.join((here / f'{k}.js').read_text(encoding='utf-8') for k in src.split(','))

html = '''<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Icone del saluto - scelta alla cieca</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400&family=DM+Sans:wght@400;500&display=swap" rel="stylesheet">
<style>
  :root { --ink:#2b211c; --ink2:#7a6658; --sky:linear-gradient(170deg,#f7d9b8 0%,#f3c7a6 40%,#eab9a0 100%); --card:#fbf3ec; }
  body.dark { --ink:#f3e9e0; --ink2:#b9a79a; --sky:radial-gradient(120% 60% at 80% 0%,#4a2a1c 0%,#1d1512 55%,#141010 100%); --card:#1d1512; }
  * { box-sizing:border-box; }
  body { margin:0; font:15px/1.5 'DM Sans',sans-serif; background:#efe4da; color:var(--ink); padding:16px; }
  body.dark { background:#0e0b0a; }
  h1.top { font:500 18px 'DM Sans'; margin:0 0 4px; }
  .note { color:var(--ink2); font-size:13px; margin:0 0 12px; }
  .bar { display:flex; gap:8px; flex-wrap:wrap; margin-bottom:16px; }
  button { font:inherit; border:1px solid #0002; background:#fff8; color:var(--ink); border-radius:999px; padding:8px 14px; min-height:44px; cursor:pointer; }
  .fam { background:var(--card); border-radius:20px; padding:12px; margin-bottom:16px; border:2px solid transparent; }
  .fam.pick { border-color:#c9783f; }
  .fam h2 { font:500 15px 'DM Sans'; margin:0 0 8px; display:flex; justify-content:space-between; align-items:center; }
  .grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(350px,1fr)); gap:8px; }
  .sky { background:var(--sky); border-radius:16px; padding:18px 16px 16px; }
  .sky .k { font:400 11px monospace; letter-spacing:.12em; text-transform:uppercase; color:var(--ink2); }
  .hello { font:400 38px/1.08 'Fraunces',Georgia,serif; letter-spacing:-1px; margin:4px 0 0; white-space:nowrap; }
  .hello.long { font-size:34px; letter-spacing:-.8px; }
  .hello svg { width:.74em; height:.74em; vertical-align:-.04em; margin-left:.18em; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
  .hello svg .fill { fill:currentColor; stroke:none; opacity:.22; }
  .small { display:flex; gap:14px; margin-top:10px; color:var(--ink); }
  .small svg { width:24px; height:24px; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round; }
  .small svg .fill { fill:currentColor; stroke:none; opacity:.22; }
  #out { white-space:pre-wrap; font:13px monospace; background:#fff8; padding:10px; border-radius:12px; }
</style></head><body>
<h1 class="top">Icone del saluto: scelta alla cieca</h1>
<p class="note">6 famiglie in ordine casuale e senza nome. Tocca "Scelgo questa" sulla famiglia che preferisci (puoi segnarne più di una), poi "Mostra chi è".</p>
<div class="bar"><button id="theme">Tema scuro</button><button id="reveal">Mostra chi è</button></div>
<div id="list"></div>
<div id="out"></div>
<script>
''' + js + '''
</script>
<script>
const TXT = { mattina:'Buongiorno', pomeriggio:'Buon pomeriggio', sera:'Buonasera', notte:'Buonanotte' };
const ORA = { mattina:'Sab 5 dic · 8:30', pomeriggio:'Sab 5 dic · 15:00', sera:'Sab 5 dic · 20:00', notte:'Sab 5 dic · 23:40' };
// ordine casuale ma fisso (seme), così gli screenshot corrispondono
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const ids = Object.keys(window.SALUTO).sort(); for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
const svg = m => '<svg viewBox="0 0 24 24" aria-hidden="true">' + m + '</svg>';
const picked = new Set();
const list = document.getElementById('list');
ids.forEach((id, n) => {
  const f = window.SALUTO[id];
  const el = document.createElement('section'); el.className = 'fam';
  el.innerHTML = '<h2><span>Famiglia ' + (n + 1) + '</span><button>Scelgo questa</button></h2><div class="grid">' +
    Object.keys(TXT).map(k => '<div class="sky"><div class="k">' + ORA[k] + '</div><div class="hello' + (TXT[k].length > 14 ? ' long' : '') + '">' + TXT[k] + svg(f[k] || '') + '</div></div>').join('') +
    '</div><div class="small">' + Object.keys(TXT).map(k => svg(f[k] || '')).join('') + '</div>';
  el.querySelector('h2 button').onclick = e => { picked.has(id) ? picked.delete(id) : picked.add(id); el.classList.toggle('pick'); e.target.textContent = picked.has(id) ? '✓ Scelta' : 'Scelgo questa'; };
  list.appendChild(el);
});
document.getElementById('theme').onclick = e => { document.body.classList.toggle('dark'); e.target.textContent = document.body.classList.contains('dark') ? 'Tema chiaro' : 'Tema scuro'; };
document.getElementById('reveal').onclick = () => {
  document.getElementById('out').textContent = ids.map((id, n) => 'Famiglia ' + (n + 1) + ' = ' + id + (picked.has(id) ? '  ← scelta' : '')).join('\\n');
};
</script></body></html>'''

(here / out).write_text(html, encoding='utf-8')
print('ok', len(html))
