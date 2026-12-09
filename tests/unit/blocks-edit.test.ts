import { describe, expect, it } from "vitest";

import {
  duplicateBlock,
  findBlock,
  insertBlocks,
  locate,
  moveBlock,
  moveDown,
  moveUp,
  newBlockId,
  removeBlock,
  replaceBlock,
  supersetWithNext,
  toggleSkipLastRest,
  ungroup,
  unwrap,
  updateBlock,
  wrapInRepeat,
} from "@/domain/training/blocks/edit";
import type { Block, Exercise, Group, Step } from "@/domain/training/blocks/schema";
import { itemIdSchema } from "@/domain/training/session-ids";

// Chaque test reçoit une séance gelée : une opération qui la modifierait échouerait.
function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

const step = (id: string, role: Step["role"], seconds: number): Step => ({
  id,
  t: "step",
  role,
  measure: { type: "time", seconds },
});
const repeat = (id: string, items: Block[], times = 6): Group => ({
  id,
  t: "group",
  format: "repeat",
  times,
  items,
});
const run: Step = {
  id: "run",
  t: "step",
  role: "work",
  measure: { type: "distance", meters: 1000 },
};

// Échauffement, Répéter × 6 [1000 m, Récup 2 min], retour au calme.
const session = (): Block[] =>
  deepFreeze([
    step("warm", "warmup", 900),
    repeat("rep", [run, step("rec", "recovery", 120)]),
    step("cool", "cooldown", 600),
  ]);
const ids = (items: Block[]) => items.map((block) => block.id);
const group = (items: Block[], id: string) => findBlock(items, id) as Group;

const squat: Exercise = {
  id: "squat",
  t: "exercise",
  name: "Squat",
  loadMode: "kg",
  sets: [
    { type: "warmup", repsMin: 10, kg: 40 },
    { type: "normal", repsMin: 8, kg: 80 },
    { type: "normal", repsMin: 8, kg: 80 },
    { type: "normal", repsMin: 8, kg: 80 },
    { type: "normal", repsMin: 8, kg: 80 },
  ],
  restSec: 120,
};
const fentes: Exercise = {
  id: "fentes",
  t: "exercise",
  name: "Fentes",
  loadMode: "kg",
  sets: [
    { type: "normal", repsMin: 10, kg: 20 },
    { type: "normal", repsMin: 10, kg: 20 },
    { type: "normal", repsMin: 10, kg: 20 },
  ],
  restSec: 90,
};

describe("repérer un bloc", () => {
  it("un nouvel identifiant est valide et unique", () => {
    const a = newBlockId();
    expect(a).toMatch(/^b[0-9a-z]{10}$/);
    expect(itemIdSchema.safeParse(a).success).toBe(true);
    expect(new Set(Array.from({ length: 200 }, newBlockId)).size).toBe(200);
  });

  it("locate donne la liste, la place, le groupe et la profondeur", () => {
    const items = session();
    const found = locate(items, "rec");
    expect(found).toMatchObject({ index: 1, depth: 1, parent: { id: "rep" } });
    expect(locate(items, "cool")).toMatchObject({ index: 2, depth: 0, parent: null });
    expect(locate(items, "absent")).toBeNull();
    expect(findBlock(items, "run")).toBe(run);
  });

  it("modifier un bloc au fond d'un groupe ne touche pas l'entrée", () => {
    const items = session();
    const next = updateBlock(items, "rec", (block) => ({ ...block, note: "Trot" }) as Block);
    expect(findBlock(next, "rec")).toMatchObject({ note: "Trot" });
    expect(findBlock(items, "rec")).not.toHaveProperty("note");
    expect(next[0]).toBe(items[0]);
  });
});

describe("ajouter et dupliquer", () => {
  it("dupliquer met la copie juste après, avec de nouveaux ids", () => {
    const items = session();
    const result = duplicateBlock(items, "rep");
    expect(result.changed).toBe(true);
    expect(result.items).toHaveLength(4);
    const copy = result.items[2] as Group;
    expect(copy).toMatchObject({ t: "group", format: "repeat", times: 6 });
    expect(copy.id).not.toBe("rep");
    expect(copy.items.map((block) => block.id)).not.toContain("run");
    expect(copy.items.map((block) => (block as Step).measure)).toEqual(
      group(items, "rep").items.map((block) => (block as Step).measure),
    );
    expect(result.focusId).toBe(copy.id);
  });

  it("insérer dans une répétition, à la place demandée", () => {
    const items = session();
    const extra = step("extra", "rest", 60);
    const result = insertBlocks(items, "rep", 1, [extra]);
    expect(ids(group(result.items, "rep").items)).toEqual(["run", "extra", "rec"]);
    expect(result.focusId).toBe("extra");
  });

  it("insérer dans un bloc qui n'est pas un groupe : rien ne change", () => {
    const items = session();
    expect(insertBlocks(items, "warm", 0, [step("x", "work", 60)])).toMatchObject({
      changed: false,
      items,
    });
  });
});

