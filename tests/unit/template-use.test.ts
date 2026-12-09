import { describe, expect, it } from "vitest";

import { aimFor, mondayOf } from "@/features/programs/template-use";

// Règles partagées de la création de programmes (D-178) : les semaines vont du lundi au dimanche ; la
// façon de viser suit les repères du sportif. (Tranche 5 : « Utiliser ce modèle » mène au Départ ; les
// tests de l'ancienne fenêtre sont retirés avec elle.)
describe("semaines du lundi au dimanche", () => {
  it("une date choisie revient au lundi de sa semaine", () => {
    expect(mondayOf("2026-11-19")).toBe("2026-11-16");
    expect(mondayOf("2026-11-16")).toBe("2026-11-16");
    expect(mondayOf("2026-11-22")).toBe("2026-11-16");
  });
});

describe("allure par défaut pour la course (demande d'Antonino du 24/11/2026)", () => {
  it("même sans VMA connue, la course vise l'allure", () => {
    expect(aimFor(undefined).running).toBe("pace");
    expect(aimFor({ hasLinkedMaxes: false }).running).toBe("pace");
  });

  it("la musculation ne change pas : % avec des maxima reliés, sinon kg", () => {
    expect(aimFor({ hasLinkedMaxes: true }).strength).toBe("pct");
    expect(aimFor({ hasLinkedMaxes: false }).strength).toBe("kg");
  });
});
