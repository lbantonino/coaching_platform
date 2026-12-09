import { describe, expect, it } from "vitest";

import { previewRows } from "@/domain/training/blocks/cards";
import { parseText } from "@/domain/training/blocks/parse";
import type { SessionContentV3, Sport } from "@/domain/training/blocks/schema";

// La barre d'écriture (tranche 3) : « Voici ce que j'ai compris », une ligne par bloc, en retrait
// dans un groupe ; un texte non compris est « gardé tel quel ».

const rows = (text: string, sport: Sport = "running") => {
  const content: SessionContentV3 = {
    format: "blocks",
    sport,
    items: parseText(text, { sport }).items,
  };
  return previewRows(content);
};

describe("previewRows", () => {
  it("une répétition simple tient sur une ligne", () => {
    expect(rows("6 x 1000 m à 4:10, 2 min de récup")).toEqual([
      { kind: "line", depth: 0, strong: false, text: "6 × 1000 m à 4:10 /km · récup 2 min" },
    ]);
  });

  it("l'échauffement et le retour au calme gardent leur nom", () => {
    expect(rows("Échauffement 20 min\nRetour au calme 10 min").map((row) => row.text)).toEqual([
      "Échauffement 20 min",
      "Retour au calme 10 min",
    ]);
  });

  it("un bloc dans un bloc : l'en-tête, puis ses lignes en retrait", () => {
    expect(rows("3x(4x400 r200) R3'")).toEqual([
      { kind: "line", depth: 0, strong: true, text: "3 fois :" },
      { kind: "line", depth: 1, strong: false, text: "4 × 400 m · récup 200 m" },
      { kind: "line", depth: 1, strong: false, text: "récup 3 min" },
    ]);
  });

  it("un superset : son titre puis ses exercices ; la charge et le repos se lisent", () => {
    expect(
      rows(
        "Squat 4 x 8 à 60 kg, 2 min de repos\nSuperset 3 tours : 10 pompes + 8 tractions",
        "strength",
      ),
    ).toEqual([
      {
        kind: "line",
        depth: 0,
        strong: false,
        text: "Squat 4 séries · 8 reps · 60 kg · Repos 2 min / série",
      },
      { kind: "line", depth: 0, strong: true, text: "Superset 3 séries :" },
      { kind: "line", depth: 1, strong: false, text: "Pompes 10 reps" },
      { kind: "line", depth: 1, strong: false, text: "Tractions 8 reps" },
    ]);
  });

  it("ce qui n'est pas compris reste du texte libre, tel quel", () => {
    expect(rows("blabla quelconque")).toEqual([{ kind: "free", text: "blabla quelconque" }]);
  });
});
