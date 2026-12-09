import { describe, expect, it } from "vitest";

import { oneRepMax } from "@/domain/training/aims";
import { readStoredSession } from "@/domain/training/blocks/from-v2";
import { pdfBook, type FichePage } from "@/domain/training/pdf/book";
import { EMPTY_FICHES } from "@/domain/training/pdf/fiche-settings";
import {
  addSession,
  blankSession,
  duplicateSession,
  duplicateWeekTo,
} from "@/domain/training/plan-edit";
import { programDraftSchema, type Week } from "@/domain/training/program-plan";
import { validateForPublish, type PublishContext } from "@/domain/training/program-publication";
import {
  defaultWeekIndex,
  firstFreeMonday,
  periodsOverlap,
  programTiming,
} from "@/domain/training/program-status";
import {
  draftFromPublication,
  resizePlan,
  sessionsPerWeekFor,
} from "@/domain/training/program-upgrade";
import type { PublishedSession, SessionDraft } from "@/domain/training/session-v2";
import { findCoachMeeting, meetingResolver } from "@/features/agenda/coach-meeting";
import { createProgramInputSchema } from "@/features/programs/schemas";

import {
  draft,
  hyroxSession,
  runningSession,
  strengthSession,
  v2,
  type V2Draft,
} from "./fixtures/program-v2";
import { strength } from "./pdf-fixtures";

// Revue MVP du 13/11 : les règles corrigées (C1, C2, C5, C6, C12, C14, C15, C23, C24, B1 à B5),
// testées une par une.

const COACH = "ca000000-0000-4000-8000-000000000206";
const EXERCISE = "8a5f1c3e-3a4b-5c6d-8e9f-0a1b2c3d4e5f";
// La séance telle que figée dans une publication (la clé n'y est pas : elle va dans sa ligne).
const published = (session: SessionDraft): PublishedSession => {
  const rest: Partial<V2Draft> = { ...v2(session) };
  delete rest.key;
  return { schemaVersion: 2, ...(rest as Omit<V2Draft, "key">) };
};

describe("C1 : jusqu'à 14 séances par semaine dès la création", () => {
  const input = {
    athleteId: "ab000000-0000-4000-8000-000000000001",
    title: "Prépa double séance",
    discipline: "running",
    aimDefaults: { running: "pace", strength: "kg" },
    startDate: "2026-11-16",
    weeksCount: 8,
    phases: [],
    scheduling: "fixed",
    start: { kind: "blank" },
  } as const;
  it("accepte un programme à 10 séances par semaine (D-164)", () => {
    expect(createProgramInputSchema.safeParse({ ...input, sessionsPerWeek: 10 }).success).toBe(
      true,
    );
  });
  it("refuse au-delà de 14", () => {
    expect(createProgramInputSchema.safeParse({ ...input, sessionsPerWeek: 15 }).success).toBe(
      false,
    );
  });
  // D-177 : un modèle Coory hybride (course et musculation) donne un programme « Hybride ».
  it("accepte un programme hybride", () => {
    expect(
      createProgramInputSchema.safeParse({ ...input, sessionsPerWeek: 4, discipline: "hybrid" })
        .success,
    ).toBe(true);
  });
});

// Depuis la tranche 7, une séance v2 publiée se lit en blocs (readStoredSession, le chemin des écrans
// et des PDF) : plus aucune traduction dans la forme v1.
describe("C2 : une séance v2 publiée n'est jamais écartée par les plafonds de la v1", () => {
  it("échauffement de 250 caractères", () => {
    const session = strengthSession(EXERCISE, {
      content: {
        discipline: "strength",
        warmup: "Mobilité ".repeat(28).trim().slice(0, 250),
        items: [
          {
            id: "x1",
            kind: "exercise",
            name: "Back squat",
            loadMode: "kg",
            sets: [{ type: "normal", repsMin: 5, kg: 60 }],
          },
        ],
      },
    });
    expect(session.content.discipline === "strength" && session.content.warmup?.length).toBe(250);
    expect(readStoredSession(published(session))).not.toBeNull();
  });
  it("11 exercices avec une consigne (22 lignes dans une étape)", () => {
    const session = strengthSession(EXERCISE, {
      content: {
        discipline: "strength",
        items: Array.from({ length: 11 }, (_, i) => ({
          id: `x${i}`,
          kind: "exercise" as const,
          name: `Exercice ${i + 1}`,
          loadMode: "kg" as const,
          sets: [{ type: "normal" as const, repsMin: 10 }],
          cue: "Dos droit, gainage serré",
        })),
      },
    });
    const read = readStoredSession(published(session));
    expect(read?.content.items.filter((block) => block.t === "exercise")).toHaveLength(11);
  });
  it("course de 31 étapes", () => {
    const session = runningSession({
      content: {
        discipline: "running",
        items: Array.from({ length: 31 }, (_, i) => ({
          id: `s${i}`,
          kind: "step" as const,
          role: "run" as const,
          measure: { type: "time" as const, seconds: 60 },
        })),
      },
    });
    const read = readStoredSession(published(session));
    expect(read?.content.items.filter((block) => block.t === "step")).toHaveLength(31);
  });
  it("Hyrox : un bloc de 11 lignes en 3 tours", () => {
    const session = hyroxSession({
      content: {
        discipline: "hyrox",
        items: [
          {
            id: "b1",
            kind: "block",
            format: "circuit",
            rounds: 3,
            loads: "coach",
            lines: Array.from({ length: 11 }, (_, i) => ({
              id: `l${i}`,
              kind: "run" as const,
              meters: 200,
            })),
          },
        ],
      },
    });
    const group = readStoredSession(published(session))?.content.items.find(
      (block) => block.t === "group",
    );
    expect(group?.t === "group" && group.times).toBe(3);
    expect(group?.t === "group" && group.items).toHaveLength(11);
  });
});

