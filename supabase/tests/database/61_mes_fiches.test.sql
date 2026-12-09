-- Tests de « Mes fiches enregistrées » (tranche 6) : les fiches du coach gardées pour d'autres
-- programmes ne se lisent, ne se modifient et ne se suppriment que dans leur organisation.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(9);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'test-coach-a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'test-coach-b@example.test');
insert into public.organizations (id, name, slug) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'Test Org A', 'test-org-a'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'Test Org B', 'test-org-b');
insert into public.organization_members (organization_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'owner'),
  ('bbbbbbbb-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'owner');

set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select lives_ok(
  $$ insert into public.saved_fiches (id, organization_id, title, body, created_by)
     values ('f1000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001',
       'Avant chaque séance', '- 10 min de footing', '11111111-1111-4111-8111-111111111111') $$,
  'Un coach garde une fiche pour son organisation'
);
select is(
  (select title from public.saved_fiches where id = 'f1000000-0000-4000-8000-000000000001'),
  'Avant chaque séance',
  'Il la relit'
);
select throws_ok(
  $$ insert into public.saved_fiches (organization_id, title, body, created_by)
     values ('aaaaaaaa-0000-4000-8000-000000000001', '   ', '',
       '11111111-1111-4111-8111-111111111111') $$,
  '23514', null, 'Un titre vide est refusé'
);
select throws_ok(
  $$ insert into public.saved_fiches (organization_id, title, body, created_by)
     values ('aaaaaaaa-0000-4000-8000-000000000001', 'Volée', '',
       '22222222-2222-4222-8222-222222222222') $$,
  '42501', null, 'Une fiche au nom d''un autre utilisateur est refusée'
);

set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
select is(
  (select count(*)::int from public.saved_fiches),
  0,
  'Un coach d''une autre organisation ne lit pas ses fiches'
);
select is_empty(
  $$ update public.saved_fiches set title = 'Piratée'
     where id = 'f1000000-0000-4000-8000-000000000001' returning id $$,
  'Ni ne les modifie'
);
select is_empty(
  $$ delete from public.saved_fiches
     where id = 'f1000000-0000-4000-8000-000000000001' returning id $$,
  'Ni ne les supprime'
);
select throws_ok(
  $$ insert into public.saved_fiches (organization_id, title, body, created_by)
     values ('aaaaaaaa-0000-4000-8000-000000000001', 'Intrus', '',
       '22222222-2222-4222-8222-222222222222') $$,
  '42501', null, 'Ni n''écrit dans l''organisation des autres'
);

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok(
  $$ select count(*) from public.saved_fiches $$,
  '42501', null, 'Un visiteur sans compte n''y a pas accès'
);

select * from finish();
rollback;
