import { describe, expect, it } from "vitest";
import type { Sport } from "@/domain/training/blocks/schema";
import { programKindLabel } from "@/domain/training/discipline";
import { settleDiscipline } from "@/domain/training/program-discipline";
import type { ProgramPlan } from "@/domain/training/program-plan";
import type { SessionDraft } from "@/domain/training/session-v2";

// Tranche 5 : un programme parti d'une page blanche naît « other » ; sa discipline se fixe d'après
// les séances écrites, tant qu'elle est « other ». Une discipline choisie ne bouge jamais.
const session = (key: string, sport: Sport, written = true): SessionDraft =>
  ({
    key,
    title: "Séance",
    sessionType: "Séance",
    durationMinutes: 30,
    content: {
      format: "blocks",
      sport,
      items: written ? [{ id: `${key}-t`, kind: "text", text: "10 min" }] : [],
    },
  }) as unknown as SessionDraft;

const plan = (discipline: ProgramPlan["discipline"], sessions: SessionDraft[]) => ({
  discipline,
  weeks: [{ index: 1, light: false, scheduling: "ordered" as const, sessions }],
});

describe("settleDiscipline", () => {
  it("une discipline choisie ne change pas", () => {
    expect(settleDiscipline(plan("running", [session("a", "strength")]))).toBe("running");
  });
  it("aucune séance écrite : « other »", () => {
    expect(settleDiscipline(plan("other", [session("a", "running", false)]))).toBe("other");
  });
  it("une séance vide ne compte pas", () => {
    expect(
      settleDiscipline(plan("other", [session("a", "strength", false), session("b", "running")])),
    ).toBe("running");
  });
  it("toutes du même sport natif : ce sport", () => {
    expect(
      settleDiscipline(plan("other", [session("a", "strength"), session("b", "strength")])),
    ).toBe("strength");
  });
  it("course et Hyrox seulement : Hyrox", () => {
    expect(settleDiscipline(plan("other", [session("a", "running"), session("b", "hyrox")]))).toBe(
      "hyrox",
    );
  });
  it("un mélange de sports natifs : hybride", () => {
    expect(
      settleDiscipline(plan("other", [session("a", "running"), session("b", "strength")])),
    ).toBe("hybrid");
  });
  it("seulement d'autres sports : « other »", () => {
    expect(
      settleDiscipline(plan("other", [session("a", "cycling"), session("b", "swimming")])),
    ).toBe("other");
  });
});

describe("programKindLabel", () => {
  it("« other » : « Programme »", () => {
    expect(programKindLabel("other")).toBe("Programme");
  });
});
