# Brief: icone del saluto (DayFlow, schermata Oggi)

You are designing 4 small SVG line icons that sit right after the greeting title at the top of the "Oggi" screen of DayFlow, a calm habit-tracker PWA (Italian UI). They replace the text symbols ☀︎ and ☾. Do NOT use skills, MCP tools or any browser. Write only your one output file.

## Context

The title is set in Fraunces (serif), 38px, colour `--ink` (#2b211c dark brown) on a warm peach dawn gradient. The icon follows the text on the same line, about as tall as the capital letters (rendered at ~28px). Examples: "Buongiorno ☀︎", "Buon pomeriggio", "Buonasera ☾", "Buonanotte ☾".

## The 4 icons (one per time of day)

- `mattina` (05:00–11:59, "Buongiorno"): rising sun, low on the horizon
- `pomeriggio` (12:00–17:59, "Buon pomeriggio"): full high sun
- `sera` (18:00–22:59, "Buonasera"): setting sun / dusk (clearly different from mattina: e.g. a sun sinking, half below the horizon, a downward hint, or sun + first moon)
- `notte` (23:00–04:59, "Buonanotte"): moon (crescent), optionally with one small star

The four must read as ONE family: same proportions, same horizon line where used, same ray length.

## Style (must match the app's "Alba" icon set)

- viewBox 0 0 24 24, stroke="currentColor", stroke-width 1.7, round caps and joins, fill none. These attributes are on the parent `<svg>`: you write only the inner elements.
- ~2px padding (content within 2..22). Simple, friendly, rounded; 2–6 elements; readable at 24px. No text, no tiny details.
- Optional soft part: an element with `class="fill"` (closed shape placed BEFORE its outline) that is drawn as a 22% tint of the ink colour. Use it on the sun disc / moon body if it helps.
- Small solid dots allowed: `fill="currentColor" stroke="none"`.
- Check arc math carefully (coordinates inside 24×24, arcs that actually close).

Existing examples (inner markup):

```
oggi tab (sun on horizon): <path class="fill" d="M6.5 15a5.5 5.5 0 0 1 11 0z"/><path d="M6.5 15a5.5 5.5 0 0 1 11 0M3 15h18M8 19h8M12 4.5v1.5M5.6 7.6l1.1 1.1M18.4 7.6l-1.1 1.1"/>
tazza: <path class="fill" d="M4.5 9.5h11v4.5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M4.5 9.5h11v4.5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM15.5 10.5h1.3a2.6 2.6 0 0 1 0 5.2h-1.6M8 3.5c-.9 1 .9 2 0 3M12 3.5c-.9 1 .9 2 0 3M3.5 21h13"/>
```

## Output

Produce TWO complete families (variant 1 and variant 2, different ideas, not small tweaks). Write exactly one file at the path given in your task, containing only:

```
window.SALUTO = window.SALUTO || {};
window.SALUTO['<ID>_1'] = {
  mattina: '<inner markup>',
  pomeriggio: '<inner markup>',
  sera: '<inner markup>',
  notte: '<inner markup>',
};
window.SALUTO['<ID>_2'] = { ... };
```

Single quotes outside, double quotes inside the markup. Then reply with one line per family (max 12 words).
