<script>
  // Foglio degli argomenti di Discover: elenco, aggiungi, togli. Nella versione sviluppatore (DEV_TOOLS, lib/features.js)
  // anche ✎ su ogni riga (editor in linea: nome, emoji, cosa privilegiare/escludere, zona propria, livello) e
  // "Crea da una frase" in fondo (Gemini prepara una bozza, che si rivede nello stesso editor prima di salvarla).
  // Il resto delle impostazioni Discover sta in Impostazioni → Discover (screens/impostazioni/PageDiscover.svelte).
  import { t } from '../../i18n/index.js';
  import { toast } from '../../lib/toast.js';
  import { DEV_TOOLS } from '../../lib/features.js';
  import { disc, addTopic, removeTopic, updateTopic, topicFromPhrase, AREAS } from '../../lib/discover-data.js';
  import BottomSheet from '../../components/ui/BottomSheet.svelte';
  import Icon from '../../components/Icon.svelte';

  let { open = $bindable(false) } = $props();
  let label = $state('');
  let emoji = $state('');
  let err = $state('');
  // editor: { id ('__draft' = bozza da una frase), label, emoji, focus, exclude, area ('' = come le altre), level }
  let ed = $state(null);
  let phrase = $state('');
  let busy = $state(false);

  function add(e) {
    e.preventDefault();
    const r = addTopic(label, emoji);
    if (!r.ok) { err = t(r.error === 'max' ? 'discover.topicsMax' : 'discover.topicsEmpty'); return; }
    err = ''; label = ''; emoji = '';
    toast(t('discover.topicAdded'), 1800);
  }
  function remove(tp) {
    if (!removeTopic(tp.id)) { toast(t('discover.topicsLast'), 2000); return; }
    if (ed && ed.id === tp.id) ed = null;
    toast(t('discover.topicRemoved', { name: tp.label }), 1800);
  }
  function edit(tp) {
    err = '';
    ed = { id: tp.id, label: tp.label, emoji: tp.emoji, focus: tp.focus || '', exclude: tp.exclude || '', area: tp.area || '', level: tp.level || 'divulgativo' };
  }
  function save(e) {
    e.preventDefault();
    if (!ed || !ed.label.trim()) { err = t('discover.topicsEmpty'); return; }
    const f = { label: ed.label, emoji: ed.emoji, focus: ed.focus, exclude: ed.exclude, area: ed.area || null, level: ed.level };
    if (ed.id === '__draft') {
      const r = addTopic(f.label, f.emoji, { focus: f.focus, exclude: f.exclude, area: f.area, level: f.level });
      if (!r.ok) { err = t(r.error === 'max' ? 'discover.topicsMax' : 'discover.topicsEmpty'); return; }
      phrase = '';
    } else if (!updateTopic(ed.id, f)) { ed = null; return; }
    err = ''; ed = null;
    toast(t('discover.set.topicSaved'), 1800);
  }
  async function fromPhrase(e) {
    e.preventDefault();
    if (busy) return;
    busy = true; err = '';
    const r = await topicFromPhrase(phrase);
    busy = false;
    if (!r.ok) { err = t(r.error.key, r.error.params); return; }
    const d = r.draft;
    ed = { id: '__draft', label: d.label, emoji: d.emoji, focus: d.focus, exclude: d.exclude, area: d.area || '', level: d.level };
  }
</script>

