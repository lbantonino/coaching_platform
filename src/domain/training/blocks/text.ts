import { kgFromPercent } from "../aims";
import { hyroxStationLabels, officialLoadKg } from "../hyrox-official";
import { formatPaceRange } from "../pace";
import type { HyroxDivision } from "../program-plan";
import { formatClock } from "../session-view";
import { estimateBlocks } from "./estimate";
import {
  sportLabels,
  type BlockSet,
  type Exercise,
  type Group,
  type SessionContentV3,
  type Sport,
  type Step,
  type Target,
} from "./schema";

// Toutes les phrases d'une séance en blocs, comme la maquette validée (v18, 08/12/2026) :
// « 1000 m · 4:10 /km », « 4 séries · 8 reps · 60 kg », « Répéter ×8 ». Les cartes, la fiche du
// sportif et le PDF les prennent ici, sans relire de texte.

// --- Nombres ----------------------------------------------------------------
const nf = (value: number) => String(Math.round(value * 1000) / 1000).replace(".", ",");
// « 12,5 », « 90 » : la virgule décimale, partout où un nombre s'écrit (éditeur compris).
export const formatNumber = nf;
const range = (from: number, to: number, format: (value: number) => string = nf) =>
  from === to ? format(from) : `${format(from)}–${format(to)}`;
