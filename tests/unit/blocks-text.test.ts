import { describe, expect, it } from "vitest";

import type {
  Block,
  BlockSet,
  Exercise,
  Group,
  SessionContentV3,
  Step,
  Target,
} from "@/domain/training/blocks/schema";
import {
  abbreviate,
  blocksHeadline,
  blocksStats,
  exerciseText,
  formatDistance,
  formatDuration,
  formatTotalDistance,
  groupText,
  partsText,
  shortParts,
  stepTag,
  stepText,
  targetShort,
  targetText,
  type TextContext,
} from "@/domain/training/blocks/text";

const EX_ID = "3f1e2d4c-5b6a-4c7d-8e9f-0a1b2c3d4e5f";
const running: TextContext = { sport: "running", inRepeat: false, inRounds: false };
const inRepeat: TextContext = { ...running, inRepeat: true };
const hyroxCtx: TextContext = { sport: "hyrox", inRepeat: false, inRounds: false };
const strengthCtx: TextContext = { sport: "strength", inRepeat: false, inRounds: false };
const inRounds: TextContext = { ...strengthCtx, inRounds: true };

const step = (partial: Partial<Step>): Step => ({
  id: "s1",
  t: "step",
  role: "work",
  measure: { type: "open" },
  ...partial,
});
const pace = (from: number, to = from): Target => ({
  type: "pace",
  fromSecPerKm: from,
  toSecPerKm: to,
});
const run1000 = step({ measure: { type: "distance", meters: 1000 }, target: pace(250) });
const sets = (count: number, set: BlockSet): BlockSet[] => Array.from({ length: count }, () => set);
const exercise = (partial: Partial<Exercise>): Exercise => ({
  id: "x1",
  t: "exercise",
  name: "Squat",
  loadMode: "kg",
  sets: sets(4, { type: "normal", repsMin: 8, kg: 60 }),
  ...partial,
});
const group = (partial: Partial<Group>): Group => ({
  id: "g1",
  t: "group",
  format: "repeat",
  items: [run1000],
  ...partial,
});
const lift = (name: string): Exercise => exercise({ id: name, name });

describe("formats", () => {
  it("durées", () => {
    expect([45, 300, 90, 65, 4800, 5430].map(formatDuration)).toEqual([
      "45 s",
      "5 min",
      "1 min 30",
      "1 min 05",
      "80 min",
      "90 min 30",
    ]);
  });

  it("distances", () => {
    expect([400, 1000, 12.5, 3000, 10_500].map(formatDistance)).toEqual([
      "400 m",
      "1000 m",
      "12,5 m",
      "3 km",
      "10,5 km",
    ]);
  });

  it("distances totales : au dixième de km, sinon à 50 m", () => {
    expect([10_630, 820, 830].map(formatTotalDistance)).toEqual(["10,6 km", "800 m", "850 m"]);
  });
});

describe("cibles", () => {
  it("allures", () => {
    expect(targetText(pace(250))).toBe("4:10 /km");
    expect(targetText(pace(270, 280))).toBe("4:30–4:40 /km");
    expect(targetText({ type: "pace100", fromSec: 105, toSec: 105 })).toBe("1:45 /100 m");
    expect(targetText({ type: "pace500", fromSec: 115, toSec: 120 })).toBe("1:55–2:00 /500 m");
    expect(targetText({ type: "speed", fromKmh: 25, toKmh: 28 })).toBe("25–28 km/h");
  });

  it("fréquence cardiaque", () => {
    expect(targetText({ type: "hr", zone: 2 })).toBe("Z2");
    expect(targetText({ type: "hr", zone: 2, bpmFrom: 129, bpmTo: 142 })).toBe("Z2 · 129–142 bpm");
    expect(targetText({ type: "hr", bpmFrom: 140, bpmTo: 150 })).toBe("140–150 bpm");
  });

  it("pourcentages, puissance, RPE, allure nommée", () => {
    expect(targetText({ type: "hrPercent", from: 70, to: 80 })).toBe("70–80 % FC max");
    expect(targetText({ type: "vma", from: 90, to: 90 })).toBe("90 % VMA");
    expect(targetText({ type: "vma", from: 85, to: 90 })).toBe("85–90 % VMA");
    expect(targetText({ type: "ftp", from: 85, to: 85 })).toBe("85 % FTP");
    expect(targetText({ type: "watts", from: 200, to: 220 })).toBe("200–220 W");
    expect(targetText({ type: "rpe", value: 7 })).toBe("RPE 7");
    expect(targetText({ type: "named", name: "seuil" })).toBe("seuil");
  });

  it("forme courte", () => {
    expect(targetShort({ type: "hr", zone: 2 })).toBe("Z2");
    expect(targetShort(pace(250))).toBe("à 4:10 /km");
    expect(targetShort({ type: "named", name: "seuil" })).toBe("seuil");
    expect(targetShort({ type: "ftp", from: 85, to: 85 })).toBe("à 85 % FTP");
  });
});

