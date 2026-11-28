-- Type d'une séance (28/11/2026) : individuelle <-> collective en une fois (change_session_kind), la
-- séance et ses inscrits ensemble ; aussi après un paiement noté (migration 20261128160000) ; jamais
-- depuis une autre organisation ; jamais par un visiteur non connecté.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(11);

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
  ('a1000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Nadia'),
  ('a1000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', 'Yanis');
insert into public.coach_sessions (id, organization_id, kind, athlete_id, title, starts_on, start_time,
  duration_minutes, repeats_weekly, price_cents, payment_method) values
  ('5e000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'individual',
   'a1000000-0000-4000-8000-000000000001', 'Remise en forme', '2026-11-23', '07:00', 60, false, 6500,
   'transfer'),
  ('5e000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', 'individual',
   'a1000000-0000-4000-8000-000000000001', 'Coaching force', '2026-11-23', '08:00', 60, false, 6500,
   'transfer');
insert into public.athlete_payments (organization_id, athlete_id, received_on, amount_cents, method,
  session_id, session_date) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', '2026-11-23',
   6500, 'transfer', '5e000000-0000-4000-8000-000000000002', '2026-11-23');

-- --- Coach A connecté --------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select lives_ok(
  $$ select public.change_session_kind('5e000000-0000-4000-8000-000000000001', 'group', null,
       array['a1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000002']::uuid[]) $$,
  'Une individuelle sans paiement devient collective'
);
select is(
  (select kind || ':' || coalesce(athlete_id::text, '-') from public.coach_sessions
   where id = '5e000000-0000-4000-8000-000000000001'),
  'group:-',
  'Collective : plus de sportif unique'
);
select is(
  (select count(*)::int from public.coach_session_athletes
   where session_id = '5e000000-0000-4000-8000-000000000001'),
  2,
  'Les sportifs choisis sont inscrits'
);
select lives_ok(
  $$ select public.change_session_kind('5e000000-0000-4000-8000-000000000001', 'individual',
       'a1000000-0000-4000-8000-000000000002', null) $$,
  'Elle redevient individuelle, avec son sportif'
);
select is(
  (select kind || ':' || coalesce(athlete_id::text, '-') from public.coach_sessions
   where id = '5e000000-0000-4000-8000-000000000001'),
  'individual:a1000000-0000-4000-8000-000000000002',
  'Individuelle : le sportif choisi'
);
select is(
  (select count(*)::int from public.coach_session_athletes
   where session_id = '5e000000-0000-4000-8000-000000000001'),
  0,
  'Plus d''inscrits sur une individuelle'
);
select lives_ok(
  $$ select public.change_session_kind('5e000000-0000-4000-8000-000000000002', 'group', null,
       array['a1000000-0000-4000-8000-000000000001']::uuid[]) $$,
  'Une séance déjà payée change aussi de type'
);
select throws_ok(
  $$ select public.change_session_kind('5e000000-0000-4000-8000-000000000001', 'group', null,
       array['a1000000-0000-4000-8000-000000000001']::uuid[]);
     select public.change_session_kind('5e000000-0000-4000-8000-000000000001', 'individual', null, null) $$,
  '23514', null, 'Une individuelle a toujours son sportif'
);
select throws_ok(
  $$ select public.change_session_kind('5e000000-0000-4000-8000-000000000001', 'atelier', null, null) $$,
  '22023', null, 'Un type inconnu est refusé'
);

-- Coach de l'organisation B : la séance de A est introuvable pour lui.
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
select throws_ok(
  $$ select public.change_session_kind('5e000000-0000-4000-8000-000000000001', 'group', null, null) $$,
  'P0002', null, 'Un coach d''une autre organisation ne change pas le type d''une séance'
);

-- Visiteur non connecté : la fonction ne lui est pas ouverte.
reset role;
set local role anon;
select throws_ok(
  $$ select public.change_session_kind('5e000000-0000-4000-8000-000000000001', 'group', null, null) $$,
  '42501', null, 'Un visiteur non connecté ne peut pas l''appeler'
);

select * from finish();
rollback;
