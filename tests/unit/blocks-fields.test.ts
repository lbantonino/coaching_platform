import { describe, expect, it } from "vitest";

import {
  applyField,
  blockColumns,
  fieldSpec,
  groupExtraColumns,
  type FieldContext,
} from "@/domain/training/blocks/fields";
import type { AthleteValues } from "@/domain/training/blocks/hints";
import {
  blockSchema,
  type Block,
  type BlockSet,
  type Exercise,
  type Group,
  type Step,
} from "@/domain/training/blocks/schema";

const SQUAT = "8a5f1c3e-3a4b-5c6d-8e9f-0a1b2c3d4e5f";
const lea: AthleteValues = {
  firstName: "Léa",
  vmaKmh: 16,
  hrMax: 192,
  ftpWatts: 250,
  maxes: { [SQUAT]: 100 },
  hyroxDivision: "men_open",
  sex: "female",
};
const run: FieldContext = { sport: "running", inRounds: false, athlete: null };
const bike: FieldContext = { sport: "cycling", inRounds: false, athlete: null };
const strength: FieldContext = { sport: "strength", inRounds: false, athlete: null };
const hyrox: FieldContext = { sport: "hyrox", inRounds: false, athlete: lea };

const course20min: Step = {
  id: "c",
  t: "step",
  role: "work",
  measure: { type: "time", seconds: 1200 },
};
const course20minA4: Step = {
  ...course20min,
  target: { type: "pace", fromSecPerKm: 240, toSecPerKm: 240 },
};
const footingZ2: Step = { ...course20min, name: "Footing", target: { type: "hr", zone: 2 } };
const velo: Step = { ...course20min, sport: "cycling" };
const normal = (repsMin: number, kg: number): BlockSet => ({ type: "normal", repsMin, kg });
const squat: Exercise = {
  id: "sq",
  t: "exercise",
  exerciseId: SQUAT,
  name: "Squat",
  loadMode: "kg",
  sets: [normal(8, 90), normal(8, 90), normal(8, 90), normal(8, 90)],
  restSec: 120,
};
const pyramid: Exercise = {
  ...squat,
  sets: [{ type: "warmup", repsMin: 10, kg: 40 }, normal(5, 70), normal(3, 80), normal(1, 90)],
};

const block = (result: ReturnType<typeof applyField>) => {
  if ("error" in result) throw new Error(result.error);
  expect(blockSchema.safeParse(result.block).success).toBe(true);
  return result.block;
};
const sets = (result: ReturnType<typeof applyField>) => (block(result) as Exercise).sets;
const columns = (b: Step | Exercise, ctx: FieldContext) =>
  blockColumns(b, ctx).map((column) => [column.label, column.value]);

describe("colonnes d'une ligne", () => {
  it("colonnes d'une course : Durée 20 min, Allure 4:00 /km", () => {
    expect(columns(course20minA4, run)).toEqual([
      ["Durée", "20 min"],
      ["Allure", "4:00 /km"],
    ]);
  });
  it("sans cible : la colonne attend une valeur", () => {
    expect(columns(course20min, run)).toEqual([
      ["Durée", "20 min"],
      ["Allure", null],
    ]);
  });
  it("Zone 2 : étiquette Zone, indice en bpm", () => {
    expect(blockColumns(footingZ2, { ...run, athlete: lea })).toContainEqual({
      field: "target",
      label: "Zone",
      value: "2",
      hint: "129–142 bpm",
    });
  });
  it("une récupération n'a que sa durée", () => {
    const rec: Step = {
      id: "r",
      t: "step",
      role: "recovery",
      measure: { type: "time", seconds: 90 },
    };
    expect(columns(rec, run)).toEqual([["Durée", "1 min 30"]]);
  });
  it("musculation : Séries 4 · Reps 8 · Poids 90 kg · Repos 2 min", () => {
    expect(columns(squat, strength)).toEqual([
      ["Séries", "4"],
      ["Reps", "8"],
      ["Poids", "90 kg"],
      ["Repos", "2 min"],
    ]);
  });
  it("pyramide : les reps de chaque série, l'échauffement à part", () => {
    expect(columns(pyramid, strength)).toEqual([
      ["Séries", "3"],
      ["Reps", "5-3-1"],
      ["Poids", "70-80-90 kg"],
      ["Repos", "2 min"],
    ]);
  });
  it("dans un superset : ni Séries ni Repos", () => {
    const fields = blockColumns(squat, { ...strength, inRounds: true }).map((c) => c.field);
    expect(fields).toEqual(["reps", "load"]);
  });
  it("tempo posé : sa colonne ; % du max : indice en kg", () => {
    const pct: Exercise = {
      ...squat,
      loadMode: "pct",
      tempo: "3-1-1",
      sets: [{ type: "normal", repsMin: 5, pct: 70 }],
    };
    expect(blockColumns(pct, { ...strength, athlete: lea })).toEqual([
      { field: "nsets", label: "Séries", value: "1" },
      { field: "reps", label: "Reps", value: "5" },
      { field: "load", label: "Poids", value: "70 %", hint: "≈ 70 kg" },
      { field: "rest", label: "Repos", value: "2 min" },
      { field: "tempo", label: "Tempo", value: "3-1-1" },
    ]);
  });
  it("station Hyrox : distance et poids officiel", () => {
    const sled: Step = {
      id: "s",
      t: "step",
      role: "work",
      station: "sled_push",
      measure: { type: "distance", meters: 50 },
      load: { type: "official" },
    };
    expect(blockColumns(sled, hyrox)).toEqual([
      { field: "measure", label: "Distance", value: "50 m" },
      { field: "load", label: "Poids", value: "officiel", hint: "152 kg" },
    ]);
  });
});