describe("étapes", () => {
  it("course 1000 m à 4:10", () => {
    expect(stepText(run1000, running)).toEqual({
      name: "Course à pied",
      lines: ["1000 m · 4:10 /km"],
      sub: [],
    });
  });

  it("la même dans une répétition", () => {
    expect(stepText(run1000, inRepeat)).toMatchObject({ name: "1000 m", lines: ["4:10 /km"] });
  });

  it("échauffement 15 min Z2", () => {
    const warm = step({
      role: "warmup",
      measure: { type: "time", seconds: 900 },
      target: { type: "hr", zone: 2 },
    });
    expect(stepText(warm, running)).toMatchObject({ name: "Échauffement", lines: ["15 min · Z2"] });
  });

  it("récup et repos", () => {
    const trot = step({
      role: "recovery",
      name: "Récup trottinée",
      measure: { type: "time", seconds: 90 },
    });
    const rest = step({ role: "rest", measure: { type: "time", seconds: 120 } });
    expect(stepText(trot, running)).toMatchObject({ name: "Récup", lines: ["1 min 30"] });
    expect(stepText(rest, running)).toMatchObject({ name: "Repos", lines: ["2 min"] });
  });

  it("station : séries, charge officielle figée", () => {
    const sled = step({
      station: "sled_push",
      sets: 4,
      measure: { type: "distance", meters: 12.5 },
      load: { type: "official", kg: 152 },
    });
    expect(stepText(sled, hyroxCtx)).toMatchObject({
      name: "Sled push",
      lines: ["4 × 12,5 m · 152 kg"],
    });
  });

  it("farmers carry : 2 × kg ; officielle sans kg ; officielle d'après la catégorie", () => {
    const farmers = (load: Step["load"]) =>
      step({ station: "farmers_carry", measure: { type: "distance", meters: 200 }, load });
    expect(stepText(farmers({ type: "official", kg: 24 }), hyroxCtx).lines).toEqual([
      "200 m · 2 × 24 kg",
    ]);
    expect(stepText(farmers({ type: "official" }), hyroxCtx).lines).toEqual([
      "200 m · charge officielle",
    ]);
    expect(
      stepText(farmers({ type: "official" }), { ...hyroxCtx, hyroxDivision: "men_pro" }).lines,
    ).toEqual(["200 m · 2 × 32 kg"]);
  });

  it("wall balls 100 reps", () => {
    const balls = step({ station: "wall_balls", measure: { type: "reps", reps: 100 } });
    expect(stepText(balls, hyroxCtx).lines).toEqual(["100 reps"]);
  });

  it("course Hyrox avec temps cible", () => {
    const hyroxRun = step({
      sport: "running",
      measure: { type: "distance", meters: 1000 },
      target: pace(300),
      goalSec: 240,
    });
    expect(stepText(hyroxRun, hyroxCtx)).toMatchObject({
      lines: ["1000 m · 5:00 /km"],
      sub: ["Temps cible 4:00"],
    });
  });

  it("rameur, transition, vélo", () => {
    const rower = step({
      station: "rowing",
      measure: { type: "distance", meters: 500 },
      target: { type: "pace500", fromSec: 115, toSec: 115 },
    });
    const transition = step({
      role: "rest",
      name: "Transition",
      measure: { type: "time", seconds: 60 },
    });
    const bike = step({
      sport: "cycling",
      measure: { type: "time", seconds: 1800 },
      target: { type: "ftp", from: 85, to: 85 },
    });
    expect(stepText(rower, hyroxCtx).lines).toEqual(["500 m · 1:55 /500 m"]);
    expect(stepText(transition, hyroxCtx)).toMatchObject({ name: "Transition", lines: ["1 min"] });
    expect(stepText(bike, hyroxCtx)).toMatchObject({ name: "Vélo", lines: ["30 min · 85 % FTP"] });
  });

  it("une récup nommée autrement garde son nom dessous, la note aussi", () => {
    const trot = step({
      role: "recovery",
      name: "Trot",
      measure: { type: "time", seconds: 120 },
      note: "Très lent",
    });
    expect(stepText(trot, running)).toEqual({
      name: "Récup",
      lines: ["2 min"],
      sub: ["Trot", "Très lent"],
    });
  });
});

