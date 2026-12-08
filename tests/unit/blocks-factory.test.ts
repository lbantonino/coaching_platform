import { describe, expect, it } from "vitest";

import {
  INSERTS,
  makeInsert,
  NEEDS_EXERCISES,
  SPORT_CHOICES,
  sportStep,
  stationStep,
  type PickedExercise,
} from "@/domain/training/blocks/factory";
import { blockSchema, type Exercise, type Group, type Step } from "@/domain/training/blocks/schema";

const runCtx = {
  sport: "running" as const,
  aims: { running: "pace" as const, strength: "kg" as const },
};
const hrCtx = { ...runCtx, aims: { running: "hr" as const, strength: "kg" as const } };
const bikeCtx = { ...runCtx, sport: "cycling" as const };
const strengthCtx = {
  sport: "strength" as const,
  aims: { running: "pace" as const, strength: "pct" as const },
};
const squat: PickedExercise = { exerciseId: "8a5f1c3e-3a4b-5c6d-8e9f-0a1b2c3d4e5f", name: "Squat" };
const fentes: PickedExercise = { name: "Fentes" };
const gainage: PickedExercise = { name: "Gainage", timed: true };

describe("les blocs à ajouter", () => {
  it("douze choix, dans l'ordre de la maquette", () => {
    expect(INSERTS.map((insert) => insert.label)).toEqual([
      "Étape",
      "Échauffement",
      "Récupération",
      "Répétition",
      "Exercice",
      "Superset",
      "Triset",
      "Circuit",
      "EMOM",
      "AMRAP",
      "For time",
      "Note",
    ]);
    expect([...NEEDS_EXERCISES].sort()).toEqual(
      ["amrap", "circuit", "emom", "exercise", "fortime", "superset", "triset"].sort(),
    );
  });

  it("étape de course : 10 min à 5:45 /km ; en zones : Zone 2", () => {
    expect(makeInsert("step", runCtx)[0]).toMatchObject({
      t: "step",
      role: "work",
      measure: { type: "time", seconds: 600 },
      target: { type: "pace", fromSecPerKm: 345, toSecPerKm: 345 },
    });
    expect(makeInsert("step", hrCtx)[0]).toMatchObject({ target: { type: "hr", zone: 2 } });
  });

  it("étape d'un autre sport : 10 min, Zone 2", () => {
    expect(makeInsert("step", bikeCtx)[0]).toMatchObject({
      sport: "cycling",
      measure: { type: "time", seconds: 600 },
      target: { type: "hr", zone: 2 },
    });
  });

  it("échauffement 15 min à 6:30 /km ; récupération 2 min sans cible", () => {
    expect(makeInsert("warmup", runCtx)[0]).toMatchObject({
      role: "warmup",
      name: "Échauffement",
      measure: { type: "time", seconds: 900 },
      target: { type: "pace", fromSecPerKm: 390, toSecPerKm: 390 },
    });
    expect(makeInsert("warmup", bikeCtx)[0]).toMatchObject({ target: { type: "hr", zone: 1 } });
    const recovery = makeInsert("recovery", runCtx)[0] as Step;
    expect(recovery).toMatchObject({ role: "recovery", measure: { type: "time", seconds: 120 } });
    expect(recovery.target).toBeUndefined();
  });

  it("répétition de course : Répéter × 4 [400 m, Récup 1 min]", () => {
    const [repeat] = makeInsert("repeat", runCtx) as Group[];
    expect(repeat).toMatchObject({ t: "group", format: "repeat", times: 4 });
    expect(repeat!.items).toMatchObject([
      { t: "step", role: "work", measure: { type: "distance", meters: 400 } },
      { t: "step", role: "recovery", measure: { type: "time", seconds: 60 } },
    ]);
  });

  it("répétition d'un autre sport : Répéter × 4 [5 min Zone 4, Récup 3 min]", () => {
    const [repeat] = makeInsert("repeat", bikeCtx) as Group[];
    expect(repeat!.items).toMatchObject([
      { measure: { type: "time", seconds: 300 }, target: { type: "hr", zone: 4 } },
      { role: "recovery", measure: { type: "time", seconds: 180 } },
    ]);
  });

  it("répétition en musculation : Répéter × 3 [l'exercice choisi]", () => {
    const [repeat] = makeInsert("repeat", strengthCtx, [squat]) as Group[];
    expect(repeat).toMatchObject({ format: "repeat", times: 3, items: [{ name: "Squat" }] });
  });

  it("exercice : 3 séries × 10 reps, repos 1 min 30, 70 % en % du max", () => {
    const [exercise] = makeInsert("exercise", strengthCtx, [squat]) as Exercise[];
    expect(exercise).toMatchObject({
      t: "exercise",
      exerciseId: squat.exerciseId,
      name: "Squat",
      loadMode: "pct",
      restSec: 90,
    });
    expect(exercise!.sets).toEqual([
      { type: "normal", repsMin: 10, pct: 70 },
      { type: "normal", repsMin: 10, pct: 70 },
      { type: "normal", repsMin: 10, pct: 70 },
    ]);
    const [plank] = makeInsert("exercise", runCtx, [gainage]) as Exercise[];
    expect(plank!.sets[0]).toEqual({ type: "normal", seconds: 45 });
  });

  it("superset de deux exercices choisis", () => {
    const [group] = makeInsert("superset", strengthCtx, [squat, fentes]) as Group[];
    expect(group).toMatchObject({ t: "group", format: "superset", times: 3, restSec: 90 });
    expect(group!.items).toHaveLength(2);
    expect((group!.items[0] as Exercise).sets).toHaveLength(1);
    expect(group!.items[0]).not.toHaveProperty("restSec");
  });

  it("circuit, EMOM 12 min, AMRAP 15 min, for time sans limite", () => {
    expect(makeInsert("circuit", strengthCtx, [squat])[0]).toMatchObject({
      format: "circuit",
      times: 3,
      restSec: 60,
    });
    expect(makeInsert("emom", strengthCtx, [squat])[0]).toMatchObject({
      format: "emom",
      minutes: 12,
    });
    expect(makeInsert("amrap", strengthCtx, [squat])[0]).toMatchObject({
      format: "amrap",
      minutes: 15,
    });
    const [fortime] = makeInsert("fortime", strengthCtx, [squat]) as Group[];
    expect(fortime).toMatchObject({ format: "fortime" });
    expect(fortime!.timeCapSec).toBeUndefined();
  });

  it("note : les lignes non vides ; rien si vide", () => {
    expect(makeInsert("text", runCtx, [], "Bois\n\n  régulièrement ")).toMatchObject([
      { t: "text", lines: ["Bois", "régulièrement"] },
    ]);
    expect(makeInsert("text", runCtx, [], "  ")).toEqual([]);
  });

  it("chaque bloc fabriqué passe le schéma", () => {
    for (const ctx of [runCtx, hrCtx, bikeCtx, strengthCtx]) {
      for (const { kind } of INSERTS) {
        for (const block of makeInsert(kind, ctx, [squat, fentes, gainage], "Gainage 3 x 45 s")) {
          expect(blockSchema.safeParse(block).success, `${ctx.sport} ${kind}`).toBe(true);
        }
        for (const block of makeInsert(kind, ctx)) {
          expect(blockSchema.safeParse(block).success, `${ctx.sport} ${kind} vide`).toBe(true);
        }
      }
    }
  });

  it("chaque bloc a un nouvel id", () => {
    const [a] = makeInsert("step", runCtx);
    const [b] = makeInsert("step", runCtx);
    expect(a!.id).not.toBe(b!.id);
  });
});

