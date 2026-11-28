-- Séance individuelle : le coach change son sportif dans la fenêtre de la séance (demande d'Antonino
-- du 28/11/2026, « On peut modifier »), tant qu'aucun paiement n'est noté pour elle. Avant (D-27,
-- migration 20261023180000) : le sportif ne changeait jamais, il fallait supprimer puis recréer.
-- Un paiement noté appartient au sportif qui a payé : la séance garde alors son sportif (refusé ici,
-- et l'app ne le propose pas). Le sportif choisi est de la même organisation (clé étrangère composite
-- de coach_sessions) ; une séance collective n'a jamais de sportif unique (coach_sessions_check).

create function private.check_session_athlete_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.athlete_id is distinct from old.athlete_id
     and exists (select 1 from public.athlete_payments p where p.session_id = old.id) then
    raise exception 'Le sportif d''une séance déjà payée ne change pas' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.check_session_athlete_change() from public, anon;
grant execute on function private.check_session_athlete_change() to authenticated;

create trigger check_session_athlete_change before update of athlete_id on public.coach_sessions
  for each row execute function private.check_session_athlete_change();

grant update (athlete_id) on public.coach_sessions to authenticated;

-- Rollback (via une nouvelle migration si nécessaire) :
-- revoke update (athlete_id) on public.coach_sessions from authenticated;
-- drop trigger if exists check_session_athlete_change on public.coach_sessions;
-- drop function if exists private.check_session_athlete_change();
