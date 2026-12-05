// Test di src/lib/router.js: barra con Flow al centro, #/calendario dentro Pianifica.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAIN_ROUTES, MORE_ROUTES, parseHash, navLayout } from '../src/lib/router.js';

test('barra: Oggi · Pianifica · [Flow] · Discover · Allenamento, niente menu del tondo', () => {
  assert.deepEqual(MAIN_ROUTES, ['oggi', 'pianifica', 'discover', 'allenamento']);
  assert.deepEqual(MORE_ROUTES, []);
  assert.deepEqual(navLayout(() => true), { main: ['oggi', 'pianifica', 'discover', 'allenamento'], flow: true, left: 2 });
});

test('moduli spenti: le loro voci spariscono, Flow spento = niente cerchio', () => {
  const off = ids => r => !ids.includes(r);
  assert.deepEqual(navLayout(off(['flow'])), { main: ['oggi', 'pianifica', 'discover', 'allenamento'], flow: false, left: 2 });
  assert.deepEqual(navLayout(off(['discover', 'allenamento'])), { main: ['oggi', 'pianifica'], flow: true, left: 2 });
  assert.deepEqual(navLayout(off(['discover', 'allenamento', 'flow'])), { main: ['oggi', 'pianifica'], flow: false, left: 2 });
});

test('#/calendario apre Pianifica (vista Calendario), i parametri non contano', () => {
  assert.equal(parseHash('#/calendario'), 'pianifica');
  assert.equal(parseHash('#/flow?scrivi=1'), 'flow');
  assert.equal(parseHash('#/boh'), 'oggi');
});

test('vista di Pianifica: #/calendario → Calendario, se no Calendario solo a rito fatto; toggle', async () => {
  const { vista, vistaIniziale, setVista, toggleVista } = await import('../src/lib/pianifica-vista.js');
  const { get } = await import('svelte/store');
  assert.equal(vistaIniziale('#/calendario', false), 'cal');
  assert.equal(vistaIniziale('#/calendario?d=2026-12-05', false), 'cal');
  assert.equal(vistaIniziale('#/pianifica', false), 'rito');
  assert.equal(vistaIniziale('#/pianifica'), 'rito'); // rito di oggi già fatto: resta Rito
  assert.equal(vistaIniziale('', false), 'rito');
  setVista('rito'); toggleVista(); assert.equal(get(vista), 'cal');
  toggleVista(); assert.equal(get(vista), 'rito');
});
