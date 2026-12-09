import { describe, expect, it } from "vitest";

import { oneRepMax } from "@/domain/training/aims";
import {
  buildPublication,
  validateForPublish,
  type PublishContext,
} from "@/domain/training/program-publication";
import { findBlock } from "@/domain/training/blocks/edit";
import { blocksOfSession } from "@/domain/training/blocks/from-v2";
import { BLANK_EXERCISE_NAME } from "@/domain/training/plan-edit";
import type { SessionDraft } from "@/domain/training/session-v2";
import { publishedSessionV3Schema } from "@/domain/training/session-v2";

import { draft, hyroxSession, runningSession, strengthSession } from "./fixtures/program-v2";

const EXERCISE = "8a5f1c3e-3a4b-5c6d-8e9f-0a1b2c3d4e5f";
const COACH = "ca000000-0000-4000-8000-000000000002";

const context = (overrides: Partial<PublishContext> = {}): PublishContext => ({
  hrMax: 192,
  maxByExercise: new Map([[EXERCISE, oneRepMax(80, 1)!]]),
  hyroxDivision: "women_open",
  sex: "female",
  otherPublished: [],
  availableDays: [],
  coachSessionIds: new Set([COACH]),
  ...overrides,
});

const lea = () => context({ ftpWatts: 250, vmaKmh: 16 });
const sansSportif = () =>
  context({ hrMax: null, maxByExercise: new Map(), hyroxDivision: null, sex: null });

const oneWeek = (sessions: SessionDraft[]) =>
  draft({ phases: [], weeks: [{ index: 1, light: false, scheduling: "ordered", sessions }] });

// Séance en blocs : vélo à 80–86 % FTP.
const cycling: SessionDraft = {
  key: "s-bike",
  title: "Vélo tempo",
  sessionType: "Tempo",
  durationMinutes: 60,
  athleteCanMove: false,
  content: {
    format: "blocks",
    sport: "cycling",
    items: [
      {
        id: "bk1",
        t: "step",
        role: "work",
        measure: { type: "time", seconds: 1200 },
        target: { type: "ftp", from: 80, to: 86 },
      },
    ],
  },
};
const vide: SessionDraft = {
  key: "s-vide",
  title: "Séance 1",
  sessionType: "Séance",
  durationMinutes: 30,
  athleteCanMove: false,
  content: { format: "blocks", sport: "running", items: [] },
};