describe("modes de la fiche", () => {
  it("course : allure, fréquence, zone, % VMA", () => {
    expect(fieldSpec(course20min, "target", run)!.modes).toEqual([
      "Allure",
      "Bpm",
      "Zone",
      "% VMA",
      "Aucune",
    ]);
  });
  it("vélo : % FTP et puissance", () => {
    expect(fieldSpec(velo, "target", bike)!.modes).toEqual([
      "% FTP",
      "Watts",
      "Bpm",
      "Zone",
      "Aucune",
    ]);
  });
  it("natation, rameur, mobilité", () => {
    const swim: Step = { ...course20min, sport: "swimming" };
    const row: Step = { ...course20min, station: "rowing" };
    const mobility: Step = { ...course20min, sport: "mobility" };
    expect(fieldSpec(swim, "target", run)!.modes).toEqual([
      "Allure /100 m",
      "Bpm",
      "Zone",
      "Aucune",
    ]);
    expect(fieldSpec(row, "target", hyrox)!.modes).toEqual([
      "Allure /500 m",
      "Bpm",
      "Zone",
      "Aucune",
    ]);
    expect(fieldSpec(mobility, "target", run)!.modes).toEqual(["Bpm", "Zone", "Aucune"]);
  });
  it("exercice : ni RPE ni Reps en réserve", () => {
    expect(fieldSpec(squat, "load", strength)!.modes).toEqual([
      "kg",
      "% du max",
      "Poids du corps",
      "Aucune",
    ]);
  });
  it("mesure : récup, station, étape", () => {
    const rec: Step = { ...course20min, role: "recovery" };
    const sled: Step = { ...course20min, station: "sled_push" };
    expect(fieldSpec(rec, "measure", run)!.modes).toEqual(["Durée", "Distance"]);
    expect(fieldSpec(sled, "measure", hyrox)!.modes).toEqual(["Distance", "Répétitions", "Durée"]);
    expect(fieldSpec(course20min, "measure", run)!.modes).toEqual([
      "Durée",
      "Distance",
      "Répétitions",
      "Libre",
    ]);
  });
  it("le mode actuel et sa valeur ; jamais « trottinée » dans les choix", () => {
    const spec = fieldSpec(course20minA4, "target", run)!;
    expect([spec.mode, spec.value, spec.input]).toEqual(["Allure", "4:00", "text"]);
    const rec: Step = { ...course20min, role: "recovery" };
    const names = fieldSpec(rec, "name", run)!.presets.map((preset) => preset.label);
    expect(names.join(" ")).not.toMatch(/trottin/i);
  });
  it("les N séries prendront la même valeur", () => {
    expect(fieldSpec(pyramid, "reps", strength)!.sub).toContain(
      "Les 3 séries prendront la même valeur.",
    );
    expect(fieldSpec(squat, "load", strength)!.sub ?? "").not.toContain("prendront");
  });
});

