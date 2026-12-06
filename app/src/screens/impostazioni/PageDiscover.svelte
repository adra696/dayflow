<script>
  // Impostazioni → Discover (docs/superpowers/specs/2026-12-06-impostazioni-discover-design.md).
  // Per tutti: Argomenti (apre il foglio di Discover), Zona, Storie che segui, Fonti nascoste, Cosa ha capito di te
  // (sola lettura) con "Ricomincia da zero". Solo nella versione sviluppatore (DEV_TOOLS): profilo modificabile con
  // Rigenera, liste Di più / Di meno, modello AI, numeri del pool e "Azzera visti".
  // All'apertura allinea feed_settings (syncSettings) e le storie seguite; da disconnessi niente chiamate.
  // feedSettingsView() non è uno store: `rev` si incrementa dopo ogni azione e dopo la sincronizzazione.
  import { onMount } from 'svelte';
  import { t, fmtDate } from '../../i18n/index.js';
  import { toast } from '../../lib/toast.js';
  import { session } from '../../lib/data.js';
  import { DEV_TOOLS } from '../../lib/features.js';
  import {
    disc, AREAS, feedSettingsView, setArea, removePref, unfollowStory, resetTastes, saveProfile, regenProfile,
    listModels, setModel, feedModel, poolStats, clearViewed, loadFollows, syncSettings,
  } from '../../lib/discover-data.js';
  import ListGroup from '../../components/ui/ListGroup.svelte';
  import ListRow from '../../components/ui/ListRow.svelte';
  import ConfirmDialog from '../../components/ui/ConfirmDialog.svelte';
  import Topics from '../discover/Topics.svelte';

  let rev = $state(0);
  const bump = () => { rev++; };
  const logged = $derived(!!$session.user);
  const view = $derived((rev, $disc, feedSettingsView()));
  const stats = $derived((rev, $disc, poolStats()));
  let topicsOpen = $state(false);
  let resetOpen = $state(false);
  let busyId = $state(null);
  let profileText = $state('');
  let regenBusy = $state(false);
  let models = $state(null);       // null = non caricati, [] = errore/vuoto
  let model = $state(feedModel());

  onMount(() => {
    profileText = feedSettingsView().profile;
    if (!logged) return;
    syncSettings().then(() => { bump(); profileText = feedSettingsView().profile; }).catch(() => { });
    loadFollows(true).catch(() => { });
    if (DEV_TOOLS) listModels().then(r => { models = r.ok ? r.models : []; }).catch(() => { models = []; });
  });

  const topicLabel = id => $disc.topics.find(x => x.id === id)?.label || id || '';
  // voci di Di più / Di meno: "argomento:sotto-tema" → "Sotto-tema · Argomento"
  const prefLabel = v => { const i = v.indexOf(':'); return i < 0 ? v : `${v.slice(i + 1)} · ${topicLabel(v.slice(0, i))}`; };
  const untilLabel = f => {
    const d = f.until ? new Date(f.until) : null;
    return d && !isNaN(d) ? t('discover.set.followUntil', { topic: topicLabel(f.topic_id), date: fmtDate(d, { day: 'numeric', month: 'short' }) }) : topicLabel(f.topic_id);
  };
  const topicsSummary = $derived.by(() => {
    const l = $disc.topics.map(x => x.label);
    return l.length > 3 ? l.slice(0, 3).join(', ') + ' ' + t('discover.set.topicsMore', { n: l.length - 3 }) : l.join(', ');
  });

  function pickArea(e) { if (setArea(e.currentTarget.value)) bump(); }
  async function unfollow(f) {
    if (busyId) return;
    busyId = f.id;
    const r = await unfollowStory(f.id);
    busyId = null;
    toast(t(r === 'ok' ? 'discover.set.unfollowDone' : 'discover.set.actionErr'), 1800);
  }
  function showSource(s) { removePref('blockedSources', s); bump(); }
  function dropPref(list, v) { removePref(list, v); bump(); }
  function doReset() { resetTastes(); profileText = ''; bump(); toast(t('discover.set.resetDone'), 1800); }
  function doSaveProfile() { saveProfile(profileText); bump(); toast(t('discover.set.saved'), 1600); }
  async function regen() {
    if (regenBusy) return;
    regenBusy = true;
    const r = await regenProfile();
    regenBusy = false;
    if (!r.ok) { toast(t(r.error.key, r.error.params), 2600); return; }
    profileText = feedSettingsView().profile; bump();
    toast(t('discover.set.regenDone'), 1800);
  }
  function pickModel(e) {
    const v = e.currentTarget.value;
    if (setModel(v)) { model = v; toast(t('discover.set.modelSet', { model: v }), 1600); }
  }
  function resetViewed() { clearViewed(); bump(); toast(t('discover.set.viewedCleared'), 2000); }
</script>

<ListGroup title={t('discover.topicsTitle')}>
  <ListRow title={topicsSummary} chevron onclick={() => (topicsOpen = true)} />
</ListGroup>

