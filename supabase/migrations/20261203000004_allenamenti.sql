-- DayFlow · Allenamenti (fase 1) · schede, sessioni, cardio
-- Da incollare in Dashboard → SQL Editor → Run (se compare l'avviso RLS, scegli l'opzione che lo attiva).
-- Rieseguibile (if not exists / create or replace / drop … if exists).
-- Design: docs/allenamenti-design.md §2. La tabella days non cambia.

-- ── 0. updated_at automatico ──────────────────────────────────────────────
-- Ogni UPDATE rimette updated_at all'ora del server: è l'orario che decide quale scheda
-- attiva vince quando due condividono un giorno (la più recente).
create or replace function public.allenamenti_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ── 1. Schede (una riga per scheda) ───────────────────────────────────────
-- giorni:   1 = lunedì … 7 = domenica
-- esercizi: [{ id, nome, gruppo: testo|null, recupero: secondi (default 90), nota,
--              serie: [{ reps, kg }] }]   gruppo uguale su esercizi consecutivi = superserie
-- stato:    'attiva' | 'proposta' (dal Coach, da accettare in app) | 'archiviata'
create table if not exists public.workout_plans (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome        text not null,
  giorni      int[] not null default '{}' check (giorni <@ '{1,2,3,4,5,6,7}'::int[]),
  esercizi    jsonb not null default '[]'::jsonb check (jsonb_typeof(esercizi) = 'array'),
  stato       text not null default 'attiva' check (stato in ('attiva', 'proposta', 'archiviata')),
  fonte       text not null default 'app' check (fonte in ('app', 'coach')),
  nota_coach  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists workout_plans_user_stato on public.workout_plans (user_id, stato);

drop trigger if exists workout_plans_updated_at on public.workout_plans;
create trigger workout_plans_updated_at before update on public.workout_plans
  for each row execute function public.allenamenti_touch_updated_at();

alter table public.workout_plans enable row level security;
drop policy if exists "workout_plans: leggo le mie" on public.workout_plans;
create policy "workout_plans: leggo le mie" on public.workout_plans
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "workout_plans: creo le mie" on public.workout_plans;
create policy "workout_plans: creo le mie" on public.workout_plans
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "workout_plans: modifico le mie" on public.workout_plans;
create policy "workout_plans: modifico le mie" on public.workout_plans
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "workout_plans: cancello le mie" on public.workout_plans;
create policy "workout_plans: cancello le mie" on public.workout_plans
  for delete to authenticated using (user_id = (select auth.uid()));

-- ── 2. Sessioni (una per giorno) ──────────────────────────────────────────
-- esercizi: copia della scheda al momento dell'inizio, con le serie fatte:
--           [{ id, nome, gruppo, recupero, nota, serie: [{ reps, kg, fatto, ts }] }]
-- riposo = true → "Riposo oggi" (il giorno non conta nella percentuale).
-- scheda_id senza foreign key di proposito: la sessione si salva anche se la scheda è
-- ancora "da salvare" sul telefono o è stata cancellata (nome ed esercizi sono già copiati).
-- Nessuna chiusura automatica scritta qui: la fine effettiva si calcola in lettura
-- (js/allenamenti-data.js, effectiveEnd).
create table if not exists public.workout_sessions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  data        date not null,
  scheda_id   uuid,
  scheda_nome text,
  inizio      timestamptz,
  fine        timestamptz,
  riposo      boolean not null default false,
  nota        text,
  esercizi    jsonb not null default '[]'::jsonb check (jsonb_typeof(esercizi) = 'array'),
  updated_at  timestamptz not null default now(),
  unique (user_id, data)   -- una sola sessione per giorno; è anche l'indice (user_id, data)
);

drop trigger if exists workout_sessions_updated_at on public.workout_sessions;
create trigger workout_sessions_updated_at before update on public.workout_sessions
  for each row execute function public.allenamenti_touch_updated_at();

