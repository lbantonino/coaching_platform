import { z } from "zod";

import { FICHE_LIMITS } from "@/domain/training/pdf/fiche-settings";

// « Mes fiches enregistrées » (tranche 6) : une fiche du coach gardée pour d'autres programmes.
export const savedFicheInputSchema = z.object({
  title: z
    .string()
    .transform((value) => value.trim())
    .pipe(
      z
        .string()
        .min(1, "Écris un titre.")
        .max(FICHE_LIMITS.title, `${FICHE_LIMITS.title} caractères au plus.`),
    ),
  text: z.string().max(FICHE_LIMITS.text, `${FICHE_LIMITS.text} caractères au plus.`),
});

export type SavedFicheInput = z.input<typeof savedFicheInputSchema>;
export type SavedFiche = { id: string; title: string; text: string };
