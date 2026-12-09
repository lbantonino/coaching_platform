import { z } from "zod";

import { PROGRAM_DISCIPLINES, type ProgramDiscipline } from "./discipline";
import {
  EMPTY_FICHES,
  ficheSettingsSchema,
  publishedReperesSchema,
  type FicheSettings,
  type PublishedReperes,
} from "./pdf/fiche-settings";
import { HYROX_DIVISIONS, type HyroxDivision } from "./program-plan";

// La photo d'une version publiée (program_publications.snapshot_json) : ce que le sportif et son PDF
// lisent en plus des séances (discipline, jours fixés, semaines allégées et leurs noms, objectif de
// course). Chaque champ se lit seul : une valeur inconnue (une discipline ajoutée plus tard, un ancien
// format) devient « rien » pour CE champ, sans faire tomber les autres (relecture de la tranche 5, C1 :
// une version en « other » perdait ses jours fixés et ses noms de semaine).

export type PublicationSnapshot = {
  discipline: ProgramDiscipline | null;
  sessionsPerWeek: number | null;
  goal: { raceName?: string; raceDate?: string; hyroxDivision?: HyroxDivision } | null;
  weeks: {
    index: number;
    label: string | null;
    light: boolean;
    scheduling: "ordered" | "fixed" | undefined;
  }[];
  // Les fiches du PDF et les repères figés (tranche 6) ; une version plus ancienne n'en a pas.
  fiches: FicheSettings;
  reperes: PublishedReperes | null;
};

const weekSchema = z.object({
  index: z.number().int(),
  label: z.string().nullable().optional().catch(null),
  light: z.boolean().optional().catch(false),
  scheduling: z.enum(["ordered", "fixed"]).optional().catch(undefined),
});

const snapshotSchema = z.object({
  discipline: z.enum(PROGRAM_DISCIPLINES).nullable().optional().catch(null),
  sessionsPerWeek: z.number().int().nullable().optional().catch(null),
  goal: z
    .object({
      raceName: z.string().optional().catch(undefined),
      raceDate: z.string().optional().catch(undefined),
      hyroxDivision: z.enum(HYROX_DIVISIONS).optional().catch(undefined),
    })
    .nullable()
    .optional()
    .catch(null),
  weeks: z.array(z.unknown()).optional().catch(undefined),
  fiches: ficheSettingsSchema.optional().catch(undefined),
  reperes: publishedReperesSchema.optional().catch(undefined),
});

export function readPublicationSnapshot(json: unknown): PublicationSnapshot {
  const read = snapshotSchema.safeParse(json).data;
  return {
    discipline: read?.discipline ?? null,
    sessionsPerWeek: read?.sessionsPerWeek ?? null,
    goal: read?.goal ?? null,
    // Une semaine illisible est écartée ; les autres restent.
    weeks: (read?.weeks ?? []).flatMap((raw) => {
      const week = weekSchema.safeParse(raw).data;
      return week
        ? [
            {
              index: week.index,
              label: week.label ?? null,
              light: week.light ?? false,
              scheduling: week.scheduling,
            },
          ]
        : [];
    }),
    fiches: read?.fiches ?? EMPTY_FICHES,
    reperes: read?.reperes ?? null,
  };
}
