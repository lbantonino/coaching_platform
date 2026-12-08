-- Programme en blocs (tranche 2) : repère « FTP » du sportif, en watts, pour les cibles vélo en % FTP.
-- Une nouvelle colonne `watts`, un nouveau type 'power_ftp', et les deux contraintes CHECK recréées
-- (une contrainte CHECK ne se modifie pas : on la supprime puis on la recrée).

alter table public.athlete_reference_metrics
  add column watts integer check (watts between 30 and 2000);

alter table public.athlete_reference_metrics drop constraint athlete_reference_metrics_kind_check;
alter table public.athlete_reference_metrics add constraint athlete_reference_metrics_kind_check check (kind in (
  'pace_vma',
  'pace_easy', 'pace_tempo', 'pace_threshold', 'pace_5k', 'pace_10k',
  'pace_half', 'pace_marathon', 'pace_race',
  'hr_max', 'hr_rest',
  'strength_load',
  'power_ftp'
));

-- Cohérence des colonnes selon le type : chaque type porte SA valeur et aucune autre ; seule la FTP
-- porte des watts.
alter table public.athlete_reference_metrics drop constraint athlete_reference_metrics_check;
alter table public.athlete_reference_metrics add constraint athlete_reference_metrics_check check (
  case
    when kind like 'pace\_%' then
      pace_min_sec_per_km is not null and pace_max_sec_per_km is not null
      and pace_min_sec_per_km <= pace_max_sec_per_km
      and bpm is null and load_kg is null and reps is null and exercise_label is null and watts is null
    when kind like 'hr\_%' then
      bpm is not null
      and pace_min_sec_per_km is null and pace_max_sec_per_km is null
      and load_kg is null and reps is null and exercise_label is null and watts is null
    when kind = 'strength_load' then
      exercise_label is not null and load_kg is not null
      and pace_min_sec_per_km is null and pace_max_sec_per_km is null and bpm is null and watts is null
    when kind = 'power_ftp' then
      watts is not null
      and pace_min_sec_per_km is null and pace_max_sec_per_km is null
      and bpm is null and load_kg is null and reps is null and exercise_label is null
  end
);

-- Rollback (via une nouvelle migration, après suppression des lignes 'power_ftp') :
-- recréer les deux contraintes sans 'power_ftp' ni `watts` (voir 20261020140212_repere_vma.sql et
-- 20261020133811_reperes_sportifs.sql), puis `alter table public.athlete_reference_metrics drop column watts;`.
