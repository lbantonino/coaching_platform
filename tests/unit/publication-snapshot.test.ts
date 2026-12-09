import { describe, expect, it } from "vitest";

import { readPublicationSnapshot } from "@/domain/training/publication-snapshot";

// La photo d'une version publiée (snapshot_json) : ce que lit le sportif (jours fixés, semaines
// allégées et leurs noms, objectif de course) et son PDF. Relecture de la tranche 5 (C1) : une
// discipline « other » (vélo, natation… depuis les sports élargis) faisait tomber TOUTE la photo.
const photo = {
  discipline: "other",
  sessionsPerWeek: 3,
  goal: { raceName: "Gran Fondo", raceDate: "2027-05-02" },
  weeks: [
    { index: 1, label: "Base", light: false, scheduling: "fixed" },
    { index: 2, label: null, light: true, scheduling: "ordered" },
  ],
};

describe("readPublicationSnapshot", () => {
  it("garde tout d'une version publiée en discipline « other »", () => {
    const read = readPublicationSnapshot(photo);
    expect(read.discipline).toBe("other");
    expect(read.sessionsPerWeek).toBe(3);
    expect(read.goal?.raceName).toBe("Gran Fondo");
    expect(read.weeks).toEqual([
      { index: 1, label: "Base", light: false, scheduling: "fixed" },
      { index: 2, label: null, light: true, scheduling: "ordered" },
    ]);
  });

  it("une valeur inconnue ne fait jamais tomber le reste", () => {
    const read = readPublicationSnapshot({
      ...photo,
      discipline: "padel-libre",
      sessionsPerWeek: "x",
    });
    expect(read.discipline).toBeNull();
    expect(read.sessionsPerWeek).toBeNull();
    expect(read.weeks[0]?.scheduling).toBe("fixed");
    expect(read.goal?.raceName).toBe("Gran Fondo");
  });

  it("une photo absente ou illisible : rien, sans erreur", () => {
    expect(readPublicationSnapshot(null)).toEqual({
      discipline: null,
      sessionsPerWeek: null,
      goal: null,
      weeks: [],
    });
    expect(readPublicationSnapshot("oups").weeks).toEqual([]);
  });
});
