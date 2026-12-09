import { describe, expect, it } from "vitest";

import { savedFicheInputSchema } from "@/features/programs/saved-fiches-schema";

// « Mes fiches enregistrées » (tranche 6) : un titre de 1 à 80 caractères, un texte de 4 000 au plus.
describe("savedFicheInputSchema", () => {
  it("refuse un titre vide ou de 81 caractères", () => {
    expect(savedFicheInputSchema.safeParse({ title: "   ", text: "" }).success).toBe(false);
    expect(savedFicheInputSchema.safeParse({ title: "x".repeat(81), text: "" }).success).toBe(
      false,
    );
  });

  it("accepte un texte vide et retire les espaces du titre", () => {
    const read = savedFicheInputSchema.safeParse({ title: "  Avant chaque séance ", text: "" });
    expect(read.success).toBe(true);
    expect(read.data?.title).toBe("Avant chaque séance");
  });

  it("refuse un texte de 4 001 caractères", () => {
    expect(
      savedFicheInputSchema.safeParse({ title: "Fiche", text: "x".repeat(4001) }).success,
    ).toBe(false);
  });
});
