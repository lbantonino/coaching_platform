import { describe, expect, it } from "vitest";

import { freeStartFor } from "@/domain/training/program-status";

// Revue de la tranche 5 (I4, B8) : un brouillon posé sur un sportif qui a déjà un programme publié en
// cours ne doit pas mener à « Les dates chevauchent… ». Son début glisse au premier lundi libre.
const current = { startDate: "2026-11-30", weeksCount: 8 }; // fin exclue : lundi 25 janvier 2027

describe("freeStartFor", () => {
  it("rend null quand le brouillon ne chevauche rien", () => {
    expect(freeStartFor({ startDate: "2027-01-25", weeksCount: 6 }, [current])).toBeNull();
    expect(freeStartFor({ startDate: "2026-12-14", weeksCount: 6 }, [])).toBeNull();
  });

  it("rend le lundi qui suit le programme chevauché", () => {
    expect(freeStartFor({ startDate: "2026-12-14", weeksCount: 6 }, [current])).toBe("2027-01-25");
  });

  it("passe après tous les programmes publiés qui suivent", () => {
    const next = { startDate: "2027-01-25", weeksCount: 4 };
    expect(freeStartFor({ startDate: "2026-12-14", weeksCount: 6 }, [current, next])).toBe(
      "2027-02-22",
    );
  });
});
