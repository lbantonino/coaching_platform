import { describe, expect, it, vi } from "vitest";

import { customDraftFrom } from "@/features/assistant/program";
import type { ProgramDraft } from "@/domain/training/program-plan";

vi.mock("server-only", () => ({}));
// Les outils d'écriture importent le client Supabase du serveur : aucune requête ici.
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

// Tranche 7 du programme en blocs : l'Assistant IA écrit ses séances en blocs (v3). Claude voit le
// schéma v3 complet ; une carte préparée avant (séance v2) reste valable et enregistre des blocs.
const SARAH = "db000000-0000-4000-8000-000000000001";

const collectRefs = (value: unknown, out: string[] = []): string[] => {
  if (Array.isArray(value)) value.forEach((item) => collectRefs(item, out));
  else if (value && typeof value === "object") {
    for (const [key, inner] of Object.entries(value)) {
      if (key === "$ref" && typeof inner === "string") out.push(inner);
      else collectRefs(inner, out);
    }
  }
  return out;
};

const creerProgramme = async () => {
  const { WRITE_TOOLS } = await import("@/features/assistant/tools/write");
  const tool = WRITE_TOOLS.find((item) => item.name === "creer_programme");
  if (!tool) throw new Error("creer_programme absent");
  return tool.input_schema as Record<string, unknown> & {
    properties: { seances: { items: Record<string, unknown> } };
  };
};

describe("creer_programme : le schéma montré à Claude", () => {
  it("chaque $ref se résout dans le schéma de l'outil", async () => {
    const schema = await creerProgramme();
    const refs = collectRefs(schema);
    expect(refs.length).toBeGreaterThan(0);
    const defs = (schema.$defs ?? {}) as Record<string, unknown>;
    for (const ref of refs) {
      expect(ref.startsWith("#/$defs/")).toBe(true);
      expect(defs[ref.slice("#/$defs/".length)]).toBeDefined();
    }
  });

  it("la séance montrée à Claude est en blocs", async () => {
    const schema = await creerProgramme();
    const session = JSON.stringify(schema.properties.seances.items);
    expect(session).toContain('"blocks"');
    expect(session).not.toContain('"objective"');
    expect(session).not.toContain('"coachTip"');
  });
});

const created: ProgramDraft = {
  schemaVersion: 2,
  title: "Reprise",
  discipline: "running",
  aimDefaults: { running: "pace", strength: "kg" },
  sessionsPerWeek: 1,
  phases: [],
  weeks: [{ index: 1, light: false, scheduling: "ordered", sessions: [] }],
  startDate: "2026-12-14",
};
const params = (seance: Record<string, unknown>) => ({
  athlete: { athleteId: SARAH },
  title: "Reprise",
  discipline: "running",
  startDate: "2026-12-14",
  weeksCount: 1,
  sessionsPerWeek: 1,
  scheduling: "ordered",
  start: { kind: "blank" },
  seances: [{ ref: "A", ...seance }],
  semaines: [{ index: 1, seances: ["A"] }],
});

describe("customDraftFrom : toujours des blocs dans le brouillon", () => {
  it("une séance v2 écrite par une carte en attente devient des blocs", () => {
    const built = customDraftFrom(
      created,
      params({
        title: "Footing",
        sessionType: "Endurance",
        durationMinutes: 40,
        objective: "Relancer",
        content: {
          discipline: "running",
          items: [{ id: "t1", kind: "text", title: "Footing", lines: ["40 min en endurance"] }],
        },
      }),
    );
    if (!built.ok) throw new Error(built.error);
    const session = built.draft.weeks[0]!.sessions[0]!;
    expect(session.content).toMatchObject({ format: "blocks" });
    expect(session).not.toHaveProperty("objective");
    const first = (session.content as { items: { t: string; lines?: string[] }[] }).items[0];
    expect(first).toMatchObject({ t: "text" });
    expect(JSON.stringify(first)).toContain("Objectif");
  });

  it("une séance en blocs passe telle quelle", () => {
    const content = {
      format: "blocks",
      sport: "running",
      items: [{ id: "b1", t: "text", title: "Footing", lines: ["40 min en endurance"] }],
    };
    const built = customDraftFrom(
      created,
      params({ title: "Footing", sessionType: "Endurance", durationMinutes: 40, content }),
    );
    if (!built.ok) throw new Error(built.error);
    expect(built.draft.weeks[0]!.sessions[0]!.content).toEqual(content);
  });
});

describe("consigne de l'assistant", () => {
  it("les séances s'écrivent en blocs", async () => {
    const { systemPrompt } = await import("@/features/assistant/rules");
    expect(systemPrompt("Gianluca", "2026-12-09")).toContain("en blocs (format « blocks »");
  });

  it("chaque bloc a un id unique dans sa séance (relecture finale)", async () => {
    const { systemPrompt } = await import("@/features/assistant/rules");
    expect(systemPrompt("Gianluca", "2026-12-09")).toContain("chaque bloc a un id unique");
  });
});
