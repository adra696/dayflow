// Sito di DayFlow: animazione d'apertura (le note sparse finiscono nell'app), comparsa delle sezioni, link candidature.

// Link al modulo delle candidature (Tally o Google Form). Vuoto = il pulsante dice che aprono a breve.
const CANDIDATURA_URL = '';

document.documentElement.classList.add('js');
const calmo = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ── candidature ──
const btn = document.getElementById('candidati');
if (CANDIDATURA_URL) {
  btn.href = CANDIDATURA_URL;
  btn.target = '_blank';
  btn.rel = 'noopener';
} else {
  btn.addEventListener('click', e => {
    e.preventDefault();
    document.getElementById('beta-presto').hidden = false;
  });
}

// ── apertura: le note volano nel telefono, poi appare la schermata Oggi ──
const palco = document.getElementById('palco');
const note = [...palco.querySelectorAll('.nota')];
const telefono = palco.querySelector('.telefono');
let giri = [];

function raccogli() {
  if (calmo) { palco.classList.add('fatto'); return; }
  const t = telefono.getBoundingClientRect();
  const cx = t.left + t.width / 2, cy = t.top + t.height * .42;
  giri = note.map((n, i) => {
    const r = n.getBoundingClientRect();
    const dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2);
    const base = getComputedStyle(n).transform;
    return n.animate([
      { transform: base, opacity: 1 },
      { transform: `translate(${dx * .15}px, ${dy * .15 - 14}px) ${base === 'none' ? '' : base} scale(1.04)`, opacity: 1, offset: .25 },
      { transform: `translate(${dx}px, ${dy}px) ${base === 'none' ? '' : base} scale(.18) rotate(0deg)`, opacity: 0 },
    ], { duration: 900, delay: i * 110, easing: 'cubic-bezier(.6,0,.3,1)', fill: 'forwards' });
  });
  const fine = giri[giri.length - 1];
  setTimeout(() => palco.classList.add('fatto'), 110 * (note.length - 1) + 650);
  fine.finished.catch(() => { });
}

function rivedi() {
  giri.forEach(a => a.cancel());
  palco.classList.remove('fatto');
  setTimeout(raccogli, 1400);
}
palco.querySelector('.rivedi').addEventListener('click', rivedi);

// parte quando il carattere e il telefono sono a posto, dopo un attimo per far vedere il disordine
// (sul telefono il palco è sotto il testo: aspetta che sia visibile)
let partito = false;
const via = () => { if (!partito) { partito = true; setTimeout(raccogli, calmo ? 0 : 1500); } };
const pronto = document.fonts ? document.fonts.ready : Promise.resolve();
pronto.then(() => {
  if (calmo || !('IntersectionObserver' in window)) return via();
  const io = new IntersectionObserver(v => { if (v[0].intersectionRatio >= .55) { io.disconnect(); via(); } }, { threshold: [.55] });
  io.observe(telefono);
});

// ── comparsa delle sezioni ──
const blocchi = document.querySelectorAll('.momento, .perche');
if (calmo || !('IntersectionObserver' in window)) {
  blocchi.forEach(b => b.classList.add('in'));
} else {
  const io = new IntersectionObserver(voci => {
    for (const v of voci) if (v.isIntersecting) { v.target.classList.add('in'); io.unobserve(v.target); }
  }, { threshold: .18, rootMargin: '0px 0px -8% 0px' });
  blocchi.forEach(b => io.observe(b));
}
