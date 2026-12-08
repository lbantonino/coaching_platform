import { z } from "zod";

// Briques partagées par le schéma v2 (session-v2.ts), le plan (program-plan.ts) et le format en
// blocs (blocks/schema.ts). Elles vivent à part pour que ces trois modules s'importent sans cycle.

// Identifiant local d'un élément (étape, exercice, bloc), unique dans la séance.
export const itemIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);

// Les 8 stations, dans l'ordre officiel (règlement HYROX 26/27).
export const HYROX_STATIONS = [
  "skierg",
  "sled_push",
  "sled_pull",
  "burpee_broad_jumps",
  "rowing",
  "farmers_carry",
  "sandbag_lunges",
  "wall_balls",
] as const;
export type HyroxStation = (typeof HYROX_STATIONS)[number];

// Divisions HYROX précises (règlement 26/27) : l'objectif du sportif ne dit que « open, pro, doubles,
// relay » ; l'assistant (étape 2) demande la division exacte, pré-remplie quand c'est possible.
// « relay » : chacun prend les charges Open de son sexe.
export const HYROX_DIVISIONS = [
  "women_open",
  "men_open",
  "women_pro",
  "men_pro",
  "doubles_women",
  "doubles_men",
  "doubles_mixed",
  "doubles_women_pro",
  "doubles_men_pro",
  "relay",
] as const;
export type HyroxDivision = (typeof HYROX_DIVISIONS)[number];