const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? "s" : ""}`;

// « 45 s », « 5 min », « 1 min 30 », « 80 min » : jamais d'heures (règle Running du 10/11/2026).
export function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  if (total < 60) return `${total} s`;
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return rest ? `${minutes} min ${String(rest).padStart(2, "0")}` : `${minutes} min`;
}

// « 400 m », « 1000 m », « 12,5 m » ; à partir de 3 km : « 3 km », « 10,5 km ».
export function formatDistance(meters: number): string {
  return meters >= 3000 ? `${nf(meters / 1000)} km` : `${nf(meters)} m`;
}

// Un total estimé : « 10,6 km » au dixième, ou « 850 m » à 50 m près.
export function formatTotalDistance(meters: number): string {
  return meters >= 1000
    ? `${nf(Math.round(meters / 100) / 10)} km`
    : `${Math.round(meters / 50) * 50} m`;
}

const kgText = (kg: number) => `${nf(kg)} kg`;

// --- Cibles -----------------------------------------------------------------
export function targetText(target: Target): string {
  switch (target.type) {
    case "pace":
      return `${formatPaceRange(target.fromSecPerKm, target.toSecPerKm)} /km`;
    case "pace100":
      return `${formatPaceRange(target.fromSec, target.toSec)} /100 m`;
    case "pace500":
      return `${formatPaceRange(target.fromSec, target.toSec)} /500 m`;
    case "speed":
      return `${range(target.fromKmh, target.toKmh)} km/h`;
    case "hr": {
      const bpm =
        target.bpmFrom !== undefined
          ? `${range(target.bpmFrom, target.bpmTo ?? target.bpmFrom)} bpm`
          : null;
      const zone = target.zone !== undefined ? `Z${target.zone}` : null;
      return [zone, bpm].filter(Boolean).join(" · ");
    }
    case "hrPercent":
      return `${range(target.from, target.to)} % FC max`;
    case "vma":
      return `${range(target.from, target.to)} % VMA`;
    case "ftp":
      return target.watts
        ? `${range(target.from, target.to)} % FTP · ${range(target.watts.from, target.watts.to)} W`
        : `${range(target.from, target.to)} % FTP`;
    case "watts":
      return `${range(target.from, target.to)} W`;
    case "rpe":
      return `RPE ${nf(target.value)}`;
    case "named":
      return target.name;
  }
}

// Pour une carte : « Z2 », « à 4:10 /km », « seuil », « à 85 % FTP ».
export function targetShort(target: Target): string {
  if (target.type === "hr" && target.zone !== undefined) return `Z${target.zone}`;
  if (target.type === "named" || target.type === "rpe") return targetText(target);
  return `à ${targetText(target)}`;
}

// --- Étapes -----------------------------------------------------------------
export type TextContext = {
  sport: Sport;
  inRepeat: boolean;
  inRounds: boolean;
  // Max du sportif par exercice de la Bibliothèque (kg).
  maxes?: Record<string, number>;
  // Catégorie Hyrox figée par la séance : la charge officielle d'une station qui n'a pas ses kilos.
  hyroxDivision?: HyroxDivision;
};

export type BlockText = { name: string; lines: string[]; sub: string[] };

const isResting = (step: Step) => step.role === "recovery" || step.role === "rest";
// « Récup trottinée », « Récup marchée » : « Récup » suffit.
const isRecoveryName = (name: string) => /^r[ée]cup/i.test(name.trim());

export function stepName(step: Step, sport: Sport): string {
  if (step.station) return hyroxStationLabels[step.station];
  if (step.role === "recovery") return "Récup";
  if (step.name) return step.name;
  switch (step.role) {
    case "warmup":
      return "Échauffement";
    case "cooldown":
      return "Retour au calme";
    case "rest":
      return "Repos";
    default: {
      const effective = step.sport ?? sport;
      return effective === "running" ? "Course à pied" : sportLabels[effective];
    }
  }
}

// L'étiquette à côté du nom d'une étape dans l'éditeur (maquette, stepHtml) : la course n'est jamais
// « Autre sport », même dans une séance Hyrox, de musculation ou de vélo.
export function stepTag(step: Step, sport: Sport): "Station Hyrox" | "Autre sport" | null {
  if (step.station) return "Station Hyrox";
  const soft = step.role === "warmup" || step.role === "cooldown";
  const other = step.sport && step.sport !== "running" && step.sport !== sport;
  return other && !soft && !isResting(step) ? "Autre sport" : null;
}

function measureText(step: Step): string {
  const { measure } = step;
  const each =
    measure.type === "time"
      ? formatDuration(measure.seconds)
      : measure.type === "distance"
        ? formatDistance(measure.meters)
        : measure.type === "reps"
          ? `${measure.reps} reps`
          : measure.type === "count"
            ? `× ${measure.count}`
            : "";
  return each && step.sets ? `${step.sets} × ${each}` : each;
}

export function stepLoadText(step: Step, ctx: TextContext): string | null {
  const load = step.load;
  if (!load) return null;
  const kg =
    load.kg ??
    (step.station && ctx.hyroxDivision
      ? officialLoadKg(step.station, ctx.hyroxDivision, null)
      : null);
  if (kg === null || kg === undefined) return "charge officielle";
  return step.station === "farmers_carry" ? `2 × ${kgText(kg)}` : kgText(kg);
}

// Une étape de course sans nom dans une répétition : la distance tient lieu de nom (« 1000 m »).
const measureAsName = (step: Step, ctx: TextContext) =>
  ctx.inRepeat &&
  !step.name &&
  !step.station &&
  step.role === "work" &&
  (step.sport ?? ctx.sport) === "running" &&
  measureText(step) !== "";

export function stepText(step: Step, ctx: TextContext): BlockText {
  const target = step.target ? targetText(step.target) : null;
  const sub = [
    ...(step.goalSec ? [`Temps cible ${formatClock(step.goalSec)}`] : []),
    ...(step.role === "recovery" && step.name && !isRecoveryName(step.name) ? [step.name] : []),
    ...(step.note ? [step.note] : []),
  ];
  if (measureAsName(step, ctx)) {
    return { name: measureText(step), lines: target ? [target] : [], sub };
  }
  const line = [measureText(step), target, stepLoadText(step, ctx)].filter(Boolean).join(" · ");
  return { name: stepName(step, ctx.sport), lines: line ? [line] : [], sub };
}

// --- Exercices --------------------------------------------------------------
export function quantityText(set: BlockSet): string {
  const parts: string[] = [];
  if (set.seconds !== undefined) {
    const max =
      set.secondsMax !== undefined && set.secondsMax !== set.seconds ? set.secondsMax : null;
    parts.push(
      max === null
        ? formatDuration(set.seconds)
        : max < 60
          ? `${set.seconds}-${max} s`
          : `${formatDuration(set.seconds)}-${formatDuration(max)}`,
    );
  }
  if (set.toFailure) parts.push("max reps");
  else if (set.repsMin !== undefined) {
    parts.push(
      set.repsMax !== undefined && set.repsMax !== set.repsMin
        ? `${set.repsMin}-${set.repsMax} reps`
        : `${set.repsMin} reps`,
    );
  }
  if (set.meters !== undefined) parts.push(formatDistance(set.meters));
  return parts.join(" · ");
}

export function setLoadText(set: BlockSet, exercise: Exercise, ctx: TextContext): string | null {
  if (set.pct !== undefined) {
    const maxKg = exercise.exerciseId ? ctx.maxes?.[exercise.exerciseId] : undefined;
    const kg = set.kg ?? (maxKg ? kgFromPercent(maxKg, set.pct) : undefined);
    return `${nf(set.pct)} % max${kg !== undefined ? ` (≈ ${kgText(kg)})` : ""}`;
  }
  return set.kg !== undefined && set.kg > 0 ? kgText(set.kg) : null;
}

// Des séries qui ne diffèrent que par leurs répétitions : « 5-3-1 reps ».
function pyramidText(sets: BlockSet[]): string | null {
  const plainReps = sets.every(
    (set) =>
      set.repsMin !== undefined &&
      (set.repsMax === undefined || set.repsMax === set.repsMin) &&
      !set.toFailure &&
      set.seconds === undefined &&
      set.meters === undefined,
  );
  return plainReps ? `${sets.map((set) => set.repsMin).join("-")} reps` : null;
}

// « 4 séries · 8 reps · 60 kg » ; « Série 1 · … » quand les charges diffèrent. `inRounds` : les
// séries sont les tours du groupe, on ne les compte pas.
function setsLines(sets: BlockSet[], exercise: Exercise, ctx: TextContext): string[] {
  const join = (...parts: (string | null)[]) => parts.filter(Boolean).join(" · ");
  // Jamais de RIR ni de RPE de série (décisions d'Antonino des 15 et 17/11 : personne ne les comprend ;
  // ils restent en base, jamais affichés).
  const loads = sets.map((set) => setLoadText(set, exercise, ctx) ?? "");
  const quantities = sets.map(quantityText);
  const count = ctx.inRounds ? null : plural(sets.length, "série");
  if (loads.every((load) => load === loads[0])) {
    if (quantities.every((quantity) => quantity === quantities[0])) {
      return [join(count, quantities[0] || null, loads[0] || null)];
    }
    const pyramid = pyramidText(sets);
    if (pyramid) return [join(count, pyramid, loads[0] || null)];
  }
  return sets.map((_, i) => join(`Série ${i + 1}`, quantities[i] || null, loads[i] || null));
}

export function exerciseText(exercise: Exercise, ctx: TextContext): BlockText {
  const warmups = exercise.sets.filter((set) => set.type === "warmup");
  const normal = exercise.sets.filter((set) => set.type === "normal");
  const work = normal.length > 0 ? normal : warmups;
  const lines = [
    ...(normal.length > 0 && warmups.length > 0
      ? [`Échauffement : ${setsLines(warmups, exercise, { ...ctx, inRounds: false }).join(", ")}`]
      : []),
    ...setsLines(work, exercise, ctx),
  ].filter(Boolean);
  const details = [exercise.tempo ? `Tempo ${exercise.tempo}` : null, exercise.note ?? null]
    .filter(Boolean)
    .join(" · ");
  const sub = [
    ...(!ctx.inRounds && exercise.restSec
      ? [`Repos ${formatDuration(exercise.restSec)} / série`]
      : []),
    ...(details ? [details] : []),
  ];
  return { name: exercise.name, lines, sub };
}

// --- Groupes ----------------------------------------------------------------
export type GroupText = { title: string; badge: string; sub: string; rest: string | null };

const FORMAT_LABELS: Record<Group["format"], string> = {
  repeat: "Répéter",
  superset: "Superset",
  circuit: "Circuit",
  emom: "EMOM",
  amrap: "AMRAP",
  fortime: "For time",
};

// Deux exercices : superset ; trois : triset ; au-delà : série géante.
function formatLabel(group: Group): string {
  if (group.format !== "superset") return FORMAT_LABELS[group.format];
  const efforts = group.items.filter(
    (block) =>
      block.t === "exercise" || block.t === "group" || (block.t === "step" && !isResting(block)),
  ).length;
  return efforts === 3 ? "Triset" : efforts > 3 ? "Série géante" : "Superset";
}

export function groupText(group: Group): GroupText {
  const label = formatLabel(group);
  const window = group.minutes ? group.minutes * 60 : group.timeCapSec;
  const times = group.times ?? 1;
  let badge: string;
  switch (group.format) {
    case "repeat":
      badge = `×${times}`;
      break;
    case "superset":
      badge = plural(times, "série");
      break;
    case "circuit":
      badge = plural(times, "tour");
      break;
    case "emom":
    case "amrap":
      badge = [window ? formatDuration(window) : null, times >= 2 ? plural(times, "tour") : null]
        .filter(Boolean)
        .join(" · ");
      break;
    case "fortime":
      badge = [
        times >= 2 ? plural(times, "tour") : null,
        group.timeCapSec ? `limite ${formatDuration(group.timeCapSec)}` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      break;
  }
  const windowInBadge =
    group.format === "fortime" ||
    ((group.format === "emom" || group.format === "amrap") && !group.minutes);
  // Un groupe titré (« Simulation ») garde son format dans la pastille.
  const titled = group.title !== undefined && group.format !== "repeat";
  if (titled) badge = [label, badge].filter(Boolean).join(" · ");
  const sub = [
    group.format === "emom" ? "chaque minute" : null,
    group.format === "emom" && group.workSec ? `${formatDuration(group.workSec)} de travail` : null,
    group.format === "amrap" ? "le plus de tours possible" : null,
    group.skipLastRest ? "sans la dernière récup" : null,
    group.goalSec ? `Temps cible ${formatClock(group.goalSec)}` : null,
    group.goalRounds ? `Objectif ${plural(group.goalRounds, "tour")}` : null,
    // La limite est dans la pastille d'un for time, et d'un EMOM ou AMRAP sans minutes.
    group.timeCapSec && !windowInBadge ? `limite ${formatDuration(group.timeCapSec)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const per = group.format === "repeat" || group.format === "superset" ? "série" : "tour";
  return {
    title: group.title ?? label,
    badge,
    sub,
    rest: group.restSec ? `${formatDuration(group.restSec)} / ${per}` : null,
  };
}