describe("exercices", () => {
  it("squat 4 × 8 à 60 kg, repos 2 min", () => {
    expect(exerciseText(exercise({ restSec: 120 }), strengthCtx)).toEqual({
      name: "Squat",
      lines: ["4 séries · 8 reps · 60 kg"],
      sub: ["Repos 2 min / série"],
    });
  });

  it("% du max : sans max, avec kg figés, avec le max du sportif", () => {
    const pct = (set: Partial<BlockSet>) =>
      exercise({
        exerciseId: EX_ID,
        loadMode: "pct",
        sets: sets(4, { type: "normal", repsMin: 8, pct: 70, ...set }),
      });
    expect(exerciseText(pct({}), strengthCtx).lines).toEqual(["4 séries · 8 reps · 70 % max"]);
    expect(exerciseText(pct({ kg: 60 }), strengthCtx).lines).toEqual([
      "4 séries · 8 reps · 70 % max (≈ 60 kg)",
    ]);
    expect(exerciseText(pct({}), { ...strengthCtx, maxes: { [EX_ID]: 86 } }).lines).toEqual([
      "4 séries · 8 reps · 70 % max (≈ 60 kg)",
    ]);
  });

  it("pyramide 5-3-1 à 80 kg", () => {
    const pyramid = exercise({
      sets: [5, 3, 1].map((reps) => ({ type: "normal" as const, repsMin: reps, kg: 80 })),
    });
    expect(exerciseText(pyramid, strengthCtx).lines).toEqual(["3 séries · 5-3-1 reps · 80 kg"]);
  });

  it("séries différentes : une ligne par série", () => {
    const climbing = exercise({
      sets: [60, 65, 70].map((kg) => ({ type: "normal" as const, repsMin: 8, kg })),
    });
    expect(exerciseText(climbing, strengthCtx).lines).toEqual([
      "Série 1 · 8 reps · 60 kg",
      "Série 2 · 8 reps · 65 kg",
      "Série 3 · 8 reps · 70 kg",
    ]);
  });

  it("séries d'échauffement à part", () => {
    const withWarmup = exercise({
      sets: [
        ...sets(2, { type: "warmup", repsMin: 10, kg: 40 }),
        ...sets(4, { type: "normal", repsMin: 8, kg: 60 }),
      ],
    });
    expect(exerciseText(withWarmup, strengthCtx).lines).toEqual([
      "Échauffement : 2 séries · 10 reps · 40 kg",
      "4 séries · 8 reps · 60 kg",
    ]);
  });

  it("max reps, secondes, mètres, tempo et note ; jamais de RIR ni de RPE de série (décision du 17/11)", () => {
    const text = (partial: Partial<Exercise>) => exerciseText(exercise(partial), strengthCtx);
    expect(
      text({ loadMode: "bw", sets: sets(3, { type: "normal", toFailure: true }) }).lines,
    ).toEqual(["3 séries · max reps"]);
    expect(text({ loadMode: "bw", sets: sets(3, { type: "normal", seconds: 30 }) }).lines).toEqual([
      "3 séries · 30 s",
    ]);
    expect(text({ loadMode: "bw", sets: sets(3, { type: "normal", meters: 50 }) }).lines).toEqual([
      "3 séries · 50 m",
    ]);
    expect(text({ sets: sets(4, { type: "normal", repsMin: 8, kg: 60, rir: 2 }) }).lines).toEqual([
      "4 séries · 8 reps · 60 kg",
    ]);
    expect(text({ sets: sets(4, { type: "normal", repsMin: 8, kg: 60, rpe: 8 }) }).lines).toEqual([
      "4 séries · 8 reps · 60 kg",
    ]);
    expect(text({ tempo: "3-1-1", note: "Dos droit" }).sub).toEqual(["Tempo 3-1-1 · Dos droit"]);
  });

  it("dans un superset : pas de séries ni de repos", () => {
    expect(
      exerciseText(
        exercise({ sets: sets(1, { type: "normal", repsMin: 8, kg: 60 }), restSec: 90 }),
        inRounds,
      ),
    ).toEqual({
      name: "Squat",
      lines: ["8 reps · 60 kg"],
      sub: [],
    });
  });
});

