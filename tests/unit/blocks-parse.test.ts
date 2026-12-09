import { describe, expect, it } from "vitest";

import { parseLine, parseText, wordKey, type ParseContext } from "@/domain/training/blocks/parse";
import {
  blockSchema,
  type Block,
  type Exercise,
  type Group,
  type Step,
} from "@/domain/training/blocks/schema";

// La barre d'écriture (tranche 3) : les phrases de la maquette v18 (core.js, ui.js parseText)
// deviennent des blocs v3 valides. Ce qui n'est pas compris reste en texte, tel quel.

const running: ParseContext = { sport: "running" };
const strength: ParseContext = { sport: "strength" };
const hyrox: ParseContext = { sport: "hyrox" };
const cycling: ParseContext = { sport: "cycling" };

const one = (text: string, ctx: ParseContext = running) => {
  const result = parseLine(text, ctx);
  for (const block of result.items) expect(blockSchema.safeParse(block).success).toBe(true);
  return result;
};
const group = (block: Block | undefined) => {
  expect(block?.t).toBe("group");
  return block as Group;
};
const step = (block: Block | undefined) => {
  expect(block?.t).toBe("step");
  return block as Step;
};
const exercise = (block: Block | undefined) => {
  expect(block?.t).toBe("exercise");
  return block as Exercise;
};

describe("parseLine : la course", () => {
  it("« 6x1000 r2' @4:10 » : répéter × 6, 1000 m à 4:10 /km, récup 2 min", () => {
    const [repeat] = one("6x1000 r2' @4:10").items;
    const g = group(repeat);
    expect(g.format).toBe("repeat");
    expect(g.times).toBe(6);
    const [run, rest] = g.items;
    expect(step(run).measure).toEqual({ type: "distance", meters: 1000 });
    expect(step(run).target).toEqual({ type: "pace", fromSecPerKm: 250, toSecPerKm: 250 });
    expect(step(run).sport).toBeUndefined();
    expect(step(rest).role).toBe("recovery");
    expect(step(rest).measure).toEqual({ type: "time", seconds: 120 });
  });

  it("« 3x(4x400 r200) R3' » : un bloc dans un bloc", () => {
    const g = group(one("3x(4x400 r200) R3'").items[0]);
    expect(g.times).toBe(3);
    const inner = group(g.items[0]);
    expect(inner.times).toBe(4);
    expect(step(inner.items[0]).measure).toEqual({ type: "distance", meters: 400 });
    expect(step(inner.items[1]).measure).toEqual({ type: "distance", meters: 200 });
    expect(step(g.items[1]).measure).toEqual({ type: "time", seconds: 180 });
  });

  it("« 10x30/30 » : 30 s vite puis 30 s de récup, 10 fois", () => {
    const g = group(one("10x30/30").items[0]);
    expect(g.times).toBe(10);
    expect(step(g.items[0]).measure).toEqual({ type: "time", seconds: 30 });
    expect(step(g.items[0]).target).toEqual({ type: "named", name: "vite" });
    expect(step(g.items[1]).role).toBe("recovery");
  });

  it("« footing 45' à 6:00 + 5 lignes droites » : deux étapes", () => {
    const [footing, lines] = one("footing 45' à 6:00 + 5 lignes droites").items;
    expect(step(footing).name).toBe("Footing");
    expect(step(footing).measure).toEqual({ type: "time", seconds: 2700 });
    expect(step(footing).target).toEqual({ type: "pace", fromSecPerKm: 360, toSecPerKm: 360 });
    expect(step(lines).name).toBe("Lignes droites");
    expect(step(lines).measure).toEqual({ type: "count", count: 5 });
  });

  it("« échauffement 15 min » : une étape d'échauffement", () => {
    const warm = step(one("échauffement 15 min").items[0]);
    expect(warm.role).toBe("warmup");
    expect(warm.measure).toEqual({ type: "time", seconds: 900 });
  });

  it("« 3x10' seuil r2' » : l'allure nommée", () => {
    const g = group(one("3x10' seuil r2'").items[0]);
    expect(step(g.items[0]).target).toEqual({ type: "named", name: "allure seuil" });
  });

  it("dans une séance Hyrox, la course a son sport", () => {
    expect(step(one("course 1 km", hyrox).items[0]).sport).toBe("running");
  });
});

