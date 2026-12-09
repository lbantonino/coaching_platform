import { describe, expect, it } from "vitest";

import type { SessionContentV3 } from "@/domain/training/blocks/schema";
import { toBlocksSession } from "@/domain/training/blocks/session";
import type { ProgramDraft } from "@/domain/training/program-plan";
import type { SessionBody, SessionDraft } from "@/domain/training/session-v2";
import { applyProgramEdits, weekDetail } from "@/features/assistant/program-edit";

import { draft, runningSession, strengthSession } from "./fixtures/program-v2";

// Tranche 7 du programme en blocs : l'Assistant IA lit les séances en blocs (voir_brouillon), les
// modifie et en ajoute en blocs ; la carte compare avant et après en blocs, sans fausse différence.
const SQUAT = "e0000000-0000-4000-8000-000000000001";

const withWeek1 = (sessions: SessionDraft[]): ProgramDraft => {
  const base = draft();
  return {
    ...base,
    weeks: base.weeks.map((week, i) => (i === 0 ? { ...week, sessions } : week)),
  };
};
// Sans clé ni réglage de placement : ce que Claude écrit.
const bodyOf = (session: SessionDraft, drop: string[] = []): SessionBody =>
  Object.fromEntries(
    Object.entries(session).filter(
      ([field]) => !["key", "athleteCanMove", ...drop].includes(field),
    ),
  ) as SessionBody;
const sessionOf = (plan: ProgramDraft, key: string) =>
  plan.weeks.flatMap((week) => week.sessions).find((session) => session.key === key)!;

describe("voir_brouillon en blocs", () => {
  it("voir_brouillon rend une séance v2 en blocs, objectif compris", () => {
    const plan = withWeek1([runningSession({ key: "w1-run" })]);
    const seance = weekDetail(plan, [1])[0]!.seances[0]!;
    expect(seance.content).toMatchObject({ format: "blocks" });
    expect(seance).not.toHaveProperty("objective");
    expect(seance).not.toHaveProperty("coachTip");
    expect(JSON.stringify(seance.content)).toContain("Tenir l'allure 10 km");
  });
});

describe("modifier_seance et ajouter_seance en blocs", () => {
  it("modifier_seance accepte une séance en blocs", () => {
    const inBlocks = toBlocksSession(strengthSession(SQUAT, { key: "w1-str" }));
    const plan = withWeek1([inBlocks]);
    const renamed = JSON.parse(
      JSON.stringify(bodyOf(inBlocks)).replace("Back squat", "Presse à cuisses"),
    ) as SessionBody;
    const result = applyProgramEdits(plan, [
      { op: "modifier_seance", cle: "w1-str", seance: renamed },
    ]);
    if (!result.ok) throw new Error(result.error);
    expect(result.lines.join("\n")).toContain("Back squat → Presse à cuisses");
  });

  it("une séance v2 réécrite à l'identique en blocs ne montre aucune fausse différence", () => {
    const plan = withWeek1([runningSession({ key: "w1-run", durationManual: true })]);
    const read = weekDetail(plan, [1])[0]!.seances[0]!;
    const result = applyProgramEdits(plan, [
      {
        op: "modifier_seance",
        cle: "w1-run",
        seance: {
          title: read.title,
          sessionType: read.sessionType,
          durationMinutes: read.durationMinutes,
          content: read.content,
        },
      },
    ]);
    if (!result.ok) throw new Error(result.error);
    expect(result.lines).toEqual(["Semaine 1 · Endurance rapide : inchangée"]);
  });

  it("une carte en attente avec une séance v2 enregistre des blocs", () => {
    const plan = withWeek1([toBlocksSession(runningSession({ key: "w1-run" }))]);
    const result = applyProgramEdits(plan, [
      { op: "modifier_seance", cle: "w1-run", seance: bodyOf(runningSession()) },
    ]);
    if (!result.ok) throw new Error(result.error);
    const saved = sessionOf(result.plan, "w1-run");
    expect(saved.content).toMatchObject({ format: "blocks" });
    expect(saved).not.toHaveProperty("objective");
  });

  it("la durée corrigée à la main est gardée", () => {
    const manual = toBlocksSession(
      runningSession({ key: "w1-run", durationManual: true, durationMinutes: 75 }),
    );
    const plan = withWeek1([manual]);
    const result = applyProgramEdits(plan, [
      {
        op: "modifier_seance",
        cle: "w1-run",
        seance: { ...bodyOf(manual), title: "Endurance du mardi" },
      },
    ]);
    if (!result.ok) throw new Error(result.error);
    expect(sessionOf(result.plan, "w1-run").durationMinutes).toBe(75);
  });

  it("ajouter_seance enregistre des blocs", () => {
    const plan = withWeek1([]);
    const result = applyProgramEdits(plan, [
      { op: "ajouter_seance", semaine: 1, seance: bodyOf(runningSession()) },
    ]);
    if (!result.ok) throw new Error(result.error);
    const added = result.plan.weeks[0]!.sessions[0]!;
    expect(added.content).toMatchObject({ format: "blocks" });
    expect(added).not.toHaveProperty("objective");
  });
});

describe("objectif et conseil sur la carte", () => {
  it("une carte v2 sans objectif garde celui de la séance ; une séance en blocs le porte elle-même", () => {
    const plan = withWeek1([runningSession({ key: "w1-run" })]);
    const withoutTexts = bodyOf(runningSession(), ["objective", "coachTip"]);
    const legacy = applyProgramEdits(plan, [
      { op: "modifier_seance", cle: "w1-run", seance: { ...withoutTexts, title: "Endurance" } },
    ]);
    if (!legacy.ok) throw new Error(legacy.error);
    expect(JSON.stringify(sessionOf(legacy.plan, "w1-run").content)).toContain(
      "Tenir l'allure 10 km",
    );
    expect(legacy.lines.join("\n")).not.toContain("objectif");

    const read = weekDetail(plan, [1])[0]!.seances[0]!;
    const blocks = read.content as SessionContentV3;
    const content = {
      ...blocks,
      items: blocks.items.filter((block) => block.id !== "objective"),
    };
    const removed = applyProgramEdits(plan, [
      {
        op: "modifier_seance",
        cle: "w1-run",
        seance: {
          title: read.title,
          sessionType: read.sessionType,
          durationMinutes: read.durationMinutes,
          content,
        },
      },
    ]);
    if (!removed.ok) throw new Error(removed.error);
    expect(removed.lines).toContain("Semaine 1 · Endurance rapide : objectif retiré");
  });
});
