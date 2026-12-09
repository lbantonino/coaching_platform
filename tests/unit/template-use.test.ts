import { describe, expect, it } from "vitest";

import { aimFor, mondayOf, startAimDefaults } from "@/features/programs/template-use";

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

// Relecture de la tranche 5 (I2) : au Départ, la façon de viser vient du sportif (D-178, 24/11), pas
// du modèle (les modèles Coory visent les zones de FC). Seule une copie garde la sienne.
describe("Départ : la façon de viser", () => {
  const hr = { running: "hr", strength: "kg" } as const;

  it("depuis un modèle : celle du sportif, la course vise l'allure", () => {
    expect(startAimDefaults({ start: "template", asTemplate: false, source: hr })).toEqual({
      running: "pace",
      strength: "kg",
    });
    expect(
      startAimDefaults({
        start: "template",
        asTemplate: false,
        source: hr,
        athlete: { hasLinkedMaxes: true },
      }),
    ).toEqual({ running: "pace", strength: "pct" });
  });

  it("la copie d'un programme du sportif, ou un modèle tiré d'un modèle, garde la sienne", () => {
    expect(startAimDefaults({ start: "copy", asTemplate: false, source: hr })).toEqual(hr);
    expect(startAimDefaults({ start: "template", asTemplate: true, source: hr })).toEqual(hr);
  });

  it("page blanche : celle du sportif", () => {
    expect(startAimDefaults({ start: "blank", asTemplate: false, source: null })).toEqual({
      running: "pace",
      strength: "kg",
    });
  });
});
