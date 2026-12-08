import { describe, expect, it } from "vitest";

import { sportChoice, withDivision, withSport } from "@/domain/training/blocks/session";
import type { SessionContentV3 } from "@/domain/training/blocks/schema";

// L'en-tête d'une séance en blocs : sa discipline (un sport de la liste ou un nom écrit à la main) et
// la catégorie Hyrox qui fixe ses charges.
const running: SessionContentV3 = {
  format: "blocks",
  sport: "running",
  items: [
    { id: "bwarm000001", t: "step", role: "warmup", measure: { type: "time", seconds: 900 } },
  ],
};

describe("withSport", () => {
  it("passe la séance au vélo et garde ses blocs", () => {
    const next = withSport(running, "cycling");
    expect(next.sport).toBe("cycling");
    expect(next.sportName).toBeUndefined();
    expect(next.items).toBe(running.items);
  });

  it("un sport écrit à la main garde son nom, un sport de la liste le perd", () => {
    const padel = withSport(running, "other", "Padel");
    expect(padel).toMatchObject({ sport: "other", sportName: "Padel" });
    const back = withSport(padel, "strength");
    expect(back.sport).toBe("strength");
    expect("sportName" in back).toBe(false);
  });

  it("garde la catégorie Hyrox fixée (elle ne compte que pour une séance Hyrox)", () => {
    const hyrox = withDivision(withSport(running, "hyrox"), "men_pro");
    expect(withSport(hyrox, "running").hyroxDivision).toBe("men_pro");
  });
});

describe("sportChoice", () => {
  it("reconnaît un sport de la liste par son nom, sans accents ni majuscules", () => {
    expect(sportChoice("velo")).toEqual({ sport: "cycling" });
    expect(sportChoice("  Natation ")).toEqual({ sport: "swimming" });
    expect(sportChoice("cycling")).toEqual({ sport: "cycling" });
  });

  it("un autre nom devient un sport écrit à la main, avec une majuscule", () => {
    expect(sportChoice("padel")).toEqual({ sport: "other", sportName: "Padel" });
    expect(sportChoice("other:Aviron")).toEqual({ sport: "other", sportName: "Aviron" });
  });

  it("refuse un nom vide et coupe à 40 caractères", () => {
    expect(sportChoice("   ")).toBeNull();
    expect(sportChoice("other:")).toBeNull();
    expect(sportChoice("x".repeat(60))?.sportName).toHaveLength(40);
  });
});

describe("withDivision", () => {
  it("fixe une catégorie, puis revient à celle du sportif", () => {
    const fixed = withDivision(running, "women_open");
    expect(fixed.hyroxDivision).toBe("women_open");
    const back = withDivision(fixed, null);
    expect("hyroxDivision" in back).toBe(false);
  });
});
