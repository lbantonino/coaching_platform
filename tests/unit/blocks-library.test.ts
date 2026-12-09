import { describe, expect, it } from "vitest";

import {
  libraryAction,
  librarySections,
  type LibraryContext,
} from "@/domain/training/blocks/library";
import { blockSchema, type Exercise, type Group, type Step } from "@/domain/training/blocks/schema";

// La bibliothèque d'une séance (tranche 3, maquette libSections / libMake / filterLib).

const exercises = [
  {
    id: "6f1c2a52-0d1f-4c55-9c39-7e2f3a1b0c11",
    name: "Développé couché",
    meta: "Pectoraux · Barre",
    search: "developpe couche bench press",
  },
  {
    id: "6f1c2a52-0d1f-4c55-9c39-7e2f3a1b0c12",
    name: "Squat",
    meta: "Jambes · Barre",
    search: "squat back squat",
  },
  {
    id: "6f1c2a52-0d1f-4c55-9c39-7e2f3a1b0c13",
    name: "Rowing haltère",
    meta: "Dos · Haltères",
    search: "rowing haltere dumbbell row",
  },
];
const ctx = (
  sport: LibraryContext["sport"],
  extra: Partial<LibraryContext> = {},
): LibraryContext => ({
  sport,
  aims: { running: "pace", strength: "kg" },
  learned: [],
  exercises,
  ...extra,
});
const ids = (sections: ReturnType<typeof librarySections>["sections"]) => sections.map((s) => s.id);

describe("librarySections : l'ordre selon le sport", () => {
  it("course : étapes, exercices, formats, texte, stations, sports", () => {
    expect(ids(librarySections(ctx("running")).sections)).toEqual([
      "steps",
      "exercises",
      "formats",
      "free",
      "stations",
      "sports",
    ]);
  });

  it("musculation : exercices d'abord", () => {
    expect(ids(librarySections(ctx("strength")).sections)[0]).toBe("exercises");
  });

  it("Hyrox : stations d'abord ; vélo : étapes puis sports", () => {
    expect(ids(librarySections(ctx("hyrox")).sections)[0]).toBe("stations");
    expect(ids(librarySections(ctx("cycling")).sections).slice(0, 2)).toEqual(["steps", "sports"]);
  });
});

describe("librarySections : les éléments", () => {
  it("course : « Course à pied », 10 min · 5:45 /km", () => {
    const steps = librarySections(ctx("running")).sections.find((s) => s.id === "steps")!;
    expect(steps.items.find((item) => item.key === "step:work")).toEqual(
      expect.objectContaining({ label: "Course à pied", detail: "10 min · 5:45 /km" }),
    );
    expect(steps.items.map((item) => item.label)).toEqual([
      "Échauffement",
      "Course à pied",
      "Récup",
      "Retour au calme",
      "Répétition",
    ]);
  });

  it("vélo : « Vélo », 10 min · Z2", () => {
    const steps = librarySections(ctx("cycling")).sections.find((s) => s.id === "steps")!;
    expect(steps.items.find((item) => item.key === "step:work")).toEqual(
      expect.objectContaining({ label: "Vélo", detail: "10 min · Z2" }),
    );
  });

  it("un sport appris est dans « Autres sports »", () => {
    const sports = librarySections(
      ctx("running", { learned: [{ key: "padel", kind: "sport", name: "Padel" }] }),
    ).sections.find((s) => s.id === "sports")!;
    expect(sports.items.map((item) => item.label)).toContain("Padel");
  });

  it("un exercice appris est dans « Exercices »", () => {
    const list = librarySections(
      ctx("strength", {
        learned: [{ key: "planche lestee", kind: "exercise", name: "Planche lestée" }],
      }),
    ).sections.find((s) => s.id === "exercises")!;
    expect(list.items.map((item) => item.label)).toContain("Planche lestée");
  });
});

describe("librarySections : la recherche", () => {
  it("sans accents : « developpe » trouve « Développé couché »", () => {
    const { sections, create } = librarySections(ctx("strength"), "developpe");
    const found = sections.flatMap((s) => s.items.map((item) => item.label));
    expect(found).toContain("Développé couché");
    expect(found).not.toContain("Squat");
    expect(create).toBe("Developpe");
  });

  it("un nom exact ne propose pas de créer", () => {
    expect(librarySections(ctx("strength"), "squat").create).toBeNull();
  });

  it("« Créer l'exercice « Planche lestée » »", () => {
    const { sections, create } = librarySections(ctx("strength"), "planche lestée");
    expect(sections).toEqual([]);
    expect(create).toBe("Planche lestée");
  });
});

describe("libraryAction : ce que fait un toucher", () => {
  const base = {
    sport: "running" as const,
    aims: { running: "pace" as const, strength: "kg" as const },
  };

  it("une étape devient un bloc valide", () => {
    for (const key of [
      "step:warmup",
      "step:work",
      "step:recovery",
      "step:cooldown",
      "step:repeat",
    ]) {
      const action = libraryAction(key, base);
      expect(action.kind).toBe("blocks");
      if (action.kind === "blocks") {
        for (const block of action.blocks) expect(blockSchema.safeParse(block).success).toBe(true);
      }
    }
  });

  it("le retour au calme est une étape « cooldown »", () => {
    const action = libraryAction("step:cooldown", base);
    expect(action.kind === "blocks" && (action.blocks[0] as Step).role).toBe("cooldown");
  });

  it("un exercice de la base : 3 séries de 10, repos 90 s ; dans un superset : 1 série", () => {
    const key = `exid:${exercises[1]!.id}:Squat`;
    const alone = libraryAction(key, base);
    const inside = libraryAction(key, { ...base, inGroup: "superset" });
    expect(alone.kind === "blocks" && (alone.blocks[0] as Exercise).sets).toHaveLength(3);
    expect(alone.kind === "blocks" && (alone.blocks[0] as Exercise).exerciseId).toBe(
      exercises[1]!.id,
    );
    expect(inside.kind === "blocks" && (inside.blocks[0] as Exercise).sets).toHaveLength(1);
    expect(inside.kind === "blocks" && (inside.blocks[0] as Exercise).restSec).toBeUndefined();
  });

  it("un format ouvre le choix des exercices ; le texte libre ouvre sa fiche", () => {
    expect(libraryAction("format:superset", base)).toEqual({ kind: "pick", insert: "superset" });
    expect(libraryAction("text", base)).toEqual({ kind: "text" });
  });

  it("une station et un sport appris", () => {
    const station = libraryAction("st:wall_balls", base);
    expect(station.kind === "blocks" && (station.blocks[0] as Step).station).toBe("wall_balls");
    const padel = libraryAction("sp:other:Padel", base);
    expect(padel.kind === "blocks" && (padel.blocks[0] as Step).name).toBe("Padel");
  });

  it("répétition dans une séance de vélo : 4 × 5 min Z4, récup 3 min", () => {
    const action = libraryAction("step:repeat", { ...base, sport: "cycling" });
    const group = action.kind === "blocks" ? (action.blocks[0] as Group) : null;
    expect(group?.times).toBe(4);
  });
});
