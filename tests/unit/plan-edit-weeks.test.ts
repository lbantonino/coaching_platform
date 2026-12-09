import { describe, expect, it } from "vitest";

import {
  addSessionOnDay,
  addWeekCopy,
  copyToFollowingWeeks,
  emptySession,
  duplicateWeekAfter,
  removeWeek,
  removeSession,
  renameWeek,
  restoreSession,
  sessionKeys,
  weekTitle,
} from "@/domain/training/plan-edit";
import { programDraftSchema, type Week } from "@/domain/training/program-plan";

import { draft, runningSession } from "./fixtures/program-v2";

// Tranche 4 (agenda des semaines, maquette v18) : les opérations du « ⋯ » de la semaine et de la case.

const fixedWeek = (index: number, sessions: Week["sessions"]): Week => ({
  index,
  light: false,
  scheduling: "fixed",
  sessions,
});
const friday = (key: string) => runningSession({ key, fixedDay: "fri" });

describe("Dupliquer la semaine : la copie arrive juste après", () => {
  it("insère la copie, renumérote les suivantes et décale les phases", () => {
    const { plan, index } = duplicateWeekAfter(draft(), 1);
    expect(index).toBe(2);
    expect(plan.weeks.map((week) => week.index)).toEqual([1, 2, 3, 4]);
    expect(plan.weeks[1]?.sessions.map((s) => s.title)).toEqual(
      plan.weeks[0]?.sessions.map((s) => s.title),
    );
    // L'ancienne semaine 2 est maintenant la 3.
    expect(plan.weeks[2]?.sessions.map((s) => s.key)).toEqual(["w2-run"]);
    expect(plan.phases).toEqual([
      { id: "p1", name: "Base", weekFrom: 1, weekTo: 3 },
      { id: "p2", name: "Spécifique", weekFrom: 4, weekTo: 4 },
    ]);
    expect(sessionKeys(plan).size).toBe(5);
    expect(programDraftSchema.safeParse(plan).success).toBe(true);
  });
  it("ne copie pas le rendez-vous du coach", () => {
    const withCoach = runningSession({
      key: "c1",
      fixedDay: "tue",
      withCoach: { coachSessionId: "5a000000-0000-4000-8000-000000000001", date: "2026-10-27" },
    });
    const start = draft({ weeks: [fixedWeek(1, [withCoach])], phases: [] });
    const { plan } = duplicateWeekAfter(start, 1);
    expect(plan.weeks[1]?.sessions[0]?.withCoach).toBeUndefined();
    expect(plan.weeks[1]?.sessions[0]?.fixedDay).toBe("tue");
  });
  it("à 52 semaines, rien n'est ajouté", () => {
    const weeks = Array.from({ length: 52 }, (_, i) => ({
      index: i + 1,
      light: false,
      scheduling: "ordered" as const,
      sessions: [],
    }));
    const start = draft({ weeks, phases: [] });
    const { plan, index } = duplicateWeekAfter(start, 3);
    expect(index).toBeNull();
    expect(plan).toBe(start);
  });
});

describe("Renommer la semaine", () => {
  it("donne un nom, ou rend celui de la phase", () => {
    const named = renameWeek(draft(), 2, "Choc");
    expect(weekTitle(named, named.weeks[1]!)).toBe("Semaine 2 · Choc");
    const back = renameWeek(named, 2, null);
    expect(back.weeks[1]?.name).toBeUndefined();
    expect(weekTitle(back, back.weeks[1]!)).toBe("Semaine 2 · Base");
  });
  it("sans nom ni phase : « Semaine N »", () => {
    const plan = draft({ phases: [] });
    expect(weekTitle(plan, plan.weeks[0]!)).toBe("Semaine 1");
  });
});

