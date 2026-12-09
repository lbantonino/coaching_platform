import { describe, expect, it } from "vitest";

import {
  applyEvolution,
  EVOLVE_STEPS,
  evolveKey,
  evolveRows,
  evolveValues,
  keyText,
} from "@/domain/training/blocks/evolve";
import type { Block, SessionContentV3 } from "@/domain/training/blocks/schema";
import { programDraftSchema, type ProgramDraft, type Week } from "@/domain/training/program-plan";
import type { SessionDraft } from "@/domain/training/session-v2";

import { draft } from "./fixtures/program-v2";

// « Faire évoluer à partir d'ici » (maquette v18, keyOf, evolveValues, evolveApply) : la valeur clé de
// chaque séance monte de semaine en semaine ; une semaine allégée redescend ; une séance absente ou
// renommée n'est jamais touchée.

const content = (sport: SessionContentV3["sport"], items: Block[]): SessionContentV3 => ({
  format: "blocks",
  sport,
  items,
});
const squat = (pct: number): Block => ({
  id: "bsquat",
  t: "exercise",
  name: "Squat",
  loadMode: "pct",
  sets: [
    { type: "normal", repsMin: 5, pct },
    { type: "normal", repsMin: 5, pct: pct + 5 },
  ],
});
const intervals = (times: number): Block => ({
  id: "brep",
  t: "group",
  format: "repeat",
  times,
  items: [
    { id: "bwork", t: "step", role: "work", measure: { type: "distance", meters: 400 } },
    { id: "brest", t: "step", role: "rest", measure: { type: "time", seconds: 90 } },
  ],
});
const warmup: Block = {
  id: "bwarm",
  t: "step",
  role: "warmup",
  measure: { type: "time", seconds: 900 },
};
const long = (minutes: number): Block => ({
  id: "blong",
  t: "step",
  role: "work",
  measure: { type: "time", seconds: minutes * 60 },
});

const session = (key: string, title: string, body: SessionContentV3): SessionDraft => ({
  key,
  title,
  sessionType: "Séance",
  durationMinutes: 45,
  athleteCanMove: false,
  content: body,
});
const week = (index: number, sessions: SessionDraft[], light = false): Week => ({
  index,
  light,
  scheduling: "ordered",
  sessions,
});
const plan = (weeks: Week[]): ProgramDraft => draft({ phases: [], weeks });

describe("la valeur clé d'une séance", () => {
  it("musculation : le premier exercice en % du max", () => {
    const key = evolveKey(content("strength", [squat(70)]));
    expect(key).toMatchObject({ kind: "pct", value: 70, path: ["bsquat"] });
  });
  it("sinon la première répétition", () => {
    const key = evolveKey(content("running", [warmup, intervals(6)]));
    expect(key).toMatchObject({ kind: "times", value: 6, format: "repeat" });
  });
  it("sinon la première étape en durée, hors échauffement", () => {
    const key = evolveKey(content("running", [warmup, long(40)]));
    expect(key).toMatchObject({ kind: "time", value: 40, path: ["blong"] });
  });
  it("rien à faire évoluer", () => {
    expect(evolveKey(content("running", [warmup]))).toBeNull();
  });
});

describe("les valeurs, semaine par semaine", () => {
  it("+1 toutes les 2 semaines : 6, 6, 7, 7", () => {
    expect(evolveValues(6, "times", 0.5, [false, false, false, false, false], 0, true)).toEqual([
      6, 6, 7, 7, 8,
    ]);
  });
  it("une semaine allégée redescend, puis la montée reprend", () => {
    const lights = [false, false, true, false];
    expect(evolveValues(70, "pct", 2.5, lights, 0, true)).toEqual([70, 72.5, 62.5, 75]);
    expect(evolveValues(60, "kg", 5, lights, 0, true)).toEqual([60, 65, 52.5, 70]);
    expect(evolveValues(40, "time", 5, lights, 0, true)).toEqual([40, 45, 32, 50]);
    expect(evolveValues(6, "times", 1, lights, 0, true)).toEqual([6, 7, 5, 8]);
    expect(evolveValues(6, "times", 1, lights, 0, false)).toEqual([6, 7, 8, 9]);
  });
  it("avant la semaine de départ : rien", () => {
    expect(evolveValues(6, "times", 1, [false, false, false], 1, true)).toEqual([null, 6, 7]);
  });
  it("écrit la valeur comme la maquette", () => {
    expect(keyText("times", 6, "repeat")).toBe("6 ×");
    expect(keyText("times", 4, "circuit")).toBe("4 tours");
    expect(keyText("times", 3, "superset")).toBe("3 séries");
    expect(keyText("pct", 72.5)).toBe("72,5 %");
    expect(keyText("kg", 62.5)).toBe("62,5 kg");
    expect(keyText("time", 50)).toBe("50 min");
    expect(EVOLVE_STEPS.times.map((step) => step.label)).toEqual([
      "Ne change pas",
      "+1 chaque semaine",
      "+1 toutes les 2 semaines",
    ]);
  });
});

