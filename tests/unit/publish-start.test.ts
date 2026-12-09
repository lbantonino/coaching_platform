import { describe, expect, it } from "vitest";

import { mondayLabel, publishMondays } from "@/domain/training/publish-start";

// Tranche 7 : « À partir du lundi … ⌄ » dans la fenêtre « Publier » (maquette v18).
describe("les lundis proposés à la publication", () => {
  it("la date du brouillon, même passée, puis les lundis à partir de la semaine en cours", () => {
    expect(publishMondays("2026-11-30", "2026-12-09", 3)).toEqual([
      "2026-11-30",
      "2026-12-07",
      "2026-12-14",
      "2026-12-21",
    ]);
  });

  it("pas de doublon quand la date du brouillon est déjà dans la liste", () => {
    expect(publishMondays("2026-12-14", "2026-12-09", 3)).toEqual([
      "2026-12-07",
      "2026-12-14",
      "2026-12-21",
    ]);
  });

  it("26 lundis par défaut, aujourd'hui un lundi compris", () => {
    const list = publishMondays("2026-12-07", "2026-12-07");
    expect(list).toHaveLength(26);
    expect(list[0]).toBe("2026-12-07");
    expect(list[25]).toBe("2027-05-31");
  });
});

describe("le libellé d'un lundi", () => {
  it("sans l'année quand c'est celle d'aujourd'hui", () => {
    expect(mondayLabel("2026-11-30", "2026-12-09")).toBe("lundi 30 novembre");
  });

  it("avec l'année quand elle diffère", () => {
    expect(mondayLabel("2027-01-04", "2026-12-09")).toBe("lundi 4 janvier 2027");
  });
});