{#snippet editor()}
  <form class="ed" onsubmit={save} autocomplete="off">
    <div class="row2">
      <label class="f e2"><span>{t('discover.set.emoji')}</span><input type="text" bind:value={ed.emoji} maxlength="4" /></label>
      <label class="f grow"><span>{t('discover.set.name')}</span><input type="text" bind:value={ed.label} maxlength="24" /></label>
    </div>
    <label class="f"><span>{t('discover.set.focus')}</span><textarea rows="2" maxlength="300" bind:value={ed.focus}></textarea></label>
    <label class="f"><span>{t('discover.set.exclude')}</span><textarea rows="2" maxlength="300" bind:value={ed.exclude}></textarea></label>
    <div class="row2">
      <label class="f grow"><span>{t('discover.set.topicArea')}</span>
        <select bind:value={ed.area}>
          <option value="">{t('discover.set.areaDefault')}</option>
          {#each AREAS as a}<option value={a}>{t('discover.set.areas.' + a)}</option>{/each}
        </select>
      </label>
      <label class="f grow"><span>{t('discover.set.level')}</span>
        <select bind:value={ed.level}>
          <option value="divulgativo">{t('discover.set.levels.divulgativo')}</option>
          <option value="tecnico">{t('discover.set.levels.tecnico')}</option>
        </select>
      </label>
    </div>
    <div class="btns">
      <button type="button" class="ghost" onclick={() => { ed = null; err = ''; }}>{t('discover.set.cancel')}</button>
      <button type="submit" class="go" disabled={!ed.label.trim()}>{t('discover.set.save')}</button>
    </div>
  </form>
{/snippet}

<BottomSheet bind:open label={t('discover.topicsTitle')} height="auto">
  <h2>{t('discover.topicsTitle')}</h2>
  <ul class="list">
    {#each $disc.topics as tp (tp.id)}
      <li>
        <div class="line">
          <span class="em" aria-hidden="true">{tp.emoji}</span>
          <span class="nm">{tp.label}</span>
          {#if DEV_TOOLS}
            <button type="button" class="rm" aria-label={t('discover.set.edit', { name: tp.label })} aria-expanded={ed?.id === tp.id}
              onclick={() => (ed?.id === tp.id ? (ed = null) : edit(tp))}>
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></svg>
            </button>
          {/if}
          <button type="button" class="rm" aria-label={t('discover.topicRemove', { name: tp.label })} onclick={() => remove(tp)}><Icon name="close" size={18} /></button>
        </div>
        {#if ed && ed.id === tp.id}{@render editor()}{/if}
      </li>
    {/each}
  </ul>
  <form class="add" onsubmit={add} autocomplete="off">
    <input class="e" type="text" bind:value={emoji} maxlength="4" placeholder="✦" aria-label={t('discover.topicEmoji')} />
    <input class="l" type="text" bind:value={label} maxlength="24" placeholder={t('discover.topicNew')} aria-label={t('discover.topicNew')} enterkeyhint="done" />
    <button type="submit" class="go" disabled={!label.trim()}>{t('discover.topicAdd')}</button>
  </form>
  {#if DEV_TOOLS}
    <form class="phrase" onsubmit={fromPhrase} autocomplete="off">
      <label class="f"><span>{t('discover.set.phrase')}</span>
        <textarea rows="2" maxlength="300" bind:value={phrase} placeholder={t('discover.set.phraseHint')}></textarea>
      </label>
      <button type="submit" class="go" disabled={busy || !phrase.trim()}>{busy ? t('discover.set.phraseBusy') : t('discover.set.phraseGo')}</button>
    </form>
    {#if ed && ed.id === '__draft'}{@render editor()}{/if}
  {/if}
  {#if err}<p class="err" role="alert">{err}</p>{/if}
  <p class="foot">{t('discover.topicsFoot')}</p>
</BottomSheet>

<style>
  h2 { font: 400 26px/1.15 var(--serif); letter-spacing: -.5px; margin: 0 0 8px; }
  .list { list-style: none; margin: 0; padding: 0; }
  li { border-bottom: 1px solid var(--line); }
  .line { display: flex; align-items: center; gap: 6px; min-height: 52px; }
  .em { width: 28px; text-align: center; font-size: 20px; }
  .nm { flex: 1; font-size: 16px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rm { width: 44px; height: 44px; display: grid; place-items: center; color: var(--ink3); border-radius: 50%; }
  .rm:hover, .rm:focus-visible { color: var(--alert); background: var(--tile); }
  .add { display: flex; gap: 8px; margin-top: 16px; }
  .add input { height: 46px; border: 0; border-radius: 999px; background: var(--tile); color: var(--ink); font: 400 15px var(--sans); padding: 0 16px; outline: none; min-width: 0; }
  .add input:focus { box-shadow: 0 0 0 2px var(--acc-soft); }
  .e { width: 56px; text-align: center; padding: 0 !important; flex: none; }
  .l { flex: 1; }
  .go { flex: none; min-height: 46px; padding: 0 18px; border-radius: 999px; background: var(--ink); color: var(--paper); font: 600 14px var(--sans); }
  .go:disabled { opacity: .45; }
  .ghost { min-height: 46px; padding: 0 18px; border-radius: 999px; background: var(--tile); color: var(--ink); font: 600 14px var(--sans); }
  .ed, .phrase { display: flex; flex-direction: column; gap: 10px; padding: 12px 0 16px; }
  .phrase { margin-top: 18px; padding-bottom: 0; }
  .phrase .go { align-self: flex-end; }
  .row2 { display: flex; gap: 10px; }
  .grow { flex: 1; min-width: 0; }
  .e2 { width: 64px; flex: none; }
  .f { display: flex; flex-direction: column; gap: 4px; }
  .f > span { font: 600 12px var(--sans); color: var(--ink2); padding-left: 4px; }
  .f input, .f textarea, .f select {
    border: 0; border-radius: 14px; background: var(--tile); color: var(--ink); font: 400 15px var(--sans);
    padding: 11px 14px; outline: none; min-width: 0; min-height: 44px; resize: vertical;
  }
  .e2 input { text-align: center; padding: 11px 4px; }
  .f input:focus, .f textarea:focus, .f select:focus { box-shadow: 0 0 0 2px var(--acc-soft); }
  .btns { display: flex; justify-content: flex-end; gap: 8px; }
  .err { color: var(--alert); font-size: 13px; margin: 8px 4px 0; }
  .foot { color: var(--ink3); font-size: 13px; line-height: 1.45; margin: 14px 4px 0; }
</style>