describe("déplacer", () => {
  it("déplacer dans la répétition, à la fin", () => {
    const result = moveBlock(session(), "cool", "rep", 2);
    expect(findBlock(result.items, "rep")).toMatchObject({
      items: [{ id: "run" }, { id: "rec" }, { id: "cool" }],
    });
    expect(ids(result.items)).toEqual(["warm", "rep"]);
  });

  it("même liste : index compté avant le retrait", () => {
    expect(ids(moveBlock(session(), "warm", null, 2).items)).toEqual(["rep", "warm", "cool"]);
    expect(ids(moveBlock(session(), "cool", null, 0).items)).toEqual(["cool", "warm", "rep"]);
  });

  it("à la même place : rien ne change", () => {
    const items = session();
    expect(moveBlock(items, "warm", null, 0)).toMatchObject({ changed: false, items });
    expect(moveBlock(items, "warm", null, 1)).toMatchObject({ changed: false, items });
  });

  it("sortir le dernier bloc d'une répétition supprime la répétition vide", () => {
    const items = deepFreeze([step("warm", "warmup", 900), repeat("rep", [run])]);
    expect(ids(moveBlock(items, "run", null, 0).items)).toEqual(["run", "warm"]);
  });

  it("un groupe ne va pas dans lui-même ni dans un de ses descendants", () => {
    const items = deepFreeze([repeat("rep", [repeat("inner", [run])])]);
    expect(moveBlock(items, "rep", "rep", 0).changed).toBe(false);
    expect(moveBlock(items, "rep", "inner", 0).changed).toBe(false);
  });
});

describe("supprimer", () => {
  it("supprimer le dernier bloc d'une répétition supprime la répétition", () => {
    const items = deepFreeze([
      step("warm", "warmup", 900),
      repeat("rep", [repeat("inner", [run])]),
    ]);
    const result = removeBlock(items, "run");
    expect(ids(result.items)).toEqual(["warm"]);
    expect(result.changed).toBe(true);
  });

  it("supprimer un bloc parmi d'autres garde le groupe", () => {
    const result = removeBlock(session(), "rec");
    expect(ids(group(result.items, "rep").items)).toEqual(["run"]);
  });
});

describe("ranger un texte en blocs", () => {
  const note: Block = { id: "note", t: "text", lines: ["6x1000 r2'"] };

  it("les blocs prennent la place du texte, au même endroit", () => {
    const items = deepFreeze([step("warm", "warmup", 900), note, step("cool", "cooldown", 600)]);
    const result = replaceBlock(items, "note", [run, step("rec", "recovery", 120)]);
    expect(result.changed).toBe(true);
    expect(ids(result.items)).toEqual(["warm", "run", "rec", "cool"]);
    expect(result.focusId).toBe("run");
  });

  it("dans un groupe, le remplacement reste dans le groupe", () => {
    const items = deepFreeze([repeat("rep", [note])]);
    const result = replaceBlock(items, "note", [run]);
    expect(ids(group(result.items, "rep").items)).toEqual(["run"]);
  });

  it("un bloc introuvable ou rien à mettre : rien ne change", () => {
    const items = deepFreeze([note]);
    expect(replaceBlock(items, "absent", [run]).changed).toBe(false);
    expect(replaceBlock(items, "note", []).changed).toBe(false);
  });
});