describe("groupes", () => {
  it("Répéter ×8, sans la dernière récup", () => {
    expect(groupText(group({ times: 8 }))).toMatchObject({
      title: "Répéter",
      badge: "×8",
      sub: "",
    });
    expect(groupText(group({ times: 8, skipLastRest: true })).sub).toBe("sans la dernière récup");
  });

  it("superset, triset, série géante", () => {
    const names = ["Squat", "Rowing", "Fentes", "Pompes"];
    const of = (count: number) =>
      groupText(
        group({
          format: "superset",
          times: 4,
          restSec: 90,
          items: names.slice(0, count).map(lift),
        }),
      );
    expect(of(2)).toMatchObject({ title: "Superset", badge: "4 séries", rest: "1 min 30 / série" });
    expect(of(3).title).toBe("Triset");
    expect(of(4).title).toBe("Série géante");
  });

  it("circuit 3 tours, repos 1 min", () => {
    expect(groupText(group({ format: "circuit", times: 3, restSec: 60 }))).toMatchObject({
      title: "Circuit",
      badge: "3 tours",
      rest: "1 min / tour",
    });
  });

  it("EMOM et AMRAP", () => {
    expect(groupText(group({ format: "emom", minutes: 12 }))).toMatchObject({
      title: "EMOM",
      badge: "12 min",
      sub: "chaque minute",
    });
    expect(groupText(group({ format: "emom", minutes: 12, workSec: 30 })).sub).toBe(
      "chaque minute · 30 s de travail",
    );
    expect(groupText(group({ format: "amrap", minutes: 15 }))).toMatchObject({
      title: "AMRAP",
      badge: "15 min",
      sub: "le plus de tours possible",
    });
    expect(groupText(group({ format: "amrap", timeCapSec: 900 })).badge).toBe("15 min");
  });

  it("for time, et une simulation titrée", () => {
    expect(groupText(group({ format: "fortime", timeCapSec: 1200 }))).toMatchObject({
      title: "For time",
      badge: "limite 20 min",
    });
    expect(
      groupText(group({ format: "fortime", title: "Simulation", timeCapSec: 5400, goalSec: 4500 })),
    ).toMatchObject({
      title: "Simulation",
      badge: "For time · limite 90 min",
      sub: "Temps cible 1:15:00",
    });
  });

  // Revue finale C2 : un for time ou un EMOM de la v2 garde ses tours (« 3 tours »).
  it("for time 3 tours, EMOM 12 min en 2 tours : les tours restent dans la pastille", () => {
    expect(groupText(group({ format: "fortime", times: 3, timeCapSec: 1200 })).badge).toBe(
      "3 tours · limite 20 min",
    );
    expect(groupText(group({ format: "emom", times: 2, minutes: 12 })).badge).toBe(
      "12 min · 2 tours",
    );
  });
});

