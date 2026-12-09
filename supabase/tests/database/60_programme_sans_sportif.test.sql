-- Programme sans sportif (tranche 5 « Création et modèles ») : un brouillon peut attendre son
-- sportif ; set_program_athlete le pose ou le retire tant que le programme n'a jamais été publié ;
-- publish_program exige un sportif. Sports élargis : « other » pour un programme, les 9 sports pour un
-- modèle de séance.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(13);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'test-coach-a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'test-coach-b@example.test');
insert into public.organizations (id, name, slug) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'Test Org A', 'test-org-a'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'Test Org B', 'test-org-b');
insert into public.organization_members (organization_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'owner'),
  ('bbbbbbbb-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'owner');
insert into public.athlete_profiles (id, organization_id, first_name) values
  ('a1a1a1a1-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Sportif A'),
  ('b1b1b1b1-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000002', 'Sportif B');

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

-- 1. Un brouillon sans sportif, de discipline « other ».
select set_config('test.p', public.create_program(
  'aaaaaaaa-0000-4000-8000-000000000001', null,
  'Nouveau programme', 'other', '2026-11-02', 1, '{"schemaVersion":2,"title":"Nouveau programme"}'
)::text, true);
select is(
  (select athlete_id from public.programs where id = current_setting('test.p')::uuid),
  null::uuid, 'Un brouillon peut naître sans sportif'
);

-- 2. Publier sans sportif : refusé, rien n'est créé.
select throws_ok(
  $$ select public.publish_program(current_setting('test.p')::uuid, 1, 'Nouveau programme', 'other',
       '2026-11-02', 1, '{"schemaVersion":3}', '[]') $$,
  'CY422', 'Choisis le sportif avant de publier.', 'Publier sans sportif est refusé'
);
select is(
  (select count(*)::int from public.program_publications where program_id = current_setting('test.p')::uuid),
  0, 'Rien n''est publié sans sportif'
);

-- 3. Poser, retirer, reposer le sportif d'un brouillon jamais publié.
select lives_ok(
  $$ select public.set_program_athlete(current_setting('test.p')::uuid, 'a1a1a1a1-0000-4000-8000-000000000001') $$,
  'Le sportif se pose sur un brouillon'
);
select lives_ok(
  $$ select public.set_program_athlete(current_setting('test.p')::uuid, null) $$,
  'Le sportif se retire d''un brouillon jamais publié'
);
select is(
  (select athlete_id from public.programs where id = current_setting('test.p')::uuid),
  null::uuid, 'Retiré : le programme est de nouveau sans sportif'
);

-- 4. Un sportif d'une autre organisation : refusé (clé étrangère composée).
select throws_ok(
  $$ select public.set_program_athlete(current_setting('test.p')::uuid, 'b1b1b1b1-0000-4000-8000-000000000001') $$,
  '23503', null, 'Un sportif d''une autre organisation est refusé'
);

-- 5. Publié pour un sportif : le sportif ne change plus.
select public.set_program_athlete(current_setting('test.p')::uuid, 'a1a1a1a1-0000-4000-8000-000000000001');
select public.publish_program(current_setting('test.p')::uuid, 1, 'Nouveau programme', 'other',
  '2026-11-02', 1, '{"schemaVersion":3}', '[]');
select throws_ok(
  $$ select public.set_program_athlete(current_setting('test.p')::uuid, null) $$,
  'CY423', 'Le sportif d''un programme publié ne change pas.', 'Le sportif d''un programme publié ne change pas'
);

-- 6. Un coach d'une autre organisation ne touche pas au programme.
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
select throws_ok(
  $$ select public.set_program_athlete(current_setting('test.p')::uuid, 'b1b1b1b1-0000-4000-8000-000000000001') $$,
  'P0002', null, 'Un coach d''une autre organisation ne pose pas de sportif'
);

-- 7. La contrainte : aucun programme publié sans sportif, même par une écriture directe.
reset role;
insert into public.programs (id, organization_id, athlete_id, title, start_date, weeks_count, status)
values ('cccccccc-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', null,
  'Direct', '2026-11-02', 1, 'draft');
select throws_ok(
  $$ update public.programs set status = 'published' where id = 'cccccccc-0000-4000-8000-000000000001' $$,
  '23514', null, 'Un programme publié a toujours un sportif'
);

-- 8. Sports élargis.
select lives_ok(
  $$ update public.programs set discipline = 'other' where id = 'cccccccc-0000-4000-8000-000000000001' $$,
  'Un programme accepte la discipline « other »'
);
select lives_ok(
  $$ insert into public.session_templates (organization_id, origin, title, discipline, session_type, content_json)
     values ('aaaaaaaa-0000-4000-8000-000000000001', 'coach', 'Vélo', 'cycling', 'Vélo',
       '{"schemaVersion":3,"title":"Vélo","content":{"format":"blocks","sport":"cycling","items":[]}}') $$,
  'Un modèle de séance accepte un des 9 sports'
);
select throws_ok(
  $$ insert into public.session_templates (organization_id, origin, title, discipline, session_type, content_json)
     values ('aaaaaaaa-0000-4000-8000-000000000001', 'coach', 'Padel', 'padel', 'Padel', '{}') $$,
  '23514', null, 'Un sport inconnu reste refusé'
);

select * from finish();
rollback;
