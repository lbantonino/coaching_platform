import { describe, expect, it } from "vitest";

import {
  blocksOfSession,
  contentFromV2,
  readStoredSession,
} from "@/domain/training/blocks/from-v2";
import { blocksContentSchema, type Group } from "@/domain/training/blocks/schema";
import { blocksHeadline } from "@/domain/training/blocks/text";
import { sessionHeadline } from "@/domain/training/session-view";
import type { HyroxBlock, HyroxLine, SessionContent } from "@/domain/training/session-v2";

import { hyroxSession, runningSession, strengthSession } from "./fixtures/program-v2";
import { hyrox as hyroxPublished, running, strength } from "./pdf-fixtures";

const EXERCISE_ID = "3f1e2d4c-5b6a-4c7d-8e9f-0a1b2c3d4e5f";
const valid = (content: SessionContent) => {
  const v3 = contentFromV2(content);
  expect(blocksContentSchema.safeParse(v3).error).toBeUndefined();
  return v3;
};

const hyrox = (lines: HyroxLine[], block: Partial<HyroxBlock> = {}) =>
  valid({
    discipline: "hyrox",
    items: [{ id: "b1", kind: "block", format: "circuit", loads: "official", lines, ...block }],
  });
const transition: HyroxLine = { id: "l9", kind: "transition", seconds: 60 };
const firstLine = (lines: HyroxLine[]) => (hyrox(lines).items[0] as Group).items[0];

describe("enveloppe", () => {
  it("garde les id et range l'objectif et le conseil", () => {
    const draft = runningSession({ objective: "Tenir l'allure", coachTip: "Bois bien" });
    const v3 = blocksOfSession(draft);
    expect(v3.items[0]).toMatchObject({
      id: "objective",
      t: "text",
      title: "Objectif",
      lines: ["Tenir l'allure"],
    });
    expect(v3.items.at(-1)).toMatchObject({
      id: "tip",
      t: "text",
      title: "Conseil",
      lines: ["Bois bien"],
    });
    expect(v3.items.slice(1, -1).map((block) => block.id)).toEqual(["e1", "r1", "c1"]);
    expect(blocksContentSchema.safeParse(v3).success).toBe(true);
  });

  it("sans objectif ni conseil, rien n'est ajouté", () => {
    const v3 = blocksOfSession(runningSession({ objective: undefined, coachTip: undefined }));
    expect(v3.items.map((block) => block.id)).toEqual(["e1", "r1", "c1"]);
  });

  it("la discipline devient le sport ; l'hybride devient « Autre · Hybride »", () => {
    expect(valid(runningSession().content).sport).toBe("running");
    expect(valid(strengthSession(EXERCISE_ID).content).sport).toBe("strength");
    expect(valid(hyroxSession().content).sport).toBe("hyrox");
    expect(
      valid({
        discipline: "hybrid",
        items: [{ id: "t1", kind: "text", title: "Bloc", lines: ["5 burpees"] }],
      }),
    ).toMatchObject({ format: "blocks", sport: "other", sportName: "Hybride" });
  });
});

