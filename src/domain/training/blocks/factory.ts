import { HYROX_STATION_RULES, hyroxStationLabels } from "../hyrox-official";
import type { AimDefaults } from "../program-plan";
import type { HyroxStation } from "../session-ids";
import { newBlockId } from "./edit";
import {
  sportLabels,
  type Block,
  type BlockSet,
  type Exercise,
  type Group,
  type Sport,
  type Step,
  type Target,
} from "./schema";

// Les blocs que « Ajouter » fabrique (maquette : INSERTS, libMake, insertLine), avec leurs valeurs
// par défaut : tout reste modifiable dans l'éditeur.

export type InsertKind =
  | "step"
  | "warmup"
  | "cooldown"
  | "recovery"
  | "repeat"
  | "exercise"
  | "superset"
  | "triset"
  | "circuit"
  | "emom"
  | "amrap"
  | "fortime"
  | "text";

export const INSERTS: { kind: InsertKind; icon: string; label: string; description: string }[] = [
  { kind: "step", icon: "plus", label: "Étape", description: "Course ou sport, durée ou distance" },
  { kind: "warmup", icon: "flame", label: "Échauffement", description: "15 min en zone 1" },
  { kind: "recovery", icon: "pause", label: "Récupération", description: "2 min" },
  {
    kind: "repeat",
    icon: "repeat",
    label: "Répétition",
    description: "Un bloc répété ; on peut en mettre un dans un autre",
  },
  {
    kind: "exercise",
    icon: "dumbbell",
    label: "Exercice",
    description: "Séries, répétitions, charge, repos",
  },
  { kind: "superset", icon: "link-2", label: "Superset", description: "2 exercices enchaînés" },
  { kind: "triset", icon: "link-2", label: "Triset", description: "3 exercices enchaînés" },
  { kind: "circuit", icon: "rotate-cw", label: "Circuit", description: "Des tours d'exercices" },
  { kind: "emom", icon: "timer", label: "EMOM", description: "Chaque minute, pendant…" },
  { kind: "amrap", icon: "timer", label: "AMRAP", description: "Le plus de tours possible en…" },
  { kind: "fortime", icon: "timer", label: "For time", description: "Le plus vite possible" },
  { kind: "text", icon: "sticky-note", label: "Note", description: "Une consigne, un conseil" },
];

// L'interface ouvre d'abord le choix des exercices (2 pour un superset, 3 pour un triset).
export const NEEDS_EXERCISES: ReadonlySet<InsertKind> = new Set<InsertKind>([
  "exercise",
  "superset",
  "triset",
  "circuit",
  "emom",
  "amrap",
  "fortime",
]);

export type PickedExercise = { exerciseId?: string; name: string; timed?: boolean };
export type InsertContext = { sport: Sport; sportName?: string; aims: AimDefaults };

export const SPORT_CHOICES: { sport: Sport; label: string }[] = (
  ["running", "strength", "hyrox", "cycling", "swimming", "rope", "mobility", "walking"] as const
).map((sport) => ({ sport, label: sportLabels[sport] }));

// Un exercice sans choix : le même nom que la séance vide (avertissement de publication).
const BLANK_EXERCISE: PickedExercise = { name: "Exercice à choisir" };

const pace = (secPerKm: number): Target => ({
  type: "pace",
  fromSecPerKm: secPerKm,
  toSecPerKm: secPerKm,
});
const zone = (value: number): Target => ({ type: "hr", zone: value });
const minutes = (count: number) => ({ type: "time" as const, seconds: count * 60 });

// Course à pied pour Running, Hyrox et Musculation ; sinon une étape du sport de la séance.
const runs = (sport: Sport) => sport === "running" || sport === "hyrox" || sport === "strength";

function runStep(ctx: InsertContext, measure: Step["measure"], atPace: number, hrZone: number) {
  const step: Step = {
    id: newBlockId(),
    t: "step",
    role: "work",
    ...(ctx.sport === "running" ? {} : { sport: "running" as const }),
    measure,
    target: ctx.aims.running === "hr" ? zone(hrZone) : pace(atPace),
  };
  return step;
}

export function sportStep(sport: Sport, sportName?: string): Step {
  return {
    id: newBlockId(),
    t: "step",
    role: "work",
    sport,
    ...(sportName ? { name: sportName.slice(0, 60) } : {}),
    measure: minutes(30),
    target: zone(2),
  };
}

export function stationStep(station: HyroxStation): Step {
  const rule = HYROX_STATION_RULES[station];
  return {
    id: newBlockId(),
    t: "step",
    role: "work",
    sport: "hyrox",
    station,
    name: hyroxStationLabels[station],
    measure:
      rule.reps !== undefined
        ? { type: "reps", reps: rule.reps }
        : { type: "distance", meters: rule.meters ?? 100 },
    ...(rule.loadKg ? { load: { type: "official" as const } } : {}),
  };
}

