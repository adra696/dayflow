<script>
  // Aspetto: solo l'accento (niente temi scuri).
  import { t } from '../../i18n/index.js';
  import ListGroup from '../../components/ui/ListGroup.svelte';
  import AccentPicker from '../../components/AccentPicker.svelte';
</script>

<ListGroup title={t('impostazioni.aspetto.group')} foot={t('impostazioni.aspetto.foot')}>
  <AccentPicker />
</ListGroup>
