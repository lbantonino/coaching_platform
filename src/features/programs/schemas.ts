import { z } from "zod";

import { PROGRAM_DISCIPLINES } from "@/domain/training/discipline";
import { aimDefaultsSchema, programGoalSchema } from "@/domain/training/program-plan";
import { MAX_SESSIONS_PER_WEEK } from "@/domain/training/session-v2";

// Entrées des actions des programmes (validées côté serveur, CLAUDE.md : Zod à chaque frontière).

const text = (max: number) => z.string().trim().min(1).max(max);

// Réponses de l'assistant « Créer un programme » (02, 4 étapes).
export const createProgramInputSchema = z
  .object({
    // Étape 1. null : pas encore de sportif (tranche 5, il se choisit au moment de publier).
    athleteId: z.uuid().nullable(),
    title: text(120),
    // Étape 2 : Running, Musculation, Hyrox ou Hybride (D-177 : le programme d'un modèle hybride ;
    // ses séances restent de course ou de musculation, l'éditeur de séance hybride n'est pas dessiné).
    // « other » : programme parti d'une page blanche (tranche 5), fixé à l'enregistrement.
    discipline: z.enum(PROGRAM_DISCIPLINES),
    goal: programGoalSchema.optional(),
    aimDefaults: aimDefaultsSchema,
    // Étape 3
    startDate: z.iso.date(),
    weeksCount: z.number().int().min(1).max(52),
    // Jusqu'à 14 séances par semaine (D-164 : « 8+ » dans l'assistant), comme le brouillon.
    sessionsPerWeek: z.number().int().min(1).max(MAX_SESSIONS_PER_WEEK),
    phases: z
      .array(
        z.object({
          name: text(40),
          weekFrom: z.number().int().min(1),
          weekTo: z.number().int().min(1),
        }),
      )
      .max(12),
    scheduling: z.enum(["ordered", "fixed"]),
    // Étape 4 : point de départ.
    start: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("blank") }),
      z.object({ kind: z.literal("copy"), programId: z.uuid() }),
      z.object({ kind: z.literal("template"), templateId: z.uuid() }),
    ]),
  })
  .refine((input) => input.phases.every((phase) => phase.weekTo <= input.weeksCount), {
    message: "Une phase dépasse le nombre de semaines.",
    path: ["phases"],
  });

export type CreateProgramInput = z.input<typeof createProgramInputSchema>;

// Départ (tranche 5, maquette v18) : tout est facultatif, le sportif se choisit à la fin (ou jamais :
// asTemplate crée un modèle de programme). « copy » : un ancien programme du sportif (« Copier un
// programme précédent » de sa fiche).
export const startProgramInputSchema = z.object({
  athleteId: z.uuid().nullable(),
  start: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("blank") }),
    z.object({ kind: z.literal("template"), templateId: z.uuid() }),
    z.object({ kind: z.literal("copy"), programId: z.uuid() }),
  ]),
  scheduling: z.enum(["ordered", "fixed"]),
  // 1 à 7 au Départ ; jusqu'à 14 quand la source en a plus (plusieurs séances par jour, D-164).
  sessionsPerWeek: z.number().int().min(1).max(MAX_SESSIONS_PER_WEEK),
  weeksCount: z.number().int().min(1).max(52),
  asTemplate: z.boolean(),
});

export type StartProgramInput = z.input<typeof startProgramInputSchema>;

export const templateKindSchema = z.enum(["program", "session"]);
export type TemplateKind = z.infer<typeof templateKindSchema>;