describe("saisies", () => {
  it("allure « 4:10 » sur une course", () => {
    const result = applyField(course20min, "target", "Allure", "4:10", run);
    expect(result).toEqual({
      block: { ...course20min, target: { type: "pace", fromSecPerKm: 250, toSecPerKm: 250 } },
    });
  });
  it("allure en plage, avec /km ; un mot devient une allure nommée", () => {
    expect(block(applyField(course20min, "target", "Allure", "4:05-4:15 /km", run))).toMatchObject({
      target: { type: "pace", fromSecPerKm: 245, toSecPerKm: 255 },
    });
    expect(block(applyField(course20min, "target", "Allure", "allure seuil", run))).toMatchObject({
      target: { type: "named", name: "seuil" },
    });
    expect(applyField(course20min, "target", "Allure", "4.10", run)).toEqual({
      error: "Allure non comprise : écris par exemple 4:10.",
    });
  });
  it("bpm, zone, % VMA, % FTP, watts, /100 m, aucune", () => {
    const target = (raw: string, mode: string, ctx = run, b: Step = course20min) =>
      (block(applyField(b, "target", mode, raw, ctx)) as Step).target;
    expect(target("140-150", "Bpm")).toEqual({ type: "hr", bpmFrom: 140, bpmTo: 150 });
    expect(target("145", "Bpm")).toEqual({ type: "hr", bpmFrom: 145, bpmTo: 145 });
    expect(target("2", "Zone")).toEqual({ type: "hr", zone: 2 });
    expect(target("85-90", "% VMA")).toEqual({ type: "vma", from: 85, to: 90 });
    expect(target("90", "% FTP", bike, velo)).toEqual({ type: "ftp", from: 90, to: 90 });
    expect(target("230-260", "Watts", bike, velo)).toEqual({ type: "watts", from: 230, to: 260 });
    const swim: Step = { ...course20min, sport: "swimming" };
    expect(target("1:45", "Allure /100 m", run, swim)).toEqual({
      type: "pace100",
      fromSec: 105,
      toSec: 105,
    });
    expect(target("", "Aucune", run, course20minA4)).toBeUndefined();
    expect(applyField(course20min, "target", "Zone", "7", run)).toEqual({
      error: "Nombre non compris.",
    });
  });
  it("durée « 1 h 30 » = 5400 s ; « 1:30 » = 90 s ; « 12 » = 720 s", () => {
    const seconds = (raw: string) =>
      (block(applyField(course20min, "measure", "Durée", raw, run)) as Step).measure;
    expect(seconds("1 h 30")).toEqual({ type: "time", seconds: 5400 });
    expect(seconds("1h30")).toEqual({ type: "time", seconds: 5400 });
    expect(seconds("1:30")).toEqual({ type: "time", seconds: 90 });
    expect(seconds("12")).toEqual({ type: "time", seconds: 720 });
    expect(seconds("12 min")).toEqual({ type: "time", seconds: 720 });
    expect(seconds("12'")).toEqual({ type: "time", seconds: 720 });
    expect(seconds("45 s")).toEqual({ type: "time", seconds: 45 });
    expect(seconds("90s")).toEqual({ type: "time", seconds: 90 });
    expect(seconds("1 min 30")).toEqual({ type: "time", seconds: 90 });
  });
  it("distance « 400 m », « 400 », « 1,5 km », « 1.5km »", () => {
    const meters = (raw: string) =>
      (block(applyField(course20min, "measure", "Distance", raw, run)) as Step).measure;
    expect(meters("400 m")).toEqual({ type: "distance", meters: 400 });
    expect(meters("400")).toEqual({ type: "distance", meters: 400 });
    expect(meters("1,5 km")).toEqual({ type: "distance", meters: 1500 });
    expect(meters("1.5km")).toEqual({ type: "distance", meters: 1500 });
  });
  it("saisie incomprise : message", () => {
    expect(applyField(course20min, "measure", "Durée", "vite", run)).toEqual({
      error: "Durée non comprise : écris par exemple 12 min ou 1 h 30.",
    });
    expect(applyField(course20min, "measure", "Distance", "loin", run)).toEqual({
      error: "Distance non comprise : écris par exemple 400 m ou 1,5 km.",
    });
  });
  it("poids : l'échauffement reste", () => {
    expect(sets(applyField(pyramid, "load", "kg", "80", strength))).toEqual([
      { type: "warmup", repsMin: 10, kg: 40 },
      normal(5, 80),
      normal(3, 80),
      normal(1, 80),
    ]);
  });
  it("% du max, poids du corps, aucune", () => {
    const pct = block(applyField(squat, "load", "% du max", "70", strength)) as Exercise;
    expect(pct.loadMode).toBe("pct");
    expect(pct.sets.every((set) => set.pct === 70 && set.kg === undefined)).toBe(true);
    const bw = block(applyField(squat, "load", "Poids du corps", "", strength)) as Exercise;
    expect(bw.loadMode).toBe("bw");
    expect(bw.sets.every((set) => set.kg === undefined)).toBe(true);
    const none = block(applyField(pyramid, "load", "Aucune", "", strength)) as Exercise;
    expect(none.sets.map((set) => set.kg)).toEqual([40, undefined, undefined, undefined]);
  });
  it("« 5-3-1 » fait trois séries", () => {
    expect(sets(applyField(squat, "reps", undefined, "5-3-1", strength))).toEqual([
      normal(5, 90),
      normal(3, 90),
      normal(1, 90),
    ]);
  });
  it("reps : 6-8, 45 s, max, 4x8 ; l'échauffement ne bouge pas", () => {
    expect(sets(applyField(pyramid, "reps", undefined, "6-8", strength))).toEqual([
      { type: "warmup", repsMin: 10, kg: 40 },
      { type: "normal", repsMin: 6, repsMax: 8, kg: 70 },
      { type: "normal", repsMin: 6, repsMax: 8, kg: 80 },
      { type: "normal", repsMin: 6, repsMax: 8, kg: 90 },
    ]);
    expect(sets(applyField(squat, "reps", undefined, "45 s", strength))[0]).toEqual({
      type: "normal",
      seconds: 45,
      kg: 90,
    });
    expect(sets(applyField(squat, "reps", undefined, "max", strength))[0]).toEqual({
      type: "normal",
      toFailure: true,
      kg: 90,
    });
    expect(sets(applyField(squat, "reps", undefined, "3x10", strength))).toEqual([
      normal(10, 90),
      normal(10, 90),
      normal(10, 90),
    ]);
  });
  it("séries : ajoute en copiant la dernière normale, retire depuis la fin", () => {
    expect(sets(applyField(pyramid, "nsets", undefined, "4", strength))).toEqual([
      ...pyramid.sets,
      normal(1, 90),
    ]);
    expect(sets(applyField(pyramid, "nsets", undefined, "1", strength))).toEqual([
      { type: "warmup", repsMin: 10, kg: 40 },
      normal(5, 70),
    ]);
  });
  it("repos, tempo, aucun", () => {
    expect(block(applyField(squat, "rest", undefined, "1 min 30", strength))).toMatchObject({
      restSec: 90,
    });
    expect(block(applyField(squat, "rest", undefined, "Aucun", strength))).not.toHaveProperty(
      "restSec",
    );
    expect(block(applyField(squat, "tempo", undefined, "3-1-1", strength))).toMatchObject({
      tempo: "3-1-1",
    });
    expect(applyField(squat, "tempo", undefined, "lent", strength)).toHaveProperty("error");
  });
  it("tours d'un groupe et texte libre", () => {
    const repeat: Group = { id: "g", t: "group", format: "repeat", times: 6, items: [course20min] };
    expect(block(applyField(repeat, "times", undefined, "8", run))).toMatchObject({ times: 8 });
    expect(applyField(repeat, "times", undefined, "60", run)).toEqual({
      error: "Nombre non compris.",
    });
    const note: Block = { id: "n", t: "text", lines: ["Avant"] };
    expect(block(applyField(note, "text", undefined, "WOD\n\n21-15-9", run))).toMatchObject({
      lines: ["WOD", "21-15-9"],
    });
  });
  it("station : charge officielle ou kg", () => {
    const sled: Step = {
      id: "s",
      t: "step",
      role: "work",
      station: "sled_push",
      measure: { type: "distance", meters: 50 },
    };
    expect(block(applyField(sled, "load", "Charge officielle", "", hyrox))).toMatchObject({
      load: { type: "official" },
    });
    expect(block(applyField(sled, "load", "kg", "120", hyrox))).toMatchObject({
      load: { type: "kg", kg: 120 },
    });
  });
});

