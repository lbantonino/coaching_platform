import { describe, expect, it } from "vitest";

import { blockCards, blockLines, type GroupCard } from "@/domain/training/blocks/cards";
import { contentFromV2, readStoredSession } from "@/domain/training/blocks/from-v2";
import type {
  Block,
  Exercise,
  Group,
  SessionContentV3,
  Step,
} from "@/domain/training/blocks/schema";
import type { TextBlock } from "@/domain/training/session-v2";

const content = (items: Block[]): SessionContentV3 => ({
  format: "blocks",
  sport: "running",
  items,
});
const strength = (items: Block[]): SessionContentV3 => ({
  format: "blocks",
  sport: "strength",
  items,
});
const run = (id: string, meters: number, paceSec: number): Step => ({
  id,
  t: "step",
  role: "work",
  measure: { type: "distance", meters },
  target: { type: "pace", fromSecPerKm: paceSec, toSecPerKm: paceSec },
});
const recovery = (id: string, seconds: number): Step => ({
  id,
  t: "step",
  role: "recovery",
  measure: { type: "time", seconds },
});
const repeat = (id: string, times: number, items: Block[]): Group => ({
  id,
  t: "group",
  format: "repeat",
  times,
  items,
});
const warmup = (seconds: number, zone: number): Step => ({
  id: "w",
  t: "step",
  role: "warmup",
  measure: { type: "time", seconds },
  target: { type: "hr", zone },
});
const cooldown = (seconds: number): Step => ({
  id: "c",
  t: "step",
  role: "cooldown",
  measure: { type: "time", seconds },
});
const lift = (id: string, name: string): Exercise => ({
  id,
  t: "exercise",
  name,
  loadMode: "kg",
  sets: [{ type: "normal", repsMin: 8, kg: 60 }],
});
const squat = (id: string) => lift(id, "Squat");
const row = (id: string) => lift(id, "Rowing");
const superset = (id: string, times: number, restSec: number, items: Block[]): Group => ({
  id,
  t: "group",
  format: "superset",
  times,
  restSec,
  items,
});
const text = (id: string, title: string, lines: string[]): TextBlock => ({
  id,
  kind: "text",
  title,
  lines,
});

describe("blockCards", () => {
  it("une carte par étape : nom, lignes, dessous, rôle et chemin", () => {
    expect(blockCards(content([warmup(900, 2), run("s1", 1000, 250), recovery("r1", 90)]))).toEqual(
      [
        {
          kind: "card",
          role: "warmup",
          title: "Échauffement",
          lines: ["15 min · Z2"],
          sub: [],
          path: ["w"],
        },
        {
          kind: "card",
          role: "work",
          title: "Course à pied",
          lines: ["1000 m · 4:10 /km"],
          sub: [],
          path: ["s1"],
        },
        { kind: "card", role: "rest", title: "Récup", lines: ["1 min 30"], sub: [], path: ["r1"] },
      ],
    );
  });

  it("répétition dans une répétition : des groupes imbriqués", () => {
    const cards = blockCards(
      content([repeat("g1", 3, [repeat("g2", 4, [run("s1", 400, 90)]), recovery("r1", 180)])]),
    );
    expect(cards[0]).toMatchObject({ kind: "group", title: "Répéter", aside: "×3", path: ["g1"] });
    expect((cards[0] as GroupCard).cards[0]).toMatchObject({
      kind: "group",
      aside: "×4",
      path: ["g1", "g2"],
    });
    expect(((cards[0] as GroupCard).cards[0] as GroupCard).cards[0]).toMatchObject({
      title: "400 m",
      path: ["g1", "g2", "s1"],
    });
  });

  it("superset : la carte Repos ferme le groupe", () => {
    const g = blockCards(strength([superset("ss", 4, 90, [squat("a"), row("b")])]))[0] as GroupCard;
    expect(g).toMatchObject({ title: "Superset", aside: "4 séries" });
    expect(g.cards[0]).toMatchObject({ title: "Squat", lines: ["8 reps · 60 kg"], sub: [] });
    expect(g.cards.at(-1)).toMatchObject({
      role: "rest",
      title: "Repos",
      lines: ["1 min 30 / série"],
    });
  });

  it("Répéter avec repos entre les séries : le repos en bas du groupe, sans carte", () => {
    const g = blockCards(
      content([{ ...repeat("g", 4, [run("s", 400, 250)]), restSec: 120, skipLastRest: true }]),
    )[0] as GroupCard;
    expect(g.cards).toHaveLength(1);
    expect(g).toMatchObject({ sub: "sans la dernière récup", footer: "Repos 2 min / série" });
  });

  it("un exercice lié garde son lien vers la Bibliothèque ; les maxes donnent les kilos", () => {
    const id = "3f1e2d4c-5b6a-4c7d-8e9f-0a1b2c3d4e5f";
    const pct: Exercise = {
      id: "x",
      t: "exercise",
      exerciseId: id,
      name: "Squat",
      loadMode: "pct",
      sets: [{ type: "normal", repsMin: 5, pct: 70 }],
    };
    expect(blockCards(strength([pct]), { maxes: { [id]: 86 } })[0]).toMatchObject({
      exerciseId: id,
      lines: ["1 série · 5 reps · 70 % max (≈ 60 kg)"],
    });
  });

  it("blocs texte : titre ou rien, rôle d'après le titre", () => {
    const cards = blockCards(
      strength([
        { id: "warmup", t: "text", title: "Échauffement", lines: ["Mobilité"] },
        { id: "n", t: "text", lines: ["Bois entre les séries"] },
        { id: "cooldown", t: "text", title: "Retour au calme", lines: ["Étirements"] },
      ]),
    );
    expect(cards.map((card) => card.kind === "card" && [card.role, card.title])).toEqual([
      ["warmup", "Échauffement"],
      ["work", ""],
      ["cooldown", "Retour au calme"],
    ]);
  });

  it("Hyrox : la catégorie de la séance donne la charge officielle", () => {
    const farmers: Step = {
      id: "f",
      t: "step",
      role: "work",
      station: "farmers_carry",
      measure: { type: "distance", meters: 200 },
      load: { type: "official" },
    };
    expect(
      blockCards({
        format: "blocks",
        sport: "hyrox",
        hyroxDivision: "women_open",
        items: [farmers],
      })[0],
    ).toMatchObject({ title: "Farmers carry", lines: ["200 m · 2 × 16 kg"] });
  });

  it("séance v1 : les allures écrites comme les applications de sport, en minutes", () => {
    const read = readStoredSession({
      title: "Fractionné",
      discipline: "running",
      sessionType: "Fractionné",
      durationMinutes: 90,
      steps: [
        {
          title: "Échauffement",
          badge: "20 min",
          lines: ["20 min @6:00 min/km, allure progressive"],
        },
        { title: "Sortie longue", lines: ["1 h 30 en aisance"] },
        {
          title: "Bloc principal",
          lines: [],
          repeat: { times: 5, lines: ["4 min @4:55 min/km", "SkiErg 500 m @2:10 min/500 m"] },
        },
      ],
    })!;
    const [warm, long, main] = blockCards(read.content);
    expect(warm).toMatchObject({
      role: "warmup",
      title: "Échauffement · 20 min",
      lines: ["20 min · 6:00 /km, allure progressive"],
    });
    expect(long).toMatchObject({ lines: ["90 min en aisance"] });
    expect((main as GroupCard).cards[0]).toMatchObject({
      lines: ["4 min · 4:55 /km", "SkiErg 500 m · 2:10 /500 m"],
    });
  });
});