// --- Lignes courtes (cartes) ------------------------------------------------
export type LinePart = { text: string; tone: "strong" | "soft" | "plain" };

// Abréviations des CARTES seulement (demande d'Antonino du 10/11) : la séance dépliée garde le nom
// entier. « BBJ » pour Burpee broad jumps, « SDT » pour soulevé de terre, « KB » pour kettlebell.
const abbreviations: [RegExp, string][] = [
  [/\bburpees? broad jumps?\b/gi, "BBJ"],
  [/\bsoulevé de terre\b/gi, "SDT"],
  [/\bkettlebell\b/gi, "KB"],
];

export function abbreviate(name: string): string {
  return abbreviations.reduce((out, [pattern, short]) => out.replace(pattern, short), name);
}

const DEFAULT_NAMES = new Set(["Course à pied", "Échauffement", "Retour au calme"]);

// Le mouvement et son volume en gras, l'intensité en normal : « 1000 m » à 4:10 /km, « Squat 4 séries
// · 8 reps », récup « 1 min 30 ». Jamais de charge (elle est dans la carte dépliée).
export function shortParts(block: Step | Exercise, ctx: TextContext): LinePart[] {
  if (block.t === "exercise") {
    const work = block.sets.filter((set) => set.type === "normal");
    const sets = work.length > 0 ? work : block.sets;
    const quantities = sets.map(quantityText);
    const per = quantities.every((quantity) => quantity === quantities[0])
      ? quantities[0]
      : pyramidText(sets);
    const count = ctx.inRounds ? null : plural(sets.length, "série");
    const volume = [count, per || null].filter(Boolean).join(" · ");
    return [{ text: abbreviate([block.name, volume].filter(Boolean).join(" ")), tone: "strong" }];
  }
  const measure = measureText(block);
  if (isResting(block)) {
    const name = stepName(block, ctx.sport).toLocaleLowerCase("fr");
    const parts: LinePart[] = [
      { text: `${name} `, tone: "plain" },
      { text: measure, tone: "strong" },
    ];
    return parts.filter((part) => part.text.trim() !== "");
  }
  const name = stepName(block, ctx.sport);
  const head = DEFAULT_NAMES.has(name)
    ? measure
    : abbreviate([name, measure].filter(Boolean).join(" "));
  const parts: LinePart[] = [{ text: head || name, tone: "strong" }];
  if (block.target) parts.push({ text: ` ${targetShort(block.target)}`, tone: "plain" });
  return parts;
}

