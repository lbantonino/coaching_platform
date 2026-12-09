import { describe, expect, it } from "vitest";

import { blockLines } from "@/domain/training/blocks/cards";
import { estimateBlocks } from "@/domain/training/blocks/estimate";
import { blocksOfSession } from "@/domain/training/blocks/from-v2";
import type { SessionContentV3 } from "@/domain/training/blocks/schema";
import {
  isBlocksContent,
  sessionDiscipline,
  sessionFromTemplate,
  templateBlocks,
  toBlocksSession,
} from "@/domain/training/blocks/session";
import { withEstimatedDuration } from "@/domain/training/session-duration";
import { applyProgramEdits } from "@/features/assistant/program-edit";
import type { SessionDraft } from "@/domain/training/session-v2";

import { draft, runningSession, strengthSession } from "./fixtures/program-v2";

const COACH_SESSION = "5b0c7d1e-2f3a-4b5c-8d6e-7f8091a2b3c4";
const EXERCISE = "8a5f1c3e-3a4b-5c6d-8e9f-0a1b2c3d4e5f";

const cycling: SessionContentV3 = {
  format: "blocks",
  sport: "cycling",
  items: [
    {
      id: "v1",
      t: "step",
      role: "work",
      name: "Vélo",
      measure: { type: "time", seconds: 1800 },
      target: { type: "hr", zone: 2 },
    },
  ],
};
const running: SessionContentV3 = {
  format: "blocks",
  sport: "running",
  items: [
    {
      id: "w",
      t: "step",
      role: "warmup",
      measure: { type: "time", seconds: 1200 },
      target: { type: "pace", fromSecPerKm: 360, toSecPerKm: 360 },
    },
    {
      id: "rep",
      t: "group",
      format: "repeat",
      times: 4,
      items: [
        {
          id: "run",
          t: "step",
          role: "work",
          measure: { type: "distance", meters: 1000 },
          target: { type: "pace", fromSecPerKm: 250, toSecPerKm: 250 },
        },
        { id: "rec", t: "step", role: "recovery", measure: { type: "time", seconds: 120 } },
      ],
    },
  ],
};
const v3Session = (content: SessionContentV3, extra: Partial<SessionDraft> = {}) =>
  ({
    ...runningSession({ key: "v3" }),
    objective: undefined,
    coachTip: undefined,
    content,
    ...extra,
  }) as SessionDraft;

describe("séance en blocs dans le brouillon", () => {
  it("isBlocksContent et sessionDiscipline", () => {
    expect(isBlocksContent(cycling)).toBe(true);
    expect(isBlocksContent(strengthSession(EXERCISE).content)).toBe(false);
    expect(sessionDiscipline(strengthSession(EXERCISE).content)).toBe("strength");
    expect(sessionDiscipline(cycling)).toBe("hybrid");
    expect(sessionDiscipline(running)).toBe("running");
  });

  it("toBlocksSession garde tout", () => {
    const v2 = runningSession({
      key: "s1-1",
      fixedDay: "tue",
      withCoach: { coachSessionId: COACH_SESSION, date: "2026-12-01" },
      durationManual: true,
      durationMinutes: 52,
    });
    const out = toBlocksSession(v2);
    expect(out.objective).toBeUndefined();
    expect(out.coachTip).toBeUndefined();
    expect(isBlocksContent(out.content)).toBe(true);
    const items = isBlocksContent(out.content) ? out.content.items : [];
    expect(items[0]).toMatchObject({ t: "text", id: "objective" });
    expect(items.at(-1)).toMatchObject({ t: "text", id: "tip" });
    expect(out).toMatchObject({
      key: "s1-1",
      fixedDay: "tue",
      withCoach: v2.withCoach,
      durationManual: true,
      durationMinutes: 52,
      title: v2.title,
      sessionType: v2.sessionType,
    });
    expect(blockLines(out.content as SessionContentV3)).toEqual(blockLines(blocksOfSession(v2)));
  });

  it("toBlocksSession rend une v3 telle quelle", () => {
    const session = v3Session(cycling);
    expect(toBlocksSession(session)).toBe(session);
  });

  it("durée estimée d'une séance en blocs", () => {
    const session = v3Session(running, { durationManual: undefined, durationMinutes: 5 });
    expect(withEstimatedDuration(session).durationMinutes).toBe(
      Math.round(estimateBlocks(running).seconds / 60),
    );
    const manual = v3Session(running, { durationManual: true, durationMinutes: 70 });
    expect(withEstimatedDuration(manual).durationMinutes).toBe(70);
  });
});

