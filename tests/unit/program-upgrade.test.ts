import { describe, expect, it } from "vitest";

import { programDraftSchema } from "@/domain/training/program-plan";
import {
  orderForDashboard,
  pickCurrentProgram,
  programListStatus,
} from "@/domain/training/program-status";
import { buildPublication } from "@/domain/training/program-publication";
import { adaptSession, draftFromPublication, resizePlan } from "@/domain/training/program-upgrade";
import type { SessionDraft } from "@/domain/training/session-v2";

import { draft, runningSession, v2 } from "./fixtures/program-v2";

const COACH = "ca000000-0000-4000-8000-000000000206";

const v1Session = (
  title: string,
  discipline: "running" | "strength" | "hybrid",
  withCoach = false,
) => ({
  title,
  discipline,
  sessionType: "Force",
  durationMinutes: 60,
  steps: [{ title: "Bloc", badge: "45 min", lines: ["A1 Back squat · 4 × 6"] }],
  ...(withCoach ? { withCoach: { sessionId: COACH } } : {}),
});

describe("draftFromPublication (programme publié avant l'éditeur)", () => {
  const source = {
    program: {
      title: "Prépa · bloc 1",
      goal: "Hyrox Bruxelles · Pro",
      discipline: null,
      startDate: "2026-10-26",
      weeksCount: 3,
    },
    snapshot: {
      title: "Prépa · bloc 1",
      weeks: [
        { index: 1, label: "Préparation" },
        { index: 2, label: "Préparation" },
        { index: 3, label: "Allègement" },
      ],
    },
    sessions: [
      { key: "s1-1", weekIndex: 1, slotIndex: 1, json: v1Session("Renfo", "strength", true) },
      { key: "s1-2", weekIndex: 1, slotIndex: 2, json: v1Session("Course", "running") },
      { key: "s2-1", weekIndex: 2, slotIndex: 1, json: v1Session("Renfo", "strength", true) },
      { key: "s3-1", weekIndex: 3, slotIndex: 1, json: v1Session("Mixte", "hybrid") },
    ],
    // Le coaching du mardi 7 h (récurrent depuis le 20 octobre).
    coachSessions: [{ id: COACH, startsOn: "2026-10-20", startTime: "07:00:00" }],
  };

  it("reprend toutes les séances, sans perte, dans un brouillon valide", () => {
    const result = draftFromPublication(source);
    expect(result).not.toBeNull();
    expect(programDraftSchema.safeParse(result).success).toBe(true);
    expect(result?.weeks.map((week) => week.sessions.map((s) => s.key))).toEqual([
      ["s1-1", "s1-2"],
      ["s2-1"],
      ["s3-1"],
    ]);
    expect(result?.weeks[0]?.sessions[0]?.content).toMatchObject({
      discipline: "strength",
      items: [{ kind: "text", title: "Bloc", badge: "45 min", lines: ["A1 Back squat · 4 × 6"] }],
    });
  });
  it("tire les phases des étiquettes de semaine, la discipline et les façons de viser d'avant", () => {
    const result = draftFromPublication(source);
    expect(result?.phases).toEqual([
      { id: "p1", name: "Préparation", weekFrom: 1, weekTo: 2 },
      { id: "p2", name: "Allègement", weekFrom: 3, weekTo: 3 },
    ]);
    expect(result?.discipline).toBe("strength");
    expect(result?.aimDefaults).toEqual({ running: "pace", strength: "kg" });
    expect(result?.goal).toEqual({ note: "Hyrox Bruxelles · Pro" });
    expect(result?.sessionsPerWeek).toBe(2);
  });
  it("date la séance avec le coach au rendez-vous de SA semaine", () => {
    const result = draftFromPublication(source);
    expect(result?.weeks[0]?.sessions[0]?.withCoach).toEqual({
      coachSessionId: COACH,
      date: "2026-10-27",
      time: "07:00",
    });
    expect(result?.weeks[1]?.sessions[0]?.withCoach?.date).toBe("2026-11-03");
  });
  it("draftFromPublication garde une séance v3", () => {
    const publication = buildPublication(
      draft({
        phases: [],
        weeks: [{ index: 1, light: false, scheduling: "ordered", sessions: [runningSession()] }],
      }),
      {
        hrMax: 192,
        maxByExercise: new Map(),
        hyroxDivision: null,
        sex: null,
      },
    );
    const [published] = publication.sessions;
    expect(published!.content.schemaVersion).toBe(3);
    const result = draftFromPublication({
      ...source,
      program: { ...source.program, weeksCount: 1 },
      snapshot: publication.snapshot,
      sessions: [{ key: "w1", weekIndex: 1, slotIndex: 1, json: published!.content }],
    });
    expect(result).not.toBeNull();
    const session = result!.weeks[0]!.sessions[0]!;
    // Le contenu en blocs, déjà figé (Z2 · 129–142 bpm), revient tel quel dans le brouillon.
    expect(session.content).toEqual(published!.content.content);
    expect(session).not.toHaveProperty("schemaVersion");
    expect(session.key).toBe("w1");
  });
  it("renvoie null plutôt que de perdre une séance illisible", () => {
    expect(
      draftFromPublication({
        ...source,
        sessions: [{ key: "x", weekIndex: 1, slotIndex: 1, json: { title: "?" } }],
      }),
    ).toBeNull();
  });
});

