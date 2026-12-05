-- SQL 09 (Flow sulle giornate, dic 2026): conversazioni di Flow in coach_messages.
-- "+" in Flow apre una conversazione nuova senza cancellare la vecchia: ogni riga porta l'id della conversazione.
-- Le righe esistenti restano con conversazione null (= la conversazione di prima, anche quella della vecchia app).
-- Rieseguibile. Nessun'altra modifica: RLS e policy di coach_messages restano quelle dello SQL 06.

alter table public.coach_messages add column if not exists conversazione uuid;

create index if not exists coach_messages_user_conv_created
  on public.coach_messages (user_id, conversazione, created_at desc);

-- Controllo: deve restituire 1 riga con colonna = 1, indice = 1
select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'coach_messages' and column_name = 'conversazione') as colonna,
  (select count(*) from pg_indexes
    where schemaname = 'public' and indexname = 'coach_messages_user_conv_created') as indice;