describe("lignes courtes", () => {
  it("course 1000 m à 4:10", () => {
    expect(shortParts(run1000, running)).toEqual([
      { text: "1000 m", tone: "strong" },
      { text: " à 4:10 /km", tone: "plain" },
    ]);
  });

  it("récup 1 min 30", () => {
    const trot = step({ role: "recovery", measure: { type: "time", seconds: 90 } });
    expect(shortParts(trot, running)).toEqual([
      { text: "récup ", tone: "plain" },
      { text: "1 min 30", tone: "strong" },
    ]);
  });

  it("squat 4 séries · 8 reps ; dans un superset", () => {
    expect(shortParts(exercise({}), strengthCtx)).toEqual([
      { text: "Squat 4 séries · 8 reps", tone: "strong" },
    ]);
    expect(
      shortParts(exercise({ sets: sets(1, { type: "normal", repsMin: 8, kg: 60 }) }), inRounds),
    ).toEqual([{ text: "Squat 8 reps", tone: "strong" }]);
  });

  it("stations : abrégées, sans charge", () => {
    const bbj = step({ station: "burpee_broad_jumps", measure: { type: "distance", meters: 80 } });
    const sled = step({
      station: "sled_push",
      sets: 4,
      measure: { type: "distance", meters: 12.5 },
      load: { type: "official", kg: 152 },
    });
    expect(shortParts(bbj, hyroxCtx)).toEqual([{ text: "BBJ 80 m", tone: "strong" }]);
    expect(shortParts(sled, hyroxCtx)).toEqual([{ text: "Sled push 4 × 12,5 m", tone: "strong" }]);
  });

  it("échauffement 15 min Z2", () => {
    const warm = step({
      role: "warmup",
      measure: { type: "time", seconds: 900 },
      target: { type: "hr", zone: 2 },
    });
    const parts = shortParts(warm, running);
    expect(parts).toEqual([
      { text: "15 min", tone: "strong" },
      { text: " Z2", tone: "plain" },
    ]);
    expect(partsText(parts)).toBe("15 min Z2");
  });

  it("abréviations des cartes", () => {
    expect(abbreviate("Soulevé de terre et kettlebell swing")).toBe("SDT et KB swing");
  });
});

describe("titre court et chiffres", () => {
  const content = (sport: SessionContentV3["sport"], items: Block[]): SessionContentV3 => ({
    format: "blocks",
    sport,
    items,
  });

  it("course : durée enregistrée et distance estimée", () => {
    // 10 630 m : 10 × 1000 m à 4:10, puis 630 m.
    const session = {
      durationMinutes: 50,
      content: content("running", [
        group({ times: 10 }),
        step({ id: "s2", measure: { type: "distance", meters: 630 } }),
      ]),
    };
    expect(blocksHeadline(session)).toBe("≈ 50 min · 10,6 km");
    expect(blocksStats(session)).toEqual([
      { label: "Durée", value: "≈ 50 min" },
      { label: "Distance", value: "≈ 10,6 km" },
    ]);
  });

  it("muscu : le nombre d'exercices", () => {
    const session = {
      durationMinutes: 60,
      content: content("strength", ["A", "B", "C", "D", "E"].map(lift)),
    };
    expect(blocksHeadline(session)).toBe("≈ 60 min · 5 exercices");
    expect(blocksStats(session)).toContainEqual({ label: "Exercices", value: "5" });
  });

  it("texte seul : la durée", () => {
    const session = {
      durationMinutes: 60,
      content: content("other", [{ id: "t1", t: "text", lines: ["Mobilité"] }]),
    };
    expect(
      blocksHeadline({ ...session, content: { ...session.content, sportName: "Hybride" } }),
    ).toBe("≈ 60 min");
  });
});

// L'étiquette à côté du nom (maquette, stepHtml) : « Station Hyrox » pour une station, « Autre sport »
// pour un sport qui n'est ni la course ni celui de la séance, hors échauffement et retour au calme.
describe("étiquette d'une étape", () => {
  it("une station Hyrox", () => {
    expect(stepTag(step({ station: "sled_push" }), "hyrox")).toBe("Station Hyrox");
  });

  it("la course d'une séance Hyrox n'est pas un autre sport", () => {
    expect(stepTag(step({ sport: "running" }), "hyrox")).toBeNull();
  });

  it("la course d'une séance de musculation ou de vélo non plus", () => {
    expect(stepTag(step({ sport: "running" }), "strength")).toBeNull();
    expect(stepTag(step({ sport: "running" }), "cycling")).toBeNull();
  });

  it("du vélo dans une séance de course est un autre sport", () => {
    expect(stepTag(step({ sport: "cycling" }), "running")).toBe("Autre sport");
  });

  it("sauf en échauffement, en retour au calme ou en récup", () => {
    expect(stepTag(step({ sport: "cycling", role: "warmup" }), "running")).toBeNull();
    expect(stepTag(step({ sport: "cycling", role: "cooldown" }), "running")).toBeNull();
    expect(stepTag(step({ sport: "cycling", role: "recovery" }), "running")).toBeNull();
  });

  it("le sport de la séance n'a pas d'étiquette", () => {
    expect(stepTag(step({ sport: "cycling" }), "cycling")).toBeNull();
    expect(stepTag(step({}), "swimming")).toBeNull();
  });
});
