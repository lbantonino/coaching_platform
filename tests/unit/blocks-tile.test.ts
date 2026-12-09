import { describe, expect, it } from "vitest";

import type { Block, SessionContentV3 } from "@/domain/training/blocks/schema";
import { clockText, tileModel, tileStats } from "@/domain/training/blocks/tile";

// La case d'une séance dans l'agenda (maquette v18, tileBody, tileRows, fmtClock) : la durée façon
// Garmin et les km en haut, puis chaque étape (nom, valeur en gris), un groupe dans son cadre
// « Répéter ×6 », le repos d'un exercice dans sa ligne, et « + N autres » au-delà du plafond.

const content = (sport: SessionContentV3["sport"], items: Block[]): SessionContentV3 => ({
  format: "blocks",
  sport,
  items,
});

const running = content("running", [
  { id: "w", t: "step", role: "warmup", measure: { type: "time", seconds: 900 } },
  {
    id: "r",
    t: "group",
    format: "repeat",
    times: 6,
    items: [
      {
        id: "f",
        t: "step",
        role: "work",
        measure: { type: "distance", meters: 1000 },
        target: { type: "pace", fromSecPerKm: 225, toSecPerKm: 225 },
      },
      { id: "rc", t: "step", role: "recovery", measure: { type: "time", seconds: 120 } },
    ],
  },
  { id: "c", t: "step", role: "cooldown", measure: { type: "time", seconds: 600 } },
]);

const strength = content("strength", [
  {
    id: "sq",
    t: "exercise",
    name: "Squat",
    loadMode: "kg",
    restSec: 120,
    sets: Array.from({ length: 4 }, () => ({ type: "normal" as const, repsMin: 8, kg: 60 })),
  },
  {
    id: "ss",
    t: "group",
    format: "superset",
    times: 3,
    items: [
      {
        id: "a",
        t: "exercise",
        name: "Fentes",
        loadMode: "kg",
        sets: [{ type: "normal", repsMin: 10, kg: 20 }],
      },
      {
        id: "b",
        t: "exercise",
        name: "Gainage",
        loadMode: "bw",
        sets: [{ type: "normal", seconds: 45 }],
      },
    ],
  },
]);

describe("l'horloge de la case", () => {
  it("1:07:00 au-delà d'une heure, 45:00 en dessous", () => {
    expect(clockText(4020)).toBe("1:07:00");
    expect(clockText(2700)).toBe("45:00");
    expect(clockText(20)).toBe("1:00");
  });
});

describe("les lignes de la case", () => {
  it("course : échauffement, « Répéter ×6 » et ses deux lignes, retour au calme", () => {
    const { rows, more } = tileModel(running, 12);
    expect(more).toBe(0);
    expect(rows).toEqual([
      { kind: "step", role: "warmup", tone: "run", name: "Échauffement", value: "15 min" },
      {
        kind: "group",
        format: "repeat",
        word: "Répéter",
        badge: "×6",
        rows: [
          { kind: "step", role: "work", tone: "run", name: "1000 m", value: "3:45 /km" },
          { kind: "step", role: "rest", tone: "rest", name: "Récup", value: "2 min" },
        ],
      },
      { kind: "step", role: "cooldown", tone: "run", name: "Retour au calme", value: "10 min" },
    ]);
  });

  it("musculation : « 4 séries · 8 reps · 60 kg », le repos dans la ligne", () => {
    const [squat] = tileModel(strength, 12).rows;
    expect(squat).toEqual({
      kind: "step",
      role: "work",
      tone: "strength",
      name: "Squat",
      value: "4 séries · 8 reps · 60 kg",
      rest: "repos 2 min",
    });
  });

  it("superset : « Superset », « 3 séries », sans compter les séries de chaque exercice", () => {
    const group = tileModel(strength, 12).rows[1];
    expect(group).toMatchObject({ kind: "group", word: "Superset", badge: "3 séries" });
    if (group.kind !== "group") throw new Error("groupe attendu");
    expect(group.rows.map((row) => (row.kind === "step" ? row.value : ""))).toEqual([
      "10 reps · 20 kg",
      "45 s",
    ]);
  });

  it("un texte libre montre sa première ligne ; un texte vide ne compte pas", () => {
    const notes = content("running", [
      { id: "t1", t: "text", lines: ["Footing souple", "au feeling"] },
      { id: "t2", t: "text", lines: [] },
      { id: "t3", t: "text", title: "Échauffement", lines: ["Gammes"] },
    ]);
    expect(tileModel(notes, 12).rows).toEqual([
      { kind: "note", text: "Footing souple" },
      { kind: "note", text: "Échauffement" },
    ]);
  });

  it("au-delà du plafond : « + N autres » (un groupe compte pour une ligne, ses lignes aussi)", () => {
    const { rows, more } = tileModel(running, 3);
    // Échauffement (1), Répéter (2), 1000 m (3) ; la récup et le retour au calme restent.
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ kind: "group", rows: [{ name: "1000 m" }] });
    expect(more).toBe(2);
  });
});

describe("la couleur de chaque ligne", () => {
  it("station Hyrox jaune, course bleue dans une séance Hyrox, autre sport gris", () => {
    const hyrox = content("hyrox", [
      {
        id: "s",
        t: "step",
        role: "work",
        station: "sled_push",
        measure: { type: "distance", meters: 50 },
      },
      { id: "r", t: "step", role: "work", measure: { type: "distance", meters: 1000 } },
      {
        id: "v",
        t: "step",
        role: "work",
        sport: "cycling",
        measure: { type: "time", seconds: 600 },
      },
    ]);
    expect(tileModel(hyrox, 12).rows.map((row) => (row.kind === "step" ? row.tone : null))).toEqual(
      ["hyrox", "run", "other"],
    );
  });
});

describe("la durée et les km de la case", () => {
  it("la durée enregistrée (elle garde la correction du coach) et les km de course", () => {
    expect(tileStats(running, 67)).toEqual({ clock: "1:07:00", km: expect.stringMatching(/km$/) });
  });

  it("pas de km pour la musculation ; rien pour une séance vide", () => {
    expect(tileStats(strength, 45)).toEqual({ clock: "45:00", km: null });
    expect(tileStats(content("running", []), 0)).toEqual({ clock: null, km: null });
  });
});
