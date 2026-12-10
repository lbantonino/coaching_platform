import { describe, expect, it } from "vitest";

import { asBlocksContent } from "@/domain/training/blocks/from-v2";
import type { Block } from "@/domain/training/blocks/schema";
import { upgradeV1Session } from "@/domain/training/program-session";
import { hyroxLine } from "@/domain/training/session-view";

import { v2 } from "./fixtures/program-v2";

// Capture d'Antonino du 10/12 : une ancienne séance Hyrox (texte libre) affichait « Run 1 km @5:15
// min/km » dans l'agenda du programme. Règle du 16/11 : « 5:15 /km », jamais « @ ».
const textLines = (items: Block[]): string[] =>
  items.flatMap((block) =>
    block.t === "text" ? block.lines : block.t === "group" ? textLines(block.items) : [],
  );

describe("allures des anciennes séances en texte libre", () => {
  it("« Run 1 km @5:15 min/km » s'affiche « Run 1 km · 5:15 /km »", () => {
    const v1 = {
      title: "Circuit Hyrox",
      discipline: "hyrox" as const,
      sessionType: "Circuit",
      durationMinutes: 60,
      steps: [
        {
          title: "Circuit",
          badge: "4 tours",
          lines: ["@4:50 min/km en récup"],
          repeat: { times: 4, lines: ["Run 1 km @5:15 min/km", "SkiErg 1 km @2:10 min/500 m"] },
        },
      ],
    };
    const content = asBlocksContent(v2(upgradeV1Session(v1, "s1-4")).content);
    const lines = textLines(content.items);
    expect(lines).toContain("Run 1 km · 5:15 /km");
    expect(lines).toContain("SkiErg 1 km · 2:10 /500 m");
    expect(lines).toContain("4:50 /km en récup");
    expect(lines.join(" ")).not.toContain("@");
  });

  it("les lignes Hyrox structurées s'écrivent aussi sans « @ »", () => {
    expect(hyroxLine({ id: "r", kind: "run", meters: 1000, paceSecPerKm: 315 })).toBe(
      "Run 1 km · 5:15 /km",
    );
    expect(
      hyroxLine({ id: "e", kind: "erg", machine: "skierg", meters: 1000, pacePer500m: 130 }),
    ).toBe("SkiErg 1 km · 2:10 /500 m");
  });
});
