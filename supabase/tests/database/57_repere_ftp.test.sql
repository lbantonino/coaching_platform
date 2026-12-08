-- Tests du repère FTP (vélo, en watts) : la valeur est obligatoire pour une FTP et interdite ailleurs ;
-- un coach d'une autre organisation ne la lit pas.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(4);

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
  ('a1a1a1a1-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Sportif A');

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select lives_ok(
  $$ insert into public.athlete_reference_metrics (organization_id, athlete_id, kind, watts, source, measured_on, created_by)
     values ('aaaaaaaa-0000-4000-8000-000000000001', 'a1a1a1a1-0000-4000-8000-000000000001', 'power_ftp', 250,
       'test', '2026-11-01', '11111111-1111-4111-8111-111111111111') $$,
  'Une FTP de 250 W s''enregistre'
);
select throws_ok(
  $$ insert into public.athlete_reference_metrics (organization_id, athlete_id, kind, source, measured_on, created_by)
     values ('aaaaaaaa-0000-4000-8000-000000000001', 'a1a1a1a1-0000-4000-8000-000000000001', 'power_ftp',
       'test', '2026-11-01', '11111111-1111-4111-8111-111111111111') $$,
  '23514', null, 'Une FTP sans watts est refusée'
);
select throws_ok(
  $$ insert into public.athlete_reference_metrics (organization_id, athlete_id, kind, bpm, watts, source, measured_on, created_by)
     values ('aaaaaaaa-0000-4000-8000-000000000001', 'a1a1a1a1-0000-4000-8000-000000000001', 'hr_max', 190, 250,
       'test', '2026-11-01', '11111111-1111-4111-8111-111111111111') $$,
  '23514', null, 'Une FC max ne porte pas de watts'
);

set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
select is(
  (select count(*)::int from public.athlete_reference_metrics where kind = 'power_ftp'),
  0,
  'Un coach d''une autre organisation ne lit pas la FTP'
);

select * from finish();
rollback;
