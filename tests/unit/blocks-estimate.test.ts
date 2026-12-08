import { describe, expect, it } from "vitest";

import { estimateBlocks } from "@/domain/training/blocks/estimate";
import type {
  Block,
  Exercise,
  Group,
  SessionContentV3,
  Step,
} from "@/domain/training/blocks/schema";

let n = 0;
const id = () => `b${++n}`;
const step = (partial: Partial<Step>): Step => ({
  id: id(),
  t: "step",
  role: "work",
  measure: { type: "open" },
  ...partial,
});
const warmup = (seconds: number) => step({ role: "warmup", measure: { type: "time", seconds } });
const cooldown = (seconds: number) =>
  step({ role: "cooldown", measure: { type: "time", seconds } });
const run = (meters: number, paceSec: number) =>
  step({
    measure: { type: "distance", meters },
    target: { type: "pace", fromSecPerKm: paceSec, toSecPerKm: paceSec },
  });
const recovery = (seconds: number) =>
  step({ role: "recovery", measure: { type: "time", seconds } });
const repeat = (times: number, items: Block[], extra: Partial<Group> = {}): Group => ({
  id: id(),
  t: "group",
  format: "repeat",
  times,
  items,
  ...extra,
});
const exercise = (name: string, sets: number, reps: number, restSec?: number): Exercise => ({
  id: id(),
  t: "exercise",
  name,
  loadMode: "kg",
  sets: Array.from({ length: sets }, () => ({ type: "normal" as const, repsMin: reps })),
  ...(restSec !== undefined ? { restSec } : {}),
});
const squat = (sets: number, reps: number, restSec?: number) =>
  exercise("Squat", sets, reps, restSec);
const row = (sets: number, reps: number) => exercise("Rowing", sets, reps);
const superset = (times: number, restSec: number, items: Block[]): Group => ({
  id: id(),
  t: "group",
  format: "superset",
  times,
  restSec,
  items,
});
const emom = (minutes: number, items: Block[]): Group => ({
  id: id(),
  t: "group",
  format: "emom",
  minutes,
  items,
});
const amrap = (minutes: number, items: Block[]): Group => ({
  id: id(),
  t: "group",
  format: "amrap",
  minutes,
  items,
});
const bike = (seconds: number) => step({ sport: "cycling", measure: { type: "time", seconds } });
const runningContent = (items: Block[]): SessionContentV3 => ({
  format: "blocks",
  sport: "running",
  items,
});
const strengthContent = (items: Block[]): SessionContentV3 => ({
  format: "blocks",
  sport: "strength",
  items,
});

