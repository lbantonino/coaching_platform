-- Sportif d'une séance individuelle (28/11/2026) : le coach le change, même après un paiement (qui
-- garde son propre sportif, migration 20261128160000) ; jamais pour une fiche d'une autre
-- organisation, jamais une séance collective, et jamais depuis une autre organisation.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(7);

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
  ('a1000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', 'Yanis'),
  ('b1000000-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000002', 'Autre');
insert into public.coach_sessions (id, organization_id, kind, athlete_id, title, starts_on, start_time,
  duration_minutes, repeats_weekly, price_cents, payment_method) values
  -- Sans paiement.
  ('5e000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'individual',
   'a1000000-0000-4000-8000-000000000001', 'Remise en forme', '2026-11-23', '07:00', 60, false, 6500,
   'transfer'),
  -- Payée le 23/11.
  ('5e000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', 'individual',
   'a1000000-0000-4000-8000-000000000001', 'Coaching force', '2026-11-23', '08:00', 60, false, 6500,
   'transfer');
insert into public.coach_sessions (id, organization_id, kind, title, starts_on, start_time,
  duration_minutes, repeats_weekly) values
  ('5e000000-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000001', 'group',
   'Piste du mercredi', '2026-11-25', '19:00', 90, false);
insert into public.athlete_payments (organization_id, athlete_id, received_on, amount_cents, method,
  session_id, session_date) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', '2026-11-23',
   6500, 'transfer', '5e000000-0000-4000-8000-000000000002', '2026-11-23');

-- --- Coach A connecté --------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}';

select lives_ok(
  $$ update public.coach_sessions set athlete_id = 'a1000000-0000-4000-8000-000000000002'
     where id = '5e000000-0000-4000-8000-000000000001' $$,
  'Le coach change le sportif d''une séance individuelle sans paiement'
);
select is(
  (select athlete_id from public.coach_sessions where id = '5e000000-0000-4000-8000-000000000001'),
  'a1000000-0000-4000-8000-000000000002'::uuid,
  'La séance est à son nouveau sportif'
);
select lives_ok(
  $$ update public.coach_sessions set athlete_id = 'a1000000-0000-4000-8000-000000000002'
     where id = '5e000000-0000-4000-8000-000000000002' $$,
  'Une séance déjà payée change aussi de sportif'
);
select is(
  (select athlete_id from public.athlete_payments
   where session_id = '5e000000-0000-4000-8000-000000000002'),
  'a1000000-0000-4000-8000-000000000001'::uuid,
  'Le paiement garde le sportif qui a payé'
);
select throws_ok(
  $$ update public.coach_sessions set athlete_id = 'b1000000-0000-4000-8000-000000000001'
     where id = '5e000000-0000-4000-8000-000000000001' $$,
  '23503', null, 'Jamais le sportif d''une autre organisation'
);
select throws_ok(
  $$ update public.coach_sessions set athlete_id = 'a1000000-0000-4000-8000-000000000001'
     where id = '5e000000-0000-4000-8000-000000000003' $$,
  '23514', null, 'Une séance collective n''a pas de sportif unique'
);

-- Coach de l'organisation B : la séance de A ne lui est pas visible, rien ne change.
set local request.jwt.claims = '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}';
update public.coach_sessions set athlete_id = 'a1000000-0000-4000-8000-000000000001'
  where id = '5e000000-0000-4000-8000-000000000001';
reset role;
select is(
  (select athlete_id from public.coach_sessions where id = '5e000000-0000-4000-8000-000000000001'),
  'a1000000-0000-4000-8000-000000000002'::uuid,
  'Un coach d''une autre organisation ne change pas le sportif d''une séance'
);

select * from finish();
rollback;