describe("parseLine : la musculation", () => {
  it("« squat 4x8 60 kg r2' » : 4 séries · 8 reps · 60 kg, repos 2 min", () => {
    const ex = exercise(one("squat 4x8 60 kg r2'", strength).items[0]);
    expect(ex.name).toBe("Squat");
    expect(ex.loadMode).toBe("kg");
    expect(ex.sets).toHaveLength(4);
    expect(ex.sets[0]).toEqual({ type: "normal", repsMin: 8, kg: 60 });
    expect(ex.restSec).toBe(120);
  });

  it("« squat 4x8 20 » : un nombre seul après les séries vaut des kilos", () => {
    expect(exercise(one("squat 4x8 20", strength).items[0]).sets[0]?.kg).toBe(20);
  });

  it("« soulevé de terre 5-3-1 85% » : la pyramide en % du max", () => {
    const ex = exercise(one("soulevé de terre 5-3-1 85%", strength).items[0]);
    expect(ex.loadMode).toBe("pct");
    expect(ex.sets.map((set) => set.repsMin)).toEqual([5, 3, 1]);
    expect(ex.sets.every((set) => set.pct === 85)).toBe(true);
  });

  it("« gainage 3x45s » : des séries en secondes", () => {
    const ex = exercise(one("gainage 3x45s", strength).items[0]);
    expect(ex.sets).toHaveLength(3);
    expect(ex.sets[0]?.seconds).toBe(45);
  });

  it("« pompes 3x15 » sans charge : des séries de 15", () => {
    const ex = exercise(one("pompes 3x15", strength).items[0]);
    expect(ex.sets).toHaveLength(3);
    expect(ex.sets[0]?.repsMin).toBe(15);
  });

  it("« superset 3 tours: pompes 12 + tractions 8 » : un superset de 3 séries", () => {
    const g = group(one("superset 3 tours: pompes 12 + tractions 8", strength).items[0]);
    expect(g.format).toBe("superset");
    expect(g.times).toBe(3);
    expect(g.items.map((block) => exercise(block).name)).toEqual(["Pompes", "Tractions"]);
    expect(exercise(g.items[0]).sets).toEqual([{ type: "normal", repsMin: 12 }]);
  });

  it("« emom 12': 10 kb swing + 5 burpees » : un EMOM de 12 minutes", () => {
    const g = group(one("emom 12': 10 kb swing + 5 burpees", strength).items[0]);
    expect(g.format).toBe("emom");
    expect(g.minutes).toBe(12);
    expect(g.items).toHaveLength(2);
  });

  it("un exercice de la bibliothèque prend son identifiant et son nom", () => {
    const id = "6f1c2a52-0d1f-4c55-9c39-7e2f3a1b0c11";
    const ex = exercise(
      one("développé couché 4x8 60", {
        ...strength,
        library: [{ id, name: "Développé couché" }],
      }).items[0],
    );
    expect(ex.exerciseId).toBe(id);
  });
});

describe("parseLine : Hyrox et autres sports", () => {
  it("« sled push » : la station, son volume et sa charge officielle", () => {
    const s = step(one("sled push", hyrox).items[0]);
    expect(s.station).toBe("sled_push");
    expect(s.load).toEqual({ type: "official" });
    expect(s.measure.type).toBe("distance");
  });

  it("« 20 wall balls » : la station en répétitions", () => {
    const s = step(one("20 wall balls", hyrox).items[0]);
    expect(s.station).toBe("wall_balls");
    expect(s.measure).toEqual({ type: "reps", reps: 20 });
  });

  it("« vélo 1h Z2 » dans une séance de vélo : une étape en zone 2", () => {
    const s = step(one("vélo 1h Z2", cycling).items[0]);
    expect(s.sport).toBeUndefined();
    expect(s.measure).toEqual({ type: "time", seconds: 3600 });
    expect(s.target).toEqual({ type: "hr", zone: 2 });
  });

  it("« vélo 3x(8' 90% FTP r4') » : répéter avec le % FTP", () => {
    const g = group(one("vélo 3x(8' 90% FTP r4')", cycling).items[0]);
    expect(step(g.items[0]).target).toEqual({ type: "ftp", from: 90, to: 90 });
  });

  it("« vélo 1h Z2 » dans une séance de course : une étape vélo", () => {
    expect(step(one("vélo 1h Z2").items[0]).sport).toBe("cycling");
  });

  it("« natation 10x100 r20s » : répéter 10 fois 100 m", () => {
    const g = group(one("natation 10x100 r20s", { sport: "swimming" }).items[0]);
    expect(g.times).toBe(10);
    expect(step(g.items[0]).measure).toEqual({ type: "distance", meters: 100 });
  });

  it("« padel 1h » : on demande si c'est un sport ou un exercice", () => {
    const result = one("padel 1h", { sport: "hyrox" });
    expect(result.questions).toEqual([{ key: "padel", name: "Padel" }]);
    const s = step(result.items[0]);
    expect(s.sport).toBe("other");
    expect(s.name).toBe("Padel");
  });

  it("un mot appris ne se demande plus", () => {
    const result = one("padel 1h", {
      sport: "hyrox",
      learned: [{ key: "padel", kind: "sport", name: "Padel" }],
    });
    expect(result.questions).toEqual([]);
    expect(step(result.items[0]).name).toBe("Padel");
  });

  it("un exercice appris devient un exercice", () => {
    const result = one("planche lestée 3x30s", {
      sport: "running",
      learned: [{ key: "planche lestee", kind: "exercise", name: "Planche lestée" }],
    });
    expect(exercise(result.items[0]).name).toBe("Planche lestée");
  });
});