{#if !logged}
  <ListGroup><ListRow title={t('discover.set.out')} /></ListGroup>
{:else}
  <ListGroup title={t('discover.set.area')} foot={t('discover.set.areaFoot')}>
    <ListRow title={t('discover.set.area')}>
      {#snippet trailing()}
        <select class="sel" aria-label={t('discover.set.area')} value={view.area} onchange={pickArea}>
          {#each AREAS as a (a)}<option value={a}>{t('discover.set.areas.' + a)}</option>{/each}
        </select>
      {/snippet}
    </ListRow>
  </ListGroup>

  <ListGroup title={t('discover.set.follows')} foot={t('discover.set.followsFoot')}>
    {#each $disc.follows as f (f.id)}
      <ListRow title={f.title || '—'} sub={untilLabel(f)}>
        {#snippet trailing()}
          <button type="button" class="x" aria-label={t('discover.set.unfollow', { title: f.title || '' })} disabled={busyId === f.id} onclick={() => unfollow(f)}>✕</button>
        {/snippet}
      </ListRow>
    {:else}
      <ListRow title={t('discover.set.followsEmpty')} />
    {/each}
  </ListGroup>

  <ListGroup title={t('discover.set.sources')}>
    {#each view.prefs.blockedSources as s (s)}
      <ListRow title={s}>
        {#snippet trailing()}
          <button type="button" class="pill" aria-label={t('discover.set.sourceShowLabel', { name: s })} onclick={() => showSource(s)}>{t('discover.set.sourceShow')}</button>
        {/snippet}
      </ListRow>
    {:else}
      <ListRow title={t('discover.set.none')} />
    {/each}
  </ListGroup>

  <ListGroup title={t('discover.set.profile')}>
    {#if !DEV_TOOLS}
      <div class="lrow prof">{view.profile || t('discover.set.profileEmpty')}</div>
    {/if}
    <ListRow title={t('discover.set.reset')} tone="danger" onclick={() => (resetOpen = true)} />
  </ListGroup>

  {#if DEV_TOOLS}
    <h3 class="dev">{t('discover.set.dev')}</h3>
    <ListGroup title={t('discover.set.profileEdit')} foot={t(view.profileManual ? 'discover.set.profileManual' : 'discover.set.profileAuto')}>
      <div class="lrow ta">
        <textarea rows="6" maxlength="1500" bind:value={profileText} aria-label={t('discover.set.profileEdit')} placeholder={t('discover.set.profileEmpty')}></textarea>
        <div class="btns">
          <button type="button" class="pill" disabled={regenBusy} onclick={regen}>{regenBusy ? t('discover.set.regenBusy') : t('discover.set.regen')}</button>
          <button type="button" class="pill dark" onclick={doSaveProfile}>{t('discover.set.save')}</button>
        </div>
      </div>
    </ListGroup>

    {#each [['moreSub', 'discover.set.more'], ['lessSub', 'discover.set.less']] as [list, key] (list)}
      <ListGroup title={t(key)}>
        {#each view.prefs[list] as v (v)}
          <ListRow title={prefLabel(v)}>
            {#snippet trailing()}
              <button type="button" class="x" aria-label={t('discover.set.removeItem', { name: prefLabel(v) })} onclick={() => dropPref(list, v)}>✕</button>
            {/snippet}
          </ListRow>
        {:else}
          <ListRow title={t('discover.set.none')} />
        {/each}
      </ListGroup>
    {/each}

    <ListGroup title={t('discover.set.model')} foot={models && !models.length ? t('discover.set.modelsErr') : ''}>
      <ListRow title={t('discover.set.model')}>
        {#snippet trailing()}
          <select class="sel" aria-label={t('discover.set.model')} value={model} onchange={pickModel}>
            {#if !models || !models.some(m => m.id === model)}<option value={model}>{model}</option>{/if}
            {#each models || [] as m (m.id)}<option value={m.id}>{m.id}</option>{/each}
          </select>
        {/snippet}
      </ListRow>
    </ListGroup>

    <ListGroup title={t('discover.set.pool')} foot={t('discover.set.devFoot')}>
      <ListRow title={t('discover.set.poolStats', stats)} />
      <ListRow title={t('discover.set.clearViewed')} tone="acc" onclick={resetViewed} />
    </ListGroup>
  {/if}
{/if}

<Topics bind:open={topicsOpen} />
<ConfirmDialog bind:open={resetOpen} title={t('discover.set.resetTitle')} message={t('discover.set.resetBody')}
  confirmLabel={t('discover.set.resetOk')} cancelLabel={t('discover.set.cancel')} onconfirm={doReset} />

<style>
  .sel {
    font: 500 16px var(--sans); color: var(--ink); background: var(--paper); border: 1px solid var(--line);
    border-radius: 10px; min-height: 44px; padding: 0 10px; max-width: 55%;
  }
  .x { width: 44px; height: 44px; flex: none; display: grid; place-items: center; border-radius: 50%; color: var(--ink3); font-size: 16px; }
  .x:hover, .x:focus-visible { color: var(--alert); background: var(--tile); }
  .x:disabled { opacity: .4; }
  .pill { min-height: 44px; padding: 0 16px; border-radius: 999px; background: var(--tile); color: var(--ink); font: 600 14px var(--sans); flex: none; }
  .pill.dark { background: var(--ink); color: var(--paper); }
  .pill:disabled { opacity: .5; }
  .prof { padding: 12px 0; font-size: 15px; line-height: 1.5; color: var(--ink2); white-space: pre-wrap; }
  .ta { display: flex; flex-direction: column; gap: 10px; padding: 10px 0; }
  .ta textarea {
    border: 0; border-radius: 14px; background: var(--tile); color: var(--ink); font: 400 15px/1.45 var(--sans);
    padding: 12px 14px; outline: none; resize: vertical; min-height: 120px;
  }
  .ta textarea:focus { box-shadow: 0 0 0 2px var(--acc-soft); }
  .btns { display: flex; justify-content: flex-end; gap: 8px; }
  .dev { font: 600 13px var(--sans); letter-spacing: .06em; text-transform: uppercase; color: var(--acc); margin: 26px 4px 4px; }
</style>