describe("grouper", () => {
  it("superset avec le suivant", () => {
    const result = supersetWithNext(deepFreeze([squat, fentes]), "squat");
    expect(result.items).toHaveLength(1);
    const superset = result.items[0] as Group;
    expect(superset).toMatchObject({ t: "group", format: "superset", times: 4, restSec: 120 });
    const [first, second] = superset.items as Exercise[];
    expect([first?.sets.length, second?.sets.length]).toEqual([1, 1]);
    expect(first?.sets[0]).toEqual({ type: "normal", repsMin: 8, kg: 80 });
    expect(first).not.toHaveProperty("restSec");
    expect(second).not.toHaveProperty("restSec");
    expect(result.focusId).toBe(superset.id);
  });

  it("sans série normale, le superset fait 3 tours", () => {
    const warmupOnly: Exercise = { ...squat, sets: [{ type: "warmup", repsMin: 10, kg: 40 }] };
    const superset = supersetWithNext(deepFreeze([warmupOnly, fentes]), "squat").items[0];
    expect(superset).toMatchObject({ times: 3 });
  });

  it("suivi d'un superset : l'exercice y entre en tête", () => {
    const existing: Group = { id: "ss", t: "group", format: "superset", times: 3, items: [fentes] };
    const result = supersetWithNext(deepFreeze([squat, existing]), "squat");
    expect(ids(result.items)).toEqual(["ss"]);
    expect(ids(group(result.items, "ss").items)).toEqual(["squat", "fentes"]);
  });

  it("un exercice suivi d'une étape : rien ne change", () => {
    const items = deepFreeze([squat, step("rest", "rest", 60)]);
    expect(supersetWithNext(items, "squat")).toMatchObject({ changed: false, items });
  });

  it("mettre dans une répétition : 2 fois par défaut", () => {
    const result = wrapInRepeat(session(), "warm");
    const wrapper = result.items[0] as Group;
    expect(wrapper).toMatchObject({ t: "group", format: "repeat", times: 2 });
    expect(ids(wrapper.items)).toEqual(["warm"]);
    expect(result.focusId).toBe(wrapper.id);
  });
});

describe("plafonds", () => {
  const threeLevels = () =>
    deepFreeze([repeat("l1", [repeat("l2", [repeat("innermost-group", [run])])])]);

  it("4e niveau refusé", () => {
    const result = wrapInRepeat(threeLevels(), "innermost-group");
    expect(result).toMatchObject({
      changed: false,
      error: "Au plus 3 niveaux de blocs imbriqués.",
    });
    expect(
      insertBlocks(threeLevels(), "innermost-group", 0, [repeat("x", [step("y", "work", 60)])]),
    ).toMatchObject({ changed: false, error: "Au plus 3 niveaux de blocs imbriqués." });
  });

  it("au plus 40 blocs au premier niveau", () => {
    const forty = deepFreeze(Array.from({ length: 40 }, (_, i) => step(`s${i}`, "work", 60)));
    expect(insertBlocks(forty, null, 40, [step("x", "work", 60)])).toMatchObject({
      changed: false,
      error: "Au plus 40 blocs au premier niveau.",
    });
    expect(duplicateBlock(forty, "s0").error).toBe("Au plus 40 blocs au premier niveau.");
  });

  it("au plus 150 blocs dans une séance", () => {
    const full = deepFreeze(
      Array.from({ length: 5 }, (_, g) =>
        repeat(
          `g${g}`,
          Array.from({ length: 29 }, (_, i) => step(`g${g}s${i}`, "work", 60)),
        ),
      ),
    );
    expect(insertBlocks(full, "g0", 0, [step("x", "work", 60)])).toMatchObject({
      changed: false,
      error: "Au plus 150 blocs dans une séance.",
    });
  });
});

describe("le menu d'un bloc", () => {
  it("monter et descendre dans sa liste, sans sortir aux bords", () => {
    expect(ids(moveUp(session(), "cool").items)).toEqual(["warm", "cool", "rep"]);
    expect(ids(moveDown(session(), "warm").items)).toEqual(["rep", "warm", "cool"]);
    expect(moveUp(session(), "warm").changed).toBe(false);
    expect(moveDown(session(), "cool").changed).toBe(false);
  });

  it("sortir du bloc : juste après son groupe", () => {
    const result = unwrap(session(), "rec");
    expect(ids(result.items)).toEqual(["warm", "rep", "rec", "cool"]);
    expect(unwrap(session(), "warm").changed).toBe(false);
  });

  it("défaire un groupe garde son contenu à sa place", () => {
    expect(ids(ungroup(session(), "rep").items)).toEqual(["warm", "run", "rec", "cool"]);
    expect(ungroup(session(), "warm").changed).toBe(false);
  });

  it("sans la dernière récup, puis avec", () => {
    const without = toggleSkipLastRest(session(), "rep");
    expect(findBlock(without.items, "rep")).toMatchObject({ skipLastRest: true });
    const back = toggleSkipLastRest(without.items, "rep");
    expect(findBlock(back.items, "rep")).not.toHaveProperty("skipLastRest");
  });
});