describe("blockLines", () => {
  it("séance en texte seul : une ligne par bloc", () => {
    const lines = blockLines(
      contentFromV2({ discipline: "hybrid", items: [text("t1", "Footing", ["40 min facile"])] }),
    );
    expect(lines).toEqual([
      { kind: "line", exercise: false, parts: [{ text: "40 min facile", tone: "plain" }] },
    ]);
  });

  it("texte seul : un bloc sans ligne donne son titre ; objectif et conseil n'ont pas de ligne", () => {
    const lines = blockLines({
      format: "blocks",
      sport: "other",
      sportName: "Hybride",
      items: [
        { id: "objective", t: "text", title: "Objectif", lines: ["Tenir"] },
        { id: "t1", t: "text", title: "Mobilité", lines: [] },
        { id: "tip", t: "text", title: "Conseil", lines: ["Bois"] },
      ],
    });
    expect(lines).toEqual([
      { kind: "line", exercise: false, parts: [{ text: "Mobilité", tone: "plain" }] },
    ]);
  });

  it("texte seul avec une répétition v1 : la répétition et ses lignes", () => {
    const lines = blockLines(
      contentFromV2({
        discipline: "running",
        items: [
          {
            id: "t1",
            kind: "text",
            title: "Fractionné",
            lines: [],
            repeat: { times: 6, lines: ["400 m @4:10 min/km"] },
          },
        ],
      }),
    );
    expect(lines).toEqual([
      {
        kind: "repeat",
        times: 6,
        lines: [{ exercise: false, parts: [{ text: "400 m · 4:10 /km", tone: "plain" }] }],
      },
    ]);
  });

  it("lignes courtes d'un fractionné", () => {
    const lines = blockLines(
      content([
        warmup(900, 2),
        repeat("g", 6, [run("s", 1000, 250), recovery("r", 90)]),
        cooldown(600),
      ]),
    );
    expect(lines[0]).toEqual({
      kind: "line",
      exercise: true,
      parts: [
        { text: "15 min", tone: "strong" },
        { text: " Z2", tone: "plain" },
      ],
    });
    expect(lines[1]).toEqual({
      kind: "repeat",
      times: 6,
      lines: [
        {
          exercise: true,
          parts: [
            { text: "1000 m", tone: "strong" },
            { text: " à 4:10 /km", tone: "plain" },
          ],
        },
        {
          exercise: false,
          parts: [
            { text: "récup ", tone: "plain" },
            { text: "1 min 30", tone: "strong" },
          ],
        },
      ],
    });
    expect(lines).toHaveLength(3);
  });

  it("muscu : superset en groupe court ; texte ignoré", () => {
    const lines = blockLines(
      strength([
        { id: "warmup", t: "text", title: "Échauffement", lines: ["Mobilité"] },
        superset("ss", 4, 90, [squat("a"), row("b")]),
      ]),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      kind: "group",
      label: "Superset 4 séries",
      lines: [
        { exercise: true, parts: [{ text: "Squat 8 reps", tone: "strong" }] },
        { exercise: true, parts: [{ text: "Rowing 8 reps", tone: "strong" }] },
      ],
    });
  });

  // Revue finale I3 : un bloc texte à côté d'étapes garde sa première ligne (comme avant la v3).
  it("course avec un bloc texte « Gammes » : sa première ligne reste sur la carte", () => {
    const lines = blockLines(
      content([
        warmup(900, 2),
        {
          id: "g1",
          t: "text",
          title: "Gammes",
          lines: ["Montées de genoux 2 × 20 m", "Talons-fesses"],
        },
        run("s", 1000, 250),
      ]),
    );
    expect(lines).toHaveLength(3);
    expect(lines[1]).toEqual({
      kind: "line",
      exercise: false,
      parts: [{ text: "Montées de genoux 2 × 20 m", tone: "plain" }],
    });
  });

  it("muscu : un bloc texte « Gainage » à côté d'un exercice reste ; l'échauffement non", () => {
    const lines = blockLines(
      strength([
        { id: "warmup", t: "text", title: "Échauffement", lines: ["Mobilité"] },
        squat("a"),
        { id: "t2", t: "text", title: "Gainage", lines: ["Planche 45 s"] },
      ]),
    );
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatchObject({ kind: "line", parts: [{ text: "Planche 45 s" }] });
  });

  it("Hyrox : le titre seul d'un ancien bloc simple n'ajoute pas de ligne (sa course suit)", () => {
    const session = blockLines({
      format: "blocks",
      sport: "hyrox",
      items: [{ id: "b1", t: "text", title: "Échauffement", lines: [] }, run("l1", 1000, 360)],
    });
    expect(session).toHaveLength(1);
  });

  it("EMOM et for time : leur étiquette", () => {
    const emom: Group = { id: "e", t: "group", format: "emom", minutes: 12, items: [squat("a")] };
    const simulation: Group = {
      id: "f",
      t: "group",
      format: "fortime",
      title: "Simulation",
      timeCapSec: 5400,
      items: [squat("b")],
    };
    const lines = blockLines(strength([emom, simulation]));
    expect(lines.map((line) => line.kind === "group" && line.label)).toEqual([
      "EMOM 12 min",
      "Simulation",
    ]);
  });

  it("for time 3 tours : l'étiquette garde les tours", () => {
    const rounds: Group = {
      id: "r",
      t: "group",
      format: "fortime",
      times: 3,
      timeCapSec: 1200,
      items: [squat("c")],
    };
    const [line] = blockLines(strength([rounds]));
    expect(line).toMatchObject({ kind: "group", label: "For time 3 tours" });
  });
});

