-- SQL 10 (Flow, dic 2026): pulizia delle conversazioni vecchie di Flow.
-- "+" in Flow apre una conversazione nuova e lascia la vecchia in coach_messages, ma l'app non mostra mai le
-- conversazioni passate: dopo un mese senza messaggi una conversazione si cancella. La più recente di ogni utente
-- (quella che vede in Flow) resta sempre, anche se ferma da più di un mese. Le note (coach_notes) non si toccano.
-- Le righe senza conversazione (prima dello SQL 09, e la vecchia app) contano come una conversazione.
-- Ogni notte alle 3:30 UTC con pg_cron (già attivo per il cron di Discover). Rieseguibile.

create or replace function public.flow_pulisci_conversazioni(giorni integer default 30)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  with conv as (
    select user_id, conversazione, max(created_at) as ultimo
    from public.coach_messages
    group by user_id, conversazione
  ), recente as (
    select distinct on (user_id) user_id, conversazione
    from conv
    order by user_id, ultimo desc
  ), vecchie as (
    select c.user_id, c.conversazione
    from conv c
    where c.ultimo < now() - make_interval(days => greatest(giorni, 1))
      and not exists (
        select 1 from recente r
        where r.user_id = c.user_id and r.conversazione is not distinct from c.conversazione
      )
  )
  delete from public.coach_messages m
  using vecchie v
  where m.user_id = v.user_id and m.conversazione is not distinct from v.conversazione;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Solo il cron (ruolo postgres) la chiama: niente accesso dall'app.
revoke all on function public.flow_pulisci_conversazioni(integer) from public, anon, authenticated;

select cron.schedule(
  'dayflow-flow-pulizia',
  '30 3 * * *',
  $$ select public.flow_pulisci_conversazioni(30); $$
);

-- Controllo: deve restituire 1 riga con funzione = 1, job = 1
select
  (select count(*) from pg_proc where proname = 'flow_pulisci_conversazioni') as funzione,
  (select count(*) from cron.job where jobname = 'dayflow-flow-pulizia') as job;
