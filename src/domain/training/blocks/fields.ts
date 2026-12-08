import { HYROX_STATION_RULES } from "../hyrox-official";
import { formatPaceRange, parsePaceRange } from "../pace";
import type { HyroxDivision } from "../session-ids";
import { formatClock } from "../session-view";
import { loadHint, targetHint, type AthleteValues } from "./hints";
import {
  blockSchema,
  type Block,
  type BlockSet,
  type Exercise,
  type Group,
  type Sport,
  type Step,
  type Target,
} from "./schema";
import { formatDistance, formatDuration, formatNumber, targetText } from "./text";

// Les champs d'un bloc dans l'éditeur (maquette v12-v15) : chaque valeur a son mot (« Allure »,
// « Zone », « Poids »…), une fiche avec ses modes et ses choix rapides, et une lecture de la saisie.
// Jamais « Intensité », jamais de RPE ni de RIR, « Aucune » n'affiche rien.

export type FieldKey =
  | "name"
  | "measure"
  | "target"
  | "load"
  | "nsets"
  | "reps"
  | "rest"
  | "tempo"
  | "note"
  | "text"
  | "times"
  | "groupDuration"
  | "groupRest"
  | "groupWork"
  | "goalRounds"
  | "goalTime";

export type FieldContext = {
  sport: Sport;
  // Dans un superset, un circuit, un EMOM… : les séries sont les tours du groupe.
  inRounds: boolean;
  athlete: AthleteValues | null;
  hyroxDivision?: HyroxDivision;
};

export type FieldSpec = {
  title: string;
  sub?: string;
  modes?: string[];
  mode?: string;
  // "none" : un mode sans saisie (Aucune, Libre…), appliqué par « Appliquer » ; "choices" : des choix
  // rapides seulement, sans champ ni pied (catégorie Hyrox de la séance).
  input: "text" | "number" | "textarea" | "none" | "choices";
  value: string;
  // Le choix rapide marqué « choisi » quand le champ ne porte pas la valeur : la discipline s'écrit
  // dans un champ vide, mais la liste montre celle de la séance.
  current?: string;
  placeholder?: string;
  presets: { value: string; label: string }[];
  stepper?: boolean;
};

export type FieldColumn = { field: FieldKey; label: string; value: string | null; hint?: string };

type Applied = { block: Block } | { error: string };

const ERRORS = {
  duration: "Durée non comprise : écris par exemple 12 min ou 1 h 30.",
  distance: "Distance non comprise : écris par exemple 400 m ou 1,5 km.",
  pace: "Allure non comprise : écris par exemple 4:10.",
  number: "Nombre non compris.",
  tempo: "Tempo non compris : écris par exemple 3-1-1.",
  sets: "Au plus 20 séries par exercice.",
  text: "Écris au moins une ligne.",
  name: "Écris un nom.",
} as const;

