import { describe, expect, it } from "vitest";

import { programDraftSchema, weekName } from "@/domain/training/program-plan";
import { buildPublication, type PublishContext } from "@/domain/training/program-publication";

import { draft } from "./fixtures/program-v2";

const context: PublishContext = {
  hrMax: 192,
  maxByExercise: new Map(),
  hyroxDivision: "women_open",
  sex: "female",
  otherPublished: [],
  availableDays: [],
  coachSessionIds: new Set(),
};

const phased = () =>
  draft({ phases: [{ id: "p1", name: "Développement", weekFrom: 1, weekTo: 2 }] });
const named = () => {
  const plan = phased();
  plan.weeks[1]!.name = "Semaine choc";
  return plan;
};

describe("noms de semaine", () => {
  it("une phase nomme chacune de ses semaines", () => {
    expect(weekName(phased(), 2)).toBe("Développement");
    expect(weekName(phased(), 3)).toBeNull();
  });

  it("le nom de la semaine passe avant la phase", () => {
    expect(weekName(named(), 2)).toBe("Semaine choc");
    expect(weekName(named(), 1)).toBe("Développement");
  });

  it("le nom d'une semaine est enregistré, 40 caractères au plus", () => {
    expect(programDraftSchema.safeParse(named()).success).toBe(true);
    const tooLong = named();
    tooLong.weeks[1]!.name = "x".repeat(41);
    expect(programDraftSchema.safeParse(tooLong).success).toBe(false);
  });

  it("la publication garde ce nom comme étiquette", () => {
    const weeks = buildPublication(named(), context).snapshot.weeks as { label: string | null }[];
    expect(weeks.map((week) => week.label)).toEqual(["Développement", "Semaine choc", null]);
  });
});