export function partsText(parts: LinePart[]): string {
  return parts.map((part) => part.text).join("");
}

// --- Titre court et chiffres ------------------------------------------------
type SessionNumbers = { content: SessionContentV3; durationMinutes: number };

// La course à pied d'abord ; sinon la distance du sport de la séance (vélo, natation…).
export function sessionDistance(content: SessionContentV3): number {
  const estimate = estimateBlocks(content);
  return estimate.runMeters >= 300 ? estimate.runMeters : (estimate.meters[content.sport] ?? 0);
}

// « ≈ 50 min · 10,6 km », « ≈ 60 min · 5 exercices », « ≈ 60 min » : la durée enregistrée (elle garde
// la correction du coach), la distance à partir de 300 m.
export function blocksHeadline(session: SessionNumbers): string {
  const estimate = estimateBlocks(session.content);
  const meters = sessionDistance(session.content);
  return [
    `≈ ${formatDuration(session.durationMinutes * 60)}`,
    ...(meters >= 300 ? [formatTotalDistance(meters)] : []),
    ...(estimate.exercises > 0 ? [plural(estimate.exercises, "exercice")] : []),
  ].join(" · ");
}

export function blocksStats(session: SessionNumbers): { label: string; value: string }[] {
  const estimate = estimateBlocks(session.content);
  const meters = sessionDistance(session.content);
  return [
    { label: "Durée", value: `≈ ${formatDuration(session.durationMinutes * 60)}` },
    ...(meters >= 300 ? [{ label: "Distance", value: `≈ ${formatTotalDistance(meters)}` }] : []),
    ...(estimate.exercises > 0 ? [{ label: "Exercices", value: String(estimate.exercises) }] : []),
  ];
}
