import { describe, expect, it } from "vitest";

import { pageTitle, withoutSessionWindow } from "@/components/layout/navigation";

// Une séance de l'agenda est une fenêtre, pas une page (28/11/2026) : revenir « à la séance » ramène à
// l'agenda, fenêtre fermée ; la barre du téléphone dit « Agenda ».
const ORG = "/coach/o/0a000000-0000-4000-8000-0000000000a1";

describe("withoutSessionWindow", () => {
  it("ramène l'adresse d'une séance à l'agenda de sa date", () => {
    expect(withoutSessionWindow(`${ORG}/agenda/seances/ca00?date=2026-11-23`)).toBe(
      `${ORG}/agenda?date=2026-11-23`,
    );
    expect(withoutSessionWindow(`${ORG}/agenda/seances/ca00/modifier`)).toBe(`${ORG}/agenda`);
  });

  it("retire la fenêtre ouverte par l'adresse de l'agenda, garde la vue", () => {
    expect(
      withoutSessionWindow(`${ORG}/agenda?vue=jour&seance=ca00&date=2026-11-23&modifier=1`),
    ).toBe(`${ORG}/agenda?vue=jour&date=2026-11-23`);
  });

  it("laisse les autres pages telles quelles", () => {
    expect(withoutSessionWindow(`${ORG}/sportifs/da00?onglet=profil`)).toBe(
      `${ORG}/sportifs/da00?onglet=profil`,
    );
    expect(withoutSessionWindow(`${ORG}/programmes/p1/seances/s1`)).toBe(
      `${ORG}/programmes/p1/seances/s1`,
    );
  });
});

describe("pageTitle", () => {
  it("dit « Agenda » quand une séance est ouverte par-dessus", () => {
    expect(pageTitle("coach", `${ORG}/agenda/seances/ca00`)).toBe("Agenda");
    expect(pageTitle("coach", `${ORG}/agenda/seances/ca00/modifier`)).toBe("Agenda");
    expect(pageTitle("coach", `${ORG}/agenda`)).toBe("Agenda");
  });
});