describe("stations et sports", () => {
  it("station Sled push : 50 m, charge officielle", () => {
    expect(stationStep("sled_push")).toMatchObject({
      t: "step",
      role: "work",
      sport: "hyrox",
      station: "sled_push",
      name: "Sled push",
      measure: { type: "distance", meters: 50 },
      load: { type: "official" },
    });
  });
  it("wall balls : 100 reps ; SkiErg sans charge", () => {
    expect(stationStep("wall_balls")).toMatchObject({ measure: { type: "reps", reps: 100 } });
    expect(stationStep("skierg").load).toBeUndefined();
  });
  it("étape d'un sport : 30 min, Zone 2 ; un sport écrit à la main garde son nom", () => {
    expect(sportStep("swimming")).toMatchObject({
      sport: "swimming",
      measure: { type: "time", seconds: 1800 },
      target: { type: "hr", zone: 2 },
    });
    expect(sportStep("other", "Padel")).toMatchObject({ sport: "other", name: "Padel" });
    expect(blockSchema.safeParse(stationStep("farmers_carry")).success).toBe(true);
  });
  it("les huit sports à choisir", () => {
    expect(SPORT_CHOICES.map((choice) => choice.label)).toEqual([
      "Running",
      "Musculation",
      "Hyrox",
      "Vélo",
      "Natation",
      "Corde à sauter",
      "Mobilité",
      "Marche",
    ]);
  });
});
