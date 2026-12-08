-- Tests de la publication au format en blocs (tranche 2) : la version de la photo (schemaVersion)
-- est enregistrée dans program_publications.schema_version ; sans version, c'est une v2 ; une
-- version inconnue est refusée.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(5);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'test-coach-a@example.test');
insert into public.organizations (id, name, slug) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'Test Org A', 'test-org-a');
insert into public.organization_members (organization_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'owner');
insert into public.athlete_profiles (id, organization_id, first_name) values
  ('a1a1a1a1-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Sportif A'),
  ('a1a1a1a1-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', 'Sportif B'),
  ('a1a1a1a1-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000001', 'Sportif C');

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

-- Un programme en blocs (v3), un programme d'avant (photo sans version), une version inconnue.
select set_config('test.v3', public.create_program(
  'aaaaaaaa-0000-4000-8000-000000000001', 'a1a1a1a1-0000-4000-8000-000000000001',
  'Blocs', 'hybrid', '2026-11-02', 1, '{"schemaVersion":2,"title":"Blocs"}'
)::text, true);
select set_config('test.old', public.create_program(
  'aaaaaaaa-0000-4000-8000-000000000001', 'a1a1a1a1-0000-4000-8000-000000000002',
  'Ancien', 'running', '2026-11-02', 1, '{"schemaVersion":2,"title":"Ancien"}'
)::text, true);
select set_config('test.v4', public.create_program(
  'aaaaaaaa-0000-4000-8000-000000000001', 'a1a1a1a1-0000-4000-8000-000000000003',
  'Futur', 'running', '2026-11-02', 1, '{"schemaVersion":2,"title":"Futur"}'
)::text, true);

select public.publish_program(current_setting('test.v3')::uuid, 1, 'Blocs', 'hybrid', '2026-11-02', 1,
  '{"schemaVersion":3,"title":"Blocs"}',
  '[{"key":"s1","weekIndex":1,"slotIndex":1,"content":{"schemaVersion":3,"title":"Vélo","content":{"format":"blocks","sport":"cycling","items":[]}}}]');
select is(
  (select schema_version from public.program_publications where program_id = current_setting('test.v3')::uuid),
  3, 'Une photo en v3 donne une version publiée en v3'
);
select is(
  (select s.session_json ->> 'schemaVersion' from public.publication_sessions s
   join public.program_publications p on p.id = s.publication_id
   where p.program_id = current_setting('test.v3')::uuid),
  '3', 'La séance publiée garde sa version 3'
);

select public.publish_program(current_setting('test.old')::uuid, 1, 'Ancien', 'running', '2026-11-02', 1, '{}', '[]');
select is(
  (select schema_version from public.program_publications where program_id = current_setting('test.old')::uuid),
  2, 'Une photo sans version reste une v2'
);

select throws_ok(
  $$ select public.publish_program(current_setting('test.v4')::uuid, 1, 'Futur', 'running', '2026-11-02', 1,
       '{"schemaVersion":4}', '[]') $$,
  '22023', null, 'Une version de séance inconnue est refusée'
);
select is(
  (select count(*)::int from public.program_publications where program_id = current_setting('test.v4')::uuid),
  0, 'Rien n''est publié pour une version inconnue'
);

select * from finish();
rollback;
