import { z } from "zod";

import { wordKey } from "@/domain/training/blocks/parse";

// « Coory le retient » (tranche 3) : un mot que la barre d'écriture a appris, sport ou exercice.
// Le nom garde l'écriture du coach (espaces simples) ; la clé est le mot en minuscules, sans accents.
export const learnWordSchema = z
  .object({
    name: z
      .string()
      .transform((value) => value.trim().replace(/\s+/g, " "))
      .pipe(z.string().min(1, "Écris un nom.").max(60, "60 caractères au plus.")),
    kind: z.enum(["sport", "exercise"]),
  })
  .transform((word) => ({ ...word, key: wordKey(word.name) }));

export type LearnWordInput = z.input<typeof learnWordSchema>;
