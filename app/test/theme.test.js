// Test di src/lib/theme.js: tema salvato, risoluzione di Automatico, Focus sopra il tema.
import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get } from 'svelte/store';
import { theme, setTheme, initTheme, setFocus, setFocusAvailable, focus, focusAvailable, FOCUS_LS, FOCUS_AVAIL_LS,
  normalizeTheme, resolveTheme, DEFAULT_THEME } from '../src/lib/theme.js';

test('normalizeTheme e resolveTheme', () => {
  assert.equal(DEFAULT_THEME, 'auto');
  assert.equal(normalizeTheme('boh'), 'auto');
  assert.equal(normalizeTheme('dark'), 'dark');
  assert.equal(resolveTheme('auto', true), 'dark');
  assert.equal(resolveTheme('auto', false), 'light');
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('dark', false), 'dark');
});

test('setTheme salva in dayflow_theme, aggiorna lo store e initTheme lo rilegge', () => {
  setTheme('dark');
  assert.equal(localStorage.getItem('dayflow_theme'), 'dark');
  assert.equal(get(theme), 'dark');
  setTheme('light');
  assert.equal(initTheme(), 'light');
  localStorage.setItem('dayflow_theme', 'strano');
  assert.equal(initTheme(), 'auto');
});

test('data-mode: tema scuro o Focus; data-focus solo col Focus', () => {
  setFocusAvailable(true);
  const prev = globalThis.document;
  const el = { dataset: {} };
  const meta = { content: '', setAttribute(k, v) { this[k] = v; } };
  globalThis.document = { documentElement: el, querySelector: () => meta };
  setTheme('light');
  assert.equal(el.dataset.mode, undefined);
  setFocus(true);
  assert.equal(el.dataset.mode, 'dark');
  assert.equal('focus' in el.dataset, true);
  setFocus(false);
  assert.equal(el.dataset.mode, undefined);
  setTheme('dark');
  assert.equal(el.dataset.mode, 'dark');
  assert.equal('focus' in el.dataset, false);
  assert.equal(meta.content, '#000000');
  setTheme('light');
  assert.equal(meta.content, '#f3c7a6');
  setTheme('auto');
  globalThis.document = prev;
});

test('modalità Focus spenta di default: il Focus salvato non si accende', () => {
  localStorage.removeItem(FOCUS_AVAIL_LS);
  localStorage.setItem(FOCUS_LS, '1');
  initTheme();
  assert.deepEqual([get(focusAvailable), get(focus)], [false, false]);
  assert.equal(setFocus(true), false);
});

test('Focus: salvato in dayflow_focus_nuova, letto anche nel vecchio formato true', () => {
  assert.equal(FOCUS_LS, 'dayflow_focus_nuova');
  setFocusAvailable(true);
  setFocus(true);
  assert.equal(localStorage.getItem(FOCUS_LS), '1');
  assert.equal(get(focus), true);
  setFocus(false);
  assert.equal(localStorage.getItem(FOCUS_LS), '0');
  localStorage.setItem(FOCUS_LS, 'true');
  initTheme();
  assert.equal(get(focus), true);
  setFocus(false);
});

test('modalità Focus non disponibile: spegne il Focus e lo tiene spento', () => {
  setFocusAvailable(true);
  setFocus(true);
  setFocusAvailable(false);
  assert.equal(localStorage.getItem(FOCUS_AVAIL_LS), '0');
  assert.deepEqual([get(focusAvailable), get(focus)], [false, false]);
  assert.equal(setFocus(true), false);
  localStorage.setItem(FOCUS_LS, '1');
  initTheme();
  assert.equal(get(focus), false);
  setFocusAvailable(true);
  initTheme();
  assert.deepEqual([get(focusAvailable), get(focus)], [true, true]);
  setFocus(false);
});
