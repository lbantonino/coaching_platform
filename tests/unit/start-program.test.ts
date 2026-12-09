import { describe, expect, it } from "vitest";

import { BLANK_SESSION_TITLE, startWeeks } from "@/domain/training/plan-edit";
import { programDraftSchema, type Week } from "@/domain/training/program-plan";
import { startProgramInputSchema } from "@/features/programs/schemas";

import { draft, runningSession } from "./fixtures/program-v2";

// Tranche 5 (maquette v18, « Départ ») : la fonction pure qui construit les semaines d'un nouveau
// programme, depuis une page blanche ou un modèle.

const blank = (overrides: Partial<Parameters<typeof startWeeks>[0]> = {}) =>
  startWeeks(
    { scheduling: "ordered", sessionsPerWeek: 3, weeksCount: 4, sport: "running", ...overrides },
    null,
  );

const keysOf = (weeks: Week[]) => weeks.flatMap((week) => week.sessions.map((s) => s.key));

describe("Départ : page blanche", () => {
  it("3 séances × 4 semaines dans l'ordre : des séances vides, sans jour", () => {
    const { weeks, phases } = blank();
    expect(phases).toEqual([]);
    expect(weeks.map((week) => week.index)).toEqual([1, 2, 3, 4]);
    for (const week of weeks) {
      expect(week.scheduling).toBe("ordered");
      expect(week.light).toBe(false);
      expect(week.sessions).toHaveLength(3);
      for (const session of week.sessions) {
        expect(session.title).toBe(BLANK_SESSION_TITLE);
        expect(session.fixedDay).toBeUndefined();
        expect(session.content).toEqual({ format: "blocks", sport: "running", items: [] });
      }
    }
    // Chaque séance a sa propre clé dans tout le programme.
    expect(new Set(keysOf(weeks)).size).toBe(12);
  });

  it("jours fixes : du lundi vers le dimanche, une séance par jour", () => {
    const { weeks } = blank({ scheduling: "fixed" });
    for (const week of weeks) {
      expect(week.scheduling).toBe("fixed");
      expect(week.sessions.map((s) => s.fixedDay)).toEqual(["mon", "tue", "wed"]);
    }
  });

  it("7 séances en jours fixes : une par jour", () => {
    const { weeks } = blank({ scheduling: "fixed", sessionsPerWeek: 7, weeksCount: 1 });
    expect(weeks[0]?.sessions.map((s) => s.fixedDay)).toEqual([
      "mon",
      "tue",
      "wed",
      "thu",
      "fri",
      "sat",
      "sun",
    ]);
  });

  it("le sport choisi va dans les séances vides", () => {
    const { weeks } = blank({ sport: "strength", weeksCount: 1, sessionsPerWeek: 1 });
    expect(weeks[0]?.sessions[0]?.content).toEqual({
      format: "blocks",
      sport: "strength",
      items: [],
    });
  });
});