const recoveryStep = (seconds: number): Step => ({
  id: newBlockId(),
  t: "step",
  role: "recovery",
  name: "Récup",
  measure: { type: "time", seconds },
});

// Un exercice de la bibliothèque (tranche 3) : 3 séries de 10 et 90 s de repos ; dans un superset, un
// circuit ou un EMOM, une seule série et pas de repos (le groupe compte les tours).
export function exerciseBlock(
  picked: PickedExercise,
  ctx: InsertContext,
  inRounds: boolean,
): Exercise {
  return inRounds ? exercise(picked, ctx, 1, false) : exercise(picked, ctx, 3, true);
}

function exercise(picked: PickedExercise, ctx: InsertContext, sets: number, rest: boolean) {
  const pct = ctx.aims.strength === "pct" && !picked.timed;
  const set: BlockSet = {
    type: "normal",
    ...(picked.timed ? { seconds: 45 } : { repsMin: 10 }),
    ...(pct ? { pct: 70 } : {}),
  };
  const block: Exercise = {
    id: newBlockId(),
    t: "exercise",
    ...(picked.exerciseId ? { exerciseId: picked.exerciseId } : {}),
    name: picked.name.slice(0, 80),
    loadMode: pct ? "pct" : "kg",
    sets: Array.from({ length: sets }, () => ({ ...set })),
    ...(rest ? { restSec: 90 } : {}),
  };
  return block;
}

function roundsGroup(
  format: Group["format"],
  settings: Partial<Group>,
  picked: PickedExercise[],
  ctx: InsertContext,
): Group {
  const chosen = picked.length > 0 ? picked : [BLANK_EXERCISE];
  return {
    id: newBlockId(),
    t: "group",
    format,
    ...settings,
    items: chosen.map((item) => exercise(item, ctx, 1, false)),
  };
}

export function makeInsert(
  kind: InsertKind,
  ctx: InsertContext,
  picked: PickedExercise[] = [],
  text?: string,
): Block[] {
  const running = runs(ctx.sport);
  switch (kind) {
    case "step":
      return [
        running
          ? runStep(ctx, minutes(10), 345, 2)
          : { ...sportStep(ctx.sport, ctx.sportName), measure: minutes(10) },
      ];
    case "warmup": {
      const base = running ? runStep(ctx, minutes(15), 390, 1) : sportStep(ctx.sport);
      return [
        {
          ...base,
          role: "warmup",
          name: "Échauffement",
          measure: minutes(15),
          ...(running ? {} : { target: zone(1) }),
        },
      ];
    }
    case "cooldown": {
      const base = running ? runStep(ctx, minutes(10), 390, 1) : sportStep(ctx.sport);
      return [
        {
          ...base,
          role: "cooldown",
          name: "Retour au calme",
          measure: minutes(10),
          ...(running ? {} : { target: zone(1) }),
        },
      ];
    }
    case "recovery":
      return [recoveryStep(120)];
    case "repeat": {
      const first = picked[0];
      const items: Block[] =
        ctx.sport === "strength" && first
          ? [exercise(first, ctx, 1, false)]
          : running
            ? [runStep(ctx, { type: "distance", meters: 400 }, 270, 4), recoveryStep(60)]
            : [
                { ...sportStep(ctx.sport, ctx.sportName), measure: minutes(5), target: zone(4) },
                recoveryStep(180),
              ];
      return [
        {
          id: newBlockId(),
          t: "group",
          format: "repeat",
          times: ctx.sport === "strength" && first ? 3 : 4,
          items,
        },
      ];
    }
    case "exercise":
      return (picked.length > 0 ? picked : [BLANK_EXERCISE]).map((item) =>
        exercise(item, ctx, 3, true),
      );
    case "superset":
    case "triset":
      return [roundsGroup("superset", { times: 3, restSec: 90 }, picked, ctx)];
    case "circuit":
      return [roundsGroup("circuit", { times: 3, restSec: 60 }, picked, ctx)];
    case "emom":
      return [roundsGroup("emom", { minutes: 12 }, picked, ctx)];
    case "amrap":
      return [roundsGroup("amrap", { minutes: 15 }, picked, ctx)];
    case "fortime":
      return [roundsGroup("fortime", {}, picked, ctx)];
    case "text": {
      const lines = (text ?? "")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 20)
        .map((line) => line.slice(0, 1000));
      return lines.length > 0 ? [{ id: newBlockId(), t: "text", lines }] : [];
    }
  }
}
