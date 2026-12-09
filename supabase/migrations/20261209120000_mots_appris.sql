-- Programme en blocs (tranche 3) : « Coory le retient ». La barre d'écriture demande une fois si un
-- mot inconnu (« Padel ») est un sport ou un exercice ; la réponse est gardée pour toute
-- l'organisation, comme les exercices créés depuis la bibliothèque d'une séance et les sports écrits à
-- la main. Une petite table par organisation, protégée par la RLS ; la clé est le mot en minuscules,
-- sans accents (« planche lestee »), le nom garde l'écriture du coach (« Planche lestée »).

create table public.learned_words (
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  key              text not null check (key = lower(key) and char_length(key) between 1 and 60),
  kind             text not null check (kind in ('sport', 'exercise')),
  name             text not null check (char_length(btrim(name)) between 1 and 60),
  created_by       uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  primary key (organization_id, key)
);

comment on table public.learned_words is
  'Mots appris par une organisation pour la barre d''écriture : sport ou exercice.';

alter table public.learned_words enable row level security;
revoke all on public.learned_words from anon, authenticated;
grant select, insert, update, delete on public.learned_words to authenticated;

create policy "Organisation : lecture des mots appris"
  on public.learned_words for select to authenticated
  using (private.is_org_member(organization_id));
create policy "Organisation : ajout d'un mot appris"
  on public.learned_words for insert to authenticated
  with check (private.is_org_member(organization_id) and created_by = (select auth.uid()));
create policy "Organisation : changement d'un mot appris"
  on public.learned_words for update to authenticated
  using (private.is_org_member(organization_id))
  with check (private.is_org_member(organization_id));
create policy "Organisation : oubli d'un mot appris"
  on public.learned_words for delete to authenticated
  using (private.is_org_member(organization_id));