describe("course", () => {
  it("une étape : run devient work, label devient name, cibles recopiées", () => {
    const v3 = valid(runningSession().content);
    expect(v3.items[0]).toEqual({
      id: "e1",
      t: "step",
      role: "warmup",
      measure: { type: "time", seconds: 900 },
      target: { type: "pace", fromSecPerKm: 375, toSecPerKm: 375 },
    });
    expect(v3.items[2]).toMatchObject({
      id: "c1",
      role: "cooldown",
      target: { type: "hr", zone: 2 },
    });
  });

  it("Répéter devient un groupe repeat", () => {
    const group = valid(runningSession().content).items[1] as Group;
    expect(group).toMatchObject({ id: "r1", t: "group", format: "repeat", times: 5 });
    expect(group.items).toMatchObject([
      {
        id: "r1a",
        t: "step",
        role: "work",
        name: "Course rapide",
        measure: { type: "time", seconds: 120 },
      },
      { id: "r1b", t: "step", role: "recovery", name: "Trot" },
    ]);
  });

  it("la plage de FC, le % de VMA et la note restent", () => {
    const v3 = valid({
      discipline: "running",
      items: [
        {
          id: "s1",
          kind: "step",
          role: "run",
          measure: { type: "distance", meters: 1000 },
          target: {
            kind: "pace",
            fromSecPerKm: 240,
            toSecPerKm: 250,
            vmaPercent: { from: 90, to: 95 },
          },
          note: "Bras relâchés",
        },
        {
          id: "s2",
          kind: "step",
          role: "rest",
          measure: { type: "open" },
          target: { kind: "hr", zone: 1, bpmFrom: 110, bpmTo: 125 },
        },
      ],
    });
    expect(v3.items).toEqual([
      {
        id: "s1",
        t: "step",
        role: "work",
        measure: { type: "distance", meters: 1000 },
        target: {
          type: "pace",
          fromSecPerKm: 240,
          toSecPerKm: 250,
          vmaPercent: { from: 90, to: 95 },
        },
        note: "Bras relâchés",
      },
      {
        id: "s2",
        t: "step",
        role: "rest",
        measure: { type: "open" },
        target: { type: "hr", zone: 1, bpmFrom: 110, bpmTo: 125 },
      },
    ]);
  });
});

describe("musculation", () => {
  it("muscu : échauffement en tête, retour au calme à la fin, superset en groupe", () => {
    const v3 = valid(
      strengthSession(EXERCISE_ID, {
        content: {
          ...strengthSession(EXERCISE_ID).content,
          cooldown: "Étirements 5 min",
        } as SessionContent,
      }).content,
    );
    expect(v3.items[0]).toMatchObject({
      id: "warmup",
      t: "text",
      title: "Échauffement",
      lines: ["Mobilité hanches et épaules"],
    });
    expect(v3.items.at(-1)).toMatchObject({
      id: "cooldown",
      t: "text",
      title: "Retour au calme",
      lines: ["Étirements 5 min"],
    });
    expect(v3.items[2]).toMatchObject({
      id: "ss1",
      t: "group",
      format: "superset",
      times: 3,
      restSec: 90,
    });
  });

  it("un exercice : séries recopiées, cue devient note", () => {
    const content = strengthSession(EXERCISE_ID).content;
    if (content.discipline !== "strength") throw new Error("fixture");
    const first = content.items[0];
    if (first.kind !== "exercise") throw new Error("fixture");
    const v3 = valid({ ...content, items: [{ ...first, tempo: "3-1-1", cue: "Dos droit" }] });
    expect(v3.items[1]).toEqual({
      id: "x1",
      t: "exercise",
      exerciseId: EXERCISE_ID,
      name: "Back squat",
      loadMode: "pct",
      sets: [
        { type: "warmup", repsMin: 10, kg: 20 },
        { type: "normal", repsMin: 6, pct: 70, rir: 2 },
        { type: "normal", repsMin: 6, pct: 70, rir: 2 },
      ],
      restSec: 150,
      tempo: "3-1-1",
      note: "Dos droit",
    });
  });

  it("EMOM : minutes et temps de travail", () => {
    const v3 = valid({
      discipline: "strength",
      items: [
        {
          id: "m1",
          kind: "emom",
          minutes: 12,
          workSec: 40,
          exercises: [
            {
              id: "x1",
              kind: "exercise",
              name: "Kettlebell swing",
              loadMode: "kg",
              sets: [{ type: "normal", repsMin: 15, kg: 16 }],
            },
          ],
        },
      ],
    });
    expect(v3.items[0]).toMatchObject({
      id: "m1",
      t: "group",
      format: "emom",
      minutes: 12,
      workSec: 40,
      items: [{ id: "x1", t: "exercise" }],
    });
  });
});

