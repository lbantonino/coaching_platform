import { describe, expect, it } from "vitest";

import {
  blockMenuEntries,
  blockTitle,
} from "@/app/(coach)/coach/o/[orgId]/programmes/_blocs/block-menu";
import type { Block } from "@/domain/training/blocks/schema";

// Le menu « ⋯ » d'un bloc : seulement ce qui a un sens pour ce bloc, à sa place.
const squat: Block = {
  id: "bsquat00001",
  t: "exercise",
  name: "Squat",
  loadMode: "kg",
  sets: [{ type: "normal", repsMin: 8 }],
};
const row: Block = { ...squat, id: "brow0000001", name: "Rowing", tempo: "3-1-1" } as Block;
const run: Block = {
  id: "brun0000001",
  t: "step",
  role: "work",
  measure: { type: "distance", meters: 400 },
};
const rest: Block = {
  id: "brest000001",
  t: "step",
  role: "recovery",
  measure: { type: "time", seconds: 60 },
};
const repeat: Block = {
  id: "brep0000001",
  t: "group",
  format: "repeat",
  times: 6,
  items: [run, rest],
};
const actions = (items: Block[], id: string) => blockMenuEntries(items, id).map((e) => e.action);

describe("blockMenuEntries", () => {
  it("un exercice suivi d'un exercice : superset, tempo, note, descendre, supprimer", () => {
    expect(actions([squat, row], squat.id)).toEqual([
      "duplicate",
      "repeat",
      "superset",
      "tempo",
      "note",
      "down",
      "remove",
    ]);
  });

  it("le dernier exercice, avec un tempo : ni superset, ni tempo, ni descendre", () => {
    expect(actions([squat, row], row.id)).toEqual(["duplicate", "repeat", "note", "up", "remove"]);
  });

  it("une répétition finie par une récup : sans la dernière récup, puis défaire", () => {
    const entries = blockMenuEntries([repeat], repeat.id);
    expect(entries.map((e) => e.label)).toEqual([
      "Dupliquer",
      "Répéter ce bloc",
      "Sans la dernière récup",
      "Défaire le bloc",
      "Supprimer",
    ]);
    expect(entries.at(-1)?.destructive).toBe(true);
    const skipped = { ...repeat, skipLastRest: true } as Block;
    expect(blockMenuEntries([skipped], repeat.id)[2]?.label).toBe("Garder la dernière récup");
  });

  it("une étape dans une répétition : sortir du bloc", () => {
    expect(actions([repeat], run.id)).toContain("unwrap");
    expect(actions([repeat], run.id)).toContain("down");
  });

  it("un texte libre : « Ranger en blocs » en premier", () => {
    const note: Block = { id: "bnote000001", t: "text", lines: ["6x1000 r2'"] };
    const entries = blockMenuEntries([note, run], note.id);
    expect(entries[0]).toMatchObject({
      action: "refix",
      label: "Ranger en blocs",
      description: "Coory lit le texte et en fait des blocs",
    });
    expect(entries.map((e) => e.action)).toEqual([
      "refix",
      "duplicate",
      "repeat",
      "down",
      "remove",
    ]);
    const empty: Block = { id: "bnote000002", t: "text", lines: [] };
    expect(blockMenuEntries([empty], empty.id)[0]?.action).toBe("duplicate");
  });

  it("un bloc inconnu : rien", () => {
    expect(blockMenuEntries([squat], "binconnu001")).toEqual([]);
  });
});

describe("blockTitle", () => {
  it("le nom du bloc", () => {
    expect(blockTitle(squat, "strength")).toBe("Squat");
    expect(blockTitle(repeat, "running")).toBe("Répéter × 6");
    expect(blockTitle(run, "running")).toBe("Course à pied");
    expect(blockTitle(rest, "running")).toBe("Récup");
  });
});
