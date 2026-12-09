-- Tests de « Coory le retient » (tranche 3) : les mots appris par une organisation (sport ou exercice)
-- ne se lisent et ne s'écrivent que dans cette organisation.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(5);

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
  $$ insert into public.learned_words (organization_id, key, kind, name, created_by)
     values ('aaaaaaaa-0000-4000-8000-000000000001', 'padel', 'sport', 'Padel',
       '11111111-1111-4111-8111-111111111111') $$,
  'Un coach apprend un mot à son organisation'
);
select is(
  (select name from public.learned_words where key = 'padel'),
  'Padel',
  'Il le relit'
);
select throws_ok(
  $$ insert into public.learned_words (organization_id, key, kind, name, created_by)
     values ('aaaaaaaa-0000-4000-8000-000000000001', 'yoga', 'cardio', 'Yoga',
       '11111111-1111-4111-8111-111111111111') $$,
  '23514', null, 'Un genre inconnu est refusé'
);

set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
select is(
  (select count(*)::int from public.learned_words),
  0,
  'Un coach d''une autre organisation ne lit pas ses mots'
);
select throws_ok(
  $$ insert into public.learned_words (organization_id, key, kind, name, created_by)
     values ('aaaaaaaa-0000-4000-8000-000000000001', 'tennis', 'sport', 'Tennis',
       '22222222-2222-4222-8222-222222222222') $$,
  '42501', null, 'Ni n''écrit dans l''organisation des autres'
);

select * from finish();
rollback;
