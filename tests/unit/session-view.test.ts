import { describe, expect, it } from "vitest";

import { parseProgramSession, upgradeV1Session } from "@/domain/training/program-session";
import {
  formatClock,
  formatMeters,
  formatSeconds,
  sessionHeadline,
  sessionStats,
  sessionSteps,
} from "@/domain/training/session-view";

import { hyroxSession, runningSession, strengthSession, v2 } from "./fixtures/program-v2";
import { hyrox, running, strength } from "./pdf-fixtures";

const EXERCISE = "8a5f1c3e-3a4b-5c6d-8e9f-0a1b2c3d4e5f";

// Séances publiées en v2 (avant la tranche 2, qui publie en blocs) : les valeurs du sportif y sont
// figées comme le faisait l'ancienne publication (Women Open : sled push 102 kg ; FC max 192 : Z2
// = 129-142 bpm). Elles restent en base et doivent rester lisibles.
function frozenV2Hyrox() {
  const session = hyroxSession();
  if (session.content.discipline !== "hyrox") throw new Error("fixture");
  return {
    ...session,
    schemaVersion: 2 as const,
    content: {
      ...session.content,
      items: session.content.items.map((item) =>
        item.kind === "block"
          ? {
              ...item,
              lines: item.lines.map((line) =>
                line.kind === "station" ? { ...line, loadKg: 102 } : line,
              ),
            }
          : item,
      ),
    },
  };
}

function frozenV2Running() {
  const session = runningSession();
  if (session.content.discipline !== "running") throw new Error("fixture");
  return {
    ...session,
    schemaVersion: 2 as const,
    content: {
      ...session.content,
      items: session.content.items.map((item) =>
        item.kind === "step" && item.target?.kind === "hr"
          ? { ...item, target: { ...item.target, bpmFrom: 129, bpmTo: 142 } }
          : item,
      ),
    },
  };
}

describe("formats d'affichage", () => {
  it("écrit les durées, temps cibles et distances comme les écrans", () => {
    expect(formatSeconds(30)).toBe("30 s");
    expect(formatSeconds(240)).toBe("4 min");
    expect(formatSeconds(105)).toBe("1:45 min");
    expect(formatSeconds(4800)).toBe("1 h 20");
    expect(formatSeconds(3600)).toBe("1 h");
    expect(formatClock(4700)).toBe("1:18:20");
    expect(formatClock(1500)).toBe("25:00");
    expect(formatMeters(1000)).toBe("1 km");
    expect(formatMeters(1500)).toBe("1,5 km");
    expect(formatMeters(800)).toBe("800 m");
  });
});

describe("sessionSteps (une info par ligne, format de la v1)", () => {
  it("Running : étapes et « Répéter N fois », lignes lisibles par la page d'une séance", () => {
    const steps = sessionSteps(runningSession());
    expect(steps[0]).toMatchObject({
      title: "Échauffement",
      badge: "15 min",
      lines: ["15 min @6:15 min/km"],
    });
    expect(steps[1]).toMatchObject({
      title: "Répéter 5 fois",
      badge: "5 × 2 min",
      repeat: {
        times: 5,
        lines: ["Course rapide 2 min @5:00–5:10 min/km", "2 min de récupération (trot)"],
      },
    });
    expect(steps[2]?.lines).toEqual(["10 min · Z2"]);
  });
  it("Musculation : échauffement, exercices sur une ligne chacun, superset répété", () => {
    const steps = sessionSteps(strengthSession(EXERCISE));
    expect(steps[0]).toEqual({ title: "Échauffement", lines: ["Mobilité hanches et épaules"] });
    expect(steps[1]?.lines[0]).toBe("Back squat · 2 × 6 · 70 % · repos 2:30");
    expect(steps[2]).toMatchObject({
      title: "Superset",
      badge: "3 tours",
      lines: ["Repos 1:30 min en fin de tour"],
      repeat: { times: 3, lines: ["Pompes · 12", "Tirage bûcheron unilatéral · 10 · 14 kg"] },
    });
  });
  it("Hyrox : bloc en tours, station avec sa charge une fois figée", () => {
    // Une ANCIENNE publication v2 (avant la tranche 2) : la charge officielle y était figée en kg.
    const steps = sessionSteps(frozenV2Hyrox());
    expect(steps[0]).toMatchObject({
      title: "Circuit",
      badge: "5 tours",
      lines: ["Repos 1 min entre les tours"],
      repeat: {
        times: 5,
        lines: ["Run 600 m @5:45 min/km", "Sled push 25 m · 102 kg", "Transition 30 s"],
      },
    });
  });
});