describe("Hyrox : blocs", () => {
  it("circuit : tours, repos, charges officielles", () => {
    expect(hyrox([transition], { rounds: 4, restSec: 90, targetSec: 1500 }).items[0]).toMatchObject(
      {
        id: "b1",
        t: "group",
        format: "circuit",
        times: 4,
        restSec: 90,
        goalSec: 1500,
        loads: "official",
      },
    );
  });

  it("for time, AMRAP et EMOM gardent leur format", () => {
    expect(hyrox([transition], { format: "for_time", timeCapSec: 1200 }).items[0]).toMatchObject({
      format: "fortime",
      timeCapSec: 1200,
    });
    expect(
      hyrox([transition], { format: "amrap", timeCapSec: 900, targetRounds: 5 }).items[0],
    ).toMatchObject({
      format: "amrap",
      timeCapSec: 900,
      goalRounds: 5,
    });
    expect(hyrox([transition], { format: "emom", timeCapSec: 600 }).items[0]).toMatchObject({
      format: "emom",
      timeCapSec: 600,
    });
  });

  it("AMRAP ou EMOM sans limite : le temps cible est sa durée", () => {
    const amrap = hyrox([transition], { format: "amrap", targetSec: 900 }).items[0] as Group;
    expect(amrap).toMatchObject({ format: "amrap", timeCapSec: 900 });
    expect(amrap.goalSec).toBeUndefined();
  });

  it("intervalles : Répéter, une fois par défaut", () => {
    expect(
      hyrox([transition], { format: "intervals", rounds: 6, restSec: 60 }).items[0],
    ).toMatchObject({
      format: "repeat",
      times: 6,
      restSec: 60,
    });
    expect(hyrox([transition], { format: "intervals" }).items[0]).toMatchObject({
      format: "repeat",
      times: 1,
    });
  });

  it("simulation : for time, titrée", () => {
    expect(hyrox([transition], { format: "simulation", targetSec: 4500 }).items[0]).toMatchObject({
      format: "fortime",
      title: "Simulation",
      goalSec: 4500,
    });
    expect(
      hyrox([transition], { format: "simulation", title: "Demi-simulation" }).items[0],
    ).toMatchObject({
      title: "Demi-simulation",
    });
  });

  it("simple avec tours devient Répéter", () => {
    expect(
      hyrox([transition], { format: "simple", title: "Fin", rounds: 3 }).items[0],
    ).toMatchObject({
      t: "group",
      format: "repeat",
      times: 3,
      title: "Fin",
    });
  });

  it("simple sans tours : un titre, puis les lignes à plat", () => {
    expect(hyrox([transition], { format: "simple", title: "Fin" }).items).toMatchObject([
      { id: "b1", t: "text", title: "Fin" },
      { id: "l9", t: "step", role: "rest", name: "Transition" },
    ]);
  });

  it("simple sans tours ni titre : « Bloc », et ses réglages en lignes", () => {
    const [title] = hyrox([transition], {
      format: "simple",
      restSec: 120,
      targetSec: 720,
      timeCapSec: 1200,
      targetRounds: 5,
    }).items;
    expect(title).toEqual({
      id: "b1",
      t: "text",
      title: "Bloc",
      lines: ["Repos 2 min", "Temps cible 12:00", "Limite 20 min", "Objectif 5 tours"],
    });
  });
});

