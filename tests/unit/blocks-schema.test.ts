import { describe, expect, it } from "vitest";

import {
  BLOCK_LIMITS,
  blocksContentSchema,
  disciplineOfSport,
  eachBlock,
  exerciseSchema,
  setSchema,
  stepSchema,
  type Block,
  type Group,
  type Step,
} from "@/domain/training/blocks/schema";
import { publishedSessionV3Schema } from "@/domain/training/session-v2";

// Format v3 « en blocs » (programme en blocs, tranche 1) : une séance = une suite de blocs typés,
// imbricables sur 3 niveaux de groupes, 40 blocs au premier niveau, 150 en tout.
const run = (id: string, meters: number): Step => ({
  id,
  t: "step",
  role: "work",
  measure: { type: "distance", meters },
});
const repeat = (id: string, times: number, items: Block[]): Group => ({
  id,
  t: "group",
  format: "repeat",
  times,
  items,
});
const content = (items: Block[], extra = {}) => ({
  format: "blocks",
  sport: "running",
  items,
  ...extra,
});

describe("blocksContentSchema", () => {
  it("accepte une répétition dans une répétition", () => {
    const nested = content([repeat("g1", 3, [repeat("g2", 4, [run("s1", 400)])])]);
    expect(blocksContentSchema.safeParse(nested).success).toBe(true);
  });

  it("accepte 3 niveaux de groupes et refuse le 4e", () => {
    const three = repeat("a", 2, [repeat("b", 2, [repeat("c", 2, [run("s", 100)])])]);
    expect(blocksContentSchema.safeParse(content([three])).success).toBe(true);
    const four = repeat("a", 2, [
      repeat("b", 2, [repeat("c", 2, [repeat("d", 2, [run("s", 100)])])]),
    ]);
    expect(blocksContentSchema.safeParse(content([four])).success).toBe(false);
  });

  it("refuse 41 blocs au premier niveau et 151 en tout", () => {
    const top = Array.from({ length: BLOCK_LIMITS.top + 1 }, (_, i) => run(`s${i}`, 100));
    expect(blocksContentSchema.safeParse(content(top)).success).toBe(false);
    // 4 groupes de 37 étapes : 4 + 148 = 152 blocs.
    const big = Array.from({ length: 4 }, (_, g) =>
      repeat(
        `g${g}`,
        2,
        Array.from({ length: 37 }, (_, i) => run(`s${g}-${i}`, 100)),
      ),
    );
    expect(blocksContentSchema.safeParse(content(big)).success).toBe(false);
  });

  it("un sport « other » a un nom, et seulement lui", () => {
    expect(
      blocksContentSchema.safeParse(content([run("s", 100)], { sport: "other" })).success,
    ).toBe(false);
    expect(
      blocksContentSchema.safeParse(
        content([run("s", 100)], { sport: "other", sportName: "Aviron" }),
      ).success,
    ).toBe(true);
    expect(
      blocksContentSchema.safeParse(content([run("s", 100)], { sportName: "Aviron" })).success,
    ).toBe(false);
  });

  it("accepte une catégorie Hyrox figée", () => {
    const hyrox = content([run("s", 100)], { sport: "hyrox", hyroxDivision: "men_pro" });
    expect(blocksContentSchema.safeParse(hyrox).success).toBe(true);
  });
});