describe("Copier dans les semaines suivantes", () => {
  it("dans l'ordre : à la fin de chaque semaine suivante, avec de nouvelles clés", () => {
    const { plan, copied } = copyToFollowingWeeks(draft(), 1, "w1-hyr");
    expect(copied).toBe(2);
    expect(plan.weeks[1]?.sessions.map((s) => s.title)).toEqual([
      "Endurance rapide",
      "Circuit Hyrox",
    ]);
    expect(plan.weeks[2]?.sessions.map((s) => s.title)).toEqual(["Circuit Hyrox"]);
    expect(sessionKeys(plan).size).toBe(5);
    expect(programDraftSchema.safeParse(plan).success).toBe(true);
  });
  it("jours fixes : le même jour ; un jour plein est sauté", () => {
    const full = [friday("f1"), friday("f2"), friday("f3"), friday("f4")];
    const start = draft({
      phases: [],
      weeks: [fixedWeek(1, [friday("a")]), fixedWeek(2, full), fixedWeek(3, [])],
    });
    const { plan, copied } = copyToFollowingWeeks(start, 1, "a");
    expect(copied).toBe(1);
    expect(plan.weeks[1]?.sessions).toHaveLength(4);
    expect(plan.weeks[2]?.sessions[0]?.fixedDay).toBe("fri");
    expect(programDraftSchema.safeParse(plan).success).toBe(true);
  });
  it("une semaine pleine (14) est sautée", () => {
    const fourteen = Array.from({ length: 14 }, (_, i) => runningSession({ key: `x${i}` }));
    const start = draft({
      phases: [],
      weeks: [
        { index: 1, light: false, scheduling: "ordered", sessions: [runningSession({ key: "a" })] },
        { index: 2, light: false, scheduling: "ordered", sessions: fourteen },
      ],
    });
    const { plan, copied } = copyToFollowingWeeks(start, 1, "a");
    expect(copied).toBe(0);
    expect(plan.weeks[1]?.sessions).toHaveLength(14);
  });
});

describe("+ Semaine : copiée sur la dernière", () => {
  it("ajoute une semaine qui reprend les séances de la dernière", () => {
    const start = draft();
    const plan = addWeekCopy(renameWeek(start, 2, "Choc"));
    expect(plan.weeks).toHaveLength(4);
    // La semaine 3 de la fixture est vide : la nouvelle aussi ; elle n'est ni allégée ni nommée.
    expect(plan.weeks[3]).toEqual({ index: 4, light: false, scheduling: "ordered", sessions: [] });
    const fromTwo = addWeekCopy(draft({ weeks: draft().weeks.slice(0, 2), phases: [] }));
    expect(fromTwo.weeks[2]?.sessions.map((s) => s.title)).toEqual(["Endurance rapide"]);
    expect(fromTwo.weeks[2]?.sessions[0]?.key).not.toBe("w2-run");
    expect(programDraftSchema.safeParse(fromTwo).success).toBe(true);
  });
});

describe("Supprimer la semaine", () => {
  it("la dernière semaine restante ne se supprime pas", () => {
    const single = draft({ weeks: draft().weeks.slice(0, 1), phases: [] });
    expect(removeWeek(single, 1)).toBe(single);
  });
});

describe("+ Séance : une séance vide, le jour choisi", () => {
  it("une séance vide du sport du programme, valide pour le brouillon", () => {
    const body = emptySession("strength");
    expect(body.content).toEqual({ format: "blocks", sport: "strength", items: [] });
    expect(body.sessionType).toBe("Musculation");
    const { plan, key } = addSessionOnDay(draft(), 3, body, null);
    expect(key).not.toBeNull();
    expect(plan.weeks[2]?.sessions).toHaveLength(1);
    expect(programDraftSchema.safeParse(plan).success).toBe(true);
  });
  it("jours fixes : le jour choisi, avec un moment s'il en a déjà une ; 4 au plus", () => {
    const start = draft({ phases: [], weeks: [fixedWeek(1, [friday("a")])] });
    const { plan, key } = addSessionOnDay(start, 1, emptySession("running"), "fri");
    const added = plan.weeks[0]?.sessions.find((session) => session.key === key);
    expect(added?.fixedDay).toBe("fri");
    expect(added?.moment).toBe("evening");
    expect(plan.weeks[0]?.sessions[0]?.moment).toBe("morning");
    const full = draft({
      phases: [],
      weeks: [fixedWeek(1, [friday("f1"), friday("f2"), friday("f3"), friday("f4")])],
    });
    expect(addSessionOnDay(full, 1, emptySession("running"), "fri").key).toBeNull();
  });
  it("une semaine pleine (14) refuse", () => {
    const fourteen = Array.from({ length: 14 }, (_, i) => runningSession({ key: `x${i}` }));
    const start = draft({
      phases: [],
      weeks: [{ index: 1, light: false, scheduling: "ordered", sessions: fourteen }],
    });
    expect(addSessionOnDay(start, 1, emptySession("running"), null)).toEqual({
      plan: start,
      key: null,
    });
  });
});