describe("C5 : « Dupliquer vers… » ne copie pas les rendez-vous du coach", () => {
  const coach = { coachSessionId: COACH, date: "2026-10-27", time: "07:00" };
  it("en jours fixes, la copie garde le jour et l'heure du rendez-vous, sans le rendez-vous", () => {
    const plan = draft({
      phases: [],
      weeks: [
        {
          index: 1,
          light: false,
          scheduling: "fixed",
          sessions: [runningSession({ key: "a", withCoach: coach, moment: "morning" })],
        },
        { index: 2, light: false, scheduling: "ordered", sessions: [] },
      ],
    });
    const result = duplicateWeekTo(plan, 1, [2]);
    const copy = result.weeks[1]?.sessions[0];
    expect(copy?.withCoach).toBeUndefined();
    expect(copy?.fixedDay).toBe("tue");
    expect(copy?.fixedTime).toBe("07:00");
    expect(programDraftSchema.safeParse(result).success).toBe(true);
  });
  it("dans l'ordre, la copie perd aussi son moment (sinon le brouillon serait refusé)", () => {
    const plan = draft({
      phases: [],
      weeks: [
        {
          index: 1,
          light: false,
          scheduling: "ordered",
          sessions: [runningSession({ key: "a", withCoach: coach, moment: "evening" })],
        },
        { index: 2, light: false, scheduling: "ordered", sessions: [] },
      ],
    });
    const result = duplicateWeekTo(plan, 1, [2]);
    const copy = result.weeks[1]?.sessions[0];
    expect(copy?.withCoach).toBeUndefined();
    expect(copy?.moment).toBeUndefined();
    expect(programDraftSchema.safeParse(result).success).toBe(true);
  });
  it("copier un programme (resizePlan) ne garde aucun rendez-vous", () => {
    const plan = draft({
      phases: [],
      weeks: [
        {
          index: 1,
          light: false,
          scheduling: "ordered",
          sessions: [runningSession({ key: "a", withCoach: coach, moment: "evening" })],
        },
      ],
    });
    const resized = resizePlan(plan, 1, { vmaKmh: null, hrMax: null });
    expect(resized.weeks[0]?.sessions[0]?.withCoach).toBeUndefined();
    expect(programDraftSchema.safeParse({ ...plan, ...resized }).success).toBe(true);
  });
});

