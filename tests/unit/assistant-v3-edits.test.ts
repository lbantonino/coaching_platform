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

  // Relecture finale : sans durée corrigée à la main. La durée enregistrée d'une séance v2 n'est pas
  // l'estimation en blocs : une réécriture identique ne doit pas la recalculer.
  it.each([
    ["Endurance rapide", runningSession({ key: "w1-x" })],
    ["Full Body A", strengthSession(SQUAT, { key: "w1-x" })],
  ])(
    "une séance v2 réécrite à l'identique en blocs ne montre aucune fausse différence (%s)",
    (title, session) => {
      const plan = withWeek1([session]);
      const read = weekDetail(plan, [1])[0]!.seances[0]!;
      const result = applyProgramEdits(plan, [
        {
          op: "modifier_seance",
          cle: "w1-x",
          seance: {
            title: read.title,
            sessionType: read.sessionType,
            durationMinutes: read.durationMinutes,
            content: read.content,
          },
        },
      ]);
      if (!result.ok) throw new Error(result.error);
      expect(result.lines).toEqual([`Semaine 1 · ${title} : inchangée`]);
      expect(sessionOf(result.plan, "w1-x").durationMinutes).toBe(session.durationMinutes);
    },
  );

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

// Relecture finale de la tranche 7 : ce que Claude écrit entre dans l'éditeur en blocs tel que
// l'éditeur l'attend (un id par bloc ; objectif et conseil en blocs texte, jamais dans l'enveloppe).
describe("relecture finale : la séance écrite par Claude", () => {
  const text = (id: string, line: string) => ({ id, t: "text" as const, lines: [line] });
  const ids = (content: SessionContentV3) => {
    const out: string[] = [];
    const walk = (items: SessionContentV3["items"]) =>
      items.forEach((block) => {
        out.push(block.id);
        if (block.t === "group") walk(block.items);
      });
    walk(content.items);
    return out;
  };
  const added = (seance: SessionBody) => {
    const result = applyProgramEdits(withWeek1([]), [{ op: "ajouter_seance", semaine: 1, seance }]);
    if (!result.ok) throw new Error(result.error);
    return result.plan.weeks[0]!.sessions[0]!;
  };
  const blocks = (items: SessionContentV3["items"]): SessionBody => ({
    title: "Seuil",
    sessionType: "Fractionné",
    durationMinutes: 50,
    content: { format: "blocks", sport: "running", items },
  });

  it("deux blocs au même id reçoivent des id uniques ; le premier garde le sien", () => {
    const session = added(
      blocks([
        text("b1", "Premier"),
        { id: "g1", t: "group", format: "repeat", times: 2, items: [text("b1", "Dans le groupe")] },
        text("b1", "Dernier"),
      ]),
    );
    const content = session.content as SessionContentV3;
    const all = ids(content);
    expect(new Set(all).size).toBe(all.length);
    expect(content.items[0]!.id).toBe("b1");
  });

  it("un objectif et un conseil dans l'enveloppe d'une séance en blocs deviennent des blocs texte", () => {
    const session = added({
      ...blocks([text("b1", "6 × 1000 m")]),
      objective: "Tenir l'allure seuil",
      coachTip: "Bois entre les répétitions",
    });
    const content = session.content as SessionContentV3;
    expect(session).not.toHaveProperty("objective");
    expect(session).not.toHaveProperty("coachTip");
    expect(content.items[0]).toMatchObject({ id: "objective", t: "text" });
    expect(JSON.stringify(content.items[0])).toContain("Tenir l'allure seuil");
    expect(content.items.at(-1)).toMatchObject({ id: "tip", t: "text" });
    expect(JSON.stringify(content.items.at(-1))).toContain("Bois entre les répétitions");
  });

  it("une séance qui a déjà son bloc objectif ignore l'objectif de l'enveloppe", () => {
    const session = added({
      ...blocks([text("objective", "Objectif écrit en bloc"), text("b1", "6 × 1000 m")]),
      objective: "Objectif en double",
    });
    expect(JSON.stringify(session)).not.toContain("Objectif en double");
    expect(ids(session.content as SessionContentV3)).toEqual(["objective", "b1"]);
  });
});
