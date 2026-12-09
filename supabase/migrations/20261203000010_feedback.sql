-- SQL 11 (versione tester, dic 2026): feedback dentro l'app e dati d'uso minimi.
--   feedback      = Impostazioni → Feedback (tipo 'libero', anche anonimo: user_id null) e check-in della domenica
--                   in Oggi (tipo 'checkin', risposte in jsonb). L'app scrive soltanto: si leggono dal Table Editor.
--   usage_events  = aperture dell'app e schermate visitate (evento 'apertura' | 'schermata'), per la retention dei
--                   tester. Niente contenuti: solo evento, schermata, versione, ora.
-- Gli utenti possono solo inserire righe proprie (o anonime nel feedback), mai leggerle.
-- Eliminazione dell'account: righe cancellate dalla Edge Function account (e on delete cascade); il feedback
-- anonimo non ha user_id e resta. Rieseguibile.

create table if not exists public.feedback (
  id          bigint generated always as identity primary key,
  user_id     uuid references auth.users (id) on delete cascade,
  tipo        text not null check (tipo in ('libero', 'checkin')),
  testo       text check (char_length(testo) <= 4000),
  risposte    jsonb,
  settimana   date,
  schermata   text,
  versione    text,
  build       text,
  created_at  timestamptz not null default now()
);

create table if not exists public.usage_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  evento      text not null check (evento in ('apertura', 'schermata')),
  schermata   text,
  versione    text,
  at          timestamptz not null default now()
);

create index if not exists usage_events_user_at on public.usage_events (user_id, at desc);

alter table public.feedback enable row level security;
alter table public.usage_events enable row level security;

drop policy if exists "feedback: inserisce i propri o anonimi" on public.feedback;
create policy "feedback: inserisce i propri o anonimi" on public.feedback
  for insert to authenticated
  with check (user_id is null or user_id = auth.uid());

drop policy if exists "usage_events: inserisce i propri" on public.usage_events;
create policy "usage_events: inserisce i propri" on public.usage_events
  for insert to authenticated
  with check (user_id = auth.uid());

-- Controllo: deve restituire 1 riga con feedback = 1, usage = 1, policy = 2
select
  (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'feedback') as feedback,
  (select count(*) from information_schema.tables where table_schema = 'public' and table_name = 'usage_events') as usage,
  (select count(*) from pg_policies where schemaname = 'public' and tablename in ('feedback', 'usage_events')) as policy;
