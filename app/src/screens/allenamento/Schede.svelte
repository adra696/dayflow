<script>
  // Schede: proposte del Coach in alto (nota, Accetta / Scarta), poi le schede attive, poi le archiviate (richiudibili).
  // Tocco su una scheda = editor a tutto schermo (SchedaEditor). "+" nella riga alta (Allenamento.svelte) = nuova scheda.
  // Nessuno spike: stessi valori della Giornata (copertina alba, card --tile r-md, pulsanti 44px, Fraunces per i nomi).
  import { t } from '../../i18n/index.js';
  import { toast } from '../../lib/toast.js';
  import { dataVersion } from '../../lib/data.js';
  import { planLists, nSerie, acceptProposal, discardProposal, wkStatus } from '../../lib/allenamento-data.js';
  import { dayNames } from './fmt.js';
  import Cover from './Cover.svelte';
  import SchedaEditor from './SchedaEditor.svelte';
  import ConfirmDialog from '../../components/ui/ConfirmDialog.svelte';

  let { creating = $bindable(false) } = $props();

  const L = $derived(($dataVersion, planLists()));
  const sync = $derived(($dataVersion, wkStatus()));
  let showArch = $state(false);
  let editId = $state(null);     // id della scheda aperta nell'editor
  let busy = $state('');         // id della proposta in accettazione
  let discard = $state(null);    // proposta da scartare (conferma)

  const editorOpen = $derived(creating || !!editId);
  function closeEditor() { creating = false; editId = null; }

  async function accept(p) {
    if (busy) return;
    busy = p.id;
    const r = await acceptProposal(p.id);
    busy = '';
    if (r && r.ok) toast(t('allenamento.schede.accepted', { name: p.nome }));
    else toast(t('allenamento.schede.acceptErr.' + ((r && r.error) || 'server')));
  }
  function doDiscard() {
    if (!discard) return;
    discardProposal(discard.id);
    toast(t('allenamento.schede.discarded'));
    discard = null;
  }
  const meta = p => [dayNames(p.giorni), t('allenamento.nEx', { count: p.esercizi.length }), t('allenamento.nSets', { count: nSerie(p) })].filter(Boolean).join(' · ');
</script>

<Cover kicker={t('allenamento.schede.kicker')} title={t('allenamento.schede.title')} size="md" />

