-- DayFlow · Coach con più poteri + cardio previsto (v39)
-- Da incollare in Dashboard → SQL Editor → Run. Rieseguibile (add column if not exists, drop constraint if exists).
-- Richiede 05-allenamenti.sql già eseguito. Design: docs/allenamenti-design.md §4b.
-- Niente nuove tabelle né policy: il Coach scrive con il JWT dell'utente, quindi bastano le RLS di 05.

-- ── 1. Cardio: svolto o previsto ──────────────────────────────────────────
-- stato: 'fatto'    = attività svolta (tutte le righe esistenti, default)
--        'previsto' = pianificata per quel giorno ("Pianifica cardio" in app o pianifica_cardio del Coach);
--                     con "Fatto" la stessa riga diventa 'fatto' con i valori reali. Non conta nello Storico.
alter table public.cardio_logs add column if not exists stato text not null default 'fatto';
alter table public.cardio_logs drop constraint if exists cardio_logs_stato_check;
alter table public.cardio_logs add constraint cardio_logs_stato_check check (stato in ('fatto', 'previsto'));

-- ── 2. Cardio: fonte 'coach' (registra_cardio / pianifica_cardio) ─────────
-- Il check creato in linea da 05 si chiama cardio_logs_fonte_check (nome di default di Postgres).
alter table public.cardio_logs drop constraint if exists cardio_logs_fonte_check;
alter table public.cardio_logs add constraint cardio_logs_fonte_check check (fonte in ('app', 'salute', 'coach'));

-- Controllo: deve restituire 1 riga con colonna_stato = 1, check_stato = 1, fonte_coach = 1
select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'cardio_logs' and column_name = 'stato') as colonna_stato,
  (select count(*) from pg_constraint
    where conrelid = 'public.cardio_logs'::regclass and conname = 'cardio_logs_stato_check') as check_stato,
  (select count(*) from pg_constraint
    where conrelid = 'public.cardio_logs'::regclass and conname = 'cardio_logs_fonte_check'
      and pg_get_constraintdef(oid) like '%coach%') as fonte_coach;