// --- Lecture des saisies -------------------------------------------------------
// « 12 min », « 12' », « 12 », « 1 h 30 », « 1h30 », « 45 s », « 90s », « 1:30 », « 1 min 30 ».
export function parseDurationInput(raw: string): number | null {
  const value = raw.trim().toLowerCase().replace(",", ".").replace(/\s+/g, " ");
  const forms: [RegExp, (m: RegExpExecArray) => number][] = [
    [/^(\d{1,2}):([0-5]\d):([0-5]\d)$/, (m) => +m[1]! * 3600 + +m[2]! * 60 + +m[3]!],
    [/^(\d{1,3}):([0-5]\d)$/, (m) => +m[1]! * 60 + +m[2]!],
    [/^(\d+) ?h(?: ?(\d{1,2}))?(?: ?min)?$/, (m) => +m[1]! * 3600 + +(m[2] ?? 0) * 60],
    [/^(\d+) ?(?:min|mn|')(?: ?(\d{1,2}) ?(?:s|")?)?$/, (m) => +m[1]! * 60 + +(m[2] ?? 0)],
    [/^(\d+(?:\.\d+)?)$/, (m) => Math.round(+m[1]! * 60)],
    [/^(\d+) ?(?:s|sec|")$/, (m) => +m[1]!],
  ];
  for (const [pattern, read] of forms) {
    const match = pattern.exec(value);
    if (!match) continue;
    const seconds = read(match);
    return seconds >= 1 && seconds <= 36_000 ? seconds : null;
  }
  return null;
}

// « 400 m », « 400 » (mètres), « 1,5 km », « 1.5km », « 1,5 » (des km).
export function parseDistanceInput(raw: string): number | null {
  const value = raw.trim().toLowerCase().replace(",", ".").replace(/\s+/g, "");
  const match = /^(\d+(?:\.\d+)?)(km|m)?$/.exec(value);
  if (!match) return null;
  const number = Number(match[1]);
  const km = match[2] === "km" || (!match[2] && match[1]!.includes("."));
  const meters = km ? Math.round(number * 1000) : number;
  return meters > 0 && meters <= 100_000 ? meters : null;
}

// « 85 », « 85-90 », « 140–150 bpm » : une plage (dans l'ordre) entre deux bornes.
function parseRange(
  raw: string,
  min: number,
  max: number,
  integer = true,
): { from: number; to: number } | null {
  const value = raw
    .trim()
    .toLowerCase()
    .replace(/,/g, ".")
    .replace(/\s*(%|bpm|w|kg)$/, "");
  const match = /^(\d+(?:\.\d+)?)(?:\s*[-–]\s*(\d+(?:\.\d+)?))?$/.exec(value);
  if (!match) return null;
  const a = Number(match[1]);
  const b = match[2] !== undefined ? Number(match[2]) : a;
  const [from, to] = a <= b ? [a, b] : [b, a];
  if (integer && (!Number.isInteger(from) || !Number.isInteger(to))) return null;
  return from >= min && to <= max ? { from, to } : null;
}

// « 1:45 » ou « 1:40-1:50 », pour /100 m et /500 m.
function parseClockRange(raw: string, min: number, max: number) {
  const value = raw.trim().replace(/\s*\/\s*(100|500)\s*m$/i, "");
  const parts = value.split(/\s*[-–]\s*/);
  if (parts.length > 2) return null;
  const seconds = parts.map((part) => {
    const match = /^(\d{1,2}):([0-5]\d)$/.exec(part);
    return match ? +match[1]! * 60 + +match[2]! : null;
  });
  if (seconds.some((value) => value === null)) return null;
  const [a, b = a] = seconds as number[];
  const [from, to] = a! <= b! ? [a!, b!] : [b!, a!];
  return from >= min && to <= max ? { from, to } : null;
}

const parseInteger = (raw: string, min: number, max: number) => {
  const value = raw.trim();
  if (!/^\d+$/.test(value)) return null;
  const number = Number(value);
  return number >= min && number <= max ? number : null;
};
const isNone = (raw: string) => raw.trim() === "" || /^aucun/i.test(raw.trim());

// --- Ce qu'est une étape -------------------------------------------------------
const isResting = (step: Step) => step.role === "recovery" || step.role === "rest";
const ERG_STATIONS = new Set(["skierg", "rowing"]);
// Une étape d'une séance Hyrox qui n'est pas une station : une course.
const stepSport = (step: Step, ctx: FieldContext): Sport =>
  step.sport ?? (ctx.sport === "hyrox" && !step.station ? "running" : ctx.sport);
const hasRuleLoad = (step: Step) =>
  step.station !== undefined && HYROX_STATION_RULES[step.station].loadKg !== undefined;

// --- Modes ---------------------------------------------------------------------
function targetModes(step: Step, ctx: FieldContext): string[] {
  if (step.station && ERG_STATIONS.has(step.station)) {
    return ["Allure /500 m", "Bpm", "Zone", "Aucune"];
  }
  const sport = stepSport(step, ctx);
  if (sport === "running" || sport === "walking") {
    return ["Allure", "Bpm", "Zone", "% VMA", "Aucune"];
  }
  if (sport === "cycling") return ["% FTP", "Watts", "Bpm", "Zone", "Aucune"];
  if (sport === "swimming") return ["Allure /100 m", "Bpm", "Zone", "Aucune"];
  return ["Bpm", "Zone", "Aucune"];
}

function targetMode(target: Target): string {
  switch (target.type) {
    case "pace":
    case "named":
      return "Allure";
    case "vma":
      return "% VMA";
    case "hr":
      return target.zone !== undefined ? "Zone" : "Bpm";
    case "ftp":
      return "% FTP";
    case "watts":
      return "Watts";
    case "pace100":
      return "Allure /100 m";
    case "pace500":
      return "Allure /500 m";
    case "speed":
      return "Vitesse";
    case "hrPercent":
      return "% FC max";
    case "rpe":
      return "RPE";
  }
}

// L'étiquette d'une colonne : le vrai type de la valeur.
const MODE_WORD: Record<string, string> = {
  Bpm: "Fréquence cardiaque",
  Watts: "Puissance",
  "Allure /100 m": "Allure",
  "Allure /500 m": "Allure",
  "% FC max": "Fréquence cardiaque",
};
const modeWord = (mode: string) => MODE_WORD[mode] ?? mode;

const EXERCISE_LOAD_MODES = ["kg", "% du max", "Poids du corps", "Aucune"];
const STATION_LOAD_MODES = ["Charge officielle", "kg", "Aucune"];
const DIRECT_MODES = new Set(["Aucune", "Poids du corps", "Charge officielle", "Libre"]);

function measureModes(step: Step): string[] {
  if (isResting(step)) return ["Durée", "Distance"];
  if (step.station) return ["Distance", "Répétitions", "Durée"];
  return ["Durée", "Distance", "Répétitions", "Libre"];
}

function measureMode(step: Step): string {
  switch (step.measure.type) {
    case "time":
      return "Durée";
    case "distance":
      return "Distance";
    case "open":
      return "Libre";
    default:
      return "Répétitions";
  }
}

function exerciseLoadMode(exercise: Exercise): string {
  if (exercise.loadMode === "pct") return "% du max";
  if (exercise.loadMode === "bw") return "Poids du corps";
  return "kg";
}

function stationLoadMode(step: Step): string {
  if (step.load?.type === "kg") return "kg";
  if (step.load?.type === "official" || hasRuleLoad(step)) return "Charge officielle";
  return "Aucune";
}

// --- Valeurs -------------------------------------------------------------------
const rangeText = (from: number, to: number, separator = "–") =>
  from === to ? formatNumber(from) : `${formatNumber(from)}${separator}${formatNumber(to)}`;

function measureValue(step: Step): string | null {
  const { measure } = step;
  const each =
    measure.type === "time"
      ? formatDuration(measure.seconds)
      : measure.type === "distance"
        ? formatDistance(measure.meters)
        : measure.type === "reps"
          ? String(measure.reps)
          : measure.type === "count"
            ? String(measure.count)
            : null;
  return each && step.sets ? `${step.sets} × ${each}` : each;
}

// La valeur d'une cible dans sa colonne : « 4:00 /km », « 2 » (zone), « 90 » (% VMA).
function targetValue(target: Target): string {
  switch (target.type) {
    case "named":
      return target.name;
    case "vma":
    case "ftp":
      return rangeText(target.from, target.to);
    case "hr":
      return target.zone !== undefined ? String(target.zone) : targetText(target);
    default:
      return targetText(target);
  }
}

// La même valeur, telle qu'on la retape dans la fiche.
function targetInput(target: Target): string {
  switch (target.type) {
    case "pace":
      return formatPaceRange(target.fromSecPerKm, target.toSecPerKm);
    case "pace100":
    case "pace500":
      return formatPaceRange(target.fromSec, target.toSec);
    case "named":
      return target.name;
    case "vma":
    case "ftp":
    case "watts":
      return rangeText(target.from, target.to, "-");
    case "hr":
      return target.zone !== undefined
        ? String(target.zone)
        : rangeText(target.bpmFrom ?? 0, target.bpmTo ?? 0, "-");
    default:
      return "";
  }
}

const normalSets = (exercise: Exercise) => exercise.sets.filter((set) => set.type === "normal");
// Les séries que Reps, Poids et Séries modifient : les normales (l'échauffement ne bouge jamais).
const workSets = (exercise: Exercise) => {
  const normal = normalSets(exercise);
  return normal.length > 0 ? normal : exercise.sets;
};

function quantityText(set: BlockSet): string {
  if (set.toFailure) return "max";
  if (set.seconds !== undefined) {
    return set.secondsMax !== undefined && set.secondsMax !== set.seconds
      ? `${formatDuration(set.seconds)}–${formatDuration(set.secondsMax)}`
      : formatDuration(set.seconds);
  }
  if (set.meters !== undefined) return formatDistance(set.meters);
  if (set.repsMin !== undefined) return rangeText(set.repsMin, set.repsMax ?? set.repsMin);
  return "";
}

const allSame = (values: string[]) => values.every((value) => value === values[0]);

function repsColumn(exercise: Exercise): FieldColumn {
  const sets = workSets(exercise);
  const first = sets[0];
  const label =
    first?.seconds !== undefined ? "Durée" : first?.meters !== undefined ? "Distance" : "Reps";
  const texts = sets.map(quantityText);
  const value = texts.every((text) => text === "")
    ? null
    : allSame(texts)
      ? texts[0]!
      : texts.join("-");
  return { field: "reps", label, value };
}

function exerciseLoadColumn(exercise: Exercise, ctx: FieldContext): FieldColumn {
  const column: FieldColumn = { field: "load", label: "Poids", value: null };
  if (exercise.loadMode === "bw") return { ...column, value: "poids du corps" };
  const values = workSets(exercise)
    .map((set) => (exercise.loadMode === "pct" ? set.pct : set.kg))
    .filter((value): value is number => value !== undefined);
  if (values.length === 0) return column;
  const texts = values.map(formatNumber);
  const unit = exercise.loadMode === "pct" ? "%" : "kg";
  const hint = loadHint(exercise, ctx.athlete);
  return {
    ...column,
    value: `${allSame(texts) ? texts[0] : texts.join("-")} ${unit}`,
    ...(hint ? { hint } : {}),
  };
}

function stepLoadColumn(step: Step, ctx: FieldContext): FieldColumn {
  const load = step.load;
  const kgText = (kg: number) =>
    step.station === "farmers_carry" ? `2 × ${formatNumber(kg)} kg` : `${formatNumber(kg)} kg`;
  const value =
    load?.type === "official" ? "officiel" : load?.type === "kg" ? kgText(load.kg) : null;
  const hint = loadHint(step, ctx.athlete, ctx.hyroxDivision);
  return { field: "load", label: "Poids", value, ...(hint ? { hint } : {}) };
}

function targetColumn(step: Step, ctx: FieldContext): FieldColumn {
  if (!step.target) {
    return { field: "target", label: modeWord(targetModes(step, ctx)[0]!), value: null };
  }
  const hint = targetHint(step.target, ctx.athlete);
  return {
    field: "target",
    label: modeWord(targetMode(step.target)),
    value: targetValue(step.target),
    ...(hint ? { hint } : {}),
  };
}

function measureColumn(step: Step): FieldColumn {
  const mode = measureMode(step);
  return {
    field: "measure",
    label: mode === "Libre" ? "Durée ou distance" : mode,
    value: mode === "Libre" ? null : measureValue(step),
  };
}

// Les colonnes d'une ligne, dans l'ordre de la maquette (stepHtml).
export function blockColumns(block: Step | Exercise, ctx: FieldContext): FieldColumn[] {
  if (block.t === "exercise") {
    return [
      ...(ctx.inRounds
        ? []
        : [
            {
              field: "nsets" as const,
              label: "Séries",
              value: String(workSets(block).length),
            },
          ]),
      repsColumn(block),
      exerciseLoadColumn(block, ctx),
      ...(ctx.inRounds
        ? []
        : [
            {
              field: "rest" as const,
              label: "Repos",
              value: block.restSec !== undefined ? formatDuration(block.restSec) : null,
            },
          ]),
      ...(block.tempo ? [{ field: "tempo" as const, label: "Tempo", value: block.tempo }] : []),
    ];
  }
  if (isResting(block)) return [measureColumn(block)];
  if (block.station) {
    return [
      measureColumn(block),
      ...(hasRuleLoad(block) || block.load ? [stepLoadColumn(block, ctx)] : []),
      ...(ERG_STATIONS.has(block.station) || block.target ? [targetColumn(block, ctx)] : []),
    ];
  }
  return [measureColumn(block), targetColumn(block, ctx)];
}

// --- Fiches --------------------------------------------------------------------
const PRESETS: Record<string, string[]> = {
  Allure: [
    "4:00",
    "4:30",
    "5:00",
    "5:45",
    "6:30",
    "facile",
    "allure marathon",
    "allure semi",
    "allure 10 km",
    "allure seuil",
  ],
  "% VMA": ["70", "80", "85", "90", "95", "100", "105"],
  Zone: ["1", "2", "3", "4", "5"],
  Bpm: ["130-140", "140-150", "150-160", "160-170"],
  "% FTP": ["55", "65", "75", "90", "105", "120"],
  Watts: ["150", "200", "250", "300"],
  "Allure /100 m": ["1:45", "2:00", "2:15"],
  "Allure /500 m": ["1:50", "1:55", "2:00", "2:05"],
  kg: ["20", "40", "60", "80", "100"],
  "% du max": ["60", "65", "70", "75", "80", "85", "90"],
  // En minutes, jamais en heures (règle running) : « 60 min ».
  Durée: ["30 s", "1 min", "2 min", "5 min", "10 min", "20 min", "45 min", "60 min"],
  Distance: ["100 m", "200 m", "400 m", "800 m", "1 km", "2 km", "5 km", "10 km"],
  Répétitions: ["5", "10", "15", "20", "50", "100"],
};
const PRESET_LABEL: Record<string, (value: string) => string> = {
  Zone: (value) => `Zone ${value}`,
  "% VMA": (value) => `${value} %`,
  "% FTP": (value) => `${value} %`,
  "% du max": (value) => `${value} %`,
  kg: (value) => `${value} kg`,
  Watts: (value) => `${value} W`,
  Bpm: (value) => `${value} bpm`,
};
const presetsOf = (mode: string) =>
  (PRESETS[mode] ?? []).map((value) => ({
    value,
    label: PRESET_LABEL[mode]?.(value) ?? value,
  }));
const choices = (values: string[]) => values.map((value) => ({ value, label: value }));

const NAMES = {
  running: [
    "Course",
    "Footing",
    "Échauffement",
    "Retour au calme",
    "Sortie longue",
    "Côtes",
    "Lignes droites",
    "Trail",
  ],
  rest: ["Récup", "Récup marchée", "Repos"],
  exercise: [
    "Squat",
    "Soulevé de terre",
    "Développé couché",
    "Rowing barre",
    "Tractions",
    "Pompes",
    "Fentes",
    "Fentes bulgares",
    "Hip thrust",
    "Gainage",
    "Kettlebell swing",
    "Burpees",
    "Thrusters",
    "Box jumps",
    "Développé militaire",
    "Mollets",
  ],
};
const REST_PRESETS = ["30 s", "1 min", "1 min 30", "2 min", "3 min", "Aucun"];
const CONVERTED = new Set(["% VMA", "Zone", "% FTP", "% du max", "Charge officielle"]);

const convertedSub = (mode: string, ctx: FieldContext) =>
  CONVERTED.has(mode)
    ? ctx.athlete
      ? `Converti pour ${ctx.athlete.firstName} dès qu'on valide.`
      : "Converti pour le sportif à la publication."
    : undefined;
const sameValueSub = (count: number) => `Les ${count} séries prendront la même valeur.`;
const joinSubs = (...subs: (string | undefined)[]) => subs.filter(Boolean).join(" ") || undefined;
const withSub = (sub: string | undefined) => (sub ? { sub } : {});

function measureSpec(step: Step, mode?: string): FieldSpec {
  const modes = measureModes(step);
  const current = measureMode(step);
  const chosen =
    mode && modes.includes(mode) ? mode : modes.includes(current) ? current : modes[0]!;
  return {
    title: isResting(step) ? "Durée de la récupération" : "Durée, distance ou répétitions",
    modes,
    mode: chosen,
    input: DIRECT_MODES.has(chosen) ? "none" : chosen === "Répétitions" ? "number" : "text",
    value: chosen === current && current !== "Libre" ? (measureValue(step) ?? "") : "",
    placeholder:
      chosen === "Durée"
        ? "Ex. 12 min, 1 h 30, 45 s"
        : chosen === "Distance"
          ? "Ex. 400 m, 1,5 km"
          : "Ex. 20",
    presets: DIRECT_MODES.has(chosen) ? [] : presetsOf(chosen),
  };
}

function targetSpec(step: Step, ctx: FieldContext, mode?: string): FieldSpec {
  const modes = targetModes(step, ctx);
  const current = step.target ? targetMode(step.target) : null;
  const chosen =
    mode && modes.includes(mode) ? mode : current && modes.includes(current) ? current : modes[0]!;
  return {
    title: "Cible",
    ...withSub(convertedSub(chosen, ctx)),
    modes,
    mode: chosen,
    input: DIRECT_MODES.has(chosen) ? "none" : chosen === "Zone" ? "number" : "text",
    value: step.target && chosen === current ? targetInput(step.target) : "",
    placeholder: chosen === "Allure" ? "Ex. 4:10, allure seuil" : "",
    presets: DIRECT_MODES.has(chosen) ? [] : presetsOf(chosen),
  };
}

function loadSpec(block: Step | Exercise, ctx: FieldContext, mode?: string): FieldSpec {
  const exercise = block.t === "exercise" ? block : null;
  const modes = exercise ? EXERCISE_LOAD_MODES : STATION_LOAD_MODES;
  const current = exercise ? exerciseLoadMode(exercise) : stationLoadMode(block as Step);
  const chosen = mode && modes.includes(mode) ? mode : current;
  let value = "";
  let differs = false;
  if (exercise && chosen === current && (chosen === "kg" || chosen === "% du max")) {
    const values = workSets(exercise).map((set) => (chosen === "kg" ? set.kg : set.pct));
    differs = !values.every((item) => item === values[0]);
    value = values[0] !== undefined ? formatNumber(values[0]) : "";
  } else if (!exercise && chosen === "kg" && block.t === "step" && block.load?.type === "kg") {
    value = formatNumber(block.load.kg);
  }
  return {
    title: "Poids",
    ...withSub(
      joinSubs(
        convertedSub(chosen, ctx),
        differs && exercise ? sameValueSub(workSets(exercise).length) : undefined,
      ),
    ),
    modes,
    mode: chosen,
    input: DIRECT_MODES.has(chosen) ? "none" : "text",
    value,
    placeholder: chosen === "kg" ? "Ex. 60" : "",
    presets: DIRECT_MODES.has(chosen) ? [] : presetsOf(chosen),
  };
}

export function fieldSpec(
  block: Block,
  field: FieldKey,
  ctx: FieldContext,
  mode?: string,
): FieldSpec | null {
  if (block.t === "text") {
    if (field !== "text") return null;
    return {
      title: "Texte libre",
      sub: "Écrit et imprimé tel quel : une consigne, un WOD, un conseil.",
      input: "textarea",
      value: block.lines.join("\n"),
      placeholder: "Écris ce que tu veux",
      presets: [],
    };
  }
  if (block.t === "group") return groupSpec(block, field);
  if (block.t === "exercise") return exerciseSpec(block, field, ctx, mode);
  return stepSpec(block, field, ctx, mode);
}

function groupSpec(group: Group, field: FieldKey): FieldSpec | null {
  if (field === "times") {
    return {
      title:
        group.format === "repeat"
          ? "Combien de fois ?"
          : group.format === "superset"
            ? "Combien de séries ?"
            : "Combien de tours ?",
      input: "number",
      value: String(group.times ?? 1),
      presets: choices(["2", "3", "4", "5", "6", "8", "10", "12"]),
      stepper: true,
    };
  }
  if (field === "groupDuration") {
    const seconds = group.minutes ? group.minutes * 60 : group.timeCapSec;
    return {
      title: group.format === "fortime" ? "Temps limite" : "Durée du bloc",
      input: "text",
      value: seconds ? formatDuration(seconds) : "",
      placeholder: "Ex. 12 min",
      presets: choices([
        "8 min",
        "10 min",
        "12 min",
        "15 min",
        "20 min",
        ...(group.format === "fortime" ? ["Aucune"] : []),
      ]),
    };
  }
  if (field === "groupRest") {
    return {
      title:
        group.format === "repeat"
          ? "Repos entre les répétitions"
          : group.format === "superset"
            ? "Repos entre les séries"
            : "Repos entre les tours",
      input: "text",
      value: group.restSec !== undefined ? formatDuration(group.restSec) : "",
      placeholder: "Ex. 1 min 30",
      presets: choices(REST_PRESETS),
    };
  }
  if (field === "groupWork") {
    return {
      title: "Travail chaque minute",
      sub: "Le reste de la minute est du repos.",
      input: "text",
      value: group.workSec !== undefined ? formatDuration(group.workSec) : "",
      placeholder: "Ex. 30 s",
      presets: choices(["20 s", "30 s", "40 s", "Aucun"]),
    };
  }
  if (field === "goalRounds") {
    return {
      title: "Objectif de tours",
      input: "number",
      value: group.goalRounds !== undefined ? String(group.goalRounds) : "",
      placeholder: "Ex. 5",
      presets: choices(["3", "4", "5", "6", "8", "10", "Aucun"]),
    };
  }
  if (field === "goalTime") {
    return {
      title: "Temps cible",
      input: "text",
      value: group.goalSec !== undefined ? formatClock(group.goalSec) : "",
      placeholder: "Ex. 25:00",
      presets: choices(["Aucun"]),
    };
  }
  return null;
}

// Les réglages enregistrés que l'en-tête d'un groupe ne montre pas d'office (venus de la v2 : tours
// d'un For Time, repos d'une répétition, travail d'un EMOM, objectifs) : montrés seulement s'ils
// existent, pour se voir, se modifier et s'effacer (relecture finale de la tranche 2, I2).
export function groupExtraColumns(group: Group): FieldColumn[] {
  const columns: FieldColumn[] = [];
  const roundsInHead = ["repeat", "superset", "circuit"].includes(group.format);
  if (!roundsInHead && group.times !== undefined && group.times > 1) {
    columns.push({ field: "times", label: "Tours", value: String(group.times) });
  }
  if (group.format === "emom" && group.workSec !== undefined) {
    columns.push({ field: "groupWork", label: "Travail", value: formatDuration(group.workSec) });
  }
  const restInHead = group.format === "superset" || group.format === "circuit";
  if (!restInHead && group.restSec !== undefined) {
    columns.push({ field: "groupRest", label: "Repos", value: formatDuration(group.restSec) });
  }
  if (group.goalRounds !== undefined) {
    const rounds = group.goalRounds;
    columns.push({
      field: "goalRounds",
      label: "Objectif",
      value: `${rounds} tour${rounds > 1 ? "s" : ""}`,
    });
  }
  if (group.goalSec !== undefined) {
    columns.push({ field: "goalTime", label: "Temps cible", value: formatClock(group.goalSec) });
  }
  return columns;
}

function exerciseSpec(
  exercise: Exercise,
  field: FieldKey,
  ctx: FieldContext,
  mode?: string,
): FieldSpec | null {
  const sets = workSets(exercise);
  switch (field) {
    case "name":
      return {
        title: "Exercice",
        input: "text",
        value: exercise.name,
        placeholder: "Nom",
        presets: choices(NAMES.exercise),
      };
    case "load":
      return loadSpec(exercise, ctx, mode);
    case "nsets": {
      const texts = sets.map(quantityText);
      return {
        title: "Séries",
        sub: allSame(texts)
          ? "Seulement le nombre de séries : les répétitions ne changent pas."
          : `Une valeur par série (${texts.join("-")}) : la dernière est reprise si tu en ajoutes.`,
        input: "number",
        value: String(sets.length),
        presets: choices(["1", "2", "3", "4", "5", "6", "8", "10"]),
        stepper: true,
      };
    }
    case "reps": {
      const texts = sets.map(quantityText);
      return {
        title: "Répétitions",
        sub: joinSubs(
          ctx.inRounds
            ? "À chaque série du bloc."
            : "À chaque série. Le nombre de séries ne change pas.",
          allSame(texts) ? undefined : sameValueSub(sets.length),
        ),
        input: "text",
        value: allSame(texts) ? (texts[0] ?? "") : texts.join("-"),
        placeholder: "Ex. 8, 6-8, 45 s, max",
        presets: choices(["5", "6", "8", "10", "12", "15", "20", "6-8", "30 s", "45 s", "max"]),
      };
    }
    case "rest":
      return {
        title: "Repos entre les séries",
        input: "text",
        value: exercise.restSec !== undefined ? formatDuration(exercise.restSec) : "",
        placeholder: "Ex. 1 min 30",
        presets: choices(REST_PRESETS),
      };
    case "tempo":
      return {
        title: "Tempo",
        sub: "Descente, pause, montée (et pause en haut), en secondes.",
        input: "text",
        value: exercise.tempo ?? "",
        placeholder: "Ex. 3-1-1",
        presets: choices(["3-1-1", "2-0-2", "4-1-1", "3-0-1-1", "Aucun"]),
      };
    case "note":
      return {
        title: "Note de l'exercice",
        input: "text",
        value: exercise.note ?? "",
        placeholder: "Une consigne, un conseil",
        presets: [],
      };
    default:
      return null;
  }
}

function stepSpec(step: Step, field: FieldKey, ctx: FieldContext, mode?: string): FieldSpec | null {
  switch (field) {
    case "name": {
      if (step.station) return null;
      const resting = isResting(step);
      return {
        title: resting ? "Type de récupération" : "Nom de l'étape",
        input: "text",
        value: step.name ?? "",
        placeholder: "Nom",
        presets: choices(
          resting ? NAMES.rest : stepSport(step, ctx) === "running" ? NAMES.running : [],
        ),
      };
    }
    case "measure":
      return measureSpec(step, mode);
    case "target":
      return isResting(step) ? null : targetSpec(step, ctx, mode);
    case "load":
      return step.station ? loadSpec(step, ctx, mode) : null;
    case "note":
      return {
        title: "Note de l'étape",
        input: "text",
        value: step.note ?? "",
        placeholder: "Une consigne, un conseil",
        presets: [],
      };
    default:
      return null;
  }
}

// --- Appliquer une saisie ------------------------------------------------------
const QUANTITY_KEYS = [
  "repsMin",
  "repsMax",
  "toFailure",
  "seconds",
  "secondsMax",
  "meters",
] as const;
type Quantity = Partial<Pick<BlockSet, (typeof QUANTITY_KEYS)[number]>>;

function omit<T extends object, K extends keyof T>(value: T, keys: readonly K[]): Omit<T, K> {
  const copy = { ...value };
  for (const key of keys) delete copy[key];
  return copy;
}

function parseQuantity(raw: string): Quantity | null {
  const value = raw.trim().toLowerCase();
  if (value === "max") return { toFailure: true };
  const single = parseInteger(value, 1, 500);
  if (single !== null) return { repsMin: single };
  const range = /^(\d+)\s*[-–]\s*(\d+)$/.exec(value);
  if (range) {
    const span = parseRange(value, 1, 500);
    if (!span) return null;
    return span.from === span.to
      ? { repsMin: span.from }
      : { repsMin: span.from, repsMax: span.to };
  }
  if (/(\d\s*(s|sec|min|'|")|:\d\d)$/.test(value)) {
    const seconds = parseDurationInput(value);
    return seconds !== null && seconds >= 5 && seconds <= 600 ? { seconds } : null;
  }
  if (/\d\s*k?m$/.test(value)) {
    const meters = parseDistanceInput(value);
    return meters !== null && meters <= 5000 ? { meters } : null;
  }
  return null;
}

const withQuantity = (set: BlockSet, quantity: Quantity): BlockSet => ({
  ...omit(set, QUANTITY_KEYS),
  ...quantity,
});

// Le nombre de séries normales : on retire depuis la fin, on ajoute en copiant la dernière.
function resizeWork(sets: BlockSet[], count: number): BlockSet[] | null {
  const hasNormal = sets.some((set) => set.type === "normal");
  const isWork = (set: BlockSet) => !hasNormal || set.type === "normal";
  const current = sets.filter(isWork).length;
  const base = [...sets].reverse().find(isWork) ?? sets.at(-1);
  let kept = 0;
  const out = sets.filter((set) => !isWork(set) || ++kept <= count);
  for (let i = current; i < count && base; i++) out.push({ ...base, type: "normal" });
  return out.length <= 20 ? out : null;
}

// Modifie les séries de travail ; `index` = rang parmi elles.
function mapWork(sets: BlockSet[], change: (set: BlockSet, index: number) => BlockSet) {
  const hasNormal = sets.some((set) => set.type === "normal");
  let index = 0;
  return sets.map((set) => (!hasNormal || set.type === "normal" ? change(set, index++) : set));
}

function applyReps(exercise: Exercise, raw: string): Exercise | string {
  const value = raw.trim().toLowerCase().replace(/\s+/g, " ");
  const list = /^\d+( ?- ?\d+){2,}$/.test(value)
    ? value.split("-").map((part) => parseInteger(part, 1, 500))
    : null;
  if (list) {
    if (list.some((item) => item === null)) return ERRORS.number;
    const sized = resizeWork(exercise.sets, list.length);
    if (!sized) return ERRORS.sets;
    return {
      ...exercise,
      sets: mapWork(sized, (set, i) => withQuantity(set, { repsMin: list[i]! })),
    };
  }
  const times = /^(\d+) ?[x×] ?(.+)$/.exec(value);
  const quantity = parseQuantity(times ? times[2]! : value);
  if (!quantity) return ERRORS.number;
  let sets = exercise.sets;
  if (times) {
    const count = parseInteger(times[1]!, 1, 20);
    if (count === null) return ERRORS.number;
    const sized = resizeWork(sets, count);
    if (!sized) return ERRORS.sets;
    sets = sized;
  }
  return { ...exercise, sets: mapWork(sets, (set) => withQuantity(set, quantity)) };
}

function applyExerciseLoad(exercise: Exercise, mode: string, raw: string): Exercise | string {
  const warmup = (set: BlockSet) => (set.type === "warmup" ? omit(set, ["pct"]) : set);
  switch (mode) {
    case "kg": {
      const kg = parseRange(raw, 0, 1000, false);
      if (!kg || kg.from !== kg.to) return ERRORS.number;
      return {
        ...exercise,
        loadMode: "kg",
        sets: mapWork(exercise.sets.map(warmup), (set) => ({ ...omit(set, ["pct"]), kg: kg.from })),
      };
    }
    case "% du max": {
      const pct = parseRange(raw, 1, 150, false);
      if (!pct || pct.from !== pct.to) return ERRORS.number;
      return {
        ...exercise,
        loadMode: "pct",
        sets: mapWork(exercise.sets, (set) => ({ ...omit(set, ["kg"]), pct: pct.from })),
      };
    }
    case "Poids du corps":
      return {
        ...exercise,
        loadMode: "bw",
        sets: mapWork(exercise.sets.map(warmup), (set) => omit(set, ["kg", "pct"])),
      };
    case "Aucune":
      return {
        ...exercise,
        loadMode: "kg",
        sets: mapWork(exercise.sets.map(warmup), (set) => omit(set, ["kg", "pct"])),
      };
    default:
      return ERRORS.number;
  }
}

function applyStepLoad(step: Step, mode: string, raw: string): Step | string {
  if (mode === "Aucune") return omit(step, ["load"]);
  if (mode === "Charge officielle") return { ...step, load: { type: "official" } };
  if (mode !== "kg") return ERRORS.number;
  const kg = parseRange(raw, 0, 500, false);
  if (!kg || kg.from !== kg.to) return ERRORS.number;
  return { ...step, load: { type: "kg", kg: kg.from } };
}

function parseTarget(mode: string, raw: string): Target | null | string {
  const value = raw.trim();
  switch (mode) {
    case "Aucune":
      return null;
    case "Allure": {
      const named = /^allure\s+(.+)$/i.exec(value);
      if (named) return { type: "named", name: named[1]!.trim().slice(0, 40) };
      if (value.includes(":")) {
        const pace = parsePaceRange(value);
        return pace.ok
          ? { type: "pace", fromSecPerKm: pace.minSecPerKm, toSecPerKm: pace.maxSecPerKm }
          : ERRORS.pace;
      }
      if (value === "" || /^[\d\s.,'"/-]+$/.test(value)) return ERRORS.pace;
      return { type: "named", name: value.slice(0, 40) };
    }
    case "Bpm": {
      const bpm = parseRange(value, 30, 240);
      return bpm ? { type: "hr", bpmFrom: bpm.from, bpmTo: bpm.to } : ERRORS.number;
    }
    case "Zone": {
      const zone = parseInteger(value.replace(/^(zone|z)\s*/i, ""), 1, 5);
      return zone !== null ? { type: "hr", zone } : ERRORS.number;
    }
    case "% VMA": {
      const vma = parseRange(value, 40, 130, false);
      return vma ? { type: "vma", ...vma } : ERRORS.number;
    }
    case "% FTP": {
      const ftp = parseRange(value, 30, 200, false);
      return ftp ? { type: "ftp", ...ftp } : ERRORS.number;
    }
    case "Watts": {
      const watts = parseRange(value, 1, 2000);
      return watts ? { type: "watts", ...watts } : ERRORS.number;
    }
    case "Allure /100 m": {
      const clock = parseClockRange(value, 30, 600);
      return clock ? { type: "pace100", fromSec: clock.from, toSec: clock.to } : ERRORS.pace;
    }
    case "Allure /500 m": {
      const clock = parseClockRange(value, 60, 300);
      return clock ? { type: "pace500", fromSec: clock.from, toSec: clock.to } : ERRORS.pace;
    }
    default:
      return ERRORS.number;
  }
}

function applyMeasure(step: Step, mode: string, raw: string): Step | string {
  const withoutSets = omit(step, ["sets"]);
  switch (mode) {
    case "Libre":
      return { ...withoutSets, measure: { type: "open" } };
    case "Répétitions": {
      const reps = parseInteger(raw, 1, 500);
      return reps !== null ? { ...withoutSets, measure: { type: "reps", reps } } : ERRORS.number;
    }
    case "Durée": {
      const seconds = parseDurationInput(raw);
      return seconds !== null
        ? { ...withoutSets, measure: { type: "time", seconds } }
        : ERRORS.duration;
    }
    case "Distance": {
      const meters = parseDistanceInput(raw);
      return meters !== null ? { ...step, measure: { type: "distance", meters } } : ERRORS.distance;
    }
    default:
      return ERRORS.number;
  }
}

function applyName(block: Step | Exercise, raw: string): Block | string {
  const name = raw.trim();
  if (!name) return ERRORS.name;
  if (block.t === "exercise") return { ...block, name: name.slice(0, 80) };
  const next: Step = { ...block, name: name.slice(0, 60) };
  if (isResting(block)) return next;
  if (/^échauffement$/i.test(name)) return { ...next, role: "warmup" };
  if (/^retour au calme$/i.test(name)) return { ...next, role: "cooldown" };
  return next;
}

function applyGroup(group: Group, field: FieldKey, raw: string): Group | string {
  switch (field) {
    case "times": {
      const times = parseInteger(raw, 1, 50);
      return times !== null ? { ...group, times } : ERRORS.number;
    }
    case "groupDuration": {
      if (isNone(raw)) {
        return group.format === "fortime" ? omit(group, ["timeCapSec"]) : ERRORS.duration;
      }
      const seconds = parseDurationInput(raw);
      if (seconds === null) return ERRORS.duration;
      if (group.format === "fortime") return { ...group, timeCapSec: seconds };
      const minutes = Math.max(1, Math.round(seconds / 60));
      return minutes <= 120 ? { ...omit(group, ["timeCapSec"]), minutes } : ERRORS.duration;
    }
    case "groupRest": {
      if (isNone(raw)) return omit(group, ["restSec"]);
      const seconds = parseDurationInput(raw);
      return seconds !== null && seconds <= 1800 ? { ...group, restSec: seconds } : ERRORS.duration;
    }
    case "groupWork": {
      if (isNone(raw)) return omit(group, ["workSec"]);
      const seconds = parseDurationInput(raw);
      return seconds !== null && seconds >= 5 && seconds <= 60
        ? { ...group, workSec: seconds }
        : ERRORS.duration;
    }
    case "goalRounds": {
      if (isNone(raw)) return omit(group, ["goalRounds"]);
      const rounds = parseInteger(raw, 1, 100);
      return rounds !== null ? { ...group, goalRounds: rounds } : ERRORS.number;
    }
    case "goalTime": {
      if (isNone(raw)) return omit(group, ["goalSec"]);
      const seconds = parseDurationInput(raw);
      return seconds !== null && seconds >= 1 && seconds <= 36_000
        ? { ...group, goalSec: seconds }
        : ERRORS.duration;
    }
    default:
      return ERRORS.number;
  }
}

function applyExercise(
  exercise: Exercise,
  field: FieldKey,
  mode: string | undefined,
  raw: string,
): Block | string {
  switch (field) {
    case "name":
      return applyName(exercise, raw);
    case "load":
      return applyExerciseLoad(exercise, mode ?? exerciseLoadMode(exercise), raw);
    case "nsets": {
      const count = parseInteger(raw, 1, 20);
      if (count === null) return ERRORS.number;
      const sets = resizeWork(exercise.sets, count);
      return sets ? { ...exercise, sets } : ERRORS.sets;
    }
    case "reps":
      return applyReps(exercise, raw);
    case "rest": {
      if (isNone(raw)) return omit(exercise, ["restSec"]);
      const seconds = parseDurationInput(raw);
      return seconds !== null && seconds <= 1800
        ? { ...exercise, restSec: seconds }
        : ERRORS.duration;
    }
    case "tempo": {
      if (isNone(raw)) return omit(exercise, ["tempo"]);
      const tempo = raw.trim();
      return /^\d(-\d){2,3}$/.test(tempo) ? { ...exercise, tempo } : ERRORS.tempo;
    }
    case "note": {
      const note = raw.trim();
      return note ? { ...exercise, note: note.slice(0, 200) } : omit(exercise, ["note"]);
    }
    default:
      return ERRORS.number;
  }
}

function applyStep(
  step: Step,
  field: FieldKey,
  mode: string | undefined,
  raw: string,
  ctx: FieldContext,
): Block | string {
  switch (field) {
    case "name":
      return applyName(step, raw);
    case "measure":
      return applyMeasure(step, mode ?? measureMode(step), raw);
    case "target": {
      const chosen = mode ?? (step.target ? targetMode(step.target) : targetModes(step, ctx)[0]!);
      const target = parseTarget(chosen, raw);
      if (typeof target === "string") return target;
      return target === null ? omit(step, ["target"]) : { ...step, target };
    }
    case "load":
      return applyStepLoad(step, mode ?? stationLoadMode(step), raw);
    case "note": {
      const note = raw.trim();
      return note ? { ...step, note: note.slice(0, 200) } : omit(step, ["note"]);
    }
    default:
      return ERRORS.number;
  }
}

export function applyField(
  block: Block,
  field: FieldKey,
  mode: string | undefined,
  raw: string,
  ctx: FieldContext,
): Applied {
  let next: Block | string;
  if (block.t === "text") {
    const lines = raw
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (field !== "text") next = ERRORS.number;
    else if (lines.length === 0 && !block.title) next = ERRORS.text;
    else if (lines.length > 20) next = "Au plus 20 lignes.";
    else next = { ...block, lines };
  } else if (block.t === "group") next = applyGroup(block, field, raw);
  else if (block.t === "exercise") next = applyExercise(block, field, mode, raw);
  else next = applyStep(block, field, mode, raw, ctx);
  if (typeof next === "string") return { error: next };
  const parsed = blockSchema.safeParse(next);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? ERRORS.number };
  return { block: next };
}
