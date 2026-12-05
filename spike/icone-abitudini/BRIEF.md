# Brief: icone delle abitudini (DayFlow)

You are designing SVG line icons for habits in DayFlow, a calm habit-tracker PWA (Italian UI). They replace the iOS emoji shown next to each habit name. Do NOT use skills, MCP tools or any browser. Write only your one output file.

## Style (must match the existing tab-bar set "Alba")

- viewBox 0 0 24 24, stroke="currentColor", stroke-width 1.7, round caps and joins, fill none. These attributes are on the parent `<svg>`: you write only the inner elements.
- Keep ~2px padding (content within 2..22). Simple, friendly, rounded shapes; 2–5 elements; readable at 22px. No text, no tiny details.
- Optional two-tone part: an element with `class="fill"` (same shape as a closed outline, placed BEFORE the outline) that becomes a 22% tint when the habit is done. Use it on the main closed body when there is one.
- Small solid dots allowed: `fill="currentColor" stroke="none"`.
- Prefer objects to people (a shoe for running beats a stick figure); a simple figure is fine when no object works.
- Check path math carefully (arcs, coordinates inside 24×24).

Existing examples (inner markup):

```
oggi (sun on horizon): <path class="fill" d="M6.5 15a5.5 5.5 0 0 1 11 0z"/><path d="M6.5 15a5.5 5.5 0 0 1 11 0M3 15h18M8 19h8M12 4.5v1.5M5.6 7.6l1.1 1.1M18.4 7.6l-1.1 1.1"/>
tazza: <path class="fill" d="M4.5 9.5h11v4.5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M4.5 9.5h11v4.5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM15.5 10.5h1.3a2.6 2.6 0 0 1 0 5.2h-1.6M8 3.5c-.9 1 .9 2 0 3M12 3.5c-.9 1 .9 2 0 3M3.5 21h13"/>
calendario: <rect class="fill" x="3.5" y="5" width="17" height="15.5" rx="3.5"/><rect x="3.5" y="5" width="17" height="15.5" rx="3.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><circle cx="12" cy="15.2" r="1.7" fill="currentColor" stroke="none"/>
manubrio: <rect class="fill" x="4" y="7" width="4" height="10" rx="2"/><rect class="fill" x="16" y="7" width="4" height="10" rx="2"/><rect x="4" y="7" width="4" height="10" rx="2"/><rect x="16" y="7" width="4" height="10" rx="2"/><path d="M8 12h8M2 10.5v3M22 10.5v3"/>
```

## Icon groups

Group A: denti (spazzolino), viso (crema/skincare), integratori (pillola), acqua (bicchiere/goccia), palestra (manubrio diverso da quello del tab), corsa (scarpa), camminata (impronte), stretching (tappetino/yoga), meditazione (respiro/figura seduta), diario (quaderno con penna), lettura (libro aperto)

Group B: studio (libri impilati/tocco), lingue (fumetti di dialogo), telefono (smartphone barrato = meno schermo), frutta (mela/foglia), pasti (piatto con posate), caffe (tazzina diversa dal tab), stop (cerchio barrato = niente alcol/fumo/zuccheri), sonno (luna), sole (sole pieno), doccia (soffione con gocce), cane (muso di cane)

Group C: gatto (muso di gatto), pulizia (scopa), spesa (carrello o sacchetto), musica (nota), disegno (pennello/matita), bici (bicicletta), nuoto (onde con testa/occhialini), piante (vaso con foglie), soldi (salvadanaio/moneta), mail (busta), chiamata (cornetta)

## Output

Write exactly one file at the path given in your task, containing only:

```
window.HABIT_ICONS = window.HABIT_ICONS || {};
window.HABIT_ICONS['<ID>'] = {
  denti: { label: 'Denti', svg: '<inner markup>' },
  ...
};
```

Use single quotes outside, double quotes inside the markup. Then reply with one line per icon (max 8 words each).
