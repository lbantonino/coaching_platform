-- Programme en blocs (tranche 6) : « Mes fiches enregistrées ». Une fiche écrite par le coach pour le
-- PDF d'un programme (« Avant chaque séance ») peut être gardée pour d'autres programmes. Une petite
-- table par organisation, protégée par la RLS comme les mots appris. Le programme garde sa propre
-- copie de la fiche (dans son plan) : modifier ou supprimer une fiche enregistrée ne change jamais un
-- programme ni une version publiée.

create table public.saved_fiches (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  title            text not null check (char_length(btrim(title)) between 1 and 80),
  body             text not null default '' check (char_length(body) <= 4000),
  created_by       uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

comment on table public.saved_fiches is
  'Fiches du PDF gardées par une organisation pour d''autres programmes (« Mes fiches »).';

create index saved_fiches_organization_recent
  on public.saved_fiches (organization_id, created_at desc);

create trigger set_updated_at before update on public.saved_fiches
  for each row execute function public.set_updated_at();

alter table public.saved_fiches enable row level security;
revoke all on public.saved_fiches from anon, authenticated;
grant select, insert, update, delete on public.saved_fiches to authenticated;

create policy "Organisation : lecture des fiches enregistrées"
  on public.saved_fiches for select to authenticated
  using (private.is_org_member(organization_id));
create policy "Organisation : ajout d'une fiche enregistrée"
  on public.saved_fiches for insert to authenticated
  with check (private.is_org_member(organization_id) and created_by = (select auth.uid()));
create policy "Organisation : changement d'une fiche enregistrée"
  on public.saved_fiches for update to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));
create policy "Organisation : suppression d'une fiche enregistrée"
  on public.saved_fiches for delete to authenticated
  using (private.is_org_member(organization_id));