describe("C12 : plafonds de 14 séances par semaine et 4 par jour", () => {
  const fixedWeek = (sessions: SessionDraft[]): Week => ({
    index: 1,
    light: false,
    scheduling: "fixed",
    sessions,
  });
  it("la copie d'une séance prend le même jour, au premier moment libre", () => {
    const plan = draft({
      phases: [],
      weeks: [fixedWeek([runningSession({ key: "a", fixedDay: "tue" })])],
    });
    const result = duplicateSession(plan, 1, "a");
    const week = result.plan.weeks[0];
    const copy = week?.sessions.find((session) => session.key === result.key);
    expect(copy?.fixedDay).toBe("tue");
    expect(copy?.moment).toBe("evening");
    // L'originale reçoit le matin (fillMoments) : plus d'avertissement « sans moment ».
    expect(week?.sessions.find((session) => session.key === "a")?.moment).toBe("morning");
    expect(programDraftSchema.safeParse(result.plan).success).toBe(true);
  });
  it("un jour plein (4 séances) : la copie reste sans jour", () => {
    const moments = ["morning", "noon", "afternoon", "evening"] as const;
    const plan = draft({
      phases: [],
      weeks: [
        fixedWeek(
          moments.map((moment, i) => runningSession({ key: `s${i}`, fixedDay: "wed", moment })),
        ),
      ],
    });
    const result = duplicateSession(plan, 1, "s0");
    const copy = result.plan.weeks[0]?.sessions.find((session) => session.key === result.key);
    expect(copy?.fixedDay).toBeUndefined();
    expect(copy?.moment).toBeUndefined();
    expect(programDraftSchema.safeParse(result.plan).success).toBe(true);
  });
  it("une semaine de 14 séances n'en reçoit plus (ajout, copie)", () => {
    const sessions = Array.from({ length: 14 }, (_, i) => runningSession({ key: `s${i}` }));
    const plan = draft({
      phases: [],
      weeks: [{ index: 1, light: false, scheduling: "ordered", sessions }],
    });
    expect(duplicateSession(plan, 1, "s0").key).toBeNull();
    const added = addSession(plan, 1, blankSession("running"));
    expect(added.key).toBeNull();
    expect(added.plan).toBe(plan);
  });
  it("un modèle de séance ajouté garde son origine (C23)", () => {
    const template = { id: "c0000000-0000-4000-8000-000000000001", version: 3 };
    const plan = draft({ phases: [] });
    const { plan: next, key } = addSession(plan, 1, blankSession("strength"), {
      sourceTemplate: template,
    });
    const session = next.weeks[0]?.sessions.find((item) => item.key === key);
    expect(session?.sourceTemplate).toEqual(template);
  });
});

describe("C15 : le rythme d'un programme copié ou parti d'un modèle", () => {
  it("reprend celui de la source, sinon celui choisi", () => {
    expect(sessionsPerWeekFor(3, { sessionsPerWeek: 4 })).toBe(4);
    expect(sessionsPerWeekFor(3, null)).toBe(3);
  });
});

describe("C24 et B5 : avertissements de publication", () => {
  const context: PublishContext = {
    hrMax: 192,
    maxByExercise: new Map([[EXERCISE, oneRepMax(80, 1)!]]),
    hyroxDivision: "women_open",
    sex: "female",
    otherPublished: [],
    availableDays: [],
    coachSessionIds: new Set([COACH]),
  };
  it("une séance ajoutée puis jamais remplie est signalée", () => {
    const blank = { ...blankSession("strength"), key: "blank", athleteCanMove: false };
    const issues = validateForPublish(
      draft({
        phases: [],
        weeks: [{ index: 1, light: false, scheduling: "ordered", sessions: [blank] }],
      }),
      context,
    );
    const incomplete = issues.filter((issue) => issue.code === "incomplete_session");
    expect(incomplete).toHaveLength(1);
    expect(incomplete[0]?.level).toBe("warning");
  });
  it("un rendez-vous du coach hors de sa semaine est signalé", () => {
    const issues = validateForPublish(
      draft({
        phases: [],
        startDate: "2026-11-02",
        weeks: [
          {
            index: 1,
            light: false,
            scheduling: "ordered",
            sessions: [
              runningSession({
                key: "a",
                withCoach: { coachSessionId: COACH, date: "2026-10-27", time: "07:00" },
              }),
            ],
          },
        ],
      }),
      context,
    );
    expect(issues.map((issue) => issue.code)).toContain("coach_date_mismatch");
  });
});

describe("B1, B2, B8 : programme en cours, à venir ou terminé", () => {
  const program = { startDate: "2026-10-26", weeksCount: 12 };
  it("dit où en est un programme publié", () => {
    expect(programTiming(program, "2026-10-25")).toBe("upcoming");
    expect(programTiming(program, "2026-10-26")).toBe("current");
    expect(programTiming(program, "2027-01-17")).toBe("current");
    expect(programTiming(program, "2027-01-18")).toBe("finished");
  });
  it("montre la même semaine par défaut : en cours, sinon la 1, sinon la dernière", () => {
    expect(defaultWeekIndex(program.startDate, program.weeksCount, "2026-11-13")).toBe(3);
    expect(defaultWeekIndex(program.startDate, program.weeksCount, "2026-10-01")).toBe(1);
    expect(defaultWeekIndex(program.startDate, program.weeksCount, "2027-03-01")).toBe(12);
  });
  it("propose de commencer après le dernier programme publié, sans le chevaucher", () => {
    expect(firstFreeMonday([program], "2026-11-16")).toBe("2027-01-18");
    expect(firstFreeMonday([{ startDate: "2026-01-05", weeksCount: 4 }], "2026-11-16")).toBe(
      "2026-11-16",
    );
    expect(periodsOverlap({ startDate: "2027-01-18", weeksCount: 6 }, program)).toBe(false);
    expect(periodsOverlap({ startDate: "2027-01-11", weeksCount: 6 }, program)).toBe(true);
  });
});