describe("appliquer à partir d'une semaine", () => {
  const start = () =>
    plan([
      week(1, [
        session("a1", "Fractionné", content("running", [intervals(6)])),
        session("b1", "Force", content("strength", [squat(70)])),
      ]),
      week(2, [
        session("a2", "Fractionné", content("running", [intervals(6)])),
        session("b2", "Force", content("strength", [squat(70)])),
      ]),
      week(3, [
        session("a3", "Fractionné renommé", content("running", [intervals(6)])),
        session("b3", "Force", content("strength", [squat(70)])),
      ]),
    ]);

  it("les séances de même titre suivent ; une séance renommée n'est pas touchée", () => {
    const rows = evolveRows(start(), 1);
    expect(rows.map((row) => row.session.key)).toEqual(["a1", "b1"]);
    const { plan: next, changed } = applyEvolution(start(), 1, { a1: 1, b1: 2.5 }, true);
    expect(changed).toBe(3);
    const items = (key: string) =>
      next.weeks.flatMap((w) => w.sessions).find((s) => s.key === key)!.content as SessionContentV3;
    expect((items("a2").items[0] as { times: number }).times).toBe(7);
    expect((items("a3").items[0] as { times: number }).times).toBe(6);
    // Chaque série garde son écart : 75 et 80 en semaine 3.
    const sets = (items("b3").items[0] as { sets: { pct?: number }[] }).sets;
    expect(sets.map((set) => set.pct)).toEqual([75, 80]);
    expect(programDraftSchema.safeParse(next).success).toBe(true);
  });
  it("« Ne change pas » : rien ne bouge", () => {
    const before = start();
    const { plan: next, changed } = applyEvolution(before, 1, { a1: 0, b1: 0 }, true);
    expect(changed).toBe(0);
    expect(next).toBe(before);
  });
  it("les répétitions restent entre 1 et 50", () => {
    const high = plan([
      week(1, [session("a1", "Fractionné", content("running", [intervals(50)]))]),
      week(2, [session("a2", "Fractionné", content("running", [intervals(50)]))]),
    ]);
    const { plan: next } = applyEvolution(high, 1, { a1: 1 }, true);
    const group = next.weeks[1]!.sessions[0]!.content as SessionContentV3;
    expect((group.items[0] as { times: number }).times).toBe(50);
  });
});

// Relecture finale de la tranche 4 : deux séances de même titre (« Dupliquer la séance »,
// « Copier dans les semaines suivantes »), les semaines passées et la durée affichée.
describe("appliquer : relecture de la tranche 4", () => {
  const twins = () =>
    plan([
      week(1, [
        session("a1", "Fractionné", content("running", [intervals(6)])),
        session("c1", "Fractionné", content("running", [intervals(10)])),
      ]),
      week(2, [
        session("a2", "Fractionné", content("running", [intervals(6)])),
        session("c2", "Fractionné", content("running", [intervals(10)])),
      ]),
    ]);
  const times = (next: ProgramDraft, key: string) =>
    (
      (
        next.weeks.flatMap((w) => w.sessions).find((s) => s.key === key)!
          .content as SessionContentV3
      ).items[0] as { times: number }
    ).times;

  it("deux séances de même titre : chacune suit sa propre jumelle (par rang)", () => {
    const { plan: next, changed } = applyEvolution(twins(), 1, { a1: 1, c1: 1 }, true);
    expect(times(next, "a2")).toBe(7);
    expect(times(next, "c2")).toBe(11);
    expect(changed).toBe(2);
  });
  it("une semaine passée n'est jamais réécrite", () => {
    const {
      plan: next,
      changed,
      skipped,
    } = applyEvolution(twins(), 1, { a1: 1, c1: 1 }, true, (index) => index === 2);
    expect(times(next, "a2")).toBe(6);
    expect(changed).toBe(0);
    expect(skipped).toBe(1);
  });
  it("la durée de la séance suit la nouvelle valeur", () => {
    const start = plan([
      week(1, [session("l1", "Sortie longue", content("running", [long(60)]))]),
      week(2, [session("l2", "Sortie longue", content("running", [long(60)]))]),
    ]);
    const { plan: next } = applyEvolution(start, 1, { l1: 10 }, true);
    const evolved = next.weeks[1]!.sessions[0]!;
    expect(evolved.durationMinutes).toBe(70);
  });
  it("rend les séances d'avant, pour « Annuler »", () => {
    const before = twins();
    const { previous } = applyEvolution(before, 1, { a1: 1, c1: 0 }, true);
    expect(previous.map((s) => s.key)).toEqual(["a2"]);
    expect(previous[0]).toBe(before.weeks[1]!.sessions[0]);
  });
});