describe("Supprimer une séance, puis « Annuler »", () => {
  it("elle revient à sa place, avec son contenu ; déjà là, rien ne change", () => {
    const start = draft();
    const week = start.weeks[0];
    const session = week?.sessions[0];
    if (!week || !session) throw new Error("fixture");
    const removed = removeSession(start, 1, session.key);
    const back = restoreSession(removed, 1, session, 0);
    expect(back.outcome).toBe("restored");
    expect(back.plan.weeks[0]?.sessions).toEqual(week.sessions);
    expect(restoreSession(back.plan, 1, session, 0).plan).toBe(back.plan);
  });
});

// Relecture finale de la tranche 4 : les semaines passées ne reçoivent rien d'un geste groupé, et
// « Annuler » ne casse jamais le brouillon.
describe("gestes groupés et semaines passées", () => {
  it("Copier dans les semaines suivantes saute une semaine passée", () => {
    const start = draft();
    const key = start.weeks[0]!.sessions[0]!.key;
    const { plan, copied, skipped } = copyToFollowingWeeks(start, 1, key, (index) => index === 2);
    expect(skipped).toBe(1);
    expect(plan.weeks[1]!.sessions).toEqual(start.weeks[1]!.sessions);
    expect(copied).toBe(start.weeks.length - 2);
  });
  it("Dupliquer la semaine est refusé si la semaine d'après est passée", () => {
    const start = draft();
    const result = duplicateWeekAfter(start, 1, (index) => index <= 2);
    expect(result.index).toBeNull();
    expect(result.reason).toBe("past");
    expect(result.plan).toBe(start);
  });
});

describe("« Annuler » quand la place a été prise", () => {
  it("jour plein : la séance revient sans jour, et le brouillon reste valide", () => {
    const four = ["f1", "f2", "f3", "f4"].map(friday);
    const start = draft({ phases: [], weeks: [fixedWeek(1, four)] });
    const removed = removeSession(start, 1, "f1");
    const refilled = addSessionOnDay(removed, 1, emptySession("running"), "fri").plan;
    const back = restoreSession(refilled, 1, four[0]!, 0);
    expect(back.outcome).toBe("dayless");
    const restored = back.plan.weeks[0]!.sessions.find((s) => s.key === "f1")!;
    expect(restored.fixedDay).toBeUndefined();
    expect(programDraftSchema.safeParse(back.plan).success).toBe(true);
  });
  it("semaine pleine : rien ne revient, et on le sait", () => {
    const fourteen = Array.from({ length: 14 }, (_, i) => runningSession({ key: `k${i}` }));
    const start = draft({
      phases: [],
      weeks: [{ index: 1, light: false, scheduling: "ordered", sessions: fourteen }],
    });
    const removed = removeSession(start, 1, "k0");
    const refilled = addSessionOnDay(removed, 1, emptySession("running"), null).plan;
    const back = restoreSession(refilled, 1, fourteen[0]!, 0);
    expect(back.outcome).toBe("full");
    expect(back.plan).toBe(refilled);
  });
});