describe("parseProgramSession (v1 et v2)", () => {
  it("lit une séance v2 publiée dans la forme des écrans", () => {
    // Une ANCIENNE publication v2 (avant la tranche 2), telle qu'enregistrée en base.
    const display = parseProgramSession(JSON.parse(JSON.stringify(frozenV2Running())));
    expect(display).toMatchObject({
      title: "Endurance rapide",
      discipline: "running",
      sessionType: "Fractionné",
      durationMinutes: 45,
      coachTips: "Garde les 2 min de trot vraiment lentes.",
    });
    // FC max connue : la plage en bpm de la zone est figée à la publication.
    expect(display?.steps[2]?.lines).toEqual(["10 min · Z2 · 129-142 bpm"]);
  });
  it("écarte une séance v2 mal formée", () => {
    expect(parseProgramSession({ schemaVersion: 2, title: "Incomplète" })).toBeNull();
  });
  it("reprend une séance v1 sans perte (blocs texte) et la relit à l'identique", () => {
    const v1 = {
      title: "Circuit Hyrox",
      discipline: "hyrox" as const,
      sessionType: "Circuit",
      durationMinutes: 60,
      objective: "Enchaîner course et stations",
      steps: [
        {
          title: "Échauffement",
          badge: "10 min",
          short: "10 min échauffement",
          lines: ["Footing léger"],
        },
        {
          title: "Circuit",
          badge: "3 tours",
          lines: [],
          repeat: { times: 3, lines: ["Run 1 km @5:15 min/km", "Sled push 25 m"] },
        },
      ],
      withCoach: { sessionId: "ca000000-0000-4000-8000-000000000002" },
    };
    const upgraded = v2(
      upgradeV1Session(v1, "s1-4", {
        coachSessionId: "ca000000-0000-4000-8000-000000000002",
        date: "2026-10-31",
        time: "10:00",
      }),
    );
    expect(upgraded.content.discipline).toBe("hyrox");
    const published = { schemaVersion: 2, ...upgraded };
    const display = parseProgramSession(JSON.parse(JSON.stringify(published)));
    expect(display?.steps.map((step) => step.title)).toEqual(["Échauffement", "Circuit"]);
    expect(display?.steps[1]?.repeat).toEqual(v1.steps[1]?.repeat);
    expect(display?.withCoach).toEqual(v1.withCoach);
  });
});

describe("durée d'une séance en minutes, toutes disciplines (recette du 11/11/2026)", () => {
  it("une séance d'une heure s'écrit « 60 min », jamais « 1 h »", () => {
    const strengthHour = strength(40);
    const hyroxLong = { ...hyrox(3), durationMinutes: 75 };
    expect(sessionHeadline(hyroxLong)).not.toMatch(/\d h\b/);
    expect(sessionStats(strengthHour).find((stat) => stat.label === "Durée")?.value).toBe(
      "≈ 60 min",
    );
    expect(sessionStats(hyroxLong).find((stat) => stat.label === "Durée")?.value).toBe("≈ 75 min");
  });
});

// Le même titre court partout (programme en blocs, tranche 1) : la durée enregistrée, puis la distance
// estimée ; jamais d'allure « @ ».
describe("résumé d'une séance de course : la durée et la distance estimée", () => {
  it("« ≈ 50 min · 8,3 km »", () => {
    const headline = sessionHeadline(running(50));
    expect(headline).toBe("≈ 50 min · 8,3 km");
    expect(headline).not.toContain("@");
  });
  // Relecture finale de la tranche 2 : la carte d'une séance vidée disait « ≈ 30 min ».
  it("une séance vidée : « Séance vide. », pas une durée", () => {
    const empty = { format: "blocks" as const, sport: "running" as const, items: [] };
    expect(sessionHeadline({ content: empty, durationMinutes: 30 })).toBe("Séance vide.");
  });
});

// Recette du 19/11 : une séance de musculation d'avant l'éditeur (v1, blocs texte) affichait deux
// « Échauffement » et deux « Retour au calme » (le champ de la séance, vide, et le bloc texte) et
// « 0 exercice / 0 série ». La reprise remplit les champs de la séance ; les chiffres comptent les blocs.
describe("séance de musculation reprise de la v1", () => {
  const v1 = {
    title: "Remise en forme",
    discipline: "strength" as const,
    sessionType: "Force",
    durationMinutes: 60,
    steps: [
      { title: "Échauffement", badge: "10 min", lines: ["Cardio léger et mobilité"] },
      {
        title: "Circuit",
        badge: "4 tours",
        lines: [],
        repeat: { times: 4, lines: ["10 squats au poids du corps", "10 pompes inclinées"] },
      },
      { title: "Retour au calme", badge: "5 min", lines: ["Étirements doux"] },
    ],
  };

  it("l'échauffement et le retour au calme vont dans leurs champs, sans doublon", () => {
    const upgraded = v2(upgradeV1Session(v1, "s1-1"));
    if (upgraded.content.discipline !== "strength") throw new Error("musculation attendue");
    expect(upgraded.content.warmup).toBe("10 min · Cardio léger et mobilité");
    expect(upgraded.content.cooldown).toBe("5 min · Étirements doux");
    expect(upgraded.content.items).toHaveLength(1);
    expect(upgraded.content.items[0]).toMatchObject({ kind: "text", title: "Circuit" });
    const display = parseProgramSession(
      JSON.parse(JSON.stringify({ schemaVersion: 2, ...upgraded })),
    );
    expect(display?.steps.map((step) => step.title)).toEqual([
      "Échauffement",
      "Circuit",
      "Retour au calme",
    ]);
  });

  it("un bloc « Échauffement » au milieu de la séance reste un bloc (l'ordre ne change pas)", () => {
    const [warmup, circuit, cooldown] = v1.steps;
    const upgraded = v2(upgradeV1Session({ ...v1, steps: [circuit!, warmup!, cooldown!] }, "s1-1"));
    if (upgraded.content.discipline !== "strength") throw new Error("musculation attendue");
    expect(upgraded.content.warmup).toBeUndefined();
    expect(upgraded.content.items.map((item) => (item.kind === "text" ? item.title : ""))).toEqual([
      "Circuit",
      "Échauffement",
    ]);
  });

  it("sans exercice structuré : ni « 0 exercice » ni « 0 série », la durée seule", () => {
    const upgraded = v2(upgradeV1Session(v1, "s1-1"));
    expect(sessionHeadline(upgraded)).toBe("≈ 60 min");
    expect(sessionStats(upgraded)).toEqual([{ label: "Durée", value: "≈ 60 min" }]);
  });
});