describe("resizePlan et adaptSession (copier un modèle pour un sportif)", () => {
  it("ajoute des semaines vides ou retire celles en trop, et coupe les phases", () => {
    const longer = resizePlan(draft(), 5, { vmaKmh: null, hrMax: null });
    expect(longer.weeks.map((week) => week.sessions.length)).toEqual([2, 1, 0, 0, 0]);
    const shorter = resizePlan(draft(), 2, { vmaKmh: null, hrMax: null });
    expect(shorter.weeks).toHaveLength(2);
    expect(shorter.phases).toEqual([{ id: "p1", name: "Base", weekFrom: 1, weekTo: 2 }]);
  });
  it("recalcule l'allure depuis la VMA du sportif et la plage de FC depuis sa FC max ; retire le rendez-vous", () => {
    const template = runningSession({ withCoach: { coachSessionId: COACH, date: "2026-10-27" } });
    const first = template.content.discipline === "running" ? template.content.items[0] : undefined;
    if (first?.kind === "step")
      first.target = {
        kind: "pace",
        fromSecPerKm: 300,
        toSecPerKm: 300,
        vmaPercent: { from: 95, to: 95 },
      };
    const adapted = v2(adaptSession(template, { vmaKmh: 16, hrMax: 192 }));
    expect(adapted.withCoach).toBeUndefined();
    const items = adapted.content.discipline === "running" ? adapted.content.items : [];
    expect(items[0]?.kind === "step" ? items[0].target : null).toMatchObject({
      fromSecPerKm: 237,
      toSecPerKm: 237,
    });
    expect(items[2]?.kind === "step" ? items[2].target : null).toEqual({
      kind: "hr",
      zone: 2,
      bpmFrom: 129,
      bpmTo: 142,
    });
  });

  // Relecture finale, I1 : un modèle enregistré depuis le programme d'un autre sportif garde ses valeurs
  // calculées ; elles sont refaites depuis les repères du nouveau sportif, dans les groupes aussi.
  const blocs: SessionDraft = {
    key: "s-blocs",
    title: "Fractionné",
    sessionType: "Fractionné",
    durationMinutes: 45,
    athleteCanMove: false,
    content: {
      format: "blocks",
      sport: "running",
      items: [
        {
          id: "a",
          t: "step",
          role: "work",
          measure: { type: "distance", meters: 1000 },
          target: {
            type: "pace",
            fromSecPerKm: 300,
            toSecPerKm: 300,
            vmaPercent: { from: 95, to: 95 },
          },
        },
        {
          id: "g",
          t: "group",
          format: "repeat",
          times: 3,
          items: [
            {
              id: "b",
              t: "step",
              role: "work",
              measure: { type: "time", seconds: 600 },
              target: { type: "hr", zone: 2, bpmFrom: 120, bpmTo: 130 },
            },
            {
              id: "c",
              t: "step",
              role: "work",
              sport: "cycling",
              measure: { type: "time", seconds: 600 },
              target: { type: "ftp", from: 80, to: 86, watts: { from: 160, to: 172 } },
            },
          ],
        },
        {
          id: "d",
          t: "step",
          role: "work",
          measure: { type: "time", seconds: 600 },
          target: { type: "pace", fromSecPerKm: 330, toSecPerKm: 330 },
        },
      ],
    },
  };
  it("séance en blocs : allure, plage de FC et watts enregistrés refaits pour le nouveau sportif", () => {
    const adapted = adaptSession(blocs, { vmaKmh: 16, hrMax: 192, ftpWatts: 250 });
    const content = adapted.content;
    if (!("format" in content)) throw new Error("séance en blocs attendue");
    const [run, group, free] = content.items;
    expect(run?.t === "step" ? run.target : null).toEqual({
      type: "pace",
      fromSecPerKm: 237,
      toSecPerKm: 237,
      vmaPercent: { from: 95, to: 95 },
    });
    const inner = group?.t === "group" ? group.items : [];
    expect(inner[0]?.t === "step" ? inner[0].target : null).toEqual({
      type: "hr",
      zone: 2,
      bpmFrom: 129,
      bpmTo: 142,
    });
    expect(inner[1]?.t === "step" ? inner[1].target : null).toEqual({
      type: "ftp",
      from: 80,
      to: 86,
      watts: { from: 200, to: 215 },
    });
    // Une allure écrite à la main (sans % VMA) ne bouge pas.
    expect(free).toEqual(blocs.content.items[2]);
  });
  it("séance en blocs sans repère du nouveau sportif : ce qui est écrit reste", () => {
    const adapted = adaptSession(blocs, { vmaKmh: null, hrMax: null, ftpWatts: null });
    expect(adapted.content).toEqual(blocs.content);
  });
});

