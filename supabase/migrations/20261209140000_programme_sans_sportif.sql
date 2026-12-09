-- Programme en blocs, tranche 5 « Création et modèles » (migrations 1 et 3 du document de conception
-- docs/superpowers/specs/2026-12-08-programme-en-blocs-design.md).
--
-- 1. Programme sans sportif : un brouillon peut attendre son sportif jusqu'à « Publier pour qui ? ».
--    Contrainte : un programme publié a un sportif. set_program_athlete pose ou retire le sportif tant
--    que le programme n'a jamais été publié ; publish_program exige un sportif (CY422).
--    La date de début reste obligatoire (le prochain lundi par défaut, côté application).
--    L'anti-chevauchement C-8 (programs_no_overlap) ne regarde que les programmes publiés : inchangé.
-- 3. Sports élargis : un programme et un modèle de programme acceptent « other » ; un modèle de
--    séance prend le sport de sa séance (les 9 sports, « hybrid » gardé pour les anciens modèles).

alter table public.programs alter column athlete_id drop not null;
alter table public.programs add constraint programs_published_has_athlete
  check (status <> 'published' or athlete_id is not null);

alter table public.programs drop constraint programs_discipline_check;
alter table public.programs add constraint programs_discipline_check
  check (discipline in ('running', 'strength', 'hyrox', 'hybrid', 'other'));
alter table public.program_templates drop constraint program_templates_discipline_check;
alter table public.program_templates add constraint program_templates_discipline_check
  check (discipline in ('running', 'strength', 'hyrox', 'hybrid', 'other'));
alter table public.session_templates drop constraint session_templates_discipline_check;
alter table public.session_templates add constraint session_templates_discipline_check
  check (discipline in (
    'running', 'strength', 'hyrox', 'hybrid', 'cycling', 'swimming', 'rope', 'mobility', 'walking', 'other'
  ));

-- ---------------------------------------------------------------------------
-- Poser ou retirer (null) le sportif d'un programme jamais publié (« Pour qui ? », « Publier pour
-- qui ? »). Le sportif appartient à l'organisation du programme (clé étrangère composée).
-- ---------------------------------------------------------------------------
create function public.set_program_athlete(p_program_id uuid, p_athlete_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid;
  v_status  text;
  v_active  uuid;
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
  if v_active is not null then
    raise exception 'Le sportif d''un programme publié ne change pas.' using errcode = 'CY423';
  end if;
  update public.programs set athlete_id = p_athlete_id where id = p_program_id;
end;
$$;

revoke all on function public.set_program_athlete(uuid, uuid) from public, anon;
grant execute on function public.set_program_athlete(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Publier : le corps de 20261208120100_publication_v3.sql, plus le sportif exigé. Les droits restent
-- (`create or replace` garde ceux de la fonction).
-- ---------------------------------------------------------------------------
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
  v_athlete      uuid;
begin
  select organization_id, status, active_publication_id, athlete_id
    into v_org, v_status, v_active, v_athlete
  from public.programs where id = p_program_id
  for update;
  if v_org is null or (select auth.uid()) is null or not private.is_org_member(v_org) then
    raise exception 'Programme introuvable.' using errcode = 'P0002';
  end if;
  if v_status = 'archived' then
    raise exception 'Programme archivé.' using errcode = 'CY410';
  end if;
  -- Tranche 5 : un brouillon peut attendre son sportif, pas une publication.
  if v_athlete is null then
    raise exception 'Choisis le sportif avant de publier.' using errcode = 'CY422';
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

-- Retour arrière (via une nouvelle migration), après avoir donné un sportif ou supprimé chaque
-- programme qui n'en a pas : drop function public.set_program_athlete(uuid, uuid) ; recréer
-- publish_program de 20261208120100_publication_v3.sql ; drop constraint
-- programs_published_has_athlete ; alter column athlete_id set not null ; remettre les trois CHECK
-- de discipline à ('running', 'strength', 'hyrox', 'hybrid').
