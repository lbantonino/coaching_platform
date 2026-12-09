import { describe, expect, it } from "vitest";

import { learnWordSchema } from "@/features/programs/learned-word-schema";

// « Coory le retient » (tranche 3) : ce que la Server Action accepte d'apprendre.
describe("learnWordSchema", () => {
  it("un sport ou un exercice, avec son nom et sa clé", () => {
    expect(learnWordSchema.parse({ name: "  Planche   lestée ", kind: "exercise" })).toEqual({
      name: "Planche lestée",
      kind: "exercise",
      key: "planche lestee",
    });
  });

  it("un nom vide est refusé", () => {
    expect(learnWordSchema.safeParse({ name: "   ", kind: "sport" }).success).toBe(false);
  });

  it("un nom de 61 caractères est refusé", () => {
    expect(learnWordSchema.safeParse({ name: "a".repeat(61), kind: "sport" }).success).toBe(false);
  });

  it("un genre inconnu est refusé", () => {
    expect(learnWordSchema.safeParse({ name: "Yoga", kind: "cardio" }).success).toBe(false);
  });
});