<main class="sheet">
  {#if sync.missing}
    <p class="note">{t('allenamento.sync.missing')}</p>
  {/if}

  {#if L.proposals.length}
    <h3>{t('allenamento.schede.proposals')}</h3>
    {#each L.proposals as p (p.id)}
      <article class="prop">
        <div class="from">{t('allenamento.schede.fromCoach')}</div>
        <h4>{p.nome}</h4>
        <p class="pm">{meta(p)}</p>
        {#if p.nota_coach}<p class="cn selectable">{p.nota_coach}</p>{/if}
        <ul class="exl">
          {#each p.esercizi as e (e.id)}<li>{e.nome}</li>{/each}
        </ul>
        <div class="pb">
          <button class="acc" type="button" disabled={!!busy} onclick={() => accept(p)}>{busy === p.id ? t('allenamento.schede.accepting') : t('allenamento.schede.accept')}</button>
          <button class="soft" type="button" disabled={!!busy} onclick={() => (discard = p)}>{t('allenamento.schede.discard')}</button>
        </div>
        <button class="lnk" type="button" onclick={() => (editId = p.id)}>{t('allenamento.schede.editFirst')}</button>
      </article>
    {/each}
  {/if}

  <h3>{t('allenamento.schede.active')}</h3>
  {#if L.active.length}
    <div class="list">
      {#each L.active as p (p.id)}
        <button class="card" type="button" onclick={() => (editId = p.id)}>
          <span class="cm">
            <b>{p.nome}</b>
            <span>{meta(p)}</span>
          </span>
          <span class="chev" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7" /></svg></span>
        </button>
      {/each}
    </div>
  {:else}
    <div class="empty">
      <p>{t('allenamento.schede.empty')}</p>
      <button class="acc" type="button" onclick={() => (creating = true)}>{t('allenamento.schede.create')}</button>
    </div>
  {/if}

  {#if L.archived.length}
    <button class="arch" type="button" aria-expanded={showArch} onclick={() => (showArch = !showArch)}>
      <span>{t('allenamento.schede.archived', { count: L.archived.length })}</span>
      <svg class:open={showArch} viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
    </button>
    {#if showArch}
      <div class="list arl">
        {#each L.archived as p (p.id)}
          <button class="card" type="button" onclick={() => (editId = p.id)}>
            <span class="cm"><b>{p.nome}</b><span>{t('allenamento.nEx', { count: p.esercizi.length })}</span></span>
            <span class="chev" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7" /></svg></span>
          </button>
        {/each}
      </div>
    {/if}
  {/if}
</main>

{#if editorOpen}
  <SchedaEditor id={creating ? null : editId} onclose={closeEditor} />
{/if}

<ConfirmDialog open={!!discard} title={t('allenamento.schede.discardTitle')} message={discard ? t('allenamento.schede.discardMsg', { name: discard.nome }) : ''}
  confirmLabel={t('allenamento.schede.discard')} onconfirm={doDiscard} oncancel={() => (discard = null)} />

<style>
  .sheet {
    position: relative; margin-top: calc(-1 * var(--r-lg)); background: var(--paper); border-radius: var(--r-lg) var(--r-lg) 0 0;
    padding: 16px calc(20px + var(--safe-right)) calc(var(--tabbar-gap) + var(--tabbar-h) + 40px) calc(20px + var(--safe-left));
    min-height: 60vh;
  }
  h3 { font: 500 22px var(--serif); margin: 32px 0 12px; }
  h3:first-child, .note + h3 { margin-top: 12px; }
  .note { margin-top: 8px; padding: 12px 16px; border-radius: var(--r-md); background: var(--acc-soft); font: 400 13px/1.45 var(--sans); color: var(--ink); }

  /* proposta del Coach */
  .prop { background: var(--card); border: 1px solid var(--card-edge); border-radius: var(--r-md); padding: 16px 16px 8px; }
  .prop + .prop { margin-top: 12px; }
  .from { font: 600 11px var(--sans); color: var(--acc); text-transform: uppercase; letter-spacing: 1.2px; }
  .prop h4 { font: 500 24px/1.15 var(--serif); letter-spacing: -.4px; margin-top: 4px; overflow-wrap: anywhere; }
  .pm { margin-top: 4px; font: 500 13px var(--sans); color: var(--ink2); }
  .cn { margin-top: 10px; padding: 10px 12px; border-left: 3px solid var(--acc); border-radius: 2px; font: 400 14px/1.5 var(--sans); color: var(--ink); white-space: pre-wrap; overflow-wrap: anywhere; }
  .exl { list-style: none; margin-top: 10px; display: flex; flex-wrap: wrap; gap: 6px; }
  .exl li { padding: 4px 10px; border-radius: var(--r-full); background: var(--paper); font: 500 12px var(--sans); color: var(--ink2); }
  .pb { display: flex; gap: 8px; margin-top: 14px; }
  .pb button { flex: 1; }
  .acc, .soft {
    min-height: 48px; padding: 0 20px; border-radius: 14px; font: 600 15px var(--sans); transition: transform .15s, opacity .2s;
  }
  .acc { background: var(--acc); color: var(--on-acc); }
  .soft { background: var(--paper); color: var(--ink); }
  .acc:active:not(:disabled), .soft:active:not(:disabled) { transform: scale(.97); }
  .acc:disabled, .soft:disabled { opacity: .55; }
  .lnk { display: block; min-height: 44px; margin: 2px auto 0; padding: 0 12px; color: var(--ink2); font: 500 13px var(--sans); }

  /* schede attive / archiviate */
  .list { display: flex; flex-direction: column; gap: 8px; }
  .card {
    display: flex; align-items: center; gap: 12px; width: 100%; min-height: 68px; padding: 12px 12px 12px 16px; text-align: left;
    background: var(--card); border: 1px solid var(--card-edge); border-radius: var(--r-md); color: var(--ink); transition: transform .15s;
  }
  .card:active { transform: scale(.985); }
  .cm { flex: 1; min-width: 0; }
  .cm b { display: block; font: 500 18px var(--serif); letter-spacing: -.2px; overflow-wrap: anywhere; }
  .cm span { display: block; margin-top: 2px; font: 500 12px var(--sans); color: var(--ink2); }
  .chev { color: var(--ink3); flex: none; }
  .arl .card { background: transparent; box-shadow: inset 0 0 0 1.5px var(--line); }
  .arl .cm b { color: var(--ink2); }
  .empty { padding: 4px 0; }
  .empty p { font: 400 19px/1.35 var(--serif); color: var(--ink2); margin-bottom: 14px; }

  .arch {
    display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 48px; margin-top: 28px; padding: 0 4px;
    font: 500 15px var(--sans); color: var(--ink2);
  }
  .arch svg { transition: transform .2s var(--ease-out); }
  .arch svg.open { transform: rotate(180deg); }
</style>
