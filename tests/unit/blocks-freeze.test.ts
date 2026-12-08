import { describe, expect, it } from "vitest";

import { oneRepMax } from "@/domain/training/aims";
import { freezeBlocks } from "@/domain/training/blocks/freeze";
import type { Block, SessionContentV3 } from "@/domain/training/blocks/schema";
import { targetText } from "@/domain/training/blocks/text";
import type { AimContext } from "@/domain/training/program-publication";

const SQUAT = "8a5f1c3e-3a4b-5c6d-8e9f-0a1b2c3d4e5f";

// Léa : FC max 192, VMA 16 km/h, FTP 250 W, squat 80 kg, Hyrox Women Open.
const lea: AimContext = {
  hrMax: 192,
  vmaKmh: 16,
  ftpWatts: 250,
  maxByExercise: new Map([[SQUAT, oneRepMax(80, 1)!]]),
  hyroxDivision: "women_open",
  sex: "female",
};
const sansSportif: AimContext = {
  hrMax: null,
  vmaKmh: null,
  ftpWatts: null,
  maxByExercise: new Map(),
  hyroxDivision: null,
  sex: null,
};

const content = (sport: SessionContentV3["sport"], items: Block[]): SessionContentV3 => ({
  format: "blocks",
  sport,
  items,
});

const zone2: Block = {
  id: "z2",
  t: "step",
  role: "work",
  measure: { type: "time", seconds: 1200 },
  target: { type: "hr", zone: 2 },
};
const squat: Block = {
  id: "sq",
  t: "exercise",
  exerciseId: SQUAT,
  name: "Back squat",
  loadMode: "pct",
  sets: [
    { type: "warmup", repsMin: 10, kg: 20 },
    { type: "normal", repsMin: 6, pct: 70 },
    { type: "normal", repsMin: 6, pct: 70, kg: 50 },
  ],
};
const sled: Block = {
  id: "sl",
  t: "step",
  role: "work",
  station: "sled_push",
  measure: { type: "distance", meters: 25 },
  load: { type: "official" },
};
const ftp: Block = {
  id: "ft",
  t: "step",
  sport: "cycling",
  role: "work",
  measure: { type: "time", seconds: 600 },
  target: { type: "ftp", from: 80, to: 86 },
};
const vma: Block = {
  id: "vm",
  t: "step",
  role: "work",
  measure: { type: "distance", meters: 400 },
  target: { type: "vma", from: 95, to: 100 },
};

describe("freezeBlocks (valeurs du sportif figées à la publication)", () => {
  it("Zone 2 figée en bpm, 70 % du max en kg, charge officielle en kg, 85 % FTP en watts", () => {
    const frozen = freezeBlocks(content("running", [zone2, squat, sled, ftp]), lea);
    const [hr, exercise, station, bike] = frozen.items;
    expect(hr?.t === "step" ? hr.target : null).toEqual({
      type: "hr",
      zone: 2,
      bpmFrom: 129,
      bpmTo: 142,
    });
    // Max 80 kg : 70 % = 56 kg, même si le brouillon gardait d'anciens kg (BR-14) ; l'échauffement
    // en kg garde ses 20 kg.
    expect(exercise?.t === "exercise" ? exercise.sets.map((set) => set.kg) : []).toEqual([
      20, 56, 56,
    ]);
    expect(station?.t === "step" ? station.load : null).toEqual({ type: "official", kg: 102 });
    expect(bike?.t === "step" ? bike.target : null).toEqual({
      type: "ftp",
      from: 80,
      to: 86,
      watts: { from: 200, to: 215 },
    });
  });

  it("un % de VMA devient une allure qui garde son % de VMA", () => {
    const [step] = freezeBlocks(content("running", [vma]), lea).items;
    expect(step?.t === "step" ? step.target : null).toEqual({
      type: "pace",
      fromSecPerKm: 225,
      toSecPerKm: 237,
      vmaPercent: { from: 95, to: 100 },
    });
  });

  it("gèle aussi les blocs dans les groupes", () => {
    const repeat: Block = { id: "g1", t: "group", format: "repeat", times: 4, items: [zone2] };
    const [group] = freezeBlocks(content("running", [repeat]), lea).items;
    const inner = group?.t === "group" ? group.items[0] : undefined;
    expect(inner?.t === "step" ? inner.target : null).toMatchObject({ bpmFrom: 129, bpmTo: 142 });
  });

  it("la catégorie choisie dans la séance l'emporte sur celle du sportif", () => {
    const menPro = { ...content("hyrox", [sled]), hyroxDivision: "men_pro" as const };
    const [station] = freezeBlocks(menPro, lea).items;
    expect(station?.t === "step" ? station.load : null).toEqual({ type: "official", kg: 202 });
  });

  it("sans la donnée du sportif, la cible reste telle quelle", () => {
    const items = [zone2, squat, sled, ftp, vma];
    const frozen = freezeBlocks(content("running", items), sansSportif);
    // Seuls les kg d'un % restent à calculer : sans max, ils ne changent pas.
    expect(frozen.items).toEqual(items);
  });

  it("une plage de FC déjà écrite n'est pas recalculée (ce que le coach a vu)", () => {
    const written: Block = { ...zone2, target: { type: "hr", zone: 2, bpmFrom: 130, bpmTo: 140 } };
    const [step] = freezeBlocks(content("running", [written]), lea).items;
    expect(step?.t === "step" ? step.target : null).toMatchObject({ bpmFrom: 130, bpmTo: 140 });
  });
});

describe("targetText d'une cible FTP figée", () => {
  it("montre le % et les watts", () => {
    expect(targetText({ type: "ftp", from: 80, to: 86, watts: { from: 200, to: 215 } })).toBe(
      "80–86 % FTP · 200–215 W",
    );
    expect(targetText({ type: "ftp", from: 85, to: 85 })).toBe("85 % FTP");
  });
});
