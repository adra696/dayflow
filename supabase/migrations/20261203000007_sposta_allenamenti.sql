-- DayFlow · Spostare un allenamento a un altro giorno (v40)
-- Da incollare in Dashboard → SQL Editor → Run. Rieseguibile (add column if not exists, drop constraint if exists).
-- Richiede 05-allenamenti.sql già eseguito. Design: docs/allenamenti-design.md §4c.
-- Niente nuove tabelle né policy: righe di workout_sessions come prima (RLS di 05), solo due colonne in più.

-- ── Sessione spostata ─────────────────────────────────────────────────────
-- spostata_a = sul giorno di PARTENZA: la scheda di quel giorno è stata spostata a questa data. La riga non ha
--              esercizi e non è iniziata; per la percentuale conta come il riposo (nessuna voce).
-- spostata_da = sul giorno di ARRIVO: riga non iniziata con la scheda spostata (copia degli esercizi), che prende il
--              posto della scheda di quel giorno solo per quel giorno.
-- "Annulla spostamento" cancella le due righe (l'arrivo solo se non è ancora iniziato).
alter table public.workout_sessions add column if not exists spostata_a date;
alter table public.workout_sessions add column if not exists spostata_da date;
alter table public.workout_sessions drop constraint if exists workout_sessions_spostata_check;
alter table public.workout_sessions add constraint workout_sessions_spostata_check
  check ((spostata_a is null or spostata_a <> data) and (spostata_da is null or spostata_da <> data));

-- Controllo: deve restituire 1 riga con colonne = 2, check_spostata = 1
select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'workout_sessions'
      and column_name in ('spostata_a', 'spostata_da')) as colonne,
  (select count(*) from pg_constraint
    where conrelid = 'public.workout_sessions'::regclass and conname = 'workout_sessions_spostata_check') as check_spostata;