describe("buildPublication (la version figée)", () => {
  it("numérote les séances dans l'ordre des jours et les date en jours fixes", () => {
    const fixed = draft({
      phases: [],
      weeks: [
        {
          index: 2,
          light: false,
          scheduling: "fixed" as const,
          sessions: [
            runningSession({ key: "jeudi", fixedDay: "thu" }),
            runningSession({ key: "mardi", fixedDay: "tue", fixedTime: "07:00" }),
          ],
        },
      ].map((week, i) => ({ ...week, index: i + 1 })),
    });
    const publication = buildPublication(fixed, context());
    expect(
      publication.sessions.map((s) => [s.key, s.slotIndex, s.plannedDate, s.plannedTime]),
    ).toEqual([
      ["mardi", 1, "2026-10-27", "07:00"],
      ["jeudi", 2, "2026-10-29", undefined],
    ]);
  });
  it("une séance avec le coach prend la date et l'heure du rendez-vous, même dans l'ordre", () => {
    const withCoach = draft({
      phases: [],
      weeks: [
        {
          index: 1,
          light: false,
          scheduling: "ordered",
          sessions: [
            runningSession({
              key: "coach",
              withCoach: { coachSessionId: COACH, date: "2026-10-31", time: "10:00" },
            }),
          ],
        },
      ],
    });
    const [session] = buildPublication(withCoach, context()).sessions;
    expect(session).toMatchObject({ plannedDate: "2026-10-31", plannedTime: "10:00" });
  });
  it("fige les kg d'un %, la plage de FC et les charges officielles ; la photo garde les phases", () => {
    const publication = buildPublication(
      draft({
        weeks: [
          {
            index: 1,
            light: false,
            scheduling: "ordered",
            sessions: [strengthSession(EXERCISE), hyroxSession(), runningSession()],
          },
          { index: 2, light: false, scheduling: "ordered", sessions: [] },
          { index: 3, light: false, scheduling: "ordered", sessions: [] },
        ],
      }),
      context(),
    );
    const [strength, hyrox, running] = publication.sessions.map((s) => s.content);
    for (const content of [strength, hyrox, running])
      expect(publishedSessionV3Schema.safeParse(content).success).toBe(true);

    const squat = findBlock(strength!.content.items, "x1");
    expect(squat?.t === "exercise" ? squat.sets.map((set) => set.kg) : []).toEqual([20, 56, 56]);
    const sled = findBlock(hyrox!.content.items, "l2");
    expect(sled?.t === "step" ? sled.load : null).toEqual({ type: "official", kg: 102 });
    const cooldown = findBlock(running!.content.items, "c1");
    expect(cooldown?.t === "step" ? cooldown.target : null).toEqual({
      type: "hr",
      zone: 2,
      bpmFrom: 129,
      bpmTo: 142,
    });

    expect(publication.snapshot).toMatchObject({
      schemaVersion: 3,
      weeksCount: 3,
      weeks: [
        { index: 1, label: "Base" },
        { index: 2, label: "Base" },
        { index: 3, label: "Spécifique" },
      ],
    });
  });
  it("un % avec un max connu prend les kg du max du jour, même si le brouillon gardait d'anciens kg (BR-14)", () => {
    const stale = strengthSession(EXERCISE);
    const content = stale.content.discipline === "strength" ? stale.content : null;
    const squat = content?.items[0];
    if (!content || squat?.kind !== "exercise") throw new Error("fixture");
    const old = {
      ...stale,
      content: {
        ...content,
        items: [
          { ...squat, sets: squat.sets.map((set) => (set.pct ? { ...set, kg: 50 } : set)) },
          ...content.items.slice(1),
        ],
      },
    };
    const publication = buildPublication(
      draft({
        weeks: [{ index: 1, light: false, scheduling: "ordered", sessions: [old] }],
        phases: [],
      }),
      context(),
    );
    const first = findBlock(publication.sessions[0]!.content.content.items, "x1");
    // Max 80 kg : 70 % = 56 kg ; l'échauffement en kg garde ses 20 kg.
    expect(first?.t === "exercise" ? first.sets.map((set) => set.kg) : []).toEqual([20, 56, 56]);
  });
  it("sans max connu, le % reste sans kg ; sans division, pas de charge officielle", () => {
    const publication = buildPublication(
      draft({
        phases: [],
        weeks: [
          {
            index: 1,
            light: false,
            scheduling: "ordered",
            sessions: [strengthSession(EXERCISE), hyroxSession()],
          },
        ],
      }),
      context({ maxByExercise: new Map(), hyroxDivision: null }),
    );
    const [strength, hyrox] = publication.sessions.map((s) => s.content);
    const squat = findBlock(strength!.content.items, "x1");
    expect(squat?.t === "exercise" ? squat.sets[1]?.kg : 0).toBeUndefined();
    const sled = findBlock(hyrox!.content.items, "l2");
    expect(sled?.t === "step" ? sled.load : null).toEqual({ type: "official" });
  });
  it("un brouillon mêlé se publie en v3", () => {
    const publication = buildPublication(oneWeek([runningSession(), cycling]), lea());
    expect(publication.sessions.map((s) => s.content.schemaVersion)).toEqual([3, 3]);
    for (const session of publication.sessions)
      expect(publishedSessionV3Schema.safeParse(session.content).success).toBe(true);
    expect(publication.snapshot.schemaVersion).toBe(3);
    const bike = findBlock(publication.sessions[1]!.content.content.items, "bk1");
    expect(bike?.t === "step" ? bike.target : null).toMatchObject({
      watts: { from: 200, to: 215 },
    });
  });
  it("rien ne se perd à la publication d'une v2 : objectif et conseil deviennent des blocs", () => {
    const running = runningSession();
    const [published] = buildPublication(oneWeek([running]), sansSportif()).sessions;
    expect(published!.content.content).toEqual(blocksOfSession(running));
    expect(published!.content).not.toHaveProperty("objective");
    expect(published!.content).not.toHaveProperty("coachTip");
  });
});

