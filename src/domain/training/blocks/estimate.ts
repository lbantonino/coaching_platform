import type { Block, BlockSet, Exercise, SessionContentV3, Sport, Step, Target } from "./schema";

// Durée et distances estimées d'une séance en blocs, d'après estimate() de la maquette validée
// (docs/design/maquettes/2026-11-29-programme-en-blocs/_src/core.js).

export type BlocksEstimate = {
  seconds: number;
  // Mètres de course à pied (étapes de course, récups en distance).
  runMeters: number;
  // Mètres des autres sports (vélo, natation…), hors stations Hyrox.
  meters: Partial<Record<Sport, number>>;
  exercises: number;
};

type Athlete = { vmaKmh?: number };

const DEFAULT_VMA_KMH = 15;
const DEFAULT_PACE = 360;
// % de VMA d'une zone de FC (Z1 à Z5).
const ZONE_VMA: Record<number, number> = { 1: 62, 2: 70, 3: 82, 4: 90, 5: 97 };
// % de VMA des allures nommées, d'après DEFAULT_PACE_ZONES (vma.ts) ; « semi » avant « marathon ».
const NAMED_VMA: [RegExp, number][] = [
  [/endurance|facile/, 70],
  [/semi/, 85],
  [/marathon/, 80],
  [/seuil/, 85],
  [/10 ?km/, 90],
  [/5 ?km/, 95],
];
// Mètres par seconde.
const SPEED: Partial<Record<Sport, number>> = {
  cycling: 25 / 3.6,
  swimming: 100 / 120,
  walking: 5 / 3.6,
};
const STATION_SPEED: Partial<Record<string, number>> = { rowing: 500 / 125, skierg: 500 / 130 };
const OTHER_SPEED = 0.9;
// Formats « en tours » : une série par tour, repos court par défaut.
const ROUND_FORMATS = new Set(["superset", "circuit", "emom", "amrap", "fortime"]);

// Secondes par kilomètre d'une étape de course.
function paceOf(target: Target | undefined, vmaKmh: number): number {
  const atPercent = (percent: number) => 3600 / (vmaKmh * (percent / 100));
  switch (target?.type) {
    case "pace":
      return (target.fromSecPerKm + target.toSecPerKm) / 2;
    case "vma":
      return atPercent((target.from + target.to) / 2);
    case "hr":
      return target.zone ? atPercent(ZONE_VMA[target.zone]) : DEFAULT_PACE;
    case "named": {
      const name = target.name.toLocaleLowerCase("fr");
      const found = NAMED_VMA.find(([pattern]) => pattern.test(name));
      return found ? atPercent(found[1]) : DEFAULT_PACE;
    }
    default:
      return DEFAULT_PACE;
  }
}

// Allure (s/km) d'une cible qui en donne une (allure, % VMA, zone de FC, allure nommée) ; sinon null.
// Sans VMA connue : 15 km/h, comme l'estimation de la séance.
export function targetPace(target: Target | undefined, vmaKmh?: number | null): number | null {
  if (!target) return null;
  const vma = vmaKmh ?? DEFAULT_VMA_KMH;
  switch (target.type) {
    case "pace":
    case "vma":
      return paceOf(target, vma);
    case "hr":
      return target.zone ? paceOf(target, vma) : null;
    case "named": {
      const name = target.name.toLocaleLowerCase("fr");
      return NAMED_VMA.some(([pattern]) => pattern.test(name)) ? paceOf(target, vma) : null;
    }
    default:
      return null;
  }
}

function setWork(set: BlockSet | undefined): number {
  if (set?.seconds !== undefined) return set.seconds;
  if (set?.meters !== undefined) return set.meters / 1.2;
  const reps = set?.repsMin !== undefined ? (set.repsMin + (set.repsMax ?? set.repsMin)) / 2 : 10;
  return reps * 3.5;
}

function exerciseSeconds(exercise: Exercise, inRounds: boolean): number {
  const rest = exercise.restSec ?? (inRounds ? 15 : 75);
  if (inRounds) return setWork(exercise.sets[0]) + rest;
  const work = exercise.sets.reduce((sum, set) => sum + setWork(set), 0);
  return work + (exercise.sets.length - 1) * rest;
}

