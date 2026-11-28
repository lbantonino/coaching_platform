-- Retour d'Antonino (28/11/2026, essai en ligne) : le type (individuelle ou collective) et le sportif
-- d'une séance doivent se changer même quand des paiements sont notés (« sait-on jamais » : Gianluca
-- décale une séance, met un vrai sportif à la place, passe une collective en individuelle). Un
-- paiement garde son propre sportif (athlete_payments.athlete_id) : changer la séance ne réécrit pas
-- qui a payé. Le refus en base des migrations 20261128120000 et 20261128140000 est donc retiré ; l'app
-- garde un seul cas bloqué, revérifié dans l'action : une séance reliée à un programme publié (ses
-- séances « avec le coach » sont celles de ce sportif).

drop trigger if exists check_session_athlete_change on public.coach_sessions;
drop function if exists private.check_session_athlete_change();

-- Rollback (via une nouvelle migration si nécessaire) : reprendre le déclencheur et sa fonction de
-- 20261128140000.
