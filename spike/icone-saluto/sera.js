// 3 varianti di Buonasera (5 dic 2026), stesse altre 3 icone di scelto.js
(() => {
  const base = window.SALUTO.scelto;
  const v = {
    // 1: stesso sole di Buongiorno con raggi laterali, al posto del raggio in alto una freccia che scende
    sera_1: '<path class="fill" d="M7 17a5 5 0 0 1 10 0z"/><path d="M7 17a5 5 0 0 1 10 0M3 17h18M8 20.5h8M7.4 12.4L6 11M16.6 12.4L18 11M12 4v5.5M9.8 7.3L12 9.5l2.2-2.2"/>',
    // 2: sole quasi tramontato (solo la cupola) e la prima luna in alto a destra
    sera_2: '<path class="fill" d="M7.4 17A5 5 0 0 1 16.6 17z"/><path d="M7.4 17A5 5 0 0 1 16.6 17M3 17h18M8 20.5h8"/><path class="fill" d="M15.5 4.5a3.2 3.2 0 1 0 3.6 4.4 2.6 2.6 0 0 1-3.6-4.4z"/><path d="M15.5 4.5a3.2 3.2 0 1 0 3.6 4.4 2.6 2.6 0 0 1-3.6-4.4z"/>',
    // 3: sole basso senza raggi e riflessi sull'acqua spezzati
    sera_3: '<path class="fill" d="M7.4 17A5 5 0 0 1 16.6 17z"/><path d="M7.4 17A5 5 0 0 1 16.6 17M3 17h18M6 20h3M11 20h2M15 20h3M9 22.5h6M12 8v2M8.2 11.2l1 1M15.8 11.2l-1 1"/>',
  };
  for (const k in v) window.SALUTO[k] = { ...base, sera: v[k] };
})();