describe("Hyrox : lignes", () => {
  it("run : course à pied, distance, allure, temps cible", () => {
    expect(
      firstLine([{ id: "l1", kind: "run", meters: 1000, paceSecPerKm: 330, targetSec: 330 }]),
    ).toEqual({
      id: "l1",
      t: "step",
      sport: "running",
      role: "work",
      measure: { type: "distance", meters: 1000 },
      target: { type: "pace", fromSecPerKm: 330, toSecPerKm: 330 },
      goalSec: 330,
    });
  });

  it("station officielle : les kilos figés restent", () => {
    const g = hyrox([
      {
        id: "l1",
        kind: "station",
        station: "farmers_carry",
        meters: 200,
        loadSource: "official",
        loadKg: 24,
      },
    ]).items[0] as Group;
    expect(g.items[0]).toMatchObject({
      t: "step",
      role: "work",
      station: "farmers_carry",
      measure: { type: "distance", meters: 200 },
      load: { type: "official", kg: 24 },
    });
  });

  it("station officielle sans kilos encore calculés", () => {
    expect(
      firstLine([
        { id: "l1", kind: "station", station: "sled_push", meters: 25, loadSource: "official" },
      ]),
    ).toMatchObject({
      load: { type: "official" },
    });
  });

  it("station du coach : kilos, répétitions, allure aux 500 m, temps cible, note", () => {
    expect(
      firstLine([
        {
          id: "l1",
          kind: "station",
          station: "wall_balls",
          reps: 50,
          loadSource: "coach",
          loadKg: 6,
          targetSec: 180,
          note: "Sans pause",
        },
      ]),
    ).toEqual({
      id: "l1",
      t: "step",
      role: "work",
      station: "wall_balls",
      measure: { type: "reps", reps: 50 },
      load: { type: "kg", kg: 6 },
      goalSec: 180,
      note: "Sans pause",
    });
    expect(
      firstLine([
        {
          id: "l1",
          kind: "station",
          station: "rowing",
          meters: 1000,
          loadSource: "coach",
          pacePer500m: 120,
        },
      ]),
    ).toMatchObject({ target: { type: "pace500", fromSec: 120, toSec: 120 } });
    expect(
      firstLine([{ id: "l1", kind: "station", station: "sled_pull", loadSource: "coach" }]),
    ).toMatchObject({
      measure: { type: "open" },
    });
  });

  it("station avec mètres ET répétitions : les répétitions en tête de la note", () => {
    expect(
      firstLine([
        {
          id: "l1",
          kind: "station",
          station: "sandbag_lunges",
          meters: 100,
          reps: 40,
          loadSource: "coach",
          note: "Genou au sol",
        },
      ]),
    ).toMatchObject({
      measure: { type: "distance", meters: 100 },
      note: "40 répétitions · Genou au sol",
    });
    expect(
      firstLine([
        {
          id: "l1",
          kind: "station",
          station: "sandbag_lunges",
          meters: 100,
          reps: 40,
          loadSource: "coach",
        },
      ]),
    ).toMatchObject({ note: "40 répétitions" });
  });

  it("ergomètres : SkiErg et rameur en station, Bike en vélo", () => {
    expect(
      firstLine([
        { id: "l1", kind: "erg", machine: "skierg", meters: 500, pacePer500m: 130, targetSec: 130 },
      ]),
    ).toEqual({
      id: "l1",
      t: "step",
      role: "work",
      station: "skierg",
      measure: { type: "distance", meters: 500 },
      target: { type: "pace500", fromSec: 130, toSec: 130 },
      goalSec: 130,
    });
    expect(firstLine([{ id: "l1", kind: "erg", machine: "bike", seconds: 600 }])).toEqual({
      id: "l1",
      t: "step",
      sport: "cycling",
      role: "work",
      name: "Bike",
      measure: { type: "time", seconds: 600 },
    });
    expect(firstLine([{ id: "l1", kind: "erg", machine: "rowing" }])).toMatchObject({
      station: "rowing",
      measure: { type: "open" },
    });
  });

  it("transition : un repos nommé", () => {
    expect(firstLine([transition])).toEqual({
      id: "l9",
      t: "step",
      role: "rest",
      name: "Transition",
      measure: { type: "time", seconds: 60 },
    });
  });

  it("exercice : en kg s'il est chargé, sinon au poids du corps", () => {
    expect(
      firstLine([
        {
          id: "l1",
          kind: "exercise",
          exerciseId: EXERCISE_ID,
          name: "Kettlebell swings",
          reps: 20,
          loadKg: 16,
        },
      ]),
    ).toEqual({
      id: "l1",
      t: "exercise",
      exerciseId: EXERCISE_ID,
      name: "Kettlebell swings",
      loadMode: "kg",
      sets: [{ type: "normal", repsMin: 20, kg: 16 }],
    });
    expect(
      firstLine([{ id: "l1", kind: "exercise", name: "Bear crawl", meters: 20 }]),
    ).toMatchObject({
      loadMode: "bw",
      sets: [{ type: "normal", meters: 20 }],
    });
  });
});

