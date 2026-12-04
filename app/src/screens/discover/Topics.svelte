<script>
  // Foglio minimo degli argomenti di Discover: elenco, aggiungi, togli. Il resto delle impostazioni Discover
  // (area, profilo, preferenze, storie seguite, modello, voce) resta nella vecchia app: vedi docs/ui-nuova-giro3-discover.md.
  import { t } from '../../i18n/index.js';
  import { toast } from '../../lib/toast.js';
  import { disc, addTopic, removeTopic } from '../../lib/discover-data.js';
  import BottomSheet from '../../components/ui/BottomSheet.svelte';
  import Icon from '../../components/Icon.svelte';

  let { open = $bindable(false) } = $props();
  let label = $state('');
  let emoji = $state('');
  let err = $state('');

  function add(e) {
    e.preventDefault();
    const r = addTopic(label, emoji);
    if (!r.ok) { err = t(r.error === 'max' ? 'discover.topicsMax' : 'discover.topicsEmpty'); return; }
    err = ''; label = ''; emoji = '';
    toast(t('discover.topicAdded'), 1800);
  }
  function remove(tp) {
    if (!removeTopic(tp.id)) { toast(t('discover.topicsLast'), 2000); return; }
    toast(t('discover.topicRemoved', { name: tp.label }), 1800);
  }
</script>

<BottomSheet bind:open label={t('discover.topicsTitle')} height="auto">
  <h2>{t('discover.topicsTitle')}</h2>
  <ul class="list">
    {#each $disc.topics as tp (tp.id)}
      <li>
        <span class="em" aria-hidden="true">{tp.emoji}</span>
        <span class="nm">{tp.label}</span>
        <button type="button" class="rm" aria-label={t('discover.topicRemove', { name: tp.label })} onclick={() => remove(tp)}><Icon name="close" size={18} /></button>
      </li>
    {/each}
  </ul>
  <form class="add" onsubmit={add} autocomplete="off">
    <input class="e" type="text" bind:value={emoji} maxlength="4" placeholder="✦" aria-label={t('discover.topicEmoji')} />
    <input class="l" type="text" bind:value={label} maxlength="24" placeholder={t('discover.topicNew')} aria-label={t('discover.topicNew')} enterkeyhint="done" />
    <button type="submit" class="go" disabled={!label.trim()}>{t('discover.topicAdd')}</button>
  </form>
  {#if err}<p class="err" role="alert">{err}</p>{/if}
  <p class="foot">{t('discover.topicsFoot')}</p>
</BottomSheet>

<style>
  h2 { font: 400 26px/1.15 var(--serif); letter-spacing: -.5px; margin: 0 0 8px; }
  .list { list-style: none; margin: 0; padding: 0; }
  li { display: flex; align-items: center; gap: 10px; min-height: 52px; border-bottom: 1px solid var(--line); }
  .em { width: 28px; text-align: center; font-size: 20px; }
  .nm { flex: 1; font-size: 16px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rm { width: 44px; height: 44px; display: grid; place-items: center; color: var(--ink3); border-radius: 50%; }
  .rm:hover, .rm:focus-visible { color: var(--alert); background: var(--tile); }
  .add { display: flex; gap: 8px; margin-top: 16px; }
  .add input { height: 46px; border: 0; border-radius: 999px; background: var(--tile); color: var(--ink); font: 400 15px var(--sans); padding: 0 16px; outline: none; min-width: 0; }
  .add input:focus { box-shadow: 0 0 0 2px var(--acc-soft); }
  .e { width: 56px; text-align: center; padding: 0 !important; flex: none; }
  .l { flex: 1; }
  .go { flex: none; height: 46px; padding: 0 18px; border-radius: 999px; background: var(--ink); color: var(--paper); font: 600 14px var(--sans); }
  .go:disabled { opacity: .45; }
  .err { color: var(--alert); font-size: 13px; margin: 8px 4px 0; }
  .foot { color: var(--ink3); font-size: 13px; line-height: 1.45; margin: 14px 4px 0; }
</style>
