<script>
  // Sezione "Card di Flow" di #/prova: le card che il backend non dà ancora, con dati finti (spike/agente-a2.html):
  // impegno con data grande + Annulla 5 s, spostamento con Annulla 5 s, proposta con righe spuntabili e
  // "Applica (n)", numeri della settimana. Più le card delle azioni di oggi (dal backend del Coach).
  // "Ricomincia" ricrea tutto (timer di Annulla compresi).
  import { t } from '../../i18n/index.js';
  import { toast } from '../../lib/toast.js';
  import { todayStr, offsetDate } from '../../lib/data.js';
  import { actionCard } from '../../lib/flow-data.js';
  import ActionCard from './ActionCard.svelte';
  import EventCard from './EventCard.svelte';
  import ProposalCard from './ProposalCard.svelte';
  import WeekCard from './WeekCard.svelte';

  let round = $state(0);
  const today = todayStr();
  const tomorrow = offsetDate(today, 1);
  const tip = $derived.by(() => {
    const kg = t('provaFlow.tipKg');
    const [before, after = ''] = t('provaFlow.tip', { kg: '\u0000' }).split('\u0000');
    return { before, strong: kg, after };
  });
  const undone = () => toast(t('flow.card.undoneToast'));
  const real = [
    { tipo: 'proposta', id: 'p', titolo: 'Gambe e core' },
    { tipo: 'cardio', op: 'previsto', id: 'c', data: offsetDate(today, 2), titolo: 'Corsa' },
    { tipo: 'nota', op: 'salvata', id: 'n', titolo: 'Spalla destra' },
  ].map(a => actionCard(a, today));
</script>

<p class="hint">{t('provaFlow.hint')}</p>
{#key round}
  <div class="cards">
    <EventCard ds={tomorrow} title={t('provaFlow.impegno')} sub={t('provaFlow.impegnoOra')} onundo={undone} />
    <ActionCard card={actionCard({ tipo: 'spostamento', id: '', da: today, a: tomorrow, titolo: t('provaFlow.move') }, today, { allenamenti: false })}
      undoMs={5000} onundo={undone} />
    <ProposalCard title={t('provaFlow.propTitle')} doneTitle={t('provaFlow.propDone')}
      items={[t('provaFlow.prop1'), t('provaFlow.prop2'), t('provaFlow.prop3')]}
      onapply={() => toast(t('provaFlow.propDone'))} onno={() => toast(t('provaFlow.propNo'))} onundo={undone} />
    <WeekCard stats={[{ n: '3/4', l: t('provaFlow.w1') }, { n: '+6%', l: t('provaFlow.w2') }, { n: '62,5', l: t('provaFlow.w3') }]}
      {tip} cta={t('provaFlow.cta')} oncta={() => toast(t('provaFlow.ctaToast'))} />
    {#each real as c, i (i)}<ActionCard card={c} />{/each}
  </div>
{/key}
<button class="again" type="button" onclick={() => round++}>{t('provaFlow.reset')}</button>

<style>
  .hint { font-size: 13px; color: var(--ink2); margin: -4px 0 12px; }
  .cards { display: flex; flex-direction: column; gap: 10px; }
  .again { margin-top: 12px; min-height: 44px; padding: 0 12px; color: var(--acc); font: 500 15px var(--sans); border-radius: var(--r-full); }
  .again:active { background: var(--tile); }
</style>
