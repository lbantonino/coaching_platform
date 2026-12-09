import { describe, expect, it } from "vitest";

import {
  isBlocksContent,
  templateBody,
  templatePlan,
  templateSport,
} from "@/domain/training/blocks/session";
import { programPlanSchema } from "@/domain/training/program-plan";
import type { SessionBody } from "@/domain/training/session-v2";

// L'éditeur d'un modèle de séance (tranche 5) : le modèle s'ouvre comme un plan d'une semaine et d'une
// séance (clé « modele »), et s'enregistre en reprenant cette séance.
const blocks: SessionBody = {
  title: "Seuil 3 × 10 min",
  sessionType: "Seuil",
  durationMinutes: 50,
  content: {
    format: "blocks",
    sport: "running",
    items: [
      {
        id: "a1",
        t: "step",
        role: "warmup",
        measure: { type: "time", seconds: 600 },
      },
    ],
  },
} as SessionBody;

// Un modèle Coory encore en v2 (« Sortie longue » de la graine).
const v2: SessionBody = {
  title: "Sortie longue",
  sessionType: "Sortie longue",
  durationMinutes: 75,
  objective: "Construire l'endurance de fond",
  coachTip: "Reste en aisance respiratoire du début à la fin.",
  content: {
    discipline: "running",
    items: [
      {
        id: "s1",
        kind: "step",
        role: "run",
        label: "Sortie longue",
        target: { kind: "hr", zone: 2 },
        measure: { type: "time", seconds: 4500 },
      },
    ],
  },
} as SessionBody;

describe("templatePlan et templateBody", () => {
  it("un plan valide d'une semaine et d'une séance de clé « modele »", () => {
    const plan = templatePlan(blocks.title, blocks);
    expect(programPlanSchema.safeParse(plan).success).toBe(true);
    expect(plan.weeks).toHaveLength(1);
    expect(plan.weeks[0]?.sessions.map((session) => session.key)).toEqual(["modele"]);
    expect(plan.title).toBe("Seuil 3 × 10 min");
  });

  it("templateBody(templatePlan(t, b)) rend b, titre compris", () => {
    expect(templateBody(templatePlan(blocks.title, blocks))).toEqual(blocks);
  });

  it("le titre du modèle est celui de la séance", () => {
    const plan = templatePlan("Nouveau nom", blocks);
    expect(templateBody(plan).title).toBe("Nouveau nom");
  });

  it("un modèle v2 s'ouvre en blocs, sans rien perdre", () => {
    const plan = templatePlan(v2.title, v2);
    const session = plan.weeks[0]?.sessions[0];
    expect(session && isBlocksContent(session.content)).toBe(true);
    const body = templateBody(plan);
    expect(body.objective).toBeUndefined();
    expect(JSON.stringify(body.content)).toContain("Construire l'endurance de fond");
  });
});

// La colonne `discipline` d'un modèle de séance garde le sport (« Vélo », « Natation »…), pas la
// couleur « hybride » : sinon un modèle Vélo s'affiche « Hybride » et quitte « Autres sports ».
describe("templateSport", () => {
  it("rend le sport d'une séance en blocs", () => {
    const cycling = { ...blocks.content, sport: "cycling" } as SessionBody["content"];
    expect(templateSport(cycling)).toBe("cycling");
    expect(templateSport(blocks.content)).toBe("running");
  });

  it("rend la discipline d'une séance v2", () => {
    expect(templateSport(v2.content)).toBe("running");
  });
});