describe("blocs texte", () => {
  it("titre et pastille se rejoignent", () => {
    expect(
      valid({
        discipline: "hybrid",
        items: [
          { id: "t1", kind: "text", title: "Échauffement", badge: "10 min", lines: ["Footing"] },
        ],
      }).items[0],
    ).toEqual({ id: "t1", t: "text", title: "Échauffement · 10 min", lines: ["Footing"] });
  });

  it("avec répétition : un groupe Répéter, puis les autres lignes", () => {
    const v3 = valid({
      discipline: "running",
      items: [
        {
          id: "t1",
          kind: "text",
          title: "Fractionné",
          badge: "6 × 1000 m",
          lines: ["Récup 2 min"],
          repeat: { times: 6, lines: ["1000 m @4:10 min/km"] },
        },
      ],
    });
    expect(v3.items).toEqual([
      {
        id: "t1",
        t: "group",
        format: "repeat",
        times: 6,
        title: "Fractionné · 6 × 1000 m",
        // Les allures réécrites à la règle du 16/11 (capture du 10/12).
        items: [{ id: "t1-r", t: "text", lines: ["1000 m · 4:10 /km"] }],
      },
      { id: "t1-n", t: "text", lines: ["Récup 2 min"] },
    ]);
  });
});

describe("lecture d'une séance enregistrée", () => {
  it("une publication v1 se lit", () => {
    const v1 = {
      title: "Fractionné",
      discipline: "running",
      sessionType: "Fractionné",
      durationMinutes: 50,
      objective: "VMA courte",
      steps: [
        {
          title: "Fractionné",
          badge: "6 × 1000 m",
          lines: ["Récup 2 min"],
          repeat: { times: 6, lines: ["1000 m @4:10 min/km"] },
        },
      ],
      withCoach: { sessionId: EXERCISE_ID },
    };
    const read = readStoredSession(v1)!;
    expect(read).toMatchObject({
      version: 1,
      title: "Fractionné",
      sessionType: "Fractionné",
      durationMinutes: 50,
      athleteCanMove: false,
      coachSessionId: EXERCISE_ID,
    });
    expect(read.content.items[0]).toMatchObject({ id: "objective", title: "Objectif" });
    expect(read.content.items[1]).toMatchObject({
      t: "group",
      format: "repeat",
      times: 6,
      title: "Fractionné · 6 × 1000 m",
    });
  });

  it("une publication v2 se lit, une valeur illisible donne null", () => {
    expect(readStoredSession(running(50))!.version).toBe(2);
    expect(readStoredSession({ schemaVersion: 2, title: "" })).toBeNull();
    expect(readStoredSession(null)).toBeNull();
    expect(readStoredSession("Fractionné")).toBeNull();
  });

  it("une publication v2 garde son jour, son moment et le rendez-vous du coach", () => {
    const published = { ...strength(80), moment: "evening" as const, fixedTime: "18:30" };
    const read = readStoredSession({
      ...published,
      withCoach: { coachSessionId: EXERCISE_ID, date: "2026-12-08" },
    })!;
    expect(read).toMatchObject({
      version: 2,
      fixedDay: published.fixedDay,
      fixedTime: "18:30",
      moment: "evening",
      coachSessionId: EXERCISE_ID,
      coachDate: "2026-12-08",
    });
    expect(
      blocksContentSchema.safeParse(readStoredSession(hyroxPublished(3))!.content).success,
    ).toBe(true);
  });

  it("une publication v3 se lit telle quelle, avec l'objectif et le conseil en blocs", () => {
    const v3 = {
      ...running(50),
      schemaVersion: 3,
      objective: "Allure 10 km",
      coachTip: "Pars prudent",
      content: valid(running(50).content),
    };
    const read = readStoredSession(v3)!;
    expect(read.version).toBe(3);
    expect(read.content.items.map((block) => block.id)).toEqual([
      "objective",
      "s1",
      "r1",
      "s4",
      "tip",
    ]);
    expect(
      readStoredSession({ ...v3, content: { format: "blocks", sport: "running", items: [] } }),
    ).toBeNull();
  });

  it("le titre court est le même depuis la v2 et depuis la lecture", () => {
    const published = strength(80);
    expect(sessionHeadline(published)).toBe(blocksHeadline(readStoredSession(published)!));
  });
});