describe("Départ : depuis un modèle", () => {
  // Un modèle de 8 semaines, 2 séances par semaine dans l'ordre, une phase sur les semaines 5 à 8.
  const model = {
    weeks: Array.from({ length: 8 }, (_, i): Week => ({
      index: i + 1,
      light: i === 3,
      scheduling: "ordered",
      sessions: [
        runningSession({ key: `w${i + 1}-a`, title: `Footing ${i + 1}` }),
        runningSession({ key: `w${i + 1}-b`, title: `Fractionné ${i + 1}` }),
      ],
    })),
    phases: [
      { id: "p1", name: "Base", weekFrom: 1, weekTo: 4 },
      { id: "p2", name: "Spécifique", weekFrom: 5, weekTo: 8 },
    ],
    sessionsPerWeek: 2,
  };

  it("ramené à 6 semaines, passé en jours fixes", () => {
    const { weeks, phases } = startWeeks(
      { scheduling: "fixed", sessionsPerWeek: 2, weeksCount: 6, sport: "running" },
      model,
    );
    expect(weeks.map((week) => week.index)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(weeks[0]?.sessions.map((s) => s.title)).toEqual(["Footing 1", "Fractionné 1"]);
    expect(weeks[3]?.light).toBe(true);
    for (const week of weeks) {
      expect(week.scheduling).toBe("fixed");
      expect(week.sessions.map((s) => s.fixedDay)).toEqual(["mon", "tue"]);
    }
    expect(phases).toEqual([
      { id: "p1", name: "Base", weekFrom: 1, weekTo: 4 },
      { id: "p2", name: "Spécifique", weekFrom: 5, weekTo: 6 },
    ]);
  });

  it("une séance qui a déjà son jour le garde ; les autres prennent les jours libres", () => {
    const fixedModel = {
      weeks: [
        {
          index: 1,
          light: false,
          scheduling: "fixed" as const,
          sessions: [
            runningSession({ key: "a", fixedDay: "mon" }),
            runningSession({ key: "b" }),
            runningSession({ key: "c", fixedDay: "tue" }),
          ],
        },
      ],
      phases: [],
    };
    const { weeks } = startWeeks(
      { scheduling: "fixed", sessionsPerWeek: 3, weeksCount: 1, sport: "running" },
      fixedModel,
    );
    expect(weeks[0]?.sessions.map((s) => [s.key, s.fixedDay])).toEqual([
      ["a", "mon"],
      ["b", "wed"],
      ["c", "tue"],
    ]);
  });

  it("dans l'ordre : les jours du modèle sont retirés", () => {
    const fixed = draft();
    const { weeks } = startWeeks(
      {
        scheduling: "ordered",
        sessionsPerWeek: 7,
        weeksCount: fixed.weeks.length,
        sport: "running",
      },
      {
        weeks: fixed.weeks.map((week) => ({
          ...week,
          scheduling: "fixed" as const,
          sessions: week.sessions.map((s) => ({ ...s, fixedDay: "thu" as const })),
        })),
        phases: fixed.phases,
      },
    );
    for (const week of weeks) {
      expect(week.scheduling).toBe("ordered");
      expect(week.sessions.every((s) => s.fixedDay === undefined && s.moment === undefined)).toBe(
        true,
      );
    }
  });

  it("moins de séances que le modèle : les dernières de chaque semaine sont retirées", () => {
    const { weeks } = startWeeks(
      { scheduling: "ordered", sessionsPerWeek: 1, weeksCount: 2, sport: "running" },
      model,
    );
    expect(weeks.map((week) => week.sessions.map((s) => s.title))).toEqual([
      ["Footing 1"],
      ["Footing 2"],
    ]);
  });

  it("plus de séances ou de semaines que le modèle : des séances vides complètent", () => {
    const { weeks } = startWeeks(
      { scheduling: "ordered", sessionsPerWeek: 3, weeksCount: 9, sport: "running" },
      model,
    );
    expect(weeks).toHaveLength(9);
    expect(weeks[0]?.sessions.map((s) => s.title)).toEqual([
      "Footing 1",
      "Fractionné 1",
      BLANK_SESSION_TITLE,
    ]);
    expect(weeks[8]?.sessions.map((s) => s.title)).toEqual([
      BLANK_SESSION_TITLE,
      BLANK_SESSION_TITLE,
      BLANK_SESSION_TITLE,
    ]);
    expect(new Set(keysOf(weeks)).size).toBe(27);
  });

  it("au rythme du modèle, une semaine plus courte du modèle reste telle quelle", () => {
    const shortWeek = {
      ...model,
      weeks: model.weeks.map((week) =>
        week.index === 8 ? { ...week, sessions: week.sessions.slice(0, 1) } : week,
      ),
    };
    const { weeks } = startWeeks(
      { scheduling: "ordered", sessionsPerWeek: 2, weeksCount: 8, sport: "running" },
      shortWeek,
    );
    expect(weeks[7]?.sessions.map((s) => s.title)).toEqual(["Footing 8"]);
    // Une séance de plus que le modèle : chaque semaine en reçoit une vide, la courte aussi.
    const more = startWeeks(
      { scheduling: "ordered", sessionsPerWeek: 3, weeksCount: 8, sport: "running" },
      shortWeek,
    );
    expect(more.weeks[7]?.sessions.map((s) => s.title)).toEqual(["Footing 8", BLANK_SESSION_TITLE]);
    expect(more.weeks[0]?.sessions).toHaveLength(3);
  });

  // Relecture de la tranche 5 (I1) : le rythme d'une source n'est que son départ ; le coach a pu
  // ajouter des séances à une semaine. Aux réglages par défaut, rien n'est retiré.
  it("au rythme de la source, une semaine plus riche garde toutes ses séances", () => {
    const rich = {
      ...model,
      weeks: model.weeks.map((week) =>
        week.index === 3
          ? {
              ...week,
              sessions: [...week.sessions, runningSession({ key: "w3-c", title: "Côtes 3" })],
            }
          : week,
      ),
    };
    const { weeks } = startWeeks(
      { scheduling: "ordered", sessionsPerWeek: 2, weeksCount: 8, sport: "running" },
      rich,
    );
    expect(weeks[2]?.sessions.map((s) => s.title)).toEqual([
      "Footing 3",
      "Fractionné 3",
      "Côtes 3",
    ]);
    // Le coach baisse le rythme : là, les dernières séances sont retirées.
    const fewer = startWeeks(
      { scheduling: "ordered", sessionsPerWeek: 1, weeksCount: 8, sport: "running" },
      rich,
    );
    expect(fewer.weeks[2]?.sessions.map((s) => s.title)).toEqual(["Footing 3"]);
  });

  it("une source à 10 séances par semaine se reprend entière (plusieurs par jour, D-164)", () => {
    const ten = {
      weeks: [
        {
          index: 1,
          light: false,
          scheduling: "ordered" as const,
          sessions: Array.from({ length: 10 }, (_, i) =>
            runningSession({ key: `s${i}`, title: `Séance ${i + 1}` }),
          ),
        },
      ],
      phases: [],
      sessionsPerWeek: 10,
    };
    const { weeks } = startWeeks(
      { scheduling: "ordered", sessionsPerWeek: 10, weeksCount: 1, sport: "running" },
      ten,
    );
    expect(weeks[0]?.sessions).toHaveLength(10);
    expect(
      startProgramInputSchema.safeParse({
        athleteId: null,
        start: { kind: "blank" },
        scheduling: "ordered",
        sessionsPerWeek: 10,
        weeksCount: 4,
        asTemplate: false,
      }).success,
    ).toBe(true);
  });

  it("le brouillon obtenu est valide", () => {
    const base = draft();
    const { weeks, phases } = startWeeks(
      { scheduling: "fixed", sessionsPerWeek: 4, weeksCount: 5, sport: "running" },
      base,
    );
    const parsed = programDraftSchema.safeParse({ ...base, weeks, phases, sessionsPerWeek: 4 });
    expect(parsed.success).toBe(true);
  });
});
