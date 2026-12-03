-- DayFlow · Coach (fase 2) · note del Coach e cronologia della chat
-- Da incollare in Dashboard → SQL Editor → Run (se compare l'avviso RLS, scegli l'opzione che lo attiva).
-- Rieseguibile (if not exists / drop … if exists). Richiede 05-allenamenti.sql già eseguito
-- (riusa la funzione allenamenti_touch_updated_at).
-- Design: docs/allenamenti-design.md §4. La Edge Function scrive con il JWT dell'utente,
-- quindi queste RLS valgono anche per il Coach (niente service role).

-- ── 1. Note del Coach (la sua memoria tra una chat e l'altra) ─────────────
-- Scritte dal Coach (salva_nota / aggiorna_nota / archivia_nota) e modificabili in app
-- (Impostazioni → Allenamenti → Note del Coach). Archiviare = nasconderla al Coach, non cancellarla.
create table if not exists public.coach_notes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ambito      text not null default 'generale' check (ambito in ('allenamento', 'nutrizione', 'generale')),
  titolo      text not null check (char_length(titolo) between 1 and 120),
  testo       text not null default '' check (char_length(testo) <= 4000),
  archiviata  boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists coach_notes_user_attive on public.coach_notes (user_id, archiviata, ambito);

drop trigger if exists coach_notes_updated_at on public.coach_notes;
create trigger coach_notes_updated_at before update on public.coach_notes
  for each row execute function public.allenamenti_touch_updated_at();

alter table public.coach_notes enable row level security;
drop policy if exists "coach_notes: leggo le mie" on public.coach_notes;
create policy "coach_notes: leggo le mie" on public.coach_notes
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "coach_notes: creo le mie" on public.coach_notes;
create policy "coach_notes: creo le mie" on public.coach_notes
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "coach_notes: modifico le mie" on public.coach_notes;
create policy "coach_notes: modifico le mie" on public.coach_notes
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "coach_notes: cancello le mie" on public.coach_notes;
create policy "coach_notes: cancello le mie" on public.coach_notes
  for delete to authenticated using (user_id = (select auth.uid()));

-- ── 2. Cronologia della chat ──────────────────────────────────────────────
-- ruolo:  'utente' | 'coach'
-- azioni: [{ tipo: 'proposta' | 'nota' | …, id, titolo }] mostrate come pulsanti sotto la
--         risposta (es. "📋 Proposta scheda «Gambe B»" → Allenamenti → Schede).
-- Nessuna policy di UPDATE: i messaggi non si modificano. DELETE serve a "Svuota chat".
create table if not exists public.coach_messages (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ruolo       text not null check (ruolo in ('utente', 'coach')),
  testo       text not null check (char_length(testo) <= 8000),
  azioni      jsonb not null default '[]'::jsonb check (jsonb_typeof(azioni) = 'array'),
  created_at  timestamptz not null default now()
);
-- Le ultime 30 battute per utente (order by created_at desc limit 30).
create index if not exists coach_messages_user_created on public.coach_messages (user_id, created_at desc);

alter table public.coach_messages enable row level security;
drop policy if exists "coach_messages: leggo i miei" on public.coach_messages;
create policy "coach_messages: leggo i miei" on public.coach_messages
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "coach_messages: creo i miei" on public.coach_messages;
create policy "coach_messages: creo i miei" on public.coach_messages
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "coach_messages: cancello i miei" on public.coach_messages;
create policy "coach_messages: cancello i miei" on public.coach_messages
  for delete to authenticated using (user_id = (select auth.uid()));

-- Controllo: deve restituire 1 riga con tabelle = 2, policy = 7, trigger = 1
select
  (select count(*) from information_schema.tables
    where table_schema = 'public' and table_name in ('coach_notes', 'coach_messages')) as tabelle,
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename in ('coach_notes', 'coach_messages')) as policy,
  (select count(*) from pg_trigger
    where tgname = 'coach_notes_updated_at' and not tgisinternal) as trigger;
