# Brief round 2: redo rejected habit icons

First read BRIEF.md in this folder: same style rules (24×24, stroke 1.7, round caps/joins, `class="fill"` part before the outline, 2–22 padding, simple friendly shapes, readable at 22px).

The user chose 24 icons blind; they are in `scelto.js` (the approved set). Read it: your icons must sit next to these and look like the same family (same weight, size, roundness, amount of detail).

These 9 were rejected: every earlier version (2–3 per icon, from different designers) is in `scartate.json`. Read them and do NOT repeat their idea or composition. The user did not like any, so try a clearly different take.

For each icon in your task draw **2 variants with different concepts** (not the same object with small changes). Ideas per icon (pick or find better):
- viso (skincare/cura del viso): a face with a small sparkle, a dropper bottle, a pump bottle, a mirror
- palestra: a weight plate, a barbell seen from the side, a bench, a flexed arm
- stretching: a figure in a side bend, a yoga block + strap, a spine-like curve, a figure reaching up
- diario (journal): an open notebook with a bookmark ribbon, a pen writing a line, a notebook with a heart
- frutta (frutta e verdura): a carrot, a pear, a cherry pair, a leaf + apple slice
- pasti (healthy meals): a bowl with chopsticks, a bowl with steam, a fork and leaf, a cloche
- cane: a whole small dog sideways, a bone, a leash with a collar, a paw print
- bici: a simpler bicycle (two big wheels, triangle frame), a front wheel + handlebar, a bike helmet
- soldi (risparmio): a piggy bank, a jar with a coin, a stack of coins, a wallet

Before writing, check each path stays inside 2..22 and that shapes do not overlap in odd ways.

## Output
Write exactly one file at the path in your task:
```
window.HABIT_ICONS = window.HABIT_ICONS || {};
window.HABIT_ICONS['<ID>'] = {
  viso_1: { label: 'Viso · contagocce', svg: '...' },
  viso_2: { label: 'Viso · ...', svg: '...' },
  ...
};
```
Single quotes outside, double quotes inside. Reply with one line per variant (max 8 words).