alter table public.workout_sessions enable row level security;
drop policy if exists "workout_sessions: leggo le mie" on public.workout_sessions;
create policy "workout_sessions: leggo le mie" on public.workout_sessions
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "workout_sessions: creo le mie" on public.workout_sessions;
create policy "workout_sessions: creo le mie" on public.workout_sessions
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "workout_sessions: modifico le mie" on public.workout_sessions;
create policy "workout_sessions: modifico le mie" on public.workout_sessions
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "workout_sessions: cancello le mie" on public.workout_sessions;
create policy "workout_sessions: cancello le mie" on public.workout_sessions
  for delete to authenticated using (user_id = (select auth.uid()));

-- ── 3. Cardio (a mano in fase 1; in fase 3 anche da Salute con un Comando rapido) ─
create table if not exists public.cardio_logs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  data        date not null,
  tipo        text,                                   -- corsa, bici, camminata…
  min         integer check (min >= 0),
  km          numeric check (km >= 0),
  kcal        integer check (kcal >= 0),
  nota        text,
  fonte       text not null default 'app' check (fonte in ('app', 'salute')),
  created_at  timestamptz not null default now()
);
create index if not exists cardio_logs_user_data on public.cardio_logs (user_id, data);

alter table public.cardio_logs enable row level security;
drop policy if exists "cardio_logs: leggo i miei" on public.cardio_logs;
create policy "cardio_logs: leggo i miei" on public.cardio_logs
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "cardio_logs: creo i miei" on public.cardio_logs;
create policy "cardio_logs: creo i miei" on public.cardio_logs
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "cardio_logs: modifico i miei" on public.cardio_logs;
create policy "cardio_logs: modifico i miei" on public.cardio_logs
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "cardio_logs: cancello i miei" on public.cardio_logs;
create policy "cardio_logs: cancello i miei" on public.cardio_logs
  for delete to authenticated using (user_id = (select auth.uid()));

-- ── 4. Accetta una proposta del Coach (atomica) ───────────────────────────
-- Dall'app: sb.rpc('accetta_scheda', { p_id }) → la riga della scheda ora attiva.
-- In una sola transazione: la proposta diventa 'attiva' e le schede attive dello stesso
-- utente che condividono almeno un giorno diventano 'archiviata'.
-- SECURITY INVOKER: valgono le RLS dell'utente (non tocca righe di altri).
-- Già attiva (es. risposta persa e "Accetta" ripetuto) → la restituisce senza cambiare nulla.
-- Errori: 'dayflow-auth' (senza login), 'dayflow-scheda-non-trovata',
--         'dayflow-scheda-non-proposta' (archiviata).
create or replace function public.accetta_scheda(p_id uuid)
returns public.workout_plans
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_row    public.workout_plans;
  v_giorni int[];
begin
  if v_uid is null then
    raise exception 'dayflow-auth';
  end if;

  -- Un "Accetta" alla volta per utente: due proposte accettate in parallelo non restano
  -- attive entrambe sullo stesso giorno.
  perform pg_advisory_xact_lock(hashtext('dayflow-accetta-scheda:' || v_uid::text));

  select * into v_row
    from public.workout_plans
   where id = p_id and user_id = v_uid
   for update;
  if not found then
    raise exception 'dayflow-scheda-non-trovata';
  end if;
  if v_row.stato = 'attiva' then
    return v_row;
  end if;
  if v_row.stato <> 'proposta' then
    raise exception 'dayflow-scheda-non-proposta';
  end if;

  v_giorni := v_row.giorni;
  update public.workout_plans
     set stato = 'archiviata'
   where user_id = v_uid
     and stato = 'attiva'
     and id <> p_id
     and giorni && v_giorni;

  update public.workout_plans
     set stato = 'attiva'
   where id = p_id
  returning * into v_row;

  return v_row;
end $$;

revoke all on function public.accetta_scheda(uuid) from public, anon;
grant execute on function public.accetta_scheda(uuid) to authenticated;

-- Controllo: deve restituire 1 riga con tabelle = 3, policy = 12, trigger = 2, funzione = 1
select
  (select count(*) from information_schema.tables
    where table_schema = 'public' and table_name in ('workout_plans', 'workout_sessions', 'cardio_logs')) as tabelle,
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename in ('workout_plans', 'workout_sessions', 'cardio_logs')) as policy,
  (select count(*) from pg_trigger
    where tgname in ('workout_plans_updated_at', 'workout_sessions_updated_at') and not tgisinternal) as trigger,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'accetta_scheda') as funzione;
