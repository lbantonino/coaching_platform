import { describe, expect, it } from "vitest";

import {
  SESSION_TEMPLATE_GROUPS,
  sessionTemplateGroup,
  sessionTemplateLabel,
} from "@/domain/training/template-groups";

// Onglet « Modèles de séance » (tranche 5, maquette v18) : les modèles groupés par sport.
describe("sessionTemplateGroup", () => {
  it("garde la musculation, Hyrox et le running dans leur groupe", () => {
    expect(sessionTemplateGroup("strength", false)).toBe("strength");
    expect(sessionTemplateGroup("hyrox", false)).toBe("hyrox");
    expect(sessionTemplateGroup("running", false)).toBe("running");
  });
  it("range les autres sports (vélo, natation, ancien « hybride ») dans « Autres sports »", () => {
    expect(sessionTemplateGroup("cycling", false)).toBe("other");
    expect(sessionTemplateGroup("swimming", false)).toBe("other");
    expect(sessionTemplateGroup("hybrid", false)).toBe("other");
    expect(sessionTemplateGroup("other", false)).toBe("other");
  });
  it("un modèle encore vide est « À écrire », quel que soit son sport", () => {
    expect(sessionTemplateGroup("strength", true)).toBe("draft");
  });
  it("donne les groupes dans l'ordre de la maquette", () => {
    expect(SESSION_TEMPLATE_GROUPS.map((group) => group.label)).toEqual([
      "Musculation",
      "Hyrox",
      "Running",
      "Autres sports",
      "À écrire",
    ]);
  });
});

describe("sessionTemplateLabel", () => {
  it("écrit le sport de la séance, « À écrire » si elle est vide", () => {
    expect(sessionTemplateLabel("cycling", false)).toBe("Vélo");
    expect(sessionTemplateLabel("strength", false)).toBe("Musculation");
    expect(sessionTemplateLabel("hybrid", false)).toBe("Hybride");
    expect(sessionTemplateLabel("running", true)).toBe("À écrire");
  });
});
