-- Type d'une séance (individuelle ou collective) changé dans sa fenêtre (demande d'Antonino du
-- 28/11/2026 : le modifier aussi en haut de la fenêtre), avec la règle du sportif (migration
-- 20261128120000) : jamais après un paiement noté pour la séance.
--
-- Le changement touche deux tables en une fois : la séance (type + sportif unique, liés par
-- coach_sessions_check) et ses inscrits. La fonction change_session_kind fait tout dans une seule
-- transaction, avec les droits de la personne connectée (security invoker : la RLS s'applique ; une
-- séance d'une autre organisation est introuvable) :
--   collective -> individuelle : les inscrits sont retirés, le sportif choisi devient le sien ;
--   individuelle -> collective : plus de sportif unique, les sportifs choisis deviennent les inscrits.

-- Le refus après paiement couvre aussi le type.
create or replace function private.check_session_athlete_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.athlete_id is distinct from old.athlete_id or new.kind is distinct from old.kind)
     and exists (select 1 from public.athlete_payments p where p.session_id = old.id) then
    raise exception 'Le type et le sportif d''une séance déjà payée ne changent pas'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists check_session_athlete_change on public.coach_sessions;
create trigger check_session_athlete_change before update of athlete_id, kind on public.coach_sessions
  for each row execute function private.check_session_athlete_change();

grant update (kind) on public.coach_sessions to authenticated;

create function public.change_session_kind(
  p_session_id uuid,
  p_kind text,
  p_athlete_id uuid default null,
  p_athlete_ids uuid[] default '{}'
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_org uuid;
  v_kind text;
begin
  select organization_id, kind into v_org, v_kind
  from public.coach_sessions
  where id = p_session_id
  for update;
  if not found then
    raise exception 'Séance introuvable' using errcode = 'P0002';
  end if;
  if p_kind = v_kind then
    return;
  end if;
  if p_kind = 'individual' then
    delete from public.coach_session_athletes where session_id = p_session_id;
    update public.coach_sessions
      set kind = 'individual', athlete_id = p_athlete_id
      where id = p_session_id;
  elsif p_kind = 'group' then
    update public.coach_sessions
      set kind = 'group', athlete_id = null
      where id = p_session_id;
    insert into public.coach_session_athletes (session_id, organization_id, athlete_id, created_by)
      select p_session_id, v_org, athlete, auth.uid()
      from unnest(coalesce(p_athlete_ids, '{}')) as athlete
      on conflict do nothing;
  else
    raise exception 'Type de séance inconnu' using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.change_session_kind(uuid, text, uuid, uuid[]) from public, anon;
grant execute on function public.change_session_kind(uuid, text, uuid, uuid[]) to authenticated;

-- Rollback (via une nouvelle migration si nécessaire) :
-- drop function if exists public.change_session_kind(uuid, text, uuid, uuid[]);
-- revoke update (kind) on public.coach_sessions from authenticated;
-- puis reprendre le déclencheur de 20261128120000 (sur athlete_id seulement).