// Relecture finale, I2 : un groupe venu de la v2 (Hyrox, EMOM) garde des réglages que l'en-tête ne
// montrait pas ; ils se voient, se modifient et s'effacent.
describe("réglages enregistrés d'un groupe", () => {
  const forTime: Group = {
    id: "ft",
    t: "group",
    format: "fortime",
    times: 3,
    restSec: 120,
    goalSec: 1500,
    items: [course20min],
  };
  const emom: Group = {
    id: "em",
    t: "group",
    format: "emom",
    minutes: 12,
    workSec: 30,
    items: [squat],
  };
  const amrap: Group = {
    id: "am",
    t: "group",
    format: "amrap",
    minutes: 15,
    goalRounds: 5,
    items: [squat],
  };
  const repeat: Group = {
    id: "r",
    t: "group",
    format: "repeat",
    times: 5,
    restSec: 60,
    items: [course20min],
  };
  const cols = (group: Group) =>
    groupExtraColumns(group).map((column) => [column.field, column.label, column.value]);

  it("montre les réglages enregistrés que l'en-tête ne montrait pas", () => {
    expect(cols(forTime)).toEqual([
      ["times", "Tours", "3"],
      ["groupRest", "Repos", "2 min"],
      ["goalTime", "Temps cible", "25:00"],
    ]);
    expect(cols(emom)).toEqual([["groupWork", "Travail", "30 s"]]);
    expect(cols(amrap)).toEqual([["goalRounds", "Objectif", "5 tours"]]);
    expect(cols(repeat)).toEqual([["groupRest", "Repos", "1 min"]]);
  });
  it("rien de plus quand rien n'est enregistré ; un seul tour ne se montre pas", () => {
    expect(cols({ id: "e", t: "group", format: "emom", minutes: 10, items: [squat] })).toEqual([]);
    expect(
      cols({ id: "f", t: "group", format: "fortime", times: 1, items: [course20min] }),
    ).toEqual([]);
    // Superset et circuit : Séries ou Tours et Repos sont déjà dans l'en-tête.
    const superset: Group = {
      id: "s",
      t: "group",
      format: "superset",
      times: 4,
      restSec: 90,
      items: [squat],
    };
    expect(cols(superset)).toEqual([]);
  });
  it("chaque réglage se modifie, et s'efface avec « Aucun »", () => {
    expect(block(applyField(emom, "groupWork", undefined, "40 s", strength))).toMatchObject({
      workSec: 40,
    });
    expect(block(applyField(emom, "groupWork", undefined, "Aucun", strength))).not.toHaveProperty(
      "workSec",
    );
    expect(applyField(emom, "groupWork", undefined, "2 min", strength)).toHaveProperty("error");
    expect(block(applyField(amrap, "goalRounds", undefined, "6", strength))).toMatchObject({
      goalRounds: 6,
    });
    expect(block(applyField(amrap, "goalRounds", undefined, "Aucun", strength))).not.toHaveProperty(
      "goalRounds",
    );
    expect(block(applyField(forTime, "goalTime", undefined, "22:30", run))).toMatchObject({
      goalSec: 1350,
    });
    expect(block(applyField(forTime, "goalTime", undefined, "Aucun", run))).not.toHaveProperty(
      "goalSec",
    );
    expect(block(applyField(forTime, "groupRest", undefined, "Aucun", run))).not.toHaveProperty(
      "restSec",
    );
  });
  it("titres des fiches : tours d'un EMOM ou d'un For Time, repos d'une répétition", () => {
    expect(fieldSpec(emom, "times", strength)!.title).toBe("Combien de tours ?");
    expect(fieldSpec(forTime, "times", run)!.title).toBe("Combien de tours ?");
    expect(fieldSpec(repeat, "groupRest", run)!.title).toBe("Repos entre les répétitions");
    expect(fieldSpec(forTime, "groupRest", run)!.title).toBe("Repos entre les tours");
    expect(fieldSpec(emom, "groupWork", strength)).toMatchObject({
      title: "Travail chaque minute",
      value: "30 s",
    });
    expect(fieldSpec(amrap, "goalRounds", strength)).toMatchObject({ value: "5" });
    expect(fieldSpec(forTime, "goalTime", run)).toMatchObject({ value: "25:00" });
  });
  it("durée : le choix rapide dit « 60 min », jamais « 1 h »", () => {
    const presets = fieldSpec(course20min, "measure", run, "Durée")!.presets.map(
      (preset) => preset.label,
    );
    expect(presets).toContain("60 min");
    expect(presets).not.toContain("1 h");
  });
});
