import { describe, expect, it } from "vitest";

import { oneRepMax } from "@/domain/training/aims";
import {
  addMineFiche,
  EMPTY_FICHES,
  ficheSettingsSchema,
  publicationReperes,
  removeMineFiche,
  toggleFiche,
  updateMineFiche,
} from "@/domain/training/pdf/fiche-settings";
import { programDraftSchema } from "@/domain/training/program-plan";

import { draft } from "./fixtures/program-v2";

// Les fiches du PDF (tranche 6) : interrupteurs et fiches du coach, gardés dans le plan.
const mine = { id: "a1", title: "Avant chaque séance", text: "- 10 min de footing", on: true };

describe("ficheSettingsSchema", () => {
  it("accepte des fiches coupées et une fiche du coach", () => {
    const read = ficheSettingsSchema.safeParse({ off: ["hyrox"], mine: [mine] });
    expect(read.success).toBe(true);
  });

  it("refuse 21 fiches du coach et un texte de 4 001 caractères", () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ ...mine, id: `m${i}` }));
    expect(ficheSettingsSchema.safeParse({ off: [], mine: many }).success).toBe(false);
    const long = { ...mine, text: "x".repeat(4001) };
    expect(ficheSettingsSchema.safeParse({ off: [], mine: [long] }).success).toBe(false);
  });

  it("un brouillon garde ses fiches", () => {
    const parsed = programDraftSchema.parse({
      ...draft(),
      startDate: "2026-11-30",
      fiches: { off: ["reperes"], mine: [mine] },
    });
    expect(parsed.fiches).toEqual({ off: ["reperes"], mine: [mine] });
  });
});

describe("interrupteurs des fiches", () => {
  it("couper puis rallumer une fiche automatique", () => {
    const off = toggleFiche(EMPTY_FICHES, "hyrox");
    expect(off.off).toEqual(["hyrox"]);
    expect(toggleFiche(off, "hyrox").off).toEqual([]);
  });

  it("une fiche du coach bascule sa propre case, sans toucher off", () => {
    const settings = addMineFiche(EMPTY_FICHES, mine);
    const toggled = toggleFiche(settings, "mine-a1");
    expect(toggled.mine[0]?.on).toBe(false);
    expect(toggled.off).toEqual([]);
  });

  it("modifier puis retirer une fiche du coach", () => {
    const settings = addMineFiche(EMPTY_FICHES, mine);
    const edited = updateMineFiche(settings, "a1", { title: "Échauffement", text: "Mobilité" });
    expect(edited.mine[0]).toMatchObject({ title: "Échauffement", text: "Mobilité", on: true });
    expect(removeMineFiche(edited, "a1").mine).toEqual([]);
  });
});

describe("publicationReperes", () => {
  // Relecture finale de la tranche 6 (I1) : la catégorie Hyrox et le sexe qui ont servi aux charges
  // des cartes sont figés avec les repères, pour la fiche Hyrox du PDF.
  it("fige la catégorie Hyrox et le sexe utilisés pour les charges", () => {
    const reperes = publicationReperes(
      {
        hrMax: null,
        maxByExercise: new Map(),
        hyroxDivision: "men_open",
        sex: "male",
      },
      new Map(),
    );
    expect(reperes).toMatchObject({ hyroxDivision: "men_open", sex: "male" });
  });

  it("garde VMA, FTP, FC max et les max reliés, triés par nom", () => {
    const squat = "11111111-1111-4111-8111-111111111111";
    const bench = "22222222-2222-4222-8222-222222222222";
    const reperes = publicationReperes(
      {
        hrMax: 192,
        vmaKmh: 16,
        ftpWatts: 190,
        maxByExercise: new Map([
          [squat, oneRepMax(85, 1)!],
          [bench, oneRepMax(50, 5)!],
        ]),
        hyroxDivision: null,
        sex: null,
      },
      new Map([
        [squat, "Squat"],
        [bench, "Développé couché"],
      ]),
    );
    expect(reperes).toEqual({
      vmaKmh: 16,
      ftpWatts: 190,
      hrMax: 192,
      maxes: [
        { exerciseId: bench, name: "Développé couché", kg: 58.5 },
        { exerciseId: squat, name: "Squat", kg: 85 },
      ],
    });
  });
});