describe("parseLine : ce qui n'est pas compris", () => {
  it("une ligne incomprise reste en texte", () => {
    expect(one("Bien s'hydrater").items).toEqual([
      expect.objectContaining({ t: "text", lines: ["Bien s'hydrater"] }),
    ]);
  });

  it("« note: à ton rythme » : un texte", () => {
    expect(one("note: à ton rythme").items).toEqual([
      expect.objectContaining({ t: "text", lines: ["à ton rythme"] }),
    ]);
  });

  it("hors bornes : texte libre (60 fois, 9000 kg, allure 1:00)", () => {
    for (const line of ["60x1000 r2'", "squat 4x8 9000 kg", "1000 m @1:00"]) {
      const result = one(line, line.startsWith("squat") ? strength : running);
      expect(result.items).toEqual([expect.objectContaining({ t: "text", lines: [line] })]);
    }
  });

  // Relecture finale de la tranche 3 : plus de 20 séries n'est jamais coupé à 20 ; la ligne reste en
  // texte, comme toute valeur hors des bornes.
  it("plus de 20 séries : texte libre, jamais 20 séries devinées", () => {
    for (const line of ["pompes 25x10", "squat 30x5 80 kg"]) {
      const result = one(line, strength);
      expect(result.items).toEqual([expect.objectContaining({ t: "text", lines: [line] })]);
    }
  });

  // Relecture finale de la tranche 3 : un conseil avec un nombre, ou qui commence par un mot connu,
  // n'est pas une étape ni un exercice.
  it("un conseil reste en texte, même avec un nombre ou un mot connu", () => {
    for (const line of [
      "Bois 2 litres d'eau",
      "Dors 8 heures",
      "Mange 3 h avant",
      "Push fort sur la fin",
      "Marche si douleur au genou",
    ]) {
      const result = one(line, running);
      expect(result.items).toEqual([expect.objectContaining({ t: "text", lines: [line] })]);
    }
  });

  it("une étape ou un exercice court reste lu (pas de texte par erreur)", () => {
    expect(one("Gainage 3x30s", running).items[0]?.t).toBe("exercise");
    expect(one("Pompes 20", strength).items[0]?.t).toBe("exercise");
    expect(one("Marche 20 min", running).items[0]?.t).toBe("step");
    expect(one("Sled push 50 m", hyrox).items[0]?.t).toBe("step");
    expect(one("Footing 40 min", running).items[0]?.t).toBe("step");
  });

  it("une ligne vide ne donne rien", () => {
    expect(one("   ").items).toEqual([]);
  });
});

describe("parseText : plusieurs lignes", () => {
  const pasted =
    "Échauffement 15 min\n3 fois :\n- 4 x 400 m à 3:45, récup 200 m\n- récup 3 min\nSuperset 3 tours : 10 pompes et 8 tractions\nBien s'hydrater\nRetour au calme 10 min";

  it("séance entière collée : 5 blocs, dont 1 en texte", () => {
    const result = parseText(pasted, running);
    for (const block of result.items) expect(blockSchema.safeParse(block).success).toBe(true);
    expect(result.items.map((block) => block.t)).toEqual([
      "step",
      "group",
      "group",
      "text",
      "step",
    ]);
    expect(result.free).toBe(1);
    const repeat = group(result.items[1]);
    expect(repeat.times).toBe(3);
    expect(group(repeat.items[0]).times).toBe(4);
    expect(step(repeat.items[1]).measure).toEqual({ type: "time", seconds: 180 });
    expect(group(result.items[2]).format).toBe("superset");
    expect(result.items[3]).toEqual(expect.objectContaining({ lines: ["Bien s'hydrater"] }));
  });

  it("« 2 min de récup » se lit comme « récup 2 min »", () => {
    const result = parseText("6 x 1000 m à 4:10, 2 min de récup", running);
    const g = group(result.items[0]);
    expect(step(g.items[1]).measure).toEqual({ type: "time", seconds: 120 });
  });

  it("dans un superset, les ajouts n'ont qu'une série", () => {
    const result = parseText("pompes 12", { ...strength, inGroup: "superset" });
    expect(exercise(result.items[0]).sets).toHaveLength(1);
  });

  it("les identifiants sont uniques", () => {
    const ids = new Set<string>();
    const walk = (list: Block[]) =>
      list.forEach((block) => {
        expect(ids.has(block.id)).toBe(false);
        ids.add(block.id);
        if (block.t === "group") walk(block.items);
      });
    walk(parseText(pasted, running).items);
  });
});

describe("wordKey", () => {
  it("minuscule, sans accents, espaces simples", () => {
    expect(wordKey("  Planche   Lestée ")).toBe("planche lestee");
  });
});