function empty(): BlocksEstimate {
  return { seconds: 0, runMeters: 0, meters: {}, exercises: 0 };
}

function add(total: BlocksEstimate, part: BlocksEstimate, times = 1, withDistances = true): void {
  total.seconds += part.seconds * times;
  total.exercises += part.exercises;
  if (!withDistances) return;
  total.runMeters += part.runMeters * times;
  for (const [sport, meters] of Object.entries(part.meters) as [Sport, number][]) {
    total.meters[sport] = (total.meters[sport] ?? 0) + meters * times;
  }
}

function stepEstimate(step: Step, sport: Sport, athlete: Athlete, total: BlocksEstimate): void {
  const { measure } = step;
  const sets = step.sets ?? 1;
  const effective = step.sport ?? sport;
  const resting = step.role === "recovery" || step.role === "rest";
  if (measure.type === "open") return;
  if (measure.type === "reps") return void (total.seconds += measure.reps * 3 * sets);
  if (measure.type === "count") return void (total.seconds += measure.count * 25 * sets);
  if (resting) {
    if (measure.type === "time") return void (total.seconds += measure.seconds * sets);
    const pace = step.name?.toLocaleLowerCase("fr").includes("march") ? 720 : 450;
    total.seconds += (measure.meters / 1000) * pace * sets;
    total.runMeters += measure.meters * sets;
    return;
  }
  if (effective === "running") {
    const pace = paceOf(step.target, athlete.vmaKmh ?? DEFAULT_VMA_KMH);
    if (measure.type === "time") {
      total.seconds += measure.seconds * sets;
      total.runMeters += (measure.seconds / pace) * 1000 * sets;
    } else {
      total.seconds += (measure.meters / 1000) * pace * sets;
      total.runMeters += measure.meters * sets;
    }
    return;
  }
  if (measure.type === "time") return void (total.seconds += measure.seconds * sets);
  const speed = (step.station ? STATION_SPEED[step.station] : SPEED[effective]) ?? OTHER_SPEED;
  total.seconds += (measure.meters * sets) / speed;
  if (!step.station)
    total.meters[effective] = (total.meters[effective] ?? 0) + measure.meters * sets;
}

// Texte : l'échauffement et le retour au calme écrits en texte comptent 10 et 5 min (règle de la v2,
// session-duration.ts) ; une consigne, un conseil ou un WOD écrit ne compte rien.
const TEXT_SECONDS: [RegExp, number][] = [
  [/^échauffement$/i, 600],
  [/^retour au calme$/i, 300],
];

function estimateItems(
  items: Block[],
  sport: Sport,
  athlete: Athlete,
  inRounds: boolean,
): BlocksEstimate {
  const total = empty();
  for (const block of items) {
    if (block.t === "text") {
      const title = block.title?.trim() ?? "";
      total.seconds += TEXT_SECONDS.find(([pattern]) => pattern.test(title))?.[1] ?? 0;
      continue;
    }
    if (block.t === "exercise") {
      total.seconds += exerciseSeconds(block, inRounds);
      total.exercises += 1;
      continue;
    }
    if (block.t === "step") {
      stepEstimate(block, sport, athlete, total);
      continue;
    }
    const inner = estimateItems(block.items, sport, athlete, ROUND_FORMATS.has(block.format));
    if (block.format === "emom" || block.format === "amrap") {
      const window = block.minutes ? block.minutes * 60 : block.timeCapSec;
      add(total, window ? { ...inner, seconds: window } : inner, 1, false);
    } else {
      const times = block.times ?? 1;
      add(total, inner, times);
      total.seconds += (block.restSec ?? 0) * Math.max(0, times - 1);
      const last = block.items.at(-1);
      if (
        block.skipLastRest &&
        last?.t === "step" &&
        (last.role === "recovery" || last.role === "rest") &&
        last.measure.type === "time"
      ) {
        total.seconds -= last.measure.seconds;
      }
    }
  }
  return total;
}

export function estimateBlocks(content: SessionContentV3, athlete: Athlete = {}): BlocksEstimate {
  return estimateItems(content.items, content.sport, athlete, false);
}