describe("B3, B4 : le vrai rendez-vous du coach, lu dans l'agenda", () => {
  const weekly = {
    id: COACH,
    startsOn: "2026-10-20",
    startTime: "07:00:00",
    repeatsWeekly: true,
    endsOn: null,
  };
  const week = { monday: "2026-10-26", sunday: "2026-11-01" };
  it("trouve la date de la semaine (v1 : sans date figée)", () => {
    expect(findCoachMeeting(weekly, week, null)).toEqual({
      status: "ok",
      date: "2026-10-27",
      time: "07:00",
      moved: false,
    });
  });
  it("suit une date déplacée (v2 : date figée à la publication)", () => {
    const moved = {
      ...weekly,
      exceptions: [{ originalDate: "2026-10-27", newDate: "2026-10-29", newStartTime: "18:00" }],
    };
    expect(findCoachMeeting(moved, week, "2026-10-27")).toEqual({
      status: "ok",
      date: "2026-10-29",
      time: "18:00",
      moved: true,
    });
  });
  it("dit qu'il est supprimé, ou absent cette semaine-là", () => {
    expect(findCoachMeeting(undefined, week, "2026-10-27")).toEqual({ status: "deleted" });
    expect(findCoachMeeting({ ...weekly, endsOn: "2026-10-21" }, week, null)).toEqual({
      status: "absent",
    });
  });
  it("B5 : la reprise d'un programme v1 n'invente pas de rendez-vous", () => {
    const v1 = {
      title: "Renfo",
      discipline: "strength",
      sessionType: "Force",
      durationMinutes: 60,
      steps: [{ title: "Bloc", lines: ["Squat"] }],
      withCoach: { sessionId: COACH },
    };
    const source = {
      program: {
        title: "Bloc",
        goal: null,
        discipline: null,
        startDate: "2026-10-26",
        weeksCount: 2,
      },
      snapshot: {},
      sessions: [
        { key: "a", weekIndex: 1, slotIndex: 1, json: v1 },
        { key: "b", weekIndex: 2, slotIndex: 1, json: v1 },
      ],
      coachSessions: [{ id: COACH, startsOn: "2026-10-27", startTime: "07:00:00" }],
      // Une séance ponctuelle, le 27 octobre seulement.
      meetingIn: meetingResolver([{ ...weekly, startsOn: "2026-10-27", repeatsWeekly: false }]),
    };
    const result = draftFromPublication(source);
    expect(result?.weeks[0]?.sessions[0]?.withCoach).toEqual({
      coachSessionId: COACH,
      date: "2026-10-27",
      time: "07:00",
    });
    expect(result?.weeks[1]?.sessions[0]?.withCoach).toBeUndefined();
  });
});

describe("C14 : un EMOM tenu se lit en secondes dans la fiche force du PDF", () => {
  it("« 30 s », jamais « 30 s répét. »", () => {
    const published = strength(40);
    if (published.content.discipline !== "strength") throw new Error("musculation attendue");
    for (const item of published.content.items) {
      if (item.kind !== "emom") continue;
      item.exercises = item.exercises.map((exercise) => ({
        ...exercise,
        loadMode: "kg" as const,
        sets: [{ type: "normal" as const, seconds: 30 }],
      }));
    }
    const session = readStoredSession(published);
    if (!session) throw new Error("séance illisible");
    const pdf = pdfBook(
      {
        title: "Prépa test",
        athleteName: "Anaïs Test",
        version: 1,
        startDate: "2026-11-09",
        sessionsPerWeek: 1,
        weeks: [
          {
            index: 1,
            name: null,
            light: false,
            fixed: true,
            sessions: [
              {
                key: "s1",
                title: session.title,
                content: session.content,
                durationMinutes: session.durationMinutes,
                day: "wed",
                moment: null,
                time: null,
                date: null,
              },
            ],
          },
        ],
        fiches: EMPTY_FICHES,
        reperes: null,
        hyroxDivision: null,
      },
      "phone",
    );
    // Depuis la tranche 6, la fiche force liste chaque exercice ; la colonne Reps de l'EMOM dit « 30 s ».
    const fiche = pdf.pages.find(
      (page): page is FichePage => page.kind === "fiche" && page.fiche.kind === "force",
    );
    const table = fiche?.blocks.find((block) => block.kind === "table");
    if (table?.kind !== "table") throw new Error("tableau des exercices attendu");
    const swing = table.rows.find((row) => row[0]?.text === "Kettlebell swing");
    expect(table.head[2]).toBe("Reps");
    expect(swing?.[2]?.text).toBe("30 s");
    expect(JSON.stringify(fiche?.blocks)).not.toContain("répét.");
  });
});