describe("validateForPublish (fenêtre 08)", () => {
  it("bloque un programme sans séance et un chevauchement (C-8)", () => {
    const empty = draft({
      phases: [],
      weeks: [{ index: 1, light: false, scheduling: "ordered", sessions: [] }],
    });
    const issues = validateForPublish(
      empty,
      context({ otherPublished: [{ title: "Bloc 1", startDate: "2026-10-19", weeksCount: 4 }] }),
    );
    expect(issues.filter((issue) => issue.level === "blocking").map((issue) => issue.code)).toEqual(
      ["no_session", "overlap"],
    );
  });
  it("n'avertit que pour le reste : semaine vide, % sans max, division inconnue, FC max inconnue, rendez-vous disparu", () => {
    const issues = validateForPublish(
      draft({
        weeks: [
          {
            index: 1,
            light: false,
            scheduling: "ordered",
            sessions: [
              strengthSession(EXERCISE),
              hyroxSession(),
              runningSession({
                withCoach: {
                  coachSessionId: "ca000000-0000-4000-8000-0000000000ff",
                  date: "2026-10-27",
                },
              }),
            ],
          },
          { index: 2, light: false, scheduling: "ordered", sessions: [] },
          { index: 3, light: false, scheduling: "ordered", sessions: [] },
        ],
      }),
      context({ maxByExercise: new Map(), hyroxDivision: null, hrMax: null }),
    );
    expect(issues.every((issue) => issue.level === "warning")).toBe(true);
    expect(new Set(issues.map((issue) => issue.code))).toEqual(
      new Set([
        "empty_week",
        "pct_without_max",
        "official_without_division",
        "hr_without_max",
        "coach_session_missing",
      ]),
    );
  });
  it("TC-07 : deux séances le même jour, c'est un avertissement, jamais un blocage (BR-04)", () => {
    const issues = validateForPublish(
      draft({
        phases: [],
        weeks: [
          {
            index: 1,
            light: false,
            scheduling: "fixed",
            sessions: [
              runningSession({ key: "a", fixedDay: "tue" }),
              runningSession({ key: "b", fixedDay: "tue" }),
            ],
          },
        ],
      }),
      context(),
    );
    // D-164 : plusieurs séances le même jour sont permises ; sans moment, c'est un avertissement.
    const sameDay = issues.filter((issue) => issue.code === "moment_missing");
    expect(sameDay.length).toBeGreaterThan(0);
    expect(sameDay.every((issue) => issue.level === "warning")).toBe(true);
    expect(issues.some((issue) => issue.level === "blocking")).toBe(false);
  });
  it("un programme qui suit le précédent sans le chevaucher passe", () => {
    const next = draft({ startDate: "2026-11-16" });
    const issues = validateForPublish(
      next,
      context({ otherPublished: [{ title: "Bloc 1", startDate: "2026-10-19", weeksCount: 4 }] }),
    );
    expect(issues.some((issue) => issue.code === "overlap")).toBe(false);
  });
  it("séance vide refusée", () => {
    const issues = validateForPublish(oneWeek([vide]), context());
    expect(issues).toContainEqual(
      expect.objectContaining({
        level: "blocking",
        code: "empty_session",
        message: "La séance « Séance 1 » (semaine 1) est vide.",
      }),
    );
  });
  it("« Exercice à choisir » toujours signalé en v3", () => {
    const blank = {
      ...vide,
      title: "Jambes",
      content: {
        format: "blocks" as const,
        sport: "strength" as const,
        items: [
          {
            id: "bx1",
            t: "exercise" as const,
            name: BLANK_EXERCISE_NAME,
            loadMode: "kg" as const,
            sets: [{ type: "normal" as const, repsMin: 10 }],
          },
        ],
      },
    };
    const issues = validateForPublish(oneWeek([blank]), context());
    expect(issues).toContainEqual(
      expect.objectContaining({
        code: "incomplete_session",
        message: "Semaine 1 · Jambes : séance à compléter (exercice à choisir).",
      }),
    );
    expect(issues.some((issue) => issue.level === "blocking")).toBe(false);
  });
  it("une séance en blocs se publie : plus de blocage « nouveau format »", () => {
    const issues = validateForPublish(oneWeek([cycling]), lea());
    expect(issues.filter((issue) => issue.level === "blocking")).toEqual([]);
  });
  it("une séance trop longue pour le format en blocs est bloquée plutôt que perdue", () => {
    const steps = Array.from({ length: 41 }, (_, i) => ({
      id: `t${i}`,
      kind: "text" as const,
      title: `Bloc ${i + 1}`,
      lines: ["Course facile"],
    }));
    const long = runningSession({
      content: { discipline: "running", items: steps.slice(0, 40) },
    });
    const issues = validateForPublish(oneWeek([long]), context());
    expect(issues).toContainEqual(
      expect.objectContaining({ level: "blocking", code: "invalid_session" }),
    );
  });
});

// Revue de la tranche 5 (I5) : le brouillon d'une page blanche garde « other » (automatique) ; la
// publication fige la discipline de ses séances écrites, dans la ligne et dans l'instantané.
describe("buildPublication d'une page blanche", () => {
  it("publie la discipline calculée d'après les séances, pas « other »", () => {
    const blank = {
      ...oneWeek([runningSession(), strengthSession(EXERCISE, { key: "s-force" })]),
      discipline: "other" as const,
    };
    const publication = buildPublication(blank, lea());
    expect(publication.discipline).toBe("hybrid");
    expect(publication.snapshot.discipline).toBe("hybrid");
  });
});

describe("buildPublication : fiches et repères du PDF (tranche 6)", () => {
  const fiches = {
    off: ["reperes"],
    mine: [{ id: "a1", title: "Avant chaque séance", text: "- Mobilité", on: true }],
  };

  it("fige les réglages des fiches du brouillon", () => {
    const published = buildPublication({ ...draft(), fiches }, lea());
    expect(published.snapshot.fiches).toEqual(fiches);
  });

  it("sans réglage : toutes les fiches automatiques allumées, aucune du coach", () => {
    const published = buildPublication(draft(), lea());
    expect(published.snapshot.fiches).toEqual({ off: [], mine: [] });
    expect(published.snapshot.reperes).toBeUndefined();
  });

  it("fige les repères donnés", () => {
    const reperes = { vmaKmh: 16, ftpWatts: 250, hrMax: 192, maxes: [] };
    const published = buildPublication(draft(), lea(), reperes);
    expect(published.snapshot.reperes).toEqual(reperes);
  });
});