describe("estimateBlocks", () => {
  it("course : échauffement, 6 × (1000 m à 4:10 + récup 1:30), retour au calme", () => {
    const e = estimateBlocks(
      runningContent([warmup(900), repeat(6, [run(1000, 250), recovery(90)]), cooldown(600)]),
    );
    expect(e.seconds).toBe(900 + 6 * (250 + 90) + 600); // 3540
    expect(Math.round(e.runMeters)).toBe(2500 + 6000 + 1667); // 10167
  });

  it("zone 2 avec une VMA de 15 : 342,9 s/km", () => {
    const e = estimateBlocks(
      runningContent([
        step({ measure: { type: "time", seconds: 3600 }, target: { type: "hr", zone: 2 } }),
      ]),
    );
    expect(Math.round(e.runMeters)).toBe(10500);
  });

  it("la VMA du sportif, le % de VMA et les allures nommées", () => {
    const hour = { type: "time" as const, seconds: 3600 };
    const meters = (target: Step["target"], vmaKmh?: number) =>
      Math.round(
        estimateBlocks(runningContent([step({ measure: hour, target })]), { vmaKmh }).runMeters,
      );
    expect(meters({ type: "hr", zone: 2 }, 18)).toBe(12600);
    expect(meters({ type: "vma", from: 90, to: 100 })).toBe(14250);
    expect(meters({ type: "named", name: "seuil" })).toBe(12750);
    expect(meters({ type: "named", name: "Allure semi-marathon" })).toBe(12750);
    expect(meters({ type: "named", name: "allure 10 km" })).toBe(13500);
    expect(meters(undefined)).toBe(10000);
  });

  it("récup en distance : à 450 s/km, 720 s/km en marchant", () => {
    const trot = step({ role: "recovery", measure: { type: "distance", meters: 200 } });
    const walk = step({
      role: "recovery",
      name: "Récup marchée",
      measure: { type: "distance", meters: 200 },
    });
    expect(estimateBlocks(runningContent([trot]))).toMatchObject({ seconds: 90, runMeters: 200 });
    expect(estimateBlocks(runningContent([walk])).seconds).toBe(144);
  });

  it("Répéter sans la dernière récup, avec repos entre les séries", () => {
    const e = estimateBlocks(
      runningContent([
        repeat(4, [run(400, 250), recovery(60)], { restSec: 120, skipLastRest: true }),
      ]),
    );
    expect(e.seconds).toBe(4 * (100 + 60) + 3 * 120 - 60);
  });

  it("muscu : 4 × 8 reps, repos 2 min", () => {
    expect(estimateBlocks(strengthContent([squat(4, 8, 120)])).seconds).toBe(4 * 28 + 3 * 120); // 472
  });

  it("muscu : repos de 75 s par défaut, secondes tenues, mètres, et le compte des exercices", () => {
    const plank: Exercise = {
      ...squat(3, 1),
      name: "Planche",
      sets: Array.from({ length: 3 }, () => ({ type: "normal" as const, seconds: 30 })),
    };
    const carry: Exercise = {
      ...squat(1, 1),
      name: "Farmers",
      sets: [{ type: "normal", meters: 24 }],
    };
    const e = estimateBlocks(strengthContent([squat(2, 10), plank, carry]));
    expect(e.seconds).toBe(2 * 35 + 75 + 3 * 30 + 2 * 75 + 20);
    expect(e.exercises).toBe(3);
  });

  it("superset 4 tours de 2 exercices, repos 1:30 entre les tours", () => {
    expect(
      estimateBlocks(strengthContent([superset(4, 90, [squat(1, 8), row(1, 8)])])).seconds,
    ).toBe(4 * (43 + 43) + 3 * 90); // 614
  });

  it("EMOM 12 min et AMRAP 15 min", () => {
    expect(estimateBlocks(strengthContent([emom(12, [squat(1, 5)])])).seconds).toBe(720);
    expect(estimateBlocks(strengthContent([amrap(15, [squat(1, 5)])])).seconds).toBe(900);
    const capped: Group = { ...amrap(1, [squat(1, 5)]), minutes: undefined, timeCapSec: 600 };
    expect(estimateBlocks(strengthContent([capped])).seconds).toBe(600);
  });

  // Revue finale C2 : un for time de 3 tours compte ses 3 tours et le repos entre eux.
  it("for time 3 tours de 1000 m, repos 1 min : 3 km", () => {
    const rounds: Group = {
      id: id(),
      t: "group",
      format: "fortime",
      times: 3,
      restSec: 60,
      items: [run(1000, 300)],
    };
    expect(estimateBlocks(runningContent([rounds]))).toMatchObject({
      seconds: 3 * 300 + 2 * 60,
      runMeters: 3000,
    });
  });

  it("vélo 30 min : pas de distance de course", () => {
    const e = estimateBlocks({ format: "blocks", sport: "cycling", items: [bike(1800)] });
    expect(e).toMatchObject({ seconds: 1800, runMeters: 0 });
  });

  it("autres sports en distance : vitesse du sport, séries, et mètres par sport", () => {
    const swim = step({ sport: "swimming", measure: { type: "distance", meters: 400 } });
    const sled = step({
      station: "sled_push",
      sets: 4,
      measure: { type: "distance", meters: 12.5 },
    });
    const ski = step({ station: "skierg", measure: { type: "distance", meters: 500 } });
    const e = estimateBlocks({ format: "blocks", sport: "hyrox", items: [swim, sled, ski] });
    expect(e.seconds).toBeCloseTo(480 + 50 / 0.9 + 130);
    expect(e.meters).toEqual({ swimming: 400 });
    expect(e.runMeters).toBe(0);
  });

  it("répétitions à 3 s, lignes droites à 25 s, texte et effort libre à 0", () => {
    const e = estimateBlocks({
      format: "blocks",
      sport: "hyrox",
      items: [
        step({ station: "wall_balls", measure: { type: "reps", reps: 50 } }),
        step({ sport: "running", measure: { type: "count", count: 4 } }),
        step({ measure: { type: "open" } }),
        { id: "n1", t: "text", lines: ["Bois"] },
      ],
    });
    expect(e.seconds).toBe(150 + 100);
  });

  // Relecture finale, I4 : une séance de musculation v2 comptait 10 min d'échauffement et 5 min de
  // retour au calme ; convertis en texte, ils comptent toujours (quel que soit le sport).
  it("texte « Échauffement » : 10 min ; « Retour au calme » : 5 min ; une consigne : 0", () => {
    const e = estimateBlocks(
      strengthContent([
        { id: "warmup", t: "text", title: "Échauffement", lines: ["Rameur + mobilité"] },
        squat(3, 5, 120),
        { id: "n", t: "text", title: "Conseil", lines: ["Bois entre les séries"] },
        { id: "cooldown", t: "text", title: "Retour au calme", lines: ["Étirements"] },
      ]),
    );
    const alone = estimateBlocks(strengthContent([squat(3, 5, 120)]));
    expect(e.seconds - alone.seconds).toBe(600 + 300);
    const run = estimateBlocks(
      runningContent([{ id: "w", t: "text", title: "Échauffement", lines: ["Gammes"] }]),
    );
    expect(run.seconds).toBe(600);
  });
});
