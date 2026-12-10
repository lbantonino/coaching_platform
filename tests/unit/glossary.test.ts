import { describe, expect, it } from "vitest";

import { GLOSSARY, glossaryFor, programTexts } from "@/domain/training/glossary";

import { easyRun, intervals, on, sdtEmom, week } from "./pdf-book-fixtures";

// La fiche « Abréviations » du PDF (lot 1, tâche 8) : les abréviations et mots techniques que le
// programme écrit vraiment, chacun expliqué en une ligne, pour les débutants.
const terms = (texts: string[]) => glossaryFor(texts).map((entry) => entry.term);

describe("glossaryFor", () => {
  it("« SDT barre » et un EMOM : SDT et EMOM, rien d'autre", () => {
    expect(terms(["SDT barre", "EMOM 12 min", "5 reps · 60 kg"])).toEqual(["SDT", "EMOM"]);
  });

  it("mots entiers seulement : « Kbis », « Wall balls 20 », « Emomètre » ne comptent pas", () => {
    expect(terms(["Kbis", "Wall balls 20", "FCB", "Emomètre", "allure tempo"])).toEqual([]);
    expect(terms(["Deux supersets", "Seuils"])).toEqual(["Seuil", "Superset"]);
  });

  it("dans l'ordre de la table, chaque mot une seule fois", () => {
    const texts = ["EMOM 10 min", "Z2", "SDT", "zone 3", "1000 m à 4:10 /km", "EMOM 8 min"];
    expect(terms(texts)).toEqual(["/km", "Z1 à Z5", "SDT", "EMOM"]);
  });

  it("allures, watts, effort ressenti, charge en % du max", () => {
    expect(
      terms(["2:05 /500 m", "à 85 % FTP · 190 W", "RPE 7", "8 reps · 70 % max", "Tempo 3-1-1-0"]),
    ).toEqual(["/500 m", "FTP", "W", "RPE", "% max", "Tempo"]);
  });

  it("« Tempo » : la cadence d'un exercice, jamais l'allure tempo de la course (relecture, I2)", () => {
    expect(terms(["Tempo 20 min", "Footing tempo 3 × 10 min", "Tempo 100 m"])).toEqual([]);
    expect(terms(["Squat 4 × 8 · Tempo 3-1-1-0"])).toEqual(["Tempo"]);
    expect(terms(["tempo 3110"])).toEqual(["Tempo"]);
  });

  it("« % FC max » est la fréquence cardiaque, pas une charge", () => {
    expect(terms(["à 70–80 % FC max"])).toEqual(["FC"]);
  });

  it("chaque mot a une explication d'une phrase, sans tiret long", () => {
    for (const entry of GLOSSARY) {
      expect(entry.meaning.length, entry.term).toBeLessThanOrEqual(160);
      expect(entry.meaning, entry.term).not.toMatch(/—/);
      expect(entry.meaning, entry.term).toMatch(/\.$/);
    }
    expect(new Set(GLOSSARY.map((entry) => entry.term)).size).toBe(GLOSSARY.length);
  });
});

describe("programTexts", () => {
  it("les titres et les textes des cartes de chaque séance", () => {
    const texts = programTexts([week(1, [on(sdtEmom("a"), "mon")])]);
    expect(texts).toContain("Force");
    expect(texts).toContain("SDT barre");
    expect(terms(texts)).toEqual(["SDT", "EMOM"]);
  });

  it("un footing en zone 2 et un fractionné à l'allure : zones et /km", () => {
    const texts = programTexts([week(1, [on(easyRun("a"), "mon"), on(intervals("b"), "wed")])]);
    expect(terms(texts)).toEqual(["/km", "Z1 à Z5"]);
  });
});
