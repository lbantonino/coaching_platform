import { describe, expect, it } from "vitest";

import {
  loadHint,
  repeatEstimateText,
  sessionTotalsText,
  stepEstimateText,
  targetHint,
  type AthleteValues,
} from "@/domain/training/blocks/hints";
import type { Exercise, Group, SessionContentV3, Step } from "@/domain/training/blocks/schema";

const SQUAT = "8a5f1c3e-3a4b-5c6d-8e9f-0a1b2c3d4e5f";
const lea: AthleteValues = {
  firstName: "Léa",
  vmaKmh: 16,
  hrMax: 192,
  ftpWatts: 250,
  maxes: { [SQUAT]: 100 },
  hyroxDivision: "men_open",
  sex: "female",
};
const course = (measure: Step["measure"], target?: Step["target"]): Step => ({
  id: "c",
  t: "step",
  role: "work",
  measure,
  ...(target ? { target } : {}),
});

describe("indices du sportif", () => {
  it("zone 2 : 129–142 bpm avec une FC max de 192", () => {
    expect(targetHint({ type: "hr", zone: 2 }, lea)).toBe("129–142 bpm");
  });
  it("% VMA et allure nommée : l'allure de Léa", () => {
    expect(targetHint({ type: "vma", from: 90, to: 90 }, lea)).toBe("4:10 /km");
    expect(targetHint({ type: "named", name: "seuil" }, lea)).toBe("4:25 /km");
  });
  it("% FTP : 200–215 W pour une FTP de 250 W", () => {
    expect(targetHint({ type: "ftp", from: 80, to: 86 }, lea)).toBe("200–215 W");
  });
  // Relecture finale, C1 : la plage ou les watts déjà enregistrés sont ceux que la publication garde.
  it("plage de FC déjà enregistrée : l'indice la montre telle quelle, même sans repère", () => {
    const stored = { type: "hr" as const, zone: 2, bpmFrom: 130, bpmTo: 140 };
    expect(targetHint(stored, lea)).toBe("130–140 bpm");
    expect(targetHint(stored, null)).toBe("130–140 bpm");
  });
  it("watts déjà enregistrés : l'indice les montre tels quels", () => {
    const stored = { type: "ftp" as const, from: 80, to: 86, watts: { from: 180, to: 190 } };
    expect(targetHint(stored, lea)).toBe("180–190 W");
    expect(targetHint(stored, null)).toBe("180–190 W");
  });
  it("sans repère, pas d'indice", () => {
    expect(targetHint({ type: "hr", zone: 2 }, null)).toBeNull();
    expect(targetHint({ type: "hr", bpmFrom: 130, bpmTo: 140 }, lea)).toBeNull();
    expect(targetHint({ type: "ftp", from: 80, to: 86 }, { ...lea, ftpWatts: null })).toBeNull();
    expect(targetHint({ type: "pace", fromSecPerKm: 250, toSecPerKm: 250 }, lea)).toBeNull();
  });

  it("70 % du max : ≈ 70 kg ; charge officielle : 152 kg", () => {
    const squat: Exercise = {
      id: "sq",
      t: "exercise",
      exerciseId: SQUAT,
      name: "Squat",
      loadMode: "pct",
      sets: [{ type: "normal", repsMin: 5, pct: 70 }],
    };
    expect(loadHint(squat, lea)).toBe("≈ 70 kg");
    const sled: Step = {
      id: "s",
      t: "step",
      role: "work",
      station: "sled_push",
      measure: { type: "distance", meters: 50 },
      load: { type: "official" },
    };
    expect(loadHint(sled, lea)).toBe("152 kg");
    expect(loadHint(sled, lea, "women_open")).toBe("102 kg");
    expect(loadHint(sled, null)).toBeNull();
  });
});

describe("estimations d'une étape", () => {
  it("dist. 3,1 km et temps 4 min 10", () => {
    const twelveMinutes = course(
      { type: "time", seconds: 720 },
      { type: "pace", fromSecPerKm: 230, toSecPerKm: 230 },
    );
    const thousand = course(
      { type: "distance", meters: 1000 },
      { type: "pace", fromSecPerKm: 250, toSecPerKm: 250 },
    );
    expect(stepEstimateText(twelveMinutes, null)).toBe("dist. 3,1 km");
    expect(stepEstimateText(thousand, null)).toBe("temps 4 min 10");
  });
  it("sous 1 km : arrondi à 50 m ; sans cible : rien", () => {
    const short = course(
      { type: "time", seconds: 120 },
      { type: "pace", fromSecPerKm: 250, toSecPerKm: 250 },
    );
    expect(stepEstimateText(short, null)).toBe("dist. 500 m");
    expect(stepEstimateText(course({ type: "time", seconds: 720 }), null)).toBeNull();
  });
  it("sans VMA, 15 km/h : 20 min à 90 % VMA ≈ 4,5 km", () => {
    const vma = course({ type: "time", seconds: 1200 }, { type: "vma", from: 90, to: 90 });
    expect(stepEstimateText(vma, null)).toBe("dist. 4,5 km");
    expect(stepEstimateText(vma, lea)).toBe("dist. 4,8 km");
  });
  it("une étape sans sport suit celui de la séance : pas de distance de course au vélo", () => {
    const thirty = course(
      { type: "time", seconds: 1800 },
      { type: "pace", fromSecPerKm: 340, toSecPerKm: 340 },
    );
    expect(stepEstimateText(thirty, null, "running")).toBe("dist. 5,3 km");
    expect(stepEstimateText(thirty, null, "cycling")).toBeNull();
    // Une course à pied écrite comme telle dans une séance de vélo garde son estimation.
    expect(stepEstimateText({ ...thirty, sport: "running" }, null, "cycling")).toBe("dist. 5,3 km");
  });
  it("une répétition de 6 × 1000 m : dist. 6 km", () => {
    const repeat: Group = {
      id: "r",
      t: "group",
      format: "repeat",
      times: 6,
      items: [
        course(
          { type: "distance", meters: 1000 },
          { type: "pace", fromSecPerKm: 250, toSecPerKm: 250 },
        ),
        { id: "rec", t: "step", role: "recovery", measure: { type: "time", seconds: 120 } },
      ],
    };
    expect(repeatEstimateText(repeat, null)).toBe("dist. 6 km");
  });
});

describe("totaux de la séance", () => {
  it("« Séance vide. » sans bloc", () => {
    const empty: SessionContentV3 = { format: "blocks", sport: "running", items: [] };
    expect(sessionTotalsText(empty, 30)).toBe("Séance vide.");
  });
  it("durée enregistrée, distance et exercices", () => {
    const content: SessionContentV3 = {
      format: "blocks",
      sport: "strength",
      items: [
        {
          id: "e",
          t: "exercise",
          name: "Squat",
          loadMode: "kg",
          sets: [{ type: "normal", repsMin: 8, kg: 60 }],
        },
      ],
    };
    expect(sessionTotalsText(content, 45)).toBe("≈ 45 min · 1 exercice");
  });
});