describe("étapes, cibles et charges", () => {
  it("une allure va de la plus rapide à la plus lente", () => {
    const step = {
      ...run("s", 1000),
      target: { type: "pace", fromSecPerKm: 280, toSecPerKm: 270 },
    };
    expect(stepSchema.safeParse(step).success).toBe(false);
    const ok = { ...run("s", 1000), target: { type: "pace", fromSecPerKm: 270, toSecPerKm: 280 } };
    expect(stepSchema.safeParse(ok).success).toBe(true);
  });

  it("une zone de FC a une zone ou une plage en bpm, aux deux bornes", () => {
    const hr = (target: object) => stepSchema.safeParse({ ...run("s", 1000), target }).success;
    expect(hr({ type: "hr", zone: 2 })).toBe(true);
    expect(hr({ type: "hr", zone: 2, bpmFrom: 129, bpmTo: 142 })).toBe(true);
    expect(hr({ type: "hr", bpmFrom: 140, bpmTo: 150 })).toBe(true);
    expect(hr({ type: "hr" })).toBe(false);
    expect(hr({ type: "hr", zone: 2, bpmFrom: 129 })).toBe(false);
  });

  it("accepte les cibles des autres sports", () => {
    const ok = (target: object) => stepSchema.safeParse({ ...run("s", 1000), target }).success;
    expect(ok({ type: "pace500", fromSec: 115, toSec: 120 })).toBe(true);
    expect(ok({ type: "pace100", fromSec: 105, toSec: 105 })).toBe(true);
    expect(ok({ type: "ftp", from: 85, to: 85 })).toBe(true);
    expect(ok({ type: "watts", from: 220, to: 200 })).toBe(false);
    expect(ok({ type: "named", name: "seuil" })).toBe(true);
  });

  it("garde les kilos figés d'une charge officielle", () => {
    const station = {
      id: "x",
      t: "step",
      role: "work",
      station: "sled_push",
      sets: 4,
      measure: { type: "distance", meters: 12.5 },
      load: { type: "official", kg: 152 },
    };
    expect(stepSchema.parse(station).load).toEqual({ type: "official", kg: 152 });
  });
});

describe("séries et exercices", () => {
  it("une série ne mélange pas répétitions et secondes", () => {
    expect(setSchema.safeParse({ type: "normal", repsMin: 8, seconds: 30 }).success).toBe(false);
    expect(setSchema.safeParse({ type: "normal", toFailure: true, seconds: 30 }).success).toBe(
      false,
    );
    expect(setSchema.safeParse({ type: "normal", repsMin: 8, meters: 50, kg: 20 }).success).toBe(
      true,
    );
    expect(setSchema.safeParse({ type: "normal" }).success).toBe(true);
  });

  it("en % du max, chaque série normale a son % ; en kg ou au poids du corps, aucun %", () => {
    const exercise = (loadMode: string, sets: object[]) =>
      exerciseSchema.safeParse({ id: "e", t: "exercise", name: "Squat", loadMode, sets }).success;
    expect(exercise("pct", [{ type: "normal", repsMin: 8 }])).toBe(false);
    expect(
      exercise("pct", [
        { type: "warmup", repsMin: 10 },
        { type: "normal", repsMin: 8, pct: 70 },
      ]),
    ).toBe(true);
    expect(exercise("kg", [{ type: "normal", repsMin: 8, pct: 70 }])).toBe(false);
    expect(exercise("bw", [{ type: "normal", repsMin: 10 }])).toBe(true);
  });
});

describe("enveloppe et outils", () => {
  it("une séance publiée v3 garde l'enveloppe v2", () => {
    const session = {
      schemaVersion: 3,
      title: "Fractionné",
      sessionType: "Fractionné",
      durationMinutes: 50,
      athleteCanMove: false,
      content: content([repeat("g1", 6, [run("s1", 1000)])]),
    };
    expect(publishedSessionV3Schema.safeParse(session).success).toBe(true);
    expect(publishedSessionV3Schema.safeParse({ ...session, schemaVersion: 2 }).success).toBe(
      false,
    );
  });

  it("eachBlock parcourt en profondeur avec le niveau", () => {
    const seen: string[] = [];
    eachBlock([repeat("g1", 2, [run("s1", 400)]), run("s2", 200)], (block, depth) =>
      seen.push(`${block.id}@${depth}`),
    );
    expect(seen).toEqual(["g1@0", "s1@1", "s2@0"]);
  });

  it("les sports sans couleur propre prennent celle de l'hybride", () => {
    expect(disciplineOfSport("running")).toBe("running");
    expect(disciplineOfSport("hyrox")).toBe("hyrox");
    expect(disciplineOfSport("cycling")).toBe("hybrid");
    expect(disciplineOfSport("other")).toBe("hybrid");
  });
});