describe("l'assistant et une séance en blocs (tranche 2)", () => {
  const inBlocks = toBlocksSession(runningSession({ key: "w1-run" }));
  const base = draft();
  const plan = {
    ...base,
    weeks: base.weeks.map((week, i) =>
      i === 0 ? { ...week, sessions: [inBlocks, ...week.sessions.slice(1)] } : week,
    ),
  };

  // Tranche 7 : l'assistant écrit les blocs ; une séance v2 d'une carte en attente entre en blocs.
  it("modifier une séance en blocs est accepté, et la séance reste en blocs", () => {
    const bodyOfRun: Omit<SessionDraft, "key"> = { ...runningSession() };
    delete (bodyOfRun as Partial<SessionDraft>).key;
    const result = applyProgramEdits(plan, [
      {
        op: "modifier_seance",
        cle: "w1-run",
        seance: { ...bodyOfRun, title: "Autre titre" },
      },
    ]);
    if (!result.ok) throw new Error(result.error);
    const saved = result.plan.weeks[0]!.sessions[0]!;
    expect(saved.title).toBe("Autre titre");
    expect(isBlocksContent(saved.content)).toBe(true);
  });

  it("la carte décrit des blocs ligne par ligne (séance v2 réécrite en blocs)", () => {
    const { key: _key, ...body } = inBlocks;
    const result = applyProgramEdits(plan, [
      { op: "modifier_seance", cle: "w2-run", seance: { ...body, title: "Endurance" } },
    ]);
    if (!result.ok) throw new Error(result.error);
    // Tranche 7 : avant (v2) et après (blocs) se lisent en blocs : seul le titre change.
    expect(result.lines).toEqual([
      "Semaine 2 · Endurance rapide : titre « Endurance rapide » → « Endurance »",
    ]);
  });
});

describe("templateBlocks : un modèle de séance copié dans une séance (tranche 3)", () => {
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
  const shape = (content: SessionContentV3) =>
    JSON.parse(JSON.stringify(content, (key, value) => (key === "id" ? undefined : value)));

  it("un modèle v2 devient des blocs, avec de nouveaux identifiants à chaque copie", () => {
    const body = runningSession() as SessionDraft;
    const first = templateBlocks(body);
    const second = templateBlocks(body);
    expect(first.format).toBe("blocks");
    expect(shape(first)).toEqual(shape(blocksOfSession(body)));
    const a = ids(first);
    const b = ids(second);
    expect(a.length).toBeGreaterThan(0);
    expect(new Set(a).size).toBe(a.length);
    expect(a.some((id) => b.includes(id))).toBe(false);
  });

  it("un modèle déjà en blocs garde son contenu, avec de nouveaux identifiants", () => {
    const body = { ...(runningSession() as SessionDraft), content: cycling };
    const copy = templateBlocks(body);
    expect(shape(copy)).toEqual(shape(cycling));
    expect(ids(copy)).not.toContain("v1");
  });

  // Relecture finale de la tranche 3 : un modèle de course ajouté à une séance de musculation (ou
  // Hyrox, ou vélo) reste de la course ; sans cela, ses étapes prenaient le sport de la séance
  // (« Musculation 12 km à 5:30 /km »).
  it("ajouté à une séance d'un autre sport, ses étapes gardent leur sport", () => {
    const body = runningSession() as SessionDraft;
    for (const sport of ["strength", "hyrox", "cycling"] as const) {
      const copy = templateBlocks(body, { sport });
      const steps: { sport?: string }[] = [];
      const walk = (items: SessionContentV3["items"]) =>
        items.forEach((block) => {
          if (block.t === "step") steps.push(block);
          if (block.t === "group") walk(block.items);
        });
      walk(copy.items);
      expect(steps.length).toBeGreaterThan(0);
      expect(steps.every((step) => step.sport === "running")).toBe(true);
      const lines = blockLines({ ...copy, sport }).map((line) => JSON.stringify(line));
      expect(lines.join(" ")).not.toMatch(/Musculation|Hyrox|Vélo/);
    }
  });

  it("ajouté à une séance du même sport, rien ne change", () => {
    const body = runningSession() as SessionDraft;
    expect(shape(templateBlocks(body, { sport: "running" }))).toEqual(shape(templateBlocks(body)));
  });

  it("un modèle d'un sport écrit à la main garde son nom", () => {
    const padel: SessionContentV3 = {
      format: "blocks",
      sport: "other",
      sportName: "Padel",
      items: [{ id: "p1", t: "step", role: "work", measure: { type: "time", seconds: 3600 } }],
    };
    const body = { ...(runningSession() as SessionDraft), content: padel };
    const copy = templateBlocks(body, { sport: "running" });
    expect(copy.items[0]).toMatchObject({ t: "step", sport: "other", name: "Padel" });
  });
});

// Relecture finale de la tranche 7 : appliquer un modèle v2 avec objectif à une séance vide posait
// l'objectif à la fois en bloc texte et dans l'enveloppe ; le PDF l'imprimait deux fois.
describe("sessionFromTemplate : une séance vide prend un modèle", () => {
  it("l'objectif et le conseil d'un modèle v2 n'apparaissent qu'une fois", () => {
    const template = {
      id: "7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f",
      version: 2,
      body: runningSession({ coachTip: "Respire par le nez" }) as SessionDraft,
    };
    const empty = {
      ...toBlocksSession(runningSession() as SessionDraft),
      content: { format: "blocks", sport: "running", items: [] },
    } as SessionDraft;
    const applied = sessionFromTemplate(empty, template, "Endurance rapide");
    const printed = JSON.stringify(blocksOfSession(applied));
    const count = (needle: string) => printed.split(needle).length - 1;
    expect(count("Tenir l'allure 10 km")).toBe(1);
    expect(count("Respire par le nez")).toBe(1);
    expect(applied.sourceTemplate).toEqual({ id: template.id, version: 2 });
    expect(applied.title).toBe("Endurance rapide");
  });
});
