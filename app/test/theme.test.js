// Test di src/lib/theme.js: tema salvato, risoluzione di Automatico, Focus sopra il tema.
import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get } from 'svelte/store';
import { theme, setTheme, initTheme, setFocusMode, normalizeTheme, resolveTheme, DEFAULT_THEME } from '../src/lib/theme.js';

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
  const prev = globalThis.document;
  const el = { dataset: {} };
  const meta = { content: '', setAttribute(k, v) { this[k] = v; } };
  globalThis.document = { documentElement: el, querySelector: () => meta };
  setTheme('light');
  assert.equal(el.dataset.mode, undefined);
  setFocusMode(true);
  assert.equal(el.dataset.mode, 'dark');
  assert.equal('focus' in el.dataset, true);
  setFocusMode(false);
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
