-- Programme en blocs (tranche 2) : les séances se publient au format en blocs (schemaVersion 3).
-- publish_program enregistre la version donnée par la photo (`p_snapshot.schemaVersion`) au lieu du
-- 2 écrit en dur : 3 pour une publication en blocs, 2 pour une photo sans version (anciens appels).
-- Toute autre version est refusée. Le reste du corps est celui de 20261109120100_programmes_editables.sql.
-- Les droits (revoke / grant) restent : `create or replace` garde ceux de la fonction.

create or replace function public.publish_program(
  p_program_id         uuid,
  p_expected_revision  integer,
  p_title              text,
  p_discipline         text,
  p_start_date         date,
  p_weeks_count        integer,
  p_snapshot           jsonb,
  p_sessions           jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org          uuid;
  v_status       text;
  v_active       uuid;
  v_revision     integer;
  v_number       integer;
  v_publication  uuid;
  v_version      integer;
begin
  select organization_id, status, active_publication_id into v_org, v_status, v_active
  from public.programs where id = p_program_id
  for update;
  if v_org is null or (select auth.uid()) is null or not private.is_org_member(v_org) then
    raise exception 'Programme introuvable.' using errcode = 'P0002';
  end if;
  if v_status = 'archived' then
    raise exception 'Programme archivé.' using errcode = 'CY410';
  end if;
  if jsonb_typeof(p_sessions) is distinct from 'array' then
    raise exception 'Séances invalides.' using errcode = '22023';
  end if;
  -- Version des séances : celle de la photo (3 = en blocs) ; une photo sans version est une v2.
  if jsonb_typeof(p_snapshot -> 'schemaVersion') is distinct from 'number' and p_snapshot ? 'schemaVersion' then
    raise exception 'Version de séance inconnue.' using errcode = '22023';
  end if;
  v_version := coalesce((p_snapshot ->> 'schemaVersion')::integer, 2);
  if v_version not in (2, 3) then
    raise exception 'Version de séance inconnue.' using errcode = '22023';
  end if;

  select revision into v_revision from public.program_drafts where program_id = p_program_id;
  if v_revision is null or v_revision <> p_expected_revision then
    raise exception 'Le brouillon a été modifié ailleurs.' using errcode = 'CY409';
  end if;

  select number into v_number from public.program_publications
  where id = v_active and source_revision = v_revision;
  if v_number is not null then
    return v_number;
  end if;

  select coalesce(max(number), 0) + 1 into v_number
  from public.program_publications where program_id = p_program_id;

  insert into public.program_publications (
    organization_id, program_id, number, schema_version, snapshot_json, published_by, source_revision
  )
  values (v_org, p_program_id, v_number, v_version, p_snapshot, (select auth.uid()), v_revision)
  returning id into v_publication;

  insert into public.publication_sessions (
    organization_id, publication_id, source_session_key, week_index, slot_index,
    planned_date, planned_time, session_json
  )
  select v_org, v_publication, s ->> 'key', (s ->> 'weekIndex')::integer, (s ->> 'slotIndex')::integer,
         (s ->> 'plannedDate')::date, (s ->> 'plannedTime')::time, s -> 'content'
  from jsonb_array_elements(p_sessions) as s;

  -- La contrainte programs_no_overlap refuse ici un chevauchement (23P01) : toute la publication
  -- est alors annulée, rien ne reste à moitié écrit.
  update public.programs
  set status = 'published', active_publication_id = v_publication, title = p_title,
      discipline = p_discipline, start_date = p_start_date, weeks_count = p_weeks_count
  where id = p_program_id;

  return v_number;
end;
$$;

-- Retour arrière (via une nouvelle migration) : recréer la fonction de
-- 20261109120100_programmes_editables.sql (version 2 écrite en dur).