describe("statut et programme à montrer (C-8)", () => {
  const program = { status: "published" as const, startDate: "2026-10-26", weeksCount: 12 };
  it("En cours, À venir, Terminé, Brouillon, Archivé", () => {
    expect(programListStatus(program, "2026-11-09")).toBe("current");
    expect(programListStatus(program, "2026-10-25")).toBe("upcoming");
    expect(programListStatus(program, "2027-01-18")).toBe("finished");
    expect(programListStatus({ ...program, status: "draft" }, "2026-11-09")).toBe("draft");
    expect(programListStatus({ ...program, status: "archived" }, "2026-11-09")).toBe("archived");
  });
  it("montre celui en cours, sinon le prochain, sinon le dernier terminé", () => {
    const current = { id: "a", startDate: "2026-10-26", weeksCount: 12 };
    const next = { id: "b", startDate: "2027-01-18", weeksCount: 8 };
    expect(pickCurrentProgram([next, current], "2026-11-09")?.id).toBe("a");
    expect(pickCurrentProgram([next], "2026-11-09")?.id).toBe("b");
    expect(pickCurrentProgram([current], "2027-06-01")?.id).toBe("a");
    expect(pickCurrentProgram([], "2026-11-09")).toBeNull();
  });
});

describe("tableau de bord : « Programmes en cours » (recette, 11/11/2026)", () => {
  it("les programmes en cours passent avant ceux à venir, puis les terminés ; ordre gardé dans chaque groupe", () => {
    const programs = [
      { id: "a-venir-loin", startDate: "2026-12-07", weeksCount: 8 },
      { id: "a-venir-proche", startDate: "2026-11-16", weeksCount: 8 },
      { id: "en-cours-recent", startDate: "2026-11-09", weeksCount: 12 },
      { id: "termine", startDate: "2026-08-03", weeksCount: 8 },
      { id: "en-cours-ancien", startDate: "2026-10-26", weeksCount: 12 },
    ];
    expect(orderForDashboard(programs, "2026-11-11").map((p) => p.id)).toEqual([
      "en-cours-recent",
      "en-cours-ancien",
      "a-venir-proche",
      "a-venir-loin",
      "termine",
    ]);
  });
});
