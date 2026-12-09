import { describe, expect, it } from "vitest";

import { resizePlan } from "@/domain/training/program-upgrade";

// Relecture finale de la tranche 6 (I3) : un programme créé depuis un modèle (ou depuis un autre
// programme) garde les fiches du PDF de sa source : interrupteurs et fiches du coach.
describe("resizePlan et les fiches du PDF", () => {
  it("garde les réglages des fiches de la source", () => {
    const fiches = {
      off: ["reperes"],
      mine: [{ id: "f1", title: "Avant chaque séance", text: "- Boire", on: true }],
    };
    const plan = { weeks: [], phases: [], fiches };
    const resized = resizePlan(plan, 2, { vmaKmh: null, hrMax: null });
    expect("fiches" in resized ? resized.fiches : undefined).toEqual(fiches);
  });

  it("une source sans fiches n'en invente pas", () => {
    expect(
      resizePlan({ weeks: [], phases: [] }, 1, { vmaKmh: null, hrMax: null }),
    ).not.toHaveProperty("fiches");
  });
});
