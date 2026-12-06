# Handoff 2 dic 2026 — Nuova UI (spike)

## Dove siamo
Rifacimento UI passo passo con l'utente, tramite spike usa-e-getta in `spike/` (dati finti, nessun tocco al codice dell'app, non committati). Demo servita da `.claude/launch.json` → `dayflow-static` (porta 8765), aperta nel pannello browser.

**Prossima sessione: iniziare da Discover** (richiesta esplicita dell'utente).

## Metodo di lavoro (preferenze utente)
- Passo passo insieme, niente autonomia: proporre 2-3 opzioni concrete, aspettare l'ok, poi demo.
- Il codice lo scrivono i subagent: **sonnet** se il lavoro è facile, **opus effort medium** se tocca altre parti. Claude orchestra e verifica.
- Browser: una scheda è dell'utente (in primo piano, non toccarla); Claude/subagent verificano in una scheda propria (in background). Nelle schede in background le animazioni WAAPI non finiscono da sole → `document.getAnimations().forEach(a=>a.finish())`.
- Risposte in italiano, brevi. Commit/push solo se chiesto.

## Schermate fatte (design system "A4")
Token colore alba/terracotta, Fraunces 400/500 per titoli e numeri, Inter per il resto, fascia alba + foglio chiaro (raggio 28), barra in basso a capsula in vetro + tondo per le schermate extra, icone a doppio tono, barra di stato iOS simulata, telefono 390×800 a `zoom .7`.

| File | Stato |
|---|---|
| `spike/home.html` | Home A4 finita: saluto in base all'ora, % → focus scuro (tendina dall'alto), spunta tenendo premuto 280 ms, etichette su una riga (% > appuntamento > allenamento), banda compatta a capsula che compare con lo scroll, cose "In più" oltre le tre, niente priorità. |
| `spike/pianifica.html` | Pianifica finita: rituale a passi (tre cose → abitudini da saltare → impegni → Pronto/riepilogo), menu settimana a chip + mese a tendina (come Calendario), "Rimaste da ieri", dopo le 18 "Prepara domani", impegni con eventi calendario + allenamento e "Sposta a…", "+ Aggiungi un'altra" solo con le tre compilate (max 7), riepilogo senza buchi di numerazione. |
| `spike/calendario.html` | Calendario scelto = C3 (settimana a chip, trascina giù la fascia → mese, timeline del giorno, ricorrenti/allenamento attenuati, pallini solo per eventi veri). `calendario-c1/c2/c3.html` = varianti di riferimento. |
| `spike/impostazioni.html` | Prima demo appena fatta, **da rivedere con l'utente**: pagina principale profilo + 4 riquadri, sottopagine a lista iOS, Aspetto = solo scelta accento (temi scuri eliminati, modalità scura rimandata). |
| `spike/home-varianti.html`, `spike/home-a4-prima.html` | Backup storici. |

Dettagli completi delle decisioni: memoria `project_nuova_ui.md`.

## Da fare
1. **Discover** (prossima): proporre idee nello stile A4, poi spike.
2. Rivedere Impostazioni con l'utente; poi Allenamento in corso, Coach, eventuali altre.
3. Poi migrazione nel codice vero. Proposta approvata in linea di principio:
   - opus scrive un piano di migrazione;
   - opus fa le parti strutturali: cose da fare da 3 fisse a max 7 (sync, `calcPct`, test), rimozione di `altaPriorita` e del banner, Pianifica a passi, mese a tendina, barra e lanciatore, temi → accento;
   - sonnet riveste i CSS schermata per schermata partendo dagli spike, e verifica.