// Règle d'Antonino (16/11) : une allure s'écrit « 5:30 /km », jamais « min/km », même dans une ligne
// écrite à la main sans « @ » (l'ancienne relecture la convertissait aussi).
describe("lignes écrites : l'allure sans « min/km »", () => {
  it("« à 4:40 min/km » devient « à 4:40 /km », « 2:10 min/500 m » devient « 2:10 /500 m »", () => {
    const content: SessionContentV3 = {
      format: "blocks",
      sport: "running",
      items: [
        {
          id: "t",
          t: "text",
          title: "Séries",
          lines: ["5 répétitions de 5 min à 4:40 min/km", "Rameur 500 m en 2:10 min/500 m"],
        },
      ],
    };
    const [card] = blockCards(content);
    expect(card?.kind === "card" ? card.lines : []).toEqual([
      "5 répétitions de 5 min à 4:40 /km",
      "Rameur 500 m en 2:10 /500 m",
    ]);
  });

  // Revue finale (mineur 5, remonté) : « jamais @ », même sans unité écrite (« 20 min @4:55 »).
  it("« 20 min @4:55 » devient « 20 min · 4:55 » sur la carte repliée", () => {
    const [line] = blockLines({
      format: "blocks",
      sport: "running",
      items: [{ id: "t", t: "text", title: "Tempo", lines: ["20 min @4:55"] }],
    });
    expect(line).toMatchObject({ kind: "line", parts: [{ text: "20 min · 4:55" }] });
  });
});
